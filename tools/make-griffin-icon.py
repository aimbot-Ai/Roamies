#!/usr/bin/env python3
"""Make Griffin's Windows app icon from the owner's exact logo file. Nothing is redrawn or generated.

    python tools/make-griffin-icon.py <source-image> [--out <folder>] [--padding 0.08]

What it does, and nothing else:
  1. Removes ONLY a pure-white background: the pure-white (255,255,255) pixels connected to the image border become
     transparent. White inside the logo (not connected to the border) is kept. The thin anti-aliased fringe where the
     logo meets that background gets a matching alpha ("un-blended" from white), so edges stay smooth on any colour.
     Images that already have transparency keep it.
  2. Trims to the visible pixels.
  3. Centres the result on a transparent SQUARE canvas with modest padding (8% per side by default, like typical
     Windows app icons). No background square or plate is added.
  4. Writes a 256x256 PNG master (griffin-icon-256.png).
  5. Writes griffin.ico with 256, 64, 48 (a dedicated frame), 32 and 16 px frames, each resampled separately from the
     master with Lanczos, plus the PNG sizes the Tauri app uses (32x32, 64x64, 128x128, 128x128@2x, icon.png).

tools/install-griffin-icon.ps1 copies these into showcase/tauri/src-tauri/icons. Needs Python 3 and Pillow.
"""
import argparse
import os
import sys
from collections import deque

try:
    from PIL import Image
except ImportError:  # never installed for you
    sys.exit("Pillow is not installed (python -m pip install Pillow), so no icon was made.")

ICO_SIZES = [256, 64, 48, 32, 16]
PNG_SIZES = {"32x32.png": 32, "64x64.png": 64, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 256}
FRINGE = 2  # pixels of anti-aliased edge next to the removed background that get un-blended alpha


def remove_white_background(img):
    """Pure-white pixels connected to the border -> transparent; the fringe beside them -> alpha from white."""
    img = img.convert("RGBA")
    w, h = img.size
    px = img.load()
    background = bytearray(w * h)  # 1 = removed background
    queue = deque()

    def is_pure_white(x, y):
        r, g, b, a = px[x, y]
        return a > 0 and r == 255 and g == 255 and b == 255

    for x in range(w):
        for y in (0, h - 1):
            if is_pure_white(x, y) and not background[y * w + x]:
                background[y * w + x] = 1
                queue.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_pure_white(x, y) and not background[y * w + x]:
                background[y * w + x] = 1
                queue.append((x, y))
    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not background[ny * w + nx] and is_pure_white(nx, ny):
                background[ny * w + nx] = 1
                queue.append((nx, ny))
    removed = sum(background)

    # Distance (in pixels, up to FRINGE) from the removed background, for the anti-aliased edge.
    dist = [0] * (w * h)
    frontier = deque()
    for i, b in enumerate(background):
        if b:
            frontier.append((i % w, i // w, 0))
    seen = bytearray(background)
    while frontier:
        x, y, d = frontier.popleft()
        if d >= FRINGE:
            continue
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1), (x + 1, y + 1), (x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                seen[ny * w + nx] = 1
                dist[ny * w + nx] = d + 1
                frontier.append((nx, ny, d + 1))

    for y in range(h):
        for x in range(w):
            i = y * w + x
            if background[i]:
                px[x, y] = (255, 255, 255, 0)
            elif dist[i]:
                r, g, b, a = px[x, y]
                # The pixel is (colour f at alpha k) over white: the smallest k that explains it, and f from it.
                k = max(255 - r, 255 - g, 255 - b) / 255.0
                if k <= 0:
                    px[x, y] = (255, 255, 255, 0)
                    continue
                un = lambda c: max(0, min(255, round((c - (1 - k) * 255) / k)))
                px[x, y] = (un(r), un(g), un(b), round(a * k))
    return img, removed


def square_with_padding(img, padding):
    box = img.getchannel("A").getbbox()
    if not box:
        sys.exit("The image is fully transparent after removing the white background; nothing to make an icon from.")
    img = img.crop(box)
    w, h = img.size
    side = max(1, round(max(w, h) / (1 - 2 * padding)))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - w) // 2, (side - h) // 2), img)
    return canvas


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", help="the owner's exact logo image (PNG, JPG, ...)")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon-out"), help="output folder (default tools/icon-out)")
    ap.add_argument("--padding", type=float, default=0.08, help="transparent padding per side, as a fraction of the icon (default 0.08)")
    args = ap.parse_args()
    if not 0 <= args.padding < 0.4:
        sys.exit("--padding must be between 0 and 0.4")

    src = Image.open(args.source)
    src.load()
    print(f"source: {args.source} {src.size[0]}x{src.size[1]} {src.mode}")
    img, removed = remove_white_background(src)
    print(f"pure-white background pixels made transparent: {removed}")
    square = square_with_padding(img, args.padding)
    if square.size[0] < 256:
        print(f"warning: the trimmed logo is only {square.size[0]} px; the 256 px master is upscaled from it", file=sys.stderr)

    os.makedirs(args.out, exist_ok=True)
    master = square.resize((256, 256), Image.Resampling.LANCZOS)
    master_path = os.path.join(args.out, "griffin-icon-256.png")
    master.save(master_path)

    # Every ICO frame is its own Lanczos resample of the master (48 included), not a scaled copy of another frame.
    frames = {s: (master if s == 256 else master.resize((s, s), Image.Resampling.LANCZOS)) for s in ICO_SIZES}
    ico_path = os.path.join(args.out, "griffin.ico")
    frames[256].save(ico_path, format="ICO", sizes=[(s, s) for s in ICO_SIZES], append_images=[frames[s] for s in ICO_SIZES if s != 256])
    for name, s in PNG_SIZES.items():
        (master if s == 256 else master.resize((s, s), Image.Resampling.LANCZOS)).save(os.path.join(args.out, name))

    check = Image.open(ico_path)
    got = sorted(check.info.get("sizes", []), reverse=True)
    want = sorted(((s, s) for s in ICO_SIZES), reverse=True)
    if got != want:
        sys.exit(f"griffin.ico has frames {got}, expected {want}")
    print(f"master: {master_path}")
    print(f"ico:    {ico_path}  frames {', '.join(f'{s}' for s in ICO_SIZES)}")
    print(f"pngs:   {', '.join(PNG_SIZES)} in {args.out}")
    print("next:   powershell -ExecutionPolicy Bypass -File tools\\install-griffin-icon.ps1 -From " + args.out)


if __name__ == "__main__":
    main()
