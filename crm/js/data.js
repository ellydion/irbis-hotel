// Запросы к данным, которые нужны нескольким страницам.
import { S } from './state.js';
import { addDays, cleanTerm, digits, diffDays } from './util.js';

export const LIVE = ['confirmed', 'checked_in', 'checked_out']; // статусы, которые занимают номер

export async function getBooking(id) {
  const rows = await S.api.from('v_bookings').select('*').eq('id', id).limit(1);
  return rows[0] || null;
}

// брони, пересекающие период [from, to] (даты — «ночь заезда … последний день»)
export async function bookingsInRange(from, to, { statuses = ['confirmed', 'checked_in', 'checked_out', 'no_show'] } = {}) {
  return S.api.from('v_bookings').select('*').in('status', statuses).lte('check_in', to).gt('check_out', from).order('check_in').limit(900);
}

export async function blocksInRange(from, to) {
  return S.api.from('room_blocks').select('*').lt('date_from', to).gt('date_to', from).limit(500);
}

// свободные номера на ночи [ci, co)
export async function freeRooms(ci, co, { excludeBookingId = null } = {}) {
  const [bk, bl] = await Promise.all([
    S.api.from('bookings').select('id,room_id').in('status', LIVE).lt('check_in', co).gt('check_out', ci).limit(900),
    blocksInRange(ci, co),
  ]);
  const taken = new Set(bk.filter((b) => b.id !== excludeBookingId).map((b) => b.room_id));
  bl.forEach((b) => taken.add(b.room_id));
  return S.rooms.filter((r) => r.is_active && !taken.has(r.id));
}

export async function searchGuests(term, limit = 12) {
  const t = cleanTerm(term);
  if (t.length < 2) return [];
  const d = digits(t);
  const parts = [`full_name.ilike.*${t}*`];
  if (d.length >= 3) parts.push(`phone_digits.like.*${d}*`);
  return S.api.from('guests').select('*').or(parts.join(',')).order('full_name').limit(limit);
}

export const nightsBetween = (a, b) => (a && b ? diffDays(a, b) : 0);
export { addDays };
