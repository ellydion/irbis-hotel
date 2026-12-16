// Запуск CRM: вход, первичная настройка, каркас приложения, меню.
import { createApi, errText } from './api.js';
import { S, applySettings, loadRef, refreshNewRequests, can } from './state.js';
import { html, setHtml, $, $$, on, initials, dateInTz } from './util.js';
import { icon, mark } from './icons.js';
import { toast, openModal, busy, spinner } from './ui.js';
import { ROUTES, startRouter, navigate, allowed, defaultRoute } from './router.js';
import { ROLE } from './labels.js';
import { CONFIG } from './config.js';

const app = document.getElementById('app');
let rerun = null;
let actionHandlers = {};

async function boot() {
  const q = new URLSearchParams(location.search);
  if (q.get('demo') === '1') {
    const { installFake } = await import('../demo/fake-backend.js');
    installFake({ fresh: q.get('fresh') === '1' });
    S.demo = true;
  }
  S.api = createApi();
  if (S.demo) {
    // в демо-режиме фото не уходят на сервер: показываем локальную копию
    const realUrl = S.api.publicUrl.bind(S.api);
    S.api.publicUrl = (path) => window.__fake.fileUrl(path) || realUrl(path);
  }
  S.api.onChange((ev) => { if (ev === 'signedout' && !S.signingOut) showLogin('Сессия завершена. Войдите снова.'); });
  if (S.api.session) await enter(); else showLogin();
}

// ---------- экраны до входа ----------
function gate(inner) {
  setHtml(app, html`<div class="gate"><div class="gate-card">${inner}</div></div>`);
}
const brandBlock = (sub) => html`<img class="gate-logo" src="icons/logo.png" width="720" height="300" alt="Irbis Hotel"><p class="gate-sub">${sub}</p>`;

const DEMO_USERS = [['owner@demo.irbis', 'Владелец'], ['manager@demo.irbis', 'Управляющий'], ['front@demo.irbis', 'Администратор'], ['maid@demo.irbis', 'Горничная'], ['repair@demo.irbis', 'Техник']];

function showLogin(message = '') {
  S.staff = null;
  gate(html`
    ${brandBlock('Вход для сотрудников')}
    <form id="login" novalidate>
      <label class="field"><span>Почта</span><input class="input" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Пароль</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-err" id="login-err" role="alert">${message}</p>
      <button class="btn btn-dark btn-block" type="submit">Войти</button>
    </form>
    ${S.demo ? html`<div class="demo-box"><b>Демо-режим.</b> Данные ненастоящие и пропадают при обновлении страницы. Войти как:
      <div class="seg" id="demo-users">${DEMO_USERS.map(([e, n]) => html`<button type="button" data-email="${e}">${n}</button>`)}</div></div>` : ''}`);
  const form = $('#login');
  const err = $('#login-err');
  const submit = async () => {
    err.textContent = '';
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) { err.textContent = 'Введите почту и пароль.'; return; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try {
      await S.api.signIn(email, password);
      await enter();
    } catch (e) {
      err.textContent = errText(e);
      btn.disabled = false; btn.removeAttribute('aria-busy');
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#demo-users')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-email]'); if (!b) return;
    form.email.value = b.dataset.email; form.password.value = 'demo123456'; submit();
  });
  form.email.focus();
}

function showSetup() {
  gate(html`
    ${brandBlock('Первый запуск')}
    <p class="mut" style="margin-bottom:14px">В системе пока нет сотрудников. Вы входите первым — станьте владельцем: потом вы сможете добавлять остальных.</p>
    <form id="claim">
      <label class="field"><span>Как вас зовут</span><input class="input" name="name" autocomplete="name" placeholder="Например, Адилет Токтогулов" required></label>
      <p class="form-err" id="claim-err" role="alert"></p>
      <button class="btn btn-dark btn-block" type="submit">Стать владельцем</button>
      <div class="actions"><button class="btn btn-ghost btn-sm" type="button" id="so">Выйти</button></div>
    </form>`);
  const f = $('#claim');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = f.name.value.trim();
    if (!name) { f.name.focus(); return; }
    await busy(f.querySelector('button[type=submit]'), async () => {
      try { await S.api.rpc('claim_owner', { p_full_name: name }); await enter(); } catch (err) { $('#claim-err').textContent = errText(err); }
    });
  });
  $('#so').addEventListener('click', logout);
}

function showNoAccess(b) {
  const email = S.api.session?.user?.email || '';
  gate(html`
    ${brandBlock('Нет доступа')}
    <p class="mut">${b.staff && !b.staff.is_active ? 'Ваш доступ отключён. Обратитесь к владельцу отеля.' : html`Учётная запись ${email} не привязана к сотруднику. Попросите владельца добавить эту почту в раздел «Сотрудники».`}</p>
    <div class="actions"><button class="btn" id="so">Выйти</button></div>`);
  $('#so').addEventListener('click', logout);
}

function showFatal(e) {
  gate(html`
    ${brandBlock('Не удалось загрузить')}
    <p class="mut">${errText(e)}</p>
    <div class="actions split"><button class="btn btn-ghost" id="so">Выйти</button><button class="btn btn-dark" id="retry">Повторить</button></div>`);
  $('#so').addEventListener('click', logout);
  $('#retry').addEventListener('click', () => enter());
}

async function logout() {
  S.signingOut = true;
  await S.api.signOut();
  S.signingOut = false;
  location.hash = '';
  showLogin();
}

// ---------- вход в систему ----------
async function enter() {
  setHtml(app, html`<div style="min-height:100vh;display:grid;place-items:center">${spinner()}</div>`);
  let b;
  try {
    b = await S.api.rpc('crm_bootstrap');
  } catch (e) {
    if (!S.api.session) return undefined; // сессия закончилась: уже показан вход
    if (e.status === 401 || e.status === 403) { await logout(); return undefined; }
    return showFatal(e);
  }
  S.today = b.today;
  if (b.needs_setup) return showSetup();
  if (!b.staff || !b.staff.is_active) return showNoAccess(b);
  S.staff = b.staff;
  applySettings(b.settings);
  try { await loadRef(); } catch (e) { return showFatal(e); }
  buildShell();
  refreshNewRequests();
  return undefined;
}

// ---------- каркас ----------
const GROUPS = [
  ['today', 'chart', 'requests', 'bookings'],
  ['guests', 'payments'],
  ['housekeeping', 'reports', 'rooms'],
  ['staff', 'settings', 'audit'],
];
const TABS_FRONT = ['today', 'chart', 'requests', 'bookings'];

function navLink(name, cls = '') {
  const r = ROUTES[name];
  return html`<a href="#/${name}" data-nav="${name}" class="${cls}">${icon(r.icon)}<span>${r.title.replace('Уборка и задания', 'Уборка')}</span>${r.badge ? html`<span class="badge" data-badge="requests"></span>` : ''}</a>`;
}

function buildShell() {
  const s = S.staff;
  const groups = GROUPS.map((g) => g.filter((n) => allowed(n))).filter((g) => g.length);
  const tabs = can('housekeeper', 'maintenance') ? ['housekeeping'] : TABS_FRONT;
  setHtml(app, html`
    <div class="app">
      <aside class="side">
        <a class="brand" href="#/">${mark(34)}<span><b>Irbis</b><small>CRM отеля</small></span></a>
        <nav class="nav" aria-label="Разделы">
          ${groups.map((g, i) => html`${i ? html`<hr>` : ''}${g.map((n) => navLink(n))}`)}
        </nav>
        <div class="side-foot">
          <div class="me"><span class="avatar" aria-hidden="true">${initials(s.full_name)}</span><span class="who"><b class="trunc">${s.full_name}</b><span>${ROLE[s.role]}</span></span></div>
          <button class="link" data-act="password">${icon('key', 16)} Сменить пароль</button>
          <button class="link" data-act="logout">${icon('logout', 16)} Выйти</button>
          ${S.demo ? html`<span style="font-size:12px;color:var(--lamp-d)">Демо-режим</span>` : ''}
        </div>
      </aside>
      <div class="main">
        <header class="top"><span id="pback"></span><h1 id="ptitle"></h1><div class="acts" id="pacts"></div></header>
        <main id="view" class="view" tabindex="-1"></main>
      </div>
      <nav class="tabbar" aria-label="Быстрый доступ">
        ${tabs.map((n) => navLink(n))}
        <button type="button" data-act="more">${icon('more')}<span>Ещё</span></button>
      </nav>
    </div>`);
  const view = $('#view');

  on(app, 'click', '[data-act]', (e, el) => {
    const act = el.dataset.act;
    if (el.closest('#pacts')) { actionHandlers[act]?.(el, e); return; }
    if (act === 'logout') logout();
    else if (act === 'password') passwordDialog();
    else if (act === 'more') moreSheet();
  });

  rerun = startRouter({
    view,
    onRoute: ({ name, route, title, actions, handlers }) => {
      $$('[data-nav]', app).forEach((a) => { if (a.dataset.nav === (route.parent || name)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
      $('#ptitle').textContent = title;
      const back = $('#pback');
      if (route.parent) setHtml(back, html`<a class="btn-icon" href="#/${route.parent}" aria-label="Назад к разделу «${ROUTES[route.parent].title}»">${icon('left')}</a>`);
      else back.replaceChildren();
      if (actions !== undefined) { setHtml($('#pacts'), actions); actionHandlers = handlers || {}; }
    },
  });
  updateBadges();
}

// при смене страницы кнопки в шапке сбрасываются
window.addEventListener('hashchange', () => { const p = $('#pacts'); if (p) { p.replaceChildren(); actionHandlers = {}; } });

function updateBadges() {
  $$('[data-badge="requests"]').forEach((b) => { b.textContent = S.newRequests ? String(S.newRequests) : ''; });
}
document.addEventListener('irbis:badges', updateBadges);

function moreSheet() {
  const shown = new Set(can('housekeeper', 'maintenance') ? ['housekeeping'] : TABS_FRONT);
  const rest = GROUPS.flat().filter((n) => allowed(n) && !shown.has(n));
  const m = openModal({
    title: 'Разделы',
    body: html`
      <nav class="rows" aria-label="Все разделы">
        ${rest.map((n) => html`<a class="ri" href="#/${n}" data-more>${icon(ROUTES[n].icon)}<span class="main"><span class="t">${ROUTES[n].title}</span></span>${icon('right', 18)}</a>`)}
      </nav>
      <div class="note" style="margin-top:12px"><b>${S.staff.full_name}</b> · ${ROLE[S.staff.role]}<br><span class="mut">${S.api.session?.user?.email || ''}</span></div>
      <div class="actions split">
        <button class="btn" data-act2="password">${icon('key', 16)} Сменить пароль</button>
        <button class="btn btn-danger" data-act2="logout">${icon('logout', 16)} Выйти</button>
      </div>
      <p class="mut3" style="font-size:12px;margin-top:10px;text-align:center">Irbis CRM ${CONFIG.APP_VERSION}${S.demo ? ' · демо' : ''}</p>`,
  });
  m.el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest('[data-more]')) m.close();
    const a = t?.closest('[data-act2]')?.dataset.act2;
    if (a === 'logout') { m.close(); logout(); } else if (a === 'password') { m.close(); passwordDialog(); }
  });
}

function passwordDialog() {
  const m = openModal({
    title: 'Сменить пароль',
    size: 'sm',
    body: html`
      <form id="pw" novalidate>
        <label class="field"><span>Новый пароль</span><input class="input" name="p1" type="password" autocomplete="new-password" minlength="8" required><span class="hint">Не меньше 8 символов.</span></label>
        <label class="field"><span>Повторите пароль</span><input class="input" name="p2" type="password" autocomplete="new-password" required></label>
        <p class="form-err" id="pw-err" role="alert"></p>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-dark" type="submit">Сохранить</button></div>
      </form>`,
  });
  const f = $('#pw', m.el);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#pw-err', m.el);
    if (f.p1.value.length < 8) { err.textContent = 'Пароль должен быть не короче 8 символов.'; return; }
    if (f.p1.value !== f.p2.value) { err.textContent = 'Пароли не совпадают.'; return; }
    await busy(f.querySelector('[type=submit]'), async () => {
      try { await S.api.changePassword(f.p1.value); m.close(); toast('Пароль изменён'); } catch (x) { err.textContent = errText(x); }
    });
  });
}

// обновляем «сегодня» после полуночи и счётчик заявок при возвращении на вкладку
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !S.staff) return;
  refreshNewRequests();
  const real = dateInTz(Date.now());
  if (S.today && real !== S.today) { S.today = real; rerun?.(); }
});
setInterval(() => { if (S.staff && !document.hidden) refreshNewRequests(); }, 60000);

export { navigate, defaultRoute };
boot().catch((e) => { console.error(e); showFatal(e); });
