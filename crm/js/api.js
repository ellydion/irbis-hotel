// Тонкий клиент к Supabase: PostgREST (/rest/v1), вход (/auth/v1) и хранилище (/storage/v1).
// Без внешних библиотек. Все запросы идут через глобальный fetch (в демо-режиме он подменяется).
import { CONFIG } from './config.js';

const SESSION_KEY = 'irbis.session.v1';
const CYR = /[Ѐ-ӿ]/;

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', details = '', hint = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = String(code || '');
    this.details = details || '';
    this.hint = hint || '';
  }
}

// Понятный текст ошибки для человека
export function errText(e) {
  if (!(e instanceof ApiError)) return e?.message && CYR.test(e.message) ? e.message : 'Что-то пошло не так. Повторите действие.';
  const { status, code, message, details } = e;
  const text = `${message} ${details}`;
  if (status === 0) return 'Нет связи с сервером. Проверьте интернет и повторите.';
  switch (code) {
    case 'invalid_credentials': return 'Неверная почта или пароль.';
    case 'email_not_confirmed': return 'Почта не подтверждена. Создайте пользователя в Supabase с галочкой Auto Confirm.';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': return 'Слишком много попыток. Подождите минуту.';
    case 'weak_password': return 'Слишком простой пароль: нужно не меньше 8 символов.';
    case 'same_password': return 'Новый пароль совпадает со старым.';
    case 'user_banned': return 'Пользователь заблокирован.';
    case '23P01': return 'Номер уже занят на эти даты.';
    case '23503': return 'Нельзя выполнить: есть связанные записи.';
    case 'PGRST301': return 'Сессия истекла. Войдите снова.';
    case 'PGRST116': return 'Запись не найдена или нет доступа.';
    case '23505':
      if (/staff_email/.test(text)) return 'Сотрудник с такой почтой уже есть.';
      if (/tasks_one_open_cleaning/.test(text)) return 'Для этого номера уже есть открытая уборка.';
      if (/rooms_number/.test(text)) return 'Номер с таким названием уже есть.';
      if (/room_types_code/.test(text)) return 'Тип с таким кодом уже есть.';
      return 'Такая запись уже существует.';
    default:
  }
  if (/row-level security|permission denied/i.test(text)) return 'Недостаточно прав для этого действия.';
  if (CYR.test(message)) return message;
  if (status === 401) return 'Сессия истекла. Войдите снова.';
  if (status === 403) return 'Недостаточно прав для этого действия.';
  if (status >= 500) return 'Сервер временно недоступен. Повторите через минуту.';
  return `Не удалось выполнить действие${code ? ` (${code})` : ''}.`;
}

const quote = (v) => (/^[A-Za-z0-9_\-.:+]+$/.test(String(v)) ? String(v) : `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

class Query {
  constructor(api, path, method = 'GET') {
    this.api = api;
    this.path = path;
    this.method = method;
    this.params = [];
    this.orders = [];
    this.body = undefined;
    this.prefer = [];
    this.wantCount = false;
  }
  select(cols = '*') { this.params.push(['select', cols]); return this; }
  filter(col, op, val) { this.params.push([col, `${op}.${val}`]); return this; }
  eq(c, v) { return this.filter(c, 'eq', v); }
  neq(c, v) { return this.filter(c, 'neq', v); }
  gt(c, v) { return this.filter(c, 'gt', v); }
  gte(c, v) { return this.filter(c, 'gte', v); }
  lt(c, v) { return this.filter(c, 'lt', v); }
  lte(c, v) { return this.filter(c, 'lte', v); }
  like(c, v) { return this.filter(c, 'like', v); }
  ilike(c, v) { return this.filter(c, 'ilike', v); }
  is(c, v) { return this.filter(c, 'is', v); }
  in(c, arr) { return this.filter(c, 'in', `(${arr.map(quote).join(',')})`); }
  not(c, op, v) { return this.filter(c, 'not', `${op}.${v}`); }
  or(expr) { this.params.push(['or', `(${expr})`]); return this; }
  order(col, { asc = true, nulls = '' } = {}) { this.orders.push(`${col}.${asc ? 'asc' : 'desc'}${nulls ? `.nulls${nulls}` : ''}`); return this; }
  limit(n) { this.params.push(['limit', String(n)]); return this; }
  offset(n) { this.params.push(['offset', String(n)]); return this; }
  count() { this.wantCount = true; return this; }
  insert(rows) { this.method = 'POST'; this.body = rows; this.prefer.push('return=representation'); return this; }
  update(patch) { this.method = 'PATCH'; this.body = patch; this.prefer.push('return=representation'); return this; }
  remove() { this.method = 'DELETE'; this.prefer.push('return=representation'); return this; }
  async exec() {
    const qs = new URLSearchParams(this.params);
    if (this.orders.length) qs.set('order', this.orders.join(','));
    const prefer = [...this.prefer];
    if (this.wantCount) prefer.push('count=exact');
    const { data, res } = await this.api.request(`/rest/v1/${this.path}${qs.toString() ? `?${qs}` : ''}`, {
      method: this.method,
      body: this.body,
      headers: prefer.length ? { Prefer: prefer.join(',') } : {},
    });
    const rows = Array.isArray(data) ? data : data == null ? [] : [data];
    if (this.wantCount) {
      const cr = res.headers.get('content-range') || '';
      rows.count = Number(cr.split('/')[1]);
      if (Number.isNaN(rows.count)) rows.count = rows.length;
    }
    return rows;
  }
  then(resolve, reject) { return this.exec().then(resolve, reject); }
}

export function createApi({ url = CONFIG.SUPABASE_URL, key = CONFIG.SUPABASE_KEY } = {}) {
  let session = null;
  let refreshing = null;
  const listeners = new Set();

  try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; }

  const persist = (s) => {
    session = s;
    try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch { /* хранилище недоступно */ }
  };
  const emit = (ev) => listeners.forEach((fn) => { try { fn(ev); } catch { /* ignore */ } });
  const isJwtKey = key.startsWith('eyJ');

  function toError(status, data) {
    const d = data && typeof data === 'object' ? data : {};
    const message = d.message || d.msg || d.error_description || (typeof d.error === 'string' ? d.error : '') || (typeof data === 'string' ? data : '') || `HTTP ${status}`;
    const code = d.error_code || (typeof d.code === 'string' ? d.code : '') || (typeof d.code === 'number' ? '' : '');
    return new ApiError(message, { status, code, details: d.details || '', hint: d.hint || '' });
  }

  async function raw(path, { method = 'GET', body, headers = {}, token } = {}) {
    const h = { apikey: key, Accept: 'application/json', ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    else if (isJwtKey) h.Authorization = `Bearer ${key}`;
    let payload;
    if (body !== undefined) {
      if (body instanceof Blob || body instanceof ArrayBuffer) payload = body;
      else { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    }
    let res;
    try {
      res = await fetch(url + path, { method, headers: h, body: payload });
    } catch {
      throw new ApiError('network', { status: 0 });
    }
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = text; } }
    if (!res.ok) throw toError(res.status, data);
    return { data, res };
  }

  async function refresh() {
    if (!session?.refresh_token) throw new ApiError('Сессия истекла', { status: 401, code: 'PGRST301' });
    if (!refreshing) {
      refreshing = (async () => {
        try {
          const { data } = await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } });
          persist(shapeSession(data));
        } catch (e) {
          if (e.status === 400 || e.status === 401 || e.status === 403) { persist(null); emit('signedout'); }
          throw e;
        } finally { refreshing = null; }
      })();
    }
    return refreshing;
  }

  const shapeSession = (d) => ({
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
    user: { id: d.user?.id, email: d.user?.email },
  });

  async function accessToken() {
    if (!session) return null;
    if (session.expires_at - Math.floor(Date.now() / 1000) < 60) await refresh();
    return session?.access_token || null;
  }

  async function request(path, opts = {}, retried = false) {
    const token = await accessToken();
    try {
      return await raw(path, { ...opts, token });
    } catch (e) {
      if (e.status === 401 && session && !retried) {
        await refresh();
        return request(path, opts, true);
      }
      throw e;
    }
  }

  return {
    url,
    request,
    get session() { return session; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    from(table) { return new Query(this, table); },
    async rpc(fn, args = {}) {
      const { data } = await request(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args });
      return data;
    },
    async signIn(email, password) {
      const { data } = await raw('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: String(email).trim(), password } });
      persist(shapeSession(data));
      emit('signedin');
      return session;
    },
    async signOut() {
      const tok = session?.access_token;
      persist(null);
      try { if (tok) await raw('/auth/v1/logout?scope=local', { method: 'POST', token: tok }); } catch { /* уже вышли */ }
      emit('signedout');
    },
    async changePassword(password) {
      await request('/auth/v1/user', { method: 'PUT', body: { password } });
    },
    publicUrl(path) { return `${url}/storage/v1/object/public/media/${path.split('/').map(encodeURIComponent).join('/')}`; },
    async upload(path, blob) {
      await request(`/storage/v1/object/media/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'false', 'cache-control': 'max-age=31536000' },
      });
      return this.publicUrl(path);
    },
    async removeFile(path) {
      await request(`/storage/v1/object/media/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' });
    },
    // путь файла в бакете по его публичному адресу
    pathFromPublicUrl(u) {
      const marker = '/storage/v1/object/public/media/';
      const i = String(u).indexOf(marker);
      return i < 0 ? null : decodeURIComponent(String(u).slice(i + marker.length));
    },
  };
}
