#!/usr/bin/env python3
"""Genera los iconos PWA desde el logotipo oficial public/brand/procont-logo.png (225 px, copia de procontbusiness.com).

No hay versión vectorial ni de mayor resolución publicada: se reescala con Lanczos (formas planas). Los iconos
«maskable» añaden margen del mismo azul del logotipo para respetar la zona segura del 80 % de Android.
Uso: python3 scripts/generate_pwa_icons.py
"""
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'public/brand/procont-logo.png'
OUT = ROOT / 'public/icons'
OUT.mkdir(exist_ok=True)
logo = Image.open(SRC).convert('RGB')
navy = logo.getpixel((4, 4))  # fondo del propio logotipo


def scaled(size, inner=1.0):
    canvas = Image.new('RGB', (size, size), navy)
    side = round(size * inner)
    mark = logo.resize((side, side), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    canvas.paste(mark, ((size - side) // 2, (size - side) // 2))
    return canvas


for name, size, inner in [('icon-192.png', 192, 1.0), ('icon-512.png', 512, 1.0),
                          ('icon-maskable-192.png', 192, 0.8), ('icon-maskable-512.png', 512, 0.8),
                          ('apple-touch-icon.png', 180, 1.0)]:
    scaled(size, inner).save(OUT / name, optimize=True)
    print(name, size)
print('color de fondo', '#%02x%02x%02x' % navy)
