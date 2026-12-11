// Окно «Новая бронь», выбор номера и подтверждение заявки.
import { S } from '../state.js';
import { html, setHtml, $, debounce, addDays, diffDays, som, parseNum, money, nights, fmtDay, wd, isISO } from '../util.js';
import { openModal, busy, toast, optionsHtml } from '../ui.js';
import { errText } from '../api.js';
import { icon } from '../icons.js';
import { freeRooms, searchGuests } from '../data.js';
import { SOURCE, METHOD } from '../labels.js';

export const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

// ---------- выбор свободного номера ----------
export function mountRoomPicker(box, { getRange, onPick, excludeBookingId = null, preferType = '', selected = null }) {
  let rooms = [];
  let sel = selected;
  let typeId = preferType ? String(preferType) : '';
  let token = 0;
  setHtml(box, html`
    <div class="inline-form" style="margin-bottom:8px">
      <label class="field grow"><span>Тип номера</span>
        <select class="input" data-type>${optionsHtml(S.types.filter((t) => t.is_active).map((t) => [t.id, `${t.name_ru} · ${money(t.base_price)}`]), typeId, { empty: 'Любой тип' })}</select></label>
    </div>
    <div data-list></div>`);
  const list = $('[data-list]', box);
  async function refresh() {
    const my = ++token;
    const { ci, co } = getRange();
    if (!isISO(ci) || !isISO(co) || co <= ci) { setHtml(list, html`<div class="note">Выберите даты заезда и выезда, чтобы увидеть свободные номера.</div>`); return; }
    setHtml(list, html`<div class="loading"><span class="spin"></span>Проверяю занятость…</div>`);
    try {
      rooms = await freeRooms(ci, co, { excludeBookingId });
    } catch (e) { if (my === token) setHtml(list, html`<div class="note bad">${errText(e)}</div>`); return; }
    if (my !== token) return;
    draw();
  }
  function draw() {
    const shown = rooms.filter((r) => !typeId || String(r.type_id) === typeId);
    if (sel && !shown.some((r) => r.id === sel)) { sel = null; onPick?.(null); }
    if (!shown.length) { setHtml(list, html`<div class="note warn">На эти даты свободных номеров${typeId ? ' этого типа' : ''} нет.</div>`); return; }
    const byFloor = new Map();
    shown.forEach((r) => { if (!byFloor.has(r.floor)) byFloor.set(r.floor, []); byFloor.get(r.floor).push(r); });
    setHtml(list, html`
      <div class="mut" style="font-size:13px;margin-bottom:4px">Свободно: ${shown.length}</div>
      ${[...byFloor.entries()].map(([fl, rs]) => html`
        <div class="floor-h">${fl} этаж</div>
        <div class="avail">${rs.map((r) => html`<button type="button" data-room="${r.id}" aria-pressed="${r.id === sel}" title="${S.typeById.get(r.type_id)?.name_ru || ''}">${r.number}</button>`)}</div>`)}`);
  }
  box.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-room]') : null;
    if (!b) return;
    sel = Number(b.dataset.room);
    list.querySelectorAll('[data-room]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.room) === sel)));
    onPick?.(sel);
  });
  $('[data-type]', box).addEventListener('change', (e) => { typeId = e.target.value; draw(); });
  refresh();
  return {
    refresh,
    value: () => sel,
    setSelected(id) { sel = id; draw(); },
    setType(t) { typeId = t ? String(t) : ''; const s = $('[data-type]', box); if (s) s.value = typeId; draw(); },
  };
}

// ---------- новая бронь ----------
// opts: { roomId, checkIn, checkOut, guest } -> Promise<{id}|undefined>
export async function openBookingForm(opts = {}) {
  const today = S.today;
  const st = { guest: opts.guest || null, mode: opts.guest ? 'chosen' : 'pick', roomId: opts.roomId || null, priceTouched: false };
  const ci0 = opts.checkIn || today;
  const co0 = opts.checkOut || addDays(ci0, 1);
  const m = openModal({
    title: 'Новая бронь',
    size: 'lg',
    body: html`
      <form id="bf" novalidate>
        <div class="field"><span>Гость</span><div id="bf-guest"></div></div>
        <div class="row2">
          <label class="field"><span>Заезд</span><input class="input" type="date" name="ci" value="${ci0}" required></label>
          <label class="field"><span>Выезд</span><input class="input" type="date" name="co" value="${co0}" required></label>
        </div>
        <div class="mut" id="bf-nights" style="margin:-4px 0 10px;font-size:13.5px"></div>
        <div class="field"><span>Номер</span><div id="bf-rooms"></div></div>
        <div class="row3">
          <label class="field"><span>Взрослых</span><input class="input" type="number" name="adults" min="1" max="20" value="2" inputmode="numeric"></label>
          <label class="field"><span>Детей</span><input class="input" type="number" name="children" min="0" max="20" value="0" inputmode="numeric"></label>
          <label class="field"><span>Откуда бронь</span><select class="input" name="source">${optionsHtml(Object.entries(SOURCE), 'phone')}</select></label>
        </div>
        <div class="row2">
          <label class="field"><span>Цена за ночь</span><input class="input" name="price" inputmode="decimal" placeholder="по тарифу"></label>
          <label class="field"><span>Скидка на весь срок</span><input class="input" name="discount" inputmode="decimal" placeholder="0"></label>
        </div>
        <div class="note" id="bf-total" style="margin-bottom:12px"></div>
        <label class="field"><span>Заметка</span><textarea class="input" name="notes" rows="2" placeholder="Пожелания гостя, особенности"></textarea></label>
        <label class="check" id="bf-now-wrap" hidden><input type="checkbox" name="now"><span>Заселить сразу</span></label>
        <details class="field" style="margin-top:6px"><summary style="cursor:pointer;font-weight:500;color:var(--ink-2)">Принять предоплату сейчас</summary>
          <div class="row2" style="margin-top:8px">
            <label class="field"><span>Сумма</span><input class="input" name="prepay" inputmode="decimal" placeholder="0"></label>
            <label class="field"><span>Способ</span><select class="input" name="pmethod">${optionsHtml(Object.entries(METHOD).filter(([k]) => k !== 'bonus'), 'cash')}</select></label>
          </div>
        </details>
        <p class="form-err" id="bf-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Создать бронь</button></div>
      </form>`,
  });
  const f = $('#bf', m.el);
  const err = $('#bf-err', m.el);

  // --- гость ---
  const gbox = $('#bf-guest', m.el);
  function drawGuest() {
    if (st.mode === 'chosen' && st.guest) {
      const g = st.guest;
      setHtml(gbox, html`
        <div class="note ${g.is_blacklisted ? 'bad' : ''}" style="display:flex;gap:10px;align-items:center">
          <span class="grow"><b>${g.full_name}</b>${g.phone ? html` · ${g.phone}` : ''}${g.bonus_balance ? html`<br><span class="mut">Бонусов на счёте: ${g.bonus_balance}</span>` : ''}${g.is_blacklisted ? html`<br><b>Гость в чёрном списке</b>` : ''}</span>
          <button type="button" class="btn btn-sm" data-g="change">Сменить</button>
        </div>`);
    } else if (st.mode === 'new') {
      setHtml(gbox, html`
        <div class="row2">
          <label class="field" style="margin:0"><span class="sr">Имя</span><input class="input" name="gname" placeholder="Имя и фамилия" autocomplete="off" value="${st.draft?.name || ''}" required></label>
          <label class="field" style="margin:0"><span class="sr">Телефон</span><input class="input" name="gphone" placeholder="Телефон" inputmode="tel" autocomplete="off" value="${st.draft?.phone || ''}"></label>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-g="search" style="margin-top:6px">${icon('search', 16)} Найти среди гостей</button>`);
      $('[name=gname]', gbox).focus();
    } else {
      setHtml(gbox, html`
        <div class="search">${icon('search', 18)}<input class="input" data-gq placeholder="Имя или телефон гостя" autocomplete="off"></div>
        <div id="bf-gres" style="margin-top:8px"></div>
        <button type="button" class="btn btn-sm" data-g="new" style="margin-top:8px">${icon('plus', 16)} Новый гость</button>`);
    }
  }
  const runSearch = debounce(async (q) => {
    const box = $('#bf-gres', m.el);
    if (!box) return;
    if (q.trim().length < 2) { box.replaceChildren(); return; }
    try {
      const res = await searchGuests(q, 6);
      if (!$('#bf-gres', m.el)) return;
      setHtml(box, res.length
        ? html`<div class="pick">${res.map((g) => html`<button type="button" data-pick="${g.id}"><span class="grow"><b>${g.full_name}</b><br><span class="mut" style="font-size:13px">${g.phone || 'без телефона'}${g.bonus_balance ? ` · бонусов: ${g.bonus_balance}` : ''}</span></span>${g.is_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}</button>`)}</div>`
        : html`<div class="mut" style="font-size:13.5px">Не найдено. Можно создать нового гостя.</div>`);
      box._res = res;
    } catch (e) { setHtml(box, html`<div class="note bad">${errText(e)}</div>`); }
  }, 250);
  gbox.addEventListener('input', (e) => { if (e.target.matches('[data-gq]')) runSearch(e.target.value); });
  gbox.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const pick = t?.closest('[data-pick]');
    if (pick) { st.guest = $('#bf-gres', m.el)._res.find((g) => g.id === Number(pick.dataset.pick)); st.mode = 'chosen'; drawGuest(); return; }
    const a = t?.closest('[data-g]')?.dataset.g;
    if (a === 'change') { st.guest = null; st.mode = 'pick'; drawGuest(); }
    else if (a === 'new') {
      const q = $('[data-gq]', gbox)?.value.trim() || '';
      const isPhone = /^[+\d][\d\s()+-]{5,}$/.test(q);
      st.draft = { name: isPhone ? '' : q, phone: isPhone ? q : '' };
      st.mode = 'new'; drawGuest();
    } else if (a === 'search') { st.mode = 'pick'; drawGuest(); }
  });
  drawGuest();
  if (opts.guest) drawGuest();

  // --- даты, номер, цена ---
  const range = () => ({ ci: f.ci.value, co: f.co.value });
  const picker = mountRoomPicker($('#bf-rooms', m.el), {
    getRange: range, selected: st.roomId,
    onPick: (id) => { st.roomId = id; applyPrice(); recalc(); },
  });
  function applyPrice() {
    if (st.priceTouched) return;
    const room = S.roomById.get(st.roomId);
    f.price.value = room ? String(S.typeById.get(room.type_id)?.base_price ?? '') : '';
  }
  function recalc() {
    const { ci, co } = range();
    const n = isISO(ci) && isISO(co) ? diffDays(ci, co) : 0;
    $('#bf-nights', m.el).textContent = n > 0 ? `${nights(n)}: ${fmtDay(ci)} (${wd(ci)}) → ${fmtDay(co)} (${wd(co)})` : (isISO(ci) && isISO(co) ? 'Дата выезда должна быть позже даты заезда' : '');
    const price = parseNum(f.price.value);
    const disc = parseNum(f.discount.value) || 0;
    const tot = $('#bf-total', m.el);
    if (n > 0 && price >= 0) setHtml(tot, html`Итого за проживание: <b class="num">${som(n * price - disc)}</b> <span class="mut">(${nights(n)} × ${money(price)}${disc ? ` − скидка ${money(disc)}` : ''})</span>`);
    else setHtml(tot, html`<span class="mut">Выберите номер и даты — здесь появится итоговая сумма.</span>`);
    $('#bf-now-wrap', m.el).hidden = !(isISO(ci) && ci <= S.today);
    if ($('#bf-now-wrap', m.el).hidden) f.now.checked = false;
  }
  f.price.addEventListener('input', () => { st.priceTouched = f.price.value.trim() !== ''; recalc(); });
  f.discount.addEventListener('input', recalc);
  const onDates = () => {
    if (isISO(f.ci.value) && (!isISO(f.co.value) || f.co.value <= f.ci.value)) f.co.value = addDays(f.ci.value, 1);
    recalc(); picker.refresh();
  };
  f.ci.addEventListener('change', onDates);
  f.co.addEventListener('change', onDates);
  if (st.roomId) applyPrice();
  recalc();

  // --- отправка ---
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const { ci, co } = range();
    if (!isISO(ci) || !isISO(co) || co <= ci) { err.textContent = 'Проверьте даты: выезд должен быть позже заезда.'; return; }
    if (!st.roomId) { err.textContent = 'Выберите номер.'; return; }
    let guestArgs;
    if (st.mode === 'chosen' && st.guest) guestArgs = { p_guest_id: st.guest.id };
    else if (st.mode === 'new') {
      const name = f.gname.value.trim();
      if (name.length < 2) { err.textContent = 'Укажите имя гостя.'; f.gname.focus(); return; }
      guestArgs = { p_guest: { full_name: name, phone: f.gphone.value.trim() } };
    } else { err.textContent = 'Выберите гостя или создайте нового.'; return; }
    const adults = parseInt(f.adults.value, 10) || 1;
    const children = parseInt(f.children.value, 10) || 0;
    const price = f.price.value.trim() === '' ? undefined : parseNum(f.price.value);
    const discount = parseNum(f.discount.value) || 0;
    if (price !== undefined && !(price >= 0)) { err.textContent = 'Цена за ночь указана неверно.'; return; }
    if (!(discount >= 0)) { err.textContent = 'Скидка указана неверно.'; return; }
    const prepay = parseNum(f.prepay.value);
    await busy(f.querySelector('[type=submit]'), async () => {
      try {
        const id = await S.api.rpc('create_booking', compact({
          p_room_id: st.roomId, p_check_in: ci, p_check_out: co, ...guestArgs, p_adults: adults, p_children: children,
          p_source: f.source.value, p_price_per_night: price, p_discount: discount, p_notes: f.notes.value.trim(),
          p_status: f.now.checked ? 'checked_in' : 'confirmed',
        }));
        let paidNote = '';
        if (prepay > 0) {
          try { await S.api.from('payments').insert({ booking_id: id, amount: prepay, method: f.pmethod.value, note: 'Предоплата' }); paidNote = ` Принята предоплата ${som(prepay)}.`; } catch (pe) { toast(`Бронь создана, но оплата не записана: ${errText(pe)}`, 'err'); }
        }
        toast(`Бронь №${id} создана.${paidNote}`);
        m.close({ id });
      } catch (x) { err.textContent = errText(x); }
    });
  });
  return m.closed;
}

// ---------- подтверждение заявки с сайта ----------
export async function openConfirmRequest(req) {
  const typeId = req.room_type_id ? String(req.room_type_id) : '';
  const n = diffDays(req.check_in, req.check_out);
  const m = openModal({
    title: `Подтвердить заявку: ${req.full_name}`,
    size: 'lg',
    body: html`
      <form id="cf" novalidate>
        <div class="note info" style="margin-bottom:12px"><b>${fmtDay(req.check_in)} → ${fmtDay(req.check_out)}</b> · ${nights(n)} · ${req.adults} взр.${req.children ? `, ${req.children} дет.` : ''}${req.comment ? html`<br>«${req.comment}»` : ''}</div>
        <div class="field"><span>Выберите номер</span><div id="cf-rooms"></div></div>
        <div id="cf-guest" class="field" hidden><span>Этот гость уже есть в базе?</span><div class="pick" id="cf-gl"></div><label class="check" style="margin-top:6px"><input type="radio" name="gsel" value="" checked><span>Нет, создать нового гостя</span></label></div>
        <div class="row2">
          <label class="field"><span>Цена за ночь</span><input class="input" name="price" inputmode="decimal" placeholder="по тарифу"></label>
          <label class="field"><span>Заметка к брони</span><input class="input" name="notes" placeholder="необязательно"></label>
        </div>
        <div class="note" id="cf-total"></div>
        <p class="form-err" id="cf-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Подтвердить бронь</button></div>
      </form>`,
  });
  const f = $('#cf', m.el);
  let roomId = null;
  let touched = false;
  let existing = [];
  const picker = mountRoomPicker($('#cf-rooms', m.el), {
    getRange: () => ({ ci: req.check_in, co: req.check_out }), preferType: typeId,
    onPick: (id) => { roomId = id; if (!touched) { const r = S.roomById.get(id); f.price.value = r ? String(S.typeById.get(r.type_id)?.base_price ?? '') : ''; } total(); },
  });
  function total() {
    const p = parseNum(f.price.value);
    setHtml($('#cf-total', m.el), p >= 0 ? html`Итого: <b class="num">${som(n * p)}</b> <span class="mut">(${nights(n)} × ${money(p)})</span>` : html`<span class="mut">Выберите номер — появится итоговая сумма.</span>`);
  }
  f.price.addEventListener('input', () => { touched = f.price.value.trim() !== ''; total(); });
  total();
  // ищем гостя с таким же телефоном
  try {
    existing = (await searchGuests(req.phone.replace(/\D/g, '').length >= 6 ? req.phone : req.full_name, 5)).slice(0, 4);
    if (existing.length && $('#cf-gl', m.el)) {
      $('#cf-guest', m.el).hidden = false;
      setHtml($('#cf-gl', m.el), existing.map((g) => html`<label class="check" style="padding:9px 12px;border-bottom:1px solid var(--line-2)"><input type="radio" name="gsel" value="${g.id}"><span><b>${g.full_name}</b> <span class="mut">${g.phone}${g.bonus_balance ? ` · бонусов: ${g.bonus_balance}` : ''}</span></span></label>`));
    }
  } catch { /* без подсказки */ }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#cf-err', m.el);
    err.textContent = '';
    if (!roomId) { err.textContent = 'Выберите номер.'; return; }
    const price = f.price.value.trim() === '' ? undefined : parseNum(f.price.value);
    if (price !== undefined && !(price >= 0)) { err.textContent = 'Цена указана неверно.'; return; }
    const gsel = f.querySelector('input[name=gsel]:checked')?.value;
    await busy(f.querySelector('[type=submit]'), async () => {
      try {
        const id = await S.api.rpc('confirm_request', compact({ p_request_id: req.id, p_room_id: roomId, p_price_per_night: price, p_guest_id: gsel ? Number(gsel) : undefined, p_notes: f.notes.value.trim() }));
        toast(`Бронь №${id} создана из заявки`);
        m.close({ id });
      } catch (x) { err.textContent = errText(x); }
    });
  });
  return m.closed;
}
