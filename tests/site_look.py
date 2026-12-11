# Первый взгляд на сайт: скриншоты экрана и всей страницы на компьютере и телефоне.
# Запуск: python3 tests/site_look.py [ru|en]
import sys, json
from playwright.sync_api import sync_playwright

BASE = 'http://127.0.0.1:8742'
SHOTS = '/home/claude/work/irbis/tests/shots/'
lang = sys.argv[1] if len(sys.argv) > 1 else 'ru'
seed = json.load(open('/home/claude/work/irbis/site-src/seed.json'))
path = '/' if lang == 'ru' else '/en/'

def run(name, w, h, mobile):
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        kw = dict(viewport={'width': w, 'height': h}, locale='ru-RU' if lang == 'ru' else 'en-GB', timezone_id='Asia/Bishkek')
        if mobile:
            kw.update(device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx = b.new_context(**kw)
        page = ctx.new_page()
        errs = []
        page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('**/rest/v1/rpc/site_data', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'hotel': seed['hotel'], 'room_types': seed['room_types']})))
        page.goto(BASE + path)
        page.wait_for_load_state('networkidle')
        page.wait_for_timeout(500)
        page.screenshot(path=f'{SHOTS}site-{lang}-{name}-top.png')
        page.screenshot(path=f'{SHOTS}site-{lang}-{name}-full.png', full_page=True)
        sw = page.evaluate('document.documentElement.scrollWidth')
        print(name, 'scrollWidth', sw, 'viewport', w, 'errors', errs)
        b.close()

run('d', 1280, 860, False)
run('m', 390, 800, True)
