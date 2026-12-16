"""Файлы логотипа для сайта и CRM из одного исходника tools/brand/irbis-logo.png (4000x1840, прозрачный фон).

Что получается:
  site/assets/logo.png            полный логотип (IRBIS + HOTEL) для главного экрана
  site/assets/logo-mark.png       знак: золотая буква B с барсом, для шапки
  site/favicon-32.png, favicon-192.png, apple-touch-icon.png
  site/assets/og.jpg              картинка для превью ссылок, 1200x630
  crm/icons/logo.png, mark.png    логотип и знак для входа и бокового меню CRM
  crm/icons/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png, favicon-32.png

Запуск: python3 tools/make_logo_assets.py   (нужны Pillow и для картинки соцсетей Chromium с playwright)
"""
import shutil
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
src = Image.open(root / 'tools/brand/irbis-logo.png').convert('RGBA')

# границы в исходнике (измерены по непрозрачным пикселям)
LOGO_BOX = (147, 147, 3853, 1693)     # слово и подпись HOTEL
MARK_BOX = (1472, 148, 2590, 1251)    # золотая буква B вместе с барсом
INK = (38, 35, 31, 255)               # фирменный чёрно-коричневый


def fit_width(img, width):
    return img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)


def square(img, size, pad=0.0, bg=None, radius=0.0):
    """Знак по центру квадрата: pad — доля стороны с каждой стороны, bg — цвет подложки, radius — скругление."""
    inner = round(size * (1 - 2 * pad))
    k = min(inner / img.width, inner / img.height)
    m = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), bg if bg else (0, 0, 0, 0))
    canvas.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    if radius:
        mask = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius=size * 4 * radius, fill=255)
        mask = mask.resize((size, size), Image.LANCZOS)
        out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        out.paste(canvas, (0, 0), mask)
        canvas = out
    return canvas


def save_png(img, path, colors=128):
    """Логотип — плоские цвета, поэтому палитра в 128 цветов с прозрачностью не видна глазу, а файл в 4–5 раз легче."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if colors:
        img = img.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    img.save(path, optimize=True)
    print(f'{path.relative_to(root)}  {img.width}x{img.height}  {path.stat().st_size // 1024} КБ')


logo = src.crop(LOGO_BOX)
mark = src.crop(MARK_BOX)
WHITE = (255, 255, 255, 255)

# ---------- сайт ----------
site = root / 'site'
save_png(fit_width(logo, 1280), site / 'assets/logo.png')
save_png(square(mark, 192, pad=0.02), site / 'assets/logo-mark.png')
save_png(square(mark, 32, pad=0.0), site / 'favicon-32.png')
save_png(square(mark, 192, pad=0.04), site / 'favicon-192.png')
save_png(square(mark, 180, pad=0.14, bg=WHITE), site / 'apple-touch-icon.png')

# ---------- CRM: тёмная подложка, знак золотой с белым барсом ----------
crm = root / 'crm/icons'
save_png(fit_width(logo, 720), crm / 'logo.png')
save_png(square(mark, 160, pad=0.02), crm / 'mark.png')
save_png(square(mark, 32, pad=0.0), crm / 'favicon-32.png')
save_png(square(mark, 192, pad=0.17, bg=INK, radius=0.22), crm / 'icon-192.png')
save_png(square(mark, 512, pad=0.17, bg=INK, radius=0.22), crm / 'icon-512.png')
save_png(square(mark, 512, pad=0.27, bg=INK), crm / 'icon-maskable-512.png')   # безопасная зона: знак в центральных 80%
save_png(square(mark, 180, pad=0.17, bg=INK), crm / 'apple-touch-icon.png')

# ---------- картинка для превью ссылок ----------
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print('playwright не найден: og.jpg не обновлён')
else:
    html = f"""<!doctype html><meta charset="utf-8">
<style>
html, body {{ margin: 0; }}
body {{ width: 1200px; height: 630px; position: relative; overflow: hidden; background: #E9EEF1 url("{(site / 'assets/coat.svg').as_uri()}") center / cover no-repeat; }}
img {{ position: absolute; left: 50%; top: 50%; width: 860px; transform: translate(-50%, -52%); }}
.fade {{ position: absolute; inset: auto 0 0 0; height: 120px; background: linear-gradient(to bottom, rgba(233,238,241,0), #E9EEF1); }}
</style>
<img src="{(site / 'assets/logo.png').as_uri()}" alt=""><div class="fade"></div>"""
    tmp = Path(tempfile.mkdtemp())
    (tmp / 'og.html').write_text(html, encoding='utf-8')
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--allow-file-access-from-files'])
        pg = b.new_page(viewport={'width': 1200, 'height': 630})
        pg.goto((tmp / 'og.html').as_uri())
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(site / 'assets/og.jpg'), type='jpeg', quality=86)
        b.close()
    shutil.rmtree(tmp, ignore_errors=True)
    print(f'site/assets/og.jpg  {(site / "assets/og.jpg").stat().st_size // 1024} КБ')
