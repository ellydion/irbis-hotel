// Шахматка: номера по вертикали, даты по горизонтали, брони полосами.
import { S, loadRef, typeOf } from '../state.js';
import { html, setHtml, on, addDays, diffDays, fmtDay, fmtRange, nights, wd, isWeekend, monthName, shortName, groupBy, som, isISO } from '../util.js';
import { spinner, errorState, toastError, confirmDialog, toast, optionsHtml } from '../ui.js';
import { icon } from '../icons.js';
import { bookingsInRange, blocksInRange } from '../data.js';
import { navigate } from '../router.js';
import { BOOKING_STATUS } from '../labels.js';
import { openBookingForm } from './booking-form.js';

const KEY = 'irbis.chart.v1';
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = (v) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* нет хранилища */ } };

export default async function mount(ctx) {
  const root = ctx.root;
  const today = S.today;
  const mobile = matchMedia('(max-width: 860px)').matches;
  const saved = load();
  const st = {
    days: [7, 14, 30].includes(saved.days) ? saved.days : mobile ? 14 : 14,
    start: isISO(saved.start) ? saved.start : addDays(today, -1),
    type: saved.type || '',
  };
  let bookings = [];
  let blocks = [];
  let fetchToken = 0;

  ctx.setActions(html`<button class="btn btn-primary" data-act="new">${icon('plus', 18)}<span>Бронь</span></button>`, {
    new: async () => { const r = await openBookingForm({ checkIn: today }); if (r?.id) navigate(`booking/${r.id}`); },
  });

  setHtml(root, html`
    <div class="chart-top">
      <button class="btn btn-icon" data-nav="-" aria-label="Назад по датам" style="border:1px solid var(--line);background:#fff">${icon('left')}</button>
      <button class="btn btn-sm" data-nav="today">Сегодня</button>
      <button class="btn btn-icon" data-nav="+" aria-label="Вперёд по датам" style="border:1px solid var(--line);background:#fff">${icon('right')}</button>
      <span class="period" id="period"></span>
      <label class="sr" for="jump">Перейти к дате</label>
      <input class="input sm" type="date" id="jump" style="width:auto" value="${st.start}">
      <span class="grow"></span>
      <div class="seg" role="group" aria-label="Масштаб">
        ${[7, 14, 30].map((d) => html`<button data-zoom="${d}" aria-pressed="${st.days === d}">${d} дн.</button>`)}
      </div>
      <select class="input sm" id="ftype" style="width:auto" aria-label="Тип номера">${optionsHtml(S.types.filter((t) => t.is_active).map((t) => [t.id, t.name_ru]), st.type, { empty: 'Все типы' })}</select>
    </div>
    <details class="legend-box"><summary>Обозначения цветов</summary><div class="legend" aria-label="Обозначения">
      <span><i style="background:#3F6679"></i>Ожидается</span>
      <span><i style="background:#2B7352"></i>Проживает</span>
      <span><i style="background:#CBD5DB"></i>Выехал</span>
      <span><i style="background:repeating-linear-gradient(135deg,#C4524B 0 4px,#D4726C 4px 8px)"></i>Не заехал</span>
      <span><i style="background:repeating-linear-gradient(135deg,#D9DFE3 0 4px,#EDF0F2 4px 8px);border:1px solid #C2CDD4"></i>Номер закрыт</span>
      <span><i style="background:var(--lamp);border-radius:50%"></i>Есть долг</span>
    </div></details>
    <div id="chart-box"></div>
    <p class="hint-bar">Нажмите на пустую клетку, чтобы создать бронь на эту дату, или на полосу, чтобы открыть бронь.</p>`);
  const box = root.querySelector('#chart-box');

  function persist() { save({ start: st.start, days: st.days, type: st.type }); }

  function draw() {
    const end = addDays(st.start, st.days - 1);
    root.querySelector('#period').textContent = st.days <= 14 || st.start.slice(5, 7) === end.slice(5, 7)
      ? `${fmtDay(st.start)} — ${fmtDay(end)}`
      : `${fmtDay(st.start)} — ${fmtDay(end)}`;
    const dates = Array.from({ length: st.days }, (_, i) => addDays(st.start, i));
    const todayIdx = dates.indexOf(today);
    const rooms = S.rooms.filter((r) => r.is_active && (!st.type || String(r.type_id) === st.type));
    const byRoom = groupBy(bookings, (b) => b.room_id);
    const blocksBy = groupBy(blocks, (b) => b.room_id);
    // занятость по дням (только действующие брони)
    const occ = new Array(st.days).fill(0);
    bookings.forEach((b) => {
      if (!['confirmed', 'checked_in', 'checked_out'].includes(b.status)) return;
      const s = Math.max(diffDays(st.start, b.check_in), 0);
      const e = Math.min(diffDays(st.start, b.check_out), st.days);
      for (let i = s; i < e; i++) occ[i]++;
    });
    const floors = groupBy(rooms, (r) => r.floor);
    const head = dates.map((d, i) => html`<div class="c-day${isWeekend(d) ? ' we' : ''}${d === today ? ' today' : ''}${d.endsWith('-01') ? ' mstart' : ''}"><span>${d.endsWith('-01') ? monthName(d).slice(0, 3) : wd(d)}</span><b>${+d.slice(8)}</b><i title="Занято номеров">${occ[i]}</i></div>`);
    const shades = dates.map((d, i) => (d === today ? html`<div class="c-shade today" style="--i:${i}"></div>` : isWeekend(d) ? html`<div class="c-shade we" style="--i:${i}"></div>` : '')).filter(Boolean);

    const bar = (b) => {
      const s = diffDays(st.start, b.check_in);
      const e = diffDays(st.start, b.check_out);
      const clipL = s < 0;
      let l = clipL ? 0 : s + 0.5;
      let r = e + 0.5;
      let clipR = false;
      if (r > st.days) { r = st.days; clipR = true; }
      if (r <= l) return '';
      const due = Number(b.balance) > 0.005 && ['checked_in', 'checked_out'].includes(b.status);
      const label = `${b.guest_name} · ${nights(b.nights)}`;
      const tip = `№${b.id} · ${b.guest_name}\n${fmtRange(b.check_in, b.check_out)} · ${nights(b.nights)}\n${BOOKING_STATUS[b.status]}${due ? `\nДолг ${som(b.balance)}` : ''}`;
      return html`<a class="bar st-${b.status}${clipL ? ' clip-l' : ''}${clipR ? ' clip-r' : ''}" href="#/booking/${b.id}" style="--l:${l};--n:${r - l}" title="${tip}" aria-label="${label}, ${BOOKING_STATUS[b.status]}">${due ? html`<i class="due"></i>` : ''}<span>${shortName(b.guest_name)}</span></a>`;
    };
    const blk = (x) => {
      const s = diffDays(st.start, x.date_from);
      const e = diffDays(st.start, x.date_to);
      const l = Math.max(s, 0);
      const r = Math.min(e, st.days);
      if (r <= l) return '';
      return html`<div class="block" data-block="${x.id}" style="--l:${l};--n:${r - l}" title="Номер закрыт: ${x.reason || 'без причины'}">${x.reason || 'закрыт'}</div>`;
    };
    const row = (r) => html`<div class="c-row" data-room="${r.id}">
      <div class="c-label"><span>${r.number}</span><small>${typeOf(r)?.name_ru || ''}</small>${r.housekeeping_status !== 'clean' ? html`<span class="dot ${r.housekeeping_status === 'dirty' ? 'warn' : 'info'}" title="${r.housekeeping_status === 'dirty' ? 'Грязный' : 'Убирается'}"></span>` : ''}</div>
      <div class="c-track">${(byRoom[r.id] || []).map(bar)}${(blocksBy[r.id] || []).map(blk)}</div>
    </div>`;

    const keepL = box.querySelector('.chart')?.scrollLeft || 0;
    const keepT = box.querySelector('.chart')?.scrollTop || 0;
    setHtml(box, html`
      <div class="chart z${st.days}" style="--days:${st.days}" tabindex="0" aria-label="Шахматка занятости номеров">
        <div class="chart-in">
          <div class="c-shades" aria-hidden="true">${shades}</div>
          <div class="c-head"><div class="c-corner">${rooms.length} ном.</div>${head}</div>
          ${Object.entries(floors).map(([fl, rs]) => html`<div class="c-floor"><span>${fl} этаж</span></div>${rs.map(row)}`)}
        </div>
      </div>`);
    const ch = box.querySelector('.chart');
    ch.scrollLeft = keepL; ch.scrollTop = keepT;
  }

  async function fetchData() {
    const my = ++fetchToken;
    const end = addDays(st.start, st.days - 1);
    try {
      const [b, bl] = await Promise.all([bookingsInRange(st.start, end), blocksInRange(st.start, addDays(end, 1))]);
      if (my !== fetchToken || !ctx.alive()) return;
      bookings = b; blocks = bl;
      draw();
    } catch (e) {
      if (my !== fetchToken || !ctx.alive()) return;
      setHtml(box, errorState(e));
      box.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(box, spinner()); fetchData(); });
    }
  }
  const go = (start) => { st.start = start; persist(); root.querySelector('#jump').value = start; const ch = box.querySelector('.chart'); if (ch) ch.scrollLeft = 0; fetchData(); };

  on(root, 'click', '[data-nav]', (e, el) => {
    const step = st.days >= 30 ? 14 : st.days >= 14 ? 7 : 7;
    if (el.dataset.nav === 'today') go(addDays(today, -1));
    else go(addDays(st.start, el.dataset.nav === '+' ? step : -step));
  });
  on(root, 'click', '[data-zoom]', (e, el) => {
    st.days = Number(el.dataset.zoom); persist();
    root.querySelectorAll('[data-zoom]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    fetchData();
  });
  root.querySelector('#jump').addEventListener('change', (e) => { if (isISO(e.target.value)) go(e.target.value); });
  root.querySelector('#ftype').addEventListener('change', (e) => { st.type = e.target.value; persist(); draw(); });

  // клик по пустой клетке — новая бронь; по закрытию номера — предложить снять
  box.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest('a.bar')) return;
    const blockEl = t.closest('[data-block]');
    if (blockEl) {
      const x = blocks.find((b) => b.id === Number(blockEl.dataset.block));
      if (!x) return;
      const room = S.roomById.get(x.room_id);
      if (await confirmDialog({ title: `Номер ${room?.number} закрыт`, text: `${fmtRange(x.date_from, x.date_to)}${x.reason ? ` · ${x.reason}` : ''}. Снять закрытие?`, okText: 'Снять закрытие' })) {
        try { await S.api.from('room_blocks').remove().eq('id', x.id); toast('Закрытие снято'); fetchData(); } catch (err) { toastError(err); }
      }
      return;
    }
    const track = t.closest('.c-track');
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const idx = Math.floor(((e.clientX - rect.left) / rect.width) * st.days);
    const roomId = Number(track.closest('[data-room]').dataset.room);
    const day = addDays(st.start, Math.min(Math.max(idx, 0), st.days - 1));
    const res = await openBookingForm({ roomId, checkIn: day, checkOut: addDays(day, 1) });
    if (res?.id) navigate(`booking/${res.id}`);
  });

  setHtml(box, spinner());
  try { await loadRef(['rooms']); } catch { /* используем то, что есть */ }
  await fetchData();
}
