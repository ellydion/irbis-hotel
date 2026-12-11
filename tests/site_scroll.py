# Куда прокручивается страница после ошибки в форме (на телефоне форма длиннее экрана).
import json, copy
from playwright.sync_api import sync_playwright
BASE = 'http://127.0.0.1:8742'
SHOTS = '/home/claude/work/irbis/tests/shots/'
SEED = json.load(open('/home/claude/work/irbis/site-src/seed.json'))
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ru-RU', timezone_id='Asia/Bishkek')
    p = ctx.new_page()
    p.route('**/rest/v1/rpc/site_data', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(SEED)))
    p.goto(BASE + '/'); p.wait_for_load_state('networkidle')
    p.evaluate("document.querySelector('button[type=submit]').scrollIntoView({block:'center'})")
    p.wait_for_timeout(300)
    p.tap('button[type=submit]'); p.wait_for_timeout(700)
    r = p.evaluate("(() => { const r = document.querySelector('input[name=ci]').getBoundingClientRect(); return [r.top, r.bottom, innerHeight, scrollY]; })()")
    print('ci rect top/bottom, viewport, scrollY:', r)
    p.screenshot(path=SHOTS + 'site-errors-m.png')
    b.close()
