// Повторно используемые куски разметки.
import { html, raw, som, fmtRange, nights, telHref, waHref, fmtDay, money } from './util.js';
import { icon } from './icons.js';
import { BOOKING_STATUS, HK_STATUS, SOURCE, METHOD, ROLE } from './labels.js';
import { S } from './state.js';

export const statusChip = (s) => html`<span class="chip st-${s}">${BOOKING_STATUS[s] || s}</span>`;
export const hkChip = (s) => html`<span class="chip hk-${s}">${HK_STATUS[s] || s}</span>`;
export const roleLabel = (r) => ROLE[r] || r;
export const sourceLabel = (s) => SOURCE[s] || s;
export const methodLabel = (m) => METHOD[m] || m;
export const roomTag = (number, { sm = false, off = false } = {}) => html`<span class="roomtag${sm ? ' sm' : ''}${off ? ' off' : ''}">${number}</span>`;

// остаток по брони: для выехавших это долг, для остальных — сумма к оплате
export function balanceChip(b) {
  const bal = Number(b.balance) || 0;
  if (['cancelled', 'no_show'].includes(b.status)) return '';
  if (bal > 0.005) return b.status === 'checked_out' ? html`<span class="chip bad num">Долг ${som(bal)}</span>` : html`<span class="chip info num">К оплате ${som(bal)}</span>`;
  if (bal < -0.005) return html`<span class="chip info num">Переплата ${som(-bal)}</span>`;
  return html`<span class="chip ok">Оплачено</span>`;
}

export function phoneActions(phone, { size = 'btn-sm' } = {}) {
  const tel = telHref(phone);
  if (!tel) return '';
  return html`<a class="btn ${size}" href="${tel}">${icon('phone', 16)}<span>Позвонить</span></a><a class="btn ${size}" href="${waHref(phone)}" target="_blank" rel="noopener noreferrer">${icon('chat', 16)}<span>WhatsApp</span></a>`;
}

// короткая строка брони для списков
export function bookingLine(b, { showGuest = true, link = true } = {}) {
  const inner = html`
    ${roomTag(b.room_number)}
    <span class="main">
      <span class="t">${showGuest ? b.guest_name : `Бронь №${b.id}`} ${b.guest_blacklisted ? html`<span class="chip bad">чёрный список</span>` : ''}</span>
      <span class="s">${fmtRange(b.check_in, b.check_out)} · ${nights(b.nights)}${b.room_type_name ? ` · ${b.room_type_name}` : ''}</span>
      <span class="chips">${statusChip(b.status)}${balanceChip(b)}</span>
    </span>`;
  return link ? html`<a class="ri" href="#/booking/${b.id}">${inner}</a>` : html`<div class="ri">${inner}</div>`;
}

export const typeName = (typeId) => S.typeById.get(typeId)?.name_ru || '—';
export const price = (n) => som(n);
export { money, fmtDay, raw };
