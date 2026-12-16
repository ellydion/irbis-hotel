// Сборка страниц сайта: site/index.html (RU), site/en/index.html (EN), robots.txt, sitemap.xml, 404.html.
// Запуск:  node tools/build-site.mjs [--seed site-src/seed.json] [--origin https://irbis.world]
// Данные отеля берутся из seed.json (копия того, что отдаёт site_data()). После загрузки страницы
// сайт сам подтягивает свежие данные из базы, так что пересобирать нужно только при смене оформления или адреса.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalize, esc } from '../site/js/render.js';
import { T } from '../site/js/i18n.js';
import { renderDocument } from './page-template.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };

const origin = opt('--origin', 'https://irbis.world').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) { console.error('--origin должен быть вида https://irbis.world'); process.exit(1); }
const seedPath = path.resolve(root, opt('--seed', 'site-src/seed.json'));
const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
const site = normalize({ hotel: seed.hotel, room_types: seed.room_types });
if (!site.types.length) console.warn('Внимание: в seed нет ни одного публичного типа номеров.');

const site_dir = path.join(root, 'site');
const read = (p) => readFileSync(path.join(site_dir, p));
const h8 = (...bufs) => { const h = createHash('sha1'); bufs.forEach((b) => h.update(b)); return h.digest('hex').slice(0, 8); };
const ver = {
  css: h8(read('css/site.css')),
  js: h8(read('js/main.js'), read('js/render.js'), read('js/i18n.js'), read('js/config.js')),
};

function write(rel, text) {
  const file = path.join(site_dir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log('  ', rel, `${(Buffer.byteLength(text) / 1024).toFixed(1)} КБ`);
}

console.log(`Сборка для ${origin}`);
write('index.html', renderDocument('ru', site, { origin, ver }));
write('en/index.html', renderDocument('en', site, { origin, ver }));

write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${['ru', 'en'].map((l) => `  <url>
    <loc>${origin}${T[l].path}</loc>
    <xhtml:link rel="alternate" hreflang="ru" href="${origin}/"/>
    <xhtml:link rel="alternate" hreflang="en" href="${origin}/en/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}/"/>
  </url>`).join('\n')}
</urlset>
`);

const name = site.hotel.name;
write('404.html', `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>404: ${esc(name)}</title>
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="icon" href="/favicon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/site.css?v=${ver.css}">
</head>
<body>
<main class="nf-page">
  <div class="nf-box">
    <a href="/" aria-label="${esc(name)}"><img class="nf-logo" src="/assets/logo.png" alt="" width="1280" height="534"></a>
    <p class="nf-code">404</p>
    <h1>Страницы нет</h1>
    <p>Возможно, ссылка устарела или в ней опечатка.</p>
    <p class="nf-en">Page not found. The link may be outdated.</p>
    <p><a class="btn" href="/">На главную</a></p>
  </div>
</main>
</body>
</html>
`);
console.log('Готово. Версии: css', ver.css, ', js', ver.js);
