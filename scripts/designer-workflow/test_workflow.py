"""Offline unit tests for Amy Designer Workflow CLI toolkit (Python >= 3.10).

Uses purely synthetic in-memory/temporary fixtures (FontBuilder TrueType fonts,
Pillow RGBA frames/ROI images, synthetic OOXML ZIP archives, mocked COM/worker).
Zero external copyrighted assets, zero network access, zero live PowerPoint launch.
"""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

WORKFLOW_DIR = Path(__file__).resolve().parent
if str(WORKFLOW_DIR) not in sys.path:
    sys.path.insert(0, str(WORKFLOW_DIR))

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw

import cli
import common
import fonts
import frame
import svg
import verify


def run_cli(argv: list[str]) -> tuple[int, dict]:
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    with redirect_stdout(stdout_buf), redirect_stderr(stderr_buf):
        code = cli.main(argv)
    raw = stdout_buf.getvalue().strip()
    return code, json.loads(raw) if raw else {}


def build_synthetic_ttf(
    path: Path,
    codepoints: set[int],
    *,
    family: str = "SynthRound",
    style: str = "Regular",
    fs_type: int = 0,
    weight: int = 400,
) -> Path:
    """Create a fast, valid static TrueType font covering all given codepoints."""
    fb = FontBuilder(1000, isTTF=True)
    glyph_order = [".notdef", "g_box"]
    fb.setupGlyphOrder(glyph_order)

    cmap = {cp: "g_box" for cp in sorted(codepoints)}
    fb.setupCharacterMap(cmap)

    def make_rect_glyph(x0: int, y0: int, x1: int, y1: int):
        pen = TTGlyphPen(None)
        pen.moveTo((x0, y0))
        pen.lineTo((x1, y0))
        pen.lineTo((x1, y1))
        pen.lineTo((x0, y1))
        pen.closePath()
        return pen.glyph()

    fb.setupGlyf({
        ".notdef": make_rect_glyph(50, 0, 450, 700),
        "g_box": make_rect_glyph(100, 50, 600, 750),
    })
    fb.setupHorizontalMetrics({
        ".notdef": (500, 50),
        "g_box": (700, 100),
    })
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({
        "copyright": "Copyright (c) Synthetic Test Author",
        "familyName": family,
        "styleName": style,
        "uniqueFontIdentifier": f"1.000;{family}-{style}",
        "fullName": f"{family} {style}",
        "version": "Version 1.000",
        "psName": f"{family}-{style}",
        "licenseDescription": "SIL Open Font License 1.1",
        "licenseInfoURL": "https://scripts.sil.org/OFL",
    })
    fb.setupOS2(
        sTypoAscender=800,
        sTypoDescender=-200,
        usWinAscent=800,
        usWinDescent=200,
        usWeightClass=weight,
        fsType=fs_type,
        fsSelection=0x0020 if style == "Bold" else 0x0040,
    )
    fb.setupPost()
    fb.font["head"].macStyle = 0x0001 if style == "Bold" else 0x0000
    fb.save(str(path))
    return path


def build_synthetic_pptx(
    path: Path,
    *,
    slide_texts: list[str],
    family: str = "SynthDeckRound",
    styles: tuple[str, ...] = ("regular", "bold"),
    extra_entries: dict[str, bytes] | None = None,
) -> Path:
    rels_items: list[str] = []
    sld_ids: list[str] = []
    files: dict[str, bytes] = {}

    rid = 1
    for i, text in enumerate(slide_texts, start=1):
        rels_items.append(
            f'<Relationship Id="rId{rid}" '
            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" '
            f'Target="slides/slide{i}.xml"/>'
        )
        sld_ids.append(f'<p:sldId id="{255 + i}" r:id="rId{rid}"/>')
        files[f"ppt/slides/slide{i}.xml"] = (
            '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            '<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r>'
            f'<a:rPr><a:latin typeface="{family}"/><a:ea typeface="{family}"/></a:rPr>'
            f'<a:t>{text}</a:t>'
            '</a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
        ).encode("utf-8")
        rid += 1

    slot_xml: list[str] = []
    for idx, style in enumerate(styles, start=1):
        fnt_target = f"fonts/font{idx}.fntdata"
        rels_items.append(
            f'<Relationship Id="rId{rid}" '
            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" '
            f'Target="{fnt_target}"/>'
        )
        slot_xml.append(f'<p:{style} r:id="rId{rid}"/>')
        files[f"ppt/{fnt_target}"] = b"SYNTHETIC_EOT_PAYLOAD_" + style.encode("ascii")
        rid += 1

    embedded_lst = ""
    if slot_xml:
        embedded_lst = (
            "<p:embeddedFontLst><p:embeddedFont>"
            f'<p:font typeface="{family}"/>'
            + "".join(slot_xml)
            + "</p:embeddedFont></p:embeddedFontLst>"
        )

    files["ppt/presentation.xml"] = (
        '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<p:sldIdLst>{"".join(sld_ids)}</p:sldIdLst>'
        '<p:sldSz cx="12192000" cy="6858000"/>'
        f"{embedded_lst}"
        "</p:presentation>"
    ).encode("utf-8")

    files["ppt/_rels/presentation.xml.rels"] = (
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + "".join(rels_items)
        + "</Relationships>"
    ).encode("utf-8")

    if extra_entries:
        files.update(extra_entries)

    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in files.items():
            zf.writestr(name, data)

    return path


class TestCommonAndCli(unittest.TestCase):
    def test_argument_error_returns_exit_2_and_json(self) -> None:
        code, report = run_cli(["fonts"])
        self.assertEqual(code, common.EXIT_USAGE)
        self.assertEqual(report["command"], "fonts")
        self.assertEqual(report["status"], "failed")
        self.assertEqual(report["errors"][0]["code"], "ARGUMENT_ERROR")

    def test_safe_path_blocks_parent_traversal_and_null(self) -> None:
        with self.assertRaises(common.WorkflowUsageError) as ctx1:
            common.safe_path("../escape.txt")
        self.assertEqual(ctx1.exception.code, "PARENT_PATH_NOT_ALLOWED")

        with self.assertRaises(common.WorkflowUsageError) as ctx2:
            common.safe_path("bad\x00path.txt")
        self.assertEqual(ctx2.exception.code, "INVALID_PATH")

    def test_staged_outputs_enforces_non_overwrite_and_input_collision(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            src = root / "in.txt"
            dst = root / "out.txt"
            src.write_bytes(b"input")
            dst.write_bytes(b"existing")

            with self.assertRaises(common.WorkflowUsageError) as ctx_exists:
                with common.staged_outputs({"out": dst}, [src], overwrite=False):
                    pass
            self.assertEqual(ctx_exists.exception.code, "OUTPUT_EXISTS")

            with self.assertRaises(common.WorkflowUsageError) as ctx_collide:
                with common.staged_outputs({"out": src}, [src], overwrite=True):
                    pass
            self.assertEqual(ctx_collide.exception.code, "INPUT_OUTPUT_COLLISION")


class TestFontsCommand(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.root = Path(cls._tmp.name).resolve()
        cls.base_codepoints = (
            fonts.gb2312_han()
            | set(fonts.PRINTABLE_ASCII)
            | {ord(c) for c in fonts.COMMON_CJK_PUNCTUATION}
            | {ord(c) for c in "星布谷地测试演示"}
        )
        cls.reg_ttf = build_synthetic_ttf(
            cls.root / "src-reg.ttf",
            cls.base_codepoints,
            family="SourceRound",
            style="Regular",
            weight=400,
            fs_type=0,
        )
        cls.bold_ttf = build_synthetic_ttf(
            cls.root / "src-bold.ttf",
            cls.base_codepoints,
            family="SourceRound",
            style="Bold",
            weight=700,
            fs_type=0,
        )
        cls.restricted_ttf = build_synthetic_ttf(
            cls.root / "src-restricted.ttf",
            cls.base_codepoints,
            family="LockedFont",
            style="Regular",
            weight=400,
            fs_type=2,
        )
        cls.manuscript = cls.root / "manuscript.txt"
        cls.manuscript.write_text("星布谷地，你好世界！2026\n", encoding="utf-8")
        cls.license_txt = cls.root / "OFL.txt"
        cls.license_txt.write_text("SIL Open Font License 1.1\n", encoding="utf-8")

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmp.cleanup()

    def test_gb2312_han_exact_count_and_probe_chars(self) -> None:
        han = fonts.gb2312_han()
        self.assertEqual(len(han), 6763)
        for ch in "测试星布谷地":
            self.assertIn(ord(ch), han)

    def test_fonts_happy_path_dual_weight_alignment(self) -> None:
        out_dir = self.root / "out-ok"
        code, report = run_cli([
            "fonts",
            "--regular-source", str(self.reg_ttf),
            "--bold-source", str(self.bold_ttf),
            "--family", "DemoDeckRound",
            "--text-file", str(self.manuscript),
            "--license-file", str(self.license_txt),
            "--out-dir", str(out_dir),
        ])
        self.assertEqual(code, common.EXIT_OK, report)
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["gb2312HanCount"], 6763)
        self.assertEqual(report["coverageDifferenceCount"], 0)
        self.assertEqual(report["manuscriptMissingCount"], 0)
        self.assertEqual(report["regular"]["weight"], 400)
        self.assertEqual(report["bold"]["weight"], 700)
        self.assertEqual(report["regular"]["fsType"], 0)
        self.assertEqual(report["bold"]["fsType"], 0)
        self.assertTrue((out_dir / "DemoDeckRound-Regular.ttf").is_file())
        self.assertTrue((out_dir / "DemoDeckRound-Bold.ttf").is_file())
        self.assertTrue((out_dir / "OFL.txt").is_file())
        self.assertTrue((out_dir / "font-report.json").is_file())

        with TTFont(out_dir / "DemoDeckRound-Regular.ttf") as reg_font:
            self.assertEqual(reg_font["OS/2"].usWeightClass, 400)
            self.assertEqual(reg_font["OS/2"].fsType, 0)
            self.assertEqual(reg_font["head"].macStyle & 1, 0)
            # CP936 Simplified Chinese codepage flag (0x00040000) must survive subsetting
            self.assertNotEqual(reg_font["OS/2"].ulCodePageRange1 & 0x00040000, 0)
            # Regular FullName (0x0409) omits "Regular" per OpenType/EOT spec
            self.assertEqual(reg_font["name"].getName(4, 3, 1, 0x0409).toUnicode(), "DemoDeckRound")
            # zh-CN (0x0804) carries distinct localized family + weight-distinct nameID=1/4
            self.assertEqual(reg_font["name"].getName(1, 3, 1, 0x0804).toUnicode(), "DemoDeckRound Regular")
            self.assertEqual(reg_font["name"].getName(2, 3, 1, 0x0804).toUnicode(), "Regular")
            self.assertEqual(reg_font["name"].getName(4, 3, 1, 0x0804).toUnicode(), "DemoDeckRound ZH Regular")
            self.assertEqual(reg_font["name"].getName(16, 3, 1, 0x0804).toUnicode(), "DemoDeckRound ZH")

        with TTFont(out_dir / "DemoDeckRound-Bold.ttf") as bold_font:
            self.assertEqual(bold_font["OS/2"].usWeightClass, 700)
            self.assertEqual(bold_font["OS/2"].fsType, 0)
            self.assertEqual(bold_font["head"].macStyle & 1, 1)
            self.assertNotEqual(bold_font["OS/2"].ulCodePageRange1 & 0x00040000, 0)
            self.assertEqual(bold_font["name"].getName(4, 3, 1, 0x0409).toUnicode(), "DemoDeckRound Bold")
            self.assertEqual(bold_font["name"].getName(1, 3, 1, 0x0804).toUnicode(), "DemoDeckRound Bold")
            self.assertEqual(bold_font["name"].getName(2, 3, 1, 0x0804).toUnicode(), "Regular")
            self.assertEqual(bold_font["name"].getName(4, 3, 1, 0x0804).toUnicode(), "DemoDeckRound ZH Bold")
            self.assertEqual(bold_font["name"].getName(16, 3, 1, 0x0804).toUnicode(), "DemoDeckRound ZH")

    def test_fonts_rejects_restricted_fstype_without_mutating(self) -> None:
        code, report = run_cli([
            "fonts",
            "--regular-source", str(self.restricted_ttf),
            "--bold-source", str(self.bold_ttf),
            "--family", "BlockedFamily",
            "--text-file", str(self.manuscript),
            "--out-dir", str(self.root / "out-restricted"),
        ])
        self.assertEqual(code, common.EXIT_FAILED)
        self.assertEqual(report["errors"][0]["code"], "EMBEDDING_RESTRICTED")
        with TTFont(self.restricted_ttf) as orig:
            self.assertEqual(orig["OS/2"].fsType, 2)

    def test_fonts_rejects_missing_manuscript_glyph_and_size_limit(self) -> None:
        rare_txt = self.root / "rare.txt"
        rare_txt.write_text("星布谷地★", encoding="utf-8")
        code, report = run_cli([
            "fonts",
            "--regular-source", str(self.reg_ttf),
            "--bold-source", str(self.bold_ttf),
            "--family", "MissingGlyphFamily",
            "--text-file", str(rare_txt),
            "--out-dir", str(self.root / "out-missing"),
        ])
        self.assertEqual(code, common.EXIT_FAILED)
        self.assertEqual(report["errors"][0]["code"], "MISSING_GLYPHS")

        code2, report2 = run_cli([
            "fonts",
            "--regular-source", str(self.reg_ttf),
            "--bold-source", str(self.bold_ttf),
            "--family", "TinyLimitFamily",
            "--text-file", str(self.manuscript),
            "--max-size-mib", "0.001",
            "--out-dir", str(self.root / "out-tiny"),
        ])
        self.assertEqual(code2, common.EXIT_FAILED)
        self.assertEqual(report2["errors"][0]["code"], "FONT_SIZE_LIMIT")


class TestFrameCommand(unittest.TestCase):
    def _make_frame_and_photo(self, root: Path, *, gap: bool = False) -> tuple[Path, Path]:
        im = Image.new("RGBA", (120, 100), (0, 0, 0, 0))
        draw = ImageDraw.Draw(im)
        draw.rounded_rectangle([16, 16, 103, 83], radius=14, fill=(180, 130, 80, 255))
        draw.rounded_rectangle([28, 28, 91, 71], radius=8, fill=(180, 130, 80, 140))
        draw.rounded_rectangle([30, 30, 89, 69], radius=6, fill=(0, 0, 0, 0))
        if gap:
            for y in range(0, 32):
                im.putpixel((60, y), (0, 0, 0, 0))
        fp = root / ("frame-gap.png" if gap else "frame.png")
        im.save(fp)

        photo = Image.new("RGBA", (200, 150), (30, 110, 220, 255))
        pp = root / "photo.png"
        photo.save(pp)
        return fp, pp

    def test_frame_composition_and_guards(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            fp, pp = self._make_frame_and_photo(root, gap=False)
            out = root / "comp.png"

            code, report = run_cli([
                "frame", "--frame", str(fp), "--photo", str(pp), "--output", str(out),
            ])
            self.assertEqual(code, common.EXIT_OK, report)
            self.assertGreater(report["windowPixels"], 0)
            self.assertGreater(report["bleedPixels"], 0)
            self.assertTrue(out.is_file())
            self.assertTrue(out.with_suffix(".mask.png").is_file())
            self.assertTrue(out.with_suffix(".preview.png").is_file())

            with Image.open(out) as comp:
                # Exterior corner must remain fully transparent
                self.assertEqual(comp.getpixel((2, 2))[3], 0)
                # Interior center must contain photo blue color
                self.assertEqual(comp.getpixel((60, 50)), (30, 110, 220, 255))

            # Non-overwrite guard
            code_dup, report_dup = run_cli([
                "frame", "--frame", str(fp), "--photo", str(pp), "--output", str(out),
            ])
            self.assertEqual(code_dup, common.EXIT_USAGE)
            self.assertEqual(report_dup["errors"][0]["code"], "OUTPUT_EXISTS")

            # Seed out of bounds
            code_oob, report_oob = run_cli([
                "frame", "--frame", str(fp), "--photo", str(pp),
                "--output", str(root / "oob.png"), "--seed", "999", "10",
            ])
            self.assertEqual(code_oob, common.EXIT_USAGE)
            self.assertEqual(report_oob["errors"][0]["code"], "SEED_OUT_OF_BOUNDS")

            # Seed on opaque border
            code_op, report_op = run_cli([
                "frame", "--frame", str(fp), "--photo", str(pp),
                "--output", str(root / "op.png"), "--seed", "20", "50",
            ])
            self.assertEqual(code_op, common.EXIT_FAILED)
            self.assertEqual(report_op["errors"][0]["code"], "SEED_NOT_TRANSPARENT")

            # 1-pixel breach leaks to border
            fp_gap, _ = self._make_frame_and_photo(root, gap=True)
            code_leak, report_leak = run_cli([
                "frame", "--frame", str(fp_gap), "--photo", str(pp),
                "--output", str(root / "leak.png"),
            ])
            self.assertEqual(code_leak, common.EXIT_FAILED)
            self.assertEqual(report_leak["errors"][0]["code"], "WINDOW_LEAKS_TO_BORDER")


class TestSvgCommand(unittest.TestCase):
    def test_sanitize_svg_injects_xmlns_and_rejects_xss_and_external_refs(self) -> None:
        clean = svg.sanitize_svg(
            '<svg viewBox="0 0 32 32"><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs>'
            '<circle r="10" cx="16" cy="16" fill="url(#g)"/></svg>'
        )
        self.assertIn('xmlns="http://www.w3.org/2000/svg"', clean)

        # Deterministic canonical key regardless of attribute ordering / whitespace
        a = svg.sanitize_svg('<svg viewBox="0 0 16 16"> <rect width="4" height="4" fill="#fff"/> </svg>')
        b = svg.sanitize_svg('<svg viewBox="0 0 16 16"><rect fill="#fff" height="4" width="4"/></svg>')
        self.assertEqual(svg.raster_key(a, 16, 16, 3), svg.raster_key(b, 16, 16, 3))

        unsafe_vectors = [
            '<svg><script>alert(1)</script></svg>',
            '<svg onload="alert(1)"><rect width="4" height="4"/></svg>',
            '<svg><foreignObject><div/></foreignObject></svg>',
            '<!DOCTYPE svg SYSTEM "http://evil.example/x.dtd"><svg/>',
            '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.example/a.png"/></svg>',
            '<svg><image href="file:///etc/passwd"/></svg>',
            '<svg><rect style="fill:url(https://evil.example/x)"/></svg>',
        ]
        for payload in unsafe_vectors:
            with self.assertRaises(common.WorkflowUsageError) as ctx:
                svg.sanitize_svg(payload)
            self.assertEqual(ctx.exception.code, "UNSAFE_SVG", payload)

        with self.assertRaises(common.WorkflowUsageError) as ctx_txt:
            svg.sanitize_svg('<svg><text x="0" y="10">Editable</text></svg>')
        self.assertEqual(ctx_txt.exception.code, "SVG_CONTAINS_TEXT")

    def test_manifest_native_skip_fallback_reason_dedup_and_unavailable(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()

            # 1. Missing fallback reason -> exit 2
            m_bad = root / "bad.json"
            m_bad.write_text(json.dumps({
                "jobs": [{
                    "id": "div1",
                    "kind": "verified-export-fallback",
                    "width": 4,
                    "height": 28,
                    "svg": '<svg viewBox="0 0 4 28"><rect width="4" height="28" fill="#123456"/></svg>',
                }]
            }), encoding="utf-8")
            code, report = run_cli(["svg", "--manifest", str(m_bad), "--out-dir", str(root / "o1")])
            self.assertEqual(code, common.EXIT_USAGE)
            self.assertEqual(report["errors"][0]["code"], "MISSING_FALLBACK_REASON")

            # 2. Pure native-shape manifest -> exit 0 without launching worker
            m_native = root / "native.json"
            m_native.write_text(json.dumps({
                "jobs": [{"id": "card-1", "kind": "native-shape", "width": 200, "height": 100}]
            }), encoding="utf-8")
            code_n, report_n = run_cli(["svg", "--manifest", str(m_native), "--out-dir", str(root / "o2")])
            self.assertEqual(code_n, common.EXIT_OK, report_n)
            self.assertEqual(report_n["skippedNativeCount"], 1)
            self.assertEqual(report_n["rasterizedCount"], 0)

            # 3. Dedup + RGB-to-RGBA normalization with mocked rasterizer (no browser launch)
            m_mix = root / "mix.json"
            m_mix.write_text(json.dumps({
                "jobs": [
                    {"id": "icon-a", "kind": "complex-svg", "width": 16, "height": 16, "svg": '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#F58E77"/></svg>'},
                    {"id": "icon-b", "kind": "complex-svg", "width": 16, "height": 16, "svg": '<svg viewBox="0 0 16 16"><circle r="6" cy="8" cx="8" fill="#F58E77"/></svg>'},
                    {"id": "div-p4", "kind": "verified-export-fallback", "width": 4, "height": 20, "reason": "I-28", "svg": '<svg viewBox="0 0 4 20"><rect width="4" height="20" fill="#91A9D4"/></svg>'},
                ]
            }), encoding="utf-8")

            def fake_rasterizer(jobs, scale, browser_path):
                for idx, job in enumerate(jobs):
                    mode = "RGBA" if idx == 0 else "RGB"
                    color = (245, 142, 119, 255) if mode == "RGBA" else (145, 169, 212)
                    im = Image.new(mode, (job["width"] * scale, job["height"] * scale), color)
                    im.save(job["outputPath"], format="PNG")
                return {"status": "passed", "renderedCount": len(jobs), "browserVersion": "mock"}

            with patch.object(svg, "run_rasterizer", side_effect=fake_rasterizer):
                res = svg.run(cli.build_parser().parse_args([
                    "svg", "--manifest", str(m_mix), "--out-dir", str(root / "o3"), "--scale", "3"
                ]))
            self.assertEqual(res["rasterizedCount"], 2)
            self.assertEqual(res["deduplicatedCount"], 1)
            for p in res["outputs"]["pngFiles"]:
                with Image.open(p) as im:
                    self.assertEqual(im.mode, "RGBA")


class TestVerifyCommand(unittest.TestCase):
    def test_ooxml_inspection_and_zip_slip_guard(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            pptx = build_synthetic_pptx(
                root / "ok.pptx",
                slide_texts=["星布谷地封面", "第二页正文"],
                family="SynthDeckRound",
                styles=("regular", "bold"),
            )
            plan = {
                "pageCount": 2,
                "canvas": [1600, 900],
                "expectedFonts": [{"family": "SynthDeckRound", "styles": ["regular", "bold"], "requireUninstalled": False}],
                "editProbe": {"page": 1, "appendText": "测试", "expectedFamily": "SynthDeckRound"},
                "regions": [],
            }
            ooxml = verify.inspect_ooxml(pptx, plan)
            self.assertEqual(ooxml["status"], "passed")
            self.assertEqual(ooxml["slideCount"], 2)
            self.assertEqual(ooxml["totalEditableTextRuns"], 2)
            self.assertTrue(ooxml["probeTextAbsent"])

            # Missing bold slot -> failed
            pptx_no_bold = build_synthetic_pptx(
                root / "nobold.pptx",
                slide_texts=["星布谷地封面", "第二页正文"],
                family="SynthDeckRound",
                styles=("regular",),
            )
            ooxml_bad = verify.inspect_ooxml(pptx_no_bold, plan)
            self.assertEqual(ooxml_bad["status"], "failed")
            self.assertTrue(any("bold" in e for e in ooxml_bad["fontErrors"]))

            # Zip-Slip member -> UNSAFE_ZIP_ENTRY
            pptx_slip = build_synthetic_pptx(
                root / "slip.pptx",
                slide_texts=["a"],
                extra_entries={"../evil.xml": b"<x/>"},
            )
            with self.assertRaises(common.WorkflowCheckError) as ctx:
                verify.inspect_ooxml(pptx_slip, plan)
            self.assertEqual(ctx.exception.code, "UNSAFE_ZIP_ENTRY")

    def test_region_contrast_four_cases(self) -> None:
        region = {
            "id": "div-1",
            "page": 1,
            "target": [50, 20, 4, 80],
            "background": [34, 20, 4, 80],
            "minDelta": 20,
            "minSegmentPassRatio": 0.75,
        }

        # 1. Clean visible vertical divider (Δ = 120, 4/4 segments)
        im_ok = Image.new("RGB", (120, 120), (48, 48, 48))
        ImageDraw.Draw(im_ok).rectangle([50, 20, 53, 99], fill=(168, 168, 168))
        r_ok = verify.evaluate_region_contrast(im_ok, region)
        self.assertTrue(r_ok["passed"])
        self.assertEqual(r_ok["segmentPassCount"], 4)

        # 2. Completely vanished divider (Δ = 0)
        im_zero = Image.new("RGB", (120, 120), (48, 48, 48))
        r_zero = verify.evaluate_region_contrast(im_zero, region)
        self.assertFalse(r_zero["passed"])
        self.assertIn("LOW_CONTRAST", r_zero["failures"])

        # 3. Low-contrast faint divider (Δ = 8 < 20)
        im_low = Image.new("RGB", (120, 120), (48, 48, 48))
        ImageDraw.Draw(im_low).rectangle([50, 20, 53, 99], fill=(56, 56, 56))
        r_low = verify.evaluate_region_contrast(im_low, region)
        self.assertFalse(r_low["passed"])
        self.assertIn("LOW_CONTRAST", r_low["failures"])

        # 4. Interrupted line (only top 2 of 4 segments visible: overall mean Δ=60 >= 20, segment ratio=0.5 < 0.75)
        im_broken = Image.new("RGB", (120, 120), (48, 48, 48))
        ImageDraw.Draw(im_broken).rectangle([50, 20, 53, 59], fill=(168, 168, 168))
        r_broken = verify.evaluate_region_contrast(im_broken, region)
        self.assertFalse(r_broken["passed"])
        self.assertTrue(r_broken["deltaPassed"])
        self.assertIn("SEGMENT_INTERRUPTION", r_broken["failures"])

    def test_three_state_aggregation_and_offline_delivery_modes(self) -> None:
        # Failure must NEVER be masked by not_run
        mixed = {
            "ooxml": {"status": "failed"},
            "powerpointRender": {"status": "not_run"},
        }
        self.assertEqual(verify.aggregate_status(mixed, "draft"), "failed")
        self.assertEqual(verify.aggregate_status(mixed, "final"), "failed")

        # Offline passed + PowerPoint not_run -> draft=passed (0), final=not_run (3)
        partial = {
            "ooxml": {"status": "passed"},
            "chromiumCoverage": {"status": "passed"},
            "powerpointRender": {"status": "not_run", "reason": "WINDOWS_REQUIRED"},
        }
        self.assertEqual(verify.aggregate_status(partial, "draft"), "passed")
        self.assertEqual(verify.aggregate_status(partial, "final"), "not_run")

        # End-to-end offline verify.run() with IS_WINDOWS patched to False
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            pptx = build_synthetic_pptx(root / "deck.pptx", slide_texts=["封面测试文本"])
            chr_dir = root / "chromium"
            chr_dir.mkdir()
            slide = Image.new("RGB", (1600, 900), (240, 240, 240))
            ImageDraw.Draw(slide).rectangle([200, 100, 203, 179], fill=(80, 80, 80))
            slide.save(chr_dir / "slide-01.png")

            plan_path = root / "plan.json"
            plan_path.write_text(json.dumps({
                "pageCount": 1,
                "canvas": [1600, 900],
                "expectedFonts": [{"family": "SynthDeckRound", "styles": ["regular", "bold"], "requireUninstalled": False}],
                "regions": [{
                    "id": "div-01",
                    "page": 1,
                    "target": [200, 100, 4, 80],
                    "background": [180, 100, 4, 80],
                    "minDelta": 20,
                }],
            }), encoding="utf-8")

            with patch.object(verify, "IS_WINDOWS", False):
                draft_res = verify.run(cli.build_parser().parse_args([
                    "verify", "--pptx", str(pptx), "--chromium-dir", str(chr_dir),
                    "--plan", str(plan_path), "--out-dir", str(root / "out-draft"), "--delivery", "draft",
                ]))
                final_res = verify.run(cli.build_parser().parse_args([
                    "verify", "--pptx", str(pptx), "--chromium-dir", str(chr_dir),
                    "--plan", str(plan_path), "--out-dir", str(root / "out-final"), "--delivery", "final",
                ]))

            self.assertEqual(draft_res["status"], "passed")
            self.assertEqual(final_res["status"], "not_run")
            self.assertTrue((root / "out-final" / "verification-report.json").is_file())
            self.assertTrue((root / "out-final" / "regions" / "div-01.png").is_file())


if __name__ == "__main__":
    unittest.main()
