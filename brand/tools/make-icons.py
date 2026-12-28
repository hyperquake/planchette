#!/usr/bin/env python3
"""Regenerate every Planchette identity asset from geometry.

    python3 brand/tools/make-icons.py            # writes into the repo
    python3 brand/tools/make-icons.py --out /tmp # writes somewhere else

Requires: pip install cairosvg pillow

This script is the source of truth for the mark. Nothing in build/, public/ or
brand/*.svg should ever be redrawn by hand or resampled from a raster: change a
constant here and re-run, so every size and format stays in agreement.

Outputs, relative to the output root:
    build/icon.icns          macOS bundle icon, 10 slots, padded canvas
    build/icon.ico           Windows icon, 7 sizes
    build/icon.png           512 full bleed, also the dev window and dock icon
    public/favicon.ico       16, 32, 48
    public/favicon.svg       full bleed tile
    brand/mark-black.svg     bare mark, no tile
    brand/lockup-*.svg       wordmark lockups, outlined type

Why two masters
---------------
The Poppy ring closes into mush below about 48px, so sizes under 48 use a solid
lens instead. The .icns and .ico each carry both pieces of artwork. Rebuilding
either from a single PNG loses this and the small sizes turn to porridge.

Why two canvases
----------------
macOS expects an inset icon: the tile is 824 inside a 1024 canvas, per the Big
Sur grid, or the icon looks oversized in the dock next to everything else.
Windows and browsers add no margin, so those get the full bleed tile.
"""

import argparse
import math
import os
import struct

import cairosvg
from PIL import Image

# ---------------------------------------------------------------- palette
WHITE = "#ffffff"
BLACK = "#000000"
POPPY = "#f04e23"       # Hyperquake accent. The lens, and nothing else.

# ---------------------------------------------------------------- geometry
S = 1024                # design canvas
TILE_R = 224            # tile corner radius, squircle approximation

# The mark is the convex hull of three circles: a defined point at the top and a
# wide rounded heel. An equilateral triangle was tried first and reads as a
# hazard sign, which is why the radii differ per vertex.
APEX = (512.0, 216.0, 32.0)     # x, y, corner radius
BR = (676.0, 692.0, 156.0)
BL = (348.0, 692.0, 156.0)
VERTS = [APEX, BR, BL]          # clockwise, in screen coordinates

LENS = (512.0, 508.0)
LENS_R = 80.0
RING_W = 24.0
LENS_R_SMALL = LENS_R + 14      # solid lens, for the small master

MARK_VIEWBOX = "192 184 640 664"    # tight bounds of the mark
MARK_W, MARK_H = 640, 664

MAC_INSET = 100                     # (1024 - 824) / 2
MAC_SCALE = 824 / 1024


def _unit(vx, vy):
    L = math.hypot(vx, vy)
    return vx / L, vy / L, L


def _outward_normal(ci, cj):
    """Unit normal of the external tangent between two circles, on the outward
    side of a clockwise polygon. Satisfies d . n = ri - rj."""
    xi, yi, ri = ci
    xj, yj, rj = cj
    ux, uy, L = _unit(xj - xi, yj - yi)
    c = (ri - rj) / L
    s = math.sqrt(max(0.0, 1.0 - c * c))
    return c * ux + s * uy, c * uy + s * (-ux)


def hull_path():
    n = len(VERTS)
    normals = [_outward_normal(VERTS[i], VERTS[(i + 1) % n]) for i in range(n)]
    segs = []
    for i in range(n):
        ci, cj = VERTS[i], VERTS[(i + 1) % n]
        nx, ny = normals[i]
        segs.append((
            (ci[0] + ci[2] * nx, ci[1] + ci[2] * ny),
            (cj[0] + cj[2] * nx, cj[1] + cj[2] * ny),
        ))
    d = [f"M {segs[0][0][0]:.2f} {segs[0][0][1]:.2f}"]
    for i in range(n):
        _, end = segs[i]
        nxt = segs[(i + 1) % n][0]
        cj = VERTS[(i + 1) % n]
        d.append(f"L {end[0]:.2f} {end[1]:.2f}")
        d.append(f"A {cj[2]:.2f} {cj[2]:.2f} 0 0 1 {nxt[0]:.2f} {nxt[1]:.2f}")
    d.append("Z")
    return " ".join(d)


BODY = hull_path()
# Counter-clockwise circle subpath, knocked out with fill-rule="evenodd".
# SVG masks are deliberately avoided: cairosvg does not honour them.
HOLE = (
    f"M {LENS[0] - LENS_R:.2f} {LENS[1]:.2f} "
    f"A {LENS_R:.2f} {LENS_R:.2f} 0 0 0 {LENS[0] + LENS_R:.2f} {LENS[1]:.2f} "
    f"A {LENS_R:.2f} {LENS_R:.2f} 0 0 0 {LENS[0] - LENS_R:.2f} {LENS[1]:.2f} Z"
)


# ------------------------------------------------------------------ pieces
def _svg_open(viewbox=f"0 0 {S} {S}", w=S, h=S, label="Planchette"):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" '
        f'width="{w}" height="{h}" role="img" aria-label="{label}">'
    )


def _tile(fill):
    return (f'<rect x="0" y="0" width="{S}" height="{S}" '
            f'rx="{TILE_R}" ry="{TILE_R}" fill="{fill}"/>')


def _ring():
    return (f'<circle cx="{LENS[0]}" cy="{LENS[1]}" r="{LENS_R + RING_W / 2:.2f}" '
            f'fill="none" stroke="{POPPY}" stroke-width="{RING_W}"/>')


def _body_knockout(fill):
    return f'<path d="{BODY} {HOLE}" fill="{fill}" fill-rule="evenodd"/>'


def inner_ring(tile_fill=WHITE, body_fill=BLACK):
    return _tile(tile_fill) + _body_knockout(body_fill) + _ring()


def inner_small(tile_fill=WHITE, body_fill=BLACK):
    return (_tile(tile_fill) + f'<path d="{BODY}" fill="{body_fill}"/>'
            + f'<circle cx="{LENS[0]}" cy="{LENS[1]}" r="{LENS_R_SMALL}" fill="{POPPY}"/>')


def tile_svg(master="ring", padded=False, inverted=False):
    inner = (inner_ring(BLACK, WHITE) if inverted else inner_ring()) if master == "ring" \
        else (inner_small(BLACK, WHITE) if inverted else inner_small())
    if padded:
        inner = (f'<g transform="translate({MAC_INSET},{MAC_INSET}) '
                 f'scale({MAC_SCALE})">{inner}</g>')
    return _svg_open() + inner + "</svg>"


def mark_svg(fill=BLACK):
    """The bare mark, no tile. The window is a true knockout, so whatever sits
    behind it shows through."""
    return (_svg_open(MARK_VIEWBOX, MARK_W, MARK_H)
            + _body_knockout(fill) + _ring() + "</svg>")


# "Planchette" in Untitled Sans Regular at 100px, baseline at y=0, outlined by
# outline-wordmark.py. Artwork, not live text: live text was cut off wherever the
# viewer had Untitled Sans, which sets wider than the Helvetica fallback.
WORD_W = 504.30
WORD_PATH = (
    "M35.8 -28.7C51.6 -28.7 60.8 -36 60.8 -50.1C60.8 -64.1 51.6 -71.4 35.7 "
    "-71.4H9.3V0H17.8V-28.7ZM17.8 -35.9V-64.2H35.5C46.3 -64.2 52.2 -59.8 52.2 -50.1C52.2 -40.4 "
    "46.3 -35.9 35.5 -35.9ZM82.3 0V-73.6H74V0ZM130.9 0H139.2C138.2 -3.3 138 -6.8 138 "
    "-10.5V-33.6C138 -45.7 130.4 -51.5 118.2 -51.5C107.5 -51.5 99.5 -45.7 98.5 -35.5H106.5C107.1 "
    "-41.3 111.3 -44.8 118 -44.8C124.9 -44.8 129.8 -41.4 129.8 -33.4V-30.5L113.6 -28.4C103.4 "
    "-27.2 96.2 -23 96.2 -13.3C96.2 -4 103.7 1.1 112.5 1.1C120.9 1.1 127.8 -2.6 130 -8.5C130 -6.1 "
    "130.3 -2.8 130.9 0ZM114.2 -5.2C107.9 -5.2 104.6 -8.8 104.6 -13.5C104.6 -20.3 109.8 -21.9 "
    "116.1 -22.8L129.8 -24.3V-19.8C129.8 -10.1 122 -5.2 114.2 -5.2ZM163.3 "
    "-50.3H155.3V0H163.6V-27.7C163.6 -39.8 169.7 -44.7 177.4 -44.7C185.3 -44.7 189.4 -39.9 189.4 "
    "-30.6V0H197.7V-32.4C197.7 -44.4 191 -51.5 179.7 -51.5C172 -51.5 165.7 -47.3 163.3 "
    "-41.1ZM211.3 -25.1C211.3 -9 221 1.2 235 1.2C246.2 1.2 253.6 -5.1 255.2 -15.9H247.3C245.9 "
    "-9.2 241.8 -5.5 235 -5.5C225.1 -5.5 219.5 -13.3 219.5 -25.1C219.5 -36.9 225.1 -44.8 235 "
    "-44.8C241.8 -44.8 245.9 -41.1 247.3 -34.4H255.2C253.6 -45.1 246.2 -51.5 235 -51.5C221 -51.5 "
    "211.3 -41.2 211.3 -25.1ZM277.2 -41.1V-73.6H268.9V0H277.2V-27.7C277.2 -39.8 283.3 -44.7 291 "
    "-44.7C298.9 -44.7 303 -39.9 303 -30.6V0H311.3V-32.4C311.3 -44.4 304.6 -51.5 293.3 "
    "-51.5C285.6 -51.5 279.6 -47.5 277.2 -41.1ZM369.9 -14.8H362.1C360 -8.7 355.9 -5.4 349.1 "
    "-5.4C339.5 -5.4 333.4 -11.8 333 -23.4H370.2V-26.7C370.2 -39.6 363.5 -51.5 348.6 -51.5C335.2 "
    "-51.5 324.9 -41.3 324.9 -24.9C324.9 -8.7 334.9 1.2 349.1 1.2C358.9 1.2 367.6 -4.1 369.9 "
    "-14.8ZM348.6 -44.8C357.6 -44.8 361.9 -38.1 362.1 -29.4H333.3C334.7 -39.7 340.7 -44.8 348.6 "
    "-44.8ZM407.7 -7.4C404.5 -6.4 402.3 -6.2 400.4 -6.2C395.8 -6.2 393.1 -8 393.1 "
    "-13.3V-44H406.4V-50.3H393.2V-63.1H385V-50.3H377.6V-44H385V-12.9C385 -3.6 389.7 0.8 398.9 "
    "0.8C401.1 0.8 404 0.5 407.7 -0.6ZM444.6 -7.4C441.4 -6.4 439.2 -6.2 437.3 -6.2C432.7 -6.2 430 "
    "-8 430 -13.3V-44H443.3V-50.3H430.1V-63.1H421.9V-50.3H414.5V-44H421.9V-12.9C421.9 -3.6 426.6 "
    "0.8 435.8 0.8C438 0.8 440.9 0.5 444.6 -0.6ZM498.8 -14.8H491C488.9 -8.7 484.8 -5.4 478 "
    "-5.4C468.4 -5.4 462.3 -11.8 461.9 -23.4H499.1V-26.7C499.1 -39.6 492.4 -51.5 477.5 "
    "-51.5C464.1 -51.5 453.8 -41.3 453.8 -24.9C453.8 -8.7 463.8 1.2 478 1.2C487.8 1.2 496.5 -4.1 "
    "498.8 -14.8ZM477.5 -44.8C486.5 -44.8 490.8 -38.1 491 -29.4H462.2C463.6 -39.7 469.6 -44.8 "
    "477.5 -44.8Z"
)


def lockup_svg(horizontal=True, fill=BLACK):
    """Mark plus outlined wordmark. Ratios: mark height 1.52 cap heights, gap 0.62."""
    cap = 72.0                      # cap height at 100px type, both faces
    mh = cap * 1.52
    mw = mh * MARK_W / MARK_H
    gap = cap * 0.62
    inner_mark = _body_knockout(fill) + _ring()
    if horizontal:
        w, h = mw + gap + WORD_W, mh
        inner = (
            f'<svg x="0" y="0" width="{mw:.2f}" height="{mh:.2f}" '
            f'viewBox="{MARK_VIEWBOX}">{inner_mark}</svg>'
            f'<path transform="translate({mw + gap:.2f} {mh / 2 + cap / 2:.2f})" '
            f'd="{WORD_PATH}" fill="{fill}"/>'
        )
    else:
        gap_v = mh * 0.42
        w = max(mw, WORD_W)
        h = mh + gap_v + cap
        inner = (
            f'<svg x="{(w - mw) / 2:.2f}" y="0" width="{mw:.2f}" height="{mh:.2f}" '
            f'viewBox="{MARK_VIEWBOX}">{inner_mark}</svg>'
            f'<path transform="translate({(w - WORD_W) / 2:.2f} {h:.2f})" '
            f'd="{WORD_PATH}" fill="{fill}"/>'
        )
        h += 2                      # round letters overshoot the baseline
    return _svg_open(f"0 0 {w:.2f} {h:.2f}", f"{w:.0f}", f"{h:.0f}") + inner + "</svg>"


# -------------------------------------------------------------------- raster
def _png(master, size, padded, tmp):
    path = os.path.join(tmp, f"_{master}{'-pad' if padded else ''}-{size}.png")
    cairosvg.svg2png(bytestring=tile_svg(master, padded).encode(),
                     write_to=path, output_width=size, output_height=size)
    return path


# What iconutil emits, and what macOS reads. Small slots take the small master.
ICNS_SLOTS = [
    ("icp4", 16, "small"), ("icp5", 32, "small"),
    ("ic11", 32, "small"), ("ic12", 64, "small"),      # 16@2x, 32@2x
    ("ic07", 128, "ring"), ("ic13", 256, "ring"),      # 128@2x
    ("ic08", 256, "ring"), ("ic14", 512, "ring"),      # 256@2x
    ("ic09", 512, "ring"), ("ic10", 1024, "ring"),     # 512@2x
]


def build_icns(dest, tmp):
    chunks = b""
    for code, size, master in ICNS_SLOTS:
        with open(_png(master, size, True, tmp), "rb") as f:
            data = f.read()
        chunks += code.encode("ascii") + struct.pack(">I", len(data) + 8) + data
    blob = b"icns" + struct.pack(">I", len(chunks) + 8) + chunks
    with open(dest, "wb") as f:
        f.write(blob)


def build_ico(dest, tmp, sizes=(16, 24, 32, 48, 64, 128, 256)):
    frames = [Image.open(_png("small" if s < 48 else "ring", s, False, tmp)).convert("RGBA")
              for s in sizes]
    frames[-1].save(dest, format="ICO",
                    sizes=[(f.width, f.height) for f in frames],
                    append_images=frames[:-1])


# ---------------------------------------------------------------------- main
def main():
    here = os.path.dirname(os.path.abspath(__file__))
    default_root = os.path.abspath(os.path.join(here, "..", ".."))
    ap = argparse.ArgumentParser(description="Regenerate Planchette identity assets.")
    ap.add_argument("--out", default=default_root,
                    help="output root, defaults to the repo root")
    args = ap.parse_args()
    root = args.out

    tmp = os.path.join(root, ".icon-tmp")
    for d in ("build", "public", "brand", tmp):
        os.makedirs(os.path.join(root, d), exist_ok=True)

    build_icns(os.path.join(root, "build", "icon.icns"), tmp)
    build_ico(os.path.join(root, "build", "icon.ico"), tmp)
    build_ico(os.path.join(root, "public", "favicon.ico"), tmp, sizes=(16, 32, 48))

    cairosvg.svg2png(bytestring=tile_svg("ring").encode(),
                     write_to=os.path.join(root, "build", "icon.png"),
                     output_width=512, output_height=512)

    writes = {
        os.path.join("public", "favicon.svg"): tile_svg("ring"),
        os.path.join("brand", "mark-black.svg"): mark_svg(BLACK),
        os.path.join("brand", "mark-white.svg"): mark_svg(WHITE),
        os.path.join("brand", "lockup-horizontal-black.svg"): lockup_svg(True, BLACK),
        os.path.join("brand", "lockup-horizontal-white.svg"): lockup_svg(True, WHITE),
        os.path.join("brand", "lockup-stacked-black.svg"): lockup_svg(False, BLACK),
        os.path.join("brand", "lockup-stacked-white.svg"): lockup_svg(False, WHITE),
    }
    for rel, data in writes.items():
        with open(os.path.join(root, rel), "w") as f:
            f.write(data)

    for name in os.listdir(tmp):
        os.remove(os.path.join(tmp, name))
    os.rmdir(tmp)

    print(f"wrote 4 packaging assets, 2 favicons and 6 brand svgs under {root}")


if __name__ == "__main__":
    main()
