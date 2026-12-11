import sys, json
from playwright.sync_api import sync_playwright

import os
BASE = os.environ.get('CRM_BASE', 'http://127.0.0.1:8741/')
SHOTS = '/home/claude/work/irbis/tests/shots/'

class Session:
    """Браузер + страница с перехватом ошибок консоли."""
    def __init__(self, width=1280, height=860, mobile=False, base=BASE, query='?demo=1'):
        self.pw = sync_playwright().start()
        self.browser = self.pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        kw = dict(viewport={'width': width, 'height': height}, locale='ru-RU', timezone_id='Asia/Bishkek')
        if mobile:
            kw.update(device_scale_factor=2, is_mobile=True, has_touch=True)
        self.ctx = self.browser.new_context(**kw)
        self.page = self.ctx.new_page()
        self.errors = []
        self.page.on('console', lambda m: self.errors.append(('console.' + m.type, m.text)) if m.type in ('error',) else None)
        self.page.on('pageerror', lambda e: self.errors.append(('pageerror', str(e))))
        self.base = base
        self.query = query

    def open(self, path='index.html', query=None):
        q = self.query if query is None else query
        self.page.goto(self.base + path + q)
        self.page.wait_for_selector('.gate, .app', timeout=8000)

    def login(self, who='Владелец'):
        p = self.page
        p.click(f'#demo-users button:has-text("{who}")')
        p.wait_for_selector('.app', timeout=8000)
        p.wait_for_selector('#view .page', timeout=8000)
        self.settle()

    def settle(self, ms=400):
        self.page.wait_for_load_state('networkidle')
        self.page.wait_for_timeout(ms)

    def goto(self, hash_):
        self.page.evaluate(f"location.hash = '{hash_}'")
        self.settle()

    def shot(self, name, full=False):
        self.page.screenshot(path=SHOTS + name + '.png', full_page=full)

    def close(self):
        self.browser.close(); self.pw.stop()

    def report(self):
        errs = [e for e in self.errors if 'accounts.google.com' not in e[1] and 'favicon' not in e[1]]
        print('ERRORS:', len(errs))
        for e in errs[:15]:
            print('  ', e)
        return errs
