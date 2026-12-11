# Итоговые скриншоты для передачи: сайт и CRM на компьютере и телефоне.
import json, sys
from PIL import Image
from playwright.sync_api import sync_playwright
from helpers import Session, SHOTS

OUT = SHOTS + 'final/'
import os; os.makedirs(OUT, exist_ok=True)
SITE = os.environ.get('SITE_BASE', 'http://127.0.0.1:8742')
SEED = json.load(open('/home/claude/work/irbis/site-src/seed.json'))
SNOW = (233, 238, 241)

def montage(paths, out, gap=36, pad=36, bg=SNOW, height=None):
    ims = [Image.open(p).convert('RGB') for p in paths]
    if height:
        ims = [im.resize((round(im.width * height / im.height), height), Image.LANCZOS) for im in ims]
    w = sum(i.width for i in ims) + gap * (len(ims) - 1) + 2 * pad
    h = max(i.height for i in ims) + 2 * pad
    canvas = Image.new('RGB', (w, h), bg)
    x = pad
    for im in ims:
        canvas.paste(im, (x, pad)); x += im.width + gap
    canvas.save(out)

# ---------- сайт ----------
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def page(w, h, mobile):
        kw = dict(viewport={'width': w, 'height': h}, locale='ru-RU', timezone_id='Asia/Bishkek')
        if mobile: kw.update(device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx = b.new_context(**kw); p = ctx.new_page()
        p.route('**/rest/v1/rpc/site_data', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(SEED)))
        p.goto(SITE + '/'); p.wait_for_load_state('networkidle'); p.wait_for_timeout(400)
        return p
    p = page(1280, 860, False)
    p.screenshot(path=OUT + 'site-desktop-full.png', full_page=True)
    p = page(390, 844, True)
    p.screenshot(path=OUT + 'site-m1.png')
    for i, sel in enumerate(['#rooms', '#how'], start=2):
        p.evaluate(f"document.querySelector('{sel}').scrollIntoView()"); p.wait_for_timeout(500)
        p.screenshot(path=OUT + f'site-m{i}.png')
    b.close()
im = Image.open(OUT + 'site-desktop-full.png'); im = im.resize((1100, round(im.height * 1100 / im.width)), Image.LANCZOS); im.save(OUT + 'irbis-site-desktop.png')
montage([OUT + 'site-m1.png', OUT + 'site-m2.png', OUT + 'site-m3.png'], OUT + 'irbis-site-phone.png', height=1500)

# ---------- CRM ----------
s = Session(1280, 860, base='http://127.0.0.1:8741/'); s.open(); s.login('Владелец')
for name, hsh in [('chart', '#/chart'), ('today', '#/today'), ('reports', '#/reports')]:
    s.goto(hsh); s.page.wait_for_timeout(500); s.page.screenshot(path=OUT + f'crm-d-{name}.png')
s.close()
a = Image.open(OUT + 'crm-d-chart.png').convert('RGB'); c = Image.open(OUT + 'crm-d-reports.png').convert('RGB')
canvas = Image.new('RGB', (a.width + 72, a.height * 2 + 108), SNOW); canvas.paste(a, (36, 36)); canvas.paste(c, (36, a.height + 72)); canvas.save(OUT + 'irbis-crm-desktop.png')

s = Session(390, 844, mobile=True, base='http://127.0.0.1:8741/'); s.open(); s.login('Владелец')
for name, hsh in [('today', '#/today'), ('booking', '#/booking/1021'), ('housekeeping', '#/housekeeping')]:
    s.goto(hsh); s.page.wait_for_timeout(500); s.page.screenshot(path=OUT + f'crm-m-{name}.png')
s.close()
montage([OUT + 'crm-m-today.png', OUT + 'crm-m-booking.png', OUT + 'crm-m-housekeeping.png'], OUT + 'irbis-crm-phone.png', height=1500)
print('готово:', sorted(f for f in os.listdir(OUT) if f.startswith('irbis-')))
