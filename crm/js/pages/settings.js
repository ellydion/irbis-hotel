// Настройки отеля: данные для сайта, время заезда и выезда, валюта, часовой пояс, бонусная программа.
import { S, applySettings } from '../state.js';
import { html, setHtml, on, $, parseNum } from '../util.js';
import { spinner, errorState, busy, toast } from '../ui.js';
import { errText } from '../api.js';
import { CONFIG } from '../config.js';

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ZONES = ['Asia/Bishkek', 'Asia/Almaty', 'Asia/Tashkent', 'Asia/Dushanbe', 'Asia/Tbilisi', 'Europe/Moscow', 'Europe/Istanbul', 'Asia/Dubai', 'UTC'];
const CURRENCIES = [['KGS', 'Сом (KGS)'], ['KZT', 'Тенге (KZT)'], ['UZS', 'Сум (UZS)'], ['RUB', 'Рубль (RUB)'], ['USD', 'Доллар (USD)'], ['EUR', 'Евро (EUR)']];
const validZone = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
const isUrl = (u) => { try { return ['https:', 'http:'].includes(new URL(u).protocol); } catch { return false; } };

export default async function mount(ctx) {
  const root = ctx.root;
  let cfg = null;

  function render() {
    const c = cfg;
    setHtml(root, html`
      <form id="setf" novalidate class="stack">
        <section class="panel"><div class="panel-h"><h2>Для сайта</h2></div><div class="panel-b">
          <p class="mut" style="margin-top:0;font-size:13.5px">Эти данные показываются гостям на сайте. Пустые поля на сайте скрываются.</p>
          <div class="row2 stack-m">
            <label class="field"><span>Название отеля</span><input class="input" name="name" value="${c.name}" maxlength="60" required></label>
            <label class="field"><span>Телефон</span><input class="input" name="phone" inputmode="tel" value="${c.phone}" placeholder="+996 …"></label>
          </div>
          <div class="row2 stack-m">
            <label class="field"><span>WhatsApp (номер)</span><input class="input" name="whatsapp" inputmode="tel" value="${c.whatsapp}" placeholder="996…"></label>
            <label class="field"><span>Почта</span><input class="input" name="email" type="email" value="${c.email}"></label>
          </div>
          <div class="row2 stack-m">
            <label class="field"><span>Слоган (русский)</span><input class="input" name="tagline_ru" value="${c.tagline_ru}" maxlength="140"></label>
            <label class="field"><span>Слоган (English)</span><input class="input" name="tagline_en" value="${c.tagline_en}" maxlength="140"></label>
          </div>
          <div class="row2 stack-m">
            <label class="field"><span>Об отеле (русский)</span><textarea class="input" name="about_ru" rows="5" maxlength="2000">${c.about_ru}</textarea></label>
            <label class="field"><span>Об отеле (English)</span><textarea class="input" name="about_en" rows="5" maxlength="2000">${c.about_en}</textarea></label>
          </div>
          <div class="row2 stack-m">
            <label class="field"><span>Адрес (русский)</span><input class="input" name="address_ru" value="${c.address_ru}" maxlength="200"></label>
            <label class="field"><span>Адрес (English)</span><input class="input" name="address_en" value="${c.address_en}" maxlength="200"></label>
          </div>
          <div class="row2 stack-m">
            <label class="field"><span>Ссылка на карту</span><input class="input" name="map_url" inputmode="url" value="${c.map_url}" placeholder="https://maps.app.goo.gl/…"></label>
            <label class="field"><span>Instagram</span><input class="input" name="instagram_url" inputmode="url" value="${c.instagram_url}" placeholder="https://instagram.com/…"></label>
          </div>
        </div></section>

        <section class="panel"><div class="panel-h"><h2>Работа отеля</h2></div><div class="panel-b">
          <div class="row4">
            <label class="field"><span>Заезд с</span><input class="input" name="check_in_time" value="${c.check_in_time}" inputmode="numeric" placeholder="14:00"></label>
            <label class="field"><span>Выезд до</span><input class="input" name="check_out_time" value="${c.check_out_time}" inputmode="numeric" placeholder="12:00"></label>
            <label class="field"><span>Валюта</span><select class="input" name="currency">${CURRENCIES.map(([v, l]) => html`<option value="${v}" ${v === c.currency ? 'selected' : ''}>${l}</option>`)}${CURRENCIES.some(([v]) => v === c.currency) ? '' : html`<option value="${c.currency}" selected>${c.currency}</option>`}</select></label>
            <label class="field"><span>Часовой пояс</span><input class="input" name="timezone" list="zones" value="${c.timezone}" autocomplete="off"><datalist id="zones">${ZONES.map((z) => html`<option value="${z}"></option>`)}</datalist></label>
          </div>
          <p class="mut" style="margin:0;font-size:13px">Часовой пояс определяет, когда для CRM заканчивается «сегодня»: от него зависят заезды, выезды и отчёты по дням.</p>
        </div></section>

        <section class="panel"><div class="panel-h"><h2>Бонусы гостям</h2></div><div class="panel-b">
          <label class="check"><input type="checkbox" name="loyalty_enabled" ${c.loyalty_enabled ? 'checked' : ''}><span>Начислять бонусы за оплаченное проживание</span></label>
          <label class="field" style="max-width:240px;margin-top:8px"><span>Процент от оплаты деньгами</span><input class="input" name="loyalty_percent" inputmode="decimal" value="${String(c.loyalty_percent).replace('.', ',')}"><span class="hint">Начисляется при выезде. 1 бонус = 1 ${S.settings?.currency === 'KGS' ? 'сому' : 'денежной единице'}. Бонусами можно оплатить часть следующего проживания.</span></label>
        </div></section>

        <p class="form-err" id="set-err" role="alert"></p>
        <div class="actions" style="margin-top:0"><button class="btn btn-primary" type="submit">Сохранить настройки</button></div>
      </form>

      <section class="panel" style="margin-top:14px"><div class="panel-h"><h2>Подключение</h2></div><div class="panel-b">
        <dl class="kv">
          <dt>Вы вошли как</dt><dd>${S.staff.full_name} (${S.staff.email})</dd>
          <dt>Версия CRM</dt><dd>${CONFIG.APP_VERSION}${S.demo ? ' · демо-режим' : ''}</dd>
          <dt>Сервер</dt><dd>${S.demo ? 'встроенная демонстрация, данные не сохраняются' : new URL(CONFIG.SUPABASE_URL).host}</dd>
          <dt>Состояние</dt><dd id="diag">не проверялось</dd>
        </dl>
        <div class="actions" style="justify-content:flex-start"><button type="button" class="btn btn-sm" data-act="diag">Проверить связь</button></div>
      </div></section>`);
  }

  function readForm(f) {
    const v = (n) => f[n].value.trim();
    const percent = parseNum(f.loyalty_percent.value);
    const errs = [];
    if (!v('name')) errs.push(['name', 'Укажите название отеля.']);
    if (v('email') && !EMAIL_RE.test(v('email'))) errs.push(['email', 'Проверьте почту.']);
    for (const n of ['map_url', 'instagram_url']) if (v(n) && !isUrl(v(n))) errs.push([n, 'Ссылка должна начинаться с https://']);
    for (const n of ['check_in_time', 'check_out_time']) if (!TIME_RE.test(v(n))) errs.push([n, 'Время вводится как 14:00.']);
    if (!validZone(v('timezone'))) errs.push(['timezone', 'Такого часового пояса нет. Пример: Asia/Bishkek.']);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) errs.push(['loyalty_percent', 'Процент бонусов — число от 0 до 100.']);
    const row = {
      name: v('name'), phone: v('phone'), whatsapp: v('whatsapp'), email: v('email'), tagline_ru: v('tagline_ru'), tagline_en: v('tagline_en'),
      about_ru: v('about_ru'), about_en: v('about_en'), address_ru: v('address_ru'), address_en: v('address_en'), map_url: v('map_url'), instagram_url: v('instagram_url'),
      check_in_time: v('check_in_time'), check_out_time: v('check_out_time'), currency: f.currency.value, timezone: v('timezone'),
      loyalty_enabled: f.loyalty_enabled.checked, loyalty_percent: Math.round(percent * 100) / 100,
    };
    return { row, errs };
  }

  on(root, 'submit', '#setf', async (e, f) => {
    e.preventDefault();
    const err = $('#set-err', root);
    err.textContent = '';
    f.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
    const { row, errs } = readForm(f);
    if (errs.length) {
      err.textContent = errs[0][1];
      f[errs[0][0]].setAttribute('aria-invalid', 'true');
      f[errs[0][0]].focus();
      return;
    }
    await busy(f.querySelector('[type=submit]'), async () => {
      try {
        const out = await S.api.from('hotel_settings').update(row).eq('id', 1);
        if (!out.length) throw new Error('Нет прав на изменение настроек');
        cfg = out[0];
        applySettings(cfg);
        toast('Настройки сохранены. Сайт обновится в течение минуты.');
        render();
      } catch (x) { err.textContent = errText(x); }
    });
  });

  on(root, 'click', '[data-act="diag"]', async (e, el) => {
    const box = $('#diag', root);
    box.textContent = 'проверяю…';
    const t0 = performance.now();
    await busy(el, async () => {
      try {
        await S.api.rpc('site_data');
        box.textContent = `связь есть, ответ за ${Math.round(performance.now() - t0)} мс`;
        box.style.color = 'var(--ok)';
      } catch (x) { box.textContent = errText(x); box.style.color = 'var(--bad)'; }
    });
  });

  setHtml(root, spinner());
  try {
    const rows = await S.api.from('hotel_settings').select('*').eq('id', 1).limit(1);
    if (!ctx.alive()) return;
    if (!rows.length) throw new Error('Настройки отеля не найдены');
    cfg = rows[0];
    render();
  } catch (e) {
    if (!ctx.alive()) return;
    setHtml(root, errorState(e));
    root.querySelector('[data-retry]')?.addEventListener('click', () => ctx.navigate('settings'));
  }
}
