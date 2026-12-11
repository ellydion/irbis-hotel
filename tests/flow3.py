import re, sys
from datetime import date, timedelta
from helpers import Session

fails = []
def log(ok, msg):
    print(('PASS ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
    return ok

s = Session(1280, 860)
s.open(); s.login('Владелец')
p = s.page
today = p.evaluate("window.__fake.today()")
def txt(sel='#view'): return p.inner_text(sel).replace(' ', ' ').replace(' ', ' ')

# ---------- заявки ----------
s.goto('#/requests')
def badge(): 
    el = p.query_selector('.nav a[href="#/requests"] .badge')
    return int(el.inner_text()) if el and el.inner_text().strip() else 0
b0 = badge(); print('   новых заявок (значок):', b0)
p.click('button[data-act=confirm] >> nth=0'); p.wait_for_selector('#cf', timeout=4000)
s.shot('f3-confirm-request')
p.wait_for_selector('#cf-rooms [data-room]', timeout=4000)
p.click('#cf-rooms [data-room] >> nth=0')
p.click('#cf button[type=submit]'); s.settle(700)
log('#/booking/' in p.url or badge() == b0 - 1, f'заявка подтверждена, перешли в бронь ({p.url.split("#")[-1]})')
s.goto('#/requests')
log(badge() == b0 - 1, f'значок заявок уменьшился: {b0} → {badge()}')
# отклонить следующую
p.click('button[data-act=reject] >> nth=0'); p.wait_for_timeout(500)
dlg = p.query_selector('dialog[open]')
if dlg:
    inp = p.query_selector('dialog[open] input[name=v], dialog[open] textarea')
    if inp: inp.fill('Нет мест')
    p.click('dialog[open] button.btn-primary, dialog[open] [data-yes]'); s.settle(600)
log(badge() == b0 - 2, f'заявка отклонена: {badge()}')

# ---------- уборка ----------
s.goto('#/housekeeping')
dirty0 = len(p.query_selector_all('.rt.hk-dirty'))
tile = p.query_selector('.rt.hk-dirty')
num = tile.inner_text().split('\n')[0]
tile.click(); p.wait_for_selector('dialog[open] [data-s=clean]', timeout=3000)
s.shot('f3-room-sheet')
p.click('dialog[open] [data-s=clean]'); s.settle(700)
dirty1 = len(p.query_selector_all('.rt.hk-dirty'))
log(dirty1 == dirty0 - 1, f'номер {num} отмечен убранным: грязных {dirty0} → {dirty1}')

p.click('#pacts button:has-text("Задание")'); p.wait_for_selector('#tf')
p.fill('#tf input[name=title]', 'Заменить лампу в санузле'); p.click('#tf button[type=submit]'); s.settle(700)
p.click('[data-view=tasks]'); s.settle(300)
log('Заменить лампу' in txt(), 'задание создано и видно во вкладке «Задания»')
s.shot('f3-tasks')
row = p.query_selector('[data-task]:has-text("Заменить лампу")')
if row:
    row.query_selector('[data-tact=start]').click(); s.settle(500)
    p.query_selector('[data-task]:has-text("Заменить лампу") [data-tact=done]').click(); s.settle(600)
    log('Заменить лампу' not in txt(), 'задание выполнено и ушло из открытых')

# ---------- гости ----------
s.goto('#/guests')
p.click('#pacts button:has-text("Гость")'); p.wait_for_selector('#gf')
p.fill('#gf input[name=full_name]', 'Мария Новикова'); p.fill('#gf input[name=phone]', '+996 555 000 111'); p.click('#gf button[type=submit]')
p.wait_for_url(re.compile(r'#/guest/\d+'), timeout=4000); s.settle()
log('Мария Новикова' in txt(), 'гость создан, открылась карточка')
p.click('button[data-act=adjust]'); p.wait_for_selector('#af')
p.fill('#af input[name=points]', '200'); p.fill('#af input[name=note]', 'Подарок'); p.click('#af button[type=submit]'); s.settle(600)
log(re.search(r'200\s*бонусов', txt()) is not None or '200' in p.inner_text('.kpi >> nth=0'), 'бонусы 200 начислены вручную')
s.shot('f3-guest-bonus')
# поиск по телефону
s.goto('#/guests'); p.fill('#q', '555000'); p.wait_for_timeout(700); s.settle(200)
log('Мария Новикова' in txt(), 'поиск гостя по части телефона находит нового гостя')

s.report(); s.close()
print('FAILS:', fails)
