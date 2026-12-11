// Действия над бронями: заселение, выезд, отмена и т. д. Общие для страниц.
import { S } from './state.js';
import { html, som, addDays, toISO, parseISO } from './util.js';
import { confirmDialog, promptDialog, toast, toastError, openModal } from './ui.js';

async function patchBooking(id, patch) {
  const rows = await S.api.from('bookings').update(patch).eq('id', id);
  if (!rows.length) throw new Error('Нет прав или бронь не найдена');
  return rows[0];
}

// заселение; возвращает true, если статус изменился
export async function checkIn(b) {
  const room = S.roomById.get(b.room_id);
  if (room && room.housekeeping_status !== 'clean') {
    const ok = await confirmDialog({
      title: 'Номер ещё не готов',
      text: `Номер ${b.room_number} отмечен как «${room.housekeeping_status === 'dirty' ? 'грязный' : 'убирается'}». Заселить гостя всё равно?`,
      okText: 'Заселить',
    });
    if (!ok) return false;
  }
  try {
    await patchBooking(b.id, { status: 'checked_in' });
    toast(`Гость заселён в номер ${b.room_number}`);
    return true;
  } catch (e) { toastError(e); return false; }
}

// выезд; при остатке к оплате спрашиваем подтверждение
export async function checkOut(b) {
  const bal = Number(b.balance) || 0;
  if (bal > 0.005) {
    const ok = await confirmDialog({
      title: 'Есть неоплаченный остаток',
      text: `По брони №${b.id} осталось оплатить ${som(bal)}. Выселить гостя без оплаты остатка?`,
      okText: 'Выселить', danger: true,
    });
    if (!ok) return false;
  }
  const today = S.today;
  const patch = { status: 'checked_out' };
  // ранний выезд: освобождаем оставшиеся ночи (если гость прожил хотя бы одну ночь)
  if (b.check_in < today && b.check_out > today) {
    const ok = await confirmDialog({
      title: 'Ранний выезд',
      text: `Выезд по брони запланирован на ${b.check_out.slice(8)}.${b.check_out.slice(5, 7)}. Выселить сегодня и освободить оставшиеся ночи? Счёт пересчитается по фактическому проживанию.`,
      okText: 'Выселить сегодня',
    });
    if (!ok) return false;
    patch.check_out = today;
  }
  try {
    await patchBooking(b.id, patch);
    toast(`Номер ${b.room_number}: гость выселен`);
    return true;
  } catch (e) { toastError(e); return false; }
}

export async function cancelBooking(b) {
  const reason = await promptDialog({ title: `Отменить бронь №${b.id}?`, label: 'Причина отмены', placeholder: 'Например, гость отказался', okText: 'Отменить бронь', required: false, multiline: true });
  if (reason === undefined) return false;
  try {
    const note = reason ? `${b.notes ? `${b.notes}\n` : ''}Отмена: ${reason}` : b.notes;
    await patchBooking(b.id, { status: 'cancelled', notes: note });
    toast('Бронь отменена');
    return true;
  } catch (e) { toastError(e); return false; }
}

export async function markNoShow(b) {
  const ok = await confirmDialog({ title: 'Гость не приехал?', text: `Бронь №${b.id} будет отмечена как «Не заехал», номер освободится.`, okText: 'Отметить', danger: true });
  if (!ok) return false;
  try { await patchBooking(b.id, { status: 'no_show' }); toast('Бронь отмечена как незаезд'); return true; } catch (e) { toastError(e); return false; }
}

export async function restoreBooking(b) {
  const ok = await confirmDialog({ title: 'Вернуть бронь?', text: `Бронь №${b.id} снова станет ожидаемой. Если номер уже занят на эти даты, вернуть не получится.`, okText: 'Вернуть' });
  if (!ok) return false;
  try { await patchBooking(b.id, { status: 'confirmed' }); toast('Бронь возвращена'); return true; } catch (e) { toastError(e); return false; }
}

export async function reopenBooking(b) {
  const ok = await confirmDialog({ title: 'Вернуть гостя в проживание?', text: `Выезд по брони №${b.id} будет отменён: бонусы за проживание пересчитаются.`, okText: 'Вернуть' });
  if (!ok) return false;
  try { await patchBooking(b.id, { status: 'checked_in' }); toast('Выезд отменён'); return true; } catch (e) { toastError(e); return false; }
}

export { patchBooking };
export { html, addDays, toISO, parseISO, openModal };
