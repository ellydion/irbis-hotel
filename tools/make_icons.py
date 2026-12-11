"""Растровые иконки приложения из SVG (через Chromium)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_brand as mb
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
out = root / 'crm/icons'
jobs = [
    ('icon-192.png', 192, mb.icon_svg(radius=14)),
    ('icon-512.png', 512, mb.icon_svg(radius=14)),
    ('icon-maskable-512.png', 512, mb.icon_svg(radius=0, pad=0.17)),
    ('apple-touch-icon.png', 180, mb.icon_svg(radius=0, pad=0.08)),
]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, size, svg in jobs:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(f'<body style="margin:0;background:transparent">{svg.replace("<svg ", f"<svg width=\"{size}\" height=\"{size}\" ", 1)}</body>')
        pg.screenshot(path=str(out / name), omit_background=True)
        pg.close()
    # изображение для соцсетей и ярлыка сайта
    b.close()
print('icons ok')
