// Каркас страницы сайта. Используется только при сборке (tools/build-site.mjs);
// в браузер не попадает. Изменяемые из базы части размечены data-slot и рисуются функциями из site/js/render.js.
import { T } from '../site/js/i18n.js';
import { SLOTS, html, esc, str, sig, description, jsonLd } from '../site/js/render.js';

const slot = (lang, site, name) => {
  const out = str(SLOTS[name](lang, site));
  return { out, sig: sig(out) };
};
const opts = (from, to, sel) => { let o = ''; for (let i = from; i <= to; i++) o += `<option value="${i}"${i === sel ? ' selected' : ''}>${i}</option>`; return o; };

export function renderDocument(lang, site, { origin, ver }) {
  const t = T[lang];
  const alt = lang === 'ru' ? 'en' : 'ru';
  const name = site.hotel.name;
  const tagline = lang === 'en' ? site.hotel.tagline_en || site.hotel.tagline_ru : site.hotel.tagline_ru || site.hotel.tagline_en;
  const title = t.meta.title(name, tagline);
  const desc = description(lang, site);
  const url = `${origin}${t.path}`;
  const s = (n) => slot(lang, site, n);
  const top = s('top'); const nm = s('name'); const tag = s('tagline'); const optsS = s('options'); const rooms = s('rooms');
  const how = s('how'); const about = s('about'); const contacts = s('contacts'); const foot = s('footer'); const sticky = s('sticky');
  const f = t.form;

  return `<!doctype html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#E9EEF1">
<meta name="color-scheme" content="light">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="ru" href="${origin}/">
<link rel="alternate" hreflang="en" href="${origin}/en/">
<link rel="alternate" hreflang="x-default" href="${origin}/">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="icon" href="/favicon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="${t.ogLocale}">
<meta property="og:locale:alternate" content="${T[alt].ogLocale}">
<meta property="og:image" content="${origin}/assets/og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/assets/logo.png" as="image" fetchpriority="high">
<link rel="preload" href="/fonts/bitter-var.woff" as="font" type="font/woff" crossorigin>
<link rel="preload" href="/fonts/fira-regular.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="/css/site.css?v=${ver.css}">
<script type="application/ld+json" id="ld">${jsonLd(lang, site, origin)}</script>
</head>
<body class="lang-${lang}">
<a class="skip" href="#rooms">${esc(t.skip)}</a>
<header class="top" data-slot="top" data-sig="${top.sig}">${top.out}</header>

<main>
<section class="hero" aria-labelledby="h1">
  <div class="wrap hero-in">
    <div class="hero-title">
      <h1 id="h1" class="word" data-slot="name" data-sig="${nm.sig}">${nm.out}</h1>
      <p class="tagline" data-slot="tagline" data-sig="${tag.sig}">${tag.out}</p>
    </div>
    <div class="book" id="book">
      <form class="req" id="req" novalidate aria-labelledby="req-title">
        <h2 id="req-title">${esc(t.hero.formTitle)}</h2>
        <div class="grid2">
          <label class="f"><span>${esc(f.checkIn)}</span><input type="date" name="ci" required autocomplete="off"><small class="fe" data-for="ci"></small></label>
          <label class="f"><span>${esc(f.checkOut)}</span><input type="date" name="co" required autocomplete="off"><small class="fe" data-for="co"></small></label>
        </div>
        <div class="grid2">
          <label class="f"><span>${esc(f.adults)}</span><select name="adults">${opts(1, 8, 2)}</select><small class="fe" data-for="adults"></small></label>
          <label class="f"><span>${esc(f.children)}</span><select name="children">${opts(0, 6, 0)}</select></label>
        </div>
        <label class="f"><span>${esc(f.room)}</span><select name="room" data-slot="options" data-sig="${optsS.sig}">${optsS.out}</select></label>
        <label class="f"><span>${esc(f.name)}</span><input name="name" autocomplete="name" maxlength="100" required><small class="fe" data-for="name"></small></label>
        <label class="f"><span>${esc(f.phone)}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="40" placeholder="${esc(f.phoneHint)}" required><small class="fe" data-for="phone"></small></label>
        <details class="more">
          <summary>${esc(f.extra)}</summary>
          <label class="f"><span>${esc(f.email)}</span><input name="email" type="email" autocomplete="email" maxlength="120"><small class="fe" data-for="email"></small></label>
          <label class="f"><span>${esc(f.comment)}</span><textarea name="comment" rows="3" maxlength="1000"></textarea><small class="fe" data-for="comment"></small></label>
        </details>
        <div class="trap" aria-hidden="true"><label>${esc(f.trap)}<input name="hp_note" tabindex="-1" autocomplete="off"></label></div>
        <p class="err" id="req-err" role="alert"></p>
        <button class="btn big" type="submit" data-label="${esc(f.submit)}" data-busy="${esc(f.sending)}">${esc(f.submit)}</button>
        <p class="note">${esc(f.note)} ${esc(f.privacy)}</p>
        <noscript><p class="err">${esc(f.noscript)}</p></noscript>
      </form>
      <div class="done" id="req-done" hidden tabindex="-1" role="status"></div>
    </div>
  </div>
</section>

<section class="sec" id="rooms" aria-labelledby="h-rooms">
  <div class="wrap">
    <h2 id="h-rooms">${esc(t.rooms.title)}</h2>
    <p class="lead">${esc(t.rooms.lead)}</p>
    <div class="rooms" data-slot="rooms" data-sig="${rooms.sig}">${rooms.out}</div>
  </div>
</section>

<section class="sec alt" id="how" aria-labelledby="h-how">
  <div class="wrap">
    <h2 id="h-how">${esc(t.how.title)}</h2>
    <ol class="steps" data-slot="how" data-sig="${how.sig}">${how.out}</ol>
  </div>
</section>

<section class="sec" id="about" aria-labelledby="h-about">
  <div class="wrap about">
    <h2 id="h-about">${esc(t.about.title)}</h2>
    <div class="about-grid" data-slot="about" data-sig="${about.sig}">${about.out}</div>
  </div>
</section>

<section class="sec dark" id="contacts" data-slot="contacts" data-sig="${contacts.sig}"${contacts.out ? '' : ' hidden'}>${contacts.out}</section>
</main>

<footer class="foot-bar" data-slot="footer" data-sig="${foot.sig}">${foot.out}</footer>
<div class="sticky" id="sticky" data-slot="sticky" data-sig="${sticky.sig}">${sticky.out}</div>

<dialog class="lightbox" id="lightbox" aria-label="${esc(t.rooms.title)}">
  <div class="lb-top"><span class="lb-title"></span><span class="lb-count" aria-live="polite"></span><button type="button" class="lb-x" data-lb="close" aria-label="${esc(t.lightbox.close)}">×</button></div>
  <div class="lb-stage"><button type="button" class="lb-nav prev" data-lb="prev" aria-label="${esc(t.lightbox.prev)}">‹</button><img class="lb-img" alt=""><button type="button" class="lb-nav next" data-lb="next" aria-label="${esc(t.lightbox.next)}">›</button></div>
</dialog>

<script type="module" src="/js/main.js?v=${ver.js}" data-lang="${lang}"></script>
</body>
</html>
`;
}
