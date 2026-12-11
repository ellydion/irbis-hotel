// Сотрудники (только владелец): список, приглашение, роль, отключение.
import { S, loadRef } from '../state.js';
import { html, setHtml, on, $, initials } from '../util.js';
import { spinner, errorState, emptyState, openModal, busy, toast, toastError, confirmDialog, optionsHtml } from '../ui.js';
import { errText } from '../api.js';
import { icon } from '../icons.js';
import { ROLE } from '../labels.js';

const ROLE_HINT = {
  owner: 'Видит и меняет всё, включая сотрудников и настройки.',
  manager: 'Всё, кроме сотрудников: цены, отчёты, настройки, аннулирование оплат.',
  receptionist: 'Брони, гости, оплаты, заявки с сайта, уборка. Без отчётов и цен.',
  housekeeper: 'Только уборка: состояние номеров и свои задания. Данных гостей не видит.',
  maintenance: 'Только задания и закрытие номеров на ремонт. Данных гостей не видит.',
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default async function mount(ctx) {
  const root = ctx.root;

  ctx.setActions(html`<button class="btn btn-primary btn-sm" data-act="add">${icon('plus', 16)}<span>Сотрудник</span></button>`, {
    add: async () => { if (await openStaffForm()) await reload(); },
  });

  function render() {
    const list = S.staffList.slice().sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.full_name.localeCompare(b.full_name, 'ru'));
    setHtml(root, html`
      <div class="note info" style="margin-bottom:14px">Новый сотрудник входит по почте и паролю. Пароль создаёте вы в панели Supabase: Authentication → Users → Add user (с галочкой Auto Confirm User), затем отдаёте его сотруднику. Почта должна совпадать с той, что указана здесь: при первом входе аккаунт свяжется автоматически.</div>
      ${list.length ? html`<section class="panel"><div class="rows">${list.map((s) => {
        const me = s.id === S.staff.id;
        return html`<button class="ri" data-staff="${s.id}" style="width:100%;text-align:left;background:none;border-width:0 0 1px">
          <span class="avatar">${initials(s.full_name)}</span>
          <span class="main"><span class="t">${s.full_name} ${me ? html`<span class="chip info">это вы</span>` : ''}</span>
            <span class="s">${ROLE[s.role] || s.role} · ${s.email}${s.phone ? ` · ${s.phone}` : ''}</span>
            <span class="chips">${s.is_active ? '' : html`<span class="chip bad">отключён</span>`}${s.auth_user_id ? '' : html`<span class="chip warn">ещё не входил</span>`}</span></span>
        </button>`;
      })}</div></section>` : emptyState('Сотрудников нет')}`);
  }

  async function reload() {
    try { await loadRef(['staff']); if (ctx.alive()) render(); } catch (e) { toastError(e); }
  }

  on(root, 'click', '[data-staff]', async (e, el) => {
    const s = S.staffById.get(Number(el.dataset.staff));
    if (s && await openStaffForm(s)) await reload();
  });

  setHtml(root, spinner());
  try { await loadRef(['staff']); if (ctx.alive()) render(); } catch (e) {
    if (!ctx.alive()) return;
    setHtml(root, errorState(e));
    root.querySelector('[data-retry]')?.addEventListener('click', () => ctx.navigate('staff'));
  }
}

function openStaffForm(staff = null) {
  const s = staff || {};
  const me = staff && staff.id === S.staff.id;
  const m = openModal({
    title: staff ? s.full_name : 'Новый сотрудник',
    size: 'sm',
    body: html`
      <form id="sf" novalidate>
        <label class="field"><span>Имя и фамилия</span><input class="input" name="full_name" value="${s.full_name || ''}" autocomplete="off" required></label>
        <label class="field"><span>Почта для входа</span><input class="input" name="email" type="email" value="${s.email || ''}" autocomplete="off" ${staff && s.auth_user_id ? 'readonly aria-readonly="true"' : ''} required>
          ${staff && s.auth_user_id ? html`<span class="hint">Почту входа меняют в панели Supabase.</span>` : ''}</label>
        <label class="field"><span>Телефон</span><input class="input" name="phone" inputmode="tel" value="${s.phone || ''}" autocomplete="off"></label>
        <label class="field"><span>Роль</span><select class="input" name="role" ${me ? 'disabled' : ''}>${optionsHtml(Object.entries(ROLE), s.role || 'receptionist')}</select>
          <span class="hint" id="role-hint">${ROLE_HINT[s.role || 'receptionist']}</span></label>
        ${staff ? html`<label class="check"><input type="checkbox" name="active" ${s.is_active ? 'checked' : ''} ${me ? 'disabled' : ''}><span>Работает (может входить)</span></label>` : ''}
        ${me ? html`<p class="mut" style="font-size:13px">Свою роль и доступ изменить нельзя: так вы не потеряете управление.</p>` : ''}
        <p class="form-err" id="sf-err" role="alert"></p>
        <div class="actions ${staff && !s.auth_user_id ? 'split' : ''}">
          ${staff && !s.auth_user_id ? html`<button type="button" class="btn btn-danger btn-ghost" data-del>Удалить приглашение</button>` : ''}
          <span style="display:flex;gap:8px"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">${staff ? 'Сохранить' : 'Добавить'}</button></span>
        </div>
      </form>`,
  });
  const f = $('#sf', m.el);
  const err = $('#sf-err', m.el);
  f.role.addEventListener('change', () => { $('#role-hint', m.el).textContent = ROLE_HINT[f.role.value] || ''; });
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const full_name = f.full_name.value.trim();
      const email = f.email.value.trim().toLowerCase();
      if (full_name.length < 2) { err.textContent = 'Укажите имя сотрудника.'; f.full_name.focus(); return; }
      if (!EMAIL_RE.test(email)) { err.textContent = 'Проверьте почту: она нужна для входа.'; f.email.focus(); return; }
      const row = { full_name, phone: f.phone.value.trim() };
      if (!me) row.role = f.role.value;
      if (!staff) row.email = email;
      else if (!s.auth_user_id && email !== s.email) row.email = email;
      if (staff && !me) row.is_active = f.active.checked;
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          const out = staff ? await S.api.from('staff').update(row).eq('id', s.id) : await S.api.from('staff').insert(row);
          if (!out.length) throw new Error('Нет прав на изменение');
          toast(staff ? 'Сохранено' : 'Сотрудник добавлен: создайте ему вход в Supabase (Authentication → Users)');
          m.close(true);
        } catch (x) { err.textContent = /staff_email_key|23505/.test(`${x?.code} ${x?.message}`) ? 'Сотрудник с такой почтой уже есть.' : errText(x); }
      });
    });
    f.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Удалить приглашение?', text: `${s.full_name} ещё не входил в систему. Запись будет удалена.`, okText: 'Удалить', danger: true }))) return;
      try {
        const out = await S.api.from('staff').remove().eq('id', s.id);
        if (!out.length) throw new Error('Нет прав на удаление');
        toast('Приглашение удалено');
        m.close(true);
      } catch (x) { err.textContent = errText(x); }
    });
    m.closed.then((v) => resolve(v === true));
  });
}
