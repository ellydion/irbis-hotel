// Заявки с сайта: принять, подобрать номер, отклонить.
import { S, refreshNewRequests } from '../state.js';
import { html, setHtml, on, nights, fmtDay, diffDays, ago, fmtDateTime } from '../util.js';
import { spinner, errorState, emptyState, toastError, promptDialog, confirmDialog, toast } from '../ui.js';
import { phoneActions, typeName } from '../components.js';
import { REQUEST_STATUS } from '../labels.js';
import { freeRooms } from '../data.js';
import { openConfirmRequest } from './booking-form.js';

const PAGE = 40;

export default async function mount(ctx) {
  const root = ctx.root;
  let filter = ctx.query.get('all') ? 'all' : 'new';
  let rows = [];
  let total = 0;

  ctx.setActions(html`<button class="btn btn-sm" data-act="refresh">Обновить</button>`, { refresh: () => load() });

  const card = (r) => {
    const n = diffDays(r.check_in, r.check_out);
    const isNew = r.status === 'new';
    const when = `${ago(r.created_at)} · ${fmtDateTime(r.created_at)}`;
    return html`<article class="panel" data-id="${r.id}">
      <div class="panel-h">
        <h2>${r.full_name}</h2>
        ${isNew ? html`<span class="chip new">Новая</span>` : html`<span class="chip ${r.status === 'confirmed' ? 'ok' : 'bad'}">${REQUEST_STATUS[r.status]}</span>`}
        <span class="acts mut" style="font-size:13px">${when}</span>
      </div>
      <div class="panel-b">
        <dl class="kv">
          <dt>Даты</dt><dd><b>${fmtDay(r.check_in)} → ${fmtDay(r.check_out)}</b> · ${nights(n)}</dd>
          <dt>Гости</dt><dd>${r.adults} взр.${r.children ? `, ${r.children} дет.` : ''}</dd>
          <dt>Номер</dt><dd>${r.room_type_id ? typeName(r.room_type_id) : 'любой'}${isNew ? html` <span class="mut" data-avail="${r.id}"></span>` : ''}</dd>
          <dt>Телефон</dt><dd>${r.phone}</dd>
          ${r.email ? html`<dt>Почта</dt><dd>${r.email}</dd>` : ''}
          ${r.comment ? html`<dt>Комментарий</dt><dd>${r.comment}</dd>` : ''}
          ${r.lang === 'en' ? html`<dt>Язык</dt><dd>английский</dd>` : ''}
          ${r.reject_reason ? html`<dt>Причина отказа</dt><dd>${r.reject_reason}</dd>` : ''}
          ${r.booking_id ? html`<dt>Бронь</dt><dd><a href="#/booking/${r.booking_id}">№${r.booking_id}</a></dd>` : ''}
        </dl>
        <div class="hsplit" style="margin-top:12px">${phoneActions(r.phone)}</div>
        ${isNew ? html`<div class="card-actions">
          <button class="btn btn-sm btn-danger" data-act="spam">Спам</button>
          <button class="btn btn-sm" data-act="reject">Отклонить</button>
          <button class="btn btn-sm btn-primary" data-act="confirm">Подтвердить</button></div>` : ''}
      </div>
    </article>`;
  };

  function render() {
    setHtml(root, html`
      <div class="toolbar">
        <div class="seg" role="group" aria-label="Фильтр заявок">
          <button data-f="new" aria-pressed="${filter === 'new'}">Новые${S.newRequests ? html` <span class="badge">${S.newRequests}</span>` : ''}</button>
          <button data-f="all" aria-pressed="${filter === 'all'}">Все</button>
        </div>
      </div>
      ${rows.length ? html`<div class="stack">${rows.map(card)}</div>` : emptyState(filter === 'new' ? 'Новых заявок нет' : 'Заявок пока нет', 'Когда гость оставит заявку на сайте, она появится здесь.')}
      ${rows.length < total ? html`<div style="text-align:center;margin-top:14px"><button class="btn" data-act="more">Показать ещё</button></div>` : ''}`);
    if (filter === 'new') fillAvailability();
  }

  async function fillAvailability() {
    for (const r of rows.filter((x) => x.status === 'new')) {
      try {
        const free = await freeRooms(r.check_in, r.check_out);
        const el = root.querySelector(`[data-avail="${r.id}"]`);
        if (!el) continue;
        const ofType = r.room_type_id ? free.filter((x) => x.type_id === r.room_type_id).length : free.length;
        el.textContent = ofType ? `— свободно ${ofType}` : '— свободных нет';
        el.style.color = ofType ? 'var(--ok)' : 'var(--bad)';
        el.style.fontWeight = '500';
      } catch { /* без подсказки */ }
    }
  }

  async function load(more = false) {
    try {
      const q = S.api.from('booking_requests').select('*').count().limit(PAGE).offset(more ? rows.length : 0);
      if (filter === 'new') q.eq('status', 'new').order('created_at'); else q.order('created_at', { asc: false });
      const res = await q;
      rows = more ? rows.concat(res) : res;
      total = res.count ?? rows.length;
      if (filter === 'new') { S.newRequests = total; document.dispatchEvent(new CustomEvent('irbis:badges')); }
      if (ctx.alive()) render();
    } catch (e) {
      if (ctx.alive()) { setHtml(root, errorState(e)); root.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(root, spinner()); load(); }); }
    }
  }

  async function setStatus(r, status, extra = {}) {
    try {
      const out = await S.api.from('booking_requests').update({ status, ...extra }).eq('id', r.id);
      if (!out.length) throw new Error('Нет доступа');
      toast(status === 'rejected' ? 'Заявка отклонена' : 'Заявка отмечена как спам');
      await load();
      refreshNewRequests();
    } catch (e) { toastError(e); }
  }

  on(root, 'click', '[data-f]', (e, el) => { filter = el.dataset.f; load(); });
  on(root, 'click', '[data-act]', async (e, el) => {
    const act = el.dataset.act;
    if (act === 'more') { load(true); return; }
    const r = rows.find((x) => x.id === Number(el.closest('[data-id]')?.dataset.id));
    if (!r) return;
    if (act === 'confirm') {
      const res = await openConfirmRequest(r);
      if (res?.id) { await load(); refreshNewRequests(); }
    } else if (act === 'reject') {
      const reason = await promptDialog({ title: `Отклонить заявку: ${r.full_name}`, label: 'Причина (увидите только вы)', placeholder: 'Например, нет мест на эти даты', okText: 'Отклонить', required: false });
      if (reason !== undefined) await setStatus(r, 'rejected', { reject_reason: reason });
    } else if (act === 'spam') {
      if (await confirmDialog({ title: 'Это спам?', text: 'Заявка будет скрыта из списка новых.', okText: 'Да, спам', danger: true })) await setStatus(r, 'spam');
    }
  });

  await load();
}
