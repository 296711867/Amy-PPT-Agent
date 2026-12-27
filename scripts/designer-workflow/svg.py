"""Selective, offline SVG rasterization for Amy Designer Workflow."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path, PureWindowsPath
from typing import Any

from common import (
    WorkflowCheckError,
    WorkflowIncompleteError,
    WorkflowUsageError,
    input_file,
    json_bytes,
    output_directory,
    staged_outputs,
)


SVG_NAMESPACE = "http://www.w3.org/2000/svg"
XLINK_NAMESPACE = "http://www.w3.org/1999/xlink"
XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace"

ET.register_namespace("", SVG_NAMESPACE)
ET.register_namespace("xlink", XLINK_NAMESPACE)

SUPPORTED_KINDS = frozenset(
    {
        "complex-svg",
        "native-shape",
        "verified-export-fallback",
    }
)

JOB_FIELDS = frozenset(
    {
        "id",
        "kind",
        "width",
        "height",
        "svg",
        "svgFile",
        "reason",
    }
)

JOB_ID_PATTERN = re.compile(
    r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}"
)

INTERNAL_REFERENCE = re.compile(
    r"#[\w.:-]+",
    re.UNICODE,
)

LOCAL_CSS_URL = re.compile(
    r"""url\s*\(\s*(['"]?)#[\w.:-]+\1\s*\)""",
    re.IGNORECASE | re.UNICODE,
)

ACTIVE_XML_PATTERN = re.compile(
    r"<!\s*(?:DOCTYPE|ENTITY)"
    r"|<\s*(?:[\w.-]+:)?"
    r"(?:script|foreignObject|iframe|object|embed)\b"
    r"|\s(?:[\w.-]+:)?on[\w.-]*\s*=",
    re.IGNORECASE,
)

FORBIDDEN_VALUE_PATTERN = re.compile(
    r"(?:javascript|vbscript|data|file|https?)\s*:"
    r"|//"
    r"|\\"
    r"|/\*"
    r"|@"
    r"|url\s*\("
    r"|(?:image-set|expression|behavior|"
    r"-webkit-image-set|-moz-binding)\s*\(",
    re.IGNORECASE,
)

FORBIDDEN_ELEMENTS = frozenset(
    {
        "script",
        "foreignobject",
        "iframe",
        "object",
        "embed",
        "link",
        "audio",
        "video",
        "canvas",
        "handler",
        "listener",
        "set",
        "discard",
        "animation",
    }
)

TEXT_ELEMENTS = frozenset(
    {
        "text",
        "tspan",
        "textpath",
    }
)

ALLOWED_NAMESPACED_ATTRIBUTES = frozenset(
    {
        f"{{{XLINK_NAMESPACE}}}href",
        f"{{{XML_NAMESPACE}}}space",
        f"{{{XML_NAMESPACE}}}lang",
    }
)

MAX_MANIFEST_BYTES = 32 * 1024 * 1024
MAX_SVG_BYTES = 2 * 1024 * 1024
MAX_BATCH_SVG_BYTES = 64 * 1024 * 1024
MAX_OUTPUT_PNG_BYTES = 15 * 1024 * 1024

MAX_JOBS = 1024
MAX_SVG_ELEMENTS = 50000
MAX_SVG_DEPTH = 128
MAX_OUTPUT_DIMENSION = 8192
MAX_OUTPUT_PIXELS = 32 * 1024 * 1024
MAX_BATCH_PIXELS = 256 * 1024 * 1024


def _usage(
    code: str,
    message: str,
    *,
    details: dict[str, Any] | None = None,
) -> WorkflowUsageError:
    return WorkflowUsageError(
        code,
        message,
        details=details,
    )


def _unsafe_svg(message: str) -> WorkflowUsageError:
    return WorkflowUsageError(
        "UNSAFE_SVG",
        message,
    )


def _unique_json_object(
    pairs: list[tuple[str, Any]],
) -> dict[str, Any]:
    result: dict[str, Any] = {}

    for key, value in pairs:
        if key in result:
            raise _usage(
                "DUPLICATE_JSON_KEY",
                f"Duplicate JSON key: {key}",
            )

        result[key] = value

    return result


def _reject_json_constant(value: str) -> None:
    raise _usage(
        "INVALID_JSON_NUMBER",
        f"Non-finite JSON numbers are not accepted: {value}",
    )


def _read_utf8_file(
    path: Path,
    maximum_bytes: int,
) -> str:
    size = path.stat().st_size

    if size <= 0:
        raise _usage(
            "EMPTY_INPUT",
            f"Input file is empty: {path}",
        )

    if size > maximum_bytes:
        raise _usage(
            "INPUT_TOO_LARGE",
            (
                f"Input file exceeds {maximum_bytes} bytes: "
                f"{path}"
            ),
            details={
                "bytes": size,
                "maximumBytes": maximum_bytes,
            },
        )

    with path.open("rb") as stream:
        data = stream.read(maximum_bytes + 1)

    if len(data) > maximum_bytes:
        raise _usage(
            "INPUT_TOO_LARGE",
            f"Input file exceeds its size limit: {path}",
        )

    return data.decode("utf-8-sig")


def load_manifest(path: Path) -> list[dict[str, Any]]:
    """Read and validate the batch manifest container."""

    text = _read_utf8_file(
        path,
        MAX_MANIFEST_BYTES,
    )

    try:
        manifest = json.loads(
            text,
            object_pairs_hook=_unique_json_object,
            parse_constant=_reject_json_constant,
        )

    except json.JSONDecodeError as error:
        raise _usage(
            "INVALID_MANIFEST_JSON",
            (
                f"Invalid manifest JSON at line {error.lineno}, "
                f"column {error.colno}: {error.msg}"
            ),
        ) from error

    if not isinstance(manifest, dict):
        raise _usage(
            "INVALID_MANIFEST",
            "The manifest must be a JSON object.",
        )

    if set(manifest) != {"jobs"}:
        raise _usage(
            "INVALID_MANIFEST",
            "The manifest must contain exactly one top-level jobs array.",
        )

    jobs = manifest["jobs"]

    if not isinstance(jobs, list) or not jobs:
        raise _usage(
            "INVALID_JOBS",
            "jobs must be a non-empty array.",
        )

    if len(jobs) > MAX_JOBS:
        raise _usage(
            "TOO_MANY_JOBS",
            f"A batch may contain at most {MAX_JOBS} jobs.",
        )

    for index, job in enumerate(jobs):
        if not isinstance(job, dict):
            raise _usage(
                "INVALID_JOB",
                f"jobs[{index}] must be an object.",
            )

    return jobs


def _validate_static_value(
    value: str,
    *,
    location: str,
) -> None:
    """Allow local paint-server references and reject active CSS/URLs."""

    if "\x00" in value:
        raise _unsafe_svg(
            f"Null character in {location}."
        )

    without_local_urls = LOCAL_CSS_URL.sub(
        "",
        value,
    )

    if FORBIDDEN_VALUE_PATTERN.search(without_local_urls):
        raise _unsafe_svg(
            f"External or active content in {location}."
        )


def _validate_tree_depth(root: ET.Element) -> None:
    stack: list[tuple[ET.Element, int]] = [
        (root, 1)
    ]

    count = 0

    while stack:
        element, depth = stack.pop()

        count += 1

        if count > MAX_SVG_ELEMENTS:
            raise _usage(
                "SVG_ELEMENT_LIMIT",
                f"SVG exceeds {MAX_SVG_ELEMENTS} elements.",
            )

        if depth > MAX_SVG_DEPTH:
            raise _usage(
                "SVG_DEPTH_LIMIT",
                f"SVG nesting exceeds {MAX_SVG_DEPTH} levels.",
            )

        stack.extend(
            (child, depth + 1)
            for child in element
        )


def sanitize_svg(raw_svg: str) -> str:
    """Validate a static SVG and return deterministic standalone XML.

    Active content, external references, dynamic animation and embedded
    editable text are intentionally excluded from this rasterizer.

    Internal fragment references such as href="#symbol" and
    fill="url(#gradient)" are supported.
    """

    if not isinstance(raw_svg, str) or not raw_svg.strip():
        raise _usage(
            "EMPTY_SVG",
            "SVG content must be a non-empty string.",
        )

    if len(raw_svg.encode("utf-8")) > MAX_SVG_BYTES:
        raise _usage(
            "SVG_TOO_LARGE",
            f"An SVG may contain at most {MAX_SVG_BYTES} bytes.",
        )

    if "\x00" in raw_svg:
        raise _unsafe_svg(
            "SVG contains a null character."
        )

    if ACTIVE_XML_PATTERN.search(raw_svg):
        raise _unsafe_svg(
            "SVG contains a forbidden declaration, element or event handler."
        )

    text = raw_svg.lstrip(
        "\ufeff \t\r\n"
    )

    # A standalone XML declaration is harmless and unnecessary after
    # normalization. Other processing instructions are never accepted.
    text = re.sub(
        r"^<\?xml\s+[^?]*\?>",
        "",
        text,
        count=1,
        flags=re.IGNORECASE,
    ).strip()

    if "<?" in text:
        raise _unsafe_svg(
            "XML processing instructions are not accepted."
        )

    try:
        root = ET.fromstring(text)

    except ET.ParseError as error:
        raise _usage(
            "INVALID_SVG",
            f"SVG XML cannot be parsed: {error}",
        ) from error

    if root.tag not in {
        "svg",
        f"{{{SVG_NAMESPACE}}}svg",
    }:
        raise _usage(
            "INVALID_SVG_ROOT",
            "The document root must be an SVG element.",
        )

    _validate_tree_depth(root)

    svg_prefix = f"{{{SVG_NAMESPACE}}}"

    for element in root.iter():
        if not isinstance(element.tag, str):
            raise _unsafe_svg(
                "Unsupported XML node."
            )

        tag = element.tag.removeprefix(
            svg_prefix
        )

        if "}" in tag or ":" in tag:
            raise _unsafe_svg(
                "Foreign XML element namespaces are not accepted."
            )

        lower_tag = tag.casefold()

        if (
            lower_tag in FORBIDDEN_ELEMENTS
            or lower_tag.startswith("animate")
        ):
            raise _unsafe_svg(
                f"Forbidden SVG element: {tag}"
            )

        if lower_tag in TEXT_ELEMENTS:
            raise _usage(
                "SVG_CONTAINS_TEXT",
                (
                    f"SVG contains <{tag}>. Keep editable presentation "
                    "text outside rasterized artwork."
                ),
            )

        # Normalize SVG fragments that omitted xmlns.
        element.tag = svg_prefix + tag

        if lower_tag == "style":
            _validate_static_value(
                "".join(element.itertext()),
                location="SVG style element",
            )

        for raw_name, value in element.attrib.items():
            local_name = raw_name.rsplit(
                "}",
                1,
            )[-1]

            lower_name = local_name.casefold()

            if (
                "}" in raw_name
                and raw_name not in ALLOWED_NAMESPACED_ATTRIBUTES
            ):
                raise _unsafe_svg(
                    f"Unsupported attribute namespace: {local_name}"
                )

            if lower_name.startswith("on"):
                raise _unsafe_svg(
                    f"SVG event attribute is not accepted: {local_name}"
                )

            if lower_name in {
                "base",
                "srcset",
                "formaction",
                "action",
            }:
                raise _unsafe_svg(
                    f"Forbidden SVG attribute: {local_name}"
                )

            if lower_name in {"href", "src"}:
                if not INTERNAL_REFERENCE.fullmatch(value):
                    raise _unsafe_svg(
                        (
                            f"{local_name} must be a local "
                            "fragment reference such as #symbol."
                        )
                    )

            _validate_static_value(
                value,
                location=f"attribute {local_name}",
            )

        # Stable attribute order improves deterministic deduplication.
        element.attrib = dict(
            sorted(element.attrib.items())
        )

        # Remove formatting-only whitespace between structural elements.
        # Preserve actual text in title, description and style nodes.
        if (
            lower_tag not in {"style", "title", "desc"}
            and element.text
            and not element.text.strip()
        ):
            element.text = None

        if element.tail and not element.tail.strip():
            element.tail = None

    canonical = ET.tostring(
        root,
        encoding="unicode",
        short_empty_elements=True,
    )

    if len(canonical.encode("utf-8")) > MAX_SVG_BYTES:
        raise _usage(
            "SVG_TOO_LARGE",
            "Normalized SVG exceeds the size limit.",
        )

    return canonical


def raster_key(
    canonical_svg: str,
    width: int,
    height: int,
    scale: int,
) -> str:
    """Return a local rendering-cache key, independent of the job ID."""

    payload = json.dumps(
        [
            canonical_svg,
            width,
            height,
            scale,
        ],
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")

    # SHA-1 is used only for local rendering deduplication.
    # Public asset registration retains the existing SHA-256 contract.
    return hashlib.sha1(
        payload,
        usedforsecurity=False,
    ).hexdigest()


def _positive_integer(
    value: Any,
    name: str,
    job_id: str,
) -> int:
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value <= 0
    ):
        raise _usage(
            "INVALID_DIMENSION",
            f"{job_id}: {name} must be a positive integer.",
        )

    return value


def _check_dimensions(
    width: int,
    height: int,
    scale: int,
    job_id: str,
) -> None:
    output_width = width * scale
    output_height = height * scale

    if (
        max(output_width, output_height)
        > MAX_OUTPUT_DIMENSION
    ):
        raise _usage(
            "RASTER_DIMENSION_LIMIT",
            (
                f"{job_id}: output dimensions "
                f"{output_width}x{output_height} exceed "
                f"{MAX_OUTPUT_DIMENSION} pixels per side."
            ),
        )

    if output_width * output_height > MAX_OUTPUT_PIXELS:
        raise _usage(
            "RASTER_PIXEL_LIMIT",
            (
                f"{job_id}: output exceeds "
                f"{MAX_OUTPUT_PIXELS} pixels."
            ),
        )


def _resolve_svg_file(
    manifest_dir: Path,
    relative_name: Any,
    job_id: str,
) -> Path:
    if (
        not isinstance(relative_name, str)
        or not relative_name.strip()
        or "\x00" in relative_name
    ):
        raise _usage(
            "INVALID_SVG_FILE",
            f"{job_id}: svgFile must be a non-empty relative path.",
        )

    # Interpret both slash styles consistently on every host OS.
    normalized = relative_name.replace("\\", "/")

    relative = Path(normalized)
    windows_path = PureWindowsPath(normalized)

    if (
        relative.is_absolute()
        or windows_path.drive
        or windows_path.root
        or ".." in relative.parts
        or ":" in normalized
    ):
        raise _usage(
            "UNSAFE_SVG_PATH",
            (
                f"{job_id}: svgFile must stay inside "
                "the manifest directory."
            ),
        )

    if relative.suffix.casefold() != ".svg":
        raise _usage(
            "INVALID_SVG_EXTENSION",
            f"{job_id}: svgFile must reference a .svg file.",
        )

    return input_file(
        manifest_dir / relative
    )


def _read_job_svg(
    job: dict[str, Any],
    manifest_dir: Path,
    inputs: list[Path],
) -> str:
    job_id = job["id"]

    has_inline = "svg" in job
    has_file = "svgFile" in job

    if has_inline == has_file:
        raise _usage(
            "INVALID_SVG_SOURCE",
            f"{job_id}: provide exactly one of svg or svgFile.",
        )

    if has_inline:
        raw = job["svg"]

        if not isinstance(raw, str):
            raise _usage(
                "INVALID_SVG_SOURCE",
                f"{job_id}: svg must be a string.",
            )

    else:
        source = _resolve_svg_file(
            manifest_dir,
            job["svgFile"],
            job_id,
        )

        inputs.append(source)

        raw = _read_utf8_file(
            source,
            MAX_SVG_BYTES,
        )

    return sanitize_svg(raw)


def _validate_job_header(
    job: dict[str, Any],
    index: int,
    seen_ids: set[str],
) -> tuple[str, str, int, int]:
    unknown = set(job) - JOB_FIELDS

    if unknown:
        raise _usage(
            "UNKNOWN_JOB_FIELDS",
            (
                f"jobs[{index}] contains unsupported fields: "
                f"{', '.join(sorted(unknown))}"
            ),
        )

    job_id = job.get("id")

    if (
        not isinstance(job_id, str)
        or not JOB_ID_PATTERN.fullmatch(job_id)
    ):
        raise _usage(
            "INVALID_JOB_ID",
            (
                f"jobs[{index}].id must contain 1–80 ASCII letters, "
                "digits, underscores or hyphens and start with a "
                "letter or digit."
            ),
        )

    id_key = job_id.casefold()

    if id_key in seen_ids:
        raise _usage(
            "DUPLICATE_JOB_ID",
            f"Duplicate SVG job ID: {job_id}",
        )

    seen_ids.add(id_key)

    kind = job.get("kind")

    if not isinstance(kind, str) or kind not in SUPPORTED_KINDS:
        raise _usage(
            "INVALID_JOB_KIND",
            (
                f"{job_id}: kind must be complex-svg, "
                "native-shape or verified-export-fallback."
            ),
        )

    reason = job.get("reason")

    if kind == "verified-export-fallback":
        if (
            not isinstance(reason, str)
            or not reason.strip()
        ):
            raise _usage(
                "MISSING_FALLBACK_REASON",
                (
                    f"{job_id}: verified-export-fallback requires "
                    "a non-empty reason describing the observed "
                    "export failure."
                ),
            )

    elif reason is not None and not isinstance(reason, str):
        raise _usage(
            "INVALID_JOB_REASON",
            f"{job_id}: reason must be a string.",
        )

    width = _positive_integer(
        job.get("width"),
        "width",
        job_id,
    )

    height = _positive_integer(
        job.get("height"),
        "height",
        job_id,
    )

    return job_id, kind, width, height


def _worker_timeout(
    unique_job_count: int,
) -> int:
    # Allow browser startup plus bounded per-image processing.
    return min(
        1800,
        60 + unique_job_count * 15,
    )


def _rasterizer_unavailable(
    message: str,
) -> WorkflowIncompleteError:
    return WorkflowIncompleteError(
        "RASTERIZER_UNAVAILABLE",
        message,
    )


def run_rasterizer(
    jobs: list[dict[str, Any]],
    scale: int,
    browser_path: str | None,
) -> dict[str, Any]:
    """Launch exactly one Node process for all unique raster jobs."""

    node = shutil.which("node")

    if node is None:
        raise _rasterizer_unavailable(
            "Node.js was not found on PATH."
        )

    worker = Path(__file__).with_name(
        "rasterize-svg.mjs"
    )

    if not worker.is_file():
        raise _rasterizer_unavailable(
            "The rasterize-svg.mjs worker is missing."
        )

    command = [
        node,
        str(worker.absolute()),
    ]

    if browser_path:
        command.extend(
            [
                "--browser-path",
                browser_path,
            ]
        )

    payload = json.dumps(
        {
            "scale": scale,
            "jobs": jobs,
        },
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    ).encode("utf-8")

    creation_flags = (
        getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if os.name == "nt"
        else 0
    )

    try:
        process = subprocess.run(
            command,
            input=payload,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=_worker_timeout(len(jobs)),
            check=False,
            shell=False,
            creationflags=creation_flags,
        )

    except FileNotFoundError as error:
        raise _rasterizer_unavailable(
            f"Cannot start Node.js: {error}"
        ) from error

    except subprocess.TimeoutExpired as error:
        raise WorkflowCheckError(
            "RASTERIZER_TIMEOUT",
            (
                "Chromium rasterization exceeded the batch timeout "
                f"for {len(jobs)} jobs."
            ),
        ) from error

    stderr = process.stderr.decode(
        "utf-8",
        errors="replace",
    ).strip()

    try:
        result = json.loads(
            process.stdout.decode("utf-8-sig")
        )

    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise WorkflowCheckError(
            "INVALID_RASTERIZER_RESPONSE",
            "The Node rasterizer did not return valid JSON.",
            details={
                "exitCode": process.returncode,
                "stderr": stderr[-2000:],
            },
        ) from error

    if not isinstance(result, dict):
        raise WorkflowCheckError(
            "INVALID_RASTERIZER_RESPONSE",
            "The Node rasterizer must return a JSON object.",
        )

    error_info = result.get("error")

    if not isinstance(error_info, dict):
        error_info = {}

    error_message = str(
        error_info.get("message")
        or stderr
        or "Unknown rasterizer failure."
    )

    if (
        process.returncode == 3
        or result.get("status") == "not_run"
        or error_info.get("code") == "RASTERIZER_UNAVAILABLE"
    ):
        raise _rasterizer_unavailable(
            error_message
        )

    if (
        process.returncode != 0
        or result.get("status") != "passed"
    ):
        raise WorkflowCheckError(
            str(
                error_info.get("code")
                or "RASTERIZER_FAILED"
            ),
            error_message,
            details={
                "exitCode": process.returncode,
                "stderr": stderr[-2000:],
            },
        )

    if result.get("renderedCount") != len(jobs):
        raise WorkflowCheckError(
            "RASTERIZER_COUNT_MISMATCH",
            (
                f"Expected {len(jobs)} rasterized images, "
                f"received {result.get('renderedCount')}."
            ),
        )

    return result


def verify_png(
    path: Path,
    expected_width: int,
    expected_height: int,
    job_id: str,
) -> dict[str, Any]:
    """Validate actual PNG bytes before publishing a rasterized asset."""

    from PIL import Image, UnidentifiedImageError

    size = path.stat().st_size

    if not 0 < size <= MAX_OUTPUT_PNG_BYTES:
        raise WorkflowCheckError(
            "INVALID_RASTER_SIZE",
            (
                f"{job_id}: PNG size is {size} bytes. "
                f"Expected 1..{MAX_OUTPUT_PNG_BYTES} bytes."
            ),
        )

    try:
        with Image.open(path) as image:
            if image.format != "PNG":
                raise WorkflowCheckError(
                    "INVALID_RASTER_FORMAT",
                    f"{job_id}: rasterizer output is not PNG.",
                )

            if image.size != (
                expected_width,
                expected_height,
            ):
                raise WorkflowCheckError(
                    "RASTER_DIMENSION_MISMATCH",
                    (
                        f"{job_id}: expected "
                        f"{expected_width}x{expected_height}, "
                        f"got {image.width}x{image.height}."
                    ),
                )

            if image.mode not in {"RGBA", "RGB"}:
                raise WorkflowCheckError(
                    "RASTER_ALPHA_MISSING",
                    (
                        f"{job_id}: expected an RGBA or RGB PNG, "
                        f"got mode {image.mode}."
                    ),
                )

            needs_rgba_normalization = image.mode == "RGB"
            image.verify()

        # Reopen after verify() to force full pixel decoding.
        with Image.open(path) as image:
            image.load()
            if needs_rgba_normalization:
                # Chromium encodes 100%-opaque screenshots as RGB even with omitBackground:true.
                # Normalize to explicit RGBA so downstream consumers always receive 4-channel PNGs.
                normalized = image.convert("RGBA")
                normalized.info.clear()
                normalized.save(path, format="PNG")
                size = path.stat().st_size
                if not 0 < size <= MAX_OUTPUT_PNG_BYTES:
                    raise WorkflowCheckError(
                        "INVALID_RASTER_SIZE",
                        (
                            f"{job_id}: normalized RGBA PNG size is {size} bytes. "
                            f"Expected 1..{MAX_OUTPUT_PNG_BYTES} bytes."
                        ),
                    )
                alpha_bounds = normalized.getchannel("A").getbbox()
            else:
                alpha_bounds = image.getchannel(
                    "A"
                ).getbbox()

            if alpha_bounds is None:
                raise WorkflowCheckError(
                    "EMPTY_RASTER",
                    f"{job_id}: PNG is completely transparent.",
                )

    except UnidentifiedImageError as error:
        raise WorkflowCheckError(
            "INVALID_RASTER_FORMAT",
            f"{job_id}: invalid PNG data.",
        ) from error

    except OSError as error:
        raise WorkflowCheckError(
            "RASTER_DECODE_FAILED",
            f"{job_id}: cannot decode the rasterized PNG: {error}",
        ) from error

    return {
        "pixelWidth": expected_width,
        "pixelHeight": expected_height,
        "mode": "RGBA",
        "bytes": size,
        "contentBox": list(alpha_bounds),
    }


def run(args: argparse.Namespace) -> dict[str, Any]:
    manifest_path = input_file(
        args.manifest
    )

    out_dir = output_directory(
        args.out_dir
    )

    if (
        isinstance(args.scale, bool)
        or not isinstance(args.scale, int)
        or args.scale <= 0
    ):
        raise _usage(
            "INVALID_SCALE",
            "--scale must be a positive integer.",
        )

    scale = args.scale

    jobs = load_manifest(
        manifest_path
    )

    inputs: list[Path] = [
        manifest_path
    ]

    seen_ids: set[str] = set()

    unique_jobs: dict[str, dict[str, Any]] = {}
    report_jobs: list[dict[str, Any]] = []

    total_unique_pixels = 0
    total_svg_bytes = 0

    native_count = 0
    fallback_count = 0
    deduplicated_count = 0

    for index, job in enumerate(jobs):
        job_id, kind, width, height = _validate_job_header(
            job,
            index,
            seen_ids,
        )

        entry: dict[str, Any] = {
            "id": job_id,
            "kind": kind,
            "width": width,
            "height": height,
        }

        if isinstance(job.get("reason"), str):
            entry["reason"] = job["reason"].strip()

        if kind == "native-shape":
            # Native objects never enter the image-rendering pipeline.
            # Their geometry remains the responsibility of the slide author.
            if "svg" in job and "svgFile" in job:
                raise _usage(
                    "INVALID_SVG_SOURCE",
                    f"{job_id}: svg and svgFile cannot both be supplied.",
                )

            if "svgFile" in job:
                native_source = _resolve_svg_file(
                    manifest_path.parent,
                    job["svgFile"],
                    job_id,
                )
                inputs.append(native_source)

            if "svg" in job and not isinstance(job["svg"], str):
                raise _usage(
                    "INVALID_SVG_SOURCE",
                    f"{job_id}: svg must be a string.",
                )

            entry.update(
                {
                    "status": "skipped_native",
                    "deduplicated": False,
                }
            )

            report_jobs.append(entry)

            native_count += 1
            continue

        if kind == "verified-export-fallback":
            fallback_count += 1

        _check_dimensions(
            width,
            height,
            scale,
            job_id,
        )

        canonical_svg = _read_job_svg(
            job,
            manifest_path.parent,
            inputs,
        )

        digest = raster_key(
            canonical_svg,
            width,
            height,
            scale,
        )

        file_name = f"{digest}.png"

        existing = unique_jobs.get(digest)

        if existing is not None:
            # Never silently reuse a different job in the unlikely event
            # of a cache-key collision.
            if (
                existing["svg"] != canonical_svg
                or existing["width"] != width
                or existing["height"] != height
            ):
                raise WorkflowCheckError(
                    "RASTER_KEY_COLLISION",
                    f"{job_id}: conflicting rasterization cache key.",
                )

            deduplicated = True
            deduplicated_count += 1

            entry["reusedFrom"] = existing["id"]

        else:
            deduplicated = False

            total_unique_pixels += (
                width * height * scale * scale
            )

            total_svg_bytes += len(
                canonical_svg.encode("utf-8")
            )

            if total_unique_pixels > MAX_BATCH_PIXELS:
                raise _usage(
                    "BATCH_PIXEL_LIMIT",
                    (
                        f"Unique raster jobs exceed "
                        f"{MAX_BATCH_PIXELS} total pixels. "
                        "Split the manifest into smaller batches."
                    ),
                )

            if total_svg_bytes > MAX_BATCH_SVG_BYTES:
                raise _usage(
                    "BATCH_SVG_SIZE_LIMIT",
                    (
                        "Unique SVG content exceeds the "
                        "batch input size limit."
                    ),
                )

            unique_jobs[digest] = {
                "id": job_id,
                "svg": canonical_svg,
                "width": width,
                "height": height,
            }

        entry.update(
            {
                "status": "passed",
                "scale": scale,
                "sha1": digest,
                "fileName": file_name,
                "deduplicated": deduplicated,
            }
        )

        report_jobs.append(entry)

    outputs = {
        digest: out_dir / f"{digest}.png"
        for digest in unique_jobs
    }

    # Publish the report last, after all validated image assets.
    outputs["report"] = out_dir / "raster-report.json"

    with staged_outputs(
        outputs,
        inputs,
        overwrite=args.overwrite,
    ) as temporary:
        worker_jobs = [
            {
                **job,
                "outputPath": str(
                    temporary[digest]
                ),
            }
            for digest, job in unique_jobs.items()
        ]

        worker_result: dict[str, Any] = {
            "status": "not_run",
            "renderedCount": 0,
            "reason": "No rasterizable jobs.",
        }

        if worker_jobs:
            worker_result = run_rasterizer(
                worker_jobs,
                scale,
                args.browser_path,
            )

        verified: dict[str, dict[str, Any]] = {}

        for digest, job in unique_jobs.items():
            verified[digest] = verify_png(
                temporary[digest],
                job["width"] * scale,
                job["height"] * scale,
                job["id"],
            )

        for entry in report_jobs:
            digest = entry.get("sha1")

            if digest is not None:
                entry.update(
                    verified[digest]
                )

        report: dict[str, Any] = {
            "command": "svg",
            "status": "passed",
            "scale": scale,
            "inputCount": len(jobs),
            "rasterizedCount": len(unique_jobs),
            "uniqueOutputCount": len(unique_jobs),
            "deduplicatedCount": deduplicated_count,
            "skippedNativeCount": native_count,
            "verifiedFallbackCount": fallback_count,
            "totalOutputBytes": sum(
                item["bytes"]
                for item in verified.values()
            ),
            "worker": {
                "status": worker_result.get("status"),
                "renderedCount": worker_result.get(
                    "renderedCount",
                    0,
                ),
                "browserVersion": worker_result.get(
                    "browserVersion"
                ),
            },
            "jobs": report_jobs,
            "outputs": {
                "report": str(outputs["report"]),
                "directory": str(out_dir),
                "pngFiles": [
                    str(outputs[digest])
                    for digest in unique_jobs
                ],
            },
            "warnings": [],
            "errors": [],
        }

        temporary["report"].write_bytes(
            json_bytes(report)
        )

    return report
