// Журнал изменений: кто и что менял (для владельца и управляющего).
import { S, staffName } from '../state.js';
import { html, setHtml, on, fmtDateTime, fmtDMY, money } from '../util.js';
import { spinner, errorState, emptyState, optionsHtml } from '../ui.js';
import { AUDIT_TABLE, AUDIT_ACTION, FIELD, BOOKING_STATUS, SOURCE, METHOD, ROLE, REQUEST_STATUS } from '../labels.js';

const PAGE = 60;
const MONEY_KEYS = new Set(['amount', 'price_per_night', 'discount', 'base_price', 'unit_price']);
const HIDE = new Set(['id', 'created_at', 'updated_at', 'created_by', 'phone_digits', 'cancelled_at', 'handled_at', 'handled_by']);
const LINK = { bookings: (id) => `#/booking/${id}`, guests: (id) => `#/guest/${id}` };
// ключевые поля для краткой строки при создании и удалении записи
const BRIEF = {
  bookings: ['status', 'check_in', 'check_out', 'price_per_night'],
  payments: ['amount', 'method'],
  booking_charges: ['title', 'amount'],
  guests: ['full_name', 'phone'],
  booking_requests: ['full_name', 'check_in', 'check_out'],
  room_blocks: ['date_from', 'date_to', 'reason'],
  room_types: ['name_ru', 'base_price'],
  staff: ['full_name', 'role'],
  hotel_settings: ['name'],
};

function fmtVal(key, v, table) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (key === 'status') return (table === 'booking_requests' ? REQUEST_STATUS : BOOKING_STATUS)[v] || String(v);
  if (key === 'source') return SOURCE[v] || String(v);
  if (key === 'method') return METHOD[v] || String(v);
  if (key === 'role') return ROLE[v] || String(v);
  if (MONEY_KEYS.has(key) && !Number.isNaN(Number(v))) return money(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDMY(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(v);
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 60);
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

function describe(r) {
  const d = r.data || {};
  if (r.action === 'update') {
    const items = Object.entries(d).filter(([k]) => !HIDE.has(k)).slice(0, 8);
    if (!items.length) return html`<span class="mut">служебные поля</span>`;
    return html`${items.map(([k, pair]) => html`<span class="chg"><b>${FIELD[k] || k}:</b> ${fmtVal(k, pair?.[0], r.table_name)} → ${fmtVal(k, pair?.[1], r.table_name)}</span>`)}`;
  }
  const keys = BRIEF[r.table_name] || [];
  const parts = keys.filter((k) => d[k] !== undefined && d[k] !== '' && d[k] !== null).map((k) => `${FIELD[k] || k}: ${fmtVal(k, d[k], r.table_name)}`);
  return html`<span class="mut">${parts.join(', ') || '—'}</span>`;
}

export default async function mount(ctx) {
  const root = ctx.root;
  const st = { table: '', action: '' };
  let rows = [];
  let more = false;
  let token = 0;

  setHtml(root, html`
    <div class="toolbar">
      <select class="input sm" id="ftab" style="width:auto" aria-label="Что менялось">${optionsHtml(Object.entries(AUDIT_TABLE), st.table, { empty: 'Всё' })}</select>
      <select class="input sm" id="fact" style="width:auto" aria-label="Действие">${optionsHtml(Object.entries(AUDIT_ACTION), st.action, { empty: 'Любое действие' })}</select>
    </div>
    <div id="log"></div>`);
  const box = root.querySelector('#log');

  function draw() {
    setHtml(box, rows.length ? html`
      <section class="panel"><div class="rows">${rows.map((r) => {
        const link = LINK[r.table_name]?.(r.row_id);
        return html`<div class="ri audit-row">
          <span class="main">
            <span class="t">${AUDIT_TABLE[r.table_name] || r.table_name} ${r.row_id ? (link ? html`<a href="${link}">№${r.row_id}</a>` : html`№${r.row_id}`) : ''} · ${AUDIT_ACTION[r.action] || r.action}</span>
            <span class="s audit-d">${describe(r)}</span>
            <span class="s">${fmtDateTime(r.at)} · ${r.actor ? staffName(r.actor) || `сотрудник ${r.actor}` : 'система'}</span>
          </span>
        </div>`;
      })}</div></section>
      ${more ? html`<div style="text-align:center;margin-top:12px"><button class="btn" data-more>Показать ещё</button></div>` : ''}` : emptyState('Записей нет', 'Здесь появятся изменения броней, оплат, гостей и настроек.'));
  }

  async function load(append = false) {
    const my = ++token;
    if (!append) setHtml(box, spinner());
    try {
      const q = S.api.from('audit_log').select('*').order('id', { asc: false }).limit(PAGE + 1).offset(append ? rows.length : 0);
      if (st.table) q.eq('table_name', st.table);
      if (st.action) q.eq('action', st.action);
      const res = await q;
      if (my !== token || !ctx.alive()) return;
      more = res.length > PAGE;
      rows = append ? rows.concat(res.slice(0, PAGE)) : res.slice(0, PAGE);
      draw();
    } catch (e) {
      if (my !== token || !ctx.alive()) return;
      setHtml(box, errorState(e));
      box.querySelector('[data-retry]')?.addEventListener('click', () => load());
    }
  }

  root.querySelector('#ftab').addEventListener('change', (e) => { st.table = e.target.value; load(); });
  root.querySelector('#fact').addEventListener('change', (e) => { st.action = e.target.value; load(); });
  on(root, 'click', '[data-more]', () => load(true));
  await load();
}
