from __future__ import annotations

import json
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
CHARACTERS = ROOT / "assets" / "resources" / "art" / "characters"
PORTRAITS = ROOT / "build-templates" / "web-desktop" / "portraits"


def alpha_bbox(image: Image.Image) -> tuple[int, int, int, int]:
    alpha = image.getchannel("A")
    thresholded = alpha.point(lambda value: 255 if value > 18 else 0)
    bbox = thresholded.getbbox()
    if bbox is None:
        raise ValueError("Image cell contains no visible pixels")
    return bbox


def prepare_walk_atlas() -> dict[str, object]:
    source_path = ROOT / "source-art" / "generated" / "niu-daniu-walk-v3.png"
    output_path = CHARACTERS / "niu-daniu-walk-v3-normalized.png"
    source = Image.open(source_path).convert("RGBA")
    source_cell_w = source.width // 4
    source_cell_h = source.height // 2
    output_cell = 512
    target_height = 450
    target_baseline = 484
    atlas = Image.new("RGBA", (output_cell * 4, output_cell * 2), (0, 0, 0, 0))
    frame_info: list[dict[str, object]] = []

    for frame in range(8):
        column = frame % 4
        row = frame // 4
        cell = source.crop((
            column * source_cell_w,
            row * source_cell_h,
            (column + 1) * source_cell_w,
            (row + 1) * source_cell_h,
        ))
        bbox = alpha_bbox(cell)
        subject = cell.crop(bbox)
        scale = min(target_height / subject.height, 472 / subject.width)
        size = (max(1, round(subject.width * scale)), max(1, round(subject.height * scale)))
        subject = subject.resize(size, Image.Resampling.LANCZOS)
        x = column * output_cell + (output_cell - subject.width) // 2
        y = row * output_cell + target_baseline - subject.height
        atlas.alpha_composite(subject, (x, y))
        frame_info.append({
            "frame": frame,
            "source_bbox": bbox,
            "normalized_size": size,
            "baseline": target_baseline,
        })

    atlas.save(output_path, optimize=True)
    return {
        "path": str(output_path),
        "size": atlas.size,
        "frames": frame_info,
    }


def prepare_portraits() -> list[dict[str, object]]:
    source = Image.open(CHARACTERS / "qingshi-family-v1.png").convert("RGBA")
    PORTRAITS.mkdir(parents=True, exist_ok=True)
    cell_width = source.width // 4
    names = ["niu-bo", "wang-shen", "er-hu", "hua-ya"]
    results: list[dict[str, object]] = []

    for index, name in enumerate(names):
        cell = source.crop((index * cell_width, 0, (index + 1) * cell_width, source.height))
        bbox = alpha_bbox(cell)
        left, top, right, bottom = bbox
        visible_height = bottom - top
        portrait_height = max(260, round(visible_height * 0.52))
        center_x = (left + right) // 2
        crop_size = portrait_height
        crop_left = max(0, min(cell.width - crop_size, center_x - crop_size // 2))
        crop_top = max(0, top - round(visible_height * 0.035))
        crop_bottom = min(cell.height, crop_top + crop_size)
        crop = cell.crop((crop_left, crop_top, crop_left + crop_size, crop_bottom))
        if crop.height != crop_size:
            padded = Image.new("RGBA", (crop_size, crop_size), (0, 0, 0, 0))
            padded.alpha_composite(crop, (0, 0))
            crop = padded
        portrait = crop.resize((320, 320), Image.Resampling.LANCZOS)
        output_path = PORTRAITS / f"{name}.png"
        portrait.save(output_path, optimize=True)
        results.append({"name": name, "path": str(output_path), "source_bbox": bbox})

    return results


if __name__ == "__main__":
    print(json.dumps({
        "walk": prepare_walk_atlas(),
        "portraits": prepare_portraits(),
    }, ensure_ascii=False, indent=2))
