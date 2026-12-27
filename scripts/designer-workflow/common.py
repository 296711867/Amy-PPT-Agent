"""Shared CLI contracts and filesystem helpers for Amy Designer Workflow."""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
import unicodedata
from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from pathlib import Path
from typing import Any


EXIT_OK = 0
EXIT_FAILED = 1
EXIT_USAGE = 2
EXIT_INCOMPLETE = 3


class WorkflowError(Exception):
    """Base error carrying a stable machine-readable error code."""

    exit_code = EXIT_FAILED

    def __init__(
        self,
        code: str,
        message: str,
        *,
        details: Mapping[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.details = dict(details or {})

    def as_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {
            "code": self.code,
            "message": str(self),
        }
        if self.details:
            result["details"] = self.details
        return result


class WorkflowUsageError(WorkflowError):
    """Invalid arguments, missing dependencies or unsafe input paths."""

    exit_code = EXIT_USAGE


class WorkflowCheckError(WorkflowError):
    """A requested operation ran but failed its validation."""

    exit_code = EXIT_FAILED


class WorkflowIncompleteError(WorkflowError):
    """A required operation could not run in the current environment."""

    exit_code = EXIT_INCOMPLETE


def emit(report: Mapping[str, Any]) -> None:
    """Write exactly one JSON object to stdout.

    ASCII escaping keeps redirected Windows command output portable.
    """

    payload = json.dumps(
        report,
        ensure_ascii=True,
        allow_nan=False,
        separators=(",", ":"),
    )
    print(payload, file=sys.stdout, flush=True)


def log(message: str) -> None:
    """Write human-readable diagnostics to stderr only."""

    text = str(message)

    try:
        print(text, file=sys.stderr, flush=True)
    except UnicodeEncodeError:
        encoding = sys.stderr.encoding or "utf-8"
        safe = text.encode(
            encoding,
            errors="backslashreplace",
        ).decode(encoding)
        print(safe, file=sys.stderr, flush=True)


def json_bytes(value: Any) -> bytes:
    """Serialize portable UTF-8 JSON for local report files."""

    content = json.dumps(
        value,
        ensure_ascii=False,
        allow_nan=False,
        indent=2,
    )
    return (content + "\n").encode("utf-8")


def _is_windows_reserved(part: str) -> bool:
    if os.name != "nt":
        return False

    if ":" in part or part.endswith((" ", ".")):
        return True

    if any(ord(char) < 32 for char in part):
        return True

    if any(char in '<>"|?*' for char in part):
        return True

    is_reserved = getattr(os.path, "isreserved", None)

    if is_reserved is not None:
        return bool(is_reserved(part))

    return Path(part).is_reserved()


def _is_link_or_reparse_point(info: os.stat_result) -> bool:
    if stat.S_ISLNK(info.st_mode):
        return True

    reparse_flag = getattr(
        stat,
        "FILE_ATTRIBUTE_REPARSE_POINT",
        0x0400,
    )

    attributes = getattr(info, "st_file_attributes", 0)
    return bool(attributes & reparse_flag)


def safe_path(raw: str | os.PathLike[str]) -> Path:
    """Validate a local filesystem path without following symlinks.

    Reject parent traversal, Windows device paths, alternate streams,
    symbolic links and Windows reparse points in existing components.

    Relative paths are interpreted from the current working directory.
    """

    value = os.fspath(raw)

    if not isinstance(value, str):
        raise WorkflowUsageError(
            "INVALID_PATH",
            "Expected a text filesystem path.",
        )

    if not value.strip() or "\x00" in value:
        raise WorkflowUsageError(
            "INVALID_PATH",
            f"Invalid filesystem path: {value!r}",
        )

    path = Path(value)

    if os.name == "nt":
        if path.drive.startswith("\\\\"):
            raise WorkflowUsageError(
                "NETWORK_PATH_NOT_ALLOWED",
                f"UNC and device paths are not accepted: {value}",
            )

        if path.drive and not path.root:
            raise WorkflowUsageError(
                "DRIVE_RELATIVE_PATH",
                f"Drive-relative paths are ambiguous: {value}",
            )

    if ".." in path.parts:
        raise WorkflowUsageError(
            "PARENT_PATH_NOT_ALLOWED",
            f"Parent traversal is not accepted: {value}",
        )

    path = Path.cwd() / path

    current = Path(path.anchor)

    for part in path.parts[1:]:
        if _is_windows_reserved(part):
            raise WorkflowUsageError(
                "INVALID_PATH",
                f"Reserved or invalid Windows path component: {part}",
            )

        current /= part

        try:
            info = current.lstat()
        except FileNotFoundError:
            continue

        if _is_link_or_reparse_point(info):
            raise WorkflowUsageError(
                "LINK_NOT_ALLOWED",
                f"Symbolic links and reparse points are not accepted: {current}",
            )

        if current != path and not stat.S_ISDIR(info.st_mode):
            raise WorkflowUsageError(
                "NOT_DIRECTORY",
                f"Expected a directory in path: {current}",
            )

    return path


def input_file(raw: str | os.PathLike[str]) -> Path:
    """Require an existing, regular, non-symlink input file."""

    path = safe_path(raw)

    try:
        info = path.lstat()
    except FileNotFoundError as error:
        raise WorkflowUsageError(
            "INPUT_NOT_FOUND",
            f"Input file does not exist: {path}",
        ) from error

    if not stat.S_ISREG(info.st_mode):
        raise WorkflowUsageError(
            "INVALID_INPUT",
            f"Expected a regular input file: {path}",
        )

    return path


def input_directory(raw: str | os.PathLike[str]) -> Path:
    """Require an existing, non-symlink directory."""

    path = safe_path(raw)

    if not path.is_dir():
        raise WorkflowUsageError(
            "INVALID_INPUT_DIRECTORY",
            f"Input directory does not exist: {path}",
        )

    return path


def output_directory(raw: str | os.PathLike[str]) -> Path:
    """Validate an output directory without creating it."""

    path = safe_path(raw)

    if path.exists() and not path.is_dir():
        raise WorkflowUsageError(
            "INVALID_OUTPUT_DIRECTORY",
            f"Output directory conflicts with a file: {path}",
        )

    return path


def path_key(path: Path) -> str:
    """Produce a conservative cross-platform path collision key."""

    return unicodedata.normalize(
        "NFC",
        str(path),
    ).casefold()


def _validate_output(
    path: Path,
    sources: list[Path],
    *,
    overwrite: bool,
) -> None:
    safe_path(path)

    try:
        info = path.lstat()
    except FileNotFoundError:
        return

    if not stat.S_ISREG(info.st_mode):
        raise WorkflowUsageError(
            "INVALID_OUTPUT",
            f"Output must be a regular file: {path}",
        )

    if any(path.samefile(source) for source in sources):
        raise WorkflowUsageError(
            "INPUT_OUTPUT_COLLISION",
            f"Output refers to an input file: {path}",
        )

    if not overwrite:
        raise WorkflowUsageError(
            "OUTPUT_EXISTS",
            f"Output already exists: {path}. Use --overwrite to replace it.",
        )


def _publish_temp(
    temporary: Path,
    destination: Path,
    *,
    overwrite: bool,
) -> None:
    """Publish a completed temporary file in the same directory.

    os.replace provides atomic replacement when overwrite is explicit.

    Without overwrite, use an operation that cannot replace a concurrently
    created destination file.
    """

    try:
        if overwrite:
            os.replace(temporary, destination)
        elif os.name == "nt":
            os.rename(temporary, destination)
        else:
            os.link(temporary, destination)

    except FileExistsError as error:
        raise WorkflowUsageError(
            "OUTPUT_EXISTS",
            f"Output appeared during processing: {destination}",
        ) from error


@contextmanager
def staged_outputs(
    outputs: Mapping[str, Path],
    inputs: Iterable[Path],
    overwrite: bool = False,
) -> Iterator[dict[str, Path]]:
    """Prepare a group of outputs and publish only after validation.

    Every temporary file is created inside its destination directory.
    The caller writes and validates all temporary files before returning.

    Each publication is atomic. A group of independent filesystem names
    does not provide a filesystem-wide transactional commit.
    """

    if not outputs:
        raise WorkflowUsageError(
            "NO_OUTPUTS",
            "At least one output file is required.",
        )

    sources = [input_file(path) for path in inputs]

    targets = {
        key: safe_path(path)
        for key, path in outputs.items()
    }

    source_keys = {
        path_key(path)
        for path in sources
    }

    destination_keys: set[str] = set()

    for path in targets.values():
        key = path_key(path)

        if key in source_keys:
            raise WorkflowUsageError(
                "INPUT_OUTPUT_COLLISION",
                f"An output would overwrite an input: {path}",
            )

        if key in destination_keys:
            raise WorkflowUsageError(
                "DUPLICATE_OUTPUT",
                f"Multiple outputs resolve to the same filename: {path}",
            )

        destination_keys.add(key)

        _validate_output(
            path,
            sources,
            overwrite=overwrite,
        )

    temporary_files: dict[str, Path] = {}

    try:
        for key, destination in targets.items():
            destination.parent.mkdir(
                parents=True,
                exist_ok=True,
            )

            safe_path(destination.parent)

            with tempfile.NamedTemporaryFile(
                mode="w+b",
                prefix=".amy-designer-",
                suffix=".tmp",
                dir=destination.parent,
                delete=False,
            ) as stream:
                temporary_files[key] = Path(stream.name)

        yield temporary_files

        for temporary in temporary_files.values():
            safe_path(temporary)

            info = temporary.lstat()

            if not stat.S_ISREG(info.st_mode) or info.st_size == 0:
                raise WorkflowCheckError(
                    "EMPTY_OUTPUT",
                    f"Output was not written successfully: {temporary.name}",
                )

        for destination in targets.values():
            _validate_output(
                destination,
                sources,
                overwrite=overwrite,
            )

        for key, destination in targets.items():
            _publish_temp(
                temporary_files[key],
                destination,
                overwrite=overwrite,
            )

    finally:
        for temporary in temporary_files.values():
            temporary.unlink(missing_ok=True)


def atomic_write(
    path: Path,
    data: bytes,
    *,
    inputs: Iterable[Path] = (),
    overwrite: bool = False,
) -> None:
    """Write one non-empty binary file through a same-directory temp file."""

    with staged_outputs(
        {"output": path},
        inputs,
        overwrite,
    ) as temporary:
        temporary["output"].write_bytes(data)


def atomic_write_json(
    path: Path,
    value: Any,
    *,
    inputs: Iterable[Path] = (),
    overwrite: bool = False,
) -> None:
    """Write a UTF-8 JSON report through a same-directory temp file."""

    atomic_write(
        path,
        json_bytes(value),
        inputs=inputs,
        overwrite=overwrite,
    )
