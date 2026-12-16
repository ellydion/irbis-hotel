"""Имитация «старых» браузеров телевизоров: из CSS убирается то, чего в них нет.

Настоящих старых браузеров в песочнице нет, поэтому поведение имитируется так же, как делает
браузер: объявление с незнакомым свойством или значением пропускается, правило с незнакомым
селектором пропускается целиком, @supports с незнакомым условием даёт «нет».

Профили:
  modern - ничего не убираем
  c79    - Chromium 79-86 (LG webOS 6, часть Samsung Tizen 6.x): нет inset, margin-inline, aspect-ratio,
           :focus-visible, svh/dvh, text-underline-offset, gap во flex (до 84)
  c70    - Chromium 61-78 (Tizen 5.x, webOS 5): всё из c79 плюс нет min()/max()/clamp(), :is/:where,
           prefers-reduced-motion
"""
import re

CAPS = {
    'modern': set(),
    'c79': {'inset', 'logical', 'aspect-ratio', 'focus-visible', 'small-units', 'underline-offset', 'flex-gap', 'appearance'},
    'c70': {'inset', 'logical', 'aspect-ratio', 'focus-visible', 'small-units', 'underline-offset', 'flex-gap', 'appearance',
            'math', 'is-where', 'reduced-motion'},
}

LOGICAL_PROPS = re.compile(r'^(margin|padding)-(inline|block)$|^inset(-inline|-block)?$|^(inline|block)-size$|^(min|max)-(inline|block)-size$')
MATH_RE = re.compile(r'(?<![\w-])(min|max|clamp)\(')
SMALL_UNITS_RE = re.compile(r'\d(svh|dvh|lvh|svw|dvw|lvw|svmin|dvmin|lvmin|svmax|dvmax|lvmax)\b')


def _strip_comments(css):
    return re.sub(r'/\*.*?\*/', '', css, flags=re.S)


def _scan(text, i, stops):
    """Идёт по тексту от i до первого из символов stops на нулевой глубине (мимо строк и скобок)."""
    depth = 0
    quote = None
    n = len(text)
    while i < n:
        c = text[i]
        if quote:
            if c == '\\':
                i += 2
                continue
            if c == quote:
                quote = None
        elif c in '"\'':
            quote = c
        elif c == '(' or c == '[':
            depth += 1
        elif c == ')' or c == ']':
            depth -= 1
        elif depth == 0 and c in stops:
            return i
        i += 1
    return n


def _split_top(text, sep):
    parts, i = [], 0
    while True:
        j = _scan(text, i, sep)
        parts.append(text[i:j])
        if j >= len(text):
            break
        i = j + 1
    return parts


def parse(css):
    """Возвращает список узлов: ('rule', selector, [(prop, value)]) или ('at', prelude, children|None, decls|None)."""
    css = _strip_comments(css)
    nodes, i, n = [], 0, len(css)
    while i < n:
        while i < n and css[i] in ' \t\r\n':
            i += 1
        if i >= n:
            break
        j = _scan(css, i, '{;')
        if j >= n:
            break
        prelude = css[i:j].strip()
        if css[j] == ';':
            nodes.append(('at', prelude, None, None))
            i = j + 1
            continue
        # блок до парной }
        k = j + 1
        depth = 1
        quote = None
        paren = 0
        while k < n and depth:
            c = css[k]
            if quote:
                if c == '\\':
                    k += 2
                    continue
                if c == quote:
                    quote = None
            elif c in '"\'':
                quote = c
            elif c == '(':
                paren += 1
            elif c == ')':
                paren -= 1
            elif paren == 0 and c == '{':
                depth += 1
            elif paren == 0 and c == '}':
                depth -= 1
            k += 1
        body = css[j + 1:k - 1]
        if prelude.startswith('@'):
            name = prelude.split(None, 1)[0].lower()
            if name in ('@media', '@supports'):
                nodes.append(('at', prelude, parse(body), None))
            else:
                nodes.append(('at', prelude, None, _decls(body)))
        else:
            nodes.append(('rule', prelude, _decls(body)))
        i = k
    return nodes


def _decls(body):
    out = []
    for part in _split_top(body, ';'):
        part = part.strip()
        if not part:
            continue
        j = _scan(part, 0, ':')
        if j >= len(part):
            continue
        out.append((part[:j].strip().lower(), part[j + 1:].strip()))
    return out


def decl_ok(prop, value, caps, display=None):
    if 'inset' in caps and re.match(r'^inset(-inline|-block)?$', prop):
        return False
    if 'logical' in caps and LOGICAL_PROPS.match(prop):
        return False
    if 'aspect-ratio' in caps and prop == 'aspect-ratio':
        return False
    if 'small-units' in caps and SMALL_UNITS_RE.search(value):
        return False
    if 'underline-offset' in caps and prop == 'text-underline-offset':
        return False
    if 'math' in caps and MATH_RE.search(value):
        return False
    if 'appearance' in caps and prop == 'appearance':
        return False
    if 'flex-gap' in caps and prop in ('gap', 'row-gap', 'column-gap') and display in ('flex', 'inline-flex'):
        return False
    return True


def selector_ok(sel, caps):
    if 'focus-visible' in caps and ':focus-visible' in sel:
        return False
    if 'is-where' in caps and re.search(r':(is|where)\(', sel):
        return False
    return True


def supports_ok(cond, caps):
    """Очень простой разбор условий @supports: (prop: value), not, and, or, скобки."""
    cond = cond.strip()
    # not (...)
    m = re.match(r'^not\s+(.*)$', cond, flags=re.S)
    if m:
        return not supports_ok(m.group(1), caps)
    # разбор верхнего уровня по and / or
    for op in (' or ', ' and '):
        parts, depth, cur = [], 0, ''
        i = 0
        while i < len(cond):
            c = cond[i]
            if c == '(':
                depth += 1
            elif c == ')':
                depth -= 1
            if depth == 0 and cond[i:i + len(op)] == op:
                parts.append(cur)
                cur = ''
                i += len(op)
                continue
            cur += c
            i += 1
        parts.append(cur)
        if len(parts) > 1:
            res = [supports_ok(p, caps) for p in parts]
            return any(res) if op == ' or ' else all(res)
    if cond.startswith('(') and cond.endswith(')'):
        inner = cond[1:-1].strip()
        if inner.startswith('(') or inner.lower().startswith('not '):
            return supports_ok(inner, caps)
        if inner.lower().startswith('selector('):
            return 'focus-visible' not in caps
        j = _scan(inner, 0, ':')
        if j >= len(inner):
            return False
        return decl_ok(inner[:j].strip().lower(), inner[j + 1:].strip(), caps, display=None)
    return True


def media_ok(prelude, caps):
    if 'reduced-motion' in caps and 'prefers-reduced-motion' in prelude:
        return False
    return True


def emit(nodes, caps, indent=''):
    out = []
    for node in nodes:
        if node[0] == 'rule':
            _, sel, decls = node
            if not selector_ok(sel, caps):
                continue
            display = None
            for p, v in decls:
                if p == 'display':
                    display = v.split()[0].lower() if v.split() else None
            kept = [(p, v) for p, v in decls if decl_ok(p, v, caps, display)]
            if kept:
                out.append(f"{indent}{sel} {{ " + '; '.join(f'{p}: {v}' for p, v in kept) + ' }')
        else:
            _, prelude, children, decls = node
            name = prelude.split(None, 1)[0].lower()
            if children is None and decls is None:
                out.append(f'{indent}{prelude};')
            elif name == '@media':
                if not media_ok(prelude, caps):
                    continue
                inner = emit(children, caps, indent + '  ')
                if inner.strip():
                    out.append(f'{indent}{prelude} {{\n{inner}\n{indent}}}')
            elif name == '@supports':
                cond = prelude[len('@supports'):].strip()
                if supports_ok(cond, caps):
                    inner = emit(children, caps, indent + '  ')
                    if inner.strip():
                        out.append(f'{indent}@media all {{\n{inner}\n{indent}}}')
            else:
                out.append(f"{indent}{prelude} {{ " + '; '.join(f'{p}: {v}' for p, v in decls) + ' }')
    return '\n'.join(out)


def strip_css(css, profile):
    caps = CAPS[profile]
    if not caps:
        return css
    return emit(parse(css), caps)


if __name__ == '__main__':
    import sys
    print(strip_css(open(sys.argv[1], encoding='utf-8').read(), sys.argv[2]))
