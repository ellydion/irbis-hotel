import re, sys
from helpers import Session

def log(ok, msg):
    print(('PASS ' if ok else 'FAIL ') + msg)
    return ok

s = Session(1280, 860)
s.open(); s.login('Владелец')
p = s.page
today = p.evaluate("window.__fake ? window.__fake.today() : null")
print('today', today)

# --- 1. новая бронь через окно ---
s.goto('#/bookings')
p.click('#pacts button:has-text("Бронь")')
p.wait_for_selector('#bf', timeout=4000)
p.click('#bf [data-g="new"]')
p.fill('input[name=gname]', 'Тест Тестов')
p.fill('input[name=gphone]', '+996 700 123 456')
from datetime import date, timedelta
d0 = date.fromisoformat(today)
ci, co = (d0 + timedelta(days=40)).isoformat(), (d0 + timedelta(days=43)).isoformat()
p.fill('input[name=ci]', ci); p.dispatch_event('input[name=ci]', 'change')
p.fill('input[name=co]', co); p.dispatch_event('input[name=co]', 'change')
p.wait_for_selector('#bf-rooms [data-room]', timeout=4000)
s.shot('f1-booking-form')
p.click('#bf-rooms [data-room] >> nth=0')
total_txt = p.inner_text('#bf-total')
print('total:', total_txt.replace('\n', ' '))
p.click('#bf button[type=submit]')
p.wait_for_url(re.compile(r'#/booking/\d+'), timeout=5000)
s.settle()
bid = p.url.split('/')[-1]
log('Тест Тестов' in p.inner_text('#view'), f'бронь создана, №{bid}')
s.shot('f1-booking-created')

# --- 2. оплата ---
p.click('button:has-text("Принять оплату")')
p.wait_for_selector('dialog[open] form', timeout=3000)
s.shot('f1-pay-form')
print(p.eval_on_selector_all('dialog[open] input, dialog[open] select', 'els => els.map(e => e.name + ":" + e.type)'))
