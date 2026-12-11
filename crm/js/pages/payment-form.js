// Окна оплаты, услуги и аннулирования платежа. Общие для карточки брони, «Сегодня» и «Оплат».
import { S } from '../state.js';
import { html, $, som, money, parseNum } from '../util.js';
import { openModal, busy, toast, promptDialog, confirmDialog, optionsHtml } from '../ui.js';
import { errText } from '../api.js';
import { METHOD } from '../labels.js';

// b — строка из v_bookings. Возвращает true, если оплата записана.
export function openPaymentForm(b) {
  const bal = Math.max(Number(b.balance) || 0, 0);
  const bonus = Number(b.guest_bonus) || 0;
  const loyalty = S.settings?.loyalty_enabled;
  const methods = Object.entries(METHOD).filter(([k]) => k !== 'bonus' || bonus > 0);
  const m = openModal({
    title: `Оплата · бронь №${b.id}`,
    size: 'sm',
    body: html`
      <form id="pf" novalidate>
        <div class="note" style="margin-bottom:12px">${b.guest_name}, номер ${b.room_number}<br>К оплате: <b class="num">${som(bal)}</b>${b.balance < 0 ? html` <span class="mut">(переплата ${som(-b.balance)})</span>` : ''}</div>
        <label class="field"><span>Способ</span><select class="input" name="method">${optionsHtml(methods, 'cash')}</select></label>
        <label class="field"><span id="pf-lab">Сумма</span><input class="input" name="amount" inputmode="decimal" value="${bal > 0 ? bal : ''}" required><span class="hint" id="pf-hint"></span></label>
        <label class="field"><span>Комментарий</span><input class="input" name="note" placeholder="необязательно" autocomplete="off"></label>
        ${loyalty ? html`<p class="mut3" style="font-size:12.5px">Бонусы за проживание начисляются автоматически при выезде.</p>` : ''}
        <p class="form-err" id="pf-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Записать оплату</button></div>
      </form>`,
  });
  const f = $('#pf', m.el);
  const hint = $('#pf-hint', m.el);
  function onMethod() {
    if (f.method.value === 'bonus') {
      const max = Math.floor(Math.min(bonus, bal));
      $('#pf-lab', m.el).textContent = 'Сколько бонусов списать';
      f.amount.value = String(max);
      hint.textContent = `На счёте ${bonus} бонусов (1 бонус = 1 ${S.settings?.currency === 'KGS' ? 'сом' : 'ед.'}). Можно списать до ${max}.`;
    } else { $('#pf-lab', m.el).textContent = 'Сумма'; hint.textContent = ''; if (!f.amount.value) f.amount.value = bal > 0 ? String(bal) : ''; }
  }
  f.method.addEventListener('change', onMethod);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#pf-err', m.el);
      err.textContent = '';
      const amount = parseNum(f.amount.value);
      if (!(amount > 0)) { err.textContent = 'Введите сумму больше нуля.'; return; }
      if (f.method.value === 'bonus') {
        if (!Number.isInteger(amount)) { err.textContent = 'Бонусы списываются целыми числами.'; return; }
        if (amount > bonus) { err.textContent = `На счёте только ${bonus} бонусов.`; return; }
        if (amount > bal) { err.textContent = `Бонусами можно закрыть не больше остатка (${money(bal)}).`; return; }
      }
      if (amount > bal + 0.005 && bal > 0 && !(await confirmOver(m, amount, bal))) return;
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          await S.api.from('payments').insert({ booking_id: b.id, amount, method: f.method.value, note: f.note.value.trim() });
          toast(`Оплата ${f.method.value === 'bonus' ? `${amount} бонусов` : som(amount)} записана`);
          m.close(true);
        } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}

function confirmOver(m, amount, bal) {
  return confirmDialog({ title: 'Сумма больше остатка', text: `Вы вводите ${money(amount)}, а к оплате ${money(bal)}. Записать излишек как переплату?`, okText: 'Записать' });
}

export function openChargeForm(b) {
  const m = openModal({
    title: `Добавить услугу · бронь №${b.id}`,
    size: 'sm',
    body: html`
      <form id="cf2" novalidate>
        <label class="field"><span>Название</span><input class="input" name="title" placeholder="Например, завтрак, трансфер, прачечная" autocomplete="off" required></label>
        <div class="row2">
          <label class="field"><span>Количество</span><input class="input" name="qty" inputmode="numeric" value="1"></label>
          <label class="field"><span>Цена за единицу</span><input class="input" name="price" inputmode="decimal" required></label>
        </div>
        <p class="form-err" id="ch-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Добавить</button></div>
      </form>`,
  });
  const f = $('#cf2', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#ch-err', m.el);
      const title = f.title.value.trim();
      const qty = parseInt(f.qty.value, 10);
      const price = parseNum(f.price.value);
      if (!title) { err.textContent = 'Введите название услуги.'; return; }
      if (!(qty > 0)) { err.textContent = 'Количество должно быть больше нуля.'; return; }
      if (!(price >= 0)) { err.textContent = 'Укажите цену.'; return; }
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          await S.api.from('booking_charges').insert({ booking_id: b.id, title, quantity: qty, unit_price: price });
          toast('Услуга добавлена');
          m.close(true);
        } catch (x) { err.textContent = errText(x); }
      });
    });
    m.closed.then((v) => resolve(v === true));
  });
}

// аннулирование платежа (только управляющий): нужна причина
export async function voidPayment(p) {
  const reason = await promptDialog({
    title: `Аннулировать платёж №${p.id}?`,
    label: `Причина (${p.method === 'bonus' ? `${p.amount} бонусов вернутся гостю` : `сумма ${money(p.amount)}`})`,
    placeholder: 'Например, ошибочно записали', okText: 'Аннулировать', multiline: true,
  });
  if (!reason) return false;
  try {
    const rows = await S.api.from('payments').update({ voided_at: new Date().toISOString(), void_reason: reason }).eq('id', p.id);
    if (!rows.length) throw new Error('Нет прав на аннулирование');
    toast('Платёж аннулирован');
    return true;
  } catch (e) { toast(errText(e), 'err'); return false; }
}
