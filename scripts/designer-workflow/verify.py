"""Amy Designer Workflow — editable PPTX delivery verification.

Checks:
    ooxml
    chromiumCoverage
    powerpointRender
    fontEmbedding
    fontNotPreinstalled
    editReopen
    regionContrast
    comparisons

Python >= 3.10.

PowerPoint automation uses Windows PowerShell and native COM.
No pywin32 or additional npm package is required.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import posixpath
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from PIL import Image, ImageDraw, ImageStat

from common import (
    WorkflowCheckError,
    WorkflowError,
    WorkflowIncompleteError,
    WorkflowUsageError,
    input_file,
    json_bytes,
    output_directory,
    safe_path,
    staged_outputs,
)


IS_WINDOWS = sys.platform == "win32"

DEFAULT_CANVAS = (1600, 900)

MAX_PLAN_BYTES = 4 * 1024 * 1024
MAX_ZIP_ENTRIES = 8192
MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024
MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024
MAX_XML_BYTES = 12 * 1024 * 1024

MAX_CANVAS_DIMENSION = 8192
MAX_CANVAS_PIXELS = 32 * 1024 * 1024
MAX_PAGE_COUNT = 1000
MAX_REGION_COUNT = 2048

FONT_STYLES = (
    "regular",
    "bold",
    "italic",
    "boldItalic",
)

CHECK_NAMES = (
    "ooxml",
    "chromiumCoverage",
    "powerpointRender",
    "fontEmbedding",
    "fontNotPreinstalled",
    "editReopen",
    "regionContrast",
    "comparisons",
)

VALID_STATUSES = frozenset(
    {"passed", "failed", "not_run"}
)

P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
R_NS = (
    "http://schemas.openxmlformats.org/"
    "officeDocument/2006/relationships"
)

REGISTRY_FONT_KEY = (
    r"Software\Microsoft\Windows NT\CurrentVersion\Fonts"
)

SLIDE_XML_PATTERN = re.compile(
    r"ppt/slides/slide([1-9][0-9]*)\.xml"
)

FONT_FILE_PATTERN = re.compile(
    r"ppt/fonts/[^/]+\.fntdata",
    re.IGNORECASE,
)

PREVIEW_PATTERN = re.compile(
    r"(?:slide|page)[-_]([0-9]+)\.png",
    re.IGNORECASE,
)

REGION_ID_PATTERN = re.compile(
    r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}"
)

FORBIDDEN_XML_PATTERN = re.compile(
    r"<!\s*(?:DOCTYPE|ENTITY)",
    re.IGNORECASE,
)

Rect = tuple[int, int, int, int]
Canvas = tuple[int, int]
CheckResult = dict[str, Any]


# ---------------------------------------------------------------------------
# Status and error contracts
# ---------------------------------------------------------------------------


def passed(**fields: Any) -> CheckResult:
    return {
        "status": "passed",
        **fields,
    }


def failed(
    reason: str,
    **fields: Any,
) -> CheckResult:
    return {
        "status": "failed",
        "reason": reason,
        **fields,
    }


def not_run(
    reason: str,
    **fields: Any,
) -> CheckResult:
    return {
        "status": "not_run",
        "reason": reason,
        **fields,
    }


def exception_result(error: Exception) -> CheckResult:
    """Convert an isolated check failure into report evidence."""

    if isinstance(error, WorkflowIncompleteError):
        return not_run(
            error.code,
            message=str(error),
            details=error.details,
        )

    if isinstance(error, WorkflowError):
        return failed(
            error.code,
            message=str(error),
            details=error.details,
        )

    return failed(
        type(error).__name__,
        message=str(error),
    )


def execute_check(
    operation: Callable[..., CheckResult],
    *args: Any,
    **kwargs: Any,
) -> CheckResult:
    """Run one independent check without hiding failures in other checks."""

    try:
        result = operation(*args, **kwargs)

        if result.get("status") not in VALID_STATUSES:
            raise ValueError(
                "A verification check returned an invalid status."
            )

        return result

    except Exception as error:
        # This is the verification boundary. Preserve the failure and allow
        # independent checks to continue collecting evidence.
        return exception_result(error)


def aggregate_status(
    checks: Mapping[str, Mapping[str, Any]],
    delivery: str = "final",
) -> str:
    """Aggregate with failure precedence and honest draft/final semantics."""

    if delivery not in {"draft", "final"}:
        raise WorkflowUsageError(
            "INVALID_DELIVERY",
            "delivery must be draft or final.",
        )

    if not checks:
        return "not_run"

    for name, result in checks.items():
        status = result.get("status")

        if status not in VALID_STATUSES:
            raise ValueError(
                f"Invalid check status for {name}: {status!r}"
            )

    if any(
        result["status"] == "failed"
        for result in checks.values()
    ):
        return "failed"

    if delivery == "final":
        for name, result in checks.items():
            if result["status"] != "not_run":
                continue

            if (
                name == "editReopen"
                and result.get("reason") == "NOT_CONFIGURED"
            ):
                continue

            return "not_run"

    return "passed"


# ---------------------------------------------------------------------------
# Verification plan
# ---------------------------------------------------------------------------


def _positive_integer(
    value: Any,
    label: str,
) -> int:
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value <= 0
    ):
        raise WorkflowUsageError(
            "INVALID_PLAN_INTEGER",
            f"{label} must be a positive integer.",
        )

    return value


def _number(
    value: Any,
    label: str,
    minimum: float,
    maximum: float,
) -> float:
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
        or not minimum <= value <= maximum
    ):
        raise WorkflowUsageError(
            "INVALID_PLAN_NUMBER",
            (
                f"{label} must be a finite number "
                f"between {minimum} and {maximum}."
            ),
        )

    return float(value)


def _text(
    value: Any,
    label: str,
) -> str:
    if (
        not isinstance(value, str)
        or not value.strip()
        or "\x00" in value
    ):
        raise WorkflowUsageError(
            "INVALID_PLAN_TEXT",
            f"{label} must be a non-empty string.",
        )

    return value


def _validate_page(
    value: Any,
    page_count: int,
    label: str,
) -> int:
    page = _positive_integer(
        value,
        label,
    )

    if page > page_count:
        raise WorkflowUsageError(
            "PAGE_OUT_OF_RANGE",
            f"{label} exceeds pageCount={page_count}.",
        )

    return page


def _validate_rect(
    value: Any,
    canvas: Canvas,
    label: str,
) -> Rect:
    if (
        not isinstance(value, (list, tuple))
        or len(value) != 4
        or any(
            isinstance(item, bool)
            or not isinstance(item, int)
            for item in value
        )
    ):
        raise WorkflowUsageError(
            "INVALID_REGION_RECT",
            f"{label} must contain four integer values [x, y, w, h].",
        )

    x, y, width, height = value

    if (
        x < 0
        or y < 0
        or width <= 0
        or height <= 0
        or x + width > canvas[0]
        or y + height > canvas[1]
    ):
        raise WorkflowUsageError(
            "REGION_OUT_OF_BOUNDS",
            f"{label} is outside the {canvas[0]}x{canvas[1]} canvas.",
        )

    return x, y, width, height


def _unique_object(
    pairs: list[tuple[str, Any]],
) -> dict[str, Any]:
    result: dict[str, Any] = {}

    for key, value in pairs:
        if key in result:
            raise WorkflowUsageError(
                "DUPLICATE_JSON_KEY",
                f"Duplicate verification-plan key: {key}",
            )

        result[key] = value

    return result


def _reject_json_constant(value: str) -> None:
    raise WorkflowUsageError(
        "INVALID_JSON_NUMBER",
        f"Invalid JSON numeric constant: {value}",
    )


def load_plan(path: Path) -> dict[str, Any]:
    """Validate and normalize the frozen verification-plan schema."""

    if path.stat().st_size > MAX_PLAN_BYTES:
        raise WorkflowUsageError(
            "PLAN_TOO_LARGE",
            f"Verification plan exceeds {MAX_PLAN_BYTES} bytes.",
        )

    try:
        raw = json.loads(
            path.read_text(encoding="utf-8-sig"),
            object_pairs_hook=_unique_object,
            parse_constant=_reject_json_constant,
        )

    except json.JSONDecodeError as error:
        raise WorkflowUsageError(
            "INVALID_PLAN_JSON",
            (
                f"Invalid JSON at line {error.lineno}, "
                f"column {error.colno}: {error.msg}"
            ),
        ) from error

    if not isinstance(raw, dict):
        raise WorkflowUsageError(
            "INVALID_PLAN",
            "The verification plan must be an object.",
        )

    allowed = {
        "pageCount",
        "canvas",
        "expectedFonts",
        "editProbe",
        "regions",
    }

    unknown = set(raw) - allowed

    if unknown:
        raise WorkflowUsageError(
            "UNKNOWN_PLAN_FIELDS",
            f"Unknown plan fields: {', '.join(sorted(unknown))}",
        )

    page_count = _positive_integer(
        raw.get("pageCount"),
        "pageCount",
    )

    if page_count > MAX_PAGE_COUNT:
        raise WorkflowUsageError(
            "PAGE_COUNT_LIMIT",
            f"pageCount exceeds {MAX_PAGE_COUNT}.",
        )

    raw_canvas = raw.get(
        "canvas",
        list(DEFAULT_CANVAS),
    )

    if (
        not isinstance(raw_canvas, list)
        or len(raw_canvas) != 2
    ):
        raise WorkflowUsageError(
            "INVALID_CANVAS",
            "canvas must be [width, height].",
        )

    canvas = (
        _positive_integer(raw_canvas[0], "canvas.width"),
        _positive_integer(raw_canvas[1], "canvas.height"),
    )

    if (
        max(canvas) > MAX_CANVAS_DIMENSION
        or canvas[0] * canvas[1] > MAX_CANVAS_PIXELS
    ):
        raise WorkflowUsageError(
            "CANVAS_LIMIT",
            "Verification canvas exceeds the supported dimensions.",
        )

    raw_fonts = raw.get("expectedFonts", [])

    if not isinstance(raw_fonts, list):
        raise WorkflowUsageError(
            "INVALID_EXPECTED_FONTS",
            "expectedFonts must be an array.",
        )

    expected_fonts: list[dict[str, Any]] = []
    seen_families: set[str] = set()

    for index, entry in enumerate(raw_fonts):
        if not isinstance(entry, dict):
            raise WorkflowUsageError(
                "INVALID_EXPECTED_FONT",
                f"expectedFonts[{index}] must be an object.",
            )

        if set(entry) - {
            "family",
            "styles",
            "requireUninstalled",
        }:
            raise WorkflowUsageError(
                "UNKNOWN_FONT_FIELDS",
                f"Unsupported fields in expectedFonts[{index}].",
            )

        family = _text(
            entry.get("family"),
            f"expectedFonts[{index}].family",
        ).strip()

        if family.casefold() in seen_families:
            raise WorkflowUsageError(
                "DUPLICATE_FONT",
                f"Duplicate expected font family: {family}",
            )

        seen_families.add(family.casefold())

        styles = entry.get("styles", ["regular"])

        if (
            not isinstance(styles, list)
            or not styles
            or any(
                not isinstance(style, str)
                or style not in FONT_STYLES
                for style in styles
            )
            or len(set(styles)) != len(styles)
        ):
            raise WorkflowUsageError(
                "INVALID_FONT_STYLES",
                f"Invalid font styles for {family}.",
            )

        require_uninstalled = entry.get(
            "requireUninstalled",
            False,
        )

        if not isinstance(require_uninstalled, bool):
            raise WorkflowUsageError(
                "INVALID_FONT_REQUIREMENT",
                f"{family}.requireUninstalled must be boolean.",
            )

        expected_fonts.append(
            {
                "family": family,
                "styles": styles,
                "requireUninstalled": require_uninstalled,
            }
        )

    edit = raw.get("editProbe")

    if edit is not None:
        if not isinstance(edit, dict):
            raise WorkflowUsageError(
                "INVALID_EDIT_PROBE",
                "editProbe must be an object.",
            )

        if set(edit) - {
            "page",
            "shapeName",
            "matchText",
            "appendText",
            "expectedFamily",
        }:
            raise WorkflowUsageError(
                "UNKNOWN_EDIT_FIELDS",
                "editProbe contains unsupported fields.",
            )

        edit_page = _validate_page(
            edit.get("page"),
            page_count,
            "editProbe.page",
        )

        append_text = _text(
            edit.get("appendText"),
            "editProbe.appendText",
        )

        if (
            len(append_text) > 256
            or any(
                ord(char) < 32
                for char in append_text
            )
        ):
            raise WorkflowUsageError(
                "INVALID_APPEND_TEXT",
                "appendText must be plain text of at most 256 characters.",
            )

        normalized_edit = {
            "page": edit_page,
            "appendText": append_text,
            "expectedFamily": _text(
                edit.get("expectedFamily"),
                "editProbe.expectedFamily",
            ).strip(),
            "shapeName": None,
            "matchText": None,
        }

        for field in ("shapeName", "matchText"):
            if field in edit:
                normalized_edit[field] = _text(
                    edit[field],
                    f"editProbe.{field}",
                )

        edit = normalized_edit

    raw_regions = raw.get("regions", [])

    if (
        not isinstance(raw_regions, list)
        or len(raw_regions) > MAX_REGION_COUNT
    ):
        raise WorkflowUsageError(
            "INVALID_REGIONS",
            f"regions must contain at most {MAX_REGION_COUNT} entries.",
        )

    regions: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for index, region in enumerate(raw_regions):
        if not isinstance(region, dict):
            raise WorkflowUsageError(
                "INVALID_REGION",
                f"regions[{index}] must be an object.",
            )

        if set(region) - {
            "id",
            "page",
            "target",
            "background",
            "minDelta",
            "maxCrossRenderDelta",
            "minSegmentPassRatio",
        }:
            raise WorkflowUsageError(
                "UNKNOWN_REGION_FIELDS",
                f"Unsupported fields in regions[{index}].",
            )

        region_id = region.get("id")

        if (
            not isinstance(region_id, str)
            or not REGION_ID_PATTERN.fullmatch(region_id)
        ):
            raise WorkflowUsageError(
                "INVALID_REGION_ID",
                f"Invalid region ID at index {index}.",
            )

        if region_id.casefold() in seen_ids:
            raise WorkflowUsageError(
                "DUPLICATE_REGION_ID",
                f"Duplicate region ID: {region_id}",
            )

        seen_ids.add(region_id.casefold())

        item = {
            "id": region_id,
            "page": _validate_page(
                region.get("page"),
                page_count,
                f"{region_id}.page",
            ),
            "target": list(
                _validate_rect(
                    region.get("target"),
                    canvas,
                    f"{region_id}.target",
                )
            ),
            "background": list(
                _validate_rect(
                    region.get("background"),
                    canvas,
                    f"{region_id}.background",
                )
            ),
            "minDelta": _number(
                region.get("minDelta"),
                f"{region_id}.minDelta",
                0,
                255,
            ),
            "minSegmentPassRatio": _number(
                region.get("minSegmentPassRatio", 0.75),
                f"{region_id}.minSegmentPassRatio",
                0,
                1,
            ),
        }

        if "maxCrossRenderDelta" in region:
            item["maxCrossRenderDelta"] = _number(
                region["maxCrossRenderDelta"],
                f"{region_id}.maxCrossRenderDelta",
                0,
                255,
            )

        regions.append(item)

    return {
        "pageCount": page_count,
        "canvas": list(canvas),
        "expectedFonts": expected_fonts,
        "editProbe": edit,
        "regions": regions,
    }


# ---------------------------------------------------------------------------
# OOXML inspection
# ---------------------------------------------------------------------------


def _validate_archive(
    archive: zipfile.ZipFile,
) -> None:
    entries = archive.infolist()

    if len(entries) > MAX_ZIP_ENTRIES:
        raise WorkflowCheckError(
            "ZIP_ENTRY_LIMIT",
            f"PPTX contains more than {MAX_ZIP_ENTRIES} entries.",
        )

    total = 0
    seen: set[str] = set()

    for entry in entries:
        raw = entry.orig_filename
        name = unquote(raw).replace("\\", "/")

        if (
            not name
            or "\x00" in name
            or name.startswith("/")
            or ":" in name
            or ".." in name.split("/")
            or stat.S_ISLNK(entry.external_attr >> 16)
        ):
            raise WorkflowCheckError(
                "UNSAFE_ZIP_ENTRY",
                "PPTX contains an unsafe ZIP entry.",
            )

        normalized = unicodedata.normalize(
            "NFC",
            posixpath.normpath(name),
        ).casefold()

        if normalized in seen:
            raise WorkflowCheckError(
                "DUPLICATE_ZIP_ENTRY",
                f"Duplicate ZIP entry: {name}",
            )

        seen.add(normalized)

        if entry.flag_bits & 0x1:
            raise WorkflowCheckError(
                "ENCRYPTED_ZIP_ENTRY",
                "Encrypted PPTX entries are not supported.",
            )

        if entry.file_size > MAX_ZIP_ENTRY_BYTES:
            raise WorkflowCheckError(
                "ZIP_ENTRY_SIZE_LIMIT",
                f"ZIP entry exceeds its size budget: {name}",
            )

        total += entry.file_size

        if total > MAX_ZIP_TOTAL_BYTES:
            raise WorkflowCheckError(
                "ZIP_TOTAL_SIZE_LIMIT",
                "PPTX exceeds the total uncompressed size budget.",
            )


def _read_part(
    archive: zipfile.ZipFile,
    name: str,
    limit: int,
) -> bytes:
    try:
        info = archive.getinfo(name)
    except KeyError as error:
        raise WorkflowCheckError(
            "MISSING_OOXML_PART",
            f"Missing OOXML part: {name}",
        ) from error

    if info.file_size > limit:
        raise WorkflowCheckError(
            "OOXML_PART_TOO_LARGE",
            f"OOXML part exceeds the size limit: {name}",
        )

    with archive.open(info, "r") as stream:
        data = stream.read(limit + 1)

    if len(data) > limit:
        raise WorkflowCheckError(
            "OOXML_PART_TOO_LARGE",
            f"OOXML part exceeded its decompression limit: {name}",
        )

    return data


def _read_xml(
    archive: zipfile.ZipFile,
    name: str,
) -> ET.Element:
    data = _read_part(
        archive,
        name,
        MAX_XML_BYTES,
    )

    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise WorkflowCheckError(
            "INVALID_OOXML_ENCODING",
            f"Expected UTF-8 XML: {name}",
        ) from error

    if (
        "\x00" in text
        or FORBIDDEN_XML_PATTERN.search(text)
    ):
        raise WorkflowCheckError(
            "UNSAFE_OOXML_XML",
            f"Unsafe XML declaration in {name}.",
        )

    try:
        return ET.fromstring(text)
    except ET.ParseError as error:
        raise WorkflowCheckError(
            "INVALID_OOXML_XML",
            f"Cannot parse {name}: {error}",
        ) from error


def _presentation_relationships(
    archive: zipfile.ZipFile,
) -> dict[str, str]:
    root = _read_xml(
        archive,
        "ppt/_rels/presentation.xml.rels",
    )

    relationships: dict[str, str] = {}

    for relationship in root:
        if relationship.tag.rsplit("}", 1)[-1] != "Relationship":
            continue

        if relationship.get("TargetMode", "").casefold() == "external":
            continue

        identifier = relationship.get("Id", "")
        target = relationship.get("Target", "")

        if (
            not identifier
            or identifier in relationships
            or not target
        ):
            raise WorkflowCheckError(
                "INVALID_OOXML_RELATIONSHIP",
                "Invalid or duplicate presentation relationship.",
            )

        target = unquote(target).replace("\\", "/")

        if (
            "\x00" in target
            or ":" in target
            or target.startswith("//")
        ):
            raise WorkflowCheckError(
                "UNSAFE_OOXML_RELATIONSHIP",
                f"Unsafe target in relationship {identifier}.",
            )

        if target.startswith("/"):
            resolved = posixpath.normpath(
                target.lstrip("/")
            )
        else:
            resolved = posixpath.normpath(
                posixpath.join("ppt", target)
            )

        if (
            not resolved
            or resolved == ".."
            or resolved.startswith("../")
        ):
            raise WorkflowCheckError(
                "UNSAFE_OOXML_RELATIONSHIP",
                f"Relationship escapes its package: {identifier}",
            )

        relationships[identifier] = resolved

    return relationships


def _resolve_relationship(
    element: ET.Element,
    relationships: Mapping[str, str],
) -> str | None:
    relationship_id = element.get(
        f"{{{R_NS}}}id"
    )

    if not relationship_id:
        return None

    return relationships.get(
        relationship_id
    )


def _font_key(value: str) -> str:
    return " ".join(
        unicodedata.normalize(
            "NFKC",
            value,
        ).split()
    ).casefold()


def _expected_font_errors(
    expected_fonts: Sequence[Mapping[str, Any]],
    slots: Mapping[str, Mapping[str, str]],
    used_typefaces: Sequence[str],
) -> list[str]:
    normalized_slots = {
        _font_key(name): styles
        for name, styles in slots.items()
    }

    reference_keys = {
        _font_key(name)
        for name in used_typefaces
    }

    errors: list[str] = []

    for expected in expected_fonts:
        family = expected["family"]
        key = _font_key(family)

        actual = normalized_slots.get(
            key,
            {},
        )

        for style in expected.get("styles", ["regular"]):
            if style not in actual:
                errors.append(
                    f"Missing embedded font slot: {family}.{style}"
                )

        if key not in reference_keys:
            errors.append(
                f"Font family not referenced by slide text: {family}"
            )

    return errors


def inspect_ooxml(
    pptx: Path,
    plan: Mapping[str, Any],
) -> CheckResult:
    """Inspect real OOXML relationships, text runs and font payloads.

    The ZIP archive is read without extracting any member.
    """

    errors: list[str] = []
    font_errors: list[str] = []

    with zipfile.ZipFile(pptx, "r") as archive:
        _validate_archive(archive)

        presentation = _read_xml(
            archive,
            "ppt/presentation.xml",
        )

        relationships = _presentation_relationships(
            archive
        )

        names = set(
            archive.namelist()
        )

        slide_parts = {
            name
            for name in names
            if SLIDE_XML_PATTERN.fullmatch(name)
        }

        slide_references = presentation.findall(
            f"{{{P_NS}}}sldIdLst/{{{P_NS}}}sldId"
        )

        ordered_slides: list[str] = []

        for slide_reference in slide_references:
            target = _resolve_relationship(
                slide_reference,
                relationships,
            )

            if target is None or target not in slide_parts:
                raise WorkflowCheckError(
                    "INVALID_SLIDE_RELATIONSHIP",
                    "A presentation slide relationship is missing or invalid.",
                )

            ordered_slides.append(target)

        if (
            len(ordered_slides) != len(slide_parts)
            or set(ordered_slides) != slide_parts
        ):
            raise WorkflowCheckError(
                "SLIDE_RELATIONSHIP_MISMATCH",
                (
                    "The slide list does not match the physical "
                    "slide XML parts."
                ),
            )

        if len(ordered_slides) != plan["pageCount"]:
            errors.append(
                (
                    f"Expected {plan['pageCount']} slides, "
                    f"found {len(ordered_slides)}."
                )
            )

        font_files = sorted(
            name
            for name in names
            if FONT_FILE_PATTERN.fullmatch(name)
        )

        font_file_set = set(font_files)

        embedded_slots: dict[
            str,
            dict[str, str],
        ] = {}

        checked_payloads: set[str] = set()

        for entry in presentation.findall(
            f"{{{P_NS}}}embeddedFontLst/"
            f"{{{P_NS}}}embeddedFont"
        ):
            font_node = entry.find(
                f"{{{P_NS}}}font"
            )

            family = (
                font_node.get("typeface", "").strip()
                if font_node is not None
                else ""
            )

            if not family:
                font_errors.append(
                    "Embedded font entry has no typeface."
                )
                continue

            if family in embedded_slots:
                font_errors.append(
                    f"Duplicate embedded font family: {family}"
                )
                continue

            actual_styles: dict[str, str] = {}

            for style in FONT_STYLES:
                elements = entry.findall(
                    f"{{{P_NS}}}{style}"
                )

                if len(elements) > 1:
                    font_errors.append(
                        f"Duplicate font slot: {family}.{style}"
                    )
                    continue

                if not elements:
                    continue

                payload = _resolve_relationship(
                    elements[0],
                    relationships,
                )

                if payload is None or payload not in font_file_set:
                    font_errors.append(
                        f"Missing font payload: {family}.{style}"
                    )
                    continue

                if payload not in checked_payloads:
                    data = _read_part(
                        archive,
                        payload,
                        MAX_ZIP_ENTRY_BYTES,
                    )

                    if not data:
                        font_errors.append(
                            f"Empty embedded font payload: {payload}"
                        )
                        continue

                    checked_payloads.add(payload)

                actual_styles[style] = payload

            embedded_slots[family] = actual_styles

        slides: list[dict[str, Any]] = []
        used_typefaces: set[str] = set()

        total_runs = 0
        empty_text_pages: list[int] = []

        edit_probe = plan.get("editProbe")
        probe_absent: bool | None = None

        for page_number, slide_part in enumerate(
            ordered_slides,
            start=1,
        ):
            slide_xml = _read_xml(
                archive,
                slide_part,
            )

            texts = [
                element.text or ""
                for element in slide_xml.iter(
                    f"{{{A_NS}}}t"
                )
            ]

            editable_runs = sum(
                1
                for text in texts
                if text.strip()
            )

            if editable_runs == 0:
                empty_text_pages.append(
                    page_number
                )

            page_typefaces: set[str] = set()

            for tag in ("latin", "ea"):
                for element in slide_xml.iter(
                    f"{{{A_NS}}}{tag}"
                ):
                    family = element.get(
                        "typeface",
                        "",
                    ).strip()

                    if family and not family.startswith("+"):
                        page_typefaces.add(family)

            used_typefaces.update(
                page_typefaces
            )

            total_runs += editable_runs

            slides.append(
                {
                    "page": page_number,
                    "part": slide_part,
                    "editableTextRuns": editable_runs,
                    "usedTypefaces": sorted(
                        page_typefaces
                    ),
                }
            )

            if (
                edit_probe
                and edit_probe["page"] == page_number
            ):
                probe_absent = (
                    edit_probe["appendText"]
                    not in "".join(texts)
                )

        if total_runs == 0:
            errors.append(
                "No native editable text runs were found."
            )

        font_errors.extend(
            _expected_font_errors(
                plan.get("expectedFonts", []),
                embedded_slots,
                sorted(used_typefaces),
            )
        )

        errors.extend(font_errors)

        embedded_fonts = [
            {
                "typeface": family,
                "hasRegular": "regular" in styles,
                "hasBold": "bold" in styles,
                "hasItalic": "italic" in styles,
                "hasBoldItalic": "boldItalic" in styles,
                "slots": styles,
            }
            for family, styles in embedded_slots.items()
        ]

        warnings: list[str] = []

        if empty_text_pages:
            warnings.append(
                (
                    "Pages without editable text require visual review: "
                    + ", ".join(map(str, empty_text_pages))
                )
            )

        orphan_font_files = sorted(
            font_file_set - checked_payloads
        )

        if orphan_font_files:
            warnings.append(
                "The archive contains unreferenced font payloads."
            )

        return {
            "status": "failed" if errors else "passed",
            "structurallyReadable": True,
            "slideCount": len(ordered_slides),
            "expectedPageCount": plan["pageCount"],
            "slides": slides,
            "editableTextRuns": [
                slide["editableTextRuns"]
                for slide in slides
            ],
            "totalEditableTextRuns": total_runs,
            "pagesWithoutEditableText": empty_text_pages,
            "embeddedFontCount": len(font_files),
            "embeddedFontFiles": font_files,
            "embeddedFonts": embedded_fonts,
            "unreferencedFontFiles": orphan_font_files,
            "usedTypefaces": sorted(used_typefaces),
            "fontErrors": font_errors,
            "probeTextAbsent": probe_absent,
            "warnings": warnings,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# PNG discovery and loading
# ---------------------------------------------------------------------------


def _validate_png(
    path: Path,
    canvas: Canvas,
) -> None:
    with Image.open(path) as image:
        if image.format != "PNG":
            raise WorkflowCheckError(
                "INVALID_PREVIEW_FORMAT",
                f"Expected PNG: {path.name}",
            )

        if image.size != canvas:
            raise WorkflowCheckError(
                "PREVIEW_SIZE_MISMATCH",
                (
                    f"{path.name}: expected {canvas[0]}x{canvas[1]}, "
                    f"got {image.width}x{image.height}."
                ),
            )

        image.load()


def _load_rgb(path: Path) -> Image.Image:
    """Decode a slide image over a white presentation background."""

    with Image.open(path) as source:
        if source.format != "PNG":
            raise WorkflowCheckError(
                "INVALID_PREVIEW_FORMAT",
                f"Expected PNG: {path.name}",
            )

        if (
            max(source.size) > MAX_CANVAS_DIMENSION
            or source.width * source.height > MAX_CANVAS_PIXELS
        ):
            raise WorkflowCheckError(
                "PREVIEW_SIZE_LIMIT",
                f"Image exceeds the verification size limit: {path.name}",
            )

        rgba = source.convert("RGBA")

    background = Image.new(
        "RGBA",
        rgba.size,
        (255, 255, 255, 255),
    )

    return Image.alpha_composite(
        background,
        rgba,
    ).convert("RGB")


def discover_chromium_slides(
    directory: Path,
    page_count: int,
    canvas: Sequence[int] = DEFAULT_CANVAS,
) -> CheckResult:
    """Discover exact page coverage without silently selecting duplicates."""

    directory = safe_path(directory)

    if not directory.is_dir():
        return failed(
            "CHROMIUM_DIRECTORY_MISSING",
            slides={},
            missingPages=list(
                range(1, page_count + 1)
            ),
        )

    expected_size = (
        int(canvas[0]),
        int(canvas[1]),
    )

    candidates: dict[int, list[Path]] = {}

    for path in sorted(
        directory.iterdir(),
        key=lambda item: item.name.casefold(),
    ):
        match = PREVIEW_PATTERN.fullmatch(
            path.name
        )

        if not match:
            continue

        page_number = int(
            match.group(1)
        )

        candidates.setdefault(
            page_number,
            [],
        ).append(path)

    expected_pages = set(
        range(1, page_count + 1)
    )

    found_pages = set(candidates)

    missing = sorted(
        expected_pages - found_pages
    )

    unexpected = sorted(
        found_pages - expected_pages
    )

    duplicates = {
        str(page): [
            path.name
            for path in files
        ]
        for page, files in candidates.items()
        if len(files) != 1
    }

    valid: dict[str, str] = {}
    invalid: list[dict[str, Any]] = []

    for page in sorted(
        expected_pages & found_pages
    ):
        files = candidates[page]

        if len(files) != 1:
            continue

        try:
            path = input_file(
                files[0]
            )

            _validate_png(
                path,
                expected_size,
            )

            valid[str(page)] = str(path)

        except (
            WorkflowError,
            OSError,
            ValueError,
            Image.DecompressionBombError,
        ) as error:
            invalid.append(
                {
                    "page": page,
                    "file": files[0].name,
                    "message": str(error),
                }
            )

    clean = (
        not missing
        and not unexpected
        and not duplicates
        and not invalid
        and len(valid) == page_count
    )

    return {
        "status": "passed" if clean else "failed",
        "canvas": list(expected_size),
        "pageCount": page_count,
        "validCount": len(valid),
        "slides": valid,
        "missingPages": missing,
        "unexpectedPages": unexpected,
        "duplicatePages": duplicates,
        "invalidImages": invalid,
    }


def _slide_paths(
    check: Mapping[str, Any],
) -> dict[int, Path]:
    return {
        int(page): Path(path)
        for page, path in check.get(
            "slides",
            {},
        ).items()
    }


# ---------------------------------------------------------------------------
# Windows font-installation evidence
# ---------------------------------------------------------------------------


def _font_token(value: str) -> str:
    text = unicodedata.normalize(
        "NFKC",
        value,
    ).casefold()

    return "".join(
        char
        for char in text
        if char.isalnum()
    )


def _font_name_matches(
    candidate: str,
    family: str,
) -> bool:
    value = re.sub(
        r"\s*\((?:TrueType|OpenType|All res|Type 1)\)\s*$",
        "",
        candidate,
        flags=re.IGNORECASE,
    )

    candidate_key = _font_token(value)
    family_key = _font_token(family)

    if not family_key:
        return False

    if candidate_key == family_key:
        return True

    suffixes = {
        "regular",
        "normal",
        "roman",
        "book",
        "medium",
        "bold",
        "italic",
        "bolditalic",
        "semibold",
        "semibolditalic",
        "light",
        "lightitalic",
        "thin",
        "heavy",
        "black",
        "extrabold",
        "extralight",
        "variable",
        "variablefont",
        "vf",
    }

    return any(
        candidate_key == family_key + suffix
        for suffix in suffixes
    )


def _font_families_from_file(
    path: Path,
) -> set[str]:
    """Read name-table family identities, including TTC font collections."""

    from fontTools.ttLib import TTCollection, TTFont

    def names(font: TTFont) -> set[str]:
        if "name" not in font:
            return set()

        result: set[str] = set()

        for record in font["name"].names:
            if record.nameID not in (1, 16, 21):
                continue

            try:
                name = record.toUnicode().strip()
            except UnicodeError:
                continue

            if name:
                result.add(name)

        return result

    if path.suffix.casefold() in {".ttc", ".otc"}:
        collection = TTCollection(
            path,
            lazy=True,
        )

        try:
            result: set[str] = set()

            for font in collection.fonts:
                result.update(names(font))

            return result

        finally:
            collection.close()

    with TTFont(
        path,
        lazy=True,
        recalcTimestamp=False,
    ) as font:
        return names(font)


def check_font_not_preinstalled(
    expected_fonts: Sequence[Mapping[str, Any]],
) -> CheckResult:
    """Inspect Windows font registration before opening the presentation."""

    required = [
        font["family"]
        for font in expected_fonts
        if font.get("requireUninstalled", False)
    ]

    if not required:
        return passed(
            requiredFamilies=[],
            installedFamilies=[],
            reason="NOT_REQUIRED",
        )

    if not IS_WINDOWS:
        return not_run(
            "WINDOWS_REQUIRED",
            requiredFamilies=required,
        )

    import winreg

    from fontTools.ttLib import TTLibError

    hits: dict[str, set[str]] = {
        family: set()
        for family in required
    }

    errors: list[str] = []
    registry_values = 0
    inspected_files = 0

    roots = (
        ("HKLM", winreg.HKEY_LOCAL_MACHINE),
        ("HKCU", winreg.HKEY_CURRENT_USER),
    )

    def record(
        candidate: str,
        evidence: str,
    ) -> None:
        for family in required:
            if _font_name_matches(
                candidate,
                family,
            ):
                hits[family].add(evidence)

    registered_paths: set[Path] = set()

    for root_name, root in roots:
        try:
            with winreg.OpenKey(
                root,
                REGISTRY_FONT_KEY,
                0,
                winreg.KEY_READ,
            ) as key:
                count = winreg.QueryInfoKey(key)[1]

                for index in range(count):
                    name, value, _ = winreg.EnumValue(
                        key,
                        index,
                    )

                    registry_values += 1

                    record(
                        name,
                        f"{root_name}:{name}",
                    )

                    if not isinstance(value, str):
                        continue

                    expanded = os.path.expandvars(
                        value
                    )

                    path = Path(expanded)

                    record(
                        path.stem,
                        f"{root_name}:{path.name}",
                    )

                    if (
                        path.is_absolute()
                        and not path.drive.startswith("\\\\")
                        and path.suffix.casefold()
                        in {".ttf", ".otf", ".ttc", ".otc"}
                    ):
                        registered_paths.add(path)

        except FileNotFoundError:
            # HKCU commonly has no Fonts key when no user fonts exist.
            if root_name == "HKLM":
                errors.append(
                    f"{root_name} font registry key is missing."
                )

        except OSError as error:
            errors.append(
                f"{root_name} font registry unavailable: {error}"
            )

    directories: list[Path] = []

    windows_dir = os.environ.get("WINDIR")
    local_app_data = os.environ.get("LOCALAPPDATA")

    if windows_dir:
        directories.append(
            Path(windows_dir) / "Fonts"
        )
    else:
        errors.append("WINDIR is unavailable.")

    if local_app_data:
        directories.append(
            Path(local_app_data)
            / "Microsoft"
            / "Windows"
            / "Fonts"
        )
    else:
        errors.append("LOCALAPPDATA is unavailable.")

    candidates = set(registered_paths)

    for directory in directories:
        try:
            if not directory.exists():
                continue

            for path in directory.iterdir():
                if (
                    path.suffix.casefold()
                    in {".ttf", ".otf", ".ttc", ".otc"}
                    and path.is_file()
                ):
                    candidates.add(path)

        except OSError as error:
            errors.append(
                f"Font directory unavailable: {directory}: {error}"
            )

    for path in sorted(
        candidates,
        key=lambda item: str(item).casefold(),
    ):
        record(
            path.stem,
            f"filename:{path.name}",
        )

        try:
            if not path.is_file():
                continue

            if path.is_symlink():
                errors.append(
                    f"Skipped linked font file: {path.name}"
                )
                continue

            families = _font_families_from_file(
                path
            )

            inspected_files += 1

            for family_name in families:
                record(
                    family_name,
                    f"name-table:{path.name}",
                )

        except (
            OSError,
            TTLibError,
            UnicodeError,
            ValueError,
        ) as error:
            errors.append(
                f"Cannot inspect {path.name}: {error}"
            )

    installed = sorted(
        family
        for family, evidence in hits.items()
        if evidence
    )

    fields = {
        "requiredFamilies": required,
        "installedFamilies": installed,
        "registryValuesChecked": registry_values,
        "fontFilesChecked": inspected_files,
        "evidence": {
            family: sorted(evidence)
            for family, evidence in hits.items()
            if evidence
        },
        "inspectionErrors": errors,
    }

    if installed:
        return failed(
            "FONT_ALREADY_INSTALLED",
            message=(
                "The target font is installed on this machine. "
                "This environment cannot establish uninstalled-font "
                "embedding behavior."
            ),
            **fields,
        )

    if errors or (
        registry_values == 0
        and inspected_files == 0
    ):
        return not_run(
            "FONT_INVENTORY_INCOMPLETE",
            **fields,
        )

    return passed(**fields)


# ---------------------------------------------------------------------------
# Windows PowerPoint COM
# ---------------------------------------------------------------------------


POWERSHELL_SCRIPT = r"""
param(
    [Parameter(Mandatory=$true)]
    [string]$Config
)

$ErrorActionPreference = 'Stop'

$c = Get-Content -LiteralPath $Config -Encoding UTF8 -Raw |
    ConvertFrom-Json

$r = [ordered]@{
    status = 'not_run'
    reason = 'POWERPOINT_UNAVAILABLE'
    fonts = @()
    renderedCount = 0
    previousPresentationCount = $null
    edit = @{
        status = 'not_run'
        reason = 'POWERPOINT_UNAVAILABLE'
    }
}

function Release-Handle {
    param([object]$Value)

    if (
        $null -ne $Value -and
        [System.Runtime.InteropServices.Marshal]::IsComObject($Value)
    ) {
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject(
            $Value
        )
    }
}

function Read-FontFlag {
    param(
        [object]$Font,
        [string]$Property
    )

    try {
        return [int]$Font.$Property
    } catch {
        return $null
    }
}

function Invoke-ProbePass {
    param([bool]$Reopen)

    $probe = $null
    $slides = $null
    $slide = $null
    $shapes = $null
    $shape = $null
    $textFrame = $null
    $range = $null
    $addedRange = $null
    $font = $null

    try {
        $readOnly = if ($Reopen) { -1 } else { 0 }

        $probe = $decks.Open(
            [string]$c.probeCopy,
            $readOnly,
            0,
            0
        )

        $slides = $probe.Slides
        $slide = $slides.Item([int]$c.edit.page)
        $shapes = $slide.Shapes

        for ($index = 1; $index -le $shapes.Count; $index++) {
            $candidate = $null
            $candidateFrame = $null
            $candidateRange = $null
            $selected = $false

            try {
                $candidate = $shapes.Item($index)

                if (
                    $c.edit.shapeName -and
                    $candidate.Name -cne [string]$c.edit.shapeName
                ) {
                    continue
                }

                if ($candidate.HasTextFrame -ne -1) {
                    continue
                }

                $candidateFrame = $candidate.TextFrame

                if ($candidateFrame.HasText -ne -1) {
                    continue
                }

                $candidateRange = $candidateFrame.TextRange
                $candidateText = [string]$candidateRange.Text

                if ([string]::IsNullOrWhiteSpace($candidateText)) {
                    continue
                }

                if (
                    !$Reopen -and
                    !$c.edit.shapeName -and
                    $c.edit.matchText -and
                    !$candidateText.Contains([string]$c.edit.matchText)
                ) {
                    continue
                }

                $shape = $candidate
                $textFrame = $candidateFrame
                $range = $candidateRange
                $selected = $true

                break
            } finally {
                if (!$selected) {
                    Release-Handle $candidateRange
                    Release-Handle $candidateFrame
                    Release-Handle $candidate
                }
            }
        }

        if ($null -eq $range) {
            throw 'No matching native editable text shape was found.'
        }

        $append = [string]$c.edit.appendText

        if (!$Reopen) {
            $before = [string]$range.Text

            $r.edit.wasAbsentBeforeEdit = (
                !$before.Contains($append) -and
                [bool]$c.probeTextAbsent
            )

            if (!$r.edit.wasAbsentBeforeEdit) {
                throw 'The requested probe text already exists on the page.'
            }

            $c.edit.shapeName = [string]$shape.Name

            $r.edit.shapeName = [string]$shape.Name
            $script:expectedProbeText = $before + $append

            $addedRange = $range.InsertAfter($append)

            $r.edit.edited = (
                [string]$range.Text -ceq $script:expectedProbeText
            )

            if (!$r.edit.edited) {
                throw 'PowerPoint did not append the requested text.'
            }

            $probe.Save()
        } else {
            $actual = [string]$range.Text

            $r.edit.persisted = (
                $actual -ceq $script:expectedProbeText
            )

            $slide.Export(
                [string]$c.reopened,
                'PNG',
                [int]$c.width,
                [int]$c.height
            )

            if (!$r.edit.persisted) {
                throw 'The edited text did not persist after reopening.'
            }

            $start = $range.Length - $append.Length + 1

            if ($start -lt 1) {
                throw 'The reopened text range is shorter than the probe.'
            }

            $addedRange = $range.Characters(
                $start,
                $append.Length
            )

            $font = $addedRange.Font

            $latinFamily = [string]$font.Name
            $eastAsianFamily = ''

            try {
                $eastAsianFamily = [string]$font.NameFarEast
            } catch {
                $eastAsianFamily = ''
            }

            $family = $latinFamily

            if (
                $append -match '[\u3400-\u9fff]' -and
                ![string]::IsNullOrWhiteSpace($eastAsianFamily)
            ) {
                $family = $eastAsianFamily
            }

            $r.edit.fontFamily = $family
            $r.edit.latinFamily = $latinFamily
            $r.edit.eastAsianFamily = $eastAsianFamily

            if (
                $family.Trim() -ine
                ([string]$c.edit.expectedFamily).Trim()
            ) {
                throw 'The reopened text reports an unexpected font family.'
            }

            $r.edit.status = 'passed'
            $r.edit.reason = $null
        }
    } finally {
        Release-Handle $font
        Release-Handle $addedRange
        Release-Handle $range
        Release-Handle $textFrame
        Release-Handle $shape
        Release-Handle $shapes
        Release-Handle $slide
        Release-Handle $slides

        if ($null -ne $probe) {
            try {
                # This is always the isolated verification copy.
                # Suppress save prompts if an edit failed before Save().
                if (!$Reopen) {
                    $probe.Saved = -1
                }

                $probe.Close()
            } finally {
                Release-Handle $probe
            }
        }
    }
}

$ppt = $null
$decks = $null
$doc = $null
$slides = $null
$slide = $null
$fonts = $null
$font = $null

$mayQuit = $false

$existingProcesses = @(
    Get-Process -Name POWERPNT -ErrorAction SilentlyContinue
).Count

try {
    $ppt = New-Object -ComObject PowerPoint.Application

    $r.status = 'failed'
    $r.reason = 'POWERPOINT_RENDER_FAILED'

    $decks = $ppt.Presentations

    $previousCount = [int]$decks.Count

    $r.previousPresentationCount = $previousCount

    # PowerPoint COM can reuse a running application instance.
    # Never quit an instance which had existing processes or documents.
    $mayQuit = (
        $existingProcesses -eq 0 -and
        $previousCount -eq 0
    )

    $renderSource = [string]$c.pptx

    # An independent render copy avoids adopting an already-open document
    # as our own and subsequently closing the user's presentation.
    if ($previousCount -gt 0 -or $existingProcesses -gt 0) {
        $renderSource = [string]$c.renderCopy
        $r.usedRenderCopy = $true
    } else {
        $r.usedRenderCopy = $false
    }

    $doc = $decks.Open(
        $renderSource,
        -1,
        0,
        0
    )

    $slides = $doc.Slides

    $r.pageCount = [int]$slides.Count

    if ($slides.Count -ne [int]$c.pageCount) {
        throw 'PowerPoint page count differs from the verification plan.'
    }

    for ($page = 1; $page -le $slides.Count; $page++) {
        $slide = $slides.Item($page)

        try {
            $fileName = 'slide-{0:D2}.png' -f $page
            $destination = Join-Path $c.renderDir $fileName

            $slide.Export(
                $destination,
                'PNG',
                [int]$c.width,
                [int]$c.height
            )

            $r.renderedCount = [int]$r.renderedCount + 1
        } finally {
            Release-Handle $slide
            $slide = $null
        }
    }

    $fonts = $doc.Fonts

    for ($index = 1; $index -le $fonts.Count; $index++) {
        $font = $fonts.Item($index)

        try {
            $r.fonts += [ordered]@{
                Name = [string]$font.Name
                Embedded = (
                    Read-FontFlag $font 'Embedded'
                )
                Embeddable = (
                    Read-FontFlag $font 'Embeddable'
                )
            }
        } finally {
            Release-Handle $font
            $font = $null
        }
    }

    Release-Handle $fonts
    $fonts = $null

    Release-Handle $slides
    $slides = $null

    $doc.Close()
    Release-Handle $doc
    $doc = $null

    $r.status = 'passed'
    $r.reason = $null

    if ($null -ne $c.edit) {
        $r.edit = @{
            status = 'failed'
            reason = 'EDIT_PROBE_FAILED'
            page = [int]$c.edit.page
            edited = $false
            persisted = $false
            wasAbsentBeforeEdit = [bool]$c.probeTextAbsent
            expectedFamily = [string]$c.edit.expectedFamily
            fontFamily = $null
        }

        try {
            if (!$c.probeTextAbsent) {
                throw 'Probe text already exists in the original slide XML.'
            }

            Invoke-ProbePass $false
            Invoke-ProbePass $true
        } catch {
            $r.edit.status = 'failed'
            $r.edit.reason = 'EDIT_PROBE_FAILED'
            $r.edit.message = $_.Exception.Message
        }
    } else {
        $r.edit = @{
            status = 'not_run'
            reason = 'NOT_CONFIGURED'
        }
    }
} catch {
    $r.message = $_.Exception.Message

    if ($null -eq $ppt) {
        $r.status = 'not_run'
        $r.reason = 'POWERPOINT_UNAVAILABLE'
    } else {
        $r.status = 'failed'
        $r.reason = 'POWERPOINT_RENDER_FAILED'
    }
} finally {
    Release-Handle $font
    Release-Handle $fonts
    Release-Handle $slide
    Release-Handle $slides

    if ($null -ne $doc) {
        try {
            $doc.Close()
        } catch {
            $r.cleanupWarning = $_.Exception.Message
        } finally {
            Release-Handle $doc
        }
    }

    try {
        if (
            $mayQuit -and
            $null -ne $decks -and
            $decks.Count -eq 0
        ) {
            $ppt.Quit()
        }
    } catch {
        $r.cleanupWarning = $_.Exception.Message
    } finally {
        Release-Handle $decks
        Release-Handle $ppt
    }

    $r |
        ConvertTo-Json -Depth 12 |
        Set-Content -LiteralPath $c.result -Encoding UTF8
}
"""


def _powershell_executable() -> Path | None:
    system_root = os.environ.get(
        "SystemRoot",
        r"C:\Windows",
    )

    executable = (
        Path(system_root)
        / "System32"
        / "WindowsPowerShell"
        / "v1.0"
        / "powershell.exe"
    )

    if executable.is_file():
        return executable

    return None


def run_powerpoint(
    pptx: Path,
    plan: Mapping[str, Any],
    work_dir: Path,
    artifact_dir: Path,
    ooxml: Mapping[str, Any],
) -> CheckResult:
    """Render through PowerPoint and run the optional edit probe."""

    if not IS_WINDOWS:
        return not_run(
            "WINDOWS_REQUIRED",
            fonts=[],
            slides={},
        )

    executable = _powershell_executable()

    if executable is None:
        return not_run(
            "POWERSHELL_UNAVAILABLE",
            fonts=[],
            slides={},
        )

    if not ooxml.get("structurallyReadable"):
        return not_run(
            "INVALID_PPTX_STRUCTURE",
            fonts=[],
            slides={},
        )

    render_dir = artifact_dir / "powerpoint"
    render_dir.mkdir(parents=True, exist_ok=True)

    render_copy = work_dir / "render-copy.pptx"

    shutil.copyfile(
        pptx,
        render_copy,
    )

    edit = plan.get("editProbe")

    edit_dir = artifact_dir / "edit-probe"
    probe_copy = edit_dir / "probe-copy.pptx"
    reopened = edit_dir / "reopened-slide.png"

    if edit is not None:
        edit_dir.mkdir(
            parents=True,
            exist_ok=True,
        )

        shutil.copyfile(
            pptx,
            probe_copy,
        )

    script_path = work_dir / "powerpoint-verify.ps1"
    config_path = work_dir / "powerpoint-config.json"
    result_path = work_dir / "powerpoint-result.json"

    canvas = tuple(plan["canvas"])

    configuration = {
        "pptx": str(pptx),
        "renderCopy": str(render_copy),
        "renderDir": str(render_dir),
        "pageCount": plan["pageCount"],
        "width": canvas[0],
        "height": canvas[1],
        "edit": edit,
        "probeTextAbsent": ooxml.get(
            "probeTextAbsent",
            False,
        ),
        "probeCopy": str(probe_copy),
        "reopened": str(reopened),
        "result": str(result_path),
    }

    script_path.write_text(
        POWERSHELL_SCRIPT,
        encoding="utf-8-sig",
    )

    config_path.write_text(
        json.dumps(
            configuration,
            ensure_ascii=False,
            allow_nan=False,
        ),
        encoding="utf-8-sig",
    )

    command = [
        str(executable),
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(script_path),
        "-Config",
        str(config_path),
    ]

    timeout_seconds = min(
        1800,
        120 + 20 * plan["pageCount"],
    )

    try:
        result = subprocess.run(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            shell=False,
            timeout=timeout_seconds,
            creationflags=getattr(
                subprocess,
                "CREATE_NO_WINDOW",
                0,
            ),
        )

    except FileNotFoundError:
        return not_run(
            "POWERSHELL_UNAVAILABLE",
            fonts=[],
            slides={},
        )

    except subprocess.TimeoutExpired:
        return failed(
            "POWERPOINT_TIMEOUT",
            message=(
                "PowerShell automation timed out. "
                "No PowerPoint process was terminated by the verifier."
            ),
            fonts=[],
            slides={},
        )

    if not result_path.is_file():
        return failed(
            "POWERPOINT_RESULT_MISSING",
            exitCode=result.returncode,
            message=result.stderr.decode(
                "utf-8",
                errors="replace",
            )[-2000:],
            fonts=[],
            slides={},
        )

    result_data = json.loads(
        result_path.read_text(
            encoding="utf-8-sig"
        )
    )

    if (
        not isinstance(result_data, dict)
        or result_data.get("status") not in VALID_STATUSES
    ):
        return failed(
            "INVALID_POWERPOINT_RESULT",
            fonts=[],
            slides={},
        )

    if (
        result.returncode != 0
        and result_data["status"] == "passed"
    ):
        result_data["status"] = "failed"
        result_data["reason"] = "POWERSHELL_PROCESS_FAILED"

    actual_slides: dict[str, str] = {}
    image_errors: list[str] = []

    for page in range(
        1,
        plan["pageCount"] + 1,
    ):
        image_path = render_dir / f"slide-{page:02d}.png"

        if not image_path.is_file():
            continue

        try:
            _validate_png(
                image_path,
                canvas,
            )

            actual_slides[str(page)] = str(image_path)

        except (
            WorkflowError,
            OSError,
            ValueError,
            Image.DecompressionBombError,
        ) as error:
            image_errors.append(
                f"P{page}: {error}"
            )

            # Invalid output is never accepted as rendering evidence.
            image_path.unlink(missing_ok=True)

    result_data["slides"] = actual_slides
    result_data["validatedSlideCount"] = len(actual_slides)

    if result_data["status"] == "passed":
        if (
            len(actual_slides) != plan["pageCount"]
            or image_errors
        ):
            result_data["status"] = "failed"
            result_data["reason"] = "POWERPOINT_IMAGE_VALIDATION_FAILED"

    if image_errors:
        result_data["imageErrors"] = image_errors

    edit_result = result_data.get("edit", {})

    if (
        isinstance(edit_result, dict)
        and edit_result.get("status") == "passed"
    ):
        try:
            _validate_png(
                reopened,
                canvas,
            )

        except (
            WorkflowError,
            OSError,
            ValueError,
            Image.DecompressionBombError,
        ) as error:
            edit_result.update(
                failed(
                    "REOPENED_IMAGE_INVALID",
                    message=str(error),
                )
            )

            reopened.unlink(missing_ok=True)

    # An unavailable COM server cannot produce an edit result.
    # Remove the unused unmodified copy from public-facing evidence.
    if (
        edit is not None
        and result_data["status"] == "not_run"
    ):
        probe_copy.unlink(missing_ok=True)

    return result_data


# ---------------------------------------------------------------------------
# Combined font and edit checks
# ---------------------------------------------------------------------------


def check_font_embedding(
    expected_fonts: Sequence[Mapping[str, Any]],
    ooxml: Mapping[str, Any],
    powerpoint: Mapping[str, Any],
) -> CheckResult:
    """Combine declared OOXML slots with available PowerPoint evidence."""

    if not ooxml.get("structurallyReadable"):
        return not_run(
            "OOXML_UNAVAILABLE"
        )

    errors = list(
        ooxml.get("fontErrors", [])
    )

    com_available = (
        powerpoint.get("status") == "passed"
    )

    com_fonts = powerpoint.get("fonts", [])

    if not isinstance(com_fonts, list):
        com_fonts = []

    by_family: dict[str, dict[str, Any]] = {}

    for font in com_fonts:
        if not isinstance(font, dict):
            continue

        name = font.get("Name")

        if isinstance(name, str) and name.strip():
            by_family[_font_key(name)] = font

    evidence: list[dict[str, Any]] = []
    unknown_flags: list[str] = []

    for expected in expected_fonts:
        family = expected["family"]

        item: dict[str, Any] = {
            "family": family,
            "expectedStyles": list(
                expected["styles"]
            ),
        }

        if com_available:
            actual = by_family.get(
                _font_key(family)
            )

            if actual is None:
                errors.append(
                    (
                        "PowerPoint did not report the expected "
                        f"font family: {family}"
                    )
                )

                item["powerpoint"] = None

            else:
                embedded = actual.get("Embedded")

                item["powerpoint"] = {
                    "Name": actual.get("Name"),
                    "Embedded": embedded,
                    "Embeddable": actual.get("Embeddable"),
                }

                if embedded is None:
                    unknown_flags.append(family)

                elif embedded not in (-1, True):
                    errors.append(
                        (
                            f"PowerPoint reports Embedded={embedded} "
                            f"for {family}."
                        )
                    )

        evidence.append(item)

    fields = {
        "expectedCount": len(expected_fonts),
        "powerpointChecked": com_available,
        "fonts": evidence,
        "errors": errors,
    }

    if errors:
        return failed(
            "FONT_EMBEDDING_MISMATCH",
            **fields,
        )

    if unknown_flags:
        return not_run(
            "COM_EMBEDDED_FLAG_UNAVAILABLE",
            unknownFamilies=unknown_flags,
            **fields,
        )

    return passed(**fields)


def check_edit_reopen(
    plan: Mapping[str, Any],
    powerpoint: Mapping[str, Any],
) -> CheckResult:
    """Validate edit-probe results independently of the render status."""

    probe = plan.get("editProbe")

    if probe is None:
        return not_run(
            "NOT_CONFIGURED"
        )

    edit = powerpoint.get("edit")

    if not isinstance(edit, dict):
        return not_run(
            powerpoint.get("reason")
            or "POWERPOINT_UNAVAILABLE"
        )

    result = dict(edit)

    if result.get("status") == "failed":
        return result

    if result.get("status") != "passed":
        return not_run(
            result.get("reason")
            or powerpoint.get("reason")
            or "POWERPOINT_UNAVAILABLE"
        )

    errors: list[str] = []

    if result.get("wasAbsentBeforeEdit") is not True:
        errors.append(
            "Probe text was already present before editing."
        )

    if result.get("edited") is not True:
        errors.append(
            "The text append operation was not confirmed."
        )

    if result.get("persisted") is not True:
        errors.append(
            "The appended text did not persist after reopening."
        )

    actual_family = result.get("fontFamily")

    if (
        not isinstance(actual_family, str)
        or _font_key(actual_family)
        != _font_key(probe["expectedFamily"])
    ):
        errors.append(
            "The reopened text uses an unexpected font family."
        )

    if errors:
        result["status"] = "failed"
        result["reason"] = "EDIT_REOPEN_MISMATCH"
        result["errors"] = errors

    return result


# ---------------------------------------------------------------------------
# Region contrast and visual evidence
# ---------------------------------------------------------------------------


def _crop(
    image: Image.Image,
    rect: Sequence[int],
) -> Image.Image:
    x, y, width, height = _validate_rect(
        rect,
        image.size,
        "region",
    )

    return image.crop(
        (
            x,
            y,
            x + width,
            y + height,
        )
    )


def _gray_mean(image: Image.Image) -> float:
    grayscale = (
        image
        if image.mode == "L"
        else image.convert("L")
    )

    return float(
        ImageStat.Stat(grayscale).mean[0]
    )


def _segment_mean(
    image: Image.Image,
    axis: int,
    index: int,
    parts: int,
) -> float:
    length = image.size[axis]

    if parts == 1 or length < parts:
        return _gray_mean(image)

    start = length * index // parts
    end = length * (index + 1) // parts

    bounds = [
        0,
        0,
        image.width,
        image.height,
    ]

    bounds[axis] = start
    bounds[axis + 2] = end

    return _gray_mean(
        image.crop(tuple(bounds))
    )


def evaluate_region_contrast(
    image: Image.Image,
    region: Mapping[str, Any],
) -> CheckResult:
    """Evaluate one ROI on one rendered image.

    Coordinates are [x, y, width, height].

    The overall delta and segment pass ratio must independently satisfy
    their thresholds. Decisions use unrounded values.
    """

    target = _crop(
        image,
        region["target"],
    ).convert("L")

    background = _crop(
        image,
        region["background"],
    ).convert("L")

    minimum_delta = _number(
        region["minDelta"],
        "minDelta",
        0,
        255,
    )

    minimum_ratio = _number(
        region.get("minSegmentPassRatio", 0.75),
        "minSegmentPassRatio",
        0,
        1,
    )

    target_mean = _gray_mean(target)
    background_mean = _gray_mean(background)

    delta = abs(
        target_mean - background_mean
    )

    axis = (
        0
        if target.width >= target.height
        else 1
    )

    segment_count = (
        4
        if target.size[axis] >= 4
        else 1
    )

    segment_deltas: list[float] = []

    for index in range(segment_count):
        target_value = _segment_mean(
            target,
            axis,
            index,
            segment_count,
        )

        background_value = _segment_mean(
            background,
            axis,
            index,
            segment_count,
        )

        segment_deltas.append(
            abs(target_value - background_value)
        )

    segment_pass_count = sum(
        value >= minimum_delta
        for value in segment_deltas
    )

    segment_ratio = (
        segment_pass_count / segment_count
    )

    delta_passed = delta >= minimum_delta

    segment_passed = (
        segment_ratio >= minimum_ratio
    )

    clean = delta_passed and segment_passed

    failures: list[str] = []

    if not delta_passed:
        failures.append(
            "LOW_CONTRAST"
        )

    if not segment_passed:
        failures.append(
            "SEGMENT_INTERRUPTION"
        )

    return {
        "status": "passed" if clean else "failed",
        "passed": clean,
        "targetMean": round(target_mean, 6),
        "backgroundMean": round(background_mean, 6),
        "delta": delta,
        "minDelta": minimum_delta,
        "deltaPassed": delta_passed,
        "segmentAxis": (
            "horizontal"
            if axis == 0
            else "vertical"
        ),
        "segmentCount": segment_count,
        "segmentDeltas": [
            round(value, 6)
            for value in segment_deltas
        ],
        "segmentPassCount": segment_pass_count,
        "segmentPassRatio": segment_ratio,
        "minSegmentPassRatio": minimum_ratio,
        "segmentPassed": segment_passed,
        "failures": failures,
    }


def _region_panel(
    image: Image.Image,
    region: Mapping[str, Any],
    label: str,
    measurement: Mapping[str, Any],
) -> Image.Image:
    """Create a labeled enlarged crop containing target and background."""

    target = region["target"]
    background = region["background"]

    left = min(
        target[0],
        background[0],
    )

    top = min(
        target[1],
        background[1],
    )

    right = max(
        target[0] + target[2],
        background[0] + background[2],
    )

    bottom = max(
        target[1] + target[3],
        background[1] + background[3],
    )

    margin = 8

    left = max(0, left - margin)
    top = max(0, top - margin)
    right = min(image.width, right + margin)
    bottom = min(image.height, bottom + margin)

    crop = image.crop(
        (left, top, right, bottom)
    ).convert("RGB")

    scale = max(
        1,
        min(
            8,
            720 // max(1, crop.width),
            960 // max(1, crop.height),
        ),
    )

    enlarged = crop.resize(
        (
            crop.width * scale,
            crop.height * scale,
        ),
        Image.Resampling.NEAREST,
    )

    panel_width = max(
        360,
        enlarged.width + 24,
    )

    panel_height = enlarged.height + 92

    panel = Image.new(
        "RGB",
        (panel_width, panel_height),
        (246, 248, 252),
    )

    draw = ImageDraw.Draw(panel)

    draw.text(
        (12, 10),
        label,
        fill=(25, 35, 55),
    )

    draw.text(
        (12, 28),
        (
            f"Delta {measurement['delta']:.2f}  "
            f"Segments {measurement['segmentPassCount']}/"
            f"{measurement['segmentCount']}"
        ),
        fill=(25, 35, 55),
    )

    draw.text(
        (12, 46),
        "Green: target   Blue: background",
        fill=(70, 78, 94),
    )

    offset_x = 12
    offset_y = 70

    panel.paste(
        enlarged,
        (offset_x, offset_y),
    )

    for rect, color in (
        (target, (0, 165, 90)),
        (background, (35, 105, 230)),
    ):
        x, y, width, height = rect

        x0 = offset_x + (x - left) * scale
        y0 = offset_y + (y - top) * scale
        x1 = x0 + width * scale - 1
        y1 = y0 + height * scale - 1

        draw.rectangle(
            (
                x0 - 1,
                y0 - 1,
                x1 + 1,
                y1 + 1,
            ),
            outline=color,
            width=1,
        )

    return panel


def _combine_panels(
    panels: Sequence[Image.Image],
) -> Image.Image:
    width = sum(
        panel.width
        for panel in panels
    )

    height = max(
        panel.height
        for panel in panels
    )

    result = Image.new(
        "RGB",
        (width, height),
        (246, 248, 252),
    )

    offset = 0

    for panel in panels:
        result.paste(
            panel,
            (offset, 0),
        )

        offset += panel.width

    return result


def check_region_contrast(
    regions: Sequence[Mapping[str, Any]],
    chromium_slides: Mapping[int, Path],
    powerpoint_slides: Mapping[int, Path],
    artifact_dir: Path,
) -> CheckResult:
    """Evaluate Chromium and available PowerPoint evidence independently."""

    if not regions:
        return passed(
            regionCount=0,
            passedCount=0,
            failedCount=0,
            regions=[],
        )

    region_dir = artifact_dir / "regions"

    region_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    results: list[dict[str, Any]] = []

    # Grouping by page avoids decoding both full-size screenshots for
    # every narrow separator on the same page.
    groups: dict[int, list[Mapping[str, Any]]] = {}

    for region in regions:
        groups.setdefault(
            region["page"],
            [],
        ).append(region)

    for page, page_regions in groups.items():
        chromium = (
            _load_rgb(chromium_slides[page])
            if page in chromium_slides
            else None
        )

        powerpoint = (
            _load_rgb(powerpoint_slides[page])
            if page in powerpoint_slides
            else None
        )

        for region in page_regions:
            region_id = region["id"]

            if not REGION_ID_PATTERN.fullmatch(region_id):
                raise WorkflowUsageError(
                    "INVALID_REGION_ID",
                    f"Invalid region ID: {region_id}",
                )

            item: dict[str, Any] = {
                "id": region_id,
                "page": page,
                "target": list(region["target"]),
                "background": list(region["background"]),
            }

            errors: list[str] = []
            panels: list[Image.Image] = []

            if chromium is None:
                item["chromium"] = failed(
                    "CHROMIUM_IMAGE_MISSING"
                )

                errors.append(
                    "CHROMIUM_IMAGE_MISSING"
                )

            else:
                chrome_result = evaluate_region_contrast(
                    chromium,
                    region,
                )

                item["chromium"] = chrome_result

                if not chrome_result["passed"]:
                    errors.append(
                        "CHROMIUM_CONTRAST_FAILED"
                    )

                panels.append(
                    _region_panel(
                        chromium,
                        region,
                        f"Chromium P{page}",
                        chrome_result,
                    )
                )

            if powerpoint is None:
                item["powerpoint"] = not_run(
                    "POWERPOINT_IMAGE_UNAVAILABLE"
                )

            else:
                ppt_result = evaluate_region_contrast(
                    powerpoint,
                    region,
                )

                item["powerpoint"] = ppt_result

                if not ppt_result["passed"]:
                    errors.append(
                        "POWERPOINT_CONTRAST_FAILED"
                    )

                panels.append(
                    _region_panel(
                        powerpoint,
                        region,
                        f"PowerPoint P{page}",
                        ppt_result,
                    )
                )

            if "maxCrossRenderDelta" in region:
                limit = region["maxCrossRenderDelta"]

                if (
                    chromium is not None
                    and powerpoint is not None
                ):
                    cross_delta = abs(
                        item["chromium"]["delta"]
                        - item["powerpoint"]["delta"]
                    )

                    cross_passed = (
                        cross_delta <= limit
                    )

                    item["crossRender"] = {
                        "status": (
                            "passed"
                            if cross_passed
                            else "failed"
                        ),
                        "delta": cross_delta,
                        "maxCrossRenderDelta": limit,
                    }

                    if not cross_passed:
                        errors.append(
                            "CROSS_RENDER_DELTA_EXCEEDED"
                        )

                else:
                    item["crossRender"] = not_run(
                        "BOTH_RENDERS_REQUIRED",
                        maxCrossRenderDelta=limit,
                    )

            if panels:
                evidence = _combine_panels(
                    panels
                )

                destination = region_dir / f"{region_id}.png"

                evidence.save(
                    destination,
                    format="PNG",
                )

                item["evidence"] = (
                    f"regions/{region_id}.png"
                )

            item["errors"] = errors

            item["status"] = (
                "failed"
                if errors
                else "passed"
            )

            results.append(item)

    failed_count = sum(
        item["status"] == "failed"
        for item in results
    )

    return {
        "status": (
            "failed"
            if failed_count
            else "passed"
        ),
        "regionCount": len(results),
        "passedCount": len(results) - failed_count,
        "failedCount": failed_count,
        "powerpointRegionCount": sum(
            item["powerpoint"]["status"] != "not_run"
            for item in results
        ),
        "regions": results,
    }


def generate_comparisons(
    chromium_slides: Mapping[int, Path],
    powerpoint_slides: Mapping[int, Path],
    page_count: int,
    artifact_dir: Path,
) -> CheckResult:
    """Create exact left/right full-page visual comparisons."""

    if not powerpoint_slides:
        return not_run(
            "POWERPOINT_IMAGES_UNAVAILABLE",
            comparisonCount=0,
        )

    if not chromium_slides:
        return not_run(
            "CHROMIUM_IMAGES_UNAVAILABLE",
            comparisonCount=0,
        )

    expected = set(
        range(1, page_count + 1)
    )

    common = (
        set(chromium_slides)
        & set(powerpoint_slides)
        & expected
    )

    directory = artifact_dir / "comparisons"

    directory.mkdir(
        parents=True,
        exist_ok=True,
    )

    files: list[str] = []

    for page in sorted(common):
        left = _load_rgb(
            chromium_slides[page]
        )

        right = _load_rgb(
            powerpoint_slides[page]
        )

        if left.size != right.size:
            raise WorkflowCheckError(
                "COMPARISON_SIZE_MISMATCH",
                f"P{page}: render dimensions differ.",
            )

        compared = Image.new(
            "RGB",
            (left.width * 2, left.height),
            (255, 255, 255),
        )

        compared.paste(left, (0, 0))
        compared.paste(right, (left.width, 0))

        name = f"slide-{page:02d}.png"

        compared.save(
            directory / name,
            format="PNG",
        )

        files.append(
            f"comparisons/{name}"
        )

    missing = sorted(
        expected - common
    )

    return {
        "status": (
            "failed"
            if missing
            else "passed"
        ),
        "comparisonCount": len(files),
        "missingPages": missing,
        "left": "Chromium",
        "right": "PowerPoint",
        "files": files,
    }


# ---------------------------------------------------------------------------
# Orchestration and evidence publication
# ---------------------------------------------------------------------------


def _collect_artifacts(
    root: Path,
) -> dict[str, Path]:
    """Collect only files generated by this verification invocation."""

    artifacts: dict[str, Path] = {}

    if not root.exists():
        return artifacts

    for path in sorted(
        root.rglob("*"),
        key=lambda item: item.as_posix(),
    ):
        if path.is_symlink():
            raise WorkflowCheckError(
                "UNSAFE_ARTIFACT",
                f"Unexpected symbolic link in verification output: {path.name}",
            )

        if not path.is_file():
            continue

        relative = path.relative_to(
            root
        ).as_posix()

        if not (
            re.fullmatch(
                r"(?:powerpoint|comparisons)/slide-[0-9]+\.png",
                relative,
            )
            or re.fullmatch(
                r"regions/[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.png",
                relative,
            )
            or relative in {
                "edit-probe/probe-copy.pptx",
                "edit-probe/reopened-slide.png",
            }
        ):
            raise WorkflowCheckError(
                "UNEXPECTED_ARTIFACT",
                f"Unexpected verification artifact: {relative}",
            )

        if path.stat().st_size > 0:
            artifacts[relative] = path

    return artifacts


def _publish_artifacts(
    artifacts: Mapping[str, Path],
    out_dir: Path,
    inputs: Sequence[Path],
    overwrite: bool,
) -> None:
    if not artifacts:
        return

    destinations = {
        relative: out_dir / relative
        for relative in artifacts
    }

    with staged_outputs(
        destinations,
        inputs,
        overwrite=overwrite,
    ) as temporary:
        for relative, source in artifacts.items():
            shutil.copyfile(
                source,
                temporary[relative],
            )


def _public_powerpoint_result(
    result: Mapping[str, Any],
) -> CheckResult:
    """Replace ephemeral COM workspace paths with published relative paths."""

    cleaned = {
        key: value
        for key, value in result.items()
        if key not in {"edit", "slides"}
    }

    cleaned["slides"] = {
        str(page): f"powerpoint/slide-{int(page):02d}.png"
        for page in result.get("slides", {})
    }

    return cleaned


def _report_errors(
    checks: Mapping[str, Mapping[str, Any]],
) -> list[dict[str, Any]]:
    return [
        {
            "check": name,
            "reason": result.get(
                "reason",
                "CHECK_FAILED",
            ),
            "message": result.get(
                "message",
                "",
            ),
        }
        for name, result in checks.items()
        if result["status"] == "failed"
    ]


def _report_warnings(
    checks: Mapping[str, Mapping[str, Any]],
) -> list[dict[str, Any]]:
    warnings: list[dict[str, Any]] = []

    for name, result in checks.items():
        if result["status"] == "not_run":
            warnings.append(
                {
                    "check": name,
                    "reason": result.get(
                        "reason",
                        "NOT_RUN",
                    ),
                }
            )

        for message in result.get("warnings", []):
            warnings.append(
                {
                    "check": name,
                    "message": message,
                }
            )

        if result.get("cleanupWarning"):
            warnings.append(
                {
                    "check": name,
                    "message": result["cleanupWarning"],
                }
            )

    return warnings


def run(args: argparse.Namespace) -> dict[str, Any]:
    """Run all applicable verification checks and persist their evidence."""

    if args.delivery not in {"draft", "final"}:
        raise WorkflowUsageError(
            "INVALID_DELIVERY",
            "delivery must be draft or final.",
        )

    pptx = input_file(args.pptx)

    if pptx.suffix.casefold() != ".pptx":
        raise WorkflowUsageError(
            "INVALID_PPTX_EXTENSION",
            "The verification input must be a .pptx file.",
        )

    plan_path = input_file(args.plan)

    plan = load_plan(
        plan_path
    )

    chromium_dir = safe_path(
        args.chromium_dir
    )

    out_dir = output_directory(
        args.out_dir
    )

    report_path = (
        out_dir / "verification-report.json"
    )

    checks: dict[str, CheckResult] = {
        name: not_run("CHECK_NOT_STARTED")
        for name in CHECK_NAMES
    }

    protected_inputs = [
        pptx,
        plan_path,
    ]

    # Reserve the report separately so that a failure while publishing
    # evidence can still be represented in the verification report.
    with staged_outputs(
        {"report": report_path},
        protected_inputs,
        overwrite=args.overwrite,
    ) as report_temp:
        artifact_names: list[str] = []
        publication_error: dict[str, Any] | None = None

        with tempfile.TemporaryDirectory(
            prefix="amy-designer-verify-",
        ) as temporary_directory:
            work_dir = Path(
                temporary_directory
            ).resolve()

            artifact_dir = work_dir / "artifacts"
            artifact_dir.mkdir()

            # L2: inspect the source archive without extracting it.
            checks["ooxml"] = execute_check(
                inspect_ooxml,
                pptx,
                plan,
            )

            # L1: validate current Chromium preview coverage.
            checks["chromiumCoverage"] = execute_check(
                discover_chromium_slides,
                chromium_dir,
                plan["pageCount"],
                tuple(plan["canvas"]),
            )

            chromium_slides = _slide_paths(
                checks["chromiumCoverage"]
            )

            protected_inputs.extend(
                chromium_slides.values()
            )

            # Collect installed-font evidence before opening PowerPoint.
            checks["fontNotPreinstalled"] = execute_check(
                check_font_not_preinstalled,
                plan["expectedFonts"],
            )

            # L3/L4: one owned COM automation session, isolated edit copy.
            powerpoint = execute_check(
                run_powerpoint,
                pptx,
                plan,
                work_dir,
                artifact_dir,
                checks["ooxml"],
            )

            powerpoint_slides = _slide_paths(
                powerpoint
            )

            checks["powerpointRender"] = (
                _public_powerpoint_result(
                    powerpoint
                )
            )

            checks["fontEmbedding"] = execute_check(
                check_font_embedding,
                plan["expectedFonts"],
                checks["ooxml"],
                powerpoint,
            )

            checks["editReopen"] = execute_check(
                check_edit_reopen,
                plan,
                powerpoint,
            )

            checks["regionContrast"] = execute_check(
                check_region_contrast,
                plan["regions"],
                chromium_slides,
                powerpoint_slides,
                artifact_dir,
            )

            checks["comparisons"] = execute_check(
                generate_comparisons,
                chromium_slides,
                powerpoint_slides,
                plan["pageCount"],
                artifact_dir,
            )

            try:
                artifacts = _collect_artifacts(
                    artifact_dir
                )

                _publish_artifacts(
                    artifacts,
                    out_dir,
                    protected_inputs,
                    args.overwrite,
                )

                artifact_names = sorted(
                    artifacts
                )

            except (
                WorkflowError,
                OSError,
            ) as error:
                publication_error = (
                    error.as_dict()
                    if isinstance(error, WorkflowError)
                    else {
                        "code": "ARTIFACT_PUBLICATION_FAILED",
                        "message": str(error),
                    }
                )

        status = aggregate_status(
            checks,
            args.delivery,
        )

        errors = _report_errors(
            checks
        )

        if publication_error is not None:
            status = "failed"

            errors.append(
                {
                    "check": "artifactPublication",
                    **publication_error,
                }
            )

        counts = {
            state: sum(
                result["status"] == state
                for result in checks.values()
            )
            for state in (
                "passed",
                "failed",
                "not_run",
            )
        }

        report: dict[str, Any] = {
            "command": "verify",
            "status": status,
            "delivery": args.delivery,
            "pageCount": plan["pageCount"],
            "canvas": list(plan["canvas"]),
            "source": {
                "fileName": pptx.name,
                "bytes": pptx.stat().st_size,
            },
            "summary": {
                "checkCount": len(checks),
                "passed": counts["passed"],
                "failed": counts["failed"],
                "notRun": counts["not_run"],
                "requiredNotRun": [
                    name
                    for name, result in checks.items()
                    if result["status"] == "not_run"
                    and not (
                        name == "editReopen"
                        and result.get("reason") == "NOT_CONFIGURED"
                    )
                ],
                "finalDeliveryVerified": (
                    args.delivery == "final"
                    and status == "passed"
                ),
            },
            "checks": checks,
            "outputs": {
                "report": str(report_path),
                "directory": str(out_dir),
                "artifacts": artifact_names,
            },
            "warnings": _report_warnings(
                checks
            ),
            "errors": errors,
        }

        report_temp["report"].write_bytes(
            json_bytes(report)
        )

    return report
