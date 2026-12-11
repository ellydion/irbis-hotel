// «Сегодня»: заезды, выезды, заявки и долги на одном экране.
import { S, loadRef } from '../state.js';
import { html, setHtml, on, som, nights, fmtDay, fmtDayWd, addDays, plural, sum } from '../util.js';
import { spinner, errorState, emptyState, toastError } from '../ui.js';
import { bookingLine, balanceChip, roomTag } from '../components.js';
import { icon } from '../icons.js';
import { navigate } from '../router.js';
import { checkIn, checkOut } from '../actions.js';
import { openBookingForm } from './booking-form.js';
import { openPaymentForm } from './payment-form.js';

export default async function mount(ctx) {
  const root = ctx.root;
  const today = S.today;

  ctx.setTitle(`Сегодня, ${fmtDayWd(today)}`);
  ctx.setActions(html`<button class="btn btn-primary" data-act="new">${icon('plus', 18)}<span>Бронь</span></button>`, {
    new: async () => { const r = await openBookingForm(); if (r?.id) navigate(`booking/${r.id}`); },
  });

  let data = null;
  async function fetchAll() {
    const [arr, dep, inh, soon, debts, requests] = await Promise.all([
      S.api.from('v_bookings').select('*').eq('status', 'confirmed').lte('check_in', today).order('check_in').order('room_number').limit(200),
      S.api.from('v_bookings').select('*').eq('status', 'checked_in').lte('check_out', today).order('room_number').limit(200),
      S.api.from('v_bookings').select('*').eq('status', 'checked_in').order('room_number').limit(300),
      S.api.from('v_bookings').select('*').eq('status', 'confirmed').eq('check_in', addDays(today, 1)).order('room_number').limit(100),
      S.api.from('v_bookings').select('*').eq('status', 'checked_out').gt('balance', 0.005).order('check_out', { asc: false }).limit(30),
      S.api.from('booking_requests').select('*').eq('status', 'new').order('created_at').limit(5).count(),
      loadRef(['rooms']),
    ]);
    S.newRequests = requests.count || 0;
    document.dispatchEvent(new CustomEvent('irbis:badges'));
    return { arr, dep, inh, soon, debts, requests };
  }

  function render() {
    const { arr, dep, inh, soon, debts, requests } = data;
    const active = S.rooms.filter((r) => r.is_active).length;
    const dirty = S.rooms.filter((r) => r.is_active && r.housekeeping_status === 'dirty').length;
    const arrToday = arr.filter((b) => b.check_in === today);
    const arrLate = arr.filter((b) => b.check_in < today);
    const depToday = dep;
    const debtSum = sum(debts, (b) => b.balance);
    const occ = active ? Math.round((inh.length / active) * 100) : 0;
    setHtml(root, html`
      <div class="kpis">
        <div class="kpi"><div class="v">${arrToday.length}</div><div class="l">${plural(arrToday.length, 'заезд', 'заезда', 'заездов')} сегодня${arrLate.length ? html` <span class="chip bad">+${arrLate.length} просрочено</span>` : ''}</div></div>
        <div class="kpi"><div class="v">${depToday.length}</div><div class="l">${plural(depToday.length, 'выезд', 'выезда', 'выездов')} сегодня</div></div>
        <div class="kpi"><div class="v">${inh.length}<small>из ${active}</small></div><div class="l">в отеле сейчас · загрузка ${occ}%</div></div>
        <a class="kpi ${requests.count ? 'hot' : ''}" href="#/requests"><div class="v">${requests.count || 0}</div><div class="l">${plural(requests.count || 0, 'новая заявка', 'новые заявки', 'новых заявок')} с сайта</div></a>
      </div>

      <div class="cols" style="margin-top:14px">
        <div class="stack">
          <section class="panel">
            <div class="panel-h"><h2>Заезды</h2></div>
            ${arr.length ? html`<ul class="rows">${arr.map((b) => arrivalRow(b))}</ul>` : emptyState('Сегодня заездов нет', soon.length ? `Завтра ждём: ${soon.length}` : 'Ближайшие брони смотрите в шахматке.')}
          </section>
          <section class="panel">
            <div class="panel-h"><h2>Выезды</h2></div>
            ${dep.length ? html`<ul class="rows">${dep.map((b) => departureRow(b))}</ul>` : emptyState('Сегодня выездов нет')}
          </section>
          ${soon.length ? html`<section class="panel">
            <div class="panel-h"><h2>Завтра, ${fmtDayWd(addDays(today, 1))}</h2><span class="mut">${soon.length} ${plural(soon.length, 'заезд', 'заезда', 'заездов')}</span></div>
            <div class="rows">${soon.map((b) => bookingLine(b))}</div></section>` : ''}
        </div>
        <div class="stack">
          ${dirty ? html`<a class="kpi" href="#/housekeeping" style="display:flex;gap:12px;align-items:center"><span class="chip hk-dirty">${dirty}</span><span><b>Грязных номеров</b><br><span class="mut" style="font-size:13px">Откройте «Уборка», чтобы раздать задания</span></span></a>` : ''}
          <section class="panel">
            <div class="panel-h"><h2>Долги</h2>${debts.length ? html`<span class="chip warn num">${som(debtSum)}</span>` : ''}</div>
            ${debts.length ? html`<div class="rows">${debts.slice(0, 8).map((b) => bookingLine(b))}</div>` : emptyState('Долгов нет', 'Все выехавшие гости оплатили счёт.')}
            ${debts.length > 8 ? html`<div class="panel-b"><a href="#/bookings?debt=1">Показать все (${debts.length})</a></div>` : ''}
          </section>
          <section class="panel">
            <div class="panel-h"><h2>В отеле сейчас</h2><span class="mut">${inh.length}</span></div>
            ${inh.length ? html`<div class="rows">${inh.slice(0, 7).map((b) => bookingLine(b))}</div>` : emptyState('Номера свободны')}
            ${inh.length > 7 ? html`<div class="panel-b"><a href="#/bookings?status=checked_in">Показать всех (${inh.length})</a></div>` : ''}
          </section>
        </div>
      </div>`);
  }

  function arrivalRow(b) {
    const late = b.check_in < today;
    return html`<li data-id="${b.id}">
      ${roomTag(b.room_number)}
      <a class="main full" href="#/booking/${b.id}">
        <span class="t">${b.guest_name} ${b.guest_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}${late ? html`<span class="chip bad">заезд был ${fmtDay(b.check_in)}</span>` : ''}</span>
        <span class="s">${nights(b.nights)} до ${fmtDay(b.check_out)} · ${b.adults} взр.${b.children ? `, ${b.children} дет.` : ''} ${balanceChip(b)}</span>
      </a>
      <span class="side-a"><button class="btn btn-sm btn-primary" data-act="in" data-id="${b.id}">Заселить</button></span>
    </li>`;
  }
  function departureRow(b) {
    const late = b.check_out < today;
    return html`<li data-id="${b.id}">
      ${roomTag(b.room_number)}
      <a class="main full" href="#/booking/${b.id}">
        <span class="t">${b.guest_name}${late ? html` <span class="chip bad">выезд был ${fmtDay(b.check_out)}</span>` : ''}</span>
        <span class="s">${nights(b.nights)} · с ${fmtDay(b.check_in)} ${balanceChip(b)}</span>
      </a>
      <span class="side-a">${b.balance > 0.005 ? html`<button class="btn btn-sm" data-act="pay" data-id="${b.id}">Оплата</button>` : ''}<button class="btn btn-sm btn-dark" data-act="out" data-id="${b.id}">Выселить</button></span>
    </li>`;
  }

  async function load(initial = false) {
    try {
      data = await fetchAll();
      if (ctx.alive()) render();
    } catch (e) {
      if (!ctx.alive()) return;
      if (initial) { setHtml(root, errorState(e)); root.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(root, spinner()); load(true); }); } else toastError(e);
    }
  }

  on(root, 'click', '[data-act]', async (e, el) => {
    const b = [...data.arr, ...data.dep].find((x) => x.id === Number(el.dataset.id));
    if (!b) return;
    const act = el.dataset.act;
    let changed = false;
    if (act === 'in') changed = await checkIn(b);
    else if (act === 'out') changed = await checkOut(b);
    else if (act === 'pay') changed = await openPaymentForm(b);
    if (changed) load();
  });

  await load(true);
  const timer = setInterval(() => { if (!document.hidden) load(); }, 90000);
  return () => clearInterval(timer);
}
