"""Фирменный знак Irbis: розетка снежного барса — кольцо из пяти пятен разной длины.
Генерирует SVG-знак и иконки приложения (PNG через Chromium)."""
import math, json, sys
from pathlib import Path

CX = CY = 32
# (начало°, конец°, радиус, толщина) — длины пятен разные, зазоры одинаковые
ARCS = [(-100, -76, 23, 11), (-36, 10, 22.5, 12), (50, 76, 23.5, 10.5), (116, 156, 22.5, 11.5), (196, 220, 23, 10)]

def pt(a, r):
    t = math.radians(a)
    return CX + r * math.cos(t), CY + r * math.sin(t)

def arc_d(a0, a1, r):
    x0, y0 = pt(a0, r); x1, y1 = pt(a1, r)
    large = 1 if (a1 - a0) % 360 > 180 else 0
    return f"M{x0:.2f} {y0:.2f}A{r} {r} 0 {large} 1 {x1:.2f} {y1:.2f}"

def mark_paths():
    return ''.join(f'<path d="{arc_d(a0, a1, r)}" stroke-width="{w}"/>' for a0, a1, r, w in ARCS)

def mark_svg(color='currentColor', size=64, extra=''):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 64 64" fill="none" '
            f'stroke="{color}" stroke-linecap="round" {extra}>{mark_paths()}</svg>')

def icon_svg(bg='#1D2B36', fg='#E2A33A', radius=14, pad=0):
    s = 1 - pad * 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="{radius}" fill="{bg}"/>'
            f'<g fill="none" stroke="{fg}" stroke-linecap="round" transform="translate({32 - 32 * s} {32 - 32 * s}) scale({s})">{mark_paths()}</g></svg>')

if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent
    (root / 'crm/icons').mkdir(exist_ok=True)
    (root / 'site').mkdir(exist_ok=True)
    (root / 'crm/icons/favicon.svg').write_text(icon_svg(), encoding='utf-8')
    (root / 'site/favicon.svg').write_text(icon_svg(), encoding='utf-8')
    (root / 'tools/mark-paths.txt').write_text(mark_paths(), encoding='utf-8')
    print(mark_paths())
