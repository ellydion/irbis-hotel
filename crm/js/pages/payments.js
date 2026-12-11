// Журнал оплат за период: суммы по способам, список, аннулирование, выгрузка в CSV.
import { S, isManager } from '../state.js';
import { html, setHtml, on, som, money, addDays, startOfMonth, dayStartISO, fmtDateTime, fmtDay, isISO, sum, toCSV, downloadFile } from '../util.js';
import { spinner, errorState, emptyState, optionsHtml } from '../ui.js';
import { icon } from '../icons.js';
import { METHOD } from '../labels.js';
import { methodLabel, roomTag } from '../components.js';
import { voidPayment } from './payment-form.js';

const LIMIT = 500;

export default async function mount(ctx) {
  const root = ctx.root;
  const today = S.today;
  const st = { preset: 'today', from: today, to: today, method: '' };
  let rows = [];
  let more = false;
  let token = 0;

  const presets = {
    today: () => [today, today],
    yesterday: () => [addDays(today, -1), addDays(today, -1)],
    week: () => [addDays(today, -6), today],
    month: () => [startOfMonth(today), today],
    custom: () => [st.from, st.to],
  };

  ctx.setActions(html`<button class="btn btn-sm" data-act="csv">${icon('download', 16)} CSV</button>`, { csv: exportCsv });

  setHtml(root, html`
    <div class="toolbar">
      <div class="seg" id="presets" role="group" aria-label="Период">
        ${[['today', 'Сегодня'], ['yesterday', 'Вчера'], ['week', '7 дней'], ['month', 'Месяц'], ['custom', 'Свой период']].map(([v, l]) => html`<button data-p="${v}" aria-pressed="${st.preset === v}">${l}</button>`)}
      </div>
      <select class="input sm" id="method" style="width:auto" aria-label="Способ оплаты">${optionsHtml(Object.entries(METHOD), '', { empty: 'Все способы' })}</select>
    </div>
    <div class="toolbar" id="custom" hidden>
      <label class="field" style="margin:0"><span class="sr">С</span><input class="input sm" type="date" id="from" value="${st.from}"></label>
      <span>—</span>
      <label class="field" style="margin:0"><span class="sr">По</span><input class="input sm" type="date" id="to" value="${st.to}"></label>
    </div>
    <div id="out"></div>`);
  const out = root.querySelector('#out');

  async function load() {
    const my = ++token;
    setHtml(out, spinner());
    try {
      const [from, to] = presets[st.preset]();
      st.from = from; st.to = to;
      const q = S.api.from('v_payments').select('*').gte('paid_at', dayStartISO(from)).lt('paid_at', dayStartISO(addDays(to, 1))).order('paid_at', { asc: false }).order('id', { asc: false }).limit(LIMIT + 1);
      if (st.method) q.eq('method', st.method);
      const res = await q;
      if (my !== token || !ctx.alive()) return;
      more = res.length > LIMIT;
      rows = res.slice(0, LIMIT);
      draw();
    } catch (e) {
      if (my !== token || !ctx.alive()) return;
      setHtml(out, errorState(e));
      out.querySelector('[data-retry]')?.addEventListener('click', load);
    }
  }

  function draw() {
    const active = rows.filter((p) => !p.voided_at);
    const money$ = active.filter((p) => p.method !== 'bonus');
    const totals = ['cash', 'card', 'transfer', 'other'].map((m) => [m, sum(active.filter((p) => p.method === m), (p) => p.amount)]);
    const bonus = sum(active.filter((p) => p.method === 'bonus'), (p) => p.amount);
    setHtml(out, html`
      <div class="kpis">
        <div class="kpi"><div class="v" style="font-size:28px">${som(sum(money$, (p) => p.amount))}</div><div class="l">получено деньгами · ${fmtDay(st.from)}${st.from !== st.to ? ` — ${fmtDay(st.to)}` : ''}</div></div>
        ${totals.filter(([m, v]) => v || m === 'cash' || m === 'card').slice(0, 3).map(([m, v]) => html`<div class="kpi"><div class="v" style="font-size:28px">${som(v)}</div><div class="l">${methodLabel(m).toLowerCase()}</div></div>`)}
      </div>
      ${bonus ? html`<div class="mut" style="margin:8px 2px;font-size:13.5px">Оплачено бонусами: ${money(bonus)}.</div>` : ''}
      <section class="panel" style="margin-top:14px">
        ${rows.length ? html`<div class="rows">${rows.map((p) => html`<div class="ri pay${p.voided_at ? ' void' : ''}" data-id="${p.id}">
          ${roomTag(p.room_number)}
          <span class="main">
            <span class="t"><a href="#/booking/${p.booking_id}">${p.guest_name}</a></span>
            <span class="s">${fmtDateTime(p.paid_at)} · ${methodLabel(p.method)}${p.created_by_name ? ` · ${p.created_by_name}` : ''}</span>
            ${p.note ? html`<span class="s">${p.note}</span>` : ''}
            ${p.voided_at ? html`<span class="s" style="color:var(--bad)">аннулирован: ${p.void_reason}</span>` : ''}
          </span>
          <span class="side-a pay-a"><b class="num pay-sum">${p.method === 'bonus' ? `${money(p.amount)} бон.` : som(p.amount)}</b>${!p.voided_at && isManager() ? html`<button class="btn btn-sm btn-ghost" data-act="void">Аннулировать</button>` : ''}</span>
        </div>`)}</div>`
        : emptyState('Оплат за этот период нет')}
      </section>
      ${more ? html`<div class="note warn" style="margin-top:10px">Показаны первые ${LIMIT} записей. Сузьте период, чтобы увидеть остальные.</div>` : ''}`);
  }

  function exportCsv() {
    if (!rows.length) return;
    const head = ['Дата и время', 'Бронь', 'Гость', 'Номер', 'Способ', 'Сумма', 'Статус', 'Комментарий', 'Принял'];
    const body = rows.map((p) => [fmtDateTime(p.paid_at), p.booking_id, p.guest_name, p.room_number, methodLabel(p.method), String(p.amount).replace('.', ','), p.voided_at ? `аннулирован: ${p.void_reason}` : 'действует', p.note, p.created_by_name || '']);
    downloadFile(`oplaty_${st.from}_${st.to}.csv`, toCSV([head, ...body]));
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
    if (isISO(f) && isISO(t) && t >= f) { st.from = f; st.to = t; load(); }
  };
  root.querySelector('#from').addEventListener('change', onCustom);
  root.querySelector('#to').addEventListener('change', onCustom);
  root.querySelector('#method').addEventListener('change', (e) => { st.method = e.target.value; load(); });
  on(root, 'click', '[data-act="void"]', async (e, el) => {
    const p = rows.find((x) => x.id === Number(el.closest('[data-id]').dataset.id));
    if (p && await voidPayment(p)) load();
  });

  await load();
}
