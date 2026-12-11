// Столбчатая диаграмма на SVG без внешних библиотек.
// Правила: столбцы не толще 24 px, скругление 4 px только на свободном конце, зазор 2 px, тонкая сетка,
// подписи текстом чернил (не цветом данных), подсказка по наведению и с клавиатуры (стрелки).
import { esc } from './util.js';

const COL = { bar: '#3F6679', barSoft: '#9DB8C7', barHot: '#27495A', grid: '#E3E9ED', axis: '#B9C5CC', ink: '#485A67' };

export function niceTicks(max, count = 4) {
  if (!(max > 0)) return { yMax: 1, ticks: [0, 1] };
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || 10 * pow;
  const yMax = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = 0; v <= yMax + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return { yMax, ticks };
}

// подпись оси: полностью до 10 000, дальше компактно
export function tickLabel(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${String(Math.round((v / 1e6) * 10) / 10).replace('.', ',')} млн`;
  if (a >= 1e4) return `${Math.round(v / 1e3)} тыс`;
  return new Intl.NumberFormat('ru-RU').format(v);
}

const barPath = (x, y, w, h, r) => {
  const rr = Math.min(r, w / 2, h);
  return h <= 0 ? '' : `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};

/**
 * cfg: {
 *   points: [{ label: 'YYYY-MM-DD', value, future?, title, rows: [[имя, значение], ...] }],
 *   yMax?, ticks?, fmtTick?, height?, ariaLabel
 * }
 */
export function mountColumns(el, cfg) {
  const H = cfg.height || 190;
  const M = { l: 46, r: 6, t: 10, b: 26 };
  let active = -1;
  let current = null;

  function layout() {
    const width = Math.max(260, Math.floor(el.clientWidth || 320));
    const pts = cfg.points;
    const max = Math.max(...pts.map((p) => p.value), 0);
    const { yMax, ticks } = cfg.ticks ? { yMax: cfg.yMax, ticks: cfg.ticks } : niceTicks(max);
    const W = width - M.l - M.r;
    const ph = H - M.t - M.b;
    const slot = W / pts.length;
    const bw = Math.max(2, Math.min(24, slot - 2));
    return { width, pts, yMax, ticks, W, ph, slot, bw };
  }

  function draw() {
    if (!el.isConnected) return;
    const L = layout();
    current = L;
    const y = (v) => M.t + L.ph - (v / L.yMax) * L.ph;
    const every = Math.max(1, Math.ceil(36 / L.slot));
    const fmt = cfg.fmtTick || tickLabel;
    const grid = L.ticks.map((t) => `<line x1="${M.l}" x2="${M.l + L.W}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 0 ? COL.axis : COL.grid}" stroke-width="1"/><text x="${M.l - 8}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('');
    const bars = L.pts.map((p, i) => {
      const cx = M.l + L.slot * i + L.slot / 2;
      const h = (Math.max(p.value, 0) / L.yMax) * L.ph;
      return `<path class="col${p.future ? ' fut' : ''}" data-i="${i}" d="${barPath(cx - L.bw / 2, M.t + L.ph - h, L.bw, h, 4)}" fill="${p.future ? COL.barSoft : COL.bar}"/>`;
    }).join('');
    const xl = L.pts.map((p, i) => {
      if (i % every !== 0) return '';
      const d = p.label;
      const cx = M.l + L.slot * i + L.slot / 2;
      const txt = p.xlabel != null ? p.xlabel : (i === 0 || d.endsWith('-01') ? `${+d.slice(8)}.${d.slice(5, 7)}` : String(+d.slice(8)));
      return `<text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(txt)}</text>`;
    }).join('');
    const hit = L.pts.map((p, i) => `<rect class="hit" data-i="${i}" x="${M.l + L.slot * i}" y="${M.t}" width="${L.slot}" height="${L.ph}" fill="transparent"/>`).join('');
    el.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${L.width} ${H}" width="${L.width}" height="${H}" role="img" aria-label="${esc(cfg.ariaLabel || '')}">
      ${grid}${bars}${xl}<line class="cursor" x1="0" x2="0" y1="${M.t}" y2="${M.t + L.ph}" stroke="${COL.axis}" stroke-width="1" visibility="hidden"/>${hit}</svg><div class="tip" role="status" hidden></div>`;
    if (active >= 0) show(active);
  }

  function show(i) {
    const L = current;
    const p = L?.pts[i];
    if (!p) return;
    active = i;
    el.querySelectorAll('.col').forEach((c) => { c.setAttribute('fill', Number(c.dataset.i) === i ? COL.barHot : (L.pts[Number(c.dataset.i)].future ? COL.barSoft : COL.bar)); });
    const cx = M.l + L.slot * i + L.slot / 2;
    const cur = el.querySelector('.cursor');
    cur.setAttribute('x1', cx); cur.setAttribute('x2', cx); cur.setAttribute('visibility', 'visible');
    const tip = el.querySelector('.tip');
    tip.replaceChildren();
    const h = document.createElement('div'); h.className = 'tip-h'; h.textContent = p.title; tip.appendChild(h);
    (p.rows || []).forEach(([k, v]) => {
      const row = document.createElement('div'); row.className = 'tip-r';
      const b = document.createElement('b'); b.textContent = v;
      const s = document.createElement('span'); s.textContent = k;
      row.append(b, s); tip.appendChild(row);
    });
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const right = cx + 14 + tw <= L.width;
    const left = right ? cx + 14 : Math.max(cx - 14 - tw, 0);
    tip.style.left = `${left}px`;
    tip.style.top = '0px';
  }
  function hide() {
    active = -1;
    el.querySelectorAll('.col').forEach((c) => c.setAttribute('fill', current.pts[Number(c.dataset.i)].future ? COL.barSoft : COL.bar));
    el.querySelector('.cursor')?.setAttribute('visibility', 'hidden');
    const tip = el.querySelector('.tip'); if (tip) tip.hidden = true;
  }

  const idxFromEvent = (e) => {
    const hit = e.target instanceof Element ? e.target.closest('.hit') : null;
    return hit ? Number(hit.dataset.i) : -1;
  };
  el.addEventListener('pointermove', (e) => { const i = idxFromEvent(e); if (i >= 0) show(i); });
  el.addEventListener('pointerdown', (e) => { const i = idxFromEvent(e); if (i >= 0) show(i); });
  el.addEventListener('pointerleave', hide);
  el.tabIndex = 0;
  el.addEventListener('keydown', (e) => {
    if (!current) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); show(Math.min(active < 0 ? 0 : active + 1, current.pts.length - 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(Math.max(active < 0 ? 0 : active - 1, 0)); }
    else if (e.key === 'Escape') hide();
  });
  el.addEventListener('blur', hide);

  let t;
  const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(draw, 120); });
  ro.observe(el);
  draw();
  return { destroy() { ro.disconnect(); } };
}
