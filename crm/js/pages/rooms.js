// Номера и цены: типы номеров (тексты RU/EN, цена, фото), список номеров, закрытие номеров на даты.
import { S, loadRef, can } from '../state.js';
import { html, setHtml, on, $, som, fmtRange, parseNum } from '../util.js';
import { spinner, errorState, emptyState, openModal, busy, toast, toastError, confirmDialog, optionsHtml } from '../ui.js';
import { errText } from '../api.js';
import { icon } from '../icons.js';
import { roomTag } from '../components.js';
import { openBlockForm } from './housekeeping.js';

const MAX_PHOTOS = 8;
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

export default async function mount(ctx) {
  const root = ctx.root;
  const st = { tab: 'types', roomType: '' };
  let blocks = [];

  function setActionsForTab() {
    const label = { types: 'Тип номера', rooms: 'Номер', blocks: 'Закрыть номер' }[st.tab];
    ctx.setActions(html`<button class="btn btn-primary btn-sm" data-act="add">${icon('plus', 16)}<span>${label}</span></button>`, {
      add: async () => {
        if (st.tab === 'types') { if (await openTypeForm()) await refresh(); }
        else if (st.tab === 'rooms') { if (await openRoomForm()) await refresh(); }
        else if (await pickRoomForBlock()) await refresh();
      },
    });
  }

  async function fetchBlocks() {
    blocks = await S.api.from('room_blocks').select('*').gte('date_to', S.today).order('date_from').limit(200);
  }

  async function refresh() {
    try {
      await Promise.all([loadRef(['types', 'rooms']), fetchBlocks()]);
      if (ctx.alive()) render();
    } catch (e) { toastError(e); }
  }

  function typesView() {
    if (!S.types.length) return emptyState('Типов номеров пока нет', 'Добавьте первый тип: его цена и описание появятся на сайте.');
    return html`<div class="stack">${S.types.map((t) => {
      const count = S.rooms.filter((r) => r.type_id === t.id).length;
      return html`<section class="panel"><div class="panel-b">
        <div class="bk-head">
          <div class="grow">
            <div style="font:500 18px/1.25 var(--f-disp)">${t.name_ru} <span class="mut" style="font:400 14px var(--f-ui)">· ${t.name_en}</span></div>
            <div class="mut" style="margin-top:3px">${som(t.base_price)} за ночь · до ${t.capacity} гостей${t.area_m2 ? ` · ${String(t.area_m2).replace('.', ',')} м²` : ''} · номеров: ${count}</div>
          </div>
          <button class="btn btn-sm" data-type="${t.id}">Изменить</button>
        </div>
        <div class="chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
          <span class="chip ${t.is_public ? 'ok' : ''}">${t.is_public ? 'виден на сайте' : 'скрыт на сайте'}</span>
          ${t.is_active ? '' : html`<span class="chip bad">не продаётся</span>`}
          <span class="chip">${t.photos.length ? `фото: ${t.photos.length}` : 'без фото'}</span>
        </div>
        ${t.photos.length ? html`<div class="photo-strip">${t.photos.slice(0, 5).map((u) => html`<img src="${u}" alt="" loading="lazy" width="64" height="48">`)}</div>` : ''}
      </div></section>`;
    })}</div>`;
  }

  function roomsView() {
    const list = S.rooms.filter((r) => !st.roomType || String(r.type_id) === st.roomType);
    return html`
      <div class="toolbar"><select class="input sm" id="rtype" style="width:auto" aria-label="Тип номера">${optionsHtml(S.types.map((t) => [t.id, t.name_ru]), st.roomType, { empty: `Все типы · ${S.rooms.length}` })}</select></div>
      ${list.length ? html`<section class="panel"><div class="rows">${list.map((r) => {
        const t = S.typeById.get(r.type_id);
        return html`<button class="ri" data-room="${r.id}" style="width:100%;text-align:left;background:none;border-width:0 0 1px">
          ${roomTag(r.number, { off: !r.is_active })}
          <span class="main"><span class="t">${t?.name_ru || '—'}</span><span class="s">${r.floor} этаж${r.notes ? ` · ${r.notes}` : ''}</span></span>
          ${r.is_active ? '' : html`<span class="chip bad">не работает</span>`}
        </button>`;
      })}</div></section>` : emptyState('Нет номеров', 'Добавьте номер кнопкой вверху.')}`;
  }

  function blocksView() {
    return blocks.length ? html`<section class="panel"><div class="rows">${blocks.map((b) => {
      const r = S.roomById.get(b.room_id);
      return html`<div class="ri" data-block="${b.id}">
        ${roomTag(r?.number ?? '?')}
        <span class="main"><span class="t">${fmtRange(b.date_from, b.date_to)}</span><span class="s">${b.reason || 'Причина не указана'}</span></span>
        <span class="side-a"><button class="btn btn-sm" data-act="unblock">Открыть номер</button></span>
      </div>`;
    })}</div></section>` : emptyState('Закрытых номеров нет', 'Закройте номер на ремонт или по другой причине: в эти даты его нельзя будет забронировать.');
  }

  function render() {
    setActionsForTab();
    setHtml(root, html`
      <div class="toolbar"><div class="seg" role="tablist" aria-label="Раздел">
        <button data-tab="types" aria-pressed="${st.tab === 'types'}">Типы и цены</button>
        <button data-tab="rooms" aria-pressed="${st.tab === 'rooms'}">Номера</button>
        <button data-tab="blocks" aria-pressed="${st.tab === 'blocks'}">Закрытые ${blocks.length ? html`<span class="badge">${blocks.length}</span>` : ''}</button>
      </div></div>
      <div id="tab-body">${st.tab === 'types' ? typesView() : st.tab === 'rooms' ? roomsView() : blocksView()}</div>`);
  }

  on(root, 'click', '[data-tab]', (e, el) => { st.tab = el.dataset.tab; render(); });
  on(root, 'click', '[data-type]', async (e, el) => { const t = S.typeById.get(Number(el.dataset.type)); if (t && await openTypeForm(t)) await refresh(); });
  on(root, 'click', '[data-room]', async (e, el) => { const r = S.roomById.get(Number(el.dataset.room)); if (r && await openRoomForm(r)) await refresh(); });
  on(root, 'change', '#rtype', (e, el) => { st.roomType = el.value; render(); root.querySelector('#rtype')?.focus(); });
  on(root, 'click', '[data-act="unblock"]', async (e, el) => {
    const id = Number(el.closest('[data-block]').dataset.block);
    await busy(el, async () => {
      const out = await S.api.from('room_blocks').remove().eq('id', id);
      if (!out.length) throw new Error('Не удалось открыть номер');
      toast('Номер снова доступен для брони');
      await refresh();
    });
  });

  ctx.setTitle('Номера и цены');
  setHtml(root, spinner());
  try {
    await Promise.all([loadRef(['types', 'rooms']), fetchBlocks()]);
    if (!ctx.alive()) return;
    render();
  } catch (e) {
    if (!ctx.alive()) return;
    setHtml(root, errorState(e));
    root.querySelector('[data-retry]')?.addEventListener('click', () => ctx.navigate('rooms'));
  }
}

function pickRoomForBlock() {
  const m = openModal({
    title: 'Какой номер закрыть?',
    size: 'sm',
    body: html`
      <form id="pf" novalidate>
        <label class="field"><span>Номер</span><select class="input" name="room">${optionsHtml(S.rooms.filter((r) => r.is_active).map((r) => [r.id, `${r.number} · ${S.typeById.get(r.type_id)?.name_ru || ''}`]), '')}</select></label>
        <div class="actions"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Дальше</button></div>
      </form>`,
  });
  return new Promise((resolve) => {
    $('#pf', m.el).addEventListener('submit', (e) => { e.preventDefault(); m.close(Number(e.target.room.value)); });
    m.closed.then(async (id) => {
      const room = id ? S.roomById.get(id) : null;
      resolve(room ? await openBlockForm(room) : false);
    });
  });
}

// ---------- номер ----------
function openRoomForm(room = null) {
  const r = room || {};
  const m = openModal({
    title: room ? `Номер ${room.number}` : 'Новый номер',
    size: 'sm',
    body: html`
      <form id="rf" novalidate>
        <div class="row2">
          <label class="field"><span>Номер</span><input class="input" name="number" value="${r.number || ''}" maxlength="12" autocomplete="off" required></label>
          <label class="field"><span>Этаж</span><input class="input" name="floor" inputmode="numeric" value="${r.floor ?? 1}"></label>
        </div>
        <label class="field"><span>Тип номера</span><select class="input" name="type">${optionsHtml(S.types.map((t) => [t.id, t.name_ru]), r.type_id ?? S.types[0]?.id)}</select></label>
        <label class="field"><span>Заметка для персонала</span><input class="input" name="notes" value="${r.notes || ''}" placeholder="Например, вид во двор" autocomplete="off"></label>
        <label class="check"><input type="checkbox" name="active" ${r.is_active === false ? '' : 'checked'}><span>Номер работает (можно бронировать)</span></label>
        <p class="form-err" id="rf-err" role="alert"></p>
        <div class="actions ${room ? 'split' : ''}">
          ${room && can('owner', 'manager') ? html`<button type="button" class="btn btn-danger btn-ghost" data-del>Удалить</button>` : ''}
          <span style="display:flex;gap:8px"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">${room ? 'Сохранить' : 'Добавить'}</button></span>
        </div>
      </form>`,
  });
  const f = $('#rf', m.el);
  const err = $('#rf-err', m.el);
  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const number = f.number.value.trim();
      const floor = parseNum(f.floor.value);
      if (!number) { err.textContent = 'Укажите номер.'; f.number.focus(); return; }
      if (!Number.isInteger(floor) || floor < -3 || floor > 60) { err.textContent = 'Этаж — целое число.'; return; }
      if (!f.type.value) { err.textContent = 'Сначала добавьте тип номера.'; return; }
      const row = { number, floor, type_id: Number(f.type.value), notes: f.notes.value.trim(), is_active: f.active.checked };
      if (!room) row.sort_order = Number.isFinite(Number(number)) ? Number(number) : Math.max(0, ...S.rooms.map((x) => x.sort_order || 0)) + 1;
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          const out = room ? await S.api.from('rooms').update(row).eq('id', room.id) : await S.api.from('rooms').insert(row);
          if (!out.length) throw new Error('Нет прав на изменение');
          toast(room ? 'Номер сохранён' : 'Номер добавлен');
          m.close(true);
        } catch (x) { err.textContent = errText(x); }
      });
    });
    f.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: `Удалить номер ${room.number}?`, text: 'Если по номеру были брони, удалить его нельзя: отключите номер, и он пропадёт из продажи.', okText: 'Удалить', danger: true }))) return;
      try {
        const out = await S.api.from('rooms').remove().eq('id', room.id);
        if (!out.length) throw new Error('Нет прав на удаление');
        toast('Номер удалён');
        m.close(true);
      } catch (x) { err.textContent = errText(x); }
    });
    m.closed.then((v) => resolve(v === true));
  });
}

// ---------- тип номера ----------
async function resizeImage(file, maxSide = 1600, quality = 0.82) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Не удалось обработать фото'))), 'image/jpeg', quality));
}

function openTypeForm(type = null) {
  const t = type || {};
  let photos = [...(t.photos || [])];
  const m = openModal({
    title: type ? t.name_ru : 'Новый тип номера',
    size: 'lg',
    body: html`
      <form id="tf" novalidate>
        <div class="row2 stack-m">
          <label class="field"><span>Название (русский)</span><input class="input" name="name_ru" value="${t.name_ru || ''}" maxlength="80" autocomplete="off" required></label>
          <label class="field"><span>Название (English)</span><input class="input" name="name_en" value="${t.name_en || ''}" maxlength="80" autocomplete="off" required></label>
        </div>
        <div class="row4">
          <label class="field"><span>Цена за ночь</span><input class="input" name="price" inputmode="decimal" value="${t.base_price ?? ''}" required></label>
          <label class="field"><span>Гостей до</span><input class="input" name="capacity" inputmode="numeric" value="${t.capacity ?? 2}"></label>
          <label class="field"><span>Площадь, м²</span><input class="input" name="area" inputmode="decimal" value="${t.area_m2 ?? ''}"></label>
          <label class="field"><span>Порядок</span><input class="input" name="sort" inputmode="numeric" value="${t.sort_order ?? (S.types.length + 1) * 10}"></label>
        </div>
        <div class="row2 stack-m">
          <label class="field"><span>Описание (русский)</span><textarea class="input" name="desc_ru" rows="4" maxlength="1200">${t.description_ru || ''}</textarea></label>
          <label class="field"><span>Описание (English)</span><textarea class="input" name="desc_en" rows="4" maxlength="1200">${t.description_en || ''}</textarea></label>
        </div>
        <div class="row2 stack-m">
          <label class="field"><span>Удобства (русский)</span><textarea class="input" name="am_ru" rows="5" placeholder="По одному в строке">${(t.amenities_ru || []).join('\n')}</textarea></label>
          <label class="field"><span>Удобства (English)</span><textarea class="input" name="am_en" rows="5" placeholder="One per line">${(t.amenities_en || []).join('\n')}</textarea></label>
        </div>
        <div class="field"><span>Фото на сайте</span>
          ${type ? html`<div id="photos"></div>
            <label class="btn btn-sm" style="align-self:flex-start;margin-top:6px">${icon('image', 16)}<span>Добавить фото</span><input type="file" id="pfile" accept="image/jpeg,image/png,image/webp" multiple hidden></label>
            <span class="hint">Первое фото главное. До ${MAX_PHOTOS} штук, большие уменьшаются автоматически. Фото сохраняются сразу.</span>`
            : html`<span class="hint">Фото можно добавить после сохранения типа.</span>`}
        </div>
        <label class="check"><input type="checkbox" name="is_public" ${t.is_public === false ? '' : 'checked'}><span>Показывать на сайте</span></label>
        <label class="check"><input type="checkbox" name="is_active" ${t.is_active === false ? '' : 'checked'}><span>Продаётся (можно бронировать)</span></label>
        <p class="form-err" id="tf-err" role="alert"></p>
        <div class="actions ${type ? 'split' : ''}">
          ${type ? html`<button type="button" class="btn btn-danger btn-ghost" data-del>Удалить тип</button>` : ''}
          <span style="display:flex;gap:8px"><button type="button" class="btn" data-close>Закрыть</button><button class="btn btn-primary" type="submit">${type ? 'Сохранить' : 'Создать тип'}</button></span>
        </div>
      </form>`,
  });
  const f = $('#tf', m.el);
  const err = $('#tf-err', m.el);
  let changed = false;

  function drawPhotos() {
    const box = $('#photos', m.el);
    if (!box) return;
    setHtml(box, photos.length ? html`<div class="photo-grid">${photos.map((u, i) => html`<figure class="ph"><img src="${u}" alt="Фото ${i + 1}" loading="lazy">${i === 0 ? html`<figcaption>главное</figcaption>` : ''}<button type="button" class="btn-icon ph-x" data-ph="${i}" aria-label="Убрать фото ${i + 1}">${icon('x', 16)}</button></figure>`)}</div>` : html`<p class="mut" style="margin:0">Фото пока нет: на сайте будет узор вместо снимка.</p>`);
  }
  async function savePhotos() {
    const out = await S.api.from('room_types').update({ photos }).eq('id', type.id);
    if (!out.length) throw new Error('Нет прав на изменение');
    changed = true;
  }
  if (type) {
    drawPhotos();
    m.el.addEventListener('click', async (e) => {
      const b = e.target instanceof Element ? e.target.closest('[data-ph]') : null;
      if (!b) return;
      const i = Number(b.dataset.ph);
      const url = photos[i];
      const prev = photos;
      photos = photos.filter((_, k) => k !== i);
      try {
        await savePhotos();
        const path = S.api.pathFromPublicUrl(url);
        if (path) { try { await S.api.removeFile(path); } catch { /* файл уже удалён, не критично */ } }
        drawPhotos();
      } catch (x) { photos = prev; err.textContent = errText(x); drawPhotos(); }
    });
    $('#pfile', m.el).addEventListener('change', async (e) => {
      const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
      e.target.value = '';
      if (!files.length) { err.textContent = `Уже ${MAX_PHOTOS} фото: уберите лишнее.`; return; }
      err.textContent = '';
      const btn = e.target.closest('label');
      btn.setAttribute('aria-busy', 'true');
      try {
        for (const file of files) {
          if (file.size > 25 * 1024 * 1024) throw new Error('Файл больше 25 МБ.');
          let blob;
          try { blob = await resizeImage(file); } catch { throw new Error('Не удалось прочитать фото. Подойдут JPEG, PNG и WebP.'); }
          const path = `types/${t.code}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
          const url = await S.api.upload(path, blob);
          photos = [...photos, url];
          await savePhotos();
          drawPhotos();
        }
        toast('Фото добавлено');
      } catch (x) { err.textContent = errText(x); } finally { btn.removeAttribute('aria-busy'); }
    });
  }

  return new Promise((resolve) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const price = parseNum(f.price.value);
      const capacity = parseNum(f.capacity.value);
      const area = f.area.value.trim() === '' ? null : parseNum(f.area.value);
      const sort = parseNum(f.sort.value);
      if (f.name_ru.value.trim().length < 2) { err.textContent = 'Укажите русское название.'; f.name_ru.focus(); return; }
      if (f.name_en.value.trim().length < 2) { err.textContent = 'Укажите английское название: оно нужно для английской версии сайта.'; f.name_en.focus(); return; }
      if (!Number.isFinite(price) || price < 0) { err.textContent = 'Цена — число от нуля.'; f.price.focus(); return; }
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 12) { err.textContent = 'Гостей — от 1 до 12.'; return; }
      if (area !== null && !(area > 0)) { err.textContent = 'Площадь — положительное число или пусто.'; return; }
      const row = {
        name_ru: f.name_ru.value.trim(), name_en: f.name_en.value.trim(), base_price: price, capacity, area_m2: area,
        sort_order: Number.isFinite(sort) ? Math.round(sort) : 0,
        description_ru: f.desc_ru.value.trim(), description_en: f.desc_en.value.trim(),
        amenities_ru: lines(f.am_ru.value), amenities_en: lines(f.am_en.value),
        is_public: f.is_public.checked, is_active: f.is_active.checked,
      };
      if (!type) {
        const taken = new Set(S.types.map((x) => x.code));
        let code = slug(row.name_en) || 'type';
        if (taken.has(code)) { let n = 2; while (taken.has(`${code}_${n}`)) n++; code = `${code}_${n}`; }
        row.code = code;
      }
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          const out = type ? await S.api.from('room_types').update(row).eq('id', type.id) : await S.api.from('room_types').insert(row);
          if (!out.length) throw new Error('Нет прав на изменение');
          toast(type ? 'Тип сохранён' : 'Тип создан: теперь можно добавить фото');
          m.close(true);
        } catch (x) { err.textContent = errText(x); }
      });
    });
    f.querySelector('[data-del]')?.addEventListener('click', async () => {
      const used = S.rooms.filter((r) => r.type_id === type.id).length;
      if (used) { err.textContent = `Тип нельзя удалить: в нём ${used} номеров. Перенесите номера в другой тип или снимите галочку «Продаётся».`; return; }
      if (!(await confirmDialog({ title: `Удалить тип «${type.name_ru}»?`, text: 'Фото этого типа тоже будут удалены.', okText: 'Удалить', danger: true }))) return;
      try {
        const out = await S.api.from('room_types').remove().eq('id', type.id);
        if (!out.length) throw new Error('Нет прав на удаление');
        for (const u of photos) { const p = S.api.pathFromPublicUrl(u); if (p) { try { await S.api.removeFile(p); } catch { /* не критично */ } } }
        toast('Тип удалён');
        m.close(true);
      } catch (x) { err.textContent = errText(x); }
    });
    m.closed.then((v) => resolve(v === true || changed));
  });
}
