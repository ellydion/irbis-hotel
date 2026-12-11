# Первый запуск: новый владелец вводит имя и попадает в систему.
from helpers import Session

fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond: fails.append(name)

s = Session(1280, 860, query='?demo=1&fresh=1'); s.open()
p = s.page
p.fill('input[type=email]', 'new@demo.irbis'); p.fill('input[type=password]', 'demo123456'); p.click('form button[type=submit]')
p.wait_for_selector('#claim', timeout=6000)
check('показан экран первого запуска', 'Первый запуск' in p.inner_text('.gate'))
p.click('#claim button[type=submit]')
check('пустое имя не принимается', p.is_visible('#claim') and not p.is_visible('.app'))
p.fill('#claim input[name=name]', 'Адилет Токтогулов')
p.click('#claim button[type=submit]')
p.wait_for_selector('.app', timeout=8000)
p.wait_for_selector('#view .page', timeout=8000); s.settle()
side = p.inner_text('.app')
check('вошли в систему как владелец', 'Адилет Токтогулов' in side and 'Владелец' in side, side[:200].replace('\n', ' | '))
s.goto('#/staff')
check('раздел «Сотрудники» доступен владельцу', 'Сотрудники' in p.evaluate('document.title') and 'это вы' in p.inner_text('#view'))
s.shot('f6-owner-claimed')
s.report(); s.close()
print('FAILS:', fails)
