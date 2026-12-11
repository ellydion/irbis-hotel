"""Узор «шкура снежного барса» для сайта: кольца-розетки и мелкие пятна, тон в тон.

Запуск: python3 tools/gen_coat.py  ->  site/assets/coat.svg
Результат воспроизводим (фиксированное зерно). Розетки — разомкнутые кольца из закруглённых дуг,
как у знака отеля (tools/make_brand.py). Размещение — "бросание дисков": розетки не налезают друг на друга.
"""
import math
import random
import sys
from pathlib import Path

W, H = 1600, 1000
INK = '#1D2B36'
BG = '#E9EEF1'
SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 11
OUT = Path(__file__).resolve().parent.parent / 'site' / 'assets' / 'coat.svg'


def n(x, d=1):
    s = f'{x:.{d}f}'
    return s.rstrip('0').rstrip('.') if '.' in s else s


def symbol(k, rnd):
    """Одна розетка радиусом 100: 4-5 дуг со скруглёнными концами и разной толщиной."""
    cnt = rnd.choice([4, 5, 5, 5, 6])
    gaps = [rnd.uniform(24, 46) for _ in range(cnt)]
    rest = 360 - sum(gaps)
    w = [rnd.uniform(0.55, 1.45) for _ in range(cnt)]
    spans = [rest * x / sum(w) for x in w]
    a = rnd.uniform(0, 360)
    jx, jy = rnd.uniform(-4, 4), rnd.uniform(-4, 4)
    parts = []
    for i in range(cnt):
        r = 100 * rnd.uniform(0.9, 1.1)
        sw = rnd.uniform(24, 38)
        a0, a1 = a + gaps[i] / 2, a + gaps[i] / 2 + spans[i]
        a = a1 + gaps[i] / 2
        x0, y0 = r * math.cos(math.radians(a0)) + jx, r * math.sin(math.radians(a0)) + jy
        x1, y1 = r * math.cos(math.radians(a1)) + jx, r * math.sin(math.radians(a1)) + jy
        large = 1 if (a1 - a0) > 180 else 0
        parts.append(f'<path d="M{n(x0)} {n(y0)}A{n(r)} {n(r)} 0 {large} 1 {n(x1)} {n(y1)}" stroke-width="{n(sw)}"/>')
    # слабая «тень» внутри кольца: центр шкуры чуть темнее фона
    inner = f'<circle r="{n(rnd.uniform(52, 64))}" fill="{INK}" fill-opacity=".10" stroke="none"/>'
    return f'<g id="r{k}" fill="none" stroke="{INK}" stroke-linecap="round">{inner}{"".join(parts)}</g>'


def main():
    rnd = random.Random(SEED)
    symbols = [symbol(k, rnd) for k in range(9)]

    # --- розетки ---
    placed = []  # (x, y, r_eff)
    tries = 0
    while tries < 9000:
        tries += 1
        r = rnd.uniform(36, 74)            # масштаб: радиус кольца в пикселях
        reff = r * 1.22                    # с учётом толщины дуг
        x, y = rnd.uniform(-30, W + 30), rnd.uniform(-30, H + 30)
        gap = rnd.uniform(4, 20)
        if all(math.hypot(x - px, y - py) >= reff + pr + gap for px, py, pr in placed):
            placed.append((x, y, reff))
    uses = []
    for x, y, reff in placed:
        r = reff / 1.22
        k = rnd.randrange(len(symbols))
        op = rnd.choices([0.065, 0.095, 0.13], weights=[35, 40, 25])[0]
        rot = rnd.uniform(0, 360)
        sc = r / 100
        uses.append(f'<use href="#r{k}" transform="translate({n(x)} {n(y)}) rotate({n(rot)}) scale({n(sc, 3)})" opacity="{op}"/>')

    # --- мелкие пятна в промежутках ---
    spots = []
    t2 = 0
    while t2 < 14000 and len(spots) < 420:
        t2 += 1
        x, y = rnd.uniform(0, W), rnd.uniform(0, H)
        r = rnd.choice([2.5, 3.5, 4.5, 6, 7.5, 9])
        if any(math.hypot(x - px, y - py) < pr + r + 7 for px, py, pr in placed):
            continue
        if any(math.hypot(x - sx, y - sy) < sr + r + 9 for sx, sy, sr in spots):
            continue
        spots.append((x, y, r))
    dots = []
    for x, y, r in spots:
        op = rnd.choice([0.10, 0.14, 0.18])
        if r >= 6 and rnd.random() < 0.3:   # редкие пятна — короткие капсулы
            ang = rnd.uniform(0, 180)
            ln = r * rnd.uniform(0.9, 1.5)
            dots.append(f'<path d="M{n(-ln)} 0H{n(ln)}" transform="translate({n(x)} {n(y)}) rotate({n(ang)})" stroke="{INK}" stroke-width="{n(r * 1.5)}" stroke-linecap="round" opacity="{op}"/>')
        else:
            dots.append(f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}" fill="{INK}" opacity="{op}"/>')

    smoke_parts = []
    for _ in range(16):
        cx, cy = rnd.uniform(0, W), rnd.uniform(0, H)
        rx, ry = rnd.uniform(120, 300), rnd.uniform(70, 170)
        ang = rnd.uniform(-35, 35)
        dark = rnd.random() < 0.6
        smoke_parts.append(f'<ellipse cx="{n(cx)}" cy="{n(cy)}" rx="{n(rx)}" ry="{n(ry)}" transform="rotate({n(ang)} {n(cx)} {n(cy)})" fill="{"#6F8794" if dark else "#fff"}" opacity="{0.09 if dark else 0.28}"/>')
    smoke = '<g filter="url(#blur)">' + ''.join(smoke_parts) + '</g>'

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" preserveAspectRatio="xMidYMid slice">
<defs>
<filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="55"/></filter>
<radialGradient id="g" cx=".32" cy=".38" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".55" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#C3D0D8" stop-opacity=".35"/></radialGradient>
{"".join(symbols)}
</defs>
<rect width="{W}" height="{H}" fill="{BG}"/>
<rect width="{W}" height="{H}" fill="url(#g)"/>
{smoke}
<g>{"".join(uses)}</g>
<g>{"".join(dots)}</g>
</svg>
'''
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(svg, encoding='utf-8')
    print(f'{OUT}: {len(svg) / 1024:.0f} KB, розеток {len(placed)}, пятен {len(spots)}')


if __name__ == '__main__':
    main()
