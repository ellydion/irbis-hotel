"""Картинка для превью ссылки в мессенджерах и соцсетях (site/assets/og.jpg, 1200x630) и значок для iPhone.
Запуск: python3 tools/make_og.py   (нужны Chromium и playwright)"""
import json, shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
site = root / 'site'
name = json.loads((root / 'site-src/seed.json').read_text(encoding='utf-8'))['hotel']['name']
mark = (root / 'tools/mark-paths.txt').read_text(encoding='utf-8').strip()

html = f"""<!doctype html><meta charset="utf-8">
<style>
@font-face {{ font-family: Bitter; src: url("{(site / 'fonts/bitter-var.woff').as_uri()}"); font-weight: 100 900; }}
html, body {{ margin: 0; }}
body {{ width: 1200px; height: 630px; position: relative; overflow: hidden; background: #E9EEF1 url("{(site / 'assets/coat.svg').as_uri()}") center / cover no-repeat; }}
.word {{ position: absolute; left: 84px; top: 118px; font: 200 340px/1 Bitter, serif; letter-spacing: -.035em; color: #1D2B36; }}
.mark {{ position: absolute; left: 90px; top: 64px; width: 64px; height: 64px; }}
.fade {{ position: absolute; inset: auto 0 0 0; height: 150px; background: linear-gradient(to bottom, rgba(233,238,241,0), #E9EEF1); }}
</style>
<svg class="mark" viewBox="0 0 64 64" fill="none" stroke="#1D2B36" stroke-linecap="round">{mark}</svg>
<div class="word">{name}</div><div class="fade"></div>"""

tmp = Path(tempfile.mkdtemp())
(tmp / 'og.html').write_text(html, encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--allow-file-access-from-files'])
    pg = b.new_page(viewport={'width': 1200, 'height': 630})
    pg.goto((tmp / 'og.html').as_uri())
    pg.evaluate('document.fonts.ready')
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(site / 'assets/og.jpg'), type='jpeg', quality=84)
    b.close()
shutil.rmtree(tmp, ignore_errors=True)
shutil.copy(root / 'crm/icons/apple-touch-icon.png', site / 'apple-touch-icon.png')
print('og.jpg и apple-touch-icon.png готовы')
