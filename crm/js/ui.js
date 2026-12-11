// Интерфейсные помощники: уведомления, окна, подтверждения, кнопки в процессе.
import { html, raw, setHtml, esc, $ } from './util.js';
import { icon } from './icons.js';
import { errText } from './api.js';

// ---------- уведомления ----------
let toastHost;
export function toast(message, kind = 'ok', ms = 3600) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toasts';
    toastHost.setAttribute('role', 'status');
    toastHost.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastHost);
  }
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  t.textContent = message;
  toastHost.appendChild(t);
  const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 250); };
  setTimeout(kill, kind === 'err' ? Math.max(ms, 5200) : ms);
  t.addEventListener('click', kill);
}
export const toastError = (e) => { console.warn(e); toast(errText(e), 'err'); };

// ---------- окна ----------
export function openModal({ title = '', body = '', size = 'md', className = '' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal modal-${size} ${className}`.trim();
  setHtml(dlg, html`
    <div class="modal-box">
      <header class="modal-h">
        <h2 class="modal-t">${title}</h2>
        <button type="button" class="btn-icon" data-close aria-label="Закрыть">${icon('x')}</button>
      </header>
      <div class="modal-b" data-body>${body}</div>
    </div>`);
  document.body.appendChild(dlg);
  let resolveClosed;
  const closed = new Promise((r) => { resolveClosed = r; });
  let result;
  const ctl = {
    el: dlg,
    body: $('[data-body]', dlg),
    closed,
    close(res) { result = res; if (dlg.open) dlg.close(); else { dlg.remove(); resolveClosed(result); } },
    setTitle(t) { $('.modal-t', dlg).textContent = t; },
  };
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || (e.target instanceof Element && e.target.closest('[data-close]'))) ctl.close();
  });
  dlg.addEventListener('close', () => { dlg.remove(); resolveClosed(result); });
  dlg.addEventListener('cancel', () => { /* Esc закрывает как обычно */ });
  dlg.showModal();
  // автофокус на первом поле
  const first = dlg.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
  if (first && matchMedia('(pointer:fine)').matches) first.focus();
  return ctl;
}

export function confirmDialog({ title = 'Подтвердите действие', text = '', okText = 'Да', cancelText = 'Отмена', danger = false } = {}) {
  const m = openModal({
    title,
    size: 'sm',
    body: html`
      <p class="confirm-text">${text}</p>
      <div class="actions">
        <button type="button" class="btn" data-no>${cancelText}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${okText}</button>
      </div>`,
  });
  m.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest('[data-yes]')) m.close(true);
    else if (t?.closest('[data-no]')) m.close(false);
  });
  return m.closed.then((v) => v === true);
}

// окно с полем ввода причины/заметки
export function promptDialog({ title, label, placeholder = '', okText = 'Сохранить', required = true, value = '', multiline = false } = {}) {
  const m = openModal({
    title,
    size: 'sm',
    body: html`
      <form data-form>
        <label class="field"><span>${label}</span>
          ${multiline
            ? html`<textarea class="input" name="v" rows="3" placeholder="${placeholder}">${value}</textarea>`
            : html`<input class="input" name="v" placeholder="${placeholder}" value="${value}" autocomplete="off">`}
        </label>
        <div class="actions">
          <button type="button" class="btn" data-close>Отмена</button>
          <button class="btn btn-primary">${okText}</button>
        </div>
      </form>`,
  });
  m.el.querySelector('[data-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = new FormData(e.target).get('v').toString().trim();
    if (required && !v) { e.target.querySelector('[name=v]').focus(); return; }
    m.close(v);
  });
  return m.closed;
}

// ---------- кнопки в процессе ----------
export async function busy(btn, fn) {
  if (btn?.disabled) return undefined;
  btn?.setAttribute('aria-busy', 'true');
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (e) {
    toastError(e);
    return undefined;
  } finally {
    if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
}

// ---------- мелкие блоки ----------
export const spinner = (text = 'Загрузка…') => html`<div class="loading" role="status"><span class="spin"></span>${text}</div>`;
export const emptyState = (title, hint = '', action = '') => html`<div class="empty"><div class="empty-t">${title}</div>${hint ? html`<div class="empty-h">${hint}</div>` : ''}${action}</div>`;
export const errorState = (e, retryAttr = 'data-retry') => html`<div class="empty empty-err"><div class="empty-t">Не удалось загрузить</div><div class="empty-h">${errText(e)}</div><button class="btn" ${raw(retryAttr)}>Повторить</button></div>`;

export function formObject(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

export const optionsHtml = (items, selected, { empty } = {}) => html`${empty != null ? html`<option value="">${empty}</option>` : ''}${items.map(([v, l]) => html`<option value="${v}" ${String(v) === String(selected) ? raw('selected') : ''}>${l}</option>`)}`;
export { esc };
