// Отрисовка частей страницы из данных отеля. Чистые функции: те же самые работают
// при сборке (tools/build-site.mjs) и в браузере (обновление из базы после загрузки).
import { T } from './i18n.js';
import { CONFIG } from './config.js';

// ---------- безопасный HTML ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// Синтаксис здесь и в main.js сознательно «старый» (без ?. и ??, catch с переменной): встроенные браузеры телевизоров
// на Chromium 61-79 понимают модули, но не новые операторы, и иначе весь скрипт у них не запускается.
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s == null ? '' : s));
const frag = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(frag).join('') : v == null || v === false ? '' : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += frag(vals[i]) + strings[i + 1];
  return new Raw(out);
}
export const str = (r) => (r instanceof Raw ? r.s : String(r == null ? '' : r));

// короткий отпечаток строки: чтобы не перерисовывать то, что не изменилось
export function sig(s) {
  let h = 2166136261;
  const t = String(s);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// ---------- проверка и приведение данных из базы ----------
const s = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isHttps = (u) => /^https:\/\/[^\s"'<>]+$/i.test(u);
// фото: только https-адреса или пути на этом же сайте
const okPhoto = (u) => isHttps(u) || /^\/[A-Za-z0-9._~\-/%]+$/.test(u);

export function intlDigits(phone) {
  const d = String(phone == null ? '' : phone).replace(/\D/g, '');
  if (!d) return '';
  if (String(phone).trim().startsWith('+')) return d;
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0') && d.length >= 9) return CONFIG.DEFAULT_COUNTRY_CODE + d.slice(1);
  return d;
}

export function normalize(data) {
  const h = data && data.hotel && typeof data.hotel === 'object' ? data.hotel : {};
  const hotel = {
    name: s(h.name, 60) || 'Irbis',
    tagline_ru: s(h.tagline_ru, 200), tagline_en: s(h.tagline_en, 200),
    about_ru: s(h.about_ru, 3000), about_en: s(h.about_en, 3000),
    phone: s(h.phone, 40), whatsapp: s(h.whatsapp, 40), email: s(h.email, 120),
    address_ru: s(h.address_ru, 300), address_en: s(h.address_en, 300),
    map_url: isHttps(s(h.map_url, 500)) ? s(h.map_url, 500) : '',
    instagram_url: isHttps(s(h.instagram_url, 500)) ? s(h.instagram_url, 500) : '',
    check_in_time: /^\d{2}:\d{2}$/.test(s(h.check_in_time, 5)) ? s(h.check_in_time, 5) : '14:00',
    check_out_time: /^\d{2}:\d{2}$/.test(s(h.check_out_time, 5)) ? s(h.check_out_time, 5) : '12:00',
    currency: /^[A-Z]{3}$/.test(s(h.currency, 8)) ? s(h.currency, 8) : 'KGS',
  };
  const list = (v, n) => (Array.isArray(v) ? v.map((x) => s(x, 80)).filter(Boolean).slice(0, n) : []);
  const types = (Array.isArray(data && data.room_types) ? data.room_types : [])
    .map((row) => {
      const t = row && typeof row === 'object' ? row : {};
      return {
        code: /^[a-z0-9_]{1,40}$/.test(s(t.code, 40)) ? s(t.code, 40) : '',
        name_ru: s(t.name_ru, 80), name_en: s(t.name_en, 80),
        description_ru: s(t.description_ru, 1200), description_en: s(t.description_en, 1200),
        amenities_ru: list(t.amenities_ru, 30), amenities_en: list(t.amenities_en, 30),
        capacity: Number.isInteger(Number(t.capacity)) ? Math.min(12, Math.max(1, Number(t.capacity))) : 2,
        area_m2: Number(t.area_m2) > 0 ? Math.round(Number(t.area_m2) * 10) / 10 : null,
        base_price: Number(t.base_price) >= 0 ? Number(t.base_price) : 0,
        photos: Array.isArray(t.photos) ? t.photos.map((u) => s(u, 600)).filter(okPhoto).slice(0, 8) : [],
      };
    })
    .filter((t) => t.code && (t.name_ru || t.name_en));
  return { hotel, types };
}

// ---------- помощники ----------
const L = (lang) => T[lang] || T.ru;
const pick = (lang, ru, en) => (lang === 'en' ? en || ru : ru || en);
const tName = (lang, t) => pick(lang, t.name_ru, t.name_en);
const price = (lang, site, n) => { const t = L(lang); return t.money(n, site.hotel.currency, t.nf, t.cur); };
const paras = (text) => String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

export function hasContacts(hotel, lang = 'ru') {
  return !!(hotel.phone || hotel.whatsapp || hotel.email || pick(lang, hotel.address_ru, hotel.address_en) || hotel.map_url || hotel.instagram_url);
}
const telHref = (phone) => (intlDigits(phone) ? `tel:+${intlDigits(phone)}` : '');
const waHref = (phone) => (intlDigits(phone) ? `https://wa.me/${intlDigits(phone)}` : '');

// Логотип: полный (assets/logo.png) и знак — золотая буква B с барсом (assets/logo-mark.png).
// Файлы делает tools/make_logo_assets.py из tools/brand/irbis-logo.png.

// ---------- части страницы ----------
export function renderTop(lang, site) {
  const t = L(lang); const h = site.hotel;
  const tel = telHref(h.phone);
  return html`
    <a class="brand" href="${t.path}" aria-label="${h.name}"><img class="brand-mark" src="/assets/logo-mark.png" alt="" width="44" height="44" decoding="async"></a>
    <nav class="links" aria-label="${t.nav.label}">
      <a href="#rooms">${t.nav.rooms}</a>
      <a href="#how">${t.nav.how}</a>
      <a href="#about">${t.nav.about}</a>
      ${hasContacts(h, lang) ? html`<a href="#contacts">${t.nav.contacts}</a>` : ''}
    </nav>
    <div class="top-end">
      ${tel ? html`<a class="tel" href="${tel}">${h.phone}</a>` : ''}
      <a class="lang" href="${lang === 'en' ? '/' : '/en/'}" hreflang="${lang === 'en' ? 'ru' : 'en'}" lang="${lang === 'en' ? 'ru' : 'en'}" aria-label="${t.switchLabel}">${t.switchTo}</a>
    </div>`;
}

// Заголовок первого экрана — логотип; название отеля из базы остаётся его текстовым описанием (alt) для поиска и экранных дикторов.
export function renderName(lang, site) { return html`<img class="hero-logo" src="/assets/logo.png" alt="${site.hotel.name}" width="1280" height="534" decoding="async" fetchpriority="high">`; }

export function renderTagline(lang, site) {
  const tg = pick(lang, site.hotel.tagline_ru, site.hotel.tagline_en);
  return tg ? html`${tg}` : html``;
}

export function renderOptions(lang, site) {
  const t = L(lang);
  return html`<option value="">${t.form.roomAny}</option>${site.types.map((r) => html`<option value="${r.code}" data-name="${tName(lang, r)}">${tName(lang, r)}, ${t.rooms.from} ${price(lang, site, r.base_price)}</option>`)}`;
}

export function renderRooms(lang, site) {
  const t = L(lang);
  if (!site.types.length) return html`<p class="empty">${t.rooms.empty}</p>`;
  return html`${site.types.map((r, i) => {
    const name = tName(lang, r);
    const desc = pick(lang, r.description_ru, r.description_en);
    const am = lang === 'en' ? (r.amenities_en.length ? r.amenities_en : r.amenities_ru) : (r.amenities_ru.length ? r.amenities_ru : r.amenities_en);
    const facts = [t.rooms.upTo(r.capacity), r.area_m2 ? t.rooms.area(r.area_m2) : ''].filter(Boolean).join(', ');
    const ph = r.photos;
    return html`<article class="room" id="room-${r.code}">
      <div class="room-media">
        ${ph.length
          ? html`<button type="button" class="photo" data-photos="${JSON.stringify(ph)}" data-name="${name}" aria-label="${name}. ${t.rooms.photos(ph.length)}"><img src="${ph[0]}" alt="" width="640" height="440" loading="lazy" decoding="async">${ph.length > 1 ? html`<span class="count">${t.rooms.photos(ph.length)}</span>` : ''}</button>`
          : html`<div class="tile tile-${i % 6}" aria-hidden="true"></div>`}
      </div>
      <div class="room-body">
        <h3>${name}</h3>
        ${desc ? html`<p class="room-desc">${desc}</p>` : ''}
        <p class="room-facts">${facts}</p>
        ${am.length ? html`<ul class="amen">${am.map((a) => html`<li>${a}</li>`)}</ul>` : ''}
      </div>
      <div class="room-buy">
        <p class="price"><span class="from">${t.rooms.from}</span> <b>${price(lang, site, r.base_price)}</b> <span class="per">${t.rooms.perNight}</span></p>
        <button type="button" class="btn" data-room="${r.code}">${t.rooms.request}</button>
      </div>
    </article>`;
  })}`;
}

export function renderHow(lang, site) {
  const t = L(lang);
  return html`${t.how.steps.map((st, i) => html`<li><span class="n" aria-hidden="true">${i + 1}</span><div><h3>${st.t}</h3><p>${typeof st.d === 'function' ? st.d(site.hotel.check_in_time, site.hotel.check_out_time) : st.d}</p></div></li>`)}`;
}

export function renderAbout(lang, site) {
  const t = L(lang); const h = site.hotel;
  const text = paras(pick(lang, h.about_ru, h.about_en));
  return html`
    <div class="about-text">${text.map((p) => html`<p>${p}</p>`)}</div>
    <dl class="facts">
      <div><dt>${t.about.checkIn}</dt><dd>${t.about.checkInV(h.check_in_time)}</dd></div>
      <div><dt>${t.about.checkOut}</dt><dd>${t.about.checkOutV(h.check_out_time)}</dd></div>
    </dl>`;
}

// подпись для ссылки на Instagram: @имя, для прочих адресов — без https://
function igLabel(u) {
  try {
    const x = new URL(u);
    const host = x.hostname.replace(/^www\./, '');
    const seg = x.pathname.split('/').filter(Boolean)[0];
    return host === 'instagram.com' && seg ? `@${seg}` : host + x.pathname.replace(/\/$/, '');
  } catch (_) { return u; }
}

export function renderContacts(lang, site) {
  const t = L(lang); const h = site.hotel;
  if (!hasContacts(h, lang)) return html``;
  const addr = pick(lang, h.address_ru, h.address_en);
  const wa = waHref(h.whatsapp);
  const tel = telHref(h.phone);
  return html`<div class="wrap">
    <h2>${t.contacts.title}</h2>
    <dl class="contact-list">
      ${tel ? html`<div><dt>${t.contacts.phone}</dt><dd><a href="${tel}">${h.phone}</a></dd></div>` : ''}
      ${wa ? html`<div><dt>${t.contacts.whatsapp}</dt><dd><a href="${wa}" target="_blank" rel="noopener noreferrer">${h.whatsapp}</a></dd></div>` : ''}
      ${h.email ? html`<div><dt>${t.contacts.email}</dt><dd><a href="mailto:${h.email}">${h.email}</a></dd></div>` : ''}
      ${addr ? html`<div><dt>${t.contacts.address}</dt><dd>${addr}${h.map_url ? html`<br><a href="${h.map_url}" target="_blank" rel="noopener noreferrer">${t.contacts.map}</a>` : ''}</dd></div>` : ''}
      ${!addr && h.map_url ? html`<div><dt>${t.contacts.address}</dt><dd><a href="${h.map_url}" target="_blank" rel="noopener noreferrer">${t.contacts.map}</a></dd></div>` : ''}
      ${h.instagram_url ? html`<div><dt>${t.contacts.instagram}</dt><dd><a href="${h.instagram_url}" target="_blank" rel="noopener noreferrer">${igLabel(h.instagram_url)}</a></dd></div>` : ''}
    </dl>
  </div>`;
}

export function renderFooter(lang, site, year = new Date().getUTCFullYear()) {
  const t = L(lang);
  return html`<div class="wrap foot"><span>${t.footer.rights(year, site.hotel.name)}</span><a class="lang" href="${lang === 'en' ? '/' : '/en/'}" hreflang="${lang === 'en' ? 'ru' : 'en'}" lang="${lang === 'en' ? 'ru' : 'en'}">${lang === 'en' ? 'Русский' : 'English'}</a></div>`;
}

export function renderSticky(lang, site) {
  const t = L(lang);
  const tel = telHref(site.hotel.phone);
  return html`${tel ? html`<a class="btn ghost" href="${tel}">${t.sticky.call}</a>` : ''}<a class="btn" href="#book" data-act="book">${t.sticky.request}</a>`;
}

// какие части страницы обновляются из базы: имя -> функция
export const SLOTS = {
  top: renderTop, name: renderName, tagline: renderTagline, options: renderOptions, rooms: renderRooms,
  how: renderHow, about: renderAbout, contacts: renderContacts, footer: renderFooter, sticky: renderSticky,
};

// ---------- метаданные ----------
export function description(lang, site) {
  const t = L(lang);
  const base = paras(pick(lang, site.hotel.about_ru, site.hotel.about_en))[0] || pick(lang, site.hotel.tagline_ru, site.hotel.tagline_en) || t.meta.fallbackDesc(site.hotel.name);
  return base.length > 160 ? `${base.slice(0, 157).replace(/\s+\S*$/, '')}…` : base;
}

export function jsonLd(lang, site, origin) {
  const h = site.hotel;
  const prices = site.types.map((x) => x.base_price).filter((x) => x > 0);
  const addr = pick(lang, h.address_ru, h.address_en);
  const same = [h.instagram_url].filter(Boolean);
  const o = {
    '@context': 'https://schema.org', '@type': 'Hotel', name: h.name,
    description: description(lang, site), url: `${origin}${L(lang).path}`, inLanguage: lang,
    image: `${origin}/assets/og.jpg`, logo: `${origin}/assets/logo.png`,
    checkinTime: h.check_in_time, checkoutTime: h.check_out_time,
  };
  if (h.phone) o.telephone = `+${intlDigits(h.phone)}`;
  if (h.email) o.email = h.email;
  if (addr) o.address = { '@type': 'PostalAddress', streetAddress: addr };
  if (h.map_url) o.hasMap = h.map_url;
  if (same.length) o.sameAs = same;
  if (prices.length) o.priceRange = `${h.currency} ${Math.min(...prices)}–${Math.max(...prices)}`;
  return JSON.stringify(o).replace(/</g, '\\u003c');
}

// даты для сообщений на странице
export function formatRange(lang, a, b) {
  const t = L(lang);
  const d = (x) => new Date(`${x}T00:00:00Z`);
  const f = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  try { return f.formatRange(d(a), d(b)); } catch (_) { return `${a} — ${b}`; }
}
