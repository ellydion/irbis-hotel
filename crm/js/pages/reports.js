// Отчёты: выручка и загрузка за период, разбивка по источникам, типам номеров и способам оплаты.
import { S } from '../state.js';
import { html, setHtml, on, som, money, curLabel, addDays, diffDays, startOfMonth, endOfMonth, fmtDay, fmtDayWd, isISO, toCSV, downloadFile, sum, nights, plural, monthName } from '../util.js';
import { spinner, errorState, emptyState, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { SOURCE, METHOD } from '../labels.js';
import { mountColumns, tickLabel } from '../charts.js';

const MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const kmoney = (n) => html`${money(n)}<small>${curLabel()}</small>`;
const pct1 = (x) => `${String(Math.round((Number(x) || 0) * 10) / 10).replace('.', ',')}%`;

// группировка дней в недели или месяцы, чтобы столбцы не сливались на длинных периодах
export function bucketize(daily, today) {
  const n = daily.length;
  const mode = n <= 62 ? 'day' : n <= 200 ? 'week' : 'month';
  const groups = [];
  if (mode === 'day') daily.forEach((d) => groups.push([d]));
  else if (mode === 'week') for (let i = 0; i < n; i += 7) groups.push(daily.slice(i, i + 7));
  else {
    let cur = null;
    daily.forEach((d) => { const k = d.day.slice(0, 7); if (!cur || cur.k !== k) { cur = { k, list: [] }; groups.push(cur.list); } cur.list.push(d); });
  }
  return { mode, items: groups.map((g) => {
    const first = g[0].day; const last = g[g.length - 1].day;
    const occupied = sum(g, (d) => d.occupied); const available = sum(g, (d) => d.available);
    return {
      first, last, count: g.length, occupied, available,
      revenue: sum(g, (d) => d.revenue), cash: sum(g, (d) => d.cash),
      occ: available > 0 ? (occupied / available) * 100 : 0,
      future: first > today,
    };
  }) };
}

function bucketTitle(mode, b) {
  if (mode === 'day') return fmtDayWd(b.first);
  if (mode === 'week') return b.count === 1 ? fmtDay(b.first) : `${fmtDay(b.first)} — ${fmtDay(b.last)}`;
  return `${monthName(b.first)} ${b.first.slice(0, 4)}`;
}
const bucketX = (mode, b) => (mode === 'month' ? MON_SHORT[+b.first.slice(5, 7) - 1] : mode === 'week' ? `${+b.first.slice(8)}.${b.first.slice(5, 7)}` : undefined);

function rankedBars(items, { name, value, note }) {
  const max = Math.max(...items.map(value), 1);
  return html`<div class="hbars">${items.map((it) => html`<div class="hbar" title="${note(it)}">
    <span class="nm">${name(it)}</span>
    <span class="track"><i style="width:${Math.max(0.5, (value(it) / max) * 100).toFixed(1)}%"></i></span>
    <b>${som(value(it))}</b>
  </div>`)}</div>`;
}

export default async function mount(ctx) {
  const root = ctx.root;
  const today = S.today;
  const st = { preset: 'month', from: startOfMonth(today), to: endOfMonth(today) };
  let data = null;
  let token = 0;
  let charts = [];

  const presets = {
    month: () => [startOfMonth(today), endOfMonth(today)],
    prev: () => { const e = addDays(startOfMonth(today), -1); return [startOfMonth(e), e]; },
    d30: () => [addDays(today, -29), today],
    year: () => [`${today.slice(0, 4)}-01-01`, today],
    custom: () => [st.from, st.to],
  };

  ctx.setActions(html`<button class="btn btn-sm" data-act="csv">${icon('download', 16)} CSV</button>`, { csv: exportCsv });

  setHtml(root, html`
    <div class="toolbar">
      <div class="seg" id="presets" role="group" aria-label="Период">
        ${[['month', 'Этот месяц'], ['prev', 'Прошлый месяц'], ['d30', '30 дней'], ['year', 'С начала года'], ['custom', 'Свой период']].map(([v, l]) => html`<button data-p="${v}" aria-pressed="${st.preset === v}">${l}</button>`)}
      </div>
    </div>
    <div class="toolbar" id="custom" hidden>
      <label class="field" style="margin:0"><span class="sr">С</span><input class="input sm" type="date" id="from" value="${st.from}"></label>
      <span>—</span>
      <label class="field" style="margin:0"><span class="sr">По</span><input class="input sm" type="date" id="to" value="${st.to}"></label>
    </div>
    <div id="out">${spinner()}</div>`);
  const out = root.querySelector('#out');

  async function load() {
    const my = ++token;
    if (data) out.classList.add('reloading'); else setHtml(out, spinner());
    try {
      const [from, to] = presets[st.preset]();
      st.from = from; st.to = to;
      const res = await S.api.rpc('report_summary', { p_from: from, p_to: to });
      if (my !== token || !ctx.alive()) return;
      data = res;
      out.classList.remove('reloading');
      draw();
    } catch (e) {
      if (my !== token || !ctx.alive()) return;
      out.classList.remove('reloading');
      if (data) toastError(e);
      else { setHtml(out, errorState(e)); out.querySelector('[data-retry]')?.addEventListener('click', load); }
    }
  }

  function destroyCharts() { charts.forEach((c) => c.destroy()); charts = []; }

  function draw() {
    destroyCharts();
    const t = data.totals;
    const { mode, items } = bucketize(data.daily || [], today);
    const unit = { day: 'по дням', week: 'по неделям', month: 'по месяцам' }[mode];
    const hasFuture = items.some((b) => b.future);
    const empty = !t.sold_nights && !t.cash && !t.arrivals && !t.created;
    const byMethod = (data.by_method || []).filter((m) => m.method !== 'bonus' || m.amount);
    const periodTxt = `${fmtDay(data.from)} — ${fmtDay(data.to)} ${data.to.slice(0, 4)}`;

    setHtml(out, html`
      <p class="mut" style="margin:-4px 2px 12px;font-size:13.5px">${periodTxt} · ${data.days} ${plural(data.days, 'день', 'дня', 'дней')} · ${data.rooms} ${plural(data.rooms, 'рабочий номер', 'рабочих номера', 'рабочих номеров')}</p>
      <div class="kpis">
        <div class="kpi"><div class="v money">${kmoney(t.room_revenue)}</div><div class="l">Выручка за проживание</div><div class="h">ночи по броням, без услуг</div></div>
        <div class="kpi"><div class="v">${pct1(t.occupancy)}</div><div class="l">Загрузка</div><div class="h">${t.sold_nights} из ${t.available_nights} ночей</div></div>
        <div class="kpi"><div class="v money">${kmoney(t.adr)}</div><div class="l">Средняя цена ночи</div><div class="h">выручка / проданные ночи</div></div>
        <div class="kpi"><div class="v money">${kmoney(t.cash)}</div><div class="l">Получено деньгами</div><div class="h">без бонусов, за вычетом аннулированных</div></div>
      </div>
      ${empty ? html`<section class="panel" style="margin-top:14px">${emptyState('За этот период данных нет', 'Выберите другой период или добавьте брони.')}</section>` : html`
      <section class="panel" style="margin-top:14px"><div class="panel-h"><h2>Загрузка ${unit}</h2></div><div class="panel-b">
        <div class="viz" id="ch-occ"></div>
        ${hasFuture ? html`<div class="chart-note">Светлые столбцы — будущие даты, по броням на сегодня.</div>` : ''}
      </div></section>
      <section class="panel" style="margin-top:14px"><div class="panel-h"><h2>Выручка за проживание ${unit}</h2></div><div class="panel-b">
        <div class="viz" id="ch-rev"></div>
        ${hasFuture ? html`<div class="chart-note">Светлые столбцы — будущие даты, по броням на сегодня.</div>` : ''}
      </div></section>

      <div class="cols" style="margin-top:14px">
        <div class="stack">
          <section class="panel"><div class="panel-h"><h2>Выручка по источникам</h2></div><div class="panel-b">
            ${(data.by_source || []).length ? rankedBars(data.by_source, { name: (r) => SOURCE[r.source] || r.source, value: (r) => r.revenue, note: (r) => `${plural(r.bookings, 'бронь', 'брони', 'броней')}, ${nights(r.nights)}` }) : html`<p class="mut">Броней за период нет.</p>`}
          </div></section>
          <section class="panel"><div class="panel-h"><h2>Выручка по типам номеров</h2></div><div class="panel-b">
            ${(data.by_type || []).length ? rankedBars(data.by_type, { name: (r) => r.name, value: (r) => r.revenue, note: (r) => `${plural(r.bookings, 'бронь', 'брони', 'броней')}, ${nights(r.nights)}` }) : html`<p class="mut">Броней за период нет.</p>`}
          </div></section>
        </div>
        <div class="stack">
          <section class="panel"><div class="panel-h"><h2>Оплаты по способам</h2></div><div class="panel-b">
            ${byMethod.length ? rankedBars(byMethod, { name: (r) => METHOD[r.method] || r.method, value: (r) => r.amount, note: (r) => plural(r.count, 'платёж', 'платежа', 'платежей') }) : html`<p class="mut">Оплат за период нет.</p>`}
          </div></section>
          <section class="panel"><div class="panel-h"><h2>Движение броней</h2></div><div class="panel-b">
            <dl class="kv">
              <dt>Заезды</dt><dd>${t.arrivals}</dd>
              <dt>Выезды</dt><dd>${t.departures}</dd>
              <dt>Новые брони</dt><dd>${t.created}</dd>
              <dt>Отмены</dt><dd>${t.cancelled}</dd>
              <dt>Не заехали</dt><dd>${t.no_show}</dd>
              <dt>Услуги в счетах</dt><dd>${som(t.extras_revenue)}</dd>
              <dt>Доход на номер</dt><dd>${som(t.revpar)}</dd>
            </dl>
          </div></section>
        </div>
      </div>

      <details class="legend-box" style="margin-top:14px"><summary>Таблица ${unit}</summary>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${mode === 'day' ? 'Дата' : mode === 'week' ? 'Неделя' : 'Месяц'}</th><th class="r">Занято</th><th class="r">Загрузка</th><th class="r">Выручка</th><th class="r">Получено</th></tr></thead><tbody>
          ${items.map((b) => html`<tr><td class="nowrap">${bucketTitle(mode, b)}</td><td class="r">${b.occupied} из ${b.available}</td><td class="r">${pct1(b.occ)}</td><td class="r">${money(b.revenue)}</td><td class="r">${money(b.cash)}</td></tr>`)}
        </tbody></table></div>
      </details>`}`);

    if (!empty) {
      const occEl = out.querySelector('#ch-occ');
      const revEl = out.querySelector('#ch-rev');
      charts.push(mountColumns(occEl, {
        ariaLabel: `Загрузка ${unit}, проценты`, yMax: 100, ticks: [0, 25, 50, 75, 100], fmtTick: (v) => `${v}%`, height: 180,
        points: items.map((b) => ({ label: b.first, xlabel: bucketX(mode, b), value: b.occ, future: b.future, title: bucketTitle(mode, b), rows: [['Загрузка', pct1(b.occ)], ['Занято ночей', `${b.occupied} из ${b.available}`]] })),
      }));
      charts.push(mountColumns(revEl, {
        ariaLabel: `Выручка за проживание ${unit}`, fmtTick: tickLabel, height: 180,
        points: items.map((b) => ({ label: b.first, xlabel: bucketX(mode, b), value: b.revenue, future: b.future, title: bucketTitle(mode, b), rows: [['Выручка за проживание', som(b.revenue)], ['Получено деньгами', som(b.cash)]] })),
      }));
    }
  }

  function exportCsv() {
    if (!data?.daily?.length) return;
    const head = ['Дата', 'Занято номеров', 'Доступно номеров', 'Загрузка, %', 'Выручка за проживание', 'Получено деньгами'];
    const rows = data.daily.map((d) => [d.day, d.occupied, d.available, d.available > 0 ? (d.occupied / d.available * 100).toFixed(1).replace('.', ',') : '0', String(d.revenue).replace('.', ','), String(d.cash).replace('.', ',')]);
    downloadFile(`otchet_${data.from}_${data.to}.csv`, toCSV([head, ...rows]));
  }

  on(root, 'click', '[data-p]', (e, el) => {
    st.preset = el.dataset.p;
    root.querySelectorAll('[data-p]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    root.querySelector('#custom').hidden = st.preset !== 'custom';
    if (st.preset !== 'custom') load();
  });
  const onCustom = () => {
    const f = root.querySelector('#from').value;
    const t = root.querySelector('#to').value;
    if (isISO(f) && isISO(t) && t >= f && diffDays(f, t) <= 400) { st.from = f; st.to = t; load(); }
  };
  root.querySelector('#from').addEventListener('change', onCustom);
  root.querySelector('#to').addEventListener('change', onCustom);

  await load();
  return destroyCharts;
}
