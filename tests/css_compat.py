# Проверка site.css на совместимость с телевизорами и масштаб на больших экранах (браузер не нужен).
# Запуск: python3 tests/css_compat.py
# Что проверяется:
#  - в базовых правилах нет приёмов, которых нет в Chromium 61-85 (inset, margin-inline, aspect-ratio, gap у flex,
#    min()/max()/clamp(), svh/dvh, env(), :is/:where, :focus-visible без запасного :focus): такой приём допустим только
#    вторым объявлением после запасного в том же правиле либо внутри @supports;
#  - размеры в rem (кроме разрешённых px), чтобы страница целиком росла на больших экранах;
#  - правило масштаба «от 1600px 1vw» на месте.
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from legacycss import parse, MATH_RE, SMALL_UNITS_RE  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CSS = os.path.join(HERE, '..', 'site', 'css', 'site.css')
src = open(CSS, encoding='utf-8').read()

fails = []


def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond:
        fails.append(name)


def modern_reason(prop, value, display):
    if re.match(r'^inset(-inline|-block)?$', prop):
        return 'inset'
    if re.match(r'^(margin|padding)-(inline|block)$', prop):
        return prop
    if prop == 'aspect-ratio':
        return 'aspect-ratio'
    if prop in ('gap', 'row-gap', 'column-gap') and display in ('flex', 'inline-flex'):
        return 'gap у flex'
    if MATH_RE.search(value):
        return 'min()/max()/clamp()'
    if SMALL_UNITS_RE.search(value):
        return 'svh/dvh'
    if 'env(' in value:
        return 'env()'
    return None


COVERS = {'font-size': {'font'}, 'line-height': {'font'}, 'font-weight': {'font'}}
problems = []
unguarded_focus = []
px_left = []


def walk(nodes, in_supports=False, in_media_cond=''):
    for node in nodes:
        if node[0] == 'rule':
            _, sel, decls = node
            rest = sel.replace(':not(:focus-visible)', '')
            if ':focus-visible' in rest:
                unguarded_focus.append(sel)
            if re.search(r':(is|where)\(', sel):
                problems.append((sel, ':is/:where'))
            display = None
            for p, v in decls:
                if p == 'display' and v.split():
                    display = v.split()[0].lower()
            seen = set()
            for p, v in decls:
                why = modern_reason(p, v, display)
                if why and not in_supports:
                    has_fallback = p in seen or any(c in seen for c in COVERS.get(p, ()))
                    if not has_fallback:
                        problems.append((sel, f'{p}: {v[:50]} ({why}) без запасного значения'))
                if not why:
                    seen.add(p)
                for tok in re.findall(r'(?<![\w.#-])-?\d*\.?\d+px\b', re.sub(r'url\([^)]*\)', '', v)):
                    # разрешено: 999px (круглый край, масштабировать нечего) и у скрытой ловушки формы -9999px / 1px
                    if tok == '999px' or ('.trap' in sel and tok in ('-9999px', '1px')):
                        continue
                    px_left.append((sel, f'{p}: {v[:40]}'))
        else:
            _, prelude, children, decls = node
            name = prelude.split(None, 1)[0].lower()
            if children is not None:
                walk(children, in_supports or name == '@supports', prelude)


walk(parse(src))

check('в базовых правилах нет приёмов, которых нет в браузерах телевизоров', not problems, '; '.join(f'{s}: {w}' for s, w in problems[:6]))
check(':focus-visible только внутри :not(:focus-visible) (с запасным :focus)', not unguarded_focus, '; '.join(unguarded_focus[:4]))
check('размеры в rem: px остались только в условиях @media и у круглых краёв/ловушки формы', not px_left, '; '.join(f'{s} {d}' for s, d in px_left[:6]))
check('правило масштаба «от 1600px 1vw»', bool(re.search(r'@media \(min-width: 1600px\) \{ html \{ font-size: 1vw; \} \}', src)))

print()
print('ИТОГ:', 'ВСЁ ПРОШЛО' if not fails else f'ПРОВАЛЕНО: {len(fails)}')
sys.exit(1 if fails else 0)
