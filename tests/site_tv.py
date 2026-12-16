# Сайт на телевизорах и больших экранах: масштаб, центрирование, отсутствие горизонтальной прокрутки;
# то же самое в имитации «старых» браузеров телевизоров (Chromium 79-86 и 61-78, без скрипта).
# Запуск: SITE_BASE=http://127.0.0.1:8742 python3 tests/site_tv.py
# (сервер сайта: python3 tests/serve.py site 8742 --vercel). Снимки экранов кладутся в tests/shots/tv-*.jpg.
import io
import json
import os
import subprocess
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from legacycss import strip_css  # noqa: E402

BASE = os.environ.get('SITE_BASE', 'http://127.0.0.1:8742').rstrip('/')
SEED = json.load(open(os.path.join(HERE, '..', 'site-src', 'seed.json')))
SHOTS = os.path.join(HERE, 'shots') + os.sep
os.makedirs(SHOTS, exist_ok=True)

fails = []


def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond:
        fails.append(name)


# имя: (ширина, высота, масштаб пикселей, телефон)
TV = {
    '4K 3840x2160': (3840, 2160, 1, False),
    'Full HD 1920x1080': (1920, 1080, 1, False),
    '4K-панель при 1920x1080 CSS (dpr 2)': (1920, 1080, 2, False),
    'QHD 2560x1440': (2560, 1440, 1, False),
    '1600x900': (1600, 900, 1, False),
    'Android TV 1440x810': (1440, 810, 1, False),
    'ноутбук 1366x768': (1366, 768, 1, False),
    '1280x720': (1280, 720, 1, False),
    'ТВ 960x540': (960, 540, 1, False),
    'портрет Full HD 1080x1920': (1080, 1920, 1, False),
    'портрет 4K 2160x3840': (2160, 3840, 1, False),
    'планшет 768x1024': (768, 1024, 1, False),
    'телефон 390x844': (390, 844, 2, True),
    'телефон 360x740': (360, 740, 2, True),
}
BIG = ['4K 3840x2160', 'Full HD 1920x1080', 'QHD 2560x1440', '1600x900', 'Android TV 1440x810', 'ноутбук 1366x768',
       'ТВ 960x540', 'портрет 4K 2160x3840', 'планшет 768x1024', 'телефон 390x844']

METRICS = """() => {
  const q = (s) => document.querySelector(s);
  const qa = (s) => [...document.querySelectorAll(s)];
  const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect();
    return { l: b.left, r: b.right, t: b.top + scrollY, b: b.bottom + scrollY, w: b.width, h: b.height }; };
  const cs = (e, p) => getComputedStyle(e)[p];
  const skip = (e) => e.closest('.trap, .skip, dialog:not([open]), [hidden], .contact-list, .amen');
  const outside = qa('body *').filter((e) => { if (skip(e)) return false; const b = e.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && (b.right > innerWidth + 1 || b.left < -1); })
    .slice(0, 6).map((e) => e.tagName + '.' + (typeof e.className === 'string' ? e.className : ''));
  const links = q('.links') && q('.links').offsetParent ? qa('.links a').map(box) : [];
  return {
    iw: innerWidth, ih: innerHeight, sw: document.documentElement.scrollWidth,
    root: parseFloat(cs(document.documentElement, 'fontSize')), body: parseFloat(cs(document.body, 'fontSize')),
    top: box(q('.top')), brand: box(q('.brand')), langTop: box(q('.top .lang')), rooms: box(q('.rooms')),
    hero: box(q('.hero')), book: box(q('.book')), media: box(q('.room-media')),
    links, amen: qa('.room .amen').length ? [...qa('.room .amen')[0].querySelectorAll('li')].map(box) : [],
    contactItems: qa('.contact-list > div').map(box), nfBox: box(q('.nf-box')), outside,
  };
}"""


def shoot(page, tag):
    png = page.screenshot()
    im = Image.open(io.BytesIO(png)).convert('RGB')
    if im.width > 1500:
        im = im.resize((1500, round(im.height * 1500 / im.width)), Image.LANCZOS)
    im.save(f'{SHOTS}tv-{tag}.jpg', quality=80)


def load(browser, view, profile='modern', js=True, path='/', data=None, tag=None):
    w, h, dpr, mobile = view
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=dpr, locale='ru-RU', timezone_id='Asia/Bishkek')
    if mobile and profile == 'modern':
        kw.update(is_mobile=True, has_touch=True)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'ERR_FAILED' not in m.text else None)
    if js:
        body = json.dumps(data or {'hotel': SEED['hotel'], 'room_types': SEED['room_types']})
        page.route('**/rest/v1/rpc/site_data', lambda rt: rt.fulfill(status=200, content_type='application/json', body=body))
    else:
        page.route('**/js/*', lambda rt: rt.abort())
    if profile != 'modern':
        def patch(rt, *_):
            resp = rt.fetch()
            rt.fulfill(response=resp, body=strip_css(resp.text(), profile))
        page.route('**/css/site.css*', patch)
    page.goto(BASE + path)
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(350)
    m = page.evaluate(METRICS)
    m['errors'] = errs
    if tag:
        shoot(page, tag)
    ctx.close()
    return m


def check_view(label, m, legacy=False):
    iw, root = m['iw'], m['root']
    scale = root / 16
    c = lambda cond, what, extra='': check(f'{label}: {what}', cond, extra)
    c(m['sw'] <= iw, 'нет горизонтальной прокрутки', f"scrollWidth {m['sw']} при ширине {iw}")
    c(not m['outside'], 'ничего не выходит за края экрана', str(m['outside']))
    c(not m['errors'], 'нет ошибок в консоли', str(m['errors'][:2]))
    # масштаб
    if iw >= 1600:
        c(abs(root - iw / 100) < 0.2, f'масштаб растёт с шириной (rem {root:.1f}px при {iw}px)')
    else:
        c(abs(root - 16) < 0.01, f'ниже 1600px размеры прежние (rem {root:.1f}px)')
    c(abs(m['body'] - 17 * scale) < 0.3, f'основной текст {m["body"]:.1f}px = 17px x {scale:.2f}')
    # ширина и центрирование содержимого
    gutter = (1.5 if iw > 760 else 1.25) * root
    want = min(73.75 * root, iw - 2 * gutter)
    r = m['rooms']
    c(abs(r['w'] - want) < 1.5, f'ширина содержимого {r["w"]:.0f}px (ожидалось {want:.0f})')
    c(abs(r['l'] - (iw - r['r'])) < 2, f'по центру: слева {r["l"]:.0f}px, справа {iw - r["r"]:.0f}px')
    # шапка выровнена по содержимому
    c(abs(m['brand']['l'] - (r['l'] - 0.25 * root)) < 2.5, f'логотип в шапке по левому краю содержимого ({m["brand"]["l"]:.0f} vs {r["l"]:.0f})')
    c(abs(m['langTop']['r'] - r['r']) < 2.5, f'переключатель языка по правому краю содержимого ({m["langTop"]["r"]:.0f} vs {r["r"]:.0f})')
    # картинка номера держит пропорции
    med = m['media']
    exp = 16 / 11 if iw > 760 else 16 / 9
    c(med['h'] > 10 and abs(med['w'] / med['h'] - exp) < 0.03, f'превью номера {med["w"]:.0f}x{med["h"]:.0f} (пропорции {exp:.2f})')
    # промежутки там, где раньше был gap у flex
    if m['links']:
        gaps = [b['l'] - a['r'] for a, b in zip(m['links'], m['links'][1:])]
        c(all(g >= 0.9 * 28 * scale for g in gaps), 'пункты меню не слиплись', str([round(g) for g in gaps]))
    am = [b for b in (m['amen'] or [])]
    same_row = [(a, b) for a, b in zip(am, am[1:]) if abs(a['t'] - b['t']) < 4]
    c(all(b['l'] - a['r'] >= 0.9 * 18 * scale for a, b in same_row), 'удобства номера не слиплись')
    # форма целиком на экране по ширине
    c(m['book']['l'] >= 0 and m['book']['r'] <= iw, 'форма заявки внутри экрана')
    # на телевизоре 16:9 первый экран занимает экран целиком
    if iw >= 1600 and abs(iw / m['ih'] - 16 / 9) < 0.02:
        c(0.9 * m['ih'] <= m['hero']['h'] <= 1.0 * m['ih'], f'первый экран = экран ({m["hero"]["h"]:.0f} из {m["ih"]}px)')


print('--- скрипты сайта: синтаксис для Chromium 64+')
res = subprocess.run(['node', os.path.join(HERE, 'acorn_check.mjs')], capture_output=True, text=True)
if res.returncode == 2:
    print('SKIP парсер acorn не найден, проверка синтаксиса пропущена')
else:
    for line in res.stdout.strip().splitlines():
        check(line.strip(), line.startswith('ES2018 ok'))

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    print('--- современный браузер, русская страница')
    for name, view in TV.items():
        m = load(browser, view, tag=f'modern-{view[0]}x{view[1]}' if name in BIG else None)
        check_view(name, m)

    print('--- современный браузер, английская страница')
    for name in ('4K 3840x2160', 'Full HD 1920x1080', 'телефон 390x844'):
        check_view('EN ' + name, load(browser, TV[name], path='/en/'))

    for profile, title in (('c79', 'Chromium 79-86 (LG webOS 6, часть Samsung)'), ('c70', 'Chromium 61-78 (Samsung Tizen 5, LG webOS 5)')):
        print(f'--- имитация {title}, без скрипта')
        for name in ('4K 3840x2160', 'Full HD 1920x1080', 'QHD 2560x1440', 'Android TV 1440x810', 'ноутбук 1366x768', 'ТВ 960x540',
                     'портрет Full HD 1080x1920', 'планшет 768x1024', 'телефон 390x844', 'телефон 360x740'):
            view = TV[name]
            tag = f'{profile}-{view[0]}x{view[1]}' if name in ('4K 3840x2160', 'Full HD 1920x1080', 'ТВ 960x540') else None
            check_view(f'{profile} {name}', load(browser, view, profile=profile, js=False, tag=tag), legacy=True)

    print('--- рамка фокуса: пульт и клавиатура видят, где фокус; после щелчка мышью рамка не рисуется')
    for profile in ('modern', 'c79'):
        ctx = browser.new_context(viewport={'width': 1920, 'height': 1080}, locale='ru-RU')
        page = ctx.new_page()
        body = json.dumps({'hotel': SEED['hotel'], 'room_types': SEED['room_types']})
        page.route('**/rest/v1/rpc/site_data', lambda rt: rt.fulfill(status=200, content_type='application/json', body=body))
        if profile != 'modern':
            def patch(rt, *_):
                resp = rt.fetch()
                rt.fulfill(response=resp, body=strip_css(resp.text(), profile))
            page.route('**/css/site.css*', patch)
        page.goto(BASE + '/')
        page.wait_for_load_state('networkidle')
        outline = "(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.tagName, s.outlineStyle, parseFloat(s.outlineWidth)]; })()"
        if profile == 'modern':
            # настоящий щелчок мыши, до любых нажатий клавиш (программный focus() после Tab браузер считает «с клавиатуры»)
            page.click('details.more > summary')
            st = page.evaluate(outline)
            check('modern: после щелчка мышью по «Почта и пожелания» рамки фокуса нет', st[0] == 'SUMMARY' and st[1] == 'none', str(st))
        for _ in range(80):
            page.keyboard.press('Tab')
            if page.evaluate("document.activeElement && document.activeElement.matches('button[data-room]')"):
                break
        st = page.evaluate(outline)
        check(f'{profile}: клавишей Tab у кнопки «Запросить» видна рамка фокуса', st[0] == 'BUTTON' and st[1] == 'solid' and st[2] >= 2, str(st))
        ctx.close()

    print('--- контакты отеля (раздел внизу) и страница 404')
    contacts = {'hotel': dict(SEED['hotel'], phone='+996 555 123 456', whatsapp='+996 555 123 456', email='reservation-desk@irbis.world',
                              address_ru='Бишкек, проспект Чуй, 123, второй этаж, офис 45', address_en='123 Chuy Ave, Bishkek',
                              map_url='https://maps.example.com/irbis', instagram_url='https://instagram.com/irbis.hotel'),
                'room_types': SEED['room_types']}
    for name in ('4K 3840x2160', 'Full HD 1920x1080', 'ноутбук 1366x768', 'планшет 768x1024', 'телефон 390x844', 'телефон 360x740'):
        m = load(browser, TV[name], data=contacts)
        items = m['contactItems']
        check(f'контакты {name}: пункты видны и внутри экрана', len(items) >= 4 and all(b['l'] >= -0.5 and b['r'] <= m['iw'] + 0.5 for b in items), str([(round(b['l']), round(b['r'])) for b in items]))
        check(f'контакты {name}: нет горизонтальной прокрутки', m['sw'] <= m['iw'], f"scrollWidth {m['sw']}")
    for name in ('4K 3840x2160', 'Full HD 1920x1080', 'телефон 390x844'):
        m = load(browser, TV[name], js=False, path='/404.html')
        box = m['nfBox']
        check(f'404 {name}: окно по центру, без прокрутки вбок', abs((box['l'] + box['r']) / 2 - m['iw'] / 2) < 2 and m['sw'] <= m['iw'], f"центр {(box['l'] + box['r']) / 2:.0f}, ширина {m['iw']}, scrollWidth {m['sw']}")
    browser.close()

print()
print('ИТОГ:', 'ВСЁ ПРОШЛО' if not fails else f'ПРОВАЛЕНО: {len(fails)}')
sys.exit(1 if fails else 0)
