"""QR codes, drawn as inline SVG so the page needs no image download."""

import segno


def qr_svg(url: str) -> str:
    qr = segno.make(url, error="m")
    return qr.svg_inline(scale=8, border=2, dark="#1a1a1a", light="#ffffff", omitsize=True)
