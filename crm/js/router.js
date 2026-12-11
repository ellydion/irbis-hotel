// Маршрутизация по адресу после # (например #/booking/1001). Страницы подгружаются по требованию.
import { S, can } from './state.js';
import { setHtml } from './util.js';
import { spinner, errorState } from './ui.js';

const FRONT = ['owner', 'manager', 'receptionist'];
const OM = ['owner', 'manager'];
const ALL = ['owner', 'manager', 'receptionist', 'housekeeper', 'maintenance'];

export const ROUTES = {
  today: { title: 'Сегодня', icon: 'today', roles: FRONT, mod: () => import('./pages/today.js') },
  chart: { title: 'Шахматка', icon: 'chart', roles: FRONT, wide: true, mod: () => import('./pages/chart.js') },
  requests: { title: 'Заявки', icon: 'requests', roles: FRONT, badge: true, mod: () => import('./pages/requests.js') },
  bookings: { title: 'Брони', icon: 'bookings', roles: FRONT, mod: () => import('./pages/bookings.js') },
  booking: { title: 'Бронь', roles: FRONT, parent: 'bookings', mod: () => import('./pages/booking.js') },
  guests: { title: 'Гости', icon: 'guests', roles: FRONT, mod: () => import('./pages/guests.js') },
  guest: { title: 'Гость', roles: FRONT, parent: 'guests', mod: () => import('./pages/guest.js') },
  payments: { title: 'Оплаты', icon: 'payments', roles: FRONT, mod: () => import('./pages/payments.js') },
  housekeeping: { title: 'Уборка', icon: 'housekeeping', roles: ALL, mod: () => import('./pages/housekeeping.js') },
  reports: { title: 'Отчёты', icon: 'reports', roles: OM, mod: () => import('./pages/reports.js') },
  rooms: { title: 'Номера и цены', icon: 'rooms', roles: OM, mod: () => import('./pages/rooms.js') },
  staff: { title: 'Сотрудники', icon: 'staff', roles: ['owner'], mod: () => import('./pages/staff.js') },
  settings: { title: 'Настройки отеля', icon: 'settings', roles: OM, mod: () => import('./pages/settings.js') },
  audit: { title: 'Журнал изменений', icon: 'audit', roles: OM, mod: () => import('./pages/audit.js') },
};

export const defaultRoute = () => (can('housekeeper', 'maintenance') ? 'housekeeping' : 'today');
export const allowed = (name) => !!ROUTES[name] && ROUTES[name].roles.includes(S.staff?.role);

export function parseHash(h = location.hash) {
  const raw = h.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const [name = '', ...params] = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: name || defaultRoute(), params, query: new URLSearchParams(queryPart) };
}

export function navigate(path, { replace = false } = {}) {
  const target = `#/${path.replace(/^#?\/?/, '')}`;
  if (location.hash === target) { window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
  if (replace) location.replace(target); else location.hash = target;
}

export function currentRoute() { return parseHash(); }

let cleanup = null;
let seq = 0;

export function startRouter({ view, onRoute }) {
  async function run() {
    const my = ++seq;
    const { name, params, query } = parseHash();
    if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
    if (!allowed(name)) { navigate(defaultRoute(), { replace: true }); return; }
    const route = ROUTES[name];
    const root = document.createElement('div');
    root.className = 'page';
    setHtml(root, spinner());
    view.replaceChildren(root);
    view.classList.toggle('wide', !!route.wide);
    let title = route.title;
    onRoute?.({ name, route, params, query, title });
    document.title = `${title} · Irbis CRM`;
    const ctx = {
      root, params, query, name,
      alive: () => my === seq,
      setTitle(t) { if (my !== seq) return; title = t; onRoute?.({ name, route, params, query, title: t }); document.title = `${t} · Irbis CRM`; },
      setActions(r, handlers = {}) { if (my !== seq) return; onRoute?.({ name, route, params, query, title, actions: r, handlers }); },
      navigate,
    };
    try {
      const mod = await route.mod();
      if (my !== seq) return;
      root.replaceChildren();
      const out = await mod.default(ctx);
      if (my !== seq) { if (typeof out === 'function') try { out(); } catch { /* ignore */ } return; }
      if (typeof out === 'function') cleanup = out;
    } catch (e) {
      if (my !== seq) return;
      console.error(e);
      setHtml(root, errorState(e));
      root.querySelector('[data-retry]')?.addEventListener('click', run);
    }
  }
  window.addEventListener('hashchange', run);
  run();
  return run;
}
