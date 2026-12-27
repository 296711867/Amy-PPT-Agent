"""Amy Designer Workflow command-line entry point."""

from __future__ import annotations

import argparse
import importlib.util
import sys
from contextlib import redirect_stdout
from pathlib import Path
from typing import Any

from common import (
    EXIT_FAILED,
    EXIT_INCOMPLETE,
    EXIT_OK,
    EXIT_USAGE,
    WorkflowError,
    WorkflowIncompleteError,
    WorkflowUsageError,
    emit,
    log,
)


COMMANDS = ("fonts", "frame", "svg", "verify")

STATUS_CODES = {
    "passed": EXIT_OK,
    "failed": EXIT_FAILED,
    "not_run": EXIT_INCOMPLETE,
}


class WorkflowParser(argparse.ArgumentParser):
    """Route argument errors into the normal JSON error contract."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        kwargs["allow_abbrev"] = False
        super().__init__(*args, **kwargs)

    def error(self, message: str) -> None:
        raise WorkflowUsageError(
            "ARGUMENT_ERROR",
            message,
        )


def build_parser() -> WorkflowParser:
    root = WorkflowParser(
        prog="designer-workflow",
        description=(
            "Amy Designer Workflow: offline font preparation, "
            "frame composition, SVG rasterization and delivery verification."
        ),
        epilog=(
            "Normal commands emit one JSON object on stdout. "
            "Diagnostics are written to stderr."
        ),
    )

    commands = root.add_subparsers(
        dest="command",
        required=True,
        metavar="{fonts,frame,svg,verify}",
    )

    fonts = commands.add_parser(
        "fonts",
        help="Prepare aligned Regular and Bold TrueType subsets.",
        description=(
            "Build two static TrueType subsets with identical character "
            "coverage and PowerPoint-compatible style metadata."
        ),
    )

    fonts.add_argument(
        "--regular-source",
        required=True,
        metavar="FILE",
        help="Authorized static or variable TrueType source for Regular.",
    )

    fonts.add_argument(
        "--bold-source",
        required=True,
        metavar="FILE",
        help="Authorized static or variable TrueType source for Bold.",
    )

    fonts.add_argument(
        "--family",
        required=True,
        metavar="NAME",
        help="Target ASCII font family, up to 55 characters.",
    )

    fonts.add_argument(
        "--text-file",
        required=True,
        action="append",
        metavar="FILE",
        help="UTF-8 manuscript text. Repeat to combine multiple files.",
    )

    fonts.add_argument(
        "--extra-chars-file",
        metavar="FILE",
        help="Optional UTF-8 file containing additional required characters.",
    )

    fonts.add_argument(
        "--license-file",
        metavar="FILE",
        help="Recommended original copyright and font license file.",
    )

    fonts.add_argument(
        "--out-dir",
        required=True,
        metavar="DIR",
        help="Directory for both TTF files and font-report.json.",
    )

    fonts.add_argument(
        "--regular-wght",
        type=float,
        default=400.0,
        metavar="NUMBER",
        help="Variable-font source wght value for Regular. Default: 400.",
    )

    fonts.add_argument(
        "--bold-wght",
        type=float,
        default=700.0,
        metavar="NUMBER",
        help="Variable-font source wght value for Bold. Default: 700.",
    )

    fonts.add_argument(
        "--max-size-mib",
        type=float,
        default=20.0,
        metavar="MIB",
        help="Maximum size per output TTF, up to 20 MiB. Default: 20.",
    )

    frame = commands.add_parser(
        "frame",
        help="Composite a photo into a closed alpha window.",
        description=(
            "Detect the connected transparent window in a hand-drawn "
            "frame and generate a masked composite and inspection preview."
        ),
    )

    frame.add_argument(
        "--frame",
        required=True,
        metavar="FILE",
        help="Frame image containing an alpha channel.",
    )

    frame.add_argument(
        "--photo",
        required=True,
        metavar="FILE",
        help="Source photo or prepared artwork.",
    )

    frame.add_argument(
        "--output",
        required=True,
        metavar="PNG",
        help="Output PNG. Also writes .mask.png and .preview.png.",
    )

    frame.add_argument(
        "--seed",
        type=int,
        nargs=2,
        metavar=("X", "Y"),
        help="Window seed in frame pixels. Default: canvas center.",
    )

    frame.add_argument(
        "--alpha-threshold",
        type=int,
        default=32,
        metavar="ALPHA",
        help="Transparent-pixel threshold from 0 to 255. Default: 32.",
    )

    frame.add_argument(
        "--fit",
        choices=("cover", "contain"),
        default="cover",
        help="Photo fitting strategy. Default: cover.",
    )

    frame.add_argument(
        "--bleed-px",
        type=int,
        choices=(0, 1, 2),
        default=2,
        help="Edge bleed into the frame anti-aliasing band. Default: 2.",
    )

    svg = commands.add_parser(
        "svg",
        help="Rasterize selected complex SVG artwork.",
        description=(
            "Process a JSON job manifest using local Chromium and "
            "deduplicate matching transparent PNG outputs."
        ),
    )

    svg.add_argument(
        "--manifest",
        required=True,
        metavar="FILE",
        help="UTF-8 JSON SVG job manifest.",
    )

    svg.add_argument(
        "--out-dir",
        required=True,
        metavar="DIR",
        help="Directory for PNG assets and raster-report.json.",
    )

    svg.add_argument(
        "--scale",
        type=int,
        default=3,
        metavar="INTEGER",
        help="Positive rasterization scale. Default: 3.",
    )

    svg.add_argument(
        "--browser-path",
        metavar="FILE",
        help="Optional local Chrome or Edge executable.",
    )

    verify = commands.add_parser(
        "verify",
        help="Verify editable PPTX delivery and PowerPoint round trips.",
        description=(
            "Check PPTX structure, Chromium preview coverage, native "
            "PowerPoint rendering, editing and local visual evidence."
        ),
    )

    verify.add_argument(
        "--pptx",
        required=True,
        metavar="FILE",
        help="Exported editable PPTX.",
    )

    verify.add_argument(
        "--chromium-dir",
        required=True,
        metavar="DIR",
        help="Matching Chromium preview directory.",
    )

    verify.add_argument(
        "--plan",
        required=True,
        metavar="FILE",
        help="UTF-8 JSON verification plan.",
    )

    verify.add_argument(
        "--out-dir",
        required=True,
        metavar="DIR",
        help="Private verification output directory.",
    )

    verify.add_argument(
        "--delivery",
        choices=("draft", "final"),
        default="final",
        help="Delivery mode. Default: final.",
    )

    for command in (fonts, frame, svg, verify):
        command.add_argument(
            "--overwrite",
            action="store_true",
            help="Replace existing output files. Input files remain protected.",
        )

    return root


def dispatch(args: argparse.Namespace) -> dict[str, Any]:
    """Load only the exact local implementation selected by the user."""

    name = args.command

    if name not in COMMANDS:
        raise WorkflowUsageError(
            "UNKNOWN_COMMAND",
            f"Unknown workflow command: {name}",
        )

    module_path = Path(__file__).with_name(f"{name}.py")

    if not module_path.is_file():
        raise WorkflowIncompleteError(
            "MODULE_UNAVAILABLE",
            f"The local workflow module is unavailable: {module_path.name}",
            details={
                "command": name,
                "module": module_path.name,
            },
        )

    spec = importlib.util.spec_from_file_location(
        f"_amy_designer_workflow_{name}",
        module_path,
    )

    if spec is None or spec.loader is None:
        raise WorkflowUsageError(
            "MODULE_IMPORT_ERROR",
            f"Cannot load workflow module: {module_path.name}",
        )

    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)

    result = module.run(args)

    if not isinstance(result, dict):
        raise TypeError(
            f"{module_path.name} must return a dictionary from run()."
        )

    return result


def dependency_error(
    command: str | None,
    error: ImportError,
) -> WorkflowError:
    """Translate dependency failures into a stable CLI error."""

    dependency = error.name or "unknown"

    message = (
        f"Cannot import dependency '{dependency}': {error}. "
        "Install the required packages with "
        "python -m pip install -r scripts/designer-workflow/requirements.txt"
    )

    details = {
        "dependency": dependency,
        "command": command,
    }

    if command == "verify":
        return WorkflowIncompleteError(
            "DEPENDENCY_UNAVAILABLE",
            message,
            details=details,
        )

    return WorkflowUsageError(
        "DEPENDENCY_MISSING",
        message,
        details=details,
    )


def report_error(
    command: str | None,
    error: WorkflowError,
) -> int:
    status = (
        "not_run"
        if error.exit_code == EXIT_INCOMPLETE
        else "failed"
    )

    log(f"{error.code}: {error}")

    report: dict[str, Any] = {
        "command": command,
        "status": status,
        "outputs": {},
        "warnings": [],
        "errors": [error.as_dict()],
    }

    if command == "verify" and status == "not_run":
        report["checks"] = {
            "verification": {
                "status": "not_run",
                "reason": error.code,
            }
        }

    emit(report)
    return error.exit_code


def main(argv: list[str] | None = None) -> int:
    tokens = sys.argv[1:] if argv is None else argv

    command = (
        tokens[0]
        if tokens and tokens[0] in COMMANDS
        else None
    )

    try:
        args = build_parser().parse_args(tokens)

        if args.command == "svg" and args.scale <= 0:
            raise WorkflowUsageError(
                "INVALID_SCALE",
                "--scale must be a positive integer.",
            )

        # Third-party libraries occasionally print diagnostics to stdout.
        # Keep the public stdout contract restricted to one JSON object.
        with redirect_stdout(sys.stderr):
            result = dispatch(args)

        status = result.get("status", "passed")

        if status not in STATUS_CODES:
            raise ValueError(
                f"Unexpected workflow result status: {status!r}"
            )

        report = {
            "outputs": {},
            "warnings": [],
            "errors": [],
            **result,
            "command": args.command,
            "status": status,
        }

        emit(report)

        return STATUS_CODES[status]

    except WorkflowError as error:
        return report_error(command, error)

    except ImportError as error:
        return report_error(
            command,
            dependency_error(command, error),
        )

    except UnicodeDecodeError as error:
        return report_error(
            command,
            WorkflowUsageError(
                "INVALID_TEXT_ENCODING",
                f"Expected UTF-8 text: {error}",
            ),
        )

    except OSError as error:
        return report_error(
            command,
            WorkflowError(
                "FILESYSTEM_OR_IO_ERROR",
                str(error),
            ),
        )

    except Exception as error:
        # One process-boundary handler preserves the JSON contract for
        # third-party parser and codec exceptions. No operation is retried.
        return report_error(
            command,
            WorkflowError(
                "PROCESSING_ERROR",
                str(error) or type(error).__name__,
                details={
                    "exceptionType": type(error).__name__,
                },
            ),
        )


if __name__ == "__main__":
    raise SystemExit(main())
