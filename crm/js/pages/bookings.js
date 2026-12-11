// Список броней с поиском и фильтрами.
import { S } from '../state.js';
import { html, setHtml, on, debounce, cleanTerm, digits, som, fmtRange, nights } from '../util.js';
import { spinner, errorState, emptyState } from '../ui.js';
import { statusChip, balanceChip, roomTag, sourceLabel } from '../components.js';
import { icon } from '../icons.js';
import { navigate } from '../router.js';
import { openBookingForm } from './booking-form.js';

const PAGE = 40;
const FILTERS = [['', 'Все'], ['confirmed', 'Ожидаются'], ['checked_in', 'Проживают'], ['checked_out', 'Выехали'], ['closed', 'Отменённые']];

export default async function mount(ctx) {
  const root = ctx.root;
  const st = { status: ctx.query.get('status') || '', debt: ctx.query.get('debt') === '1', q: '' };
  let rows = [];
  let total = 0;
  let token = 0;

  ctx.setActions(html`<button class="btn btn-primary" data-act="new">${icon('plus', 18)}<span>Бронь</span></button>`, {
    new: async () => { const r = await openBookingForm(); if (r?.id) navigate(`booking/${r.id}`); },
  });

  setHtml(root, html`
    <div class="toolbar">
      <div class="search grow">${icon('search', 18)}<input class="input" id="q" type="search" placeholder="Гость, телефон, № брони или номера" autocomplete="off"></div>
    </div>
    <div class="toolbar"><div class="seg" id="seg" role="group" aria-label="Статус">${FILTERS.map(([v, l]) => html`<button data-s="${v}" aria-pressed="${st.status === v && !st.debt}">${l}</button>`)}<button data-s="debt" aria-pressed="${st.debt}">С долгом</button></div></div>
    <div id="list"></div>`);
  const list = root.querySelector('#list');

  const line = (b) => html`<a class="ri" href="#/booking/${b.id}">
    ${roomTag(b.room_number)}
    <span class="main">
      <span class="t">${b.guest_name} <span class="mut3" style="font-weight:400">№${b.id}</span> ${b.guest_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}</span>
      <span class="s">${fmtRange(b.check_in, b.check_out)} · ${nights(b.nights)} · ${b.room_type_name}</span>
      <span class="chips">${statusChip(b.status)}${balanceChip(b)}</span>
    </span>
    <span class="ext"><b class="num">${som(b.total_due)}</b><small>${sourceLabel(b.source)}</small></span>
  </a>`;

  async function guestIdsByPhone(term) {
    const g = await S.api.from('guests').select('id').like('phone_digits', `*${digits(term)}*`).limit(80);
    return g.map((x) => x.id);
  }

  async function load(more = false) {
    const my = ++token;
    if (!more) setHtml(list, spinner());
    try {
      const q = S.api.from('v_bookings').select('*').count().limit(PAGE).offset(more ? rows.length : 0).order('check_in', { asc: false }).order('id', { asc: false });
      if (st.debt) q.eq('status', 'checked_out').gt('balance', 0.005);
      else if (st.status === 'closed') q.in('status', ['cancelled', 'no_show']);
      else if (st.status) q.eq('status', st.status);
      const term = cleanTerm(st.q);
      if (term) {
        const d = digits(term);
        if (/^\d{1,4}$/.test(term)) q.or(`room_number.eq.${term},id.eq.${term}`);
        else if (d.length >= 5 && d.length >= term.replace(/\s/g, '').length - 3) {
          const ids = await guestIdsByPhone(term);
          if (!ids.length) { if (my === token) { rows = []; total = 0; draw(); } return; }
          q.in('guest_id', ids);
        } else q.ilike('guest_name', `*${term}*`);
      }
      const res = await q;
      if (my !== token || !ctx.alive()) return;
      rows = more ? rows.concat(res) : res;
      total = res.count ?? rows.length;
      draw();
    } catch (e) {
      if (my !== token || !ctx.alive()) return;
      setHtml(list, errorState(e));
      list.querySelector('[data-retry]')?.addEventListener('click', () => load());
    }
  }

  function draw() {
    setHtml(list, rows.length
      ? html`<div class="panel"><div class="rows">${rows.map(line)}</div></div>
        <div class="mut" style="margin:10px 2px;font-size:13px">Показано ${rows.length} из ${total}</div>
        ${rows.length < total ? html`<div style="text-align:center"><button class="btn" data-more>Показать ещё</button></div>` : ''}`
      : emptyState('Ничего не найдено', st.q ? 'Попробуйте другое имя, часть телефона или номер.' : 'Брони появятся здесь после создания.'));
  }

  on(root, 'click', '[data-s]', (e, el) => {
    const v = el.dataset.s;
    st.debt = v === 'debt';
    st.status = v === 'debt' ? '' : v;
    root.querySelectorAll('[data-s]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    load();
  });
  on(root, 'click', '[data-more]', () => load(true));
  root.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; load(); }, 300));

  await load();
}
