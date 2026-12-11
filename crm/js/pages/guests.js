// Список гостей и создание нового гостя.
import { S } from '../state.js';
import { html, setHtml, on, debounce, cleanTerm, digits, initials, $ } from '../util.js';
import { spinner, errorState, emptyState, openModal, busy, toast } from '../ui.js';
import { errText } from '../api.js';
import { icon } from '../icons.js';
import { navigate } from '../router.js';

const PAGE = 40;

export default async function mount(ctx) {
  const root = ctx.root;
  let rows = [];
  let total = 0;
  let q = '';
  let token = 0;

  ctx.setActions(html`<button class="btn btn-primary" data-act="new">${icon('plus', 18)}<span>Гость</span></button>`, {
    new: async () => { const g = await openGuestForm(); if (g?.id) navigate(`guest/${g.id}`); },
  });

  setHtml(root, html`
    <div class="toolbar"><div class="search grow">${icon('search', 18)}<input class="input" id="q" type="search" placeholder="Имя или телефон" autocomplete="off"></div></div>
    <div id="list"></div>`);
  const list = root.querySelector('#list');

  const line = (g) => html`<a class="ri" href="#/guest/${g.id}">
    <span class="avatar">${initials(g.full_name)}</span>
    <span class="main"><span class="t">${g.full_name} ${g.is_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}</span><span class="s">${g.phone || 'телефон не указан'}${g.citizenship ? ` · ${g.citizenship}` : ''}</span></span>
    ${g.bonus_balance ? html`<span class="chip info num">${g.bonus_balance} бонусов</span>` : ''}
  </a>`;

  async function load(more = false) {
    const my = ++token;
    if (!more) setHtml(list, spinner());
    try {
      const query = S.api.from('guests').select('*').count().limit(PAGE).offset(more ? rows.length : 0);
      const term = cleanTerm(q);
      if (term) {
        const d = digits(term);
        const parts = [`full_name.ilike.*${term}*`];
        if (d.length >= 3) parts.push(`phone_digits.like.*${d}*`);
        query.or(parts.join(',')).order('full_name');
      } else query.order('created_at', { asc: false }).order('id', { asc: false });
      const res = await query;
      if (my !== token || !ctx.alive()) return;
      rows = more ? rows.concat(res) : res;
      total = res.count ?? rows.length;
      setHtml(list, rows.length
        ? html`<div class="panel"><div class="rows">${rows.map(line)}</div></div><div class="mut" style="margin:10px 2px;font-size:13px">Показано ${rows.length} из ${total}</div>${rows.length < total ? html`<div style="text-align:center"><button class="btn" data-more>Показать ещё</button></div>` : ''}`
        : emptyState('Гости не найдены', term ? 'Проверьте написание или поищите по части телефона.' : 'Гости появятся после первой брони.'));
    } catch (e) {
      if (my !== token || !ctx.alive()) return;
      setHtml(list, errorState(e));
      list.querySelector('[data-retry]')?.addEventListener('click', () => load());
    }
  }
  on(root, 'click', '[data-more]', () => load(true));
  root.querySelector('#q').addEventListener('input', debounce((e) => { q = e.target.value; load(); }, 300));
  await load();
}

// создание и изменение гостя; возвращает сохранённую запись
export function openGuestForm(guest = null) {
  const g = guest || {};
  const m = openModal({
    title: guest ? 'Данные гостя' : 'Новый гость',
    body: html`
      <form id="gf" novalidate>
        <label class="field"><span>Имя и фамилия</span><input class="input" name="full_name" value="${g.full_name || ''}" autocomplete="off" required></label>
        <div class="row2">
          <label class="field"><span>Телефон</span><input class="input" name="phone" inputmode="tel" value="${g.phone || ''}" autocomplete="off"></label>
          <label class="field"><span>Почта</span><input class="input" name="email" type="email" value="${g.email || ''}" autocomplete="off"></label>
        </div>
        <div class="row3">
          <label class="field"><span>Гражданство</span><input class="input" name="citizenship" value="${g.citizenship || ''}"></label>
          <label class="field"><span>Документ</span><input class="input" name="doc_number" value="${g.doc_number || ''}"></label>
          <label class="field"><span>Дата рождения</span><input class="input" type="date" name="birth_date" value="${g.birth_date || ''}"></label>
        </div>
        <label class="field"><span>Заметка о госте</span><textarea class="input" name="notes" rows="3" placeholder="Предпочтения, особенности, важное для персонала">${g.notes || ''}</textarea></label>
        ${guest ? html`<label class="check"><input type="checkbox" name="is_blacklisted" ${g.is_blacklisted ? 'checked' : ''}><span>Чёрный список (предупреждать при бронировании)</span></label>` : ''}
        <p class="form-err" id="gf-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">${guest ? 'Сохранить' : 'Создать гостя'}</button></div>
      </form>`,
  });
  const f = $('#gf', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#gf-err', m.el);
      err.textContent = '';
      const name = f.full_name.value.trim();
      if (name.length < 2) { err.textContent = 'Укажите имя гостя.'; f.full_name.focus(); return; }
      const row = {
        full_name: name, phone: f.phone.value.trim(), email: f.email.value.trim(), citizenship: f.citizenship.value.trim(),
        doc_number: f.doc_number.value.trim(), birth_date: f.birth_date.value || null, notes: f.notes.value.trim(),
      };
      if (guest) row.is_blacklisted = f.is_blacklisted.checked;
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          const out = guest ? await S.api.from('guests').update(row).eq('id', guest.id) : await S.api.from('guests').insert(row);
          if (!out.length) throw new Error('Нет прав на изменение');
          toast(guest ? 'Данные сохранены' : 'Гость создан');
          m.close(out[0]);
        } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v));
  });
}
