// Общее состояние приложения и справочники (номера, типы, сотрудники).
import { setCurrency, setTimezone } from './util.js';

export const S = {
  api: null,
  staff: null, // текущий сотрудник
  settings: null,
  today: null, // «сегодня» по часовому поясу отеля
  types: [],
  rooms: [],
  staffList: [],
  typeById: new Map(),
  roomById: new Map(),
  staffById: new Map(),
  roomByNumber: new Map(),
  newRequests: 0,
  demo: false,
};

export const role = () => S.staff?.role || '';
export const can = (...roles) => roles.includes(role());
export const isManager = () => can('owner', 'manager');
export const canFront = () => can('owner', 'manager', 'receptionist'); // работа с бронями, гостями, оплатами

export function applySettings(settings) {
  S.settings = settings;
  if (settings) {
    setCurrency(settings.currency);
    setTimezone(settings.timezone);
  }
}

export async function loadRef(parts = ['types', 'rooms', 'staff']) {
  const api = S.api;
  const jobs = [];
  if (parts.includes('types')) jobs.push(api.from('room_types').select('*').order('sort_order').order('id').then((r) => { S.types = r; S.typeById = new Map(r.map((t) => [t.id, t])); }));
  if (parts.includes('rooms')) jobs.push(api.from('rooms').select('*').order('sort_order').order('number').limit(500).then((r) => { S.rooms = r; S.roomById = new Map(r.map((x) => [x.id, x])); S.roomByNumber = new Map(r.map((x) => [x.number, x])); }));
  if (parts.includes('staff')) jobs.push(api.from('staff').select('id,full_name,role,email,phone,is_active,auth_user_id').order('full_name').then((r) => { S.staffList = r; S.staffById = new Map(r.map((x) => [x.id, x])); }));
  await Promise.all(jobs);
}

export const typeOf = (room) => S.typeById.get(room?.type_id);
export const roomLabel = (roomId) => S.roomById.get(roomId)?.number ?? '?';
export const staffName = (id) => S.staffById.get(id)?.full_name || '';

export async function refreshNewRequests() {
  if (!canFront()) return 0;
  try {
    const rows = await S.api.from('booking_requests').select('id').eq('status', 'new').limit(1).count();
    S.newRequests = rows.count || 0;
  } catch { /* не критично */ }
  document.dispatchEvent(new CustomEvent('irbis:badges'));
  return S.newRequests;
}
