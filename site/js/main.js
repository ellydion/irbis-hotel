// Сайт отеля: обновление данных из базы, форма заявки, просмотр фото, нижняя панель на телефоне.
import { CONFIG } from './config.js';
import { T } from './i18n.js';
import { SLOTS, normalize, html, str, sig, formatRange, jsonLd } from './render.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const scriptEl = $('script[data-lang]');
const LANG = scriptEl && scriptEl.dataset.lang === 'en' ? 'en' : 'ru';
const t = T[LANG];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(pointer: fine)').matches;

// ---------- обращение к базе ----------
function headers() {
  const h = { apikey: CONFIG.SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (CONFIG.SUPABASE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${CONFIG.SUPABASE_KEY}`;
  return h;
}
async function rpc(name, args, timeoutMs) {
  // AbortController есть с Chromium 66; в более старых браузерах телевизоров запрос идёт без принудительного обрыва по времени
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, timeoutMs);
  try {
    const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: headers(), body: JSON.stringify(args), signal: ctl ? ctl.signal : undefined, cache: 'no-store',
    });
    let body = null;
    try { body = await res.json(); } catch (_) { /* пустой ответ */ }
    return { ok: res.ok, status: res.status, body };
  } finally { clearTimeout(timer); }
}

// ---------- свежие данные отеля ----------
function paint(site) {
  for (const el of $$('[data-slot]')) {
    const render = SLOTS[el.dataset.slot];
    if (!render) continue;
    const out = str(render(LANG, site));
    const s = sig(out);
    if (el.dataset.sig === s) continue;
    if (el.dataset.slot === 'options') {
      const keep = el.value;
      el.innerHTML = out;
      el.value = [...el.options].some((o) => o.value === keep) ? keep : '';
    } else {
      el.innerHTML = out;
    }
    if (el.dataset.slot === 'contacts') el.hidden = !out;
    el.dataset.sig = s;
  }
  const ld = $('#ld');
  if (ld) {
    try { ld.textContent = jsonLd(LANG, site, new URL(JSON.parse(ld.textContent).url).origin); } catch (_) { /* оставляем как есть */ }
  }
}
async function hydrate() {
  try {
    const r = await rpc('site_data', {}, 8000);
    if (!r.ok || !r.body || typeof r.body !== 'object') return;
    const site = normalize(r.body);
    if (!site.types.length && !r.body.room_types) return;
    paint(site);
  } catch (_) { /* без связи остаётся то, что собрано при публикации */ }
}

// ---------- даты ----------
const pad = (n) => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (iso, k) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);

// ---------- форма заявки ----------
const form = $('#req');
const done = $('#req-done');
const errBox = $('#req-err');
const submitBtn = form ? $('button[type=submit]', form) : null;
const F = (name) => form.elements[name];
let busy = false;

function bookScroll(opts = {}) {
  const book = $('#book');
  if (!book) return;
  if (opts.room && F('room')) {
    const has = [...F('room').options].some((o) => o.value === opts.room);
    F('room').value = has ? opts.room : '';
  }
  if (form.hidden) resetForNext();
  book.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  if (finePointer) setTimeout(() => (isIso(F('ci').value) ? F('name') : F('ci')).focus({ preventScroll: true }), reduceMotion ? 0 : 450);
}

function initForm() {
  const today = localToday();
  F('ci').min = today; F('ci').max = addDays(today, 730);
  F('co').min = addDays(today, 1);
  $$('.fe[data-for]', form).forEach((fe) => {
    fe.id = `fe-${fe.dataset.for}`;
    const field = F(fe.dataset.for);
    if (field) field.setAttribute('aria-describedby', fe.id);
  });
  F('ci').addEventListener('change', () => {
    const ci = F('ci').value;
    if (!isIso(ci)) return;
    F('co').min = addDays(ci, 1);
    F('co').max = addDays(ci, 60);
    const co = F('co').value;
    if (!isIso(co) || diffDays(ci, co) < 1) F('co').value = addDays(ci, 1);
    clearField('co');
  });
  form.addEventListener('input', (ev) => { if (ev.target && ev.target.name) clearField(ev.target.name); });
  form.addEventListener('change', (ev) => { if (ev.target && ev.target.name) clearField(ev.target.name); });
  form.addEventListener('submit', onSubmit);
  done.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-act="again"]')) { resetForNext(); if (finePointer) F('ci').focus(); }
  });
}

function clearField(name) {
  const f = F(name);
  if (f && f.removeAttribute) f.removeAttribute('aria-invalid');
  const fe = $(`.fe[data-for="${name}"]`, form);
  if (fe) fe.textContent = '';
  if (!$('[aria-invalid="true"]', form)) errBox.textContent = '';
}
function clearAll() {
  errBox.textContent = '';
  $$('[aria-invalid]', form).forEach((el) => el.removeAttribute('aria-invalid'));
  $$('.fe', form).forEach((fe) => { fe.textContent = ''; });
}
function showErrors(errs) {
  const names = Object.keys(errs);
  for (const name of names) {
    const f = F(name);
    if (f) f.setAttribute('aria-invalid', 'true');
    const fe = $(`.fe[data-for="${name}"]`, form);
    if (fe) fe.textContent = errs[name];
    if (name === 'email' || name === 'comment') $('details.more', form).open = true;
  }
  errBox.textContent = t.err.fix;
  const order = ['ci', 'co', 'adults', 'name', 'phone', 'email', 'comment'];
  const first = order.find((n) => errs[n]);
  if (first) F(first).focus();
}

function read() {
  return {
    ci: F('ci').value, co: F('co').value,
    adults: Number(F('adults').value), children: Number(F('children').value),
    room: F('room').value, name: F('name').value.trim(), phone: F('phone').value.trim(),
    email: F('email').value.trim(), comment: F('comment').value.trim(), hp: F('hp_note').value,
  };
}
function validate(v) {
  const e = {};
  if (v.name.length < 2 || v.name.length > 100) e.name = t.err.name;
  const digits = v.phone.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15 || v.phone.length > 40) e.phone = t.err.phone;
  if (v.email && (v.email.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email))) e.email = t.err.email;
  const today = localToday();
  if (!isIso(v.ci)) e.ci = t.err.date;
  else if (v.ci < addDays(today, -1)) e.ci = t.err.past;
  else if (v.ci > addDays(today, 730)) e.ci = t.err.far;
  if (!isIso(v.co)) e.co = t.err.date;
  else if (isIso(v.ci) && (diffDays(v.ci, v.co) < 1 || diffDays(v.ci, v.co) > 60)) e.co = t.err.dates;
  if (!(v.adults >= 1 && v.adults <= 10) || !(v.children >= 0 && v.children <= 10)) e.adults = t.err.guests;
  if (v.comment.length > 1000) e.comment = t.err.comment;
  return e;
}

const SERVER_ERRORS = {
  invalid_name: ['name', t.err.name], invalid_phone: ['phone', t.err.phone], invalid_email: ['email', t.err.email],
  invalid_dates: ['co', t.err.dates], invalid_guests: ['adults', t.err.guests], invalid_comment: ['comment', t.err.comment],
};

function setBusy(on) {
  busy = on;
  submitBtn.setAttribute('aria-busy', String(on));
  submitBtn.textContent = on ? submitBtn.dataset.busy : submitBtn.dataset.label;
}

async function onSubmit(ev) {
  ev.preventDefault();
  if (busy) return;
  clearAll();
  const v = read();
  const errs = validate(v);
  if (Object.keys(errs).length) { showErrors(errs); return; }
  setBusy(true);
  try {
    const r = await rpc('submit_booking_request', {
      p_name: v.name, p_phone: v.phone, p_email: v.email, p_check_in: v.ci, p_check_out: v.co,
      p_adults: v.adults, p_children: v.children, p_room_type: v.room || null, p_comment: v.comment,
      p_lang: LANG, p_hp: v.hp,
    }, 15000);
    if (r.ok && r.body && r.body.ok === true) { showDone(v); return; }
    const code = r.body && typeof r.body.message === 'string' ? r.body.message : '';
    if (code === 'rate_limited') errBox.textContent = t.err.rate;
    else if (SERVER_ERRORS[code]) showErrors({ [SERVER_ERRORS[code][0]]: SERVER_ERRORS[code][1] });
    else errBox.textContent = t.err.server;
  } catch (_) {
    errBox.textContent = t.err.network;
  } finally {
    setBusy(false);
  }
}

function showDone(v) {
  const opt = F('room').selectedOptions[0];
  const roomName = v.room && opt ? opt.dataset.name || opt.textContent : t.form.roomAny;
  const n = diffDays(v.ci, v.co);
  done.innerHTML = str(html`<h2>${t.done.title}</h2>
    <p>${t.done.text(v.phone)}</p>
    <dl class="sum">
      <div><dt>${t.done.dates}</dt><dd>${formatRange(LANG, v.ci, v.co)}, ${t.nights(n)}</dd></div>
      <div><dt>${t.done.guests}</dt><dd>${t.guestsLine(v.adults, v.children)}</dd></div>
      <div><dt>${t.done.room}</dt><dd>${roomName}</dd></div>
    </dl>
    <button type="button" class="btn ghost" data-act="again">${t.done.again}</button>`);
  form.hidden = true;
  done.hidden = false;
  done.focus({ preventScroll: true });
  const r = done.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) done.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
}
function resetForNext() {
  // имя, телефон и почту оставляем: часто отправляют вторую заявку на другие даты
  F('ci').value = ''; F('co').value = ''; F('comment').value = ''; F('room').value = '';
  F('adults').value = '2'; F('children').value = '0';
  F('co').min = addDays(localToday(), 1); F('co').removeAttribute('max');
  clearAll();
  done.hidden = true; done.innerHTML = '';
  form.hidden = false;
}

// ---------- кнопки «Запросить» и нижняя панель ----------
document.addEventListener('click', (ev) => {
  const roomBtn = ev.target.closest('[data-room]');
  if (roomBtn) { ev.preventDefault(); bookScroll({ room: roomBtn.dataset.room }); return; }
  const bookLink = ev.target.closest('[data-act="book"]');
  if (bookLink) { ev.preventDefault(); bookScroll(); }
});
function initSticky() {
  const book = $('#book');
  const bar = $('#sticky');
  if (!book || !bar || !('IntersectionObserver' in window)) return;
  new IntersectionObserver(([e]) => bar.classList.toggle('on', !e.isIntersecting), { threshold: 0 }).observe(book);
}

// ---------- просмотр фото ----------
const dlg = $('#lightbox');
let photos = []; let idx = 0; let opener = null; let title = '';
const safeUrl = (u) => typeof u === 'string' && (/^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/[A-Za-z0-9._~\-/%]+$/.test(u));
function showPhoto(i) {
  idx = (i + photos.length) % photos.length;
  const img = $('.lb-img', dlg);
  img.src = photos[idx];
  img.alt = photos.length > 1 ? `${title}. ${t.lightbox.counter(idx + 1, photos.length)}` : title;
  $('.lb-count', dlg).textContent = photos.length > 1 ? t.lightbox.counter(idx + 1, photos.length) : '';
  if (photos.length > 1) for (const k of [idx + 1, idx - 1]) new Image().src = photos[(k + photos.length) % photos.length];
}
function openPhotos(btn) {
  let list = [];
  try { list = JSON.parse(btn.dataset.photos || '[]'); } catch (_) { list = []; }
  photos = Array.isArray(list) ? list.filter(safeUrl).slice(0, 8) : [];
  if (!photos.length) return;
  if (typeof dlg.showModal !== 'function') { window.open(photos[0], '_blank', 'noopener'); return; }
  opener = btn; title = btn.dataset.name || '';
  $('.lb-title', dlg).textContent = title;
  dlg.setAttribute('aria-label', title);
  dlg.classList.toggle('single', photos.length < 2);
  showPhoto(0);
  document.documentElement.classList.add('lb-open');
  dlg.showModal();
}
function initLightbox() {
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-photos]');
    if (btn) openPhotos(btn);
  });
  dlg.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-lb]');
    if (act) {
      if (act.dataset.lb === 'close') dlg.close();
      else showPhoto(idx + (act.dataset.lb === 'next' ? 1 : -1));
      return;
    }
    if (ev.target === dlg || ev.target.classList.contains('lb-stage')) dlg.close();
  });
  dlg.addEventListener('keydown', (ev) => {
    if (photos.length < 2) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); showPhoto(idx + 1); }
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); showPhoto(idx - 1); }
  });
  let x0 = null;
  dlg.addEventListener('touchstart', (ev) => { x0 = ev.touches.length === 1 ? ev.touches[0].clientX : null; }, { passive: true });
  dlg.addEventListener('touchend', (ev) => {
    if (x0 === null || photos.length < 2) return;
    const dx = ev.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) showPhoto(idx + (dx < 0 ? 1 : -1));
  });
  dlg.addEventListener('close', () => {
    document.documentElement.classList.remove('lb-open');
    $('.lb-img', dlg).removeAttribute('src');
    if (opener && opener.isConnected) opener.focus();
    opener = null;
  });
}

if (form && done) initForm();
initSticky();
if (dlg) initLightbox();
hydrate();
