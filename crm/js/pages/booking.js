// Карточка брони: статус, счёт, оплаты, услуги, гость, история.
import { S, isManager, staffName } from '../state.js';
import { html, setHtml, on, $, som, money, nights, fmtDay, fmtDayWd, fmtDateTime, addDays, isISO, parseNum, sum } from '../util.js';
import { spinner, errorState, toastError, toast, confirmDialog, openModal, busy, optionsHtml } from '../ui.js';
import { errText } from '../api.js';
import { statusChip, balanceChip, roomTag, phoneActions, sourceLabel, methodLabel } from '../components.js';
import { icon } from '../icons.js';
import { getBooking } from '../data.js';

import { SOURCE, FIELD, BOOKING_STATUS } from '../labels.js';
import { checkIn, checkOut, cancelBooking, markNoShow, restoreBooking, reopenBooking, patchBooking } from '../actions.js';
import { openPaymentForm, openChargeForm, voidPayment } from './payment-form.js';
import { mountRoomPicker } from './booking-form.js';

export default async function mount(ctx) {
  const root = ctx.root;
  const id = Number(ctx.params[0]);
  if (!Number.isInteger(id)) { setHtml(root, errorState(new Error('Неверный номер брони'))); return; }
  let d = null;

  ctx.setTitle(`Бронь №${id}`);

  async function fetchAll() {
    const b = await getBooking(id);
    if (!b) return null;
    const [payments, charges, guestRows, loyalty, history] = await Promise.all([
      S.api.from('payments').select('*').eq('booking_id', id).order('paid_at').order('id'),
      S.api.from('booking_charges').select('*').eq('booking_id', id).order('id'),
      S.api.from('guests').select('*').eq('id', b.guest_id).limit(1),
      S.api.from('loyalty_transactions').select('*').eq('booking_id', id).order('id'),
      isManager() ? S.api.from('audit_log').select('*').eq('table_name', 'bookings').eq('row_id', id).order('at', { asc: false }).limit(15) : Promise.resolve([]),
    ]);
    return { b, payments, charges, guest: guestRows[0], loyalty, history };
  }

  function actionButtons(b) {
    const today = S.today;
    const out = [];
    if (b.status === 'confirmed') {
      if (b.check_in <= today) out.push(html`<button class="btn btn-primary" data-act="in">Заселить</button>`);
      out.push(html`<button class="btn" data-act="edit">Изменить</button>`);
      if (b.check_in < today) out.push(html`<button class="btn" data-act="noshow">Не заехал</button>`);
      out.push(html`<button class="btn btn-danger" data-act="cancel">Отменить</button>`);
    } else if (b.status === 'checked_in') {
      out.push(html`<button class="btn btn-dark" data-act="out">Выселить</button>`);
      out.push(html`<button class="btn" data-act="edit">Изменить</button>`);
    } else if (b.status === 'checked_out') {
      if (isManager()) { out.push(html`<button class="btn" data-act="edit">Изменить</button>`); out.push(html`<button class="btn" data-act="reopen">Вернуть в проживание</button>`); }
    } else if (isManager()) {
      out.push(html`<button class="btn" data-act="restore">Вернуть бронь</button>`);
    }
    return out;
  }

  function render() {
    const { b, payments, charges, guest, loyalty, history } = d;
    const active = payments.filter((p) => !p.voided_at);
    const bal = Number(b.balance) || 0;
    const byMethod = ['cash', 'card', 'transfer', 'other'].map((m) => [m, sum(active.filter((p) => p.method === m), (p) => p.amount)]).filter(([, v]) => v);
    const accrued = sum(loyalty.filter((t) => t.kind === 'accrual' || t.kind === 'accrual_reversal'), (t) => t.points);
    const spent = sum(loyalty.filter((t) => t.kind === 'redeem' || t.kind === 'redeem_reversal'), (t) => -t.points);
    const canPay = !['cancelled', 'no_show'].includes(b.status);
    ctx.setTitle(`Бронь №${b.id}`);
    setHtml(root, html`
      <section class="panel">
        <div class="panel-b">
          <div class="bk-head">
            ${roomTag(b.room_number)}
            <div class="grow">
              <div style="font:500 19px/1.25 var(--f-disp)">${b.guest_name}</div>
              <div class="mut">${fmtDayWd(b.check_in)} → ${fmtDayWd(b.check_out)} · ${nights(b.nights)} · ${b.room_type_name}</div>
            </div>
            ${statusChip(b.status)}
          </div>
          <div class="hsplit" style="margin-top:14px">${actionButtons(b)}</div>
          ${b.status === 'confirmed' && b.check_in < S.today ? html`<div class="note warn" style="margin-top:12px">Гость должен был заехать ${fmtDay(b.check_in)}. Заселите его или отметьте «Не заехал».</div>` : ''}
          ${b.status === 'checked_in' && b.check_out <= S.today ? html`<div class="note warn" style="margin-top:12px">Выезд по брони ${b.check_out === S.today ? 'сегодня' : `был ${fmtDay(b.check_out)}`}.</div>` : ''}
          ${b.guest_blacklisted ? html`<div class="note bad" style="margin-top:12px"><b>Гость в чёрном списке.</b> Проверьте заметку в карточке гостя.</div>` : ''}
        </div>
      </section>

      <div class="cols" style="margin-top:14px">
        <div class="stack">
          <section class="panel">
            <div class="panel-h"><h2>Счёт</h2>${balanceChip(b)}<span class="acts">${canPay ? html`<button class="btn btn-sm" data-act="charge">${icon('plus', 15)} Услуга</button>` : ''}</span></div>
            <div class="panel-b">
              <div class="sumline"><span>Проживание: ${nights(b.nights)} × ${money(b.price_per_night)}</span><span class="num">${som(b.nights * b.price_per_night)}</span></div>
              ${Number(b.discount) ? html`<div class="sumline"><span>Скидка</span><span class="num">−${som(b.discount)}</span></div>` : ''}
              ${charges.map((c) => html`<div class="sumline"><span>${c.title}${c.quantity > 1 ? ` × ${c.quantity}` : ''} ${isManager() ? html`<button class="btn-icon" style="width:26px;height:26px;vertical-align:middle" data-act="delcharge" data-id="${c.id}" aria-label="Удалить услугу «${c.title}»">${icon('x', 15)}</button>` : ''}</span><span class="num">${som(c.amount)}</span></div>`)}
              <div class="sumline total"><span>Итого</span><span class="num">${som(b.total_due)}</span></div>
              <div class="sumline"><span>Оплачено деньгами${byMethod.length ? html` <span class="mut">(${byMethod.map(([m, v]) => `${methodLabel(m).toLowerCase()} ${money(v)}`).join(', ')})</span>` : ''}</span><span class="num">${som(b.paid_money)}</span></div>
              ${Number(b.paid_bonus) ? html`<div class="sumline"><span>Оплачено бонусами</span><span class="num">${money(b.paid_bonus)}</span></div>` : ''}
              <div class="sumline due ${bal > 0.005 ? 'bad' : 'ok'}"><span>${bal < -0.005 ? 'Переплата' : bal > 0.005 ? 'Остаток к оплате' : 'Остаток'}</span><span class="num">${som(Math.abs(bal))}</span></div>
              ${canPay ? html`<div class="hsplit" style="margin-top:12px">
                ${bal > 0.005 || b.status !== 'checked_out' ? html`<button class="btn btn-primary" data-act="pay">Принять оплату</button>` : ''}
              </div>` : ''}
              ${accrued || spent ? html`<div class="mut" style="font-size:13.5px;margin-top:10px">${accrued ? `Начислено бонусов: ${accrued}. ` : ''}${spent ? `Списано бонусов: ${spent}.` : ''}</div>` : b.status === 'checked_in' && S.settings?.loyalty_enabled ? html`<div class="mut" style="font-size:13.5px;margin-top:10px">Бонусы (${S.settings.loyalty_percent}% от оплаченного) начислятся при выезде.</div>` : ''}
            </div>
          </section>

          <section class="panel">
            <div class="panel-h"><h2>Платежи</h2></div>
            ${payments.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Когда</th><th>Способ</th><th class="r">Сумма</th><th>Кто принял</th><th></th></tr></thead><tbody>
              ${payments.map((p) => html`<tr class="${p.voided_at ? 'void' : ''}">
                <td class="nowrap">${fmtDateTime(p.paid_at)}</td>
                <td>${methodLabel(p.method)}${p.note ? html`<div class="mut" style="font-size:12.5px;text-decoration:none">${p.note}</div>` : ''}${p.voided_at ? html`<div style="font-size:12.5px;color:var(--bad);text-decoration:none">аннулирован: ${p.void_reason}</div>` : ''}</td>
                <td class="r">${p.method === 'bonus' ? `${money(p.amount)} бон.` : som(p.amount)}</td>
                <td>${staffName(p.created_by) || '—'}</td>
                <td class="r">${!p.voided_at && isManager() ? html`<button class="btn btn-sm btn-ghost" data-act="void" data-id="${p.id}">Аннулировать</button>` : ''}</td>
              </tr>`)}
            </tbody></table></div>` : html`<div class="empty"><div class="empty-h">Платежей пока нет</div></div>`}
          </section>
        </div>

        <div class="stack">
          <section class="panel">
            <div class="panel-h"><h2>Гость</h2><span class="acts"><a class="btn btn-sm" href="#/guest/${b.guest_id}">Карточка</a></span></div>
            <div class="panel-b">
              <div style="font-weight:500;font-size:16px">${guest?.full_name}</div>
              <dl class="kv" style="margin-top:8px">
                <dt>Телефон</dt><dd>${guest?.phone || '—'}</dd>
                ${guest?.email ? html`<dt>Почта</dt><dd>${guest.email}</dd>` : ''}
                ${guest?.citizenship ? html`<dt>Гражданство</dt><dd>${guest.citizenship}</dd>` : ''}
                <dt>Бонусов</dt><dd><b>${guest?.bonus_balance ?? 0}</b></dd>
                ${guest?.notes ? html`<dt>О госте</dt><dd>${guest.notes}</dd>` : ''}
              </dl>
              ${guest?.phone ? html`<div class="hsplit" style="margin-top:12px">${phoneActions(guest.phone)}</div>` : ''}
            </div>
          </section>
          <section class="panel">
            <div class="panel-h"><h2>О брони</h2></div>
            <div class="panel-b">
              <dl class="kv">
                <dt>Гости</dt><dd>${b.adults} взр.${b.children ? `, ${b.children} дет.` : ''}</dd>
                <dt>Источник</dt><dd>${sourceLabel(b.source)}</dd>
                <dt>Создана</dt><dd>${fmtDateTime(b.created_at)}${staffName(b.created_by) ? ` · ${staffName(b.created_by)}` : ''}</dd>
                ${b.checked_in_at ? html`<dt>Заселён</dt><dd>${fmtDateTime(b.checked_in_at)}</dd>` : ''}
                ${b.checked_out_at ? html`<dt>Выселен</dt><dd>${fmtDateTime(b.checked_out_at)}</dd>` : ''}
                ${b.request_id ? html`<dt>Заявка</dt><dd>с сайта №${b.request_id}</dd>` : ''}
                <dt>Заметка</dt><dd style="white-space:pre-wrap">${b.notes || '—'}</dd>
              </dl>
            </div>
          </section>
          ${history.length ? html`<section class="panel"><div class="panel-h"><h2>История</h2></div><div class="rows">${history.map(historyRow)}</div></section>` : ''}
        </div>
      </div>`);
  }

  function historyRow(h) {
    const who = staffName(h.actor) || 'система';
    let what = '';
    if (h.action === 'insert') what = 'создана';
    else if (h.action === 'delete') what = 'удалена';
    else what = Object.entries(h.data || {}).map(([k, v]) => `${FIELD[k] || k}: ${fmtVal(k, v?.[0])} → ${fmtVal(k, v?.[1])}`).join('; ');
    return html`<div class="ri" style="min-height:0;padding:9px 16px"><span class="main"><span class="s" style="margin:0"><b>${who}</b> · ${fmtDateTime(h.at)}</span><span class="diff">${what}</span></span></div>`;
  }
  function fmtVal(k, v) {
    if (v == null || v === '') return '—';
    if (k === 'status') return BOOKING_STATUS[v] || v;
    if (k === 'source') return SOURCE[v] || v;
    if (k === 'room_id') return S.roomById.get(v)?.number || v;
    if (/^\d{4}-\d{2}-\d{2}T/.test(String(v))) return fmtDateTime(v);
    return String(v).length > 40 ? `${String(v).slice(0, 40)}…` : String(v);
  }

  async function reload(initial = false) {
    try {
      const data = await fetchAll();
      if (!ctx.alive()) return;
      if (!data) { setHtml(root, html`<div class="empty"><div class="empty-t">Бронь не найдена</div><div class="empty-h">Возможно, у вас нет доступа или бронь удалена.</div><a class="btn" href="#/bookings">К списку броней</a></div>`); return; }
      d = data; render();
    } catch (e) {
      if (!ctx.alive()) return;
      if (initial) { setHtml(root, errorState(e)); root.querySelector('[data-retry]')?.addEventListener('click', () => { setHtml(root, spinner()); reload(true); }); } else toastError(e);
    }
  }

  on(root, 'click', '[data-act]', async (e, el) => {
    if (!d) return;
    const { b, payments, charges } = d;
    const act = el.dataset.act;
    let changed = false;
    if (act === 'in') changed = await checkIn(b);
    else if (act === 'out') changed = await checkOut(b);
    else if (act === 'cancel') changed = await cancelBooking(b);
    else if (act === 'noshow') changed = await markNoShow(b);
    else if (act === 'restore') changed = await restoreBooking(b);
    else if (act === 'reopen') changed = await reopenBooking(b);
    else if (act === 'pay') changed = await openPaymentForm(b);
    else if (act === 'charge') changed = await openChargeForm(b);
    else if (act === 'edit') changed = await openEditForm(b);
    else if (act === 'void') changed = await voidPayment(payments.find((p) => p.id === Number(el.dataset.id)));
    else if (act === 'delcharge') {
      const c = charges.find((x) => x.id === Number(el.dataset.id));
      if (c && await confirmDialog({ title: 'Удалить услугу?', text: `«${c.title}» на ${som(c.amount)} будет убрана из счёта.`, okText: 'Удалить', danger: true })) {
        try { await S.api.from('booking_charges').remove().eq('id', c.id); toast('Услуга удалена'); changed = true; } catch (x) { toastError(x); }
      }
    }
    if (changed) reload();
  });

  await reload(true);
}

// ---------- изменение брони ----------
function openEditForm(b) {
  const m = openModal({
    title: `Изменить бронь №${b.id}`,
    size: 'lg',
    body: html`
      <form id="ef" novalidate>
        <div class="row2">
          <label class="field"><span>Заезд</span><input class="input" type="date" name="ci" value="${b.check_in}"></label>
          <label class="field"><span>Выезд</span><input class="input" type="date" name="co" value="${b.check_out}"></label>
        </div>
        <div class="field"><span>Номер (сейчас ${b.room_number})</span><div id="ef-rooms"></div></div>
        <div class="row3">
          <label class="field"><span>Взрослых</span><input class="input" type="number" name="adults" min="1" max="20" value="${b.adults}"></label>
          <label class="field"><span>Детей</span><input class="input" type="number" name="children" min="0" max="20" value="${b.children}"></label>
          <label class="field"><span>Источник</span><select class="input" name="source">${optionsHtml(Object.entries(SOURCE), b.source)}</select></label>
        </div>
        <div class="row2">
          <label class="field"><span>Цена за ночь</span><input class="input" name="price" inputmode="decimal" value="${b.price_per_night}"></label>
          <label class="field"><span>Скидка на весь срок</span><input class="input" name="discount" inputmode="decimal" value="${b.discount}"></label>
        </div>
        <label class="field"><span>Заметка</span><textarea class="input" name="notes" rows="3">${b.notes}</textarea></label>
        <p class="form-err" id="ef-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Сохранить</button></div>
      </form>`,
  });
  const f = $('#ef', m.el);
  let roomId = b.room_id;
  const picker = mountRoomPicker($('#ef-rooms', m.el), {
    getRange: () => ({ ci: f.ci.value, co: f.co.value }), excludeBookingId: b.id, selected: b.room_id,
    onPick: (rid) => { roomId = rid; },
  });
  const onDates = () => { if (isISO(f.ci.value) && isISO(f.co.value) && f.co.value <= f.ci.value) f.co.value = addDays(f.ci.value, 1); picker.refresh(); };
  f.ci.addEventListener('change', onDates);
  f.co.addEventListener('change', onDates);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#ef-err', m.el);
      err.textContent = '';
      const price = parseNum(f.price.value);
      const discount = parseNum(f.discount.value) || 0;
      if (!isISO(f.ci.value) || !isISO(f.co.value) || f.co.value <= f.ci.value) { err.textContent = 'Проверьте даты: выезд должен быть позже заезда.'; return; }
      if (!roomId) { err.textContent = 'Выберите номер.'; return; }
      if (!(price >= 0)) { err.textContent = 'Цена за ночь указана неверно.'; return; }
      if (!(discount >= 0)) { err.textContent = 'Скидка указана неверно.'; return; }
      const next = { check_in: f.ci.value, check_out: f.co.value, room_id: roomId, adults: parseInt(f.adults.value, 10) || 1, children: parseInt(f.children.value, 10) || 0, source: f.source.value, price_per_night: price, discount, notes: f.notes.value.trim() };
      const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => String(v) !== String(b[k])));
      if (!Object.keys(patch).length) { m.close(false); return; }
      await busy(f.querySelector('[type=submit]'), async () => {
        try { await patchBooking(b.id, patch); toast('Бронь обновлена'); m.close(true); } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}
