"""Safe alpha-window composition for irregular hand-drawn picture frames."""

from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path
from typing import Any

from PIL import (
    Image,
    ImageChops,
    ImageOps,
    UnidentifiedImageError,
)

from common import (
    WorkflowCheckError,
    WorkflowUsageError,
    input_file,
    safe_path,
    staged_outputs,
)


BBox = tuple[int, int, int, int]
Point = tuple[int, int]

MAX_IMAGE_DIMENSION = 8192

CHECKER_TILE_SIZE = 32

CHECKER_LIGHT = (255, 255, 255)
CHECKER_DARK = (220, 220, 220)


def validate_arguments(args: argparse.Namespace) -> None:
    if not 0 <= args.alpha_threshold <= 255:
        raise WorkflowUsageError(
            "INVALID_ALPHA_THRESHOLD",
            "--alpha-threshold must be between 0 and 255.",
        )

    if args.bleed_px not in (0, 1, 2):
        raise WorkflowUsageError(
            "INVALID_BLEED",
            "--bleed-px must be 0, 1 or 2.",
        )

    if args.fit not in ("cover", "contain"):
        raise WorkflowUsageError(
            "INVALID_FIT",
            "--fit must be cover or contain.",
        )


def load_rgba(
    path: Path,
    *,
    require_alpha: bool,
) -> Image.Image:
    """Decode the source image, apply EXIF orientation and detach metadata."""

    try:
        with Image.open(path) as source:
            if (
                source.width <= 0
                or source.height <= 0
                or max(source.size) > MAX_IMAGE_DIMENSION
            ):
                raise WorkflowUsageError(
                    "IMAGE_DIMENSION_LIMIT",
                    (
                        f"Image dimensions must be positive and at most "
                        f"{MAX_IMAGE_DIMENSION} pixels per side: {path}"
                    ),
                    details={
                        "size": list(source.size),
                    },
                )

            has_alpha = (
                "A" in source.getbands()
                or "transparency" in source.info
            )

            if require_alpha and not has_alpha:
                raise WorkflowUsageError(
                    "FRAME_NO_ALPHA",
                    f"The frame must contain transparency: {path}",
                )

            oriented = ImageOps.exif_transpose(source)
            image = oriented.convert("RGBA")
            image.load()

    except UnidentifiedImageError as error:
        raise WorkflowUsageError(
            "UNSUPPORTED_IMAGE",
            f"Cannot identify image: {path}",
        ) from error

    except Image.DecompressionBombError as error:
        raise WorkflowUsageError(
            "IMAGE_TOO_LARGE",
            f"Image exceeds safe decoder dimensions: {path}",
        ) from error

    # Prevent source EXIF, comments and other image metadata from being
    # copied into the generated assets.
    image.info.clear()

    return image


def detect_window(
    alpha: Image.Image,
    seed: Point,
    threshold: int,
) -> Image.Image:
    """Find the four-connected transparent component containing the seed.

    A component reaching any canvas border is an invalid frame window.
    """

    width, height = alpha.size
    seed_x, seed_y = seed

    if not (
        0 <= seed_x < width
        and 0 <= seed_y < height
    ):
        raise WorkflowUsageError(
            "SEED_OUT_OF_BOUNDS",
            (
                f"Seed ({seed_x}, {seed_y}) is outside "
                f"the {width}x{height} frame."
            ),
            details={
                "seed": [seed_x, seed_y],
                "frameSize": [width, height],
            },
        )

    pixels = alpha.tobytes()

    start = seed_y * width + seed_x

    if pixels[start] > threshold:
        raise WorkflowCheckError(
            "SEED_NOT_TRANSPARENT",
            (
                f"Seed ({seed_x}, {seed_y}) has alpha "
                f"{pixels[start]}, above threshold {threshold}."
            ),
            details={
                "seed": [seed_x, seed_y],
                "seedAlpha": pixels[start],
                "alphaThreshold": threshold,
            },
        )

    visited = bytearray(width * height)
    visited[start] = 255

    queue: deque[int] = deque([start])

    last_row_start = width * (height - 1)

    while queue:
        index = queue.popleft()
        x = index % width

        if (
            index < width
            or index >= last_row_start
            or x == 0
            or x == width - 1
        ):
            raise WorkflowCheckError(
                "WINDOW_LEAKS_TO_BORDER",
                (
                    "The selected transparent component reaches the "
                    "frame boundary. Check the seed or repair the opening."
                ),
                details={
                    "seed": [seed_x, seed_y],
                    "borderPixel": [
                        x,
                        index // width,
                    ],
                    "alphaThreshold": threshold,
                },
            )

        # Every processed pixel is strictly inside the canvas.
        # Four-neighbor access is safe after the border check above.
        for neighbor in (
            index - 1,
            index + 1,
            index - width,
            index + width,
        ):
            if (
                visited[neighbor] == 0
                and pixels[neighbor] <= threshold
            ):
                visited[neighbor] = 255
                queue.append(neighbor)

    mask = Image.frombytes(
        "L",
        (width, height),
        bytes(visited),
    )

    if mask.getbbox() is None:
        raise WorkflowCheckError(
            "EMPTY_WINDOW",
            "No usable transparent inner window was found.",
        )

    return mask


def grow_four_neighbors(
    mask: Image.Image,
) -> Image.Image:
    """One dilation step using only four-connected neighbors."""

    width, height = mask.size

    result = mask

    for offset_x, offset_y in (
        (-1, 0),
        (1, 0),
        (0, -1),
        (0, 1),
    ):
        shifted = mask.crop(
            (
                offset_x,
                offset_y,
                offset_x + width,
                offset_y + height,
            )
        )

        result = ImageChops.lighter(
            result,
            shifted,
        )

    return result


def build_bleed_mask(
    window_mask: Image.Image,
    alpha: Image.Image,
    threshold: int,
    bleed_px: int,
) -> Image.Image:
    """Extend the photo only into the frame's inner anti-aliasing band.

    Every added pixel must satisfy threshold < alpha < 255.

    Fully transparent exterior regions, other transparent windows and
    fully opaque barriers cannot become part of the extension.
    """

    if bleed_px == 0:
        return window_mask.copy()

    edge_band = alpha.point(
        lambda value: (
            255
            if threshold < value < 255
            else 0
        )
    )

    result = window_mask.copy()

    for _ in range(bleed_px):
        grown = grow_four_neighbors(result)

        allowed_extension = ImageChops.multiply(
            grown,
            edge_band,
        )

        result = ImageChops.lighter(
            window_mask,
            allowed_extension,
        )

    # Explicitly preserve the original inner window while rejecting
    # any expansion into disconnected transparent canvas pixels.
    transparent = alpha.point(
        lambda value: (
            255
            if value <= threshold
            else 0
        )
    )

    outside_transparency = ImageChops.subtract(
        transparent,
        window_mask,
    )

    leaked = ImageChops.multiply(
        result,
        outside_transparency,
    )

    if leaked.getbbox() is not None:
        raise WorkflowCheckError(
            "BLEED_LEAK_DETECTED",
            "The expanded mask entered the external transparent region.",
        )

    return result


def pad_edge_pixels(
    image: Image.Image,
    padding: int,
) -> Image.Image:
    """Extend edge colors without changing the photo's fitted composition."""

    if padding == 0:
        return image

    width, height = image.size

    result = ImageOps.expand(
        image,
        border=padding,
        fill=(0, 0, 0, 0),
    )

    for source_x, destination_x in (
        (0, 0),
        (width - 1, width + padding),
    ):
        strip = image.crop(
            (
                source_x,
                0,
                source_x + 1,
                height,
            )
        )

        strip = strip.resize(
            (padding, height),
            Image.Resampling.NEAREST,
        )

        result.paste(
            strip,
            (destination_x, padding),
        )

    padded_width = width + 2 * padding

    for source_y, destination_y in (
        (padding, 0),
        (padding + height - 1, padding + height),
    ):
        strip = result.crop(
            (
                0,
                source_y,
                padded_width,
                source_y + 1,
            )
        )

        strip = strip.resize(
            (padded_width, padding),
            Image.Resampling.NEAREST,
        )

        result.paste(
            strip,
            (0, destination_y),
        )

    return result


def fit_photo(
    photo: Image.Image,
    size: tuple[int, int],
    strategy: str,
) -> Image.Image:
    """Fit the photo to the original, unexpanded inner-window bounding box."""

    target_width, target_height = size

    if target_width <= 0 or target_height <= 0:
        raise WorkflowCheckError(
            "EMPTY_WINDOW",
            "The detected window has no usable area.",
        )

    if strategy == "cover":
        return ImageOps.fit(
            photo,
            size,
            method=Image.Resampling.LANCZOS,
            centering=(0.5, 0.5),
        )

    scale = min(
        target_width / photo.width,
        target_height / photo.height,
    )

    resized_width = max(
        1,
        min(
            target_width,
            round(photo.width * scale),
        ),
    )

    resized_height = max(
        1,
        min(
            target_height,
            round(photo.height * scale),
        ),
    )

    resized = photo.resize(
        (resized_width, resized_height),
        Image.Resampling.LANCZOS,
    )

    fitted = Image.new(
        "RGBA",
        size,
        (0, 0, 0, 0),
    )

    fitted.paste(
        resized,
        (
            (target_width - resized_width) // 2,
            (target_height - resized_height) // 2,
        ),
    )

    return fitted


def composite_frame(
    frame: Image.Image,
    photo: Image.Image,
    window_bbox: BBox,
    composite_mask: Image.Image,
    fit: str,
    bleed_px: int,
) -> Image.Image:
    """Clip the fitted photo and place the original frame on top."""

    left, top, right, bottom = window_bbox

    window_size = (
        right - left,
        bottom - top,
    )

    fitted = fit_photo(
        photo,
        window_size,
        fit,
    )

    padded = pad_edge_pixels(
        fitted,
        bleed_px,
    )

    photo_layer = Image.new(
        "RGBA",
        frame.size,
        (0, 0, 0, 0),
    )

    photo_layer.paste(
        padded,
        (
            left - bleed_px,
            top - bleed_px,
        ),
    )

    original_photo_alpha = photo_layer.getchannel("A")

    clipped_alpha = ImageChops.multiply(
        original_photo_alpha,
        composite_mask,
    )

    photo_layer.putalpha(clipped_alpha)

    # Preserve all original frame artwork, strokes and semi-transparent
    # brush edges above the window contents.
    result = Image.alpha_composite(
        photo_layer,
        frame,
    )

    result.info.clear()

    return result


def checkerboard(
    size: tuple[int, int],
) -> Image.Image:
    """Generate a neutral checkerboard with no external image dependency."""

    width, height = size

    tile = Image.new(
        "RGB",
        (2, 2),
    )

    tile.putdata(
        (
            CHECKER_DARK,
            CHECKER_LIGHT,
            CHECKER_LIGHT,
            CHECKER_DARK,
        )
    )

    tile = tile.resize(
        (CHECKER_TILE_SIZE, CHECKER_TILE_SIZE),
        Image.Resampling.NEAREST,
    )

    background = Image.new(
        "RGB",
        size,
        CHECKER_LIGHT,
    )

    for y in range(0, height, CHECKER_TILE_SIZE):
        for x in range(0, width, CHECKER_TILE_SIZE):
            background.paste(tile, (x, y))

    return background


def build_preview(
    frame: Image.Image,
    mask: Image.Image,
    composite: Image.Image,
) -> Image.Image:
    """Create a three-panel preview: original, binary mask, final output."""

    width, height = frame.size

    background = checkerboard(frame.size)

    preview = Image.new(
        "RGB",
        (width * 3, height),
        (255, 255, 255),
    )

    for left, image in (
        (0, frame),
        (2 * width, composite),
    ):
        preview.paste(
            background,
            (left, 0),
        )

        preview.paste(
            image,
            (left, 0),
            image.getchannel("A"),
        )

    preview.paste(
        mask.convert("RGB"),
        (width, 0),
    )

    return preview


def validate_written_png(
    path: Path,
    size: tuple[int, int],
    expected_mode: str,
) -> None:
    """Reopen each serialized PNG and verify its format and dimensions."""

    with Image.open(path) as image:
        if image.format != "PNG":
            raise WorkflowCheckError(
                "INVALID_OUTPUT_FORMAT",
                f"Expected a PNG file: {path.name}",
            )

        if image.size != size:
            raise WorkflowCheckError(
                "OUTPUT_SIZE_MISMATCH",
                (
                    f"Output {path.name} has size {image.size}, "
                    f"expected {size}."
                ),
            )

        if image.mode != expected_mode:
            raise WorkflowCheckError(
                "OUTPUT_MODE_MISMATCH",
                (
                    f"Output {path.name} has mode {image.mode}, "
                    f"expected {expected_mode}."
                ),
            )

        image.verify()


def run(args: argparse.Namespace) -> dict[str, Any]:
    validate_arguments(args)

    frame_path = input_file(args.frame)
    photo_path = input_file(args.photo)
    destination = safe_path(args.output)

    if destination.suffix.casefold() != ".png":
        raise WorkflowUsageError(
            "OUTPUT_MUST_BE_PNG",
            "The frame output must have a .png extension.",
        )

    outputs = {
        "output": destination,
        "mask": destination.with_suffix(".mask.png"),
        "preview": destination.with_suffix(".preview.png"),
    }

    frame = load_rgba(
        frame_path,
        require_alpha=True,
    )

    width, height = frame.size

    seed: Point = (
        (args.seed[0], args.seed[1])
        if args.seed is not None
        else (width // 2, height // 2)
    )

    alpha = frame.getchannel("A")

    window_mask = detect_window(
        alpha,
        seed,
        args.alpha_threshold,
    )

    window_bbox = window_mask.getbbox()

    if window_bbox is None:
        raise WorkflowCheckError(
            "EMPTY_WINDOW",
            "The detected inner window is empty.",
        )

    window_pixels = window_mask.histogram()[255]

    if window_pixels == 0:
        raise WorkflowCheckError(
            "EMPTY_WINDOW",
            "The detected inner window contains no visible pixels.",
        )

    composite_mask = build_bleed_mask(
        window_mask,
        alpha,
        args.alpha_threshold,
        args.bleed_px,
    )

    bleed_pixels = (
        composite_mask.histogram()[255]
        - window_pixels
    )

    with staged_outputs(
        outputs,
        [frame_path, photo_path],
        overwrite=args.overwrite,
    ) as temporary:
        photo = load_rgba(
            photo_path,
            require_alpha=False,
        )

        composite = composite_frame(
            frame,
            photo,
            window_bbox,
            composite_mask,
            args.fit,
            args.bleed_px,
        )

        composite.save(
            temporary["output"],
            format="PNG",
        )

        window_mask.save(
            temporary["mask"],
            format="PNG",
        )

        preview = build_preview(
            frame,
            window_mask,
            composite,
        )

        preview.save(
            temporary["preview"],
            format="PNG",
        )

        validate_written_png(
            temporary["output"],
            frame.size,
            "RGBA",
        )

        validate_written_png(
            temporary["mask"],
            frame.size,
            "L",
        )

        validate_written_png(
            temporary["preview"],
            (width * 3, height),
            "RGB",
        )

    return {
        "command": "frame",
        "status": "passed",
        "frameSize": [width, height],
        "seed": list(seed),
        "windowBBox": list(window_bbox),
        "windowSize": [
            window_bbox[2] - window_bbox[0],
            window_bbox[3] - window_bbox[1],
        ],
        "windowPixels": window_pixels,
        "bleedPixels": bleed_pixels,
        "alphaThreshold": args.alpha_threshold,
        "bleedPx": args.bleed_px,
        "fit": args.fit,
        "outputs": {
            key: str(path)
            for key, path in outputs.items()
        },
        "warnings": [],
        "errors": [],
    }
