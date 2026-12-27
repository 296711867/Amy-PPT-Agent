#!/usr/bin/env python3
"""
Amy-PPT Smart Slide Image Cropper & Optimizer Worker (Pillow).

Features:
- EXIF orientation transpose before any measurement or crop.
- Optional uniform border auto-trim (`--auto-trim`).
- Explicit normalized crop box (`--crop-box x,y,w,h` in [0..1]) OR aspect-ratio /
  target-dimension cropping with focus strategies:
    * smart  : edge/gradient saliency center-of-mass crop (preserves subjects)
    * center / top / bottom / left / right
- Strictly refuses overwriting the source file (path + realpath + samefile + symlink checks).
- Explicit output dimension bounds (16..4096) and atomic sibling temp-file replacement.
- Outputs pure ASCII JSON (`ensure_ascii=True`) to stdout for Windows pipe safety.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
from typing import Tuple

from PIL import Image, ImageChops, ImageFilter, ImageOps

MAX_PIXELS = 40_000_000  # Guard against decompression bombs
MIN_DIM = 16
MAX_DIM = 4096
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def parse_aspect_ratio(raw: str) -> float:
    text = raw.strip()
    if ":" in text:
        parts = text.split(":", 1)
        w = float(parts[0].strip())
        h = float(parts[1].strip())
        if not (math.isfinite(w) and math.isfinite(h)) or w <= 0 or h <= 0:
            raise ValueError("Invalid aspect ratio")
        ratio = w / h
    else:
        ratio = float(text)
    if not math.isfinite(ratio) or ratio <= 0 or ratio > 100 or ratio < 0.01:
        raise ValueError("Invalid aspect ratio")
    return ratio


def parse_hex_rgb(raw: str) -> Tuple[int, int, int]:
    cleaned = raw.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(c * 2 for c in cleaned)
    if len(cleaned) != 6:
        return (4, 11, 26)
    try:
        return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))
    except ValueError:
        return (4, 11, 26)


def auto_trim_uniform_border(img: Image.Image, tolerance: int = 14) -> Image.Image:
    rgb = img.convert("RGB")
    bg_color = rgb.getpixel((0, 0))
    bg = Image.new("RGB", rgb.size, bg_color)
    diff = ImageChops.difference(rgb, bg).convert("L")
    mask = diff.point(lambda p: 255 if p > tolerance else 0)
    bbox = mask.getbbox()
    if not bbox:
        return img
    bw = bbox[2] - bbox[0]
    bh = bbox[3] - bbox[1]
    if bw < img.width * 0.2 or bh < img.height * 0.2:
        return img
    return img.crop(bbox)


def compute_saliency_center(img: Image.Image) -> Tuple[float, float]:
    """Compute normalized (cx, cy) saliency center using edge energy on a fast thumbnail."""
    thumb = img.convert("L")
    thumb.thumbnail((160, 160), Image.Resampling.BILINEAR)
    edges = thumb.filter(ImageFilter.FIND_EDGES)
    w, h = edges.size
    pixels = edges.load()
    total_weight = 0.0
    sum_x = 0.0
    sum_y = 0.0
    for y in range(1, max(1, h - 1)):
        for x in range(1, max(1, w - 1)):
            v = float(pixels[x, y])
            if v < 18.0:
                continue
            weight = v * v
            total_weight += weight
            sum_x += x * weight
            sum_y += y * weight
    if total_weight <= 0:
        return 0.5, 0.45
    return (sum_x / total_weight) / max(1, w), (sum_y / total_weight) / max(1, h)


def compute_crop_rect(
    src_w: int,
    src_h: int,
    target_ratio: float,
    focus: str,
    img: Image.Image,
) -> Tuple[int, int, int, int]:
    src_ratio = src_w / src_h
    if abs(src_ratio - target_ratio) < 1e-4:
        return 0, 0, src_w, src_h

    if src_ratio > target_ratio:
        crop_h = src_h
        crop_w = max(1, min(src_w, int(round(src_h * target_ratio))))
    else:
        crop_w = src_w
        crop_h = max(1, min(src_h, int(round(src_w / target_ratio))))

    max_x = src_w - crop_w
    max_y = src_h - crop_h

    if focus == "left":
        x, y = 0, max_y // 2
    elif focus == "right":
        x, y = max_x, max_y // 2
    elif focus == "top":
        x, y = max_x // 2, 0
    elif focus == "bottom":
        x, y = max_x // 2, max_y
    elif focus == "smart":
        cx, cy = compute_saliency_center(img)
        x = int(round(cx * src_w - crop_w / 2))
        y = int(round(cy * src_h - crop_h / 2))
        x = max(0, min(max_x, x))
        y = max(0, min(max_y, y))
    else:
        x, y = max_x // 2, max_y // 2

    return x, y, x + crop_w, y + crop_h


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="Amy-PPT smart image cropper")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--aspect-ratio", default="")
    parser.add_argument("--width", type=int, default=0)
    parser.add_argument("--height", type=int, default=0)
    parser.add_argument("--max-width", type=int, default=0)
    parser.add_argument(
        "--focus",
        choices=["smart", "center", "top", "bottom", "left", "right"],
        default="smart",
    )
    parser.add_argument("--crop-box", default="", help="Normalized x,y,w,h in [0..1]")
    parser.add_argument("--auto-trim", action="store_true")
    parser.add_argument("--format", choices=["png", "webp", "jpeg", "jpg"], default="")
    parser.add_argument("--quality", type=int, default=90)
    parser.add_argument("--bg-hex", default="#040B1A", help="Matte background hex when flattening RGBA to JPEG")
    args = parser.parse_args()

    # Validate dimension bounds before touching disk
    if args.width != 0 and not (MIN_DIM <= args.width <= MAX_DIM):
        raise ValueError(f"--width must be between {MIN_DIM} and {MAX_DIM}")
    if args.height != 0 and not (MIN_DIM <= args.height <= MAX_DIM):
        raise ValueError(f"--height must be between {MIN_DIM} and {MAX_DIM}")
    if args.max_width != 0 and not (64 <= args.max_width <= MAX_DIM):
        raise ValueError(f"--max-width must be between 64 and {MAX_DIM}")
    if args.width > 0 and args.height > 0 and args.width * args.height > MAX_PIXELS:
        raise ValueError("Requested output exceeds max pixel limit")

    input_path = os.path.abspath(args.input)
    output_path = os.path.abspath(args.output)
    if not os.path.isfile(input_path) or os.path.islink(input_path):
        raise ValueError("Input must be an existing regular file")
    if os.path.islink(output_path):
        raise ValueError("Output path must not be a symbolic link")
    if os.path.normcase(os.path.realpath(input_path)) == os.path.normcase(os.path.realpath(output_path)):
        raise ValueError("Output path must not overwrite the source image file")
    if os.path.exists(output_path) and os.path.samefile(input_path, output_path):
        raise ValueError("Output path must not overwrite the source image file")

    with Image.open(input_path) as raw_img:
        img = ImageOps.exif_transpose(raw_img)
        orig_w, orig_h = img.size

        if args.auto_trim:
            img = auto_trim_uniform_border(img)

        cur_w, cur_h = img.size
        used_box = [0, 0, cur_w, cur_h]
        offset_x, offset_y = 0, 0

        # 1. Explicit normalized crop box (e.g. slicing left/center/right panels)
        if args.crop_box.strip():
            parts = [float(p.strip()) for p in args.crop_box.split(",")]
            if len(parts) != 4:
                raise ValueError("--crop-box must have 4 comma-separated floats: x,y,w,h")
            nx, ny, nw, nh = parts
            if not all(math.isfinite(v) for v in (nx, ny, nw, nh)):
                raise ValueError("--crop-box values must be finite numbers")
            if not (0.0 <= nx < 1.0 and 0.0 <= ny < 1.0 and 0.0 < nw <= 1.0 and 0.0 < nh <= 1.0):
                raise ValueError("--crop-box values must be in [0..1] with positive w,h")
            left = max(0, min(cur_w - 1, int(round(nx * cur_w))))
            top = max(0, min(cur_h - 1, int(round(ny * cur_h))))
            right = max(left + 1, min(cur_w, int(round((nx + nw) * cur_w))))
            bottom = max(top + 1, min(cur_h, int(round((ny + nh) * cur_h))))
            img = img.crop((left, top, right, bottom))
            used_box = [left, top, right, bottom]
            offset_x, offset_y = left, top
            cur_w, cur_h = img.size

        # 2. Target aspect ratio or explicit target dimensions
        target_ratio: float | None = None
        if args.width > 0 and args.height > 0:
            dim_ratio = args.width / args.height
            if args.aspect_ratio.strip():
                ar = parse_aspect_ratio(args.aspect_ratio)
                if abs(ar - dim_ratio) / max(ar, dim_ratio) > 0.05:
                    raise ValueError(
                        f"Conflicting width/height ({args.width}x{args.height}) and aspectRatio ({args.aspect_ratio})"
                    )
            target_ratio = dim_ratio
        elif args.aspect_ratio.strip():
            target_ratio = parse_aspect_ratio(args.aspect_ratio)

        if target_ratio is not None:
            l, t, r, b = compute_crop_rect(cur_w, cur_h, target_ratio, args.focus, img)
            img = img.crop((l, t, r, b))
            used_box = [offset_x + l, offset_y + t, offset_x + r, offset_y + b]

        # 3. Resize to requested output dimensions or max-width
        if args.width > 0 and args.height > 0:
            new_w, new_h = args.width, args.height
        elif args.width > 0:
            scale = args.width / img.width
            new_w, new_h = args.width, max(1, min(MAX_DIM, int(round(img.height * scale))))
        elif args.height > 0:
            scale = args.height / img.height
            new_w, new_h = max(1, min(MAX_DIM, int(round(img.width * scale)))), args.height
        elif args.max_width > 0 and img.width > args.max_width:
            scale = args.max_width / img.width
            new_w, new_h = args.max_width, max(1, min(MAX_DIM, int(round(img.height * scale))))
        else:
            new_w, new_h = img.width, img.height

        if new_w * new_h > MAX_PIXELS:
            raise ValueError("Computed output dimensions exceed max pixel limit")
        if (new_w, new_h) != img.size:
            img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

        raw_fmt = (args.format or os.path.splitext(output_path)[1].lstrip(".") or "png").lower()
        if raw_fmt == "jpg":
            raw_fmt = "jpeg"
        if raw_fmt not in ("jpeg", "webp", "png"):
            raw_fmt = "png"

        save_kwargs = {}
        if raw_fmt == "jpeg":
            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                rgba = img.convert("RGBA")
                matte = Image.new("RGB", rgba.size, parse_hex_rgb(args.bg_hex))
                matte.paste(rgba, mask=rgba.split()[3])
                img = matte
            elif img.mode != "RGB":
                img = img.convert("RGB")
            save_kwargs = {"quality": max(50, min(98, args.quality)), "optimize": True}
            pil_fmt = "JPEG"
        elif raw_fmt == "webp":
            if img.mode == "CMYK":
                img = img.convert("RGB")
            save_kwargs = {"quality": max(50, min(98, args.quality)), "method": 5}
            pil_fmt = "WEBP"
        else:
            if img.mode == "CMYK":
                img = img.convert("RGB")
            save_kwargs = {"optimize": True}
            pil_fmt = "PNG"

        out_dir = os.path.dirname(output_path) or "."
        os.makedirs(out_dir, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(prefix=".amy-crop-", suffix=f".{raw_fmt}", dir=out_dir)
        os.close(fd)
        try:
            img.save(tmp_path, format=pil_fmt, **save_kwargs)
            os.replace(tmp_path, output_path)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise
        final_w, final_h = img.size

    out_bytes = os.path.getsize(output_path)
    payload = {
        "ok": True,
        "outputPath": output_path,
        "format": raw_fmt,
        "originalWidth": orig_w,
        "originalHeight": orig_h,
        "width": final_w,
        "height": final_h,
        "cropBox": {
            "left": used_box[0],
            "top": used_box[1],
            "right": used_box[2],
            "bottom": used_box[3],
        },
        "bytes": out_bytes,
    }
    sys.stdout.write(json.dumps(payload, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        sys.stderr.write(f"image-crop error: {exc}\n")
        raise SystemExit(1)
