// Уборка и задания: состояние номеров, задания персоналу, закрытие номеров на ремонт.
import { S, can, canFront, staffName } from '../state.js';
import { html, setHtml, on, $, addDays, fmtDay, groupBy, isISO } from '../util.js';
import { spinner, errorState, emptyState, openModal, busy, toast, toastError, optionsHtml, confirmDialog } from '../ui.js';
import { errText } from '../api.js';
import { roomTag, hkChip } from '../components.js';
import { icon } from '../icons.js';
import { HK_STATUS, TASK_KIND, TASK_STATUS } from '../labels.js';

export default async function mount(ctx) {
  const root = ctx.root;
  const today = S.today;
  const st = { view: can('housekeeper', 'maintenance') ? 'tasks' : 'rooms', filter: 'all', tasks: 'open' };
  let board = [];
  let tasks = [];

  ctx.setActions(html`
    ${can('owner', 'manager', 'receptionist', 'housekeeper') ? html`<button class="btn btn-sm" data-act="daily" title="Создать задания на уборку в номерах, где гости остаются">${icon('refresh', 16)} Текущая уборка</button>` : ''}
    <button class="btn btn-primary btn-sm" data-act="task">${icon('plus', 16)}<span>Задание</span></button>`, {
    daily: async (el) => {
      await busy(el, async () => {
        const n = await S.api.rpc('generate_daily_tasks');
        toast(n ? `Создано заданий на текущую уборку: ${n}` : 'Новых заданий нет: все номера уже в работе');
        await load();
      });
    },
    task: async () => { if (await openTaskForm()) load(); },
  });

  async function fetchAll() {
    const [b, t] = await Promise.all([
      S.api.rpc('housekeeping_board'),
      S.api.from('tasks').select('*').order('priority').order('due_date').order('id').limit(400),
    ]);
    return { b, t };
  }

  function roomsView() {
    const dirty = board.filter((r) => r.is_active && r.housekeeping_status === 'dirty').length;
    const cleaning = board.filter((r) => r.housekeeping_status === 'cleaning').length;
    const clean = board.filter((r) => r.is_active && r.housekeeping_status === 'clean').length;
    const shown = board.filter((r) => {
      if (!r.is_active) return st.filter === 'all';
      if (st.filter === 'dirty') return r.housekeeping_status === 'dirty';
      if (st.filter === 'cleaning') return r.housekeeping_status === 'cleaning';
      if (st.filter === 'out') return r.departure_today;
      if (st.filter === 'arr') return r.arrival_today;
      return true;
    });
    const floors = groupBy(shown, (r) => r.floor);
    return html`
      <div class="toolbar">
        <div class="seg" role="group" aria-label="Фильтр номеров">
          ${[['all', 'Все'], ['dirty', `Грязные ${dirty}`], ['cleaning', `Убираются ${cleaning}`], ['out', 'Выезд'], ['arr', 'Заезд']].map(([v, l]) => html`<button data-filter="${v}" aria-pressed="${st.filter === v}">${l}</button>`)}
        </div>
        <span class="mut" style="font-size:13.5px">Чистых: ${clean}</span>
      </div>
      ${shown.length ? Object.entries(floors).map(([fl, rs]) => html`
        <div class="floor-h">${fl} этаж</div>
        <div class="rgrid">${rs.map((r) => html`<button class="rt hk-${r.housekeeping_status}${r.is_active ? '' : ' off'}" data-room="${r.id}" aria-label="Номер ${r.number}, ${HK_STATUS[r.housekeeping_status]}">
          <b>${r.number}</b><small>${r.type_name}</small>
          <span class="tags">${r.occupied ? html`<span class="tg in">живут</span>` : ''}${r.departure_today ? html`<span class="tg out">выезд</span>` : ''}${r.arrival_today ? html`<span class="tg arr">заезд</span>` : ''}${r.blocked_today ? html`<span class="tg">закрыт</span>` : ''}${!r.is_active ? html`<span class="tg">не работает</span>` : ''}</span>
        </button>`)}</div>`) : emptyState('Нет номеров по этому фильтру')}`;
  }

  function tasksView() {
    const list = tasks.filter((t) => (st.tasks === 'open' ? ['open', 'in_progress'].includes(t.status) : st.tasks === 'done' ? t.status === 'done' : true));
    const open = tasks.filter((t) => ['open', 'in_progress'].includes(t.status)).length;
    return html`
      <div class="toolbar">
        <div class="seg" role="group" aria-label="Фильтр заданий">
          ${[['open', `Открытые ${open}`], ['done', 'Выполненные'], ['all', 'Все']].map(([v, l]) => html`<button data-tf="${v}" aria-pressed="${st.tasks === v}">${l}</button>`)}
        </div>
      </div>
      ${list.length ? html`<div class="panel"><div class="rows">${list.map(taskRow)}</div></div>` : emptyState(st.tasks === 'open' ? 'Открытых заданий нет' : 'Заданий нет', 'Создайте задание кнопкой «Задание» вверху.')}`;
  }

  function taskRow(t) {
    const room = S.roomById.get(t.room_id);
    const late = t.due_date < today && ['open', 'in_progress'].includes(t.status);
    return html`<div class="ri" data-task="${t.id}">
      ${room ? roomTag(room.number) : html`<span class="roomtag off">—</span>`}
      <span class="main">
        <span class="t">${t.title} ${t.priority === 'high' ? html`<span class="chip bad">срочно</span>` : ''}</span>
        <span class="s">${TASK_KIND[t.kind] || t.kind}${t.assigned_to ? ` · ${staffName(t.assigned_to)}` : ''}${late ? ` · на ${fmtDay(t.due_date)}` : ''}${t.description ? ` · ${t.description}` : ''}</span>
        <span class="chips"><span class="chip ${t.status === 'done' ? 'ok' : t.status === 'in_progress' ? 'info' : 'warn'}">${TASK_STATUS[t.status]}</span>${late ? html`<span class="chip bad">просрочено</span>` : ''}</span>
      </span>
      <span class="side-a">
        ${t.status === 'open' ? html`<button class="btn btn-sm" data-tact="start">Взять</button>` : ''}
        ${['open', 'in_progress'].includes(t.status) ? html`<button class="btn btn-sm btn-primary" data-tact="done">Готово</button>` : ''}
        ${t.status === 'done' ? html`<button class="btn btn-sm btn-ghost" data-tact="reopen">Вернуть</button>` : ''}
        ${canFront() && ['open', 'in_progress'].includes(t.status) ? html`<button class="btn-icon" data-tact="cancel" aria-label="Отменить задание">${icon('x', 17)}</button>` : ''}
      </span>
    </div>`;
  }

  function render() {
    const dirty = board.filter((r) => r.is_active && r.housekeeping_status === 'dirty').length;
    setHtml(root, html`
      <div class="toolbar">
        <div class="seg" role="tablist" aria-label="Раздел">
          <button role="tab" data-view="rooms" aria-pressed="${st.view === 'rooms'}">Номера ${dirty ? html`<span class="badge">${dirty}</span>` : ''}</button>
          <button role="tab" data-view="tasks" aria-pressed="${st.view === 'tasks'}">Задания</button>
        </div>
      </div>
      <div id="hk-body">${st.view === 'rooms' ? roomsView() : tasksView()}</div>`);
  }

  async function load(initial = false) {
    try {
      const { b, t } = await fetchAll();
      if (!ctx.alive()) return;
      board = b; tasks = t;
      render();
    } catch (e) {
      if (!ctx.alive()) return;
      if (initial) { setHtml(root, errorState(e)); root.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(root, spinner()); load(true); }); } else toastError(e);
    }
  }

  async function setRoomStatus(room, status) {
    try {
      const out = await S.api.from('rooms').update({ housekeeping_status: status }).eq('id', room.id);
      if (!out.length) throw new Error('Нет прав менять статус номера');
      toast(`Номер ${room.number}: ${HK_STATUS[status].toLowerCase()}`);
      return true;
    } catch (e) { toastError(e); return false; }
  }

  async function roomSheet(room) {
    const canSet = can('owner', 'manager', 'receptionist', 'housekeeper');
    const canBlock = can('owner', 'manager', 'receptionist', 'maintenance');
    const m = openModal({
      title: `Номер ${room.number}`,
      size: 'sm',
      body: html`
        <p class="mut" style="margin-bottom:12px">${room.type_name} · ${room.floor} этаж · ${hkChip(room.housekeeping_status)}</p>
        <div class="stack" style="display:flex;flex-direction:column;gap:8px">
          ${canSet && room.housekeeping_status === 'dirty' ? html`<button class="btn btn-block" data-s="cleaning">Начать уборку</button>` : ''}
          ${canSet && room.housekeeping_status !== 'clean' ? html`<button class="btn btn-primary btn-block" data-s="clean">Номер убран</button>` : ''}
          ${canSet && room.housekeeping_status === 'clean' ? html`<button class="btn btn-block" data-s="dirty">Отметить грязным</button>` : ''}
          ${canSet && room.housekeeping_status === 'cleaning' ? html`<button class="btn btn-block" data-s="dirty">Вернуть в «грязный»</button>` : ''}
          <button class="btn btn-block" data-s="task">Создать задание для номера</button>
          ${canBlock ? html`<button class="btn btn-block" data-s="block">Закрыть номер (ремонт)</button>` : ''}
        </div>`,
    });
    m.el.addEventListener('click', async (e) => {
      const b = e.target instanceof Element ? e.target.closest('[data-s]') : null;
      if (!b) return;
      const act = b.dataset.s;
      m.close();
      if (act === 'task') { if (await openTaskForm({ roomId: room.id })) load(); }
      else if (act === 'block') { if (await openBlockForm(room)) load(); }
      else if (await setRoomStatus(room, act)) load();
    });
  }

  on(root, 'click', '[data-view]', (e, el) => { st.view = el.dataset.view; render(); });
  on(root, 'click', '[data-filter]', (e, el) => { st.filter = el.dataset.filter; render(); });
  on(root, 'click', '[data-tf]', (e, el) => { st.tasks = el.dataset.tf; render(); });
  on(root, 'click', '[data-room]', (e, el) => { const r = board.find((x) => x.id === Number(el.dataset.room)); if (r) roomSheet(r); });
  on(root, 'click', '[data-tact]', async (e, el) => {
    const t = tasks.find((x) => x.id === Number(el.closest('[data-task]').dataset.task));
    if (!t) return;
    const act = el.dataset.tact;
    const next = { start: 'in_progress', done: 'done', reopen: 'open', cancel: 'cancelled' }[act];
    if (act === 'cancel' && !(await confirmDialog({ title: 'Отменить задание?', text: t.title, okText: 'Отменить задание', danger: true }))) return;
    await busy(el, async () => {
      const out = await S.api.from('tasks').update({ status: next }).eq('id', t.id);
      if (!out.length) throw new Error('Нет прав на это действие');
      toast(next === 'done' ? 'Задание выполнено' : next === 'in_progress' ? 'Задание взято в работу' : next === 'cancelled' ? 'Задание отменено' : 'Задание возвращено');
      await load();
    });
  });

  await load(true);
}

// ---------- окна ----------
function openTaskForm({ roomId = null } = {}) {
  const staff = S.staffList.filter((s) => s.is_active);
  const m = openModal({
    title: 'Новое задание',
    body: html`
      <form id="tf" novalidate>
        <div class="row2">
          <label class="field"><span>Номер</span><select class="input" name="room">${optionsHtml(S.rooms.filter((r) => r.is_active).map((r) => [r.id, r.number]), roomId, { empty: 'Без номера (общее)' })}</select></label>
          <label class="field"><span>Тип</span><select class="input" name="kind">${optionsHtml(Object.entries(TASK_KIND).filter(([k]) => !['checkout_cleaning', 'stayover_cleaning'].includes(k)), roomId ? 'repair' : 'other')}</select></label>
        </div>
        <label class="field"><span>Что нужно сделать</span><input class="input" name="title" placeholder="Например, заменить лампу в санузле" autocomplete="off" required></label>
        <label class="field"><span>Подробности</span><textarea class="input" name="description" rows="2"></textarea></label>
        <div class="row3">
          <label class="field"><span>Срок</span><input class="input" type="date" name="due" value="${S.today}"></label>
          <label class="field"><span>Срочность</span><select class="input" name="priority"><option value="normal">Обычная</option><option value="high">Срочно</option></select></label>
          <label class="field"><span>Исполнитель</span><select class="input" name="assignee">${optionsHtml(staff.map((s) => [s.id, s.full_name]), '', { empty: 'Любой' })}</select></label>
        </div>
        <p class="form-err" id="tf-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Создать</button></div>
      </form>`,
  });
  const f = $('#tf', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#tf-err', m.el);
      const title = f.title.value.trim();
      if (!title) { err.textContent = 'Опишите задание.'; f.title.focus(); return; }
      const row = { title, kind: f.kind.value, description: f.description.value.trim(), priority: f.priority.value, due_date: isISO(f.due.value) ? f.due.value : S.today };
      if (f.room.value) row.room_id = Number(f.room.value);
      if (f.assignee.value) row.assigned_to = Number(f.assignee.value);
      await busy(f.querySelector('[type=submit]'), async () => {
        try { await S.api.from('tasks').insert(row); toast('Задание создано'); m.close(true); } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}

export function openBlockForm(room) {
  const m = openModal({
    title: `Закрыть номер ${room.number}`,
    size: 'sm',
    body: html`
      <form id="bk" novalidate>
        <p class="mut" style="margin-bottom:12px">В эти даты номер нельзя будет бронировать. Закрыть можно, только если на эти даты нет броней.</p>
        <div class="row2">
          <label class="field"><span>С (включительно)</span><input class="input" type="date" name="from" value="${S.today}"></label>
          <label class="field"><span>По (день открытия)</span><input class="input" type="date" name="to" value="${addDays(S.today, 1)}"></label>
        </div>
        <label class="field"><span>Причина</span><input class="input" name="reason" placeholder="Ремонт, протечка…" autocomplete="off"></label>
        <p class="form-err" id="bk-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Закрыть номер</button></div>
      </form>`,
  });
  const f = $('#bk', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#bk-err', m.el);
      if (!isISO(f.from.value) || !isISO(f.to.value) || f.to.value <= f.from.value) { err.textContent = 'Дата открытия должна быть позже даты закрытия.'; return; }
      await busy(f.querySelector('[type=submit]'), async () => {
        try { await S.api.from('room_blocks').insert({ room_id: room.id, date_from: f.from.value, date_to: f.to.value, reason: f.reason.value.trim() }); toast(`Номер ${room.number} закрыт`); m.close(true); } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}
