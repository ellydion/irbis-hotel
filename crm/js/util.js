// Общие помощники: безопасный HTML, даты, деньги, телефоны.
import { CONFIG } from './config.js';

// ---------- безопасный HTML ----------
// Любое значение, вставленное в html`...`, экранируется. Готовый безопасный фрагмент помечается через raw().
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s ?? ''));
const frag = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(frag).join('') : v == null || v === false ? '' : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += frag(vals[i]) + strings[i + 1];
  return new Raw(out);
}
export const setHtml = (el, r) => { el.innerHTML = r instanceof Raw ? r.s : esc(r); return el; };

// ---------- DOM ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
// делегирование событий: on(root, 'click', '[data-act]', (event, element) => ...)
export function on(root, type, selector, handler) {
  root.addEventListener(type, (e) => {
    const t = e.target instanceof Element ? e.target.closest(selector) : null;
    if (t && root.contains(t)) handler(e, t);
  });
}
export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- склонения ----------
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
export const nights = (n) => `${n} ${plural(n, 'ночь', 'ночи', 'ночей')}`;
export const guestsWord = (n) => `${n} ${plural(n, 'гость', 'гостя', 'гостей')}`;

// ---------- даты (календарные дни как строки YYYY-MM-DD, без часовых поясов) ----------
export const pad = (n) => String(n).padStart(2, '0');
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const toISO = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
export const addDays = (iso, n) => { const d = parseISO(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d); };
export const diffDays = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
export const dow = (iso) => parseISO(iso).getUTCDay();
export const isWeekend = (iso) => { const d = dow(iso); return d === 0 || d === 6; };
export const startOfMonth = (iso) => iso.slice(0, 8) + '01';
export const endOfMonth = (iso) => { const d = parseISO(iso); return toISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
export const isISO = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseISO(s).getTime());

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const wd = (iso) => WD[dow(iso)];
export const monthName = (iso) => MONTHS_FULL[+iso.slice(5, 7) - 1];
export const fmtDay = (iso) => (iso ? `${+iso.slice(8)} ${MONTHS[+iso.slice(5, 7) - 1]}` : '');
export const fmtDayWd = (iso) => (iso ? `${wd(iso)}, ${fmtDay(iso)}` : '');
export const fmtDMY = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const fmtRange = (a, b) => {
  if (!a || !b) return '';
  const same = a.slice(0, 4) === b.slice(0, 4);
  return same ? `${fmtDay(a)} — ${fmtDay(b)}` : `${fmtDMY(a)} — ${fmtDMY(b)}`;
};

// момент времени (timestamptz) в часовом поясе отеля
let TZ = 'Asia/Bishkek';
export const setTimezone = (tz) => { if (tz) TZ = tz; };
export const getTimezone = () => TZ;
const dtf = (opts) => new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, ...opts });
export function fmtDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return dtf({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).replace(',', '');
}
export function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '' : dtf({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}
// «дата отеля» для момента времени
export function dateInTz(ts) {
  const d = new Date(ts);
  const parts = Object.fromEntries(dtf({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
// момент (ISO, UTC), с которого в часовом поясе отеля начинается календарный день dateISO
function tzOffsetMs(ms, tz) {
  const o = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second) - ms;
}
export function dayStartISO(dateISO) {
  const [y, m, d] = dateISO.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const off = tzOffsetMs(guess, TZ);
  let t = guess - off;
  const off2 = tzOffsetMs(t, TZ);
  if (off2 !== off) t = guess - off2;
  return new Date(t).toISOString();
}
export function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return 'только что';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} мин назад`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  return d === 1 ? 'вчера' : `${d} дн. назад`;
}

// ---------- деньги ----------
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const CUR = { KGS: 'сом', RUB: '₽', USD: '$', EUR: '€', KZT: '₸', UZS: 'сум' };
let CURRENCY = 'KGS';
export const setCurrency = (c) => { if (c) CURRENCY = c; };
export const curLabel = () => CUR[CURRENCY] || CURRENCY;
export const money = (n) => nf.format(Math.round((Number(n) || 0) * 100) / 100);
export const som = (n) => `${money(n)}\u00a0${curLabel()}`;
// число из поля ввода: допускает пробелы и запятую
export function parseNum(v) {
  if (v == null) return NaN;
  const s = String(v).replace(/[\s\u00a0]/g, '').replace(',', '.');
  return s === '' ? NaN : Number(s);
}

// ---------- телефоны ----------
export const digits = (s) => String(s ?? '').replace(/\D/g, '');
export function intlDigits(phone) {
  let d = digits(phone);
  if (!d) return '';
  if (String(phone).trim().startsWith('+')) return d;
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0') && d.length >= 9) return CONFIG.DEFAULT_COUNTRY_CODE + d.slice(1);
  return d;
}
export const telHref = (phone) => (intlDigits(phone) ? `tel:+${intlDigits(phone)}` : '');
export const waHref = (phone) => (intlDigits(phone) ? `https://wa.me/${intlDigits(phone)}` : '');

// ---------- прочее ----------
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const uniq = (arr) => Array.from(new Set(arr));
export const groupBy = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); (m[k] ||= []).push(x); return m; }, {});
export const sum = (arr, fn = (x) => x) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0);
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
// «Иванов Иван Иванович» -> «Иванов И.»
export function shortName(name) {
  const p = String(name || '').trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[1][0].toUpperCase()}.` : p[0] || '';
}
// очищает поисковую строку от символов, ломающих синтаксис фильтров
export const cleanTerm = (s) => String(s ?? '').replace(/[*,()"\\%_:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

export function downloadFile(filename, text, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\ufeff' + text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function toCSV(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // защита от формул в Excel
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return rows.map((r) => r.map(cell).join(';')).join('\r\n');
}
