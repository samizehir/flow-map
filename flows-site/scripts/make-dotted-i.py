"""Builds public/fonts/pixel-dotted-capital-i.woff2: one glyph, the Turkish
capital dotted I (U+0130), drawn on the same 8x8 pixel grid as the 8-bit look's
title font (whose own İ looks like a lower-case i). The site's CSS puts this
font first for that one character only (unicode-range: U+0130).

Original drawing, released with the site. Run: python3 scripts/make-dotted-i.py
"""
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

P = 125  # one pixel, in font units (1000 per em)
# (left, bottom, right, top) in pixels: dot, gap, top bar, stem, bottom bar.
RECTS = [(3, 7, 5, 8), (1, 5, 7, 6), (3, 2, 5, 5), (1, 1, 7, 2)]


def rects_glyph(rects):
    pen = TTGlyphPen(None)
    for l, b, r, t in rects:
        pen.moveTo((l * P, b * P))
        pen.lineTo((l * P, t * P))
        pen.lineTo((r * P, t * P))
        pen.lineTo((r * P, b * P))
        pen.closePath()
    return pen.glyph()


fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(['.notdef', 'Idotaccent'])
fb.setupCharacterMap({0x130: 'Idotaccent'})
fb.setupGlyf({'.notdef': rects_glyph([]), 'Idotaccent': rects_glyph(RECTS)})
fb.setupHorizontalMetrics({'.notdef': (1000, 0), 'Idotaccent': (1000, 125)})
fb.setupHorizontalHeader(ascent=1000, descent=0)
fb.setupNameTable({'familyName': 'Plateau Pixel Dotted I', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=1000, sTypoDescender=0, sTypoLineGap=0, usWinAscent=1000, usWinDescent=374)
fb.setupPost()
fb.font.flavor = 'woff2'
fb.save('public/fonts/pixel-dotted-capital-i.woff2')
print('wrote public/fonts/pixel-dotted-capital-i.woff2')
