"""Prepare aligned static TrueType font subsets for editable PPTX delivery."""

from __future__ import annotations

import argparse
import hashlib
import math
import re
import shutil
from pathlib import Path
from typing import Any

from fontTools import subset
from fontTools.ttLib import TTFont, TTLibError
from fontTools.varLib.instancer import instantiateVariableFont

from common import (
    WorkflowCheckError,
    WorkflowUsageError,
    input_file,
    json_bytes,
    output_directory,
    staged_outputs,
)


COMMON_CJK_PUNCTUATION = (
    "，。！？、；：“”‘’（）《》〈〉【】…—·～"
)

PRINTABLE_ASCII = frozenset(range(0x20, 0x7F))

GB2312_HAN_COUNT = 6763

MAX_FONT_SIZE_MIB = 20.0

FAMILY_PATTERN = re.compile(
    r"[A-Za-z][A-Za-z0-9 _-]{0,54}"
)

REQUIRED_TABLES = (
    "glyf",
    "loca",
    "head",
    "hhea",
    "hmtx",
    "maxp",
    "OS/2",
    "name",
    "cmap",
)

PROTECTED_NAME_IDS = frozenset({0, 13, 14})

FS_SELECTION_ITALIC = 0x0001
FS_SELECTION_BOLD = 0x0020
FS_SELECTION_REGULAR = 0x0040
FS_SELECTION_OBLIQUE = 0x0200

STYLE_SELECTION_MASK = (
    FS_SELECTION_ITALIC
    | FS_SELECTION_BOLD
    | FS_SELECTION_REGULAR
    | FS_SELECTION_OBLIQUE
)

MAC_STYLE_BOLD = 0x0001
MAC_STYLE_ITALIC = 0x0002

WINDOWS_PLATFORM = 3
WINDOWS_UNICODE_BMP = 1
WINDOWS_ENGLISH_US = 0x0409
WINDOWS_CHINESE_SIMPLIFIED = 0x0804
WINDOWS_CHINESE_TRADITIONAL = 0x0404

MAC_PLATFORM = 1
MAC_ROMAN = 0
MAC_ENGLISH = 0

OS2_UR1_BASIC_LATIN = 0x00000001
OS2_UR2_CJK_SYMBOLS = 1 << 16
OS2_UR2_CJK_UNIFIED = 1 << 27
OS2_CP_LATIN1 = 0x00000001
OS2_CP_CHINESE_SIMPLIFIED = 0x00040000


def require(
    condition: bool,
    code: str,
    message: str,
    *,
    details: dict[str, Any] | None = None,
) -> None:
    if not condition:
        raise WorkflowCheckError(
            code,
            message,
            details=details,
        )


def gb2312_han() -> set[int]:
    """Enumerate the 6,763 GB2312 first- and second-level Han characters.

    GB2312 zones 16..55 contain level-one Han characters.
    Zones 56..87 contain level-two Han characters.
    Positions 90..94 in zone 55 are unassigned.
    """

    codepoints = {
        ord(
            bytes(
                (zone + 0xA0, position + 0xA0)
            ).decode("gb2312")
        )
        for zone in range(16, 88)
        for position in range(1, 95)
        if not (zone == 55 and position > 89)
    }

    require(
        len(codepoints) == GB2312_HAN_COUNT,
        "GB2312_COUNT_MISMATCH",
        (
            f"Expected {GB2312_HAN_COUNT} GB2312 Han characters, "
            f"got {len(codepoints)}."
        ),
    )

    return codepoints


def read_characters(files: list[Path]) -> set[int]:
    """Read unique non-whitespace Unicode codepoints from UTF-8 text."""

    result: set[int] = set()

    for path in files:
        content = path.read_text(encoding="utf-8-sig")

        result.update(
            ord(character)
            for character in content
            if not character.isspace()
        )

    return result


def codepoint_sample(
    codepoints: set[int],
    limit: int = 32,
) -> list[str]:
    return [
        f"U+{codepoint:04X}"
        for codepoint in sorted(codepoints)[:limit]
    ]


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()

    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)

    return digest.hexdigest()


def validate_arguments(args: argparse.Namespace) -> None:
    if (
        not FAMILY_PATTERN.fullmatch(args.family)
        or args.family != args.family.strip()
        or "  " in args.family
    ):
        raise WorkflowUsageError(
            "INVALID_FAMILY",
            (
                "Use an ASCII family name starting with a letter, "
                "up to 55 characters, with letters, digits, single spaces, "
                "underscores or hyphens."
            ),
        )

    if (
        not math.isfinite(args.max_size_mib)
        or not 0 < args.max_size_mib <= MAX_FONT_SIZE_MIB
    ):
        raise WorkflowUsageError(
            "INVALID_FONT_SIZE_LIMIT",
            "--max-size-mib must be greater than 0 and at most 20.",
        )

    for option, value in (
        ("--regular-wght", args.regular_wght),
        ("--bold-wght", args.bold_wght),
    ):
        if not math.isfinite(value) or value <= 0:
            raise WorkflowUsageError(
                "INVALID_WEIGHT",
                f"{option} must be a positive finite number.",
            )


def font_identity(
    family: str,
    style: str,
) -> dict[int, str]:
    """Build aligned Windows (0x0409) and Macintosh name-table identities."""

    postscript_name = (
        family.replace(" ", "")
        + "-"
        + style
    )

    full_name = family if style == "Regular" else f"{family} {style}"

    return {
        1: family,
        2: style,
        3: f"1.000;{postscript_name}",
        4: full_name,
        6: postscript_name,
        16: family,
        17: style,
    }


def cjk_windows_identity(
    family: str,
    style: str,
) -> dict[int, str]:
    """Build weight-distinct Windows zh-CN/zh-TW (0x0804/0x0404) name records.

    On Simplified Chinese Windows PowerPoint, dual-weight embedded CJK EOT fonts
    under an uninstalled ASCII family silently fall back to SimSun if (3,1,0x0804)
    is omitted or if its typographic family (nameID=16) collides with the English
    (3,1,0x0409) family name. Providing a distinct localized family (`<Family> ZH`)
    and weight-distinct nameID=1/4 on 0x0804/0x0404 while keeping (3,1,0x0409)
    style-linked to `family` preserves native rendering on both Regular 400 and Bold 700.
    """

    localized_family = f"{family} ZH"

    return {
        1: f"{family} {style}",
        2: "Regular",
        4: f"{localized_family} {style}",
        16: localized_family,
        17: style,
    }


def has_cjk_ideographs(font: TTFont) -> bool:
    return any(
        0x4E00 <= codepoint <= 0x9FFF
        for codepoint in mapped_codepoints(font)
    )


def protected_notices(
    font: TTFont,
) -> set[tuple[int, int, int, int, bytes]]:
    """Capture original copyright and license records without rewriting them."""

    return {
        (
            record.nameID,
            record.platformID,
            record.platEncID,
            record.langID,
            record.toBytes(),
        )
        for record in font["name"].names
        if record.nameID in PROTECTED_NAME_IDS
    }


def validate_truetype(
    font: TTFont,
    label: str,
) -> None:
    missing_tables = [
        name
        for name in REQUIRED_TABLES
        if name not in font
    ]

    require(
        not missing_tables,
        "INVALID_TRUETYPE",
        f"{label} is missing required TrueType tables.",
        details={
            "missingTables": missing_tables,
        },
    )

    require(
        "CFF " not in font and "CFF2" not in font,
        "CFF_NOT_SUPPORTED",
        (
            f"{label} contains CFF outlines. "
            "This workflow requires TrueType glyf outlines."
        ),
    )

    fs_type = int(font["OS/2"].fsType)

    require(
        fs_type == 0,
        "EMBEDDING_RESTRICTED",
        (
            f"{label} declares OS/2.fsType=0x{fs_type:04X}. "
            "Strict editable-PPTX preparation requires fsType=0. "
            "No embedding permissions have been changed."
        ),
        details={
            "fsType": fs_type,
        },
    )

    require(
        font["maxp"].numGlyphs > 1,
        "EMPTY_GLYPH_SET",
        f"{label} does not contain usable TrueType glyphs.",
    )


def mapped_codepoints(font: TTFont) -> set[int]:
    """Return Unicode mappings with a non-.notdef glyph."""

    cmap = font.getBestCmap() or {}

    return {
        codepoint
        for codepoint, glyph in cmap.items()
        if font.getGlyphID(glyph) != 0
    }


def require_coverage(
    font: TTFont,
    required: set[int],
    label: str,
) -> set[int]:
    actual = mapped_codepoints(font)

    missing = required - actual

    require(
        not missing,
        "MISSING_GLYPHS",
        f"{label} is missing {len(missing)} required Unicode codepoints.",
        details={
            "requiredCount": len(required),
            "mappedCount": len(actual),
            "missingCount": len(missing),
            "missingSample": codepoint_sample(missing),
        },
    )

    return actual


def instantiate_weight(
    font: TTFont,
    axis_weight: float,
    label: str,
) -> bool:
    """Pin every variable axis to produce a genuine static instance."""

    if "fvar" not in font:
        return False

    axes = {
        axis.axisTag: axis
        for axis in font["fvar"].axes
    }

    weight_axis = axes.get("wght")

    if weight_axis is None:
        raise WorkflowUsageError(
            "WEIGHT_AXIS_MISSING",
            f"{label} is variable but has no wght axis.",
        )

    if not weight_axis.minValue <= axis_weight <= weight_axis.maxValue:
        raise WorkflowUsageError(
            "WEIGHT_OUT_OF_RANGE",
            (
                f"{label} wght={axis_weight} is outside "
                f"{weight_axis.minValue}..{weight_axis.maxValue}."
            ),
            details={
                "requested": axis_weight,
                "minimum": weight_axis.minValue,
                "maximum": weight_axis.maxValue,
            },
        )

    limits = {
        tag: axis.defaultValue
        for tag, axis in axes.items()
    }

    limits["wght"] = axis_weight

    instantiateVariableFont(
        font,
        limits,
        inplace=True,
        optimize=True,
    )

    require(
        "fvar" not in font,
        "VARIABLE_FONT_REMAINS",
        f"{label} could not be fully instantiated.",
    )

    return True


def subset_font(
    font: TTFont,
    required: set[int],
) -> None:
    """Subset without dropping original legal notices or layout features."""

    options = subset.Options()

    options.layout_features = ["*"]
    options.layout_scripts = ["*"]
    options.layout_closure = True

    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.name_legacy = True

    options.legacy_kern = True
    options.hinting = True

    options.notdef_glyph = True
    options.notdef_outline = True

    options.ignore_missing_unicodes = False
    options.ignore_missing_glyphs = False

    options.recalc_timestamp = False

    subsetter = subset.Subsetter(options=options)

    subsetter.populate(
        unicodes=sorted(required),
    )

    subsetter.subset(font)


def align_metadata(
    font: TTFont,
    family: str,
    style: str,
) -> None:
    """Align normal/bold style linking and CJK Windows compatibility without changing fsType."""

    bold = style == "Bold"
    cjk = has_cjk_ideographs(font)

    identity = font_identity(family, style)

    name_table = font["name"]

    # IDs 18, 21, 22 and 25 can carry stale family or instance names.
    for name_id in (*identity, 18, 21, 22, 25):
        name_table.removeNames(nameID=name_id)

    for name_id, value in identity.items():
        name_table.setName(
            value,
            name_id,
            WINDOWS_PLATFORM,
            WINDOWS_UNICODE_BMP,
            WINDOWS_ENGLISH_US,
        )

        name_table.setName(
            value,
            name_id,
            MAC_PLATFORM,
            MAC_ROMAN,
            MAC_ENGLISH,
        )

    if cjk:
        zh_identity = cjk_windows_identity(family, style)
        for lang_id in (
            WINDOWS_CHINESE_SIMPLIFIED,
            WINDOWS_CHINESE_TRADITIONAL,
        ):
            for name_id, value in zh_identity.items():
                name_table.setName(
                    value,
                    name_id,
                    WINDOWS_PLATFORM,
                    WINDOWS_UNICODE_BMP,
                    lang_id,
                )

    os2 = font["OS/2"]

    os2.usWeightClass = 700 if bold else 400

    os2.fsSelection = (
        int(os2.fsSelection) & ~STYLE_SELECTION_MASK
    ) | (
        FS_SELECTION_BOLD if bold else FS_SELECTION_REGULAR
    )

    # fontTools.subset recalculates OS/2 code-page ranges and can clear bit 18
    # (CP936 Simplified Chinese) when GB2312 symbol zones are not fully populated,
    # preventing Windows GDI AddFontMemResourceEx from registering the CJK font pair.
    if cjk:
        if hasattr(os2, "ulUnicodeRange1"):
            os2.ulUnicodeRange1 = (
                int(os2.ulUnicodeRange1) | OS2_UR1_BASIC_LATIN
            )
        if hasattr(os2, "ulUnicodeRange2"):
            os2.ulUnicodeRange2 = (
                int(os2.ulUnicodeRange2)
                | OS2_UR2_CJK_SYMBOLS
                | OS2_UR2_CJK_UNIFIED
            )
        if hasattr(os2, "ulCodePageRange1"):
            os2.ulCodePageRange1 = (
                int(os2.ulCodePageRange1)
                | OS2_CP_LATIN1
                | OS2_CP_CHINESE_SIMPLIFIED
            )

    head = font["head"]

    head.macStyle = (
        int(head.macStyle)
        & ~(MAC_STYLE_BOLD | MAC_STYLE_ITALIC)
    ) | (
        MAC_STYLE_BOLD if bold else 0
    )


def validate_identity(
    font: TTFont,
    family: str,
    style: str,
) -> None:
    identity = font_identity(family, style)
    cjk = has_cjk_ideographs(font)
    zh_identity = cjk_windows_identity(family, style) if cjk else {}

    expected_by_key: dict[tuple[int, int, int, int], str] = {}
    for name_id, expected in identity.items():
        expected_by_key[(name_id, WINDOWS_PLATFORM, WINDOWS_UNICODE_BMP, WINDOWS_ENGLISH_US)] = expected
        expected_by_key[(name_id, MAC_PLATFORM, MAC_ROMAN, MAC_ENGLISH)] = expected

    if cjk:
        for lang_id in (
            WINDOWS_CHINESE_SIMPLIFIED,
            WINDOWS_CHINESE_TRADITIONAL,
        ):
            for name_id, expected in zh_identity.items():
                expected_by_key[(name_id, WINDOWS_PLATFORM, WINDOWS_UNICODE_BMP, lang_id)] = expected

    name_table = font["name"]

    for name_id, expected in identity.items():
        actual_records = {
            (record.nameID, record.platformID, record.platEncID, record.langID): record.toUnicode()
            for record in name_table.names
            if record.nameID == name_id
        }
        expected_records = {
            key: value
            for key, value in expected_by_key.items()
            if key[0] == name_id
        }

        require(
            actual_records == expected_records,
            "FONT_NAME_MISMATCH",
            f"{style} contains inconsistent name records for ID {name_id}.",
            details={
                "nameId": name_id,
                "expected": {str(k): v for k, v in expected_records.items()},
                "actual": {str(k): v for k, v in actual_records.items()},
            },
        )

        windows_record = name_table.getName(
            name_id,
            WINDOWS_PLATFORM,
            WINDOWS_UNICODE_BMP,
            WINDOWS_ENGLISH_US,
        )

        require(
            windows_record is not None
            and windows_record.toUnicode() == expected,
            "WINDOWS_NAME_MISSING",
            f"{style} is missing the Windows name record for ID {name_id}.",
        )

    if cjk:
        zh_family_record = name_table.getName(
            1,
            WINDOWS_PLATFORM,
            WINDOWS_UNICODE_BMP,
            WINDOWS_CHINESE_SIMPLIFIED,
        )
        require(
            zh_family_record is not None
            and zh_family_record.toUnicode() == zh_identity[1],
            "WINDOWS_ZH_CN_NAME_MISSING",
            f"{style} is missing the Windows zh-CN (0x0804) weight-distinct name record.",
        )

    bold = style == "Bold"

    expected_weight = 700 if bold else 400

    expected_selection = (
        FS_SELECTION_BOLD if bold else FS_SELECTION_REGULAR
    )

    expected_mac_style = MAC_STYLE_BOLD if bold else 0

    os2 = font["OS/2"]

    require(
        int(os2.usWeightClass) == expected_weight,
        "FONT_WEIGHT_MISMATCH",
        f"{style} has an incorrect OS/2.usWeightClass.",
    )

    require(
        (int(os2.fsSelection) & STYLE_SELECTION_MASK)
        == expected_selection,
        "FONT_SELECTION_MISMATCH",
        f"{style} has inconsistent OS/2.fsSelection style flags.",
    )

    if cjk and hasattr(os2, "ulCodePageRange1"):
        require(
            (int(os2.ulCodePageRange1) & OS2_CP_CHINESE_SIMPLIFIED) != 0,
            "CP936_FLAG_MISSING",
            f"{style} lost OS/2.ulCodePageRange1 CP936 (0x00040000) flag after subsetting.",
        )

    actual_mac_style = (
        int(font["head"].macStyle)
        & (MAC_STYLE_BOLD | MAC_STYLE_ITALIC)
    )

    require(
        actual_mac_style == expected_mac_style,
        "FONT_MAC_STYLE_MISMATCH",
        f"{style} has inconsistent head.macStyle flags.",
    )


def verify_written_font(
    path: Path,
    family: str,
    style: str,
    required: set[int],
    manuscript: set[int],
    max_bytes: int,
    notices: set[tuple[int, int, int, int, bytes]],
) -> tuple[dict[str, Any], set[int]]:
    """Reopen the written TTF and check the actual serialized result."""

    size = path.stat().st_size

    require(
        0 < size <= max_bytes,
        "FONT_SIZE_LIMIT",
        f"{style} is {size} bytes. Limit: {max_bytes} bytes.",
        details={
            "bytes": size,
            "maximumBytes": max_bytes,
        },
    )

    with TTFont(
        path,
        lazy=False,
        recalcTimestamp=False,
    ) as actual:
        validate_truetype(actual, style)

        require(
            actual.flavor is None,
            "COMPRESSED_OUTPUT",
            f"{style} output must be an uncompressed TTF.",
        )

        require(
            "fvar" not in actual,
            "VARIABLE_FONT_REMAINS",
            f"{style} output still contains a variable-font axis table.",
        )

        require(
            "gvar" not in actual,
            "VARIABLE_OUTLINES_REMAIN",
            f"{style} output still contains variable glyph deltas.",
        )

        validate_identity(
            actual,
            family,
            style,
        )

        require(
            notices.issubset(protected_notices(actual)),
            "LICENSE_METADATA_LOST",
            f"{style} lost original copyright or license name records.",
        )

        actual_codes = require_coverage(
            actual,
            required,
            style,
        )

        missing_manuscript = manuscript - actual_codes

        require(
            not missing_manuscript,
            "MANUSCRIPT_COVERAGE_FAILED",
            f"{style} does not cover the complete manuscript.",
            details={
                "missingCount": len(missing_manuscript),
                "missingSample": codepoint_sample(missing_manuscript),
            },
        )

        report = {
            "style": style,
            "family": family,
            "weight": int(actual["OS/2"].usWeightClass),
            "fsType": int(actual["OS/2"].fsType),
            "fsSelection": int(actual["OS/2"].fsSelection),
            "macStyle": int(actual["head"].macStyle),
            "hasGlyf": "glyf" in actual,
            "hasFvar": "fvar" in actual,
            "static": True,
            "bytes": size,
            "sizeMiB": round(size / (1024 * 1024), 4),
            "glyphCount": int(actual["maxp"].numGlyphs),
            "codepointCount": len(actual_codes),
            "requiredCodepointCount": len(required),
            "missingCount": len(required - actual_codes),
            "manuscriptCoveredCount": len(
                manuscript & actual_codes
            ),
            "manuscriptMissingCount": len(missing_manuscript),
            "licenseMetadataPreserved": True,
        }

    report["sha256"] = file_sha256(path)

    return report, actual_codes


def build_font(
    source: Path,
    destination: Path,
    family: str,
    style: str,
    axis_weight: float,
    required: set[int],
    manuscript: set[int],
    max_bytes: int,
) -> tuple[dict[str, Any], set[int]]:
    """Generate one static font and validate it from the written file."""

    try:
        with TTFont(
            source,
            recalcTimestamp=False,
        ) as font:
            validate_truetype(font, style)

            notices = protected_notices(font)

            variable = instantiate_weight(
                font,
                axis_weight,
                style,
            )

            # Validate source coverage before subsetting so a missing glyph
            # is reported in terms of Unicode characters.
            require_coverage(
                font,
                required,
                f"{style} source",
            )

            # WOFF and WOFF2 inputs must serialize as raw sfnt TTF files.
            font.flavor = None

            # Variable-font style attributes can retain obsolete weight
            # names after static instancing and family renaming.
            if "STAT" in font:
                del font["STAT"]

            subset_font(
                font,
                required,
            )

            align_metadata(
                font,
                family,
                style,
            )

            font.save(destination)

        report, codes = verify_written_font(
            destination,
            family,
            style,
            required,
            manuscript,
            max_bytes,
            notices,
        )

    except TTLibError as error:
        raise WorkflowCheckError(
            "FONT_PROCESSING_FAILED",
            f"Cannot process {style} font: {error}",
        ) from error

    report["sourceWasVariable"] = variable

    report["sourceWght"] = (
        axis_weight if variable else None
    )

    return report, codes


def run(args: argparse.Namespace) -> dict[str, Any]:
    validate_arguments(args)

    regular_source = input_file(args.regular_source)
    bold_source = input_file(args.bold_source)

    text_files = [
        input_file(path)
        for path in args.text_file
    ]

    extra_files = (
        [input_file(args.extra_chars_file)]
        if args.extra_chars_file
        else []
    )

    license_file = (
        input_file(args.license_file)
        if args.license_file
        else None
    )

    out_dir = output_directory(args.out_dir)

    manuscript = read_characters(text_files)

    if not manuscript:
        raise WorkflowUsageError(
            "EMPTY_MANUSCRIPT",
            "The manuscript contains no non-whitespace characters.",
        )

    extra = read_characters(extra_files)

    han = gb2312_han()

    punctuation = {
        ord(character)
        for character in COMMON_CJK_PUNCTUATION
    }

    required = (
        han
        | manuscript
        | extra
        | set(PRINTABLE_ASCII)
        | punctuation
    )

    max_bytes = int(
        args.max_size_mib * 1024 * 1024
    )

    sources = [
        regular_source,
        bold_source,
        *text_files,
        *extra_files,
    ]

    outputs = {
        "regular": out_dir / f"{args.family}-Regular.ttf",
        "bold": out_dir / f"{args.family}-Bold.ttf",
        "report": out_dir / "font-report.json",
    }

    warnings: list[str] = []

    if license_file is not None:
        sources.append(license_file)

        license_name = (
            "OFL.txt"
            if license_file.name.casefold() == "ofl.txt"
            else "LICENSE.txt"
        )

        outputs["license"] = out_dir / license_name

    else:
        warnings.append(
            "No license file was supplied. "
            "Review the original font license and copyright "
            "before distributing the prepared fonts."
        )

    with staged_outputs(
        outputs,
        sources,
        overwrite=args.overwrite,
    ) as temporary:
        regular, regular_codes = build_font(
            regular_source,
            temporary["regular"],
            args.family,
            "Regular",
            args.regular_wght,
            required,
            manuscript,
            max_bytes,
        )

        bold, bold_codes = build_font(
            bold_source,
            temporary["bold"],
            args.family,
            "Bold",
            args.bold_wght,
            required,
            manuscript,
            max_bytes,
        )

        difference = regular_codes ^ bold_codes

        require(
            not difference,
            "FONT_COVERAGE_MISMATCH",
            (
                "Regular and Bold have different Unicode coverage. "
                f"Symmetric difference: {len(difference)}."
            ),
            details={
                "differenceCount": len(difference),
                "regularOnlySample": codepoint_sample(
                    regular_codes - bold_codes
                ),
                "boldOnlySample": codepoint_sample(
                    bold_codes - regular_codes
                ),
            },
        )

        license_report: dict[str, Any] = {
            "provided": license_file is not None,
            "copied": False,
        }

        if license_file is not None:
            require(
                license_file.stat().st_size > 0,
                "EMPTY_LICENSE",
                "The supplied license file is empty.",
            )

            shutil.copyfile(
                license_file,
                temporary["license"],
            )

            source_digest = file_sha256(license_file)
            copied_digest = file_sha256(temporary["license"])

            require(
                source_digest == copied_digest,
                "LICENSE_COPY_MISMATCH",
                "The copied license file does not match the original.",
            )

            license_report.update(
                {
                    "copied": True,
                    "fileName": outputs["license"].name,
                    "sha256": copied_digest,
                }
            )

        regular["fileName"] = outputs["regular"].name
        bold["fileName"] = outputs["bold"].name

        if regular.get("sourceWasVariable") or bold.get("sourceWasVariable"):
            warnings.append(
                "One or both source fonts were variable fonts instantiated at build time. "
                "For dual-weight CJK delivery on Windows PowerPoint, prefer native static "
                "TrueType SIL OFL sources (such as Sarasa UI SC or ChillRoundGothic) to "
                "avoid dual-weight GID-mismatch garbling."
            )

        total_bytes = (
            regular["bytes"]
            + bold["bytes"]
        )

        report: dict[str, Any] = {
            "command": "fonts",
            "status": "passed",
            "family": args.family,
            "gb2312HanCount": len(han),
            "printableAsciiCount": len(PRINTABLE_ASCII),
            "commonCjkPunctuationCount": len(punctuation),
            "manuscriptUniqueCount": len(manuscript),
            "extraCodepointCount": len(extra),
            "requestedCodepointCount": len(required),
            "maximumBytesPerFont": max_bytes,
            "regular": regular,
            "bold": bold,
            "coverageDifferenceCount": len(difference),
            "manuscriptMissingCount": 0,
            "totalBytes": total_bytes,
            "totalMiB": round(
                total_bytes / (1024 * 1024),
                4,
            ),
            "license": license_report,
            "outputs": {
                key: str(path)
                for key, path in outputs.items()
            },
            "warnings": warnings,
            "errors": [],
        }

        temporary["report"].write_bytes(
            json_bytes(report)
        )

    return report
