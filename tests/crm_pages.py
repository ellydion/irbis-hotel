import sys
from helpers import Session

def visit(s, routes, prefix):
    bad = []
    for name, h in routes:
        n0 = len(s.errors)
        s.goto(h)
        p = s.page
        err_box = p.query_selector('.empty-err')
        title = (p.inner_text('#ptitle') if p.query_selector('#ptitle') else '')[:40]
        s.shot(f'{prefix}-{name}')
        new = [e for e in s.errors[n0:] if 'accounts.google.com' not in e[1] and 'favicon' not in e[1]]
        flag = 'ERRBOX' if err_box else ('ERR' if new else 'ok')
        print(f'{flag:7} {h:28} {title}')
        for e in new[:3]: print('        ', e)
        if err_box: print('         ', err_box.inner_text()[:160].replace('\n', ' | '))
        if err_box or new: bad.append(h)
    return bad

mode = sys.argv[1] if len(sys.argv) > 1 else 'desktop'
if mode == 'desktop':
    s = Session(1280, 860)
    s.open(); s.login('Владелец')
    # id брони и гостя из демо-данных
    s.goto('#/bookings')
    bid = s.page.get_attribute('a.ri[href^="#/booking/"]', 'href').split('/')[-1]
    s.goto('#/guests')
    gid = s.page.get_attribute('a.ri[href^="#/guest/"]', 'href').split('/')[-1]
    print('booking', bid, 'guest', gid)
    routes = [('today', '#/today'), ('chart', '#/chart'), ('requests', '#/requests'), ('bookings', '#/bookings'), ('booking', f'#/booking/{bid}'),
              ('guests', '#/guests'), ('guest', f'#/guest/{gid}'), ('payments', '#/payments'), ('housekeeping', '#/housekeeping'),
              ('reports', '#/reports'), ('rooms', '#/rooms'), ('staff', '#/staff'), ('settings', '#/settings'), ('audit', '#/audit')]
    bad = visit(s, routes, 'd')
    s.report(); s.close()
else:
    s = Session(390, 800, mobile=True)
    s.open(); s.login('Владелец')
    s.goto('#/bookings')
    bid = s.page.get_attribute('a.ri[href^="#/booking/"]', 'href').split('/')[-1]
    routes = [('today', '#/today'), ('chart', '#/chart'), ('requests', '#/requests'), ('bookings', '#/bookings'), ('booking', f'#/booking/{bid}'),
              ('guests', '#/guests'), ('payments', '#/payments'), ('housekeeping', '#/housekeeping'), ('reports', '#/reports'),
              ('rooms', '#/rooms'), ('settings', '#/settings'), ('audit', '#/audit')]
    bad = visit(s, routes, 'm')
    s.report(); s.close()
print('BAD:', bad)
