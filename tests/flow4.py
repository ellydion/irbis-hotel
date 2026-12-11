import re, sys
from helpers import Session

fails = []
def log(ok, msg):
    print(('PASS ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
    return ok

s = Session(1280, 860)
s.open(); s.login('Владелец')
p = s.page
def txt(sel='#view'): return p.inner_text(sel).replace(' ', ' ').replace(' ', ' ')

# ---------- номера и цены ----------
s.goto('#/rooms')
p.click('[data-type] >> nth=0'); p.wait_for_selector('#tf')
p.fill('#tf input[name=price]', '4200'); p.fill('#tf textarea[name=am_ru]', 'Wi-Fi\nТелевизор\nФен')
s.shot('f4-type-form')
p.set_input_files('#pfile', '/home/claude/work/irbis/tests/sample-room.png'); p.wait_for_timeout(1500)
n_ph = len(p.query_selector_all('#photos .ph'))
log(n_ph == 1, f'фото загружено и показано в галерее ({n_ph})')
s.shot('f4-type-photo')
p.click('#tf button[type=submit]'); s.settle(700)
log('4 200' in txt(), 'цена типа обновлена до 4 200')
log('фото: 1' in txt(), 'в списке типов показано «фото: 1»')

p.click('[data-tab=rooms]'); s.settle(200)
p.click('#pacts button:has-text("Номер")'); p.wait_for_selector('#rf')
p.fill('#rf input[name=number]', '601'); p.fill('#rf input[name=floor]', '6'); p.click('#rf button[type=submit]'); s.settle(700)
log('601' in txt(), 'номер 601 добавлен')

p.click('[data-tab=blocks]'); s.settle(200)
n_bl = len(p.query_selector_all('[data-block]'))
p.click('#pacts button:has-text("Закрыть номер")'); p.wait_for_selector('#pf')
p.click('#pf button[type=submit]'); p.wait_for_selector('#bk', timeout=3000)
p.fill('#bk input[name=reason]', 'Покраска'); p.click('#bk button[type=submit]'); s.settle(800)
n_bl2 = len(p.query_selector_all('[data-block]'))
log(n_bl2 == n_bl + 1, f'номер закрыт на ремонт: закрытий {n_bl} → {n_bl2}')
s.shot('f4-blocks')

# ---------- настройки ----------
s.goto('#/settings')
p.fill('input[name=tagline_ru]', 'Тест слогана'); p.fill('input[name=phone]', '+996 312 000 000'); p.click('#setf button[type=submit]'); s.settle(600)
log(p.input_value('input[name=tagline_ru]') == 'Тест слогана', 'настройки сохранены')
p.fill('input[name=check_in_time]', '25:00'); p.click('#setf button[type=submit]'); s.settle(300)
log('14:00' in p.inner_text('#set-err') or 'время' in p.inner_text('#set-err').lower(), f'неверное время отклоняется: «{p.inner_text("#set-err")}»')
p.fill('input[name=check_in_time]', '14:00')
p.click('[data-act=diag]'); p.wait_for_timeout(600)
log('связь есть' in p.inner_text('#diag'), f'проверка связи: {p.inner_text("#diag")}')

# ---------- сотрудники ----------
s.goto('#/staff')
p.click('#pacts button:has-text("Сотрудник")'); p.wait_for_selector('#sf')
p.fill('#sf input[name=full_name]', 'Новый Сотрудник'); p.fill('#sf input[name=email]', 'new.staff@example.com'); p.select_option('#sf select[name=role]', 'receptionist'); p.click('#sf button[type=submit]'); s.settle(700)
log('Новый Сотрудник' in txt() and 'ещё не входил' in txt(), 'сотрудник добавлен, помечен «ещё не входил»')
p.click('[data-staff] >> nth=0'); p.wait_for_selector('#sf')
log(p.is_disabled('#sf select[name=role]'), 'владелец не может менять свою роль')
p.click('#sf [data-close]'); 

# ---------- отчёты ----------
s.goto('#/reports'); 
k1 = txt('.kpis')
p.click('[data-p=prev]'); s.settle(700)
k2 = txt('.kpis')
log(k1 != k2, 'смена периода обновляет показатели')
p.click('[data-p=year]'); s.settle(800)
log(len(p.query_selector_all('#ch-occ .col')) > 5, f'за год график по неделям/месяцам: столбцов {len(p.query_selector_all("#ch-occ .col"))}')
s.shot('f4-reports-year')
# подсказка по наведению
p.click('[data-p=month]'); s.settle(700)
box = p.query_selector('#ch-rev .hit >> nth=9').bounding_box()
p.mouse.move(box['x'] + box['width'] / 2, box['y'] + 20); p.wait_for_timeout(200)
log(not p.query_selector('#ch-rev .tip').is_hidden(), 'подсказка графика появляется при наведении')
s.shot('f4-reports-tip')
# клавиатура
p.focus('#ch-occ'); p.keyboard.press('ArrowRight'); p.keyboard.press('ArrowRight')
log(not p.query_selector('#ch-occ .tip').is_hidden(), 'подсказка графика доступна с клавиатуры')

# ---------- журнал ----------
s.goto('#/audit')
n_rows = len(p.query_selector_all('.audit-row'))
log(n_rows > 3, f'журнал изменений заполнен: {n_rows} записей')
s.shot('f4-audit')

s.report(); s.close()
print('FAILS:', fails)
