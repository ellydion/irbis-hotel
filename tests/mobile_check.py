import re
from helpers import Session
s = Session(390, 800, mobile=True)
s.open(); s.login('Владелец'); p = s.page
s.goto('#/bookings')
bid = p.get_attribute('a.ri[href^="#/booking/"]', 'href').split('/')[-1]
s.goto('#/guests')
gid = p.get_attribute('a.ri[href^="#/guest/"]', 'href').split('/')[-1]
routes = [('today', '#/today'), ('chart', '#/chart'), ('requests', '#/requests'), ('bookings', '#/bookings'), ('booking', f'#/booking/{bid}'),
          ('guests', '#/guests'), ('guest', f'#/guest/{gid}'), ('payments', '#/payments'), ('housekeeping', '#/housekeeping'), ('reports', '#/reports'),
          ('rooms', '#/rooms'), ('settings', '#/settings'), ('audit', '#/audit'), ('staff', '#/staff')]
for name, h in routes:
    s.goto(h)
    over = p.evaluate("() => { const d = document.documentElement; const w = innerWidth; const bad = [...document.querySelectorAll('#view *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1) && !e.closest('.tbl-wrap, .seg, .chart, .scroll-x, svg') ; }).slice(0, 3).map(e => e.tagName + '.' + e.className); return {sw: d.scrollWidth, w, bad}; }")
    flag = 'OVERFLOW' if over['sw'] > over['w'] + 1 or over['bad'] else 'ok'
    print(f'{flag:8} {h:24} scrollWidth={over["sw"]} bad={over["bad"]}')
    s.shot(f'm-{name}')
s.report(); s.close()
