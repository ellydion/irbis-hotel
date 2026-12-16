# Проверка сайта в браузере: данные из базы, форма заявки, просмотр фото, нижняя панель.
# База подменяется: запросы к site_data и submit_booking_request перехватываются.
# Запуск: python3 tests/site_flow.py   (сервер сайта на порту 8742)
import json, copy, datetime
from playwright.sync_api import sync_playwright

import os
BASE = os.environ.get('SITE_BASE', 'http://127.0.0.1:8742')
SHOTS = '/home/claude/work/irbis/tests/shots/'
SEED = json.load(open('/home/claude/work/irbis/site-src/seed.json'))
PNG = open('/home/claude/work/irbis/tests/sample-room.png', 'rb').read()
HOST = 'https://hzeewddslrwzzzcefiki.supabase.co'

fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond: fails.append(name)

def iso(offset):
    return (datetime.date.today() + datetime.timedelta(days=offset)).isoformat()

class Env:
    def __init__(self, pw, w=1280, h=860, mobile=False, lang='ru'):
        self.browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        kw = dict(viewport={'width': w, 'height': h}, locale='ru-RU' if lang == 'ru' else 'en-GB', timezone_id='Asia/Bishkek')
        if mobile: kw.update(device_scale_factor=2, is_mobile=True, has_touch=True)
        self.ctx = self.browser.new_context(**kw)
        self.page = self.ctx.new_page()
        self.errors = []
        self.page.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' else None)
        self.page.on('pageerror', lambda e: self.errors.append('PAGEERROR ' + str(e)))
        self.site = {'hotel': copy.deepcopy(SEED['hotel']), 'room_types': copy.deepcopy(SEED['room_types'])}
        self.site_mode = 'ok'          # ok | fail | slow
        self.submits = []
        self.submit_handler = lambda payload: (200, {'ok': True, 'id': 1})
        self.lang = lang
        self.page.route('**/rest/v1/rpc/site_data', self._site)
        self.page.route('**/rest/v1/rpc/submit_booking_request', self._submit)
        self.page.route(HOST + '/storage/**', lambda r: r.fulfill(status=200, content_type='image/png', body=PNG))

    def _site(self, route):
        if self.site_mode == 'fail': return route.abort()
        route.fulfill(status=200, content_type='application/json', body=json.dumps(self.site))
    def _submit(self, route):
        payload = json.loads(route.request.post_data or '{}')
        self.submits.append(payload)
        h = self.submit_handler(payload)
        if h == 'abort': return route.abort()
        status, body = h
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body))

    def open(self):
        self.page.goto(BASE + ('/' if self.lang == 'ru' else '/en/'))
        self.page.wait_for_load_state('networkidle')
        self.page.wait_for_timeout(300)

    def js_errors(self):
        return [e for e in self.errors if 'accounts.google' not in e]
    def close(self): self.browser.close()

def fill_valid(p, ci=10, nights=3, room='', adults='2', children='0'):
    p.fill('input[name=ci]', iso(ci)); p.dispatch_event('input[name=ci]', 'change')
    p.fill('input[name=co]', iso(ci + nights))
    p.select_option('select[name=adults]', adults); p.select_option('select[name=children]', children)
    if room: p.select_option('select[name=room]', room)
    p.fill('input[name=name]', 'Айжан Асанова'); p.fill('input[name=phone]', '+996 555 123 456')

with sync_playwright() as pw:
    # ---------- 1. данные из базы ----------
    print('--- данные из базы')
    e = Env(pw)
    e.site['hotel'].update(phone='0555 123 456', whatsapp='+996 555 123 456', email='hello@irbis.world',
                           address_ru='г. Бишкек, ул. Примерная, 1', address_en='1 Example St, Bishkek',
                           map_url='https://maps.example.com/irbis', instagram_url='https://www.instagram.com/irbis.hotel/')
    e.site['room_types'][1]['base_price'] = '6500'
    e.site['room_types'][1]['photos'] = [f'{HOST}/storage/v1/object/public/media/types/lux/p{i}.png' for i in (1, 2, 3)]
    e.site['room_types'][0]['name_ru'] = 'Стандарт <b>&"\''
    e.open(); p = e.page
    check('контакты показаны', p.is_visible('#contacts'))
    check('в меню появились «Контакты»', p.locator('nav.links a[href="#contacts"]').count() == 1)
    check('телефон в шапке со ссылкой tel:', p.get_attribute('.top-end a.tel', 'href') == 'tel:+996555123456', p.get_attribute('.top-end a.tel', 'href'))
    check('WhatsApp-ссылка', p.get_attribute('#contacts a[href^="https://wa.me"]', 'href') == 'https://wa.me/996555123456')
    check('почта-ссылка', p.get_attribute('#contacts a[href^="mailto:"]', 'href') == 'mailto:hello@irbis.world')
    check('карта открывается в новой вкладке безопасно', p.get_attribute('#contacts a[href^="https://maps"]', 'rel') == 'noopener noreferrer')
    check('Instagram показан как @имя', '@irbis.hotel' in p.inner_text('#contacts'), p.inner_text('#contacts'))
    check('нижняя панель получила кнопку «Позвонить»', p.locator('#sticky a[href^="tel:"]').count() == 1)
    check('цена Люкса обновилась', '6 500' in p.inner_text('#room-lux').replace(' ', ' ').replace(' ', ' '), p.inner_text('#room-lux'))
    check('в списке номеров формы тоже', '6 500' in p.inner_text('select[name=room]').replace(' ', ' ').replace(' ', ' '))
    check('HTML из названия не исполняется', p.locator('#room-standard h3 b').count() == 0 and '<b>' in p.inner_text('#room-standard h3'), p.inner_html('#room-standard h3'))
    ld = json.loads(p.inner_text('#ld')) if False else json.loads(p.evaluate("document.getElementById('ld').textContent"))
    check('JSON-LD обновился (телефон, адрес)', ld.get('telephone') == '+996555123456' and ld.get('address', {}).get('streetAddress', '').startswith('г. Бишкек'), str(ld))
    check('без ошибок JS', not e.js_errors(), str(e.js_errors()))
    p.screenshot(path=SHOTS + 'site-contacts-d.png', full_page=True)
    e.site['hotel']['name'] = 'Irbis Mountain Hotel'
    e.open()
    check('название отеля обновилось в заголовке (alt логотипа)', p.get_attribute('#h1 img.hero-logo', 'alt') == 'Irbis Mountain Hotel', p.inner_html('#h1'))
    check('логотип остаётся в заголовке один', p.locator('#h1 img.hero-logo').count() == 1)
    check('длинное название не ломает ширину', p.evaluate('document.documentElement.scrollWidth') <= 1280)
    p.screenshot(path=SHOTS + 'site-longname-d.png')

    # ---------- 2. просмотр фото ----------
    print('--- просмотр фото')
    btn = p.locator('#room-lux .photo')
    check('у Люкса есть фото-кнопка', btn.count() == 1)
    check('счётчик фото на кнопке', 'Фото: 3' in btn.inner_text())
    btn.click()
    p.wait_for_timeout(200)
    check('окно просмотра открыто', p.evaluate("document.getElementById('lightbox').open"))
    check('счётчик «1 из 3»', p.inner_text('.lb-count') == '1 из 3', p.inner_text('.lb-count'))
    check('заголовок окна', p.inner_text('.lb-title') == 'Люкс')
    p.click('[data-lb=next]'); check('следующее фото', p.inner_text('.lb-count') == '2 из 3')
    p.keyboard.press('ArrowRight'); check('стрелка вправо', p.inner_text('.lb-count') == '3 из 3')
    p.keyboard.press('ArrowRight'); check('по кругу на первое', p.inner_text('.lb-count') == '1 из 3')
    p.keyboard.press('ArrowLeft'); check('стрелка влево', p.inner_text('.lb-count') == '3 из 3')
    check('прокрутка страницы заблокирована', p.evaluate("document.documentElement.classList.contains('lb-open')"))
    p.screenshot(path=SHOTS + 'site-lightbox-d.png')
    p.keyboard.press('Escape'); p.wait_for_timeout(150)
    check('Esc закрывает', not p.evaluate("document.getElementById('lightbox').open"))
    check('фокус вернулся на фото', p.evaluate("document.activeElement && document.activeElement.classList.contains('photo')"))
    check('блокировка прокрутки снята', not p.evaluate("document.documentElement.classList.contains('lb-open')"))
    btn.click(); p.wait_for_timeout(100)
    p.mouse.click(8, 450); p.wait_for_timeout(150)
    check('клик по тёмному полю закрывает', not p.evaluate("document.getElementById('lightbox').open"))
    e.close()

    # ---------- 3. без связи с базой ----------
    print('--- нет связи с базой')
    e = Env(pw); e.site_mode = 'fail'; e.open(); p = e.page
    check('остаются собранные при публикации номера', p.locator('.room').count() == 4)
    check('контакты скрыты, пока не заполнены', not p.is_visible('#contacts') and p.locator('nav.links a[href="#contacts"]').count() == 0)
    check('нет ошибок JS (кроме сетевой)', not [x for x in e.js_errors() if 'ERR_FAILED' not in x and 'Failed to load resource' not in x], str(e.js_errors()))
    e.close()

    # ---------- 4. форма ----------
    print('--- форма заявки')
    e = Env(pw); e.open(); p = e.page
    p.click('button[type=submit]')
    errs = p.eval_on_selector_all('.fe', 'els => els.filter(e => e.textContent).map(e => e.dataset.for)')
    check('пустая форма: ошибки по датам, имени и телефону', set(errs) >= {'ci', 'co', 'name', 'phone'}, str(errs))
    check('общая подсказка', 'красным' in p.inner_text('#req-err'))
    check('фокус на первом ошибочном поле', p.evaluate("document.activeElement.name") == 'ci')
    check('ошибка связана с полем (aria-invalid)', p.get_attribute('input[name=name]', 'aria-invalid') == 'true')
    check('запрос не отправлен', len(e.submits) == 0)
    p.fill('input[name=name]', 'А'); check('ошибка очищается при вводе', p.get_attribute('input[name=name]', 'aria-invalid') is None)
    p.fill('input[name=ci]', iso(10)); p.dispatch_event('input[name=ci]', 'change')
    check('выезд подставился на следующий день', p.input_value('input[name=co]') == iso(11), p.input_value('input[name=co]'))
    p.fill('input[name=co]', iso(5)); p.fill('input[name=name]', 'Ай'); p.fill('input[name=phone]', '12')
    check('блок с почтой свёрнут', not p.evaluate("document.querySelector('details.more').open"))
    p.click('details.more summary')
    p.fill('input[name=email]', 'bad')
    p.click('button[type=submit]')
    errs = p.eval_on_selector_all('.fe', 'els => els.filter(e => e.textContent).map(e => e.dataset.for)')
    check('выезд раньше заезда, короткий телефон, плохая почта', set(errs) >= {'co', 'phone', 'email'}, str(errs))
    p.fill('input[name=co]', iso(80)); p.fill('input[name=phone]', '555123'); p.fill('input[name=email]', '')
    p.click('button[type=submit]')
    check('больше 60 ночей — ошибка', 'не больше 60' in p.inner_text('.fe[data-for=co]'), p.inner_text('.fe[data-for=co]'))
    p.fill('input[name=ci]', iso(-3)); p.fill('input[name=co]', iso(-1)); p.click('button[type=submit]')
    check('заезд в прошлом — ошибка', 'прошла' in p.inner_text('.fe[data-for=ci]'), p.inner_text('.fe[data-for=ci]'))
    p.fill('input[name=ci]', iso(900)); p.fill('input[name=co]', iso(902)); p.click('button[type=submit]')
    check('слишком далеко вперёд — ошибка', 'далеко' in p.inner_text('.fe[data-for=ci]'), p.inner_text('.fe[data-for=ci]'))
    check('запросов по-прежнему нет', len(e.submits) == 0)
    p.screenshot(path=SHOTS + 'site-form-errors-d.png')

    # успешная отправка
    print('--- отправка заявки')
    fill_valid(p, ci=10, nights=3, room='lux', adults='2', children='1')
    p.fill('textarea[name=comment]', 'Поздний заезд')
    p.fill('input[name=email]', 'Ayzhan@Example.com')
    p.click('button[type=submit]'); p.wait_for_selector('#req-done:not([hidden])')
    sub = e.submits[-1]
    check('отправлена одна заявка', len(e.submits) == 1)
    check('имя, телефон', sub['p_name'] == 'Айжан Асанова' and sub['p_phone'] == '+996 555 123 456', str(sub))
    check('даты', sub['p_check_in'] == iso(10) and sub['p_check_out'] == iso(13))
    check('гости и номер', sub['p_adults'] == 2 and sub['p_children'] == 1 and sub['p_room_type'] == 'lux')
    check('почта, комментарий, язык', sub['p_email'] == 'Ayzhan@Example.com' and sub['p_comment'] == 'Поздний заезд' and sub['p_lang'] == 'ru')
    check('ловушка пуста', sub['p_hp'] == '')
    txt = p.inner_text('#req-done')
    check('подтверждение: даты, ночи, гости, номер', '3 ночи' in txt and '2 взрослых, 1 ребёнок' in txt and 'Люкс' in txt, txt)
    check('подтверждение с номером телефона', '+996 555 123 456' in txt)
    check('форма скрыта', not p.is_visible('#req'))
    check('фокус на подтверждении', p.evaluate("document.activeElement.id") == 'req-done')
    p.screenshot(path=SHOTS + 'site-done-d.png')
    p.click('[data-act=again]')
    check('форма вернулась', p.is_visible('#req') and not p.is_visible('#req-done'))
    check('даты очищены, имя и телефон остались', p.input_value('input[name=ci]') == '' and p.input_value('input[name=name]') == 'Айжан Асанова' and p.input_value('input[name=phone]') == '+996 555 123 456')
    check('кнопка снова доступна', p.get_attribute('button[type=submit]', 'aria-busy') == 'false' and p.inner_text('button[type=submit]') == 'Отправить заявку')

    # ошибки сервера
    print('--- ответы сервера')
    def server_says(msg, status=400):
        e.submit_handler = lambda payload: (status, {'code': 'P0001', 'details': None, 'hint': None, 'message': msg})
    fill_valid(p, ci=20, nights=2)
    server_says('rate_limited'); p.click('button[type=submit]'); p.wait_for_selector('#req-err:not(:empty)')
    check('слишком много заявок', 'Слишком много' in p.inner_text('#req-err'), p.inner_text('#req-err'))
    check('форма осталась', p.is_visible('#req'))
    server_says('invalid_phone'); p.click('button[type=submit]'); p.wait_for_selector('.fe[data-for=phone]:not(:empty)')
    check('ошибка телефона от сервера', 'Введите телефон' in p.inner_text('.fe[data-for=phone]'))
    server_says('invalid_dates'); p.click('button[type=submit]'); p.wait_for_selector('.fe[data-for=co]:not(:empty)')
    check('ошибка дат от сервера', 'Выберите даты' in p.inner_text('.fe[data-for=co]'))
    server_says('something_else', 500); p.click('button[type=submit]'); p.locator('#req-err', has_text='Не удалось').wait_for()
    check('прочие ошибки: общий текст', 'Не удалось' in p.inner_text('#req-err'))
    e.submit_handler = lambda payload: 'abort'; p.click('button[type=submit]'); p.locator('#req-err', has_text='Нет связи').wait_for()
    check('нет связи: понятное сообщение', 'Нет связи' in p.inner_text('#req-err'))
    check('кнопка снова доступна после ошибок', p.get_attribute('button[type=submit]', 'aria-busy') == 'false')
    check('данные в форме сохранились', p.input_value('input[name=name]') == 'Айжан Асанова' and p.input_value('input[name=ci]') == iso(20))

    # защита от двойной отправки
    def slow(payload):
        import time; time.sleep(0.4); return (200, {'ok': True, 'id': 2})
    e.submit_handler = slow
    n0 = len(e.submits)
    p.dblclick('button[type=submit]')
    p.wait_for_selector('#req-done:not([hidden])')
    check('двойной клик даёт одну заявку', len(e.submits) - n0 == 1, str(len(e.submits) - n0))
    p.click('[data-act=again]')
    fill_valid(p, ci=25, nights=2)
    n0 = len(e.submits)
    p.evaluate("(() => { const f = document.querySelector('#req'); f.requestSubmit(); f.requestSubmit(); f.requestSubmit(); })()")
    p.wait_for_selector('#req-done:not([hidden])')
    check('три отправки подряд дают одну заявку', len(e.submits) - n0 == 1, str(len(e.submits) - n0))

    # ловушка для ботов
    p.click('[data-act=again]')
    fill_valid(p, ci=30, nights=1)
    check('ловушка не видна и не в порядке Tab', p.evaluate("(() => { const i = document.querySelector('input[name=hp_note]'); const r = i.getBoundingClientRect(); return i.tabIndex === -1 && r.right < 0; })()"))
    p.evaluate("document.querySelector('input[name=hp_note]').value = 'spam'")
    e.submit_handler = lambda payload: (200, {'ok': True})
    p.click('button[type=submit]'); p.wait_for_selector('#req-done:not([hidden])')
    check('значение ловушки уходит на сервер', e.submits[-1]['p_hp'] == 'spam')
    real = [x for x in e.js_errors() if not x.startswith('Failed to load resource')]   # остальное — намеренно вызванные ответы 400/500
    check('без ошибок JS (кроме намеренных ответов 400/500)', not real, str(real))

    # кнопка «Запросить»
    print('--- кнопка «Запросить»')
    p.click('[data-act=again]')
    p.locator('#room-lux [data-room]').scroll_into_view_if_needed()
    p.click('#room-family_lux [data-room]'); p.wait_for_timeout(700)
    check('номер выбран в форме', p.input_value('select[name=room]') == 'family_lux', p.input_value('select[name=room]'))
    check('форма в поле зрения', p.evaluate("(() => { const r = document.getElementById('book').getBoundingClientRect(); return r.top >= -5 && r.top < 200; })()"))
    e.close()

    # ---------- 5. телефон: нижняя панель и переполнение ----------
    print('--- телефон')
    e = Env(pw, 390, 800, True); e.open(); p = e.page
    cls = lambda: p.get_attribute('#sticky', 'class')
    check('вверху страницы форма видна — панель скрыта', 'on' not in (cls() or ''), cls())
    p.evaluate("document.getElementById('rooms').scrollIntoView()"); p.wait_for_timeout(400)
    check('ниже формы панель появилась', 'on' in (cls() or ''), cls())
    p.screenshot(path=SHOTS + 'site-sticky-m.png')
    p.click('#sticky [data-act=book]'); p.wait_for_timeout(900)
    check('кнопка панели ведёт к форме', p.evaluate("document.getElementById('book').getBoundingClientRect().top < 120"))
    check('при виде формы панель скрыта', 'on' not in (p.get_attribute('#sticky', 'class') or ''))
    check('нет ошибок JS', not e.js_errors(), str(e.js_errors()))
    e.close()
    for w in (320, 360, 390, 430, 600, 768, 900, 1024, 1280, 1600, 1920):
        e = Env(pw, w, 900, w < 700); e.site_mode = 'fail'; e.open(); p = e.page
        sw = p.evaluate('document.documentElement.scrollWidth')
        check(f'ширина {w}: нет горизонтальной прокрутки', sw <= w, str(sw))
        e.close()

print('\nИТОГ:', 'ВСЁ ПРОШЛО' if not fails else f'ПРОВАЛЕНО {len(fails)}: {fails}')
