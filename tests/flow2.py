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
d0 = date.fromisoformat(today)

def txt(sel='#view'): return p.inner_text(sel).replace('\u00a0', ' ').replace('\u202f', ' ')
def toast_text():
    try: return p.inner_text('.toast', timeout=1500)
    except Exception: return ''

# ---------- создать бронь ----------
s.goto('#/bookings')
p.click('#pacts button:has-text("Бронь")'); p.wait_for_selector('#bf')
p.click('#bf [data-g="new"]'); p.fill('input[name=gname]', 'Тест Тестов'); p.fill('input[name=gphone]', '+996 700 123 456')
p.fill('input[name=ci]', (d0 + timedelta(days=40)).isoformat()); p.dispatch_event('input[name=ci]', 'change')
p.fill('input[name=co]', (d0 + timedelta(days=43)).isoformat()); p.dispatch_event('input[name=co]', 'change')
p.wait_for_selector('#bf-rooms [data-room]'); p.click('#bf-rooms [data-room] >> nth=0')
p.click('#bf button[type=submit]'); p.wait_for_url(re.compile(r'#/booking/\d+')); s.settle()
bid = p.url.split('/')[-1]

# ---------- оплата 5000 ----------
p.click('button:has-text("Принять оплату")'); p.wait_for_selector('dialog[open] form')
p.fill('dialog[open] input[name=amount]', '5000'); p.click('dialog[open] button[type=submit]'); s.settle()
log('5 000' in txt() and 'Остаток к оплате' in txt(), 'оплата 5 000 записана, остаток показан')
log('7 000' in txt(), 'остаток 7 000 после оплаты')

# ---------- аннулирование (владелец) ----------
void_btn = p.query_selector('button:has-text("Аннулировать")')
log(void_btn is not None, 'кнопка «Аннулировать» видна владельцу')
if void_btn:
    void_btn.click(); p.wait_for_selector('dialog[open] form, dialog[open] input')
    p.fill('dialog[open] input[name=v], dialog[open] textarea', 'Ошибка ввода'); p.click('dialog[open] button.btn-primary'); s.settle()
    log('12 000' in txt() and 'Ошибка ввода' in txt(), 'платёж аннулирован с причиной, долг вернулся к 12 000')

# ---------- переплата: подтверждение ----------
p.click('button:has-text("Принять оплату")'); p.wait_for_selector('dialog[open] form')
p.fill('dialog[open] input[name=amount]', '15000'); p.click('dialog[open] button[type=submit]')
p.wait_for_timeout(500)
over = p.query_selector('dialog[open] .confirm-text')
log(over is not None, 'при переплате спрашивает подтверждение')
if over:
    s.shot('f2-overpay-confirm'); p.click('dialog[open] [data-no]'); p.wait_for_timeout(300)
    # форма оплаты остаётся открытой: закрываем её
    if p.query_selector('dialog[open] [data-close]'): p.click('dialog[open] [data-close] >> nth=0')
p.wait_for_timeout(300)

# ---------- услуга в счёт ----------
p.click('button:has-text("Услуга")'); p.wait_for_selector('dialog[open] form')
print('charge fields:', p.eval_on_selector_all('dialog[open] input, dialog[open] select', 'els => els.map(e => e.name)'))
p.fill('dialog[open] input[name=title]', 'Завтрак'); p.fill('dialog[open] input[name=qty]', '1'); p.fill('dialog[open] input[name=price]', '600')
p.click('dialog[open] button[type=submit]'); s.settle()
log('Завтрак' in txt() and '12 600' in txt(), 'услуга «Завтрак 600» добавлена в счёт, итого 12 600')

# ---------- заселение сегодняшнего заезда ----------
def kpi(label):
    el = p.query_selector(f'.kpi:has(.l:text-matches("{label}")) .v')
    return int(re.match(r'\d+', el.inner_text().strip()).group()) if el else None
s.goto('#/today')
arr0, in0 = kpi('заезд[а-я]* сегодня'), kpi('в отеле сейчас')
print('   до: заездов', arr0, ', в отеле', in0)
btn = p.query_selector('button[data-act=in]')
log(btn is not None, 'на «Сегодня» есть кнопка «Заселить»')
if btn:
    btn.click(); p.wait_for_timeout(500)
    dlg = p.query_selector('dialog[open] .confirm-text')
    if dlg:
        print('   диалог:', dlg.inner_text().replace('\n', ' ')[:140]); s.shot('f2-checkin-dialog'); p.click('dialog[open] [data-yes]')
    s.settle(700)
    arr1, in1 = kpi('заезд[а-я]* сегодня'), kpi('в отеле сейчас')
    print('   после: заездов', arr1, ', в отеле', in1)
    log(arr1 == arr0 - 1 and in1 == in0 + 1, 'после заселения: заездов на 1 меньше, в отеле на 1 больше')
    s.shot('f2-after-checkin')

# ---------- выезд с долгом ----------
s.goto('#/today')
dep0 = len(p.query_selector_all('button[data-act=out]'))
debt_btn = p.query_selector('li:has(button[data-act=pay]) button[data-act=out]')
log(debt_btn is not None, f'есть выезд с остатком к оплате (всего выездов: {dep0})')
if debt_btn:
    debt_btn.click(); p.wait_for_timeout(500)
    cd = p.query_selector('dialog[open] .confirm-text')
    log(cd is not None, 'выезд с неоплаченным остатком запрашивает подтверждение')
    if cd:
        print('   ', cd.inner_text().replace('\n', ' ')[:200]); s.shot('f2-checkout-debt'); p.click('dialog[open] [data-yes]'); s.settle(700)
        dep1 = len(p.query_selector_all('button[data-act=out]'))
        debts_txt = p.inner_text('.panel:has(h2:has-text("Долги"))')
        log(dep1 == dep0 - 1 and 'Долгов нет' not in debts_txt, f'после выезда выездов {dep1}, в «Долгах» есть запись')
        s.shot('f2-debts')

s.report(); s.close()
print('FAILS:', fails)
