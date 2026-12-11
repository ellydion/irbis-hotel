import re, sys
from helpers import Session

fails = []
def log(ok, msg):
    print(('PASS ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
    return ok

def visible_nav(p):
    return [a.inner_text().strip().split('\n')[0] for a in p.query_selector_all('.nav a')]

# ---------- роли ----------
expect = {
    'Администратор': {'has': ['Сегодня', 'Шахматка', 'Заявки', 'Брони', 'Гости', 'Оплаты', 'Уборка'], 'not': ['Отчёты', 'Номера и цены', 'Сотрудники', 'Настройки отеля', 'Журнал изменений']},
    'Управляющий': {'has': ['Отчёты', 'Номера и цены', 'Настройки отеля', 'Журнал изменений'], 'not': ['Сотрудники']},
    'Горничная': {'has': ['Уборка'], 'not': ['Сегодня', 'Брони', 'Гости', 'Оплаты', 'Отчёты']},
    'Техник': {'has': ['Уборка'], 'not': ['Сегодня', 'Брони', 'Гости', 'Оплаты', 'Отчёты']},
}
blocked_routes = {
    'Администратор': ['#/reports', '#/rooms', '#/staff', '#/settings', '#/audit'],
    'Управляющий': ['#/staff'],
    'Горничная': ['#/today', '#/bookings', '#/guests', '#/payments', '#/reports', '#/chart', '#/requests'],
    'Техник': ['#/today', '#/bookings', '#/guests', '#/payments', '#/reports'],
}
for who, e in expect.items():
    s = Session(1280, 860); s.open(); s.login(who); p = s.page
    nav = visible_nav(p)
    log(all(x in nav for x in e['has']) and not any(x in nav for x in e['not']), f'{who}: меню {nav}')
    for h in blocked_routes[who]:
        s.goto(h)
        ok = ('#/today' in p.url or '#/housekeeping' in p.url) or p.query_selector('.no-access, .empty') is not None
        log(ok and h not in p.url, f'{who}: {h} закрыт → {p.url.split("#")[-1]}')
    if who == 'Горничная':
        s.goto('#/housekeeping'); s.shot('f5-maid-desktop')
        # горничная видит номера без данных гостей
        body = p.inner_text('#view')
        log(not re.search(r'John Miller|Anna Weber|\+996', body), 'горничная: в разделе уборки нет имён и телефонов гостей')
    s.report(); s.close()

# ---------- устаревший токен ----------
s = Session(1280, 860); s.open(); s.login('Владелец'); p = s.page
p.evaluate('window.__fake.expireTokens()')
s.goto('#/guests')
log(p.query_selector('.ri[href^="#/guest/"]') is not None and not p.query_selector('.gate'), 'просроченный токен обновляется незаметно, страница загрузилась')
s.report(); s.close()

# ---------- первый вход владельца ----------
s = Session(1280, 860, query='?demo=1&fresh=1'); s.open()
p = s.page
p.fill('input[type=email]', 'new@demo.irbis'); p.fill('input[type=password]', 'demo123456'); p.click('form button[type=submit]')
p.wait_for_selector('#claim-form, .gate form, [data-claim]', timeout=6000)
s.shot('f5-claim')
print('   экран:', p.inner_text('.gate')[:300].replace('\n', ' | '))
s.report(); s.close()
print('FAILS:', fails)
