#!/usr/bin/env python3
"""Outline the word "Planchette" from the licensed font, once.

    uv run --with fonttools --with uharfbuzz \\
        brand/tools/outline-wordmark.py /path/to/UntitledSans-Regular.otf

Prints the constants to paste into make-icons.py. Untitled Sans is licensed and
must never be committed; the outlined word is artwork, and is all this emits.
Only needed again if the name or the typeface changes.
"""

import sys

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

SIZE = 100

path = sys.argv[1]
font = TTFont(path)
glyphs = font.getGlyphSet()
scale = SIZE / font["head"].unitsPerEm

buf = hb.Buffer()
buf.add_str("Planchette")
buf.guess_segment_properties()
hb.shape(hb.Font(hb.Face(hb.Blob.from_file_path(path))), buf, {"kern": True, "liga": False})

svg = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
bounds = BoundsPen(glyphs)
x = 0
for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
    name = font.getGlyphName(info.codepoint)
    t = (scale, 0, 0, -scale, (x + pos.x_offset) * scale, 0)
    for pen in (svg, bounds):
        glyphs[name].draw(TransformPen(pen, t))
    x += pos.x_advance

print(f"WORD_W = {x * scale:.2f}")
print(f"# ink bounds {[round(b, 2) for b in bounds.bounds]}, cap height {font['OS/2'].sCapHeight * scale:.2f}")
print(f'WORD_PATH = "{svg.getCommands()}"')
