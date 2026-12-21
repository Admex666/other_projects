"""Slice BGA Jaipur cards.png and tokens.png spritesheets into individual PNGs."""

from pathlib import Path
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
SRC_IMG = ROOT / "assets" / "sources" / "img"
CARDS_OUT = ROOT / "assets" / "cards"
TOKENS_OUT = ROOT / "assets" / "tokens"


CARD_NAMES = [
    "back",
    "diamonds",
    "leather",
    "gold",
    "spice",
    "silver",
    "cloth",
    "camel",
    "camel_rotated",
]

TOKEN_NAMES = [
    "seal",
    "leather_1",
    "leather_2",
    "leather_3",
    "leather_4",
    "spice_1",
    "spice_2",
    "spice_3",
    "spice_5",
    "cloth_1",
    "cloth_2",
    "cloth_3",
    "cloth_5",
    "silver_5",
    "gold_5",
    "gold_6",
    "diamonds_5",
    "diamonds_7",
    "camel_5",
    "bonus_3",
    "bonus_4",
    "bonus_5",
    "rupees",
]


def slice_cards() -> None:
    CARDS_OUT.mkdir(parents=True, exist_ok=True)
    im = Image.open(SRC_IMG / "cards.png").convert("RGBA")
    arr = np.array(im)
    alpha = arr[:, :, 3]
    col_has = np.any(alpha > 10, axis=0)

    segments: list[tuple[int, int]] = []
    in_seg = False
    start = 0
    for x, val in enumerate(col_has):
        if val and not in_seg:
            start = x
            in_seg = True
        elif not val and in_seg:
            segments.append((start, x))
            in_seg = False
    if in_seg:
        segments.append((start, len(col_has)))

    if len(segments) != len(CARD_NAMES):
        raise RuntimeError(f"Expected {len(CARD_NAMES)} card segments, got {len(segments)}")

    for name, (x0, x1) in zip(CARD_NAMES, segments):
        sub_alpha = alpha[:, x0:x1]
        row_has = np.any(sub_alpha > 10, axis=1)
        ys = np.where(row_has)[0]
        y0, y1 = int(ys[0]), int(ys[-1]) + 1
        crop = im.crop((x0, y0, x1, y1))
        crop.save(CARDS_OUT / f"{name}.png")
        print(f"card {name}: {crop.size[0]}x{crop.size[1]}")


def slice_tokens() -> None:
    TOKENS_OUT.mkdir(parents=True, exist_ok=True)
    im = Image.open(SRC_IMG / "tokens.png").convert("RGBA")
    w, h = im.size
    slot_w = w / 24.0

    for idx, name in enumerate(TOKEN_NAMES):
        x0 = round(idx * slot_w)
        x1 = round((idx + 1) * slot_w)
        crop = im.crop((x0, 0, x1, h))
        arr = np.array(crop)
        ys, xs = np.where(arr[:, :, 3] > 10)
        trimmed = crop.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        trimmed.save(TOKENS_OUT / f"{name}.png")
        print(f"token {name}: {trimmed.size[0]}x{trimmed.size[1]}")


if __name__ == "__main__":
    slice_cards()
    slice_tokens()
