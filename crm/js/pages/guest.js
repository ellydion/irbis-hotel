// Карточка гостя: контакты, бонусы, история броней.
import { S, can, isManager } from '../state.js';
import { html, setHtml, on, $, som, fmtDMY, fmtDateTime, parseNum, initials, plural } from '../util.js';
import { spinner, errorState, emptyState, openModal, busy, toast, toastError, confirmDialog } from '../ui.js';
import { errText } from '../api.js';
import { phoneActions } from '../components.js';
import { bookingLine } from '../components.js';
import { LOYALTY_KIND } from '../labels.js';
import { navigate } from '../router.js';
import { openGuestForm } from './guests.js';
import { openBookingForm } from './booking-form.js';

export default async function mount(ctx) {
  const root = ctx.root;
  const id = Number(ctx.params[0]);
  let d = null;
  if (!Number.isInteger(id)) { setHtml(root, errorState(new Error('Неверный номер гостя'))); return; }

  async function fetchAll() {
    const rows = await S.api.from('guests').select('*').eq('id', id).limit(1);
    if (!rows.length) return null;
    const [bookings, loyalty] = await Promise.all([
      S.api.from('v_bookings').select('*').eq('guest_id', id).order('check_in', { asc: false }).limit(100),
      S.api.from('loyalty_transactions').select('*').eq('guest_id', id).order('id', { asc: false }).limit(60),
    ]);
    return { g: rows[0], bookings, loyalty };
  }

  function render() {
    const { g, bookings, loyalty } = d;
    ctx.setTitle(g.full_name);
    ctx.setActions(html`<button class="btn btn-primary" data-act="book">Новая бронь</button>`, {
      book: async () => { const r = await openBookingForm({ guest: g }); if (r?.id) navigate(`booking/${r.id}`); },
    });
    const live = bookings.filter((b) => ['confirmed', 'checked_in', 'checked_out'].includes(b.status));
    const spent = live.reduce((a, b) => a + Number(b.paid_money || 0), 0);
    setHtml(root, html`
      <section class="panel"><div class="panel-b">
        <div class="bk-head">
          <span class="avatar" style="width:46px;height:46px;font-size:16px">${initials(g.full_name)}</span>
          <div class="grow"><div style="font:500 20px/1.25 var(--f-disp)">${g.full_name}</div>
            <div class="mut">${g.phone || 'телефон не указан'}${g.email ? ` · ${g.email}` : ''}</div></div>
          ${g.is_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}
        </div>
        <div class="hsplit" style="margin-top:14px">${phoneActions(g.phone)}<button class="btn btn-sm" data-act="edit">Изменить</button></div>
        ${g.is_blacklisted ? html`<div class="note bad" style="margin-top:12px">Гость в чёрном списке. ${g.notes ? `Заметка: ${g.notes}` : 'Причина в заметке не указана.'}</div>` : ''}
      </div></section>

      <div class="kpis" style="margin-top:14px">
        <div class="kpi"><div class="v">${g.bonus_balance}</div><div class="l">бонусов на счёте</div></div>
        <div class="kpi"><div class="v">${live.length}</div><div class="l">${plural(live.length, 'бронь', 'брони', 'броней')} всего</div></div>
        <div class="kpi"><div class="v" style="font-size:26px">${som(spent)}</div><div class="l">оплачено за всё время</div></div>
        <div class="kpi"><div class="v" style="font-size:26px">${bookings[0] ? fmtDMY(bookings[0].check_in) : '—'}</div><div class="l">последний заезд</div></div>
      </div>

      <div class="cols" style="margin-top:14px">
        <section class="panel"><div class="panel-h"><h2>Брони</h2></div>
          ${bookings.length ? html`<div class="rows">${bookings.map((b) => bookingLine(b, { showGuest: false }))}</div>` : emptyState('Броней пока нет')}
        </section>
        <div class="stack">
          <section class="panel"><div class="panel-h"><h2>Бонусы</h2>${isManager() ? html`<span class="acts"><button class="btn btn-sm" data-act="adjust">Корректировка</button></span>` : ''}</div>
            ${loyalty.length ? html`<div class="rows">${loyalty.map((t) => html`<div class="ri" style="min-height:0;padding:9px 16px"><span class="main"><span class="t" style="font-weight:400">${LOYALTY_KIND[t.kind] || t.kind}${t.note && t.kind === 'adjust' ? html` · <span class="mut">${t.note}</span>` : ''}</span><span class="s" style="margin:0">${fmtDateTime(t.created_at)}${t.booking_id ? html` · <a href="#/booking/${t.booking_id}">бронь №${t.booking_id}</a>` : ''}</span></span><b class="num" style="color:${t.points > 0 ? 'var(--ok)' : 'var(--bad)'}">${t.points > 0 ? '+' : '−'}${Math.abs(t.points)}</b></div>`)}</div>` : emptyState('Операций с бонусами не было')}
          </section>
          <section class="panel"><div class="panel-h"><h2>О госте</h2></div><div class="panel-b">
            <dl class="kv">
              <dt>Гражданство</dt><dd>${g.citizenship || '—'}</dd>
              <dt>Документ</dt><dd>${g.doc_number || '—'}</dd>
              <dt>Дата рождения</dt><dd>${g.birth_date ? fmtDMY(g.birth_date) : '—'}</dd>
              <dt>Заметка</dt><dd style="white-space:pre-wrap">${g.notes || '—'}</dd>
              <dt>В базе с</dt><dd>${fmtDateTime(g.created_at)}</dd>
            </dl>
            ${can('owner') && !bookings.length ? html`<div class="actions"><button class="btn btn-sm btn-danger" data-act="delete">Удалить гостя</button></div>` : ''}
          </div></section>
        </div>
      </div>`);
  }

  async function reload(initial = false) {
    try {
      const data = await fetchAll();
      if (!ctx.alive()) return;
      if (!data) { setHtml(root, html`<div class="empty"><div class="empty-t">Гость не найден</div><a class="btn" href="#/guests">К списку гостей</a></div>`); return; }
      d = data; render();
    } catch (e) {
      if (!ctx.alive()) return;
      if (initial) { setHtml(root, errorState(e)); root.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(root, spinner()); reload(true); }); } else toastError(e);
    }
  }

  on(root, 'click', '[data-act]', async (e, el) => {
    const act = el.dataset.act;
    if (act === 'edit') { if (await openGuestForm(d.g)) reload(); }
    else if (act === 'adjust') { if (await adjustBonus(d.g)) reload(); }
    else if (act === 'delete') {
      if (await confirmDialog({ title: 'Удалить гостя?', text: `${d.g.full_name} будет удалён из базы. Это нельзя отменить.`, okText: 'Удалить', danger: true })) {
        try { await S.api.from('guests').remove().eq('id', d.g.id); toast('Гость удалён'); navigate('guests'); } catch (x) { toastError(x); }
      }
    }
  });
  await reload(true);
}

function adjustBonus(g) {
  const m = openModal({
    title: 'Корректировка бонусов',
    size: 'sm',
    body: html`
      <form id="af" novalidate>
        <div class="note" style="margin-bottom:12px">${g.full_name}: сейчас <b>${g.bonus_balance}</b> бонусов</div>
        <label class="field"><span>Сколько добавить или списать</span><input class="input" name="points" inputmode="numeric" placeholder="например, 200 или −100" required><span class="hint">Минус — списать. Бонусы только целыми числами.</span></label>
        <label class="field"><span>Причина</span><input class="input" name="note" placeholder="Подарок, исправление ошибки…" required autocomplete="off"></label>
        <p class="form-err" id="af-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Записать</button></div>
      </form>`,
  });
  const f = $('#af', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#af-err', m.el);
      const points = parseNum(String(f.points.value).replace('−', '-'));
      const note = f.note.value.trim();
      if (!Number.isInteger(points) || points === 0) { err.textContent = 'Введите целое число, не ноль.'; return; }
      if (!note) { err.textContent = 'Укажите причину.'; return; }
      if (g.bonus_balance + points < 0) { err.textContent = `На счёте только ${g.bonus_balance} бонусов.`; return; }
      await busy(f.querySelector('[type=submit]'), async () => {
        try { await S.api.from('loyalty_transactions').insert({ guest_id: g.id, kind: 'adjust', points, note }); toast('Бонусы обновлены'); m.close(true); } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}
