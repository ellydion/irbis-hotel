// Демо-сервер в браузере: подменяет fetch и воспроизводит нужную часть Supabase (вход, PostgREST, RPC)
// вместе с правилами базы (занятость номеров, статусы броней, бонусы, уборка).
// Нужен для обучения персонала (?demo=1) и для автоматических проверок интерфейса.
// В боевом режиме не загружается.
import { CONFIG } from '../js/config.js';
import { addDays, diffDays, digits } from '../js/util.js';

const TZ = 'Asia/Bishkek';
const ALL = ['owner', 'manager', 'receptionist', 'housekeeper', 'maintenance'];
const OM = ['owner', 'manager'];
const FRONT = ['owner', 'manager', 'receptionist'];

const PERM = {
  hotel_settings: { select: ALL, update: OM },
  room_types: { select: ALL, insert: OM, update: OM, delete: OM },
  rooms: { select: ALL, insert: OM, update: [...FRONT, 'housekeeper'], delete: OM },
  room_blocks: { select: ALL, insert: [...FRONT, 'maintenance'], update: [...FRONT, 'maintenance'], delete: [...FRONT, 'maintenance'] },
  guests: { select: FRONT, insert: FRONT, update: FRONT, delete: ['owner'] },
  bookings: { select: FRONT, insert: FRONT, update: FRONT, delete: ['owner'] },
  booking_charges: { select: FRONT, insert: FRONT, delete: OM },
  payments: { select: FRONT, insert: FRONT, update: OM },
  loyalty_transactions: { select: FRONT, insert: OM },
  booking_requests: { select: FRONT, update: FRONT, delete: OM },
  tasks: { select: ALL, insert: ALL, update: ALL, delete: OM },
  staff: { select: ALL, insert: ['owner'], update: ['owner'], delete: ['owner'] },
  audit_log: { select: OM },
  v_bookings: { select: FRONT },
  v_payments: { select: FRONT },
};

class FakeErr extends Error {
  constructor(status, code, message, details = '') { super(message); this.status = status; this.code = code; this.details = details; }
}
const bad = (message, code = '23514') => new FakeErr(400, code, message);
const denied = (message = 'Недостаточно прав') => new FakeErr(403, '42501', message);

function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function installFake({ fresh = false } = {}) {
  const realFetch = window.fetch.bind(window);
  const base = new URL(CONFIG.SUPABASE_URL).origin;
  const hotelToday = () => dateInTz(Date.now(), TZ);
  const nowIso = () => new Date().toISOString();
  function dateInTz(ms, tz) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  }

  // ---------- данные ----------
  const T = { hotel_settings: [], room_types: [], rooms: [], room_blocks: [], guests: [], bookings: [], booking_charges: [], payments: [], loyalty_transactions: [], booking_requests: [], tasks: [], staff: [], audit_log: [] };
  const seq = { room_types: 0, rooms: 0, room_blocks: 0, guests: 0, bookings: 1000, booking_charges: 0, payments: 0, loyalty_transactions: 0, booking_requests: 0, tasks: 0, staff: 0, audit_log: 0 };
  const users = []; // демо-пользователи входа
  const sessions = new Map();
  let tokenSeq = 0;
  let forceExpired = false;
  const byId = (table, id) => T[table].find((r) => r.id === id);
  const next = (table) => ++seq[table];

  function seed() {
    const today = hotelToday();
    T.hotel_settings = [{ id: 1, name: 'Irbis', tagline_ru: 'Спокойный отдых в тёплой атмосфере', tagline_en: 'A calm stay in a warm atmosphere', about_ru: 'Irbis — отель на 74 номера: от уютных стандартных номеров до просторных семейных люксов и номеров высшей категории.', about_en: 'Irbis is a 74-room hotel: from cozy standard rooms to spacious family suites and top-category rooms.', phone: '+996 555 100 200', whatsapp: '+996 555 100 200', email: 'hello@irbis.example', address_ru: 'г. Бишкек, ул. Примерная, 1', address_en: '1 Example St, Bishkek', map_url: '', instagram_url: '', check_in_time: '14:00', check_out_time: '12:00', currency: 'KGS', timezone: TZ, loyalty_enabled: true, loyalty_percent: 5, updated_at: nowIso() }];
    const types = [
      ['standard', 'Стандарт', 'Standard', 2, 4000], ['lux', 'Люкс', 'Lux', 3, 6000], ['family_lux', 'Семейный люкс', 'Family Lux', 4, 8000], ['penta_lux', 'Пента-люкс', 'Penta Lux', 2, 8500],
    ];
    types.forEach(([code, ru, en, cap, price], i) => T.room_types.push({
      id: next('room_types'), code, name_ru: ru, name_en: en, description_ru: '', description_en: '', amenities_ru: ['Wi-Fi', 'Телевизор'], amenities_en: ['Wi-Fi', 'TV'], capacity: cap, area_m2: null, base_price: price, photos: [], sort_order: i + 1, is_public: true, is_active: true, created_at: nowIso(), updated_at: nowIso(),
    }));
    const tid = (code) => T.room_types.find((t) => t.code === code).id;
    for (const f of [3, 4]) for (let n = 1; n <= 28; n++) {
      T.rooms.push({ id: next('rooms'), number: String(f * 100 + n), floor: f, type_id: tid(n <= 23 ? 'standard' : n <= 26 ? 'lux' : 'family_lux'), housekeeping_status: 'clean', is_active: true, notes: '', sort_order: f * 100 + n, created_at: nowIso(), updated_at: nowIso() });
    }
    for (let n = 1; n <= 18; n++) T.rooms.push({ id: next('rooms'), number: String(500 + n), floor: 5, type_id: tid('penta_lux'), housekeeping_status: 'clean', is_active: true, notes: '', sort_order: 500 + n, created_at: nowIso(), updated_at: nowIso() });

    const staff = fresh ? [] : [
      ['owner@demo.irbis', 'Адилет Токтогулов', 'owner'], ['manager@demo.irbis', 'Нургуль Асанова', 'manager'], ['front@demo.irbis', 'Эльмира Бекова', 'receptionist'], ['maid@demo.irbis', 'Айгуль Рыскулова', 'housekeeper'], ['repair@demo.irbis', 'Марат Эшиев', 'maintenance'],
    ];
    staff.forEach(([email, full_name, r]) => {
      const id = next('staff');
      T.staff.push({ id, auth_user_id: `u-${id}`, email, full_name, role: r, phone: '', is_active: true, created_at: nowIso() });
    });
    // пользователи входа (пароль в демо одинаковый)
    (fresh ? [['new@demo.irbis', 'u-new']] : T.staff.map((s) => [s.email, s.auth_user_id])).forEach(([email, id]) => users.push({ id, email, password: 'demo123456', confirmed: true }));
    if (fresh) return;

    const R = rng(7);
    const names = ['Айбек Жумабаев', 'Светлана Орлова', 'Руслан Исаев', 'Мээрим Сыдыкова', 'Дмитрий Козлов', 'Чолпон Алымкулова', 'Артём Волков', 'Назгуль Курманова', 'Эрлан Мамытов', 'Ольга Петрова', 'Тимур Абдрахманов', 'Анна Смирнова', 'Бакыт Кадыров', 'Гульнара Осмонова', 'Сергей Иванов', 'Жылдыз Токтосунова', 'Алексей Морозов', 'Айдана Темирова', 'Курманбек Садыков', 'Елена Фёдорова', 'John Miller', 'Anna Weber'];
    names.forEach((n, i) => T.guests.push({ id: next('guests'), full_name: n, phone: `+996 55${i % 10} ${100 + i * 7} ${200 + i * 11}`, phone_digits: digits(`+996 55${i % 10} ${100 + i * 7} ${200 + i * 11}`), email: '', citizenship: i > 19 ? 'США' : 'Кыргызстан', doc_number: '', birth_date: null, notes: '', is_blacklisted: i === 13, bonus_balance: 0, created_at: nowIso(), updated_at: nowIso() }));
    const rooms = T.rooms.filter((r) => r.is_active);
    let gi = 0;
    const addBooking = (room, ci, co, status, opts = {}) => {
      if (T.bookings.some((x) => x.room_id === room.id && ['confirmed', 'checked_in', 'checked_out'].includes(x.status) && x.check_in < co && ci < x.check_out)) return null;
      const t = T.room_types.find((x) => x.id === room.type_id);
      const id = next('bookings');
      const b = { id, guest_id: T.guests[gi++ % T.guests.length].id, room_id: room.id, check_in: ci, check_out: co, adults: opts.adults || 2, children: opts.children || 0, status, source: opts.source || ['phone', 'walkin', 'whatsapp', 'site', 'booking_com', 'instagram'][Math.floor(R() * 6)], price_per_night: opts.price ?? t.base_price, discount: opts.discount || 0, notes: opts.notes || '', request_id: null, checked_in_at: status === 'checked_in' || status === 'checked_out' ? nowIso() : null, checked_out_at: status === 'checked_out' ? nowIso() : null, cancelled_at: status === 'cancelled' ? nowIso() : null, created_by: 3, created_at: nowIso(), updated_at: nowIso() };
      T.bookings.push(b);
      return b;
    };
    const pay = (b, amount, method, daysAgo = 0) => {
      T.payments.push({ id: next('payments'), booking_id: b.id, amount, method, paid_at: new Date(Date.now() - daysAgo * 86400000).toISOString(), note: '', voided_at: null, voided_by: null, void_reason: '', created_by: 3, created_at: nowIso() });
    };
    const total = (b) => diffDays(b.check_in, b.check_out) * b.price_per_night - b.discount;
    // проживающие сейчас
    rooms.slice(0, 40).forEach((room, i) => {
      if (i % 3 !== 0) return;
      const back = Math.floor(R() * 4), fwd = 1 + Math.floor(R() * 4);
      const b = addBooking(room, addDays(today, i % 9 === 0 ? -Math.max(back, 1) : -back), addDays(today, i % 9 === 0 ? 0 : fwd), 'checked_in');
      if (!b) return;
      pay(b, Math.round(total(b) * (R() > 0.4 ? 1 : 0.5)), ['cash', 'card', 'transfer'][i % 3], back);
    });
    // заезды сегодня и дальше
    rooms.slice(40, 74).forEach((room, i) => {
      const ci = addDays(today, i % 12 === 0 ? 0 : 1 + Math.floor(R() * 16));
      const b = addBooking(room, ci, addDays(ci, 1 + Math.floor(R() * 5)), 'confirmed');
      if (!b) return;
      if (i % 4 === 0) pay(b, Math.round(total(b) * 0.3), 'transfer', 1);
    });
    // прошлые выезды
    rooms.slice(2, 70).forEach((room, i) => {
      if (i % 4 !== 1) return;
      const co = addDays(today, -(2 + Math.floor(R() * 9)));
      const b = addBooking(room, addDays(co, -(1 + Math.floor(R() * 3))), co, 'checked_out');
      if (!b) return;
      pay(b, total(b), ['cash', 'card', 'transfer'][i % 3], diffDays(co, today));
    });
    addBooking(rooms[5], addDays(today, 2), addDays(today, 4), 'cancelled');
    addBooking(rooms[11], addDays(today, -6), addDays(today, -4), 'no_show');
    // бонусы: начислим тем, у кого уже есть выезды
    T.bookings.filter((b) => b.status === 'checked_out').forEach((b) => { syncAccrual(b.id, true, true); });
    const stay = T.bookings.find((b) => b.status === 'checked_in');
    if (stay) ledger(stay.guest_id, null, null, 'adjust', 1000, 'Подарочные бонусы');
    // заявки
    const rq = (name, phone, off, nights, status, extra = {}) => T.booking_requests.push({ id: next('booking_requests'), created_at: new Date(Date.now() - (extra.ago || 3600000)).toISOString(), full_name: name, phone, email: extra.email || '', room_type_id: extra.type || null, check_in: addDays(today, off), check_out: addDays(today, off + nights), adults: extra.adults || 2, children: extra.children || 0, comment: extra.comment || '', lang: extra.lang || 'ru', status, handled_by: status === 'new' ? null : 3, handled_at: status === 'new' ? null : nowIso(), reject_reason: '', booking_id: null, ip_hash: '' });
    rq('Марина Левченко', '+7 916 555 12 34', 3, 3, 'new', { type: tid('lux'), comment: 'Нужна детская кроватка', children: 1, ago: 25 * 60000 });
    rq('Tom Becker', '+49 170 1234567', 9, 4, 'new', { type: tid('standard'), lang: 'en', email: 'tom@example.com', ago: 5 * 3600000 });
    rq('Жанара', '0555 77 88 99', 1, 1, 'new', { ago: 90 * 60000 });
    rq('Иван Тестов', '+996 700 000 000', 20, 2, 'rejected', { ago: 2 * 86400000 });
    // закрытие номера
    const freeForBlock = rooms.find((r) => !T.bookings.some((b) => b.room_id === r.id && b.check_in < addDays(today, 8) && addDays(today, 2) < b.check_out));
    T.room_blocks.push({ id: next('room_blocks'), room_id: freeForBlock.id, date_from: addDays(today, 3), date_to: addDays(today, 6), reason: 'Замена сантехники', created_by: 5, created_at: nowIso() });
    // уборка
    T.rooms.filter((r, i) => i % 11 === 4).forEach((r) => { r.housekeeping_status = 'dirty'; T.tasks.push({ id: next('tasks'), room_id: r.id, booking_id: null, kind: 'cleaning', title: `Уборка: номер ${r.number}`, description: '', priority: 'normal', status: 'open', assigned_to: null, due_date: today, done_at: null, done_by: null, created_by: 3, created_at: nowIso(), updated_at: nowIso() }); });
    T.tasks.push({ id: next('tasks'), room_id: rooms[20].id, booking_id: null, kind: 'repair', title: 'Не закрывается дверь в санузле', description: '', priority: 'high', status: 'open', assigned_to: null, due_date: today, done_at: null, done_by: null, created_by: 4, created_at: nowIso(), updated_at: nowIso() });
  }

  // ---------- правила базы ----------
  const setting = () => T.hotel_settings[0];
  const roomOf = (id) => byId('rooms', id);

  function syncAccrual(bookingId, enable, silent = false) {
    const b = byId('bookings', bookingId);
    const s = setting();
    const due = diffDays(b.check_in, b.check_out) * b.price_per_night - b.discount + T.booking_charges.filter((c) => c.booking_id === b.id).reduce((a, c) => a + c.amount, 0);
    const paid = T.payments.filter((p) => p.booking_id === b.id && !p.voided_at && p.method !== 'bonus').reduce((a, p) => a + p.amount, 0);
    const target = enable && s.loyalty_enabled ? Math.floor((Math.max(Math.min(paid, due), 0) * s.loyalty_percent) / 100) : 0;
    const have = T.loyalty_transactions.filter((t) => t.booking_id === b.id && (t.kind === 'accrual' || t.kind === 'accrual_reversal')).reduce((a, t) => a + t.points, 0);
    const delta = target - have;
    if (delta > 0) ledger(b.guest_id, b.id, null, 'accrual', delta, 'Начисление за проживание');
    else if (delta < 0) ledger(b.guest_id, b.id, null, 'accrual_reversal', delta, 'Отмена начисления');
    return silent;
  }
  function ledger(guestId, bookingId, paymentId, kind, points, note, actor = null) {
    const g = byId('guests', guestId);
    if (g.bonus_balance + points < 0) throw bad(`Недостаточно бонусов: на счёте ${g.bonus_balance}, требуется ${-points}`);
    g.bonus_balance += points;
    T.loyalty_transactions.push({ id: next('loyalty_transactions'), guest_id: guestId, booking_id: bookingId, payment_id: paymentId, kind, points, note, created_by: actor, created_at: nowIso() });
  }
  function audit(actor, table, row, action, data) {
    T.audit_log.push({ id: next('audit_log'), at: nowIso(), actor: actor?.id ?? null, table_name: table, row_id: row?.id ?? null, action, data });
  }
  function diff(oldRow, newRow) {
    const d = {};
    for (const k of Object.keys(newRow)) if (k !== 'updated_at' && JSON.stringify(oldRow[k]) !== JSON.stringify(newRow[k])) d[k] = [oldRow[k], newRow[k]];
    return d;
  }
  const AUDITED = new Set(['bookings', 'payments', 'booking_charges', 'guests', 'room_blocks', 'room_types', 'staff', 'hotel_settings']);

  function overlap(a1, a2, b1, b2) { return a1 < b2 && b1 < a2; }
  function checkBookingRules(nb, old, actor) {
    const today = hotelToday();
    const priv = OM.includes(actor.role);
    if (!(nb.check_out > nb.check_in)) throw bad('Дата выезда должна быть позже даты заезда');
    if (diffDays(nb.check_in, nb.check_out) > 365) throw bad('Слишком длинное проживание (больше 365 ночей)');
    if (!old) {
      if (!['confirmed', 'checked_in'].includes(nb.status)) throw bad('Новая бронь может быть только подтверждённой или заселённой');
      if (nb.status === 'checked_in') { if (nb.check_in > today) throw bad('Нельзя заселить: дата заезда ещё не наступила'); nb.checked_in_at = nowIso(); }
    } else if (nb.status !== old.status) {
      const ok = (old.status === 'confirmed' && ['checked_in', 'cancelled', 'no_show'].includes(nb.status))
        || (old.status === 'checked_in' && ['checked_out', 'confirmed'].includes(nb.status))
        || (['cancelled', 'no_show'].includes(old.status) && nb.status === 'confirmed')
        || (old.status === 'checked_out' && nb.status === 'checked_in');
      if (!ok) throw bad('Недопустимая смена статуса брони');
      if (['cancelled', 'no_show', 'checked_out'].includes(old.status) && !priv) throw denied('Это действие доступно только управляющему');
      if (nb.status === 'checked_in') { if (nb.check_in > today) throw bad('Нельзя заселить: дата заезда ещё не наступила'); nb.checked_in_at = nowIso(); nb.checked_out_at = null; }
      else if (nb.status === 'checked_out') nb.checked_out_at = nowIso();
      else if (nb.status === 'cancelled') nb.cancelled_at = nowIso();
      else if (nb.status === 'confirmed') { nb.checked_in_at = null; nb.cancelled_at = null; }
    } else if (['checked_out', 'cancelled', 'no_show'].includes(old.status) && !priv) {
      for (const k of ['guest_id', 'room_id', 'check_in', 'check_out', 'adults', 'children', 'source', 'price_per_night', 'discount']) if (old[k] !== nb[k]) throw denied('Завершённую бронь может изменить только управляющий');
    }
    const live = ['confirmed', 'checked_in'].includes(nb.status);
    if (live && (!old || !['confirmed', 'checked_in'].includes(old.status) || old.room_id !== nb.room_id || old.check_in !== nb.check_in || old.check_out !== nb.check_out)) {
      if (!roomOf(nb.room_id)?.is_active) throw bad('Номер выведен из эксплуатации');
      if (T.room_blocks.some((x) => x.room_id === nb.room_id && overlap(x.date_from, x.date_to, nb.check_in, nb.check_out))) throw bad('Номер закрыт на эти даты (ремонт или блокировка)');
    }
    if (['confirmed', 'checked_in', 'checked_out'].includes(nb.status)) {
      const clash = T.bookings.find((x) => x.id !== nb.id && x.room_id === nb.room_id && ['confirmed', 'checked_in', 'checked_out'].includes(x.status) && overlap(x.check_in, x.check_out, nb.check_in, nb.check_out));
      if (clash) throw new FakeErr(409, '23P01', 'conflicting key value violates exclusion constraint "bookings_no_overlap"');
    }
    nb.updated_at = nowIso();
  }

  function insertRow(table, input, actor) {
    const row = { ...input };
    const perm = PERM[table];
    if (!perm?.insert || !perm.insert.includes(actor.role)) throw denied(`new row violates row-level security policy for table "${table}"`);
    row.id = next(table);
    row.created_at = row.created_at || nowIso();
    switch (table) {
      case 'bookings': {
        Object.assign(row, { adults: 1, children: 0, status: 'confirmed', source: 'phone', discount: 0, notes: '', request_id: null, checked_in_at: null, checked_out_at: null, cancelled_at: null, created_by: actor.id, updated_at: nowIso() }, input, { id: row.id, created_at: row.created_at });
        row.created_by = actor.id; checkBookingRules(row, null, actor);
        break;
      }
      case 'guests': Object.assign(row, { phone: '', email: '', citizenship: '', doc_number: '', birth_date: null, notes: '', is_blacklisted: false }, input, { id: row.id, bonus_balance: 0, updated_at: nowIso() }); row.phone_digits = digits(row.phone); if (!String(row.full_name || '').trim()) throw bad('Укажите гостя', '22023'); break;
      case 'payments': {
        const b = byId('bookings', row.booking_id);
        if (!b) throw new FakeErr(409, '23503', 'Бронь не найдена');
        if (!row.amount || !['cash', 'card', 'transfer', 'bonus', 'other'].includes(row.method)) throw bad('Неверные данные платежа');
        Object.assign(row, { paid_at: nowIso(), note: row.note || '', voided_at: null, voided_by: null, void_reason: '', created_by: actor.id });
        if (row.method === 'bonus') {
          if (row.amount !== Math.trunc(row.amount)) throw bad('Бонусы только целыми числами');
          T.payments.push(row);
          try { ledger(b.guest_id, b.id, row.id, row.amount > 0 ? 'redeem' : 'redeem_reversal', -row.amount, row.amount > 0 ? 'Оплата бонусами' : 'Возврат бонусов', actor.id); } catch (e) { T.payments.pop(); throw e; }
          audit(actor, table, row, 'insert', row);
          return row;
        }
        T.payments.push(row);
        if (b.status === 'checked_out') syncAccrual(b.id, true);
        audit(actor, table, row, 'insert', row);
        return row;
      }
      case 'booking_charges': {
        const b = byId('bookings', row.booking_id);
        if (['checked_out', 'cancelled', 'no_show'].includes(b.status) && !OM.includes(actor.role)) throw denied('В закрытую бронь услуги добавляет только управляющий');
        row.quantity = row.quantity || 1; row.amount = row.quantity * row.unit_price; row.created_by = actor.id;
        break;
      }
      case 'loyalty_transactions': {
        if (row.kind !== 'adjust' || !row.points) throw denied('new row violates row-level security policy for table "loyalty_transactions"');
        ledger(row.guest_id, row.booking_id ?? null, null, 'adjust', row.points, row.note || '', actor.id);
        return T.loyalty_transactions[T.loyalty_transactions.length - 1];
      }
      case 'room_blocks': {
        if (!(row.date_to > row.date_from)) throw bad('Неверные даты');
        if (T.bookings.some((b) => b.room_id === row.room_id && ['confirmed', 'checked_in'].includes(b.status) && overlap(b.check_in, b.check_out, row.date_from, row.date_to))) throw bad('На эти даты в номере есть бронь');
        if (T.room_blocks.some((x) => x.room_id === row.room_id && overlap(x.date_from, x.date_to, row.date_from, row.date_to))) throw new FakeErr(409, '23P01', 'conflicting key value violates exclusion constraint "room_blocks_no_overlap"');
        row.created_by = actor.id; row.reason = row.reason || '';
        break;
      }
      case 'tasks': Object.assign(row, { booking_id: null, kind: 'cleaning', description: '', priority: 'normal', status: 'open', assigned_to: null, due_date: hotelToday(), done_at: null, done_by: null, created_by: actor.id, updated_at: nowIso() }, input, { id: row.id, created_at: row.created_at }); row.created_by = actor.id;
        if (['checkout_cleaning', 'stayover_cleaning', 'cleaning'].includes(row.kind) && row.room_id && T.tasks.some((t) => t.room_id === row.room_id && ['checkout_cleaning', 'stayover_cleaning', 'cleaning'].includes(t.kind) && ['open', 'in_progress'].includes(t.status))) throw new FakeErr(409, '23505', 'duplicate key value violates unique constraint "tasks_one_open_cleaning"');
        break;
      case 'staff': {
        row.email = String(row.email || '').trim().toLowerCase();
        if (T.staff.some((s) => s.email === row.email)) throw new FakeErr(409, '23505', 'duplicate key value violates unique constraint "staff_email_key"');
        Object.assign(row, { auth_user_id: null, phone: '', is_active: true }, input, { id: row.id, email: row.email, created_at: row.created_at });
        break;
      }
      case 'rooms': Object.assign(row, { housekeeping_status: 'clean', is_active: true, notes: '', sort_order: 0, updated_at: nowIso() }, input, { id: row.id, created_at: row.created_at }); if (T.rooms.some((r) => r.number === row.number)) throw new FakeErr(409, '23505', 'duplicate key value violates unique constraint "rooms_number_key"'); break;
      case 'room_types': Object.assign(row, { description_ru: '', description_en: '', amenities_ru: [], amenities_en: [], area_m2: null, photos: [], sort_order: 0, is_public: true, is_active: true, updated_at: nowIso() }, input, { id: row.id, created_at: row.created_at }); if (T.room_types.some((t) => t.code === row.code)) throw new FakeErr(409, '23505', 'duplicate key value violates unique constraint "room_types_code_key"'); break;
      default: throw denied();
    }
    T[table].push(row);
    if (table === 'tasks' && row.status === 'done') { row.done_at = nowIso(); row.done_by = actor.id; }
    if (AUDITED.has(table)) audit(actor, table, row, 'insert', row);
    return row;
  }

  function updateRow(table, row, patch, actor) {
    const old = { ...row };
    const nb = { ...row, ...patch };
    for (const k of ['id', 'created_at']) nb[k] = old[k];
    switch (table) {
      case 'bookings': checkBookingRules(nb, old, actor); break;
      case 'payments': {
        for (const k of ['booking_id', 'amount', 'method', 'paid_at', 'note']) if (nb[k] !== old[k]) throw denied('Платёж нельзя изменить: аннулируйте его и создайте новый');
        if (old.voided_at) { if (nb.voided_at !== old.voided_at) throw denied('Платёж уже аннулирован'); break; }
        if (nb.voided_at) { if (!String(nb.void_reason || '').trim()) throw bad('Укажите причину аннулирования', '22023'); nb.voided_at = nowIso(); nb.voided_by = actor.id; } else { nb.voided_by = old.voided_by; nb.void_reason = old.void_reason; }
        break;
      }
      case 'guests': { if (nb.bonus_balance !== old.bonus_balance) throw denied('Баланс бонусов меняется только операциями с бонусами'); nb.phone_digits = digits(nb.phone); nb.updated_at = nowIso(); break; }
      case 'rooms': {
        if (!OM.includes(actor.role)) for (const k of ['number', 'floor', 'type_id', 'is_active', 'notes', 'sort_order']) if (nb[k] !== old[k]) throw denied('Недостаточно прав: можно менять только статус уборки');
        nb.updated_at = nowIso(); break;
      }
      case 'tasks': {
        if (!FRONT.includes(actor.role)) for (const k of ['room_id', 'booking_id', 'kind', 'title', 'description', 'priority', 'due_date']) if (nb[k] !== old[k]) throw denied('Недостаточно прав: можно менять только статус и исполнителя');
        if (nb.status !== old.status) {
          if (nb.status === 'done') { nb.done_at = nowIso(); nb.done_by = actor.id; } else if (old.status === 'done') { nb.done_at = null; nb.done_by = null; }
          if (nb.status === 'in_progress' && !nb.assigned_to) nb.assigned_to = actor.id;
        }
        nb.updated_at = nowIso(); break;
      }
      case 'staff': {
        nb.email = String(nb.email).toLowerCase();
        if (old.role === 'owner' && old.is_active && (nb.role !== 'owner' || !nb.is_active) && T.staff.filter((s) => s.role === 'owner' && s.is_active && s.id !== old.id).length === 0) throw denied('Нельзя удалить, отключить или понизить последнего владельца');
        break;
      }
      case 'booking_requests': {
        if (nb.status !== old.status) {
          if (nb.status === 'confirmed' && !nb.booking_id) throw bad('Заявка подтверждается созданием брони', '22023');
          if (nb.status === 'new') { nb.handled_by = null; nb.handled_at = null; } else { nb.handled_by = actor.id; nb.handled_at = nowIso(); }
        }
        break;
      }
      case 'hotel_settings': nb.updated_at = nowIso(); try { new Intl.DateTimeFormat('ru', { timeZone: nb.timezone }); } catch { throw bad(`Неизвестный часовой пояс: ${nb.timezone}`, '22023'); } break;
      case 'room_types': nb.updated_at = nowIso(); break;
      case 'room_blocks': break;
      default: break;
    }
    Object.assign(row, nb);
    // побочные эффекты
    if (table === 'bookings' && nb.status !== old.status) {
      if (nb.status === 'checked_out') {
        const r = roomOf(nb.room_id); r.housekeeping_status = 'dirty';
        if (!T.tasks.some((t) => t.room_id === r.id && ['checkout_cleaning', 'stayover_cleaning', 'cleaning'].includes(t.kind) && ['open', 'in_progress'].includes(t.status))) T.tasks.push({ id: next('tasks'), room_id: r.id, booking_id: nb.id, kind: 'checkout_cleaning', title: `Уборка после выезда: номер ${r.number}`, description: '', priority: 'high', status: 'open', assigned_to: null, due_date: hotelToday(), done_at: null, done_by: null, created_by: null, created_at: nowIso(), updated_at: nowIso() });
        syncAccrual(nb.id, true);
      } else if (old.status === 'checked_out') {
        syncAccrual(nb.id, false);
        T.tasks.filter((t) => t.booking_id === nb.id && t.kind === 'checkout_cleaning' && t.status === 'open').forEach((t) => { t.status = 'cancelled'; });
      }
    }
    if (table === 'payments' && !old.voided_at && nb.voided_at) {
      const b = byId('bookings', nb.booking_id);
      if (nb.method === 'bonus') ledger(b.guest_id, b.id, nb.id, nb.amount > 0 ? 'redeem_reversal' : 'redeem', nb.amount, `Аннулирование платежа №${nb.id}`, actor.id);
      else if (b.status === 'checked_out') syncAccrual(b.id, true);
    }
    if (table === 'rooms' && nb.housekeeping_status !== old.housekeeping_status) {
      const cl = ['checkout_cleaning', 'stayover_cleaning', 'cleaning'];
      if (nb.housekeeping_status === 'dirty') { if (!T.tasks.some((t) => t.room_id === nb.id && cl.includes(t.kind) && ['open', 'in_progress'].includes(t.status))) T.tasks.push({ id: next('tasks'), room_id: nb.id, booking_id: null, kind: 'cleaning', title: `Уборка: номер ${nb.number}`, description: '', priority: 'normal', status: 'open', assigned_to: null, due_date: hotelToday(), done_at: null, done_by: null, created_by: actor.id, updated_at: nowIso() }); }
      else if (nb.housekeeping_status === 'cleaning') T.tasks.filter((t) => t.room_id === nb.id && cl.includes(t.kind) && t.status === 'open').forEach((t) => { t.status = 'in_progress'; });
      else T.tasks.filter((t) => t.room_id === nb.id && cl.includes(t.kind) && ['open', 'in_progress'].includes(t.status)).forEach((t) => { t.status = 'done'; t.done_at = nowIso(); t.done_by = actor.id; });
    }
    if (table === 'tasks' && nb.status !== old.status && nb.room_id && ['checkout_cleaning', 'stayover_cleaning', 'cleaning'].includes(nb.kind)) {
      const r = roomOf(nb.room_id);
      if (nb.status === 'in_progress') r.housekeeping_status = 'cleaning'; else if (nb.status === 'done') r.housekeeping_status = 'clean';
    }
    if (AUDITED.has(table)) { const d = diff(old, row); if (Object.keys(d).length) audit(actor, table, row, 'update', d); }
    return row;
  }

  function deleteRow(table, row, actor) {
    if (table === 'bookings') {
      if (T.payments.some((p) => p.booking_id === row.id)) throw new FakeErr(409, '23503', 'update or delete on table "bookings" violates foreign key constraint "payments_booking_id_fkey"');
      T.booking_charges = T.booking_charges.filter((c) => c.booking_id !== row.id);
    }
    if (table === 'guests' && T.bookings.some((b) => b.guest_id === row.id)) throw new FakeErr(409, '23503', 'update or delete on table "guests" violates foreign key constraint');
    if (table === 'rooms' && T.bookings.some((b) => b.room_id === row.id)) throw new FakeErr(409, '23503', 'update or delete on table "rooms" violates foreign key constraint');
    if (table === 'staff' && row.role === 'owner' && T.staff.filter((s) => s.role === 'owner' && s.is_active && s.id !== row.id).length === 0) throw denied('Нельзя удалить, отключить или понизить последнего владельца');
    T[table] = T[table].filter((r) => r !== row);
    if (AUDITED.has(table)) audit(actor, table, row, 'delete', row);
    return row;
  }

  // ---------- представления ----------
  function vBooking(b) {
    const g = byId('guests', b.guest_id), r = roomOf(b.room_id), t = byId('room_types', r.type_id);
    const nights = diffDays(b.check_in, b.check_out);
    const room_total = nights * b.price_per_night - b.discount;
    const charges_total = T.booking_charges.filter((c) => c.booking_id === b.id).reduce((a, c) => a + c.amount, 0);
    const pays = T.payments.filter((p) => p.booking_id === b.id && !p.voided_at);
    const paid_money = pays.filter((p) => p.method !== 'bonus').reduce((a, p) => a + p.amount, 0);
    const paid_bonus = pays.filter((p) => p.method === 'bonus').reduce((a, p) => a + p.amount, 0);
    const total_due = room_total + charges_total;
    return { ...b, nights, guest_name: g.full_name, guest_phone: g.phone, guest_blacklisted: g.is_blacklisted, guest_bonus: g.bonus_balance, room_number: r.number, room_floor: r.floor, room_type_id: r.type_id, room_type_name: t.name_ru, room_type_code: t.code, room_total, charges_total, total_due, paid_money, paid_bonus, balance: total_due - paid_money - paid_bonus };
  }
  function vPayment(p) {
    const b = byId('bookings', p.booking_id), g = byId('guests', b.guest_id), r = roomOf(b.room_id), s = byId('staff', p.created_by);
    return { id: p.id, booking_id: p.booking_id, amount: p.amount, method: p.method, paid_at: p.paid_at, note: p.note, voided_at: p.voided_at, void_reason: p.void_reason, created_by: p.created_by, created_by_name: s?.full_name || null, room_id: b.room_id, room_number: r.number, guest_id: g.id, guest_name: g.full_name };
  }
  const source = (name) => (name === 'v_bookings' ? T.bookings.map(vBooking) : name === 'v_payments' ? T.payments.map(vPayment) : T[name]);

  // ---------- разбор запроса PostgREST ----------
  function splitTop(s) {
    const out = []; let depth = 0, q = false, cur = '';
    for (const ch of s) {
      if (ch === '"') q = !q;
      if (!q && ch === '(') depth++;
      if (!q && ch === ')') depth--;
      if (!q && depth === 0 && ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  }
  const unq = (s) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s);
  function cmpVal(a, b) {
    if (typeof a === 'number') return a - Number(b);
    if (typeof a === 'string' && (/^\d{4}-\d{2}-\d{2}T/.test(a) || /^\d{4}-\d{2}-\d{2}T/.test(b))) return Date.parse(a) - Date.parse(b);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function test(row, col, spec) {
    let neg = false; let [op, ...rest] = [spec.slice(0, spec.indexOf('.')), spec.slice(spec.indexOf('.') + 1)];
    let val = rest.join('.');
    if (op === 'not') { neg = true; op = val.slice(0, val.indexOf('.')); val = val.slice(val.indexOf('.') + 1); }
    const v = row[col];
    let r;
    switch (op) {
      case 'eq': r = v != null && (typeof v === 'number' ? v === Number(val) : typeof v === 'boolean' ? String(v) === val : String(v) === val); break;
      case 'neq': r = !(v != null && String(v) === val); break;
      case 'gt': r = v != null && cmpVal(v, val) > 0; break;
      case 'gte': r = v != null && cmpVal(v, val) >= 0; break;
      case 'lt': r = v != null && cmpVal(v, val) < 0; break;
      case 'lte': r = v != null && cmpVal(v, val) <= 0; break;
      case 'is': r = val === 'null' ? v == null : val === 'true' ? v === true : val === 'false' ? v === false : false; break;
      case 'in': r = splitTop(val.slice(1, -1)).map(unq).includes(String(v)); break;
      case 'like': case 'ilike': {
        const re = new RegExp(`^${String(val).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/%/g, '.*')}$`, op === 'ilike' ? 'i' : '');
        r = v != null && re.test(String(v)); break;
      }
      default: r = true;
    }
    return neg ? !r : r;
  }
  function applyFilters(rows, params) {
    let out = rows;
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (k === 'or') {
        const parts = splitTop(v.slice(1, -1)).map((p) => { const i = p.indexOf('.'); return [p.slice(0, i), p.slice(i + 1)]; });
        out = out.filter((row) => parts.some(([c, s]) => test(row, c, s)));
      } else out = out.filter((row) => test(row, k, v));
    }
    return out;
  }
  function applyOrder(rows, order) {
    if (!order) return rows;
    const keys = order.split(',').map((s) => { const [c, dir = 'asc', nulls] = s.split('.'); return { c, desc: dir === 'desc', nulls }; });
    return [...rows].sort((a, b) => {
      for (const { c, desc, nulls } of keys) {
        const x = a[c], y = b[c];
        if (x == null || y == null) { if (x == null && y == null) continue; const nl = nulls === 'nullsfirst' ? -1 : nulls === 'nullslast' ? 1 : desc ? -1 : 1; return x == null ? nl : -nl; }
        const d = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ru', { numeric: true });
        if (d) return desc ? -d : d;
      }
      return 0;
    });
  }
  const project = (rows, select) => {
    if (!select || select === '*') return rows;
    const cols = select.split(',').map((c) => c.trim()).filter(Boolean);
    return rows.map((r) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])));
  };

  // ---------- ответы ----------
  const respond = (status, data, headers = {}) => new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
  const errResp = (e) => respond(e.status || 400, { code: e.code || 'P0001', message: e.message, details: e.details || null, hint: null });

  function auth(req) {
    const h = req.headers.get('authorization') || '';
    const tok = h.replace(/^Bearer\s+/i, '');
    const s = sessions.get(tok);
    if (!s) return null;
    if (forceExpired || s.exp < Date.now()) return 'expired';
    return s;
  }
  function actorOf(s) {
    const user = users.find((u) => u.id === s.userId);
    const staff = T.staff.find((x) => x.auth_user_id === s.userId && x.is_active) || null;
    return { user, staff, id: staff?.id ?? null, role: staff?.role ?? null };
  }
  function newSession(user) {
    const access = `fake-access-${++tokenSeq}`, refresh = `fake-refresh-${tokenSeq}`;
    const exp = Date.now() + 3600 * 1000;
    sessions.set(access, { userId: user.id, exp, refresh });
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(exp / 1000), refresh_token: refresh, user: { id: user.id, email: user.email } };
  }
  const refreshTokens = new Map();

  // ---------- RPC ----------
  function bootstrap(actor, userId) {
    const user = users.find((u) => u.id === userId);
    let staff = T.staff.find((s) => s.auth_user_id === userId) || null;
    if (!staff && user?.confirmed) {
      const inv = T.staff.find((s) => s.email === user.email.toLowerCase() && !s.auth_user_id && s.is_active);
      if (inv) { inv.auth_user_id = userId; staff = inv; }
    }
    const { auth_user_id, ...pub } = staff || {};
    return { staff: staff ? pub : null, needs_setup: T.staff.length === 0, today: hotelToday(), server_time: nowIso(), settings: staff?.is_active ? { ...setting() } : null };
  }
  function freeRoomCheck(roomId, ci, co) {
    return !T.bookings.some((b) => b.room_id === roomId && ['confirmed', 'checked_in', 'checked_out'].includes(b.status) && overlap(b.check_in, b.check_out, ci, co));
  }
  function reportSummary(from, to) {
    const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const roomsN = T.rooms.filter((r) => r.is_active).length;
    const live = T.bookings.filter((b) => ['confirmed', 'checked_in', 'checked_out'].includes(b.status) && b.check_in <= to && b.check_out > from);
    const nts = [];
    for (const b of live) { const n = diffDays(b.check_in, b.check_out); for (const d of days) if (d >= b.check_in && d < b.check_out) nts.push({ b, day: d, rate: b.price_per_night - b.discount / n, room: roomOf(b.room_id) }); }
    const tz = (ts) => dateInTz(Date.parse(ts), TZ);
    const daily = days.map((d) => {
      const o = nts.filter((x) => x.day === d);
      const blocked = new Set(T.room_blocks.filter((x) => d >= x.date_from && d < x.date_to && roomOf(x.room_id).is_active).map((x) => x.room_id)).size;
      const cash = T.payments.filter((p) => !p.voided_at && p.method !== 'bonus' && tz(p.paid_at) === d).reduce((a, p) => a + p.amount, 0);
      return { day: d, occupied: o.length, available: roomsN - blocked, revenue: Math.round(o.reduce((a, x) => a + x.rate, 0) * 100) / 100, cash };
    });
    const sold = daily.reduce((a, d) => a + d.occupied, 0), avail = daily.reduce((a, d) => a + d.available, 0), rev = daily.reduce((a, d) => a + d.revenue, 0), cash = daily.reduce((a, d) => a + d.cash, 0);
    const groupSum = (keyFn, labelFn) => {
      const m = new Map();
      for (const x of nts) { const k = keyFn(x); const e = m.get(k) || { ids: new Set(), nights: 0, revenue: 0, label: labelFn(x) }; e.ids.add(x.b.id); e.nights++; e.revenue += x.rate; m.set(k, e); }
      return [...m.entries()].map(([k, e]) => ({ k, label: e.label, bookings: e.ids.size, nights: e.nights, revenue: Math.round(e.revenue * 100) / 100 })).sort((a, b) => b.revenue - a.revenue);
    };
    const methods = new Map();
    T.payments.filter((p) => !p.voided_at && tz(p.paid_at) >= from && tz(p.paid_at) <= to).forEach((p) => { const e = methods.get(p.method) || { amount: 0, count: 0 }; e.amount += p.amount; e.count++; methods.set(p.method, e); });
    return {
      from, to, days: days.length, rooms: roomsN,
      totals: {
        sold_nights: sold, available_nights: avail, occupancy: avail ? Math.round((sold / avail) * 1000) / 10 : 0, room_revenue: Math.round(rev * 100) / 100,
        adr: sold ? Math.round((rev / sold) * 100) / 100 : 0, revpar: avail ? Math.round((rev / avail) * 100) / 100 : 0, cash,
        extras_revenue: T.booking_charges.filter((c) => tz(c.created_at) >= from && tz(c.created_at) <= to).reduce((a, c) => a + c.amount, 0),
        arrivals: live.filter((b) => b.check_in >= from && b.check_in <= to).length, departures: live.filter((b) => b.check_out >= from && b.check_out <= to).length,
        created: T.bookings.filter((b) => tz(b.created_at) >= from && tz(b.created_at) <= to).length,
        cancelled: T.bookings.filter((b) => b.status === 'cancelled' && b.cancelled_at && tz(b.cancelled_at) >= from && tz(b.cancelled_at) <= to).length,
        no_show: T.bookings.filter((b) => b.status === 'no_show' && b.check_in >= from && b.check_in <= to).length,
      },
      daily,
      by_source: groupSum((x) => x.b.source, (x) => x.b.source).map((g) => ({ source: g.k, bookings: g.bookings, nights: g.nights, revenue: g.revenue })),
      by_type: groupSum((x) => x.room.type_id, (x) => byId('room_types', x.room.type_id)).map((g) => ({ code: g.label.code, name: g.label.name_ru, bookings: g.bookings, nights: g.nights, revenue: g.revenue })),
      by_method: [...methods.entries()].map(([method, e]) => ({ method, amount: e.amount, count: e.count })).sort((a, b) => b.amount - a.amount),
    };
  }

  const RPC = {
    site_data() {
      const s = setting();
      return {
        hotel: { name: s.name, tagline_ru: s.tagline_ru, tagline_en: s.tagline_en, about_ru: s.about_ru, about_en: s.about_en, phone: s.phone, whatsapp: s.whatsapp, email: s.email, address_ru: s.address_ru, address_en: s.address_en, map_url: s.map_url, instagram_url: s.instagram_url, check_in_time: s.check_in_time, check_out_time: s.check_out_time, currency: s.currency },
        room_types: T.room_types.filter((t) => t.is_public && t.is_active).sort((a, b) => a.sort_order - b.sort_order).map((t) => ({ code: t.code, name_ru: t.name_ru, name_en: t.name_en, description_ru: t.description_ru, description_en: t.description_en, amenities_ru: t.amenities_ru, amenities_en: t.amenities_en, capacity: t.capacity, area_m2: t.area_m2, base_price: t.base_price, photos: t.photos })),
      };
    },
    submit_booking_request(a) {
      if (String(a.p_hp || '').trim()) return { ok: true };
      const name = String(a.p_name || '').trim(); const ph = digits(a.p_phone);
      if (name.length < 2) throw bad('invalid_name', 'P0001');
      if (ph.length < 6 || ph.length > 15) throw bad('invalid_phone', 'P0001');
      if (!(a.p_check_out > a.p_check_in)) throw bad('invalid_dates', 'P0001');
      if (T.booking_requests.filter((r) => digits(r.phone) === ph && Date.now() - Date.parse(r.created_at) < 3600000).length >= 3) throw bad('rate_limited', 'P0001');
      const t = T.room_types.find((x) => x.code === a.p_room_type);
      const row = { id: next('booking_requests'), created_at: nowIso(), full_name: name, phone: String(a.p_phone).trim(), email: a.p_email || '', room_type_id: t?.id || null, check_in: a.p_check_in, check_out: a.p_check_out, adults: a.p_adults, children: a.p_children, comment: a.p_comment || '', lang: a.p_lang === 'en' ? 'en' : 'ru', status: 'new', handled_by: null, handled_at: null, reject_reason: '', booking_id: null, ip_hash: '' };
      T.booking_requests.push(row);
      return { ok: true, id: row.id };
    },
    crm_bootstrap(a, ctx) { return bootstrap(ctx.actor, ctx.session.userId); },
    claim_owner(a, ctx) {
      if (T.staff.length) throw denied('Система уже настроена');
      const user = users.find((u) => u.id === ctx.session.userId);
      const id = next('staff');
      T.staff.push({ id, auth_user_id: user.id, email: user.email.toLowerCase(), full_name: String(a.p_full_name || '').trim() || 'Владелец', role: 'owner', phone: '', is_active: true, created_at: nowIso() });
      return bootstrap(null, ctx.session.userId);
    },
    create_booking(a, ctx) {
      const actor = ctx.actor;
      if (!FRONT.includes(actor.role)) throw denied();
      let guestId = a.p_guest_id;
      if (!guestId) {
        if (!a.p_guest || !String(a.p_guest.full_name || '').trim()) throw bad('Укажите гостя', '22023');
        guestId = insertRow('guests', { full_name: String(a.p_guest.full_name).trim(), phone: a.p_guest.phone || '', email: a.p_guest.email || '', citizenship: a.p_guest.citizenship || '', doc_number: a.p_guest.doc_number || '', notes: a.p_guest.notes || '' }, actor).id;
      }
      let price = a.p_price_per_night;
      if (price == null) price = byId('room_types', roomOf(a.p_room_id).type_id).base_price;
      const row = insertRow('bookings', { guest_id: guestId, room_id: a.p_room_id, check_in: a.p_check_in, check_out: a.p_check_out, adults: a.p_adults ?? 1, children: a.p_children ?? 0, status: a.p_status || 'confirmed', source: a.p_source || 'phone', price_per_night: price, discount: a.p_discount ?? 0, notes: a.p_notes || '', request_id: a.p_request_id ?? null }, actor);
      return row.id;
    },
    confirm_request(a, ctx) {
      const actor = ctx.actor; const r = byId('booking_requests', a.p_request_id);
      if (!r) throw new FakeErr(404, 'P0002', 'Заявка не найдена');
      if (r.status !== 'new') throw bad('Заявка уже обработана', '22023');
      let guestId = a.p_guest_id;
      if (!guestId) guestId = insertRow('guests', { full_name: r.full_name, phone: r.phone, email: r.email }, actor).id;
      const notes = [r.comment, String(a.p_notes || '').trim()].filter(Boolean).join('\n');
      const id = RPC.create_booking({ p_room_id: a.p_room_id, p_check_in: r.check_in, p_check_out: r.check_out, p_guest_id: guestId, p_adults: r.adults, p_children: r.children, p_source: 'site', p_price_per_night: a.p_price_per_night ?? null, p_discount: 0, p_notes: notes, p_status: 'confirmed', p_request_id: r.id }, ctx);
      r.status = 'confirmed'; r.booking_id = id; r.handled_by = actor.id; r.handled_at = nowIso();
      return id;
    },
    report_summary(a, ctx) {
      if (!OM.includes(ctx.actor.role)) throw denied('Недостаточно прав для отчётов');
      if (!a.p_from || !a.p_to || a.p_to < a.p_from || diffDays(a.p_from, a.p_to) > 400) throw bad('Неверный период отчёта', '22023');
      return reportSummary(a.p_from, a.p_to);
    },
    housekeeping_board(a, ctx) {
      if (!ctx.actor.role) throw denied();
      const today = hotelToday();
      return T.rooms.slice().sort((x, y) => x.sort_order - y.sort_order).map((r) => ({
        id: r.id, number: r.number, floor: r.floor, type_id: r.type_id, type_name: byId('room_types', r.type_id).name_ru, housekeeping_status: r.housekeeping_status, is_active: r.is_active,
        occupied: T.bookings.some((b) => b.room_id === r.id && b.status === 'checked_in'),
        departure_today: T.bookings.some((b) => b.room_id === r.id && b.status === 'checked_in' && b.check_out <= today),
        arrival_today: T.bookings.some((b) => b.room_id === r.id && b.status === 'confirmed' && b.check_in === today),
        blocked_today: T.room_blocks.some((x) => x.room_id === r.id && today >= x.date_from && today < x.date_to),
      }));
    },
    generate_daily_tasks(a, ctx) {
      if (!ctx.actor.role || ctx.actor.role === 'maintenance') throw denied();
      const today = hotelToday(); let n = 0;
      T.bookings.filter((b) => b.status === 'checked_in' && b.check_in < today && b.check_out > today).forEach((b) => {
        if (T.tasks.some((t) => t.room_id === b.room_id && ['checkout_cleaning', 'stayover_cleaning', 'cleaning'].includes(t.kind) && ['open', 'in_progress'].includes(t.status))) return;
        insertRow('tasks', { room_id: b.room_id, booking_id: b.id, kind: 'stayover_cleaning', title: `Текущая уборка: номер ${roomOf(b.room_id).number}`, due_date: today }, ctx.actor); n++;
      });
      return n;
    },
  };
  const files = new Map(); // загруженные в демо фото живут только в памяти страницы
  const RPC_PUBLIC = new Set(['site_data', 'submit_booking_request']);

  // ---------- маршрутизация ----------
  async function handle(url, init) {
    const path = url.pathname; const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    const params = [...url.searchParams.entries()];
    let body = null;
    if (init.body && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = null; } }

    // --- вход ---
    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const u = users.find((x) => x.email.toLowerCase() === String(body?.email || '').toLowerCase());
        if (!u || u.password !== body.password) return respond(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        const s = newSession(u); refreshTokens.set(s.refresh_token, u.id); return respond(200, s);
      }
      if (grant === 'refresh_token') {
        const uid = refreshTokens.get(body?.refresh_token);
        if (!uid) return respond(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        forceExpired = false;
        const s = newSession(users.find((x) => x.id === uid)); refreshTokens.set(s.refresh_token, uid); return respond(200, s);
      }
    }
    if (path === '/auth/v1/logout') return respond(204);
    if (path === '/auth/v1/user' && method === 'PUT') {
      const s = auth({ headers }); if (!s || s === 'expired') return respond(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
      if (String(body?.password || '').length < 8) return respond(422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 8 characters.' });
      const u = users.find((x) => x.id === s.userId); if (u.password === body.password) return respond(422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' });
      u.password = body.password; return respond(200, { id: u.id, email: u.email });
    }

    // --- хранилище ---
    if (path.startsWith('/storage/v1/object/')) {
      const s = auth({ headers }); const a = s && s !== 'expired' ? actorOf(s) : null;
      if (method === 'POST') {
        if (!a || !OM.includes(a.role)) return respond(403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
        const key = path.replace('/storage/v1/object/media/', '');
        if (init.body instanceof Blob) files.set(decodeURIComponent(key), init.body);
        return respond(200, { Key: path.replace('/storage/v1/object/', '') });
      }
      if (method === 'DELETE') return respond(200, { message: 'Successfully deleted' });
    }

    // --- REST ---
    if (!path.startsWith('/rest/v1/')) return respond(404, { message: 'not found' });
    const name = path.slice('/rest/v1/'.length);
    const s = auth({ headers });
    if (s === 'expired') return respond(401, { code: 'PGRST301', message: 'JWT expired', details: null, hint: null });
    const ctx = { session: s, actor: s ? actorOf(s) : { role: null, id: null } };

    try {
      if (name.startsWith('rpc/')) {
        const fn = name.slice(4);
        if (!RPC[fn]) return respond(404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
        if (!RPC_PUBLIC.has(fn) && !s) return respond(401, { code: '42501', message: 'permission denied for function ' + fn });
        const out = RPC[fn](body || {}, ctx);
        return respond(200, out ?? null);
      }
      if (!PERM[name]) return respond(404, { code: '42P01', message: `relation "public.${name}" does not exist` });
      if (!s) return respond(401, { code: '42501', message: `permission denied for table ${name}` });
      const perm = PERM[name]; const actor = ctx.actor;
      const sel = params.find(([k]) => k === 'select')?.[1];
      const prefer = headers.get('prefer') || '';
      if (method === 'GET' || method === 'HEAD') {
        let rows = perm.select.includes(actor.role) ? source(name) : [];
        rows = applyFilters(rows, params);
        rows = applyOrder(rows, params.find(([k]) => k === 'order')?.[1]);
        const total = rows.length;
        const off = Number(params.find(([k]) => k === 'offset')?.[1] || 0); const lim = params.find(([k]) => k === 'limit')?.[1];
        rows = rows.slice(off, lim != null ? off + Number(lim) : undefined);
        const h = {};
        if (/count=exact/.test(prefer)) h['content-range'] = `${rows.length ? off : '*'}${rows.length ? `-${off + rows.length - 1}` : ''}/${total}`;
        return respond(200, project(rows, sel).map((r) => JSON.parse(JSON.stringify(r))), h);
      }
      if (method === 'POST') {
        const list = Array.isArray(body) ? body : [body]; const out = [];
        for (const item of list) out.push(insertRow(name, item, actor));
        return respond(201, project(out, sel).map((r) => JSON.parse(JSON.stringify(r))));
      }
      if (method === 'PATCH') {
        if (!perm.update?.includes(actor.role)) return respond(200, []);
        const rows = applyFilters(T[name], params); const out = [];
        for (const r of rows) out.push(updateRow(name, r, body, actor));
        return respond(200, project(out, sel).map((r) => JSON.parse(JSON.stringify(r))));
      }
      if (method === 'DELETE') {
        if (!perm.delete?.includes(actor.role)) return respond(200, []);
        const rows = applyFilters(T[name], params); const out = [];
        for (const r of rows) out.push(deleteRow(name, r, actor));
        return respond(200, out.map((r) => JSON.parse(JSON.stringify(r))));
      }
      return respond(405, { message: 'method not allowed' });
    } catch (e) {
      if (e instanceof FakeErr) return errResp(e);
      console.error('[fake]', e);
      return respond(500, { code: 'XX000', message: String(e?.message || e) });
    }
  }

  seed();
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== base) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 15));
    return handle(url, { ...(typeof input === 'string' ? {} : { method: input.method }), ...init });
  };
  window.__fake = { T, users, fileUrl: (path) => (files.has(path) ? URL.createObjectURL(files.get(path)) : null), expireTokens() { forceExpired = true; }, today: hotelToday, reset() { /* перезагрузка страницы пересоздаёт данные */ } };
  return window.__fake;
}
