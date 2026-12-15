#!/usr/bin/env python3
"""Regenera os ícones PNG do PWA a partir da logo oficial do MOVA Flow.

Fonte única: a imagem oficial embutida em public/mova-flow-icon.svg
(a mesma marca aprovada pelo João). Regras da marca, sem exceção:
- NÃO redesenhar, girar, espelhar, recolorir ou deformar;
- só redimensionamento proporcional sobre fundo branco;
- maskable usa 80% do quadro (zona segura), centrada.

Uso:  python3 scripts/generate-icons.py   (requer Pillow: pip install pillow)
Saídas em public/: apple-touch-icon.png (180), icon-192.png,
icon-512.png e icon-maskable-512.png.
"""
import base64
import io
import re
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow não instalado. Rode: pip install pillow")

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
SOURCE_SVG = PUBLIC / "mova-flow-icon.svg"


def official_mark() -> Image.Image:
    svg = SOURCE_SVG.read_text(encoding="utf-8")
    match = re.search(r"data:image/[^;]+;base64,([A-Za-z0-9+/=]+)", svg)
    if not match:
        sys.exit(f"Imagem oficial embutida não encontrada em {SOURCE_SVG}")
    mark = Image.open(io.BytesIO(base64.b64decode(match.group(1)))).convert("RGB")
    if mark.width != mark.height:
        sys.exit(f"Marca oficial deveria ser quadrada, veio {mark.size}")
    return mark


def render(mark: Image.Image, size: int, scale: float) -> Image.Image:
    canvas = Image.new("RGB", (size, size), (255, 255, 255))
    inner = max(1, round(size * scale))
    resized = mark.resize((inner, inner), Image.LANCZOS)
    offset = (size - inner) // 2
    canvas.paste(resized, (offset, offset))
    return canvas


def main() -> None:
    mark = official_mark()
    outputs = [
        ("apple-touch-icon.png", 180, 1.0),
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.8),
    ]
    for name, size, scale in outputs:
        path = PUBLIC / name
        render(mark, size, scale).save(path, format="PNG", optimize=True)
        print(f"{path.relative_to(ROOT)}  {size}x{size}  escala={scale}")


if __name__ == "__main__":
    main()
