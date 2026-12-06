#!/usr/bin/env python3
"""Gera tests/script-studio/numpy/refs.json: referências independentes para o runtime do Script Studio.

Fontes:
  - funções elementares (reais e complexas): mpmath com 30 dígitos; o cálculo interno usa 50 a 80
    dígitos e só arredonda para double no fim. Convenções de ramo em cref().
  - funções de array (fliplr, circshift, tril, cumsum, cumprod, dot, cross, nnz, isnan...): numpy.
  - find, sort (empates, NaN, complexos, dim), ismember, any/all (formas de saída), eps: regras
    escritas aqui, conferidas contra o comportamento documentado nos cabeçalhos dos módulos.
  - álgebra linear (fn-linalg.js) e polinômios/sinais/estatística (fn-signal.js): mpmath a 50 dígitos sobre
    os mesmos doubles de entrada (mal-condicionadas incluídas); eig/roots/residue/fatorações são verificados por
    invariantes (campo 'inv' do JSON), pois a ordem e o sinal dependem da implementação.

Nada aqui importa o runtime. Casos conhecidamente divergentes ficam em SKIPS (id -> motivo) e são
aplicados ao gerar o JSON, para que regenerar preserve as marcações.

Uso: python3 scripts/build-numpy-refs.py
"""
import json
import math
import os

import mpmath as mp
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'tests', 'script-studio', 'numpy', 'refs.json'))
TOL = 1e-13
NAN = float('nan')
INF = float('inf')
PI = math.pi
mp.mp.dps = 30

CASES = []
SKIPS = {
    'rem(0.3,0.1) arredondamento': 'divergência conhecida (cabeçalho de fn-elementary.js, item 4): rem/mod arredondam para 0 quando x/y é inteiro dentro de eps (rem(0.3,0.1) = 0)',
}


# ---------------------------------------------------------------- codificação do JSON
def sid(x):
    x = float(x)
    if math.isnan(x):
        return 'NaN'
    if math.isinf(x):
        return 'Inf' if x > 0 else '-Inf'
    if x == 0 and math.copysign(1.0, x) < 0:
        return '-0'
    return repr(x)


def enc(x):
    """Número para JSON: Inf, -Inf, NaN e -0 viram texto (JSON não os representa)."""
    return sid(x) if (isinstance(x, float) and (math.isnan(x) or math.isinf(x)
                                                or (x == 0 and math.copysign(1.0, x) < 0))) else float(x)


def Mc(r, c, re, im=None, logical=False):
    """Matriz em coluna-maior. im=None quer dizer valor real."""
    assert len(re) == r * c, (r, c, len(re))
    if im is not None:
        assert len(im) == r * c
    return {'rows': r, 'cols': c, 're': [enc(v) for v in re],
            'im': None if im is None else [enc(v) for v in im], 'logical': bool(logical)}


def cm(rows):
    """Linhas (lista de listas) -> (r, c, valores em coluna-maior)."""
    r = len(rows)
    c = len(rows[0]) if r else 0
    return r, c, [rows[i][j] for j in range(c) for i in range(r)]


def RM(rows, logical=False):
    r, c, flat = cm(rows)
    return Mc(r, c, flat, None, logical)


def CM(re_rows, im_rows):
    r, c, fre = cm(re_rows)
    _, _, fim = cm(im_rows)
    return Mc(r, c, fre, fim)


def to_mc_flat(r, c, flat, cplx=False, logical=False):
    if cplx:
        zs = [complex(v) for v in flat]
        return Mc(r, c, [z.real for z in zs], [z.imag for z in zs], logical)
    return Mc(r, c, [float(v) for v in flat], None, logical)


def to_mc(rows, cplx=False, logical=False):
    r, c, flat = cm(rows)
    return to_mc_flat(r, c, flat, cplx, logical)


def SC(x):
    return Mc(1, 1, [x])


def CS(re, im):
    return Mc(1, 1, [re], [im])


def BL(b):
    return Mc(1, 1, [1 if b else 0], None, True)


def LM(rows):
    r, c, flat = cm(rows)
    return Mc(r, c, [1 if v else 0 for v in flat], None, True)


def TX(s):
    return {'text': s}


def case(cid, fn, args, out=None, throw=None, tol=TOL, szero=False):
    """out: lista com uma saída por valor de nargout. throw: código de ScriptError ('*' = qualquer)."""
    e = {'id': cid, 'fn': fn, 'args': args, 'nargout': 1 if out is None else len(out), 'tol': tol}
    if throw is not None:
        e['throw'] = throw
    else:
        e['out'] = out
    if szero:
        e['szero'] = True
    CASES.append(e)


# ---------------------------------------------------------------- referências reais
REAL_MP = {
    'tan': mp.tan, 'asin': mp.asin, 'acos': mp.acos, 'atan': mp.atan,
    'sinh': mp.sinh, 'cosh': mp.cosh, 'tanh': mp.tanh,
    'asinh': mp.asinh, 'acosh': mp.acosh, 'atanh': mp.atanh,
    'log10': mp.log10, 'log2': lambda z: mp.log(z, 2),
}


def real_ref(fn, x):
    """Esperado (float) para fn(x) com x real dentro do domínio real de fn."""
    if fn in ('log10', 'log2'):
        if x == 0:
            return -INF
        if math.isinf(x):
            return INF
    if math.isnan(x):
        return NAN
    if math.isinf(x):
        if fn == 'atan':
            return math.copysign(PI / 2, x)
        if fn in ('sinh', 'asinh'):
            return x
        if fn in ('cosh', 'acosh'):
            return INF
        if fn == 'tanh':
            return math.copysign(1.0, x)
        if fn == 'tan':
            return NAN
        raise ValueError((fn, x))
    if fn == 'atanh' and abs(x) == 1:
        return math.copysign(INF, x)
    with mp.workdps(50):
        return float(REAL_MP[fn](mp.mpf(x)))


def floor_ref(x):
    if math.isnan(x) or math.isinf(x) or x == 0:
        return x
    return float(math.floor(x))


def ceil_ref(x):
    if math.isnan(x) or math.isinf(x) or x == 0:
        return x
    return float(math.ceil(x))


def fix_ref(x):
    if math.isnan(x) or math.isinf(x):
        return x
    return math.copysign(float(math.trunc(x)), x)


def sign_ref(x):
    if math.isnan(x):
        return NAN
    if x > 0:
        return 1.0
    if x < 0:
        return -1.0
    return x  # preserva o zero com sinal


def rem_ref(x, y):
    """fmod(x,y) com sinal de x; rem(x,0) = NaN; rem(x,±Inf) = x; o zero devolvido é +0."""
    if math.isnan(x) or math.isnan(y) or y == 0 or math.isinf(x):
        return NAN
    if math.isinf(y):
        return x
    r = math.fmod(x, y)
    return 0.0 if r == 0 else r


def hypot_ref(a, b):
    if math.isinf(a) or math.isinf(b):
        return INF
    if math.isnan(a) or math.isnan(b):
        return NAN
    with mp.workdps(50):
        return float(mp.sqrt(mp.mpf(a) ** 2 + mp.mpf(b) ** 2))


def atan2_ref(y, x):
    if any(math.isnan(v) or math.isinf(v) or v == 0 for v in (y, x)):
        return math.atan2(y, x)  # zeros com sinal, infinitos e NaN pelas regras IEEE/C99
    with mp.workdps(50):
        return float(mp.atan2(mp.mpf(y), mp.mpf(x)))


def nth_ref(x, n):
    """nthroot(x,n) para x real e n inteiro não nulo (domínio validado pelo chamador)."""
    if math.isnan(x):
        return NAN
    if math.isinf(x):
        return x if n > 0 else 0.0
    if x == 0:
        return 0.0 if n > 0 else INF
    m = abs(n)
    with mp.workdps(50):
        X = mp.mpf(x)
        r = -((-X) ** (mp.mpf(1) / m)) if X < 0 else X ** (mp.mpf(1) / m)
        if n < 0:
            r = 1 / r
        return float(r)


def eps_ref(x):
    if math.isnan(x) or math.isinf(x):
        return NAN
    return math.ulp(abs(x))  # distância ao próximo double de maior módulo; ulp(0) = 2^-1074


# ---------------------------------------------------------------- referências complexas
CPLX_MP = {
    'asin': mp.asin, 'acos': mp.acos, 'acosh': mp.acosh, 'atanh': mp.atanh,
    'log10': lambda z: mp.log(z, 10), 'log2': lambda z: mp.log(z, 2),
    'tan': mp.tan, 'tanh': mp.tanh, 'sinh': mp.sinh, 'cosh': mp.cosh,
}


def on_cut(fn, x):
    if fn in ('asin', 'acos', 'atanh'):
        return abs(x) > 1
    if fn == 'acosh':
        return x < 1
    if fn in ('log10', 'log2'):
        return x < 0
    return False


def cref(fn, x, y):
    """(re, im) esperados para fn(x + i*y); y pode ser -0.0.

    Sobre um corte com parte imaginária zero: +0 usa o limite por cima (C99, Im -> 0+); -0 usa o
    conjugado (simetria de C99). asin/acos com x > 1 usam o conjugado também para +0 (convenção do
    MATLAB, ver cabeçalho de fn-elementary.js). Fora dos cortes a parte imaginária de saída é +0.
    """
    neg0 = (y == 0 and math.copysign(1.0, y) < 0)
    if y == 0 and x == 0 and fn in ('log10', 'log2'):
        return (-INF, 0.0)
    if y == 0 and abs(x) == 1 and fn == 'atanh':
        return (math.copysign(INF, x), 0.0)
    if fn == 'tan' and math.isinf(y):
        return (0.0, math.copysign(1.0, y))
    with mp.workdps(80):
        if y == 0 and on_cut(fn, x):
            ev = CPLX_MP[fn](mp.mpc(mp.mpf(x), mp.mpf('1e-50')))
            if neg0 or (fn in ('asin', 'acos') and x > 1):
                ev = mp.conj(ev)
            return (float(ev.real), float(ev.imag))
        ev = CPLX_MP[fn](mp.mpc(mp.mpf(x), mp.mpf(y)))
    im = 0.0 if y == 0 else float(ev.imag)
    return (float(ev.real), im)


def cref_rows(fn, re_rows, im_rows):
    ore, oim = [], []
    for i in range(len(re_rows)):
        ore.append([])
        oim.append([])
        for j in range(len(re_rows[0])):
            a, b = cref(fn, re_rows[i][j], im_rows[i][j])
            ore[-1].append(a)
            oim[-1].append(b)
    return ore, oim


# ---------------------------------------------------------------- referências de array
def npa(rows):
    cplx = any(isinstance(v, complex) for row in rows for v in row)
    return np.array(rows, dtype=complex if cplx else float)


def NP(a, logical=False):
    """Array numpy 2-D -> Mc (complexo se o dtype for complexo)."""
    a = np.asarray(a)
    assert a.ndim == 2, a.shape
    r, c = a.shape
    if np.iscomplexobj(a):
        return Mc(r, c, [float(v) for v in a.real.flatten('F')],
                  [float(v) for v in a.imag.flatten('F')], logical)
    return Mc(r, c, [float(v) for v in a.astype(float).flatten('F')], None, logical)


def find_ref(r, c, flat, nlim=None, last=False, nargout=1):
    """find: índices lineares (coluna-maior). Forma: 0x0 para [] e escalar zero; linha para entrada
    linha; coluna nos demais casos."""
    idx = [k for k, v in enumerate(flat) if v != 0]
    if nlim is not None:
        idx = idx[-nlim:] if last else idx[:nlim]
    k = len(idx)
    if (r == 0 and c == 0) or (r == 1 and c == 1 and k == 0):
        sh = (0, 0)
    elif r == 1:
        sh = (1, k)
    else:
        sh = (k, 1)
    if nargout == 1:
        return [Mc(sh[0], sh[1], [q + 1 for q in idx])]
    rr = Mc(sh[0], sh[1], [(q % r) + 1 for q in idx])
    cc = Mc(sh[0], sh[1], [(q // r) + 1 for q in idx])
    out = [rr, cc]
    if nargout >= 3:
        out.append(to_mc_flat(sh[0], sh[1], [flat[q] for q in idx], cplx=any(isinstance(v, complex) for v in flat)))
    return out


def sort_vec(vals, desc, cplx):
    """Ordenação estável. Real: NaN por último (ascend) ou primeiro (descend).
    Complexo: por módulo e depois ângulo em (-pi, pi]."""
    idx = list(range(len(vals)))
    if cplx:
        def key(i):
            z = complex(vals[i])
            ab, an = abs(z), math.atan2(z.imag, z.real)
            return (-ab, -an) if desc else (ab, an)
    else:
        def key(i):
            v = vals[i]
            if math.isnan(v):
                return (0, 0.0) if desc else (1, 0.0)
            return (1, -v) if desc else (0, v)
    idx.sort(key=key)
    return [vals[i] for i in idx], [i + 1 for i in idx]


def sort_rows(rows, desc, dim, cplx):
    r, c = len(rows), len(rows[0])
    out = [[None] * c for _ in range(r)]
    ind = [[None] * c for _ in range(r)]
    if dim == 1:
        for j in range(c):
            sv, si = sort_vec([rows[i][j] for i in range(r)], desc, cplx)
            for i in range(r):
                out[i][j], ind[i][j] = sv[i], si[i]
    else:
        for i in range(r):
            sv, si = sort_vec(list(rows[i]), desc, cplx)
            for j in range(c):
                out[i][j], ind[i][j] = sv[j], si[j]
    return out, ind


def ismember_ref(xs, S):
    tf, loc = [], []
    for x in xs:
        if isinstance(x, float) and math.isnan(x):
            tf.append(False)
            loc.append(0)
            continue
        k = next((q + 1 for q, s in enumerate(S) if s == x), 0)
        tf.append(k > 0)
        loc.append(k)
    return tf, loc


def dflt_dim(r, c):
    return 2 if r == 1 else 1


# ---------------------------------------------------------------- casos: elementares reais
REAL_SAMPLES = {
    'tan': [0.0, 0.5, -1.0, 1.5707963267948966, 3.141592653589793, 1e-10, 1e10, 1e100, INF, -INF, NAN],
    'atan': [0.0, 1.0, -1.0, 1e-10, 1e10, 1e100, INF, -INF, NAN],
    'sinh': [0.0, 1.0, -1.0, 1e-10, 10.0, -700.0, 709.5, 800.0, INF, -INF, NAN],
    'cosh': [0.0, 1.0, -1.0, 10.0, 700.0, 709.5, 800.0, INF, -INF, NAN],
    'tanh': [0.0, 1.0, -1.0, 1e-10, 20.0, -20.0, 1e10, INF, -INF, NAN],
    'asinh': [0.0, 1.0, -1.0, 1e-10, 1e10, 1e100, -1e100, INF, -INF, NAN],
    'asin': [0.0, -0.0, 0.5, -0.5, 1.0, -1.0, 0.9999999999999999, -0.9999999999999999, 1e-10, 0.999999, NAN],
    'acos': [0.0, 0.5, -0.5, 1.0, -1.0, 0.9999999999999999, 1e-10, -0.999999, NAN],
    'acosh': [1.0, 1.0000000000000002, 1.5, 10.0, 1e10, 1e100, INF, NAN],
    'atanh': [0.0, -0.0, 1e-10, 0.5, -0.5, 0.9999999999999999, -0.999, 1.0, -1.0],
    'log10': [1.0, 1000.0, 0.001, 2.0, 1e-300, 1e300, 0.0, INF, NAN],
    'log2': [1.0, 8.0, 0.5, 3.0, 1e-300, 1e300, 0.0, INF, NAN],
}
DOMAIN_BAD = {
    'asin': [2.0, -1.0000000000000002, INF],
    'acos': [2.0, -1.5, -INF],
    'atanh': [2.0, -1.5, INF],
    'acosh': [0.5, 0.0, -2.0, -INF],
    'log10': [-1.0, -INF],
    'log2': [-8.0, -INF],
}


def add_real_elementary():
    for fn, xs in REAL_SAMPLES.items():
        for x in xs:
            case(f'{fn}({sid(x)})', fn, [SC(x)], [SC(real_ref(fn, x))])
        for x in DOMAIN_BAD.get(fn, []):
            case(f'{fn}({sid(x)}) fora do domínio real', fn, [SC(x)], throw='domainError')
    m = [[0.0, 1.0], [-1.0, 2.0]]
    case('tan matriz 2x2', 'tan', [RM(m)], [RM([[real_ref('tan', v) for v in row] for row in m])])
    m2 = [[0.5, -0.5], [1.0, 0.0]]
    case('asin matriz 2x2 com bordas', 'asin', [RM(m2)],
         [RM([[real_ref('asin', v) for v in row] for row in m2])])
    case('asin matriz com um fora do domínio', 'asin', [RM([[0.5, 2.0]])], throw='domainError')

    xs = [-2.5, -2.0, -0.5, -0.0, 0.0, 0.5, 2.5, 1e300, -1e-300, INF, -INF, NAN]
    for x in xs:
        neg0 = x == 0 and math.copysign(1.0, x) < 0
        case(f'floor({sid(x)})', 'floor', [SC(x)], [SC(floor_ref(x))], tol=0)
        case(f'ceil({sid(x)})', 'ceil', [SC(x)], [SC(ceil_ref(x))], tol=0)
        case(f'fix({sid(x)})', 'fix', [SC(x)], [SC(fix_ref(x))], tol=0, szero=neg0 or x == -0.5)
        case(f'sign({sid(x)})', 'sign', [SC(x)], [SC(sign_ref(x))], tol=0, szero=neg0)
    case('sign(3+4i) complexo', 'sign', [CS(3.0, 4.0)], [CS(0.6, 0.8)])
    case('sign(0+0i) complexo', 'sign', [CS(0.0, 0.0)], [CS(0.0, 0.0)])
    case('floor matriz com Inf e NaN', 'floor', [RM([[-1.5, 2.5], [INF, NAN]])],
         [RM([[floor_ref(-1.5), floor_ref(2.5)], [INF, NAN]])], tol=0)

    # [f,e] = log2(x): x = f * 2^e com |f| em [0.5, 1); zero e Inf/NaN pela convenção do módulo
    for x in [8.0, -8.0, 0.75, 1e-300, 1.0, 0.0, INF, -INF, NAN]:
        if math.isinf(x) or math.isnan(x):
            f, e = x, 0
        else:
            f, e = math.frexp(x)
        case(f'[f,e]=log2({sid(x)})', 'log2', [SC(x)], [SC(float(f)), SC(float(e))], tol=0)
    case('[f,e]=log2(-8) fora do domínio', 'log2', [SC(-8.0)], throw='domainError')


# ---------------------------------------------------------------- casos: elementares complexos
CPLX_POINTS = [
    (0.3, 0.4), (-1.5, 2.0), (2.0, 3.0), (-2.0, -3.0), (1e-10, 1e-10), (0.999999, 0.001),
    (-0.999999, -0.001), (1.0, 1e-10), (-1.0, -1e-10), (1e10, 1e10), (1e10, -1e10),
    (1e100, 1e100), (0.5, -0.7), (1.0, 0.0), (-1.0, 0.0), (2.0, 0.0), (2.0, -0.0),
    (-2.0, 0.0), (-2.0, -0.0), (0.5, 0.0), (0.5, -0.0), (-0.5, 0.0), (-0.5, -0.0),
    (0.0, 0.0), (0.0, -0.0), (1.5, 0.0),
    (-1.0, 1e-10), (-0.999999, 0.001), (-0.9999999999, -1e-10), (0.9999999999, 1e-10),
]
TRIG_POINTS = [
    (0.5, 0.5), (1e-10, 1e-10), (1.0, 30.0), (1.0, 1000.0), (1000.0, 1.0), (-2.0, 0.0),
    (-2.0, -0.0), (0.0, 0.0), (0.0, -0.0), (1.5707963267948966, 0.0), (1.5707963267948966, -0.0),
]
TRIG_INF_POINTS = [(0.5, INF), (0.5, -INF)]
REAL_TO_CPLX = [0.5, 2.0, -2.0, 0.0, 1.0, -1.0, 1e-10, 1e10]
CPLX_FNS = ('asin', 'acos', 'acosh', 'atanh', 'log10', 'log2')


def cname(x, y):
    sign = '-' if (y < 0 or (y == 0 and math.copysign(1, y) < 0)) else '+'
    return f'({sid(x)} {sign} {sid(abs(y))}i)'


def add_complex_elementary():
    for fn in CPLX_FNS:
        for name in (fn, 'complex' + fn):
            for x, y in CPLX_POINTS:
                re, im = cref(fn, x, y)
                case(f'{name}{cname(x, y)}', name, [CS(x, y)], [CS(re, im)])
        for x in REAL_TO_CPLX:
            re, im = cref(fn, x, 0.0)
            case(f'complex{fn}({sid(x)}) entrada real', 'complex' + fn, [SC(x)], [CS(re, im)])
    for fn in ('tan', 'tanh', 'sinh', 'cosh'):
        pts = TRIG_POINTS + (TRIG_INF_POINTS if fn == 'tan' else [])
        for x, y in pts:
            re, im = cref(fn, x, y)
            case(f'{fn}{cname(x, y)}', fn, [CS(x, y)], [CS(re, im)])
    re_rows = [[0.5, 2.0], [1.0, -1.0]]
    im_rows = [[0.3, 0.0], [0.0, 0.0]]
    ore, oim = cref_rows('asin', re_rows, im_rows)
    case('complexasin matriz 2x2 complexa', 'complexasin', [CM(re_rows, im_rows)], [CM(ore, oim)])
    ore, oim = cref_rows('acos', re_rows, im_rows)
    case('acos matriz 2x2 complexa', 'acos', [CM(re_rows, im_rows)], [CM(ore, oim)])


# ---------------------------------------------------------------- casos: atan2, hypot, nthroot, rem
def add_misc_elementary():
    for y, x in [(1.0, 1.0), (-1.0, -1.0), (0.0, 1.0), (1.0, 0.0), (-1.0, 0.0), (0.0, -1.0),
                 (-0.0, -1.0), (-0.0, 1.0), (0.0, 0.0), (-0.0, -0.0), (1e300, 1e-300),
                 (1e-300, 1e300), (3.0, -4.0), (INF, INF), (NAN, 1.0), (1.0, NAN)]:
        v = atan2_ref(y, x)
        zero_or_inf = any(t == 0 or math.isinf(t) for t in (y, x))
        case(f'atan2({sid(y)},{sid(x)})', 'atan2', [SC(y), SC(x)], [SC(v)], szero=zero_or_inf)
    case('atan2 matriz', 'atan2', [RM([[1.0, -1.0]]), RM([[1.0, 1.0]])],
         [RM([[atan2_ref(1.0, 1.0), atan2_ref(-1.0, 1.0)]])])
    case('atan2 com complexo é badArgument', 'atan2', [CS(1.0, 1.0), SC(1.0)], throw='badArgument')

    for a, b in [(3.0, 4.0), (-3.0, 4.0), (1e200, 1e200), (1e-300, 1e-300), (0.0, 0.0),
                 (INF, NAN), (INF, 1.0), (NAN, 2.0)]:
        case(f'hypot({sid(a)},{sid(b)})', 'hypot', [SC(a), SC(b)], [SC(hypot_ref(a, b))])
    case('hypot complexo: |3+4i| e |12i|', 'hypot', [CS(3.0, 4.0), CS(0.0, 12.0)], [SC(13.0)])
    case('hypot complexo com real', 'hypot', [CS(3.0, 4.0), SC(0.0)], [SC(5.0)])
    case('hypot vetores', 'hypot', [RM([[3.0, 5.0]]), RM([[4.0, 12.0]])], [RM([[5.0, 13.0]])])

    for x, n in [(27.0, 3), (-8.0, 3), (8.0, 3), (-27.0, 3), (2.0, 2), (1e300, 2), (0.0, 5),
                 (INF, 2), (NAN, 3), (8.0, -3), (-8.0, -3), (16.0, -2), (-8.0, 5), (1.0, 7)]:
        case(f'nthroot({sid(x)},{n})', 'nthroot', [SC(x), SC(n)], [SC(nth_ref(x, n))])
    case('nthroot(-8,2) fora do domínio', 'nthroot', [SC(-8.0), SC(2)], throw='domainError')
    case('nthroot(x,0) é badArgument', 'nthroot', [SC(8.0), SC(0)], throw='badArgument')
    case('nthroot matriz e n vetorial', 'nthroot', [RM([[8.0, 27.0]]), RM([[3.0, 3.0]])],
         [RM([[2.0, 3.0]])])

    rem_pairs = [(7.0, 3.0), (-7.0, 3.0), (7.0, -3.0), (-7.0, -3.0), (6.0, 3.0), (-6.0, 3.0),
                 (5.5, 2.0), (1e300, 7.0), (1e10, 3.0), (5.0, 0.0), (5.0, INF), (-5.0, INF),
                 (INF, 3.0), (NAN, 3.0), (3.0, NAN), (0.0, 5.0), (-0.0, 5.0)]
    for x, y in rem_pairs:
        case(f'rem({sid(x)},{sid(y)})', 'rem', [SC(x), SC(y)], [SC(rem_ref(x, y))], tol=0)
    case('rem(0.3,0.1) arredondamento', 'rem', [SC(0.3), SC(0.1)], [SC(rem_ref(0.3, 0.1))], tol=0)
    case('rem com complexo é badArgument', 'rem', [CS(1.0, 1.0), SC(2.0)], throw='badArgument')


# ---------------------------------------------------------------- casos: arrays
def add_array_cases():
    case('fliplr linha', 'fliplr', [RM([[1.0, 2.0, 3.0]])], [RM([[3.0, 2.0, 1.0]])])
    case('flipud coluna', 'flipud', [RM([[1.0], [2.0], [3.0]])], [RM([[3.0], [2.0], [1.0]])])
    case('fliplr 2x3', 'fliplr', [RM([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])],
         [RM([[3.0, 2.0, 1.0], [6.0, 5.0, 4.0]])])
    case('flipud complexa 2x2', 'flipud', [CM([[1.0, 2.0], [3.0, 4.0]], [[0.0, 1.0], [2.0, 0.0]])],
         [CM([[3.0, 4.0], [1.0, 2.0]], [[2.0, 0.0], [0.0, 1.0]])])
    case('fliplr logico', 'fliplr', [RM([[1.0, 0.0]], logical=True)], [RM([[0.0, 1.0]], logical=True)])
    case('fliplr 0x3', 'fliplr', [Mc(0, 3, [])], [Mc(0, 3, [])])

    v4 = [[1.0, 2.0, 3.0, 4.0]]
    case('circshift linha k=1', 'circshift', [RM(v4), SC(1)], [RM([[4.0, 1.0, 2.0, 3.0]])])
    case('circshift linha k=-1', 'circshift', [RM(v4), SC(-1)], [RM([[2.0, 3.0, 4.0, 1.0]])])
    case('circshift linha k=6 (dá a volta)', 'circshift', [RM(v4), SC(6)], [RM([[3.0, 4.0, 1.0, 2.0]])])
    case('circshift coluna k=1', 'circshift', [RM([[1.0], [2.0], [3.0]]), SC(1)],
         [RM([[3.0], [1.0], [2.0]])])
    M23 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]
    case('circshift matriz [1 1]', 'circshift', [RM(M23), RM([[1.0, 1.0]])],
         [RM([[6.0, 4.0, 5.0], [3.0, 1.0, 2.0]])])
    case('circshift matriz k=1 (dim 1 padrão)', 'circshift', [RM(M23), SC(1)],
         [RM([[4.0, 5.0, 6.0], [1.0, 2.0, 3.0]])])
    case('circshift matriz k=1 dim 2', 'circshift', [RM(M23), SC(1), SC(2)],
         [RM([[3.0, 1.0, 2.0], [6.0, 4.0, 5.0]])])
    case('circshift logico', 'circshift', [RM([[1.0, 0.0, 1.0]], logical=True), SC(1)],
         [RM([[1.0, 1.0, 0.0]], logical=True)])
    case('circshift complexa', 'circshift', [CM([[1.0, 2.0]], [[0.5, -0.5]]), SC(1)],
         [CM([[2.0, 1.0]], [[-0.5, 0.5]])])
    case('circshift 0x3', 'circshift', [Mc(0, 3, []), SC(1)], [Mc(0, 3, [])])

    A3 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]]
    case('tril 3x3', 'tril', [RM(A3)], [RM([[1.0, 0.0, 0.0], [4.0, 5.0, 0.0], [7.0, 8.0, 9.0]])])
    case('triu k=1', 'triu', [RM(A3), SC(1)], [RM([[0.0, 2.0, 3.0], [0.0, 0.0, 6.0], [0.0, 0.0, 0.0]])])
    case('tril k=-1', 'tril', [RM(A3), SC(-1)], [RM([[0.0, 0.0, 0.0], [4.0, 0.0, 0.0], [7.0, 8.0, 0.0]])])
    A24 = [[1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.0]]
    case('tril 2x4 k=1', 'tril', [RM(A24), SC(1)], [RM([[1.0, 2.0, 0.0, 0.0], [5.0, 6.0, 7.0, 0.0]])])
    case('triu complexa 2x2', 'triu', [CM([[1.0, 2.0], [3.0, 4.0]], [[1.0, 0.0], [0.0, 1.0]])],
         [CM([[1.0, 2.0], [0.0, 4.0]], [[1.0, 0.0], [0.0, 1.0]])])

    fl = [0.0, 1.0, 0.0, 2.0]
    case('find linha', 'find', [RM([fl])], find_ref(1, 4, fl))
    fc = [0.0, 3.0, 0.0, 4.0]
    case('find coluna', 'find', [RM([[v] for v in fc])], find_ref(4, 1, fc))
    Am = [[0.0, 2.0], [3.0, 0.0]]
    _, _, fm = cm(Am)
    case('find matriz 2x2', 'find', [RM(Am)], find_ref(2, 2, fm))
    case('find(0) -> 0x0', 'find', [SC(0.0)], find_ref(1, 1, [0.0]))
    case('find(5) -> 1x1', 'find', [SC(5.0)], find_ref(1, 1, [5.0]))
    case('find([]) -> 0x0', 'find', [Mc(0, 0, [])], find_ref(0, 0, []))
    case('find(zeros(1,0)) -> 1x0', 'find', [Mc(1, 0, [])], find_ref(1, 0, []))
    case('find(zeros(1,3)) -> 1x0', 'find', [RM([[0.0, 0.0, 0.0]])], find_ref(1, 3, [0.0, 0.0, 0.0]))
    case('find(zeros(3,3)) -> 0x1', 'find', [RM([[0.0] * 3] * 3)], find_ref(3, 3, [0.0] * 9))
    case('find(zeros(0,3)) -> 0x1', 'find', [Mc(0, 3, [])], find_ref(0, 3, []))
    case('find com NaN (NaN é não nulo)', 'find', [RM([[0.0, NAN, 0.0]])], find_ref(1, 3, [0.0, NAN, 0.0]))
    case('find complexo (parte imaginária conta)', 'find', [CM([[0.0, 0.0, 0.0]], [[0.0, 1.0, 0.0]])],
         find_ref(1, 3, [0j, 1j, 0j]))
    case('find(A,1)', 'find', [RM([fl]), SC(1)], find_ref(1, 4, fl, nlim=1))
    case("find(A,2,'last')", 'find', [RM([[1.0, 0.0, 2.0, 3.0]]), SC(2), TX('last')],
         find_ref(1, 4, [1.0, 0.0, 2.0, 3.0], nlim=2, last=True))
    case('[r,c]=find(A)', 'find', [RM(Am)], find_ref(2, 2, fm, nargout=2), tol=0)
    case('[r,c,v]=find(A)', 'find', [RM(Am)], find_ref(2, 2, fm, nargout=3), tol=0)
    case('[r,c]=find(zeros(1,0))', 'find', [Mc(1, 0, [])], find_ref(1, 0, [], nargout=2), tol=0)
    case('[r,c]=find(0)', 'find', [SC(0.0)], find_ref(1, 1, [0.0], nargout=2), tol=0)
    case('find logico', 'find', [RM([[1.0, 0.0, 1.0]], logical=True)], find_ref(1, 3, [1.0, 0.0, 1.0]))

    A23 = [[0.0, 2.0, 0.0], [0.0, 0.0, 1.0]]
    case('any(linha)', 'any', [RM([[0.0, 0.0, 1.0]])], [BL(True)])
    case('all(linha com 0)', 'all', [RM([[1.0, 1.0, 0.0]])], [BL(False)])
    case('any matriz (dim 1 padrão)', 'any', [RM(A23)], [LM([[False, True, True]])])
    case('all matriz dim 2', 'all', [RM([[1.0, 2.0], [0.0, 1.0]]), SC(2)], [LM([[True], [False]])])
    case('any matriz dim 1 explícito', 'any', [RM(A23), SC(1)], [LM([[False, True, True]])])
    case('any([NaN 0]) é verdadeiro', 'any', [RM([[NAN, 0.0]])], [BL(True)])
    case('all([NaN 1]) é verdadeiro', 'all', [RM([[NAN, 1.0]])], [BL(True)])
    case('all([0 NaN]) é falso', 'all', [RM([[0.0, NAN]])], [BL(False)])
    case('any([]) = false', 'any', [Mc(0, 0, [])], [BL(False)])
    case('all([]) = true', 'all', [Mc(0, 0, [])], [BL(True)])
    case('any(zeros(1,0)) = false', 'any', [Mc(1, 0, [])], [BL(False)])
    case('all(zeros(1,0)) = true', 'all', [Mc(1, 0, [])], [BL(True)])
    case('any(zeros(3,0)) -> 1x0', 'any', [Mc(3, 0, [])], [Mc(1, 0, [], None, True)])
    case('all(zeros(0,3)) -> 1x3 true', 'all', [Mc(0, 3, [])], [LM([[True, True, True]])])
    case('any(zeros(0,3)) -> 1x3 false', 'any', [Mc(0, 3, [])], [LM([[False, False, False]])])

    case('nnz com NaN', 'nnz', [RM([[0.0, 1.0, 0.0, NAN]])], [SC(2.0)], tol=0)
    case('nnz complexo', 'nnz', [CM([[0.0, 0.0, 0.0]], [[0.0, 1.0, 0.0]])], [SC(1.0)], tol=0)
    case('nnz([])', 'nnz', [Mc(0, 0, [])], [SC(0.0)], tol=0)

    case('cumsum linha', 'cumsum', [RM([[1.0, 2.0, 3.0]])], [RM([[1.0, 3.0, 6.0]])])
    case('cumsum coluna', 'cumsum', [RM([[1.0], [2.0], [3.0]])], [RM([[1.0], [3.0], [6.0]])])
    M = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
    case('cumsum matriz (dim 1)', 'cumsum', [RM(M)], [NP(npa(M).cumsum(axis=0))])
    case('cumsum matriz dim 2', 'cumsum', [RM(M), SC(2)], [NP(npa(M).cumsum(axis=1))])
    case('cumsum com NaN', 'cumsum', [RM([[1.0, NAN, 2.0]])], [RM([[1.0, NAN, NAN]])])
    case('cumsum complexo', 'cumsum', [CM([[1.0, 2.0]], [[1.0, -1.0]])], [CM([[1.0, 3.0]], [[1.0, 0.0]])])
    case('cumsum logico -> double', 'cumsum', [RM([[1.0, 1.0, 0.0]], logical=True)],
         [RM([[1.0, 2.0, 2.0]])])
    case('cumprod linha', 'cumprod', [RM([[1.0, 2.0, 3.0, 4.0]])], [RM([[1.0, 2.0, 6.0, 24.0]])])
    case('cumprod matriz (dim 1)', 'cumprod', [RM(M)], [NP(npa(M).cumprod(axis=0))])
    case('cumsum([]) -> 0x0', 'cumsum', [Mc(0, 0, [])], [Mc(0, 0, [])])
    case('cumsum(zeros(0,3)) -> 0x3', 'cumsum', [Mc(0, 3, [])], [Mc(0, 3, [])])

    s1 = [[3.0, 1.0, 2.0]]
    tie = [[2.0, 1.0, 2.0, 1.0]]
    nan_v = [[NAN, 1.0, NAN, 1.0]]
    for desc in (False, True):
        tag = ' descend' if desc else ' ascend'
        extra = [TX('descend')] if desc else []
        b, i = sort_rows(s1, desc, 2, False)
        case('[B,I]=sort([3 1 2])' + tag, 'sort', [RM(s1)] + extra, [to_mc(b), to_mc(i)])
        b, i = sort_rows(tie, desc, 2, False)
        case('sort com empates (estável)' + tag, 'sort', [RM(tie)] + extra, [to_mc(b), to_mc(i)])
        b, i = sort_rows(nan_v, desc, 2, False)
        case('sort com NaN' + tag, 'sort', [RM(nan_v)] + extra, [to_mc(b), to_mc(i)])
        cv = [[1j, -1 + 0j, 1 + 0j, 1 + 1j]]
        b, i = sort_rows(cv, desc, 2, True)
        case('sort complexo por módulo e ângulo' + tag, 'sort',
             [CM([[z.real for z in cv[0]]], [[z.imag for z in cv[0]]])] + extra,
             [to_mc(b, cplx=True), to_mc(i)])
    col = [[3.0], [1.0], [2.0]]
    b, i = sort_rows(col, False, 1, False)
    case('[B,I]=sort(coluna)', 'sort', [RM(col)], [to_mc(b), to_mc(i)])
    M2 = [[3.0, 1.0], [2.0, 4.0]]
    b, i = sort_rows(M2, False, 2, False)
    case('[B,I]=sort(M,2)', 'sort', [RM(M2), SC(2)], [to_mc(b), to_mc(i)])
    b, i = sort_rows(M2, True, 1, False)
    case("[B,I]=sort(M,1,'descend')", 'sort', [RM(M2), SC(1), TX('descend')], [to_mc(b), to_mc(i)])
    case('sort lógico mantém tipo', 'sort', [RM([[1.0, 0.0, 1.0]], logical=True)],
         [RM([[0.0, 1.0, 1.0]], logical=True), RM([[2.0, 1.0, 3.0]])])
    case('sort(zeros(0,3))', 'sort', [Mc(0, 3, [])], [Mc(0, 3, []), Mc(0, 3, [])])
    case('sort([]) -> 0x0', 'sort', [Mc(0, 0, [])], [Mc(0, 0, []), Mc(0, 0, [])])

    case('dot vetores linha', 'dot', [RM([[1.0, 2.0, 3.0]]), RM([[4.0, 5.0, 6.0]])], [SC(32.0)])
    case('dot linha e coluna', 'dot', [RM([[1.0, 2.0, 3.0]]), RM([[4.0], [5.0], [6.0]])], [SC(32.0)])
    case('dot conjuga o primeiro', 'dot', [CM([[0.0, 2.0]], [[1.0, 0.0]]), CM([[3.0, 4.0]], [[0.0, 0.0]])],
         [CS(8.0, -3.0)])
    dA = [[1.0, 2.0], [3.0, 4.0]]
    dB = [[5.0, 6.0], [7.0, 8.0]]
    case('dot matrizes (coluna a coluna)', 'dot', [RM(dA), RM(dB)], [RM([[26.0, 44.0]])])
    case('dot(A,B,2) (linha a linha)', 'dot', [RM(dA), RM(dB), SC(2)], [RM([[17.0], [53.0]])])
    case('dot com comprimentos diferentes', 'dot', [RM([[1.0, 2.0]]), RM([[1.0, 2.0, 3.0]])], throw='*')

    case('cross([1 0 0],[0 1 0]) linha', 'cross', [RM([[1.0, 0.0, 0.0]]), RM([[0.0, 1.0, 0.0]])],
         [RM([[0.0, 0.0, 1.0]])])
    case('cross coluna x coluna', 'cross', [RM([[1.0], [2.0], [3.0]]), RM([[4.0], [5.0], [6.0]])],
         [RM([[-3.0], [6.0], [-3.0]])])
    case('cross linha x coluna -> coluna', 'cross', [RM([[1.0, 2.0, 3.0]]), RM([[4.0], [5.0], [6.0]])],
         [RM([[-3.0], [6.0], [-3.0]])])
    case('cross complexo sem conjugação', 'cross',
         [CM([[1.0, 0.0, 0.0]], [[0.0, 0.0, 0.0]]), CM([[0.0, 1.0, 0.0]], [[0.0, 0.0, 0.0]])],
         [CM([[0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0]])])
    A32 = np.array([[1.0, 0.0], [0.0, 1.0], [0.0, 0.0]])
    B32 = np.array([[0.0, 0.0], [0.0, 0.0], [1.0, 1.0]])
    case('cross matriz 3x2 (coluna a coluna)', 'cross', [RM(A32.tolist()), RM(B32.tolist())],
         [NP(np.cross(A32, B32, axis=0))])
    case('cross com vetores de tamanho 2', 'cross', [RM([[1.0, 2.0]]), RM([[3.0, 4.0]])], throw='*')


# ---------------------------------------------------------------- casos: ambiente
def add_env_cases():
    for x in [1.0, -1.0, 2.0, 0.0, -0.0, 1e10, 1.7976931348623157e308, 5e-324, INF, -INF, NAN]:
        case(f'eps({sid(x)})', 'eps', [SC(x)], [SC(eps_ref(x))], tol=0)
    case('eps() = 2^-52', 'eps', [], [SC(2.0 ** -52)], tol=0)
    case('eps matriz', 'eps', [RM([[1.0, 2.0], [0.0, 0.5]])],
         [RM([[eps_ref(1.0), eps_ref(2.0)], [eps_ref(0.0), eps_ref(0.5)]])], tol=0)
    case('eps complexo é erro', 'eps', [CS(3.0, 4.0)], throw='*')

    mixed = [[1.0, NAN], [INF, -INF]]
    case('isnan matriz', 'isnan', [RM(mixed)], [LM([[False, True], [False, False]])])
    case('isinf matriz', 'isinf', [RM(mixed)], [LM([[False, False], [True, True]])])
    case('isfinite matriz', 'isfinite', [RM(mixed)], [LM([[True, False], [False, False]])])
    case('isnan complexo (parte real NaN)', 'isnan', [CS(NAN, 0.0)], [BL(True)])
    case('isnan complexo (parte imaginária NaN)', 'isnan', [CS(0.0, NAN)], [BL(True)])
    case('isinf complexo (parte real inf)', 'isinf', [CS(INF, 0.0)], [BL(True)])
    case('isfinite complexo com inf é falso', 'isfinite', [CS(INF, 0.0)], [BL(False)])
    case('isfinite complexo finito', 'isfinite', [CS(1.0, 2.0)], [BL(True)])
    case('isreal complexo com parte imaginária zero é falso', 'isreal', [CS(3.0, 0.0)], [BL(False)])
    case('isreal real', 'isreal', [SC(3.0)], [BL(True)])

    case('isequal iguais', 'isequal', [RM([[1.0, 2.0]]), RM([[1.0, 2.0]])], [BL(True)])
    case('isequal formas diferentes', 'isequal', [RM([[1.0, 2.0]]), RM([[1.0], [2.0]])], [BL(False)])
    case('isequal([],[])', 'isequal', [Mc(0, 0, []), Mc(0, 0, [])], [BL(True)])
    case('isequal(zeros(0,3),zeros(3,0)) falso', 'isequal', [Mc(0, 3, []), Mc(3, 0, [])], [BL(False)])
    case('isequal(NaN,NaN) falso', 'isequal', [SC(NAN), SC(NAN)], [BL(False)])
    case('isequal(0,-0) verdadeiro', 'isequal', [SC(0.0), SC(-0.0)], [BL(True)])
    case("isequal('a',97)", 'isequal', [TX('a'), SC(97.0)], [BL(True)])
    case("isequal('abc','abc')", 'isequal', [TX('abc'), TX('abc')], [BL(True)])
    case('isequal(true,1)', 'isequal', [BL(True), SC(1.0)], [BL(True)])
    case('isequal(1+0i,1) compara valores', 'isequal', [CS(1.0, 0.0), SC(1.0)], [BL(True)])
    case('isequal(1+1i,1) falso', 'isequal', [CS(1.0, 1.0), SC(1.0)], [BL(False)])
    case('isequal com 3 argumentos', 'isequal', [SC(1.0), SC(1.0), SC(1.0)], [BL(True)])
    case('isequal com 3 argumentos (um diferente)', 'isequal', [SC(1.0), SC(1.0), SC(2.0)], [BL(False)])

    S1 = [1.0, 2.0, 2.0, 3.0]
    tf, loc = ismember_ref([2.0], S1)
    case('[tf,loc]=ismember(2,[1 2 2 3]) loc é o primeiro', 'ismember', [SC(2.0), RM([S1])],
         [BL(tf[0]), SC(loc[0])])
    tf, loc = ismember_ref([5.0], [1.0, 2.0])
    case('[tf,loc]=ismember(5,[1 2])', 'ismember', [SC(5.0), RM([[1.0, 2.0]])], [BL(tf[0]), SC(loc[0])])
    xs = [1.0, 5.0]
    tf, loc = ismember_ref(xs, [5.0, 1.0])
    case('[tf,loc]=ismember([1 5],[5 1])', 'ismember', [RM([xs]), RM([[5.0, 1.0]])],
         [LM([tf]), to_mc([loc])])
    S2 = [[1.0, 2.0], [3.0, 2.0]]
    _, _, fS2 = cm(S2)
    tf, loc = ismember_ref([2.0], fS2)
    case('[tf,loc]=ismember(2,S) com S 2x2 (coluna-maior)', 'ismember', [SC(2.0), RM(S2)],
         [BL(tf[0]), SC(loc[0])])
    tf, loc = ismember_ref([NAN], [NAN, 1.0])
    case('[tf,loc]=ismember(NaN,[NaN 1])', 'ismember', [SC(NAN), RM([[NAN, 1.0]])], [BL(False), SC(0.0)])
    tf, loc = ismember_ref([2.0], [])
    case('[tf,loc]=ismember(2,[])', 'ismember', [SC(2.0), Mc(0, 0, [])], [BL(False), SC(0.0)])
    M14 = [[1.0, 2.0], [3.0, 4.0]]
    _, _, f14 = cm(M14)
    tf, loc = ismember_ref(f14, [4.0, 3.0, 2.0, 1.0])
    case('[tf,loc]=ismember(matriz 2x2, S)', 'ismember', [RM(M14), RM([[4.0, 3.0, 2.0, 1.0]])],
         [Mc(2, 2, [1 if t else 0 for t in tf], None, True),
          to_mc_flat(2, 2, loc)])
    case('[tf,loc]=ismember(true,[0 1])', 'ismember', [BL(True), RM([[0.0, 1.0]])], [BL(True), SC(2.0)])
    tf, loc = ismember_ref(list('abc'), list('cab'))
    case("[tf,loc]=ismember('abc','cab') por caractere", 'ismember', [TX('abc'), TX('cab')],
         [LM([tf]), to_mc([loc])])


# ================================================================ álgebra linear (lote 2)
# Referências: mpmath com 50 dígitos sobre os mesmos doubles de entrada (mal-condicionadas incluídas).
# Fatorações e autovetores (sinal/ordem não únicos) são verificados por invariantes: campo 'inv'.
def eyel(n):
    return [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]


def mpm(rows):
    r, c = len(rows), len(rows[0])
    M = mp.matrix(r, c)
    for i in range(r):
        for j in range(c):
            v = rows[i][j]
            M[i, j] = mp.mpc(v.real, v.imag) if isinstance(v, complex) else mp.mpf(v)
    return M


def mpc2py(v):
    return complex(float(mp.re(v)), float(mp.im(v)))


def mp_split(M):
    re = [[float(mp.re(M[i, j])) for j in range(M.cols)] for i in range(M.rows)]
    im = [[float(mp.im(M[i, j])) for j in range(M.cols)] for i in range(M.rows)]
    return re, im


def mp_out(M, cplx=False):
    re, im = mp_split(M)
    return CM(re, im) if cplx else RM(re)


def is_cplx(rows):
    return any(isinstance(v, complex) for r in rows for v in r)


def cin(rows):
    return CM([[complex(v).real for v in r] for r in rows], [[complex(v).imag for v in r] for r in rows])


def cpairs(zs):
    return [[complex(z).real, complex(z).imag] for z in zs]


def sc_or_cs(z, cplx):
    z = complex(z)
    return CS(z.real, z.imag) if cplx else SC(z.real)


def hilb(n):
    return [[1.0 / (i + j + 1) for j in range(n)] for i in range(n)]


def sv_ref(rows):
    M = mpm(rows)
    s = mp.svd_c(M, compute_uv=False) if is_cplx(rows) else mp.svd_r(M, compute_uv=False)
    return sorted((float(mp.re(s[k])) for k in range(len(s))), reverse=True)


def rank_ref(rows):
    s = sv_ref(rows)
    if not s or s[0] == 0.0:
        return 0
    tol = max(len(rows), len(rows[0])) * math.ulp(s[0])
    return sum(1 for v in s if v > tol)


def ev_ref(rows):
    E = mp.eig(mpm(rows), left=False, right=False)
    return [mpc2py(E[k]) for k in range(len(E))]


def vnorm_ref(xs, p):
    a = [abs(complex(x)) for x in xs]
    if p == INF:
        return max(a)
    if p == -INF:
        return min(a)
    with mp.workdps(50):
        s = mp.fsum(mp.power(mp.mpf(v), p) for v in a)
        return float(mp.power(s, mp.mpf(1) / p))


def mnorm_ref(rows, p):
    R, C = len(rows), len(rows[0])
    a = [[abs(complex(rows[i][j])) for j in range(C)] for i in range(R)]
    if p == 1:
        return max(sum(a[i][j] for i in range(R)) for j in range(C))
    if p == INF:
        return max(sum(a[i]) for i in range(R))
    if p == 'fro':
        with mp.workdps(50):
            return float(mp.sqrt(mp.fsum(mp.mpf(a[i][j]) ** 2 for i in range(R) for j in range(C))))
    if p == 2:
        return sv_ref(rows)[0]
    raise ValueError(p)


def cond_ref(rows, p):
    if p == 2:
        s = sv_ref(rows)
        return s[0] / s[-1] if s[-1] != 0 else INF
    Mi = mp.inverse(mpm(rows))
    inv_rows = [[mpc2py(Mi[i, j]) for j in range(Mi.cols)] for i in range(Mi.rows)]
    return mnorm_ref(rows, p) * mnorm_ref(inv_rows, p)


def lu_pp(A):
    """PA = LU com pivoteamento parcial (quadrada). Devolve Y = U + L - I com L unitária sem permutar."""
    n = len(A)
    A = [[float(v) for v in r] for r in A]
    L = [[0.0] * n for _ in range(n)]
    for k in range(n):
        p = max(range(k, n), key=lambda i: abs(A[i][k]))
        A[k], A[p] = A[p], A[k]
        L[k], L[p] = L[p], L[k]
        for i in range(k + 1, n):
            L[i][k] = A[i][k] / A[k][k]
            for j in range(k, n):
                A[i][j] -= L[i][k] * A[k][j]
    return [[(A[i][j] if j >= i else 0.0) + (L[i][j] if j < i else 0.0)
             for j in range(n)] for i in range(n)]


def inv_case(cid, fn, args, nargout, kind, tol=1e-12, throw=None, **params):
    """Caso verificado por invariantes (o teste calcula as propriedades a partir da saída)."""
    e = {'id': cid, 'fn': fn, 'args': args, 'nargout': nargout, 'tol': tol, 'inv': dict(kind=kind, **params)}
    if throw is not None:
        e['throw'] = throw
    CASES.append(e)


def add_linalg_cases():
    A2 = [[1.0, 2.0], [3.0, 4.0]]
    A3 = [[2.0, -1.0, 0.0], [-1.0, 2.0, -1.0], [0.0, -1.0, 2.0]]
    C2 = [[1 + 1j, 2.0], [3.0, 4 - 1j]]
    H6 = hilb(6)
    SG = [[1.0, 2.0], [2.0, 4.0]]
    TALL = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
    WIDE = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]
    SPD2 = [[4.0, 2.0], [2.0, 3.0]]
    SPD3 = [[4.0, 12.0, -16.0], [12.0, 37.0, -43.0], [-16.0, -43.0, 98.0]]
    NAN2 = [[NAN, 0.0], [0.0, 1.0]]
    ROT = [[0.0, -1.0], [1.0, 0.0]]
    JOR = [[2.0, 1.0], [0.0, 2.0]]

    # ---------------------------------------------------------- det
    case('det [1 2;3 4]', 'det', [RM(A2)], [SC(-2.0)])
    case('det(eye(3))', 'det', [RM(eyel(3))], [SC(1.0)])
    case('det(A3) tridiagonal', 'det', [RM(A3)], [SC(4.0)])
    case('det singular [1 2;2 4]', 'det', [RM(SG)], [SC(0.0)])
    case('det(1x1 [-7])', 'det', [RM([[-7.0]])], [SC(-7.0)])
    case('det([]) = 1', 'det', [Mc(0, 0, [])], [SC(1.0)])
    case('det complexa 2x2', 'det', [cin(C2)], [sc_or_cs(mp.det(mpm(C2)), True)])
    case('det(Hilbert 6) (escala absoluta perto de 0)', 'det', [RM(H6)], [SC(mpc2py(mp.det(mpm(H6))).real)])
    case('det com NaN', 'det', [RM(NAN2)], [SC(NAN)])
    case('det nao quadrada', 'det', [RM([[1.0, 2.0, 3.0]])], throw='*')

    # ---------------------------------------------------------- inv
    case('inv(A2)', 'inv', [RM(A2)], [mp_out(mp.inverse(mpm(A2)))])
    case('inv(A3)', 'inv', [RM(A3)], [mp_out(mp.inverse(mpm(A3)))])
    case('inv(Hilbert 6) mal-condicionada', 'inv', [RM(H6)], [mp_out(mp.inverse(mpm(H6)))], tol=1e-5)
    case('inv singular exata: Inf em todos', 'inv', [RM(SG)], [RM([[INF, INF], [INF, INF]])], tol=0)
    case('inv([0]) = Inf', 'inv', [RM([[0.0]])], [RM([[INF]])], tol=0)
    case('inv complexa', 'inv', [cin(C2)], [mp_out(mp.inverse(mpm(C2)), True)])
    case('inv([]) = 0x0', 'inv', [Mc(0, 0, [])], [Mc(0, 0, [])])
    case('inv com NaN: NaN', 'inv', [RM(NAN2)], [RM([[NAN, NAN], [NAN, NAN]])])
    case('inv nao quadrada', 'inv', [RM(TALL)], throw='*')

    # ---------------------------------------------------------- pinv
    case('pinv(A2) (inversa)', 'pinv', [RM(A2)], [mp_out(mp.inverse(mpm(A2)))])
    smax = sv_ref(SG)[0]
    rc = 2 * math.ulp(smax) / smax
    case('pinv singular [1 2;2 4] (posto 1)', 'pinv', [RM(SG)],
         [RM(np.linalg.pinv(np.array(SG), rcond=rc).tolist())])
    case('pinv tall', 'pinv', [RM(TALL)], [RM(np.linalg.pinv(np.array(TALL)).tolist())])
    case('pinv wide', 'pinv', [RM(WIDE)], [RM(np.linalg.pinv(np.array(WIDE)).tolist())])
    case('pinv(1x1 [4])', 'pinv', [RM([[4.0]])], [SC(0.25)])
    case('pinv(zeros(2))', 'pinv', [RM([[0.0, 0.0], [0.0, 0.0]])], [RM([[0.0, 0.0], [0.0, 0.0]])], tol=0)
    case('pinv([]) = 0x0', 'pinv', [Mc(0, 0, [])], [Mc(0, 0, [])])
    case('pinv(Hilbert 6)', 'pinv', [RM(H6)], [mp_out(mp.inverse(mpm(H6)))], tol=1e-5)

    # ---------------------------------------------------------- rank
    case('rank(A2)=2', 'rank', [RM(A2)], [SC(2.0)], tol=0)
    case('rank singular =1', 'rank', [RM(SG)], [SC(1.0)], tol=0)
    case('rank(eye3)=3', 'rank', [RM(eyel(3))], [SC(3.0)], tol=0)
    case('rank tall =2', 'rank', [RM(TALL)], [SC(2.0)], tol=0)
    case('rank(Hilbert 6) pela regra MATLAB', 'rank', [RM(H6)], [SC(float(rank_ref(H6)))], tol=0)
    case('rank(zeros(3,2))=0', 'rank', [RM([[0.0, 0.0]] * 3)], [SC(0.0)], tol=0)
    case('rank([])=0', 'rank', [Mc(0, 0, [])], [SC(0.0)], tol=0)
    QN = [[1.0, 1.0], [1.0, 1.0 + 2.0 ** -52]]
    case('rank quase singular [1 1;1 1+2^-52]', 'rank', [RM(QN)], [SC(float(rank_ref(QN)))], tol=0)

    # ---------------------------------------------------------- trace
    case('trace(A2)=5', 'trace', [RM(A2)], [SC(5.0)])
    case('trace(eye3)=3', 'trace', [RM(eyel(3))], [SC(3.0)])
    case('trace complexa', 'trace', [cin(C2)], [CS(5.0, 0.0)])
    case('trace nao quadrada', 'trace', [RM(TALL)], throw='*')
    case('trace com NaN normal', 'trace', [RM([[NAN, 1.0], [1.0, 1.0]])], [SC(NAN)])

    # ---------------------------------------------------------- norm (vetores)
    V34 = [[3.0, -4.0]]
    case('norm([3 4]) = 5', 'norm', [RM([[3.0, 4.0]])], [SC(5.0)])
    case('norm([3;4],1) = 7', 'norm', [RM([[3.0], [4.0]]), SC(1.0)], [SC(vnorm_ref([3.0, 4.0], 1))])
    case('norm([3 -4],Inf) = 4', 'norm', [RM(V34), SC(INF)], [SC(vnorm_ref([3.0, -4.0], INF))], tol=0)
    case("norm([3 -4],'inf') = 4", 'norm', [RM(V34), TX('inf')], [SC(4.0)], tol=0)
    case('norm([3 -4],-Inf) = 3', 'norm', [RM(V34), SC(-INF)], [SC(3.0)], tol=0)
    case('norm([1 2 3],3)', 'norm', [RM([[1.0, 2.0, 3.0]]), SC(3.0)], [SC(vnorm_ref([1.0, 2.0, 3.0], 3.0))])
    case('norm([1 4 9],0.5) = 36', 'norm', [RM([[1.0, 4.0, 9.0]]), SC(0.5)], [SC(vnorm_ref([1.0, 4.0, 9.0], 0.5))])
    case("norm([1 2 2],'fro') = 3 (vetor)", 'norm', [RM([[1.0, 2.0, 2.0]]), TX('fro')], [SC(3.0)])
    case('norm complexo vetorial = 2', 'norm', [cin([[1 + 1j, 1 - 1j]])], [SC(2.0)])
    case('norm([]) = 0', 'norm', [Mc(0, 0, [])], [SC(0.0)], tol=0)
    case('norm([NaN 1]) = NaN', 'norm', [RM([[NAN, 1.0]])], [SC(NAN)])
    case('norm([Inf 1]) = Inf', 'norm', [RM([[INF, 1.0]])], [SC(INF)], tol=0)
    case('norm(-3) = 3', 'norm', [RM([[-3.0]])], [SC(3.0)])
    case('norm(v,0) p nao positivo', 'norm', [RM(V34), SC(0.0)], throw='*')

    # ---------------------------------------------------------- norm (matrizes)
    for p, pn in ((1.0, '1'), (2.0, '2'), (INF, 'Inf'), ('fro', "'fro'")):
        args = [RM(A2), TX(p) if isinstance(p, str) else SC(p)]
        case(f'norm(A2,{pn})', 'norm', args, [SC(mnorm_ref(A2, p))])
    case('norm(Hilbert 6,2)', 'norm', [RM(H6), SC(2.0)], [SC(mnorm_ref(H6, 2))], tol=1e-12)
    case('norm(Hilbert 6,1)', 'norm', [RM(H6), SC(1.0)], [SC(mnorm_ref(H6, 1))])
    case("norm(Hilbert 6,'fro')", 'norm', [RM(H6), TX('fro')], [SC(mnorm_ref(H6, 'fro'))])
    for p, pn in ((1.0, '1'), (2.0, '2'), (INF, 'Inf'), ('fro', "'fro'")):
        args = [cin(C2), TX(p) if isinstance(p, str) else SC(p)]
        case(f'norm(C2,{pn}) complexa', 'norm', args, [SC(mnorm_ref(C2, p))])
    case('norm(A2,3) matriz: badArgument', 'norm', [RM(A2), SC(3.0)], throw='*')
    case("norm com NaN 'fro': NaN", 'norm', [RM(NAN2), TX('fro')], [SC(NAN)])
    case('norm([]) matriz 0x0 = 0', 'norm', [Mc(0, 0, [])], [SC(0.0)], tol=0)

def add_linalg_cases_2():
    A2 = [[1.0, 2.0], [3.0, 4.0]]
    A3 = [[2.0, -1.0, 0.0], [-1.0, 2.0, -1.0], [0.0, -1.0, 2.0]]
    C2 = [[1 + 1j, 2.0], [3.0, 4 - 1j]]
    H6 = hilb(6)
    SG = [[1.0, 2.0], [2.0, 4.0]]
    TALL = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
    WIDE = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]
    SPD2 = [[4.0, 2.0], [2.0, 3.0]]
    SPD3 = [[4.0, 12.0, -16.0], [12.0, 37.0, -43.0], [-16.0, -43.0, 98.0]]
    NAN2 = [[NAN, 0.0], [0.0, 1.0]]
    ROT = [[0.0, -1.0], [1.0, 0.0]]
    JOR = [[2.0, 1.0], [0.0, 2.0]]

    # ---------------------------------------------------------- cond
    case('cond(eye3)=1', 'cond', [RM(eyel(3))], [SC(1.0)])
    case('cond(A2) (2-norma)', 'cond', [RM(A2)], [SC(cond_ref(A2, 2))])
    case('cond(Hilbert 6) (~1.5e7)', 'cond', [RM(H6)], [SC(cond_ref(H6, 2))], tol=1e-6)
    case('cond(A2,1)=21', 'cond', [RM(A2), SC(1.0)], [SC(cond_ref(A2, 1))])
    case('cond(A2,Inf)=21', 'cond', [RM(A2), SC(INF)], [SC(cond_ref(A2, INF))])
    case("cond(A2,'fro')=15", 'cond', [RM(A2), TX('fro')], [SC(cond_ref(A2, 'fro'))])
    case('cond complexa (2-norma)', 'cond', [cin(C2)], [SC(cond_ref(C2, 2))])
    case('cond retangular (2-norma)', 'cond', [RM(TALL)], [SC(cond_ref(TALL, 2))])
    case('cond singular exata com p=1: Inf', 'cond', [RM(SG), SC(1.0)], [SC(INF)], tol=0)
    case('cond retangular com p=1: badArgument', 'cond', [RM(TALL), SC(1.0)], throw='*')

    # ---------------------------------------------------------- lu
    case('Y=lu(A2): U+L-I (L sem permutar)', 'lu', [RM(A2)], [RM(lu_pp(A2))])
    case('Y=lu(A3)', 'lu', [RM(A3)], [RM(lu_pp(A3))])
    inv_case('[L,U]=lu(A2)', 'lu', [RM(A2)], 2, 'lu')
    inv_case('[L,U]=lu(A3)', 'lu', [RM(A3)], 2, 'lu')
    inv_case('[L,U]=lu(TALL) 3x2', 'lu', [RM(TALL)], 2, 'lu')
    inv_case('[L,U]=lu(WIDE) 2x3', 'lu', [RM(WIDE)], 2, 'lu')
    inv_case('[L,U]=lu(singular)', 'lu', [RM(SG)], 2, 'lu')
    inv_case('[L,U]=lu(pivot obrigatorio)', 'lu', [RM([[0.0, 1.0], [1.0, 0.0]])], 2, 'lu')
    inv_case('[L,U]=lu(Hilbert 6)', 'lu', [RM(H6)], 2, 'lu', tol=1e-12)
    CASES.append({'id': '[L,U]=lu complexa: badArgument', 'fn': 'lu', 'args': [cin(C2)], 'nargout': 2,
                  'tol': TOL, 'throw': 'badArgument'})
    case('lu 1x1', 'lu', [RM([[5.0]])], [RM([[1.0]]), RM([[5.0]])])

    # ---------------------------------------------------------- qr
    inv_case('[Q,R]=qr(TALL) completo', 'qr', [RM(TALL)], 2, 'qr')
    inv_case('[Q,R]=qr(WIDE)', 'qr', [RM(WIDE)], 2, 'qr')
    inv_case('[Q,R]=qr(Hilbert 6)', 'qr', [RM(H6)], 2, 'qr', tol=1e-12)
    inv_case('[Q,R]=qr(singular)', 'qr', [RM(SG)], 2, 'qr')
    inv_case('[Q,R]=qr(TALL,0) economica', 'qr', [RM(TALL), SC(0.0)], 2, 'qr', dims=[3, 2, 2, 2])
    inv_case('[Q,R]=qr([-2])', 'qr', [RM([[-2.0]])], 2, 'qr')
    inv_case('R=qr(TALL) uma saida (Gram)', 'qr', [RM(TALL)], 1, 'gram')
    inv_case('R=qr(WIDE) uma saida (Gram)', 'qr', [RM(WIDE)], 1, 'gram')
    inv_case('R=qr(Hilbert 6) uma saida (Gram)', 'qr', [RM(H6)], 1, 'gram', tol=1e-12)
    QA = [[0.1, 1.0, 2.0], [0.01, 3.0, 4.0], [0.001, 5.0, 6.0]]
    inv_case('[Q,R,P]=qr com pivoteamento de colunas', 'qr', [RM(QA)], 3, 'qrp')
    inv_case('[Q,R,P]=qr(TALL) pivotada', 'qr', [RM(TALL)], 3, 'qrp')
    CASES.append({'id': 'qr complexa: badArgument', 'fn': 'qr', 'args': [cin(C2)], 'nargout': 2,
                  'tol': TOL, 'throw': 'badArgument'})

    # ---------------------------------------------------------- chol
    case('chol([4 2;2 3]) (R superior)', 'chol', [RM(SPD2)], [RM(np.linalg.cholesky(np.array(SPD2)).T.tolist())])
    case('chol SPD 3x3 exata', 'chol', [RM(SPD3)], [RM([[2.0, 6.0, -8.0], [0.0, 1.0, 5.0], [0.0, 0.0, 3.0]])])
    case('chol(Hilbert 6)', 'chol', [RM(H6)], [RM(np.linalg.cholesky(np.array(H6)).T.tolist())], tol=1e-8)
    case("chol([4 2;2 3],'lower')", 'chol', [RM(SPD2), TX('lower')], [RM(np.linalg.cholesky(np.array(SPD2)).tolist())])
    case('chol le so o triangulo superior', 'chol', [RM([[4.0, 2.0], [99.0, 3.0]])],
         [RM(np.linalg.cholesky(np.array(SPD2)).T.tolist())])
    case('chol nao definida positiva', 'chol', [RM([[1.0, 2.0], [2.0, 1.0]])], throw='notPositiveDefinite')
    case('[R,p]=chol nao PD: p=2, R 1x1', 'chol', [RM([[1.0, 2.0], [2.0, 1.0]])], [RM([[1.0]]), SC(2.0)])
    case('chol([4]) = 2', 'chol', [RM([[4.0]])], [RM([[2.0]])])
    case('chol complexa: erro', 'chol', [cin(C2)], throw='*')
    case('chol nao quadrada: erro', 'chol', [RM(TALL)], throw='*')

    # ---------------------------------------------------------- svd
    inv_case('[U,S,V]=svd(A2)', 'svd', [RM(A2)], 3, 'svd', sv=sv_ref(A2))
    inv_case('[U,S,V]=svd(TALL)', 'svd', [RM(TALL)], 3, 'svd', sv=sv_ref(TALL))
    inv_case('[U,S,V]=svd(WIDE)', 'svd', [RM(WIDE)], 3, 'svd', sv=sv_ref(WIDE))
    inv_case('[U,S,V]=svd(Hilbert 6)', 'svd', [RM(H6)], 3, 'svd', sv=sv_ref(H6), tol=1e-12)
    inv_case('[U,S,V]=svd(singular)', 'svd', [RM(SG)], 3, 'svd', sv=sv_ref(SG))
    inv_case('[U,S,V]=svd([-3])', 'svd', [RM([[-3.0]])], 3, 'svd', sv=[3.0])
    inv_case('[U,S,V]=svd(zeros(2))', 'svd', [RM([[0.0, 0.0], [0.0, 0.0]])], 3, 'svd', sv=[0.0, 0.0])
    inv_case('[U,S,V]=svd(TALL,0) economica', 'svd', [RM(TALL), SC(0.0)], 3, 'svd',
             sv=sv_ref(TALL), dims=[3, 2, 2, 2])
    inv_case("[U,S,V]=svd(WIDE,'econ')", 'svd', [RM(WIDE), TX('econ')], 3, 'svd',
             sv=sv_ref(WIDE), dims=[2, 2, 3, 2])
    case('svd(A2) valores', 'svd', [RM(A2)], [RM([[v] for v in sv_ref(A2)])])
    case('svd(Hilbert 6) valores', 'svd', [RM(H6)], [RM([[v] for v in sv_ref(H6)])])
    case('svd(TALL) valores', 'svd', [RM(TALL)], [RM([[v] for v in sv_ref(TALL)])])
    case('svd complexa: valores singulares reais', 'svd', [cin(C2)], [RM([[v] for v in sv_ref(C2)])])
    case('svd com NaN: erro', 'svd', [RM(NAN2)], throw='*')
    CASES.append({'id': '[U,S,V]=svd complexa: badArgument', 'fn': 'svd', 'args': [cin(C2)], 'nargout': 3,
                  'tol': TOL, 'throw': 'badArgument'})

    # ---------------------------------------------------------- eig
    inv_case('[V,D]=eig(simetrica [2 1;1 2])', 'eig', [RM([[2.0, 1.0], [1.0, 2.0]])], 2, 'eig',
             ev=cpairs([1.0, 3.0]))
    inv_case('[V,D]=eig(A2)', 'eig', [RM(A2)], 2, 'eig', ev=cpairs(ev_ref(A2)))
    inv_case('[V,D]=eig(rotacao, autovalores complexos)', 'eig', [RM(ROT)], 2, 'eig', ev=cpairs([1j, -1j]))
    inv_case('[V,D]=eig(Jordan, defectiva)', 'eig', [RM(JOR)], 2, 'eig', ev=cpairs([2.0, 2.0]))
    inv_case('[V,D]=eig(A3)', 'eig', [RM(A3)], 2, 'eig', ev=cpairs(ev_ref(A3)))
    E3 = [[0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 2.0]]
    inv_case('[V,D]=eig(par complexo + real 3x3)', 'eig', [RM(E3)], 2, 'eig', ev=cpairs([1j, -1j, 2.0]))
    inv_case('[V,D]=eig(Hilbert 6)', 'eig', [RM(H6)], 2, 'eig', ev=cpairs(ev_ref(H6)), tol=1e-12)
    inv_case('[V,D]=eig(diag(1,1,2)) repetido', 'eig', [RM([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 2.0]])],
             2, 'eig', ev=cpairs([1.0, 1.0, 2.0]))
    inv_case('[V,D]=eig([5])', 'eig', [RM([[5.0]])], 2, 'eig', ev=cpairs([5.0]))
    inv_case('eig(A2) uma saida: autovalores', 'eig', [RM(A2)], 1, 'multiset', ev=cpairs(ev_ref(A2)))
    inv_case('eig simetrica uma saida', 'eig', [RM([[2.0, 1.0], [1.0, 2.0]])], 1, 'multiset',
             ev=cpairs([1.0, 3.0]))
    inv_case('eig(Hilbert 6) uma saida', 'eig', [RM(H6)], 1, 'multiset', ev=cpairs(ev_ref(H6)), tol=1e-12)
    inv_case('eig(Jordan) uma saida', 'eig', [RM(JOR)], 1, 'multiset', ev=cpairs([2.0, 2.0]))
    inv_case('eig([]) uma saida: vazio', 'eig', [Mc(0, 0, [])], 1, 'multiset', ev=[])
    case('eig com NaN: erro', 'eig', [RM(NAN2)], throw='*')
    case('eig complexa: badArgument', 'eig', [cin(C2)], throw='*')

    # ---------------------------------------------------------- expm / logm / sqrtm
    case('expm(zeros(2)) = I', 'expm', [RM([[0.0, 0.0], [0.0, 0.0]])], [RM(eyel(2))], tol=0)
    case('expm rotacao', 'expm', [RM(ROT)], [mp_out(mp.expm(mpm(ROT)))])
    case('expm(Jordan [1 1;0 1]) defectiva', 'expm', [RM([[1.0, 1.0], [0.0, 1.0]])],
         [mp_out(mp.expm(mpm([[1.0, 1.0], [0.0, 1.0]])))])
    case('expm(diag(-50,1))', 'expm', [RM([[-50.0, 0.0], [0.0, 1.0]])],
         [mp_out(mp.expm(mpm([[-50.0, 0.0], [0.0, 1.0]])))])
    case('expm(A3)', 'expm', [RM(A3)], [mp_out(mp.expm(mpm(A3)))])
    NIL3 = [[0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 0.0]]
    case('expm(nilpotente 3x3) exata', 'expm', [RM(NIL3)],
         [RM([[1.0, 1.0, 0.5], [0.0, 1.0, 1.0], [0.0, 0.0, 1.0]])])
    case('expm([0 50;-50 0]) angulo grande', 'expm', [RM([[0.0, 50.0], [-50.0, 0.0]])],
         [mp_out(mp.expm(mpm([[0.0, 50.0], [-50.0, 0.0]])))], tol=1e-12)
    CE = [[1j, 2.0], [0.0, -1 + 1j]]
    case('expm complexa', 'expm', [cin(CE)], [mp_out(mp.expm(mpm(CE)), True)])
    case('expm com NaN: NaN', 'expm', [RM(NAN2)], [RM([[NAN, NAN], [NAN, NAN]])])
    case('expm nao quadrada: erro', 'expm', [RM(TALL)], throw='*')

    case('logm(I) = 0', 'logm', [RM(eyel(2))], [RM([[0.0, 0.0], [0.0, 0.0]])], tol=0)
    case('logm(diag(2,3))', 'logm', [RM([[2.0, 0.0], [0.0, 3.0]])], [mp_out(mp.logm(mpm([[2.0, 0.0], [0.0, 3.0]])))])
    case('logm(Jordan 1) = nilpotente exata', 'logm', [RM([[1.0, 1.0], [0.0, 1.0]])], [RM([[0.0, 1.0], [0.0, 0.0]])])
    case('logm(Jordan 2)', 'logm', [RM(JOR)], [mp_out(mp.logm(mpm(JOR)))])
    case('logm(rotacao) real', 'logm', [RM(ROT)], [RM(mp_split(mp.logm(mpm(ROT)))[0])])
    case('logm(SPD2 [2 1;1 2])', 'logm', [RM([[2.0, 1.0], [1.0, 2.0]])], [mp_out(mp.logm(mpm([[2.0, 1.0], [1.0, 2.0]])))])
    case('logm com autovalor real negativo: badArgument', 'logm', [RM([[-1.0, 0.0], [0.0, 1.0]])], throw='*')
    CLG = [[1j, 0.0], [0.0, 2.0]]
    case('logm complexa', 'logm', [cin(CLG)], [mp_out(mp.logm(mpm(CLG)), True)])
    case('logm nao quadrada: erro', 'logm', [RM(TALL)], throw='*')

    case('sqrtm(diag(4,9))', 'sqrtm', [RM([[4.0, 0.0], [0.0, 9.0]])], [RM([[2.0, 0.0], [0.0, 3.0]])])
    case('sqrtm SPD', 'sqrtm', [RM([[2.0, 1.0], [1.0, 2.0]])], [mp_out(mp.sqrtm(mpm([[2.0, 1.0], [1.0, 2.0]])))])
    case('sqrtm nao simetrica, autovalores positivos', 'sqrtm', [RM([[4.0, 1.0], [0.0, 9.0]])],
         [mp_out(mp.sqrtm(mpm([[4.0, 1.0], [0.0, 9.0]])))])
    case('sqrtm(Jordan [1 1;0 1]) defectiva', 'sqrtm', [RM([[1.0, 1.0], [0.0, 1.0]])], [RM([[1.0, 0.5], [0.0, 1.0]])])
    h = math.sqrt(2) / 2
    case('sqrtm PSD singular', 'sqrtm', [RM([[1.0, 1.0], [1.0, 1.0]])], [RM([[h, h], [h, h]])])
    case('sqrtm(zeros(2)) = 0', 'sqrtm', [RM([[0.0, 0.0], [0.0, 0.0]])], [RM([[0.0, 0.0], [0.0, 0.0]])], tol=0)
    case('sqrtm autovalor negativo: badArgument', 'sqrtm', [RM(A2)], throw='*')
    CSQ = [[1j, 0.0], [0.0, 4.0]]
    case('sqrtm complexa', 'sqrtm', [cin(CSQ)], [mp_out(mp.sqrtm(mpm(CSQ)), True)])
    case('sqrtm nao quadrada: erro', 'sqrtm', [RM(TALL)], throw='*')

    # ---------------------------------------------------------- null / orth (invariantes)
    inv_case('null([1 2;2 4]) posto 1', 'null', [RM(SG)], 1, 'null', nul=1)
    inv_case('null(eye2) vazio', 'null', [RM(eyel(2))], 1, 'null', nul=0)
    inv_case('null wide [1 2 3]', 'null', [RM([[1.0, 2.0, 3.0]])], 1, 'null', nul=2)
    inv_case('null(zeros(2,3))', 'null', [RM([[0.0] * 3] * 2)], 1, 'null', nul=3)
    case('null complexa: badArgument', 'null', [cin(C2)], throw='*')
    inv_case('orth([1 2;2 4]) posto 1', 'orth', [RM(SG)], 1, 'orth', r=1)
    inv_case('orth(eye2)', 'orth', [RM(eyel(2))], 1, 'orth', r=2)
    inv_case('orth tall', 'orth', [RM([[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]])], 1, 'orth', r=2)
    inv_case('orth(zeros(2))', 'orth', [RM([[0.0, 0.0], [0.0, 0.0]])], 1, 'orth', r=0)

    # ---------------------------------------------------------- kron / diag / reshape
    KB = [[0.0, 5.0], [6.0, 7.0]]
    case('kron 2x2 x 2x2', 'kron', [RM(A2), RM(KB)], [RM(np.kron(np.array(A2), np.array(KB)).tolist())])
    case('kron complexa vetor x vetor', 'kron', [cin([[1j, 2.0]]), RM([[1.0], [2.0]])],
         [cin(np.kron(np.array([[1j, 2.0]]), np.array([[1.0], [2.0]])).tolist())])
    case('kron([] ,[1 2]) = 0x0', 'kron', [Mc(0, 0, []), RM([[1.0, 2.0]])], [Mc(0, 0, [])])
    case('kron com NaN', 'kron', [RM([[NAN, 1.0]]), RM([[1.0, 2.0]])], [RM([[NAN, NAN, 1.0, 2.0]])])
    case('kron logica -> double', 'kron', [RM([[1.0, 1.0]], logical=True), RM([[1.0, 2.0]])],
         [RM([[1.0, 2.0, 1.0, 2.0]])])
    case('kron(2, A2) escalar', 'kron', [SC(2.0), RM(A2)], [RM((2 * np.array(A2)).tolist())])
    case('diag([1 2 3])', 'diag', [RM([[1.0, 2.0, 3.0]])], [RM(np.diag([1.0, 2.0, 3.0]).tolist())])
    case('diag([1 2],1) 3x3', 'diag', [RM([[1.0, 2.0]]), SC(1.0)], [RM(np.diag([1.0, 2.0], 1).tolist())])
    case('diag(A2) coluna', 'diag', [RM(A2)], [RM([[1.0], [4.0]])])
    case('diag(WIDE,-1) = [4]', 'diag', [RM(WIDE), SC(-1.0)], [RM([[4.0]])])
    case('diag(WIDE) nao quadrada', 'diag', [RM(WIDE)], [RM([[1.0], [5.0]])])
    case('diag([]) = 0x0', 'diag', [Mc(0, 0, [])], [Mc(0, 0, [])])
    case('diag escalar', 'diag', [SC(5.0)], [SC(5.0)])
    case('diag(v,-2) 4x4', 'diag', [RM([[1.0, 2.0]]), SC(-2.0)], [RM(np.diag([1.0, 2.0], -2).tolist())])
    case('diag complexa', 'diag', [cin([[1j, 2.0]])], [cin(np.diag([1j, 2.0]).tolist())])
    case('reshape(1:6,2,3) col-maior', 'reshape', [RM([[1.0, 2, 3, 4, 5, 6]]), SC(2.0), SC(3.0)],
         [RM([[1.0, 3.0, 5.0], [2.0, 4.0, 6.0]])])
    case('reshape(WIDE,3,2)', 'reshape', [RM(WIDE), SC(3.0), SC(2.0)],
         [RM(np.array(WIDE).flatten('F').reshape((3, 2), order='F').tolist())])
    case('reshape(WIDE,[],2) com marcador []', 'reshape', [RM(WIDE), Mc(0, 0, []), SC(2.0)],
         [RM(np.array(WIDE).flatten('F').reshape((3, 2), order='F').tolist())])
    case('reshape complexa preserva parte imaginaria', 'reshape',
         [cin([[1j, 2.0, 3.0, 4.0]]), SC(2.0), SC(2.0)], [cin([[1j, 3.0], [2.0, 4.0]])])
    case('reshape com numero errado de elementos: erro', 'reshape', [RM(WIDE), SC(4.0), SC(2.0)], throw='*')

# ================================================================ polinômios e convolução (lote 2)
def polyval_c(c, s):
    y = 0j
    for a in c:
        y = y * s + a
    return y


def spline_nak_ref(xs, ys, xq):
    """Spline cúbica not-a-knot (referência mpmath 50 dígitos); extrapolação pelo polinômio extremo."""
    n = len(xs)
    m = n - 1
    h = [xs[i + 1] - xs[i] for i in range(m)]
    N = 4 * m
    with mp.workdps(50):
        A = mp.zeros(N, N)
        b = mp.zeros(N, 1)
        r = 0
        for i in range(m):
            A[r, 4 * i] = 1
            b[r] = mp.mpf(ys[i])
            r += 1
            hi = mp.mpf(h[i])
            A[r, 4 * i] = 1
            A[r, 4 * i + 1] = hi
            A[r, 4 * i + 2] = hi ** 2
            A[r, 4 * i + 3] = hi ** 3
            b[r] = mp.mpf(ys[i + 1])
            r += 1
        for j in range(1, n - 1):
            hi = mp.mpf(h[j - 1])
            A[r, 4 * (j - 1) + 1] = 1
            A[r, 4 * (j - 1) + 2] = 2 * hi
            A[r, 4 * (j - 1) + 3] = 3 * hi ** 2
            A[r, 4 * j + 1] = -1
            r += 1
            A[r, 4 * (j - 1) + 2] = 2
            A[r, 4 * (j - 1) + 3] = 6 * hi
            A[r, 4 * j + 2] = -2
            r += 1
        A[r, 3] = 1
        A[r, 7] = -1
        r += 1
        A[r, 4 * (m - 2) + 3] = 1
        A[r, 4 * (m - 1) + 3] = -1
        r += 1
        sol = mp.lu_solve(A, b)
        x = mp.mpf(xq)
        if x <= xs[0]:
            i = 0
        elif x >= xs[-1]:
            i = m - 1
        else:
            i = max(k for k in range(m) if xs[k] <= xq)
        t = x - xs[i]
        val = sol[4 * i] + sol[4 * i + 1] * t + sol[4 * i + 2] * t ** 2 + sol[4 * i + 3] * t ** 3
        return float(val)


def polyfit_ref(xs, ys, n):
    with mp.workdps(100):
        V = mp.matrix(len(xs), n + 1)
        for i in range(len(xs)):
            for j in range(n + 1):
                V[i, j] = mp.mpf(xs[i]) ** (n - j)
        y = mp.matrix([mp.mpf(v) for v in ys])
        p = mp.lu_solve(V.T * V, V.T * y)
        return [float(p[k]) for k in range(n + 1)]


def lfilter_ref(b, a, x, zi=None):
    a0 = a[0]
    b = [v / a0 for v in b]
    a = [v / a0 for v in a]
    n = max(len(a), len(b))
    b = b + [0.0] * (n - len(b))
    a = a + [0.0] * (n - len(a))
    z = list(zi) if zi is not None else [0.0] * (n - 1)
    y = []
    for xi in x:
        yi = b[0] * xi + (z[0] if n > 1 else 0.0)
        for k in range(n - 2):
            z[k] = b[k + 1] * xi + z[k + 1] - a[k + 1] * yi
        if n > 1:
            z[n - 2] = b[n - 1] * xi - a[n - 1] * yi
        y.append(yi)
    return y, z


def conv_ref(u, v, shape='full'):
    full = np.convolve(np.asarray(u, dtype=complex if any(isinstance(t, complex) for t in list(u) + list(v)) else float),
                       np.asarray(v, dtype=complex if any(isinstance(t, complex) for t in list(u) + list(v)) else float))
    if shape == 'full':
        return full
    if shape == 'same':
        st = math.ceil((len(v) - 1) / 2)
        return full[st:st + len(u)]
    return full[len(v) - 1:len(u)] if len(v) <= len(u) else full[0:0]


def npo_row(a):
    return NP(np.asarray(a).reshape(1, -1))


def npo_col(a):
    return NP(np.asarray(a).reshape(-1, 1))


def npo2(a):
    return NP(np.asarray(a))


FIXED_PTS = [0.3 + 0.2j, 2.5 - 1.0j, -0.7 + 0.4j]


def add_signal_cases_1():
    # ---------------------------------------------------------- roots (multiconjunto)
    ROOT_CASES = [
        ('roots([1 -3 2])', [1.0, -3.0, 2.0], [1.0, 2.0], 1e-13),
        ('roots([1 0 -1])', [1.0, 0.0, -1.0], [1.0, -1.0], 1e-13),
        ('roots([1 -6 11 -6])', [1.0, -6.0, 11.0, -6.0], [1.0, 2.0, 3.0], 1e-13),
        ('roots triplo (s-1)^3', [1.0, -3.0, 3.0, -1.0], [1.0, 1.0, 1.0], 1e-4),
        ('roots duplos (s-2)^2 (s+1)^2', list(np.poly([2, 2, -1, -1])), [2.0, 2.0, -1.0, -1.0], 1e-6),
        ('roots([1 0 1]) complexas', [1.0, 0.0, 1.0], [1j, -1j], 1e-13),
        ('roots com zeros a esquerda', [0.0, 1.0, -3.0, 2.0], [1.0, 2.0], 1e-13),
        ('roots com zero a direita', [1.0, -3.0, 0.0], [3.0, 0.0], 1e-13),
        ('roots grau 6 (raizes 1..6)', list(np.poly([1, 2, 3, 4, 5, 6])), [1.0, 2, 3, 4, 5, 6], 1e-8),
        ('roots clusterizadas', list(np.poly([1, 1.0001, 0.9999])), [1.0, 1.0001, 0.9999], 1e-6),
        ('roots([1 -1e6 1]) escalas extremas', [1.0, -1e6, 1.0], [1e6, 1e-6], 1e-10),
        ('roots s^3-1 (raizes da unidade)', [1.0, 0.0, 0.0, -1.0],
         [1.0, complex(-0.5, math.sqrt(3) / 2), complex(-0.5, -math.sqrt(3) / 2)], 1e-13),
    ]
    for name, c, rs, tol in ROOT_CASES:
        inv_case(name, 'roots', [RM([c])], 1, 'multiset', tol=tol, ev=cpairs(rs))
    inv_case('roots grau 0 [2]: vazio', 'roots', [RM([[2.0]])], 1, 'multiset', ev=[])
    inv_case('roots([0]): vazio', 'roots', [RM([[0.0]])], 1, 'multiset', ev=[])
    inv_case('roots([]): vazio', 'roots', [Mc(0, 0, [])], 1, 'multiset', ev=[])
    case('roots com NaN: erro', 'roots', [RM([[1.0, NAN, 2.0]])], throw='*')
    case('roots complexos: badArgument', 'roots', [cin([[1.0, 1j, 2.0]])], throw='*')

    # ---------------------------------------------------------- poly
    case('poly([1 2])', 'poly', [RM([[1.0, 2.0]])], [RM([[1.0, -3.0, 2.0]])])
    case('poly([1 2 3])', 'poly', [RM([[1.0, 2.0, 3.0]])], [RM([[1.0, -6.0, 11.0, -6.0]])])
    case('poly(A2) = polinomio caracteristico', 'poly', [RM([[1.0, 2.0], [3.0, 4.0]])], [RM([[1.0, -5.0, -2.0]])])
    case('poly de raizes complexas conjugadas: sempre complexo', 'poly', [cin([[1j, -1j]])],
         [CM([[1.0, 0.0, 1.0]], [[0.0, 0.0, 0.0]])])
    case('poly([]) = 1', 'poly', [Mc(0, 0, [])], [SC(1.0)])

    # ---------------------------------------------------------- polyval
    case('polyval([1 2 3],2)=11', 'polyval', [RM([[1.0, 2.0, 3.0]]), SC(2.0)], [SC(11.0)])
    case('polyval([1 0 1],i)=0 complexo', 'polyval', [RM([[1.0, 0.0, 1.0]]), CS(0.0, 1.0)], [CS(0.0, 0.0)])
    XM = [[0.0, 1.0], [2.0, 3.0]]
    case('polyval preserva forma de x', 'polyval', [RM([[1.0, -3.0, 2.0]]), RM(XM)],
         [RM(np.polyval([1.0, -3.0, 2.0], np.array(XM)).tolist())])
    case('polyval([],5)=0', 'polyval', [Mc(0, 0, []), SC(5.0)], [SC(0.0)])
    case('polyval coeficientes complexos', 'polyval', [cin([[1j, 1.0]]), SC(2.0)], [CS(1.0, 2.0)])
    case('polyval grau 10 em 1.5', 'polyval', [RM([[1.0] * 11]), SC(1.5)],
         [SC(float(sum(1.5 ** k for k in range(11))))])
    case('polyval x complexo (p = s)', 'polyval', [RM([[1.0, 0.0]]), CS(0.0, 1.0)], [CS(0.0, 1.0)])

    # ---------------------------------------------------------- polyfit (somente p, linha)
    case('polyfit exata quadratica', 'polyfit', [RM([[0.0, 1.0, 2.0]]), RM([[1.0, 3.0, 7.0]]), SC(2.0)],
         [RM([[1.0, 1.0, 1.0]])])
    xl = [1.0, 2.0, 3.0, 4.0, 5.0]
    yl = [2.1, 3.9, 6.2, 7.8, 10.1]
    case('polyfit linear com ruido', 'polyfit', [RM([xl]), RM([yl]), SC(1.0)],
         [RM([np.polyfit(xl, yl, 1).tolist()])])
    case('polyfit grau 0 = media', 'polyfit', [RM([[1.0, 2.0, 3.0]]), RM([[2.0, 4.0, 6.0]]), SC(0.0)],
         [RM([[4.0]])])
    x2 = [-2.0, -1.0, 0.0, 1.0, 2.0]
    y2 = [2 * v * v - 3 * v + 1 for v in x2]
    case('polyfit recupera [2 -3 1]', 'polyfit', [RM([x2]), RM([y2]), SC(2.0)], [RM([[2.0, -3.0, 1.0]])])
    xc = [math.cos(math.pi * (k + 0.5) / 40) for k in range(40)]
    yc = [math.sin(3 * v) for v in xc]
    case('polyfit grau 10 em Chebyshev', 'polyfit', [RM([xc]), RM([yc]), SC(10.0)],
         [RM([np.polyfit(xc, yc, 10).tolist()])], tol=1e-9)
    xe = [k / 39.0 for k in range(40)]
    ye = [math.cos(2 * v) for v in xe]
    case('polyfit grau 15 em [0,1] (mal-condicionada)', 'polyfit', [RM([xe]), RM([ye]), SC(15.0)],
         [RM([polyfit_ref(xe, ye, 15)])], tol=1e-5)
    case('polyfit n >= pontos distintos: erro', 'polyfit', [RM([[1.0, 2.0, 3.0]]), RM([[1.0, 2.0, 3.0]]), SC(3.0)],
         throw='*')
    case('polyfit y complexo: badArgument', 'polyfit', [RM([[1.0, 2.0, 3.0]]), cin([[1j, 2.0, 3.0]]), SC(1.0)],
         throw='*')
    case('polyfit tamanhos diferentes: erro', 'polyfit', [RM([[1.0, 2.0, 3.0]]), RM([[1.0, 2.0]]), SC(1.0)],
         throw='*')

    # ---------------------------------------------------------- polyder / polyint
    case('polyder([1 2 3]) = [2 2]', 'polyder', [RM([[1.0, 2.0, 3.0]])], [RM([[2.0, 2.0]])])
    case('polyder(5) = 0', 'polyder', [RM([[5.0]])], [SC(0.0)])
    case('polyder([1 0 0 0]) = [3 0 0]', 'polyder', [RM([[1.0, 0.0, 0.0, 0.0]])], [RM([[3.0, 0.0, 0.0]])])
    case('polyder(b,a) uma saida = derivada de b*a', 'polyder', [RM([[1.0, 0.0]]), RM([[1.0, 1.0]])],
         [RM([[2.0, 1.0]])])
    case('[q,d]=polyder(b,a) = derivada de b/a', 'polyder', [RM([[1.0, 0.0]]), RM([[1.0, 1.0]])],
         [RM([[1.0]]), RM([[1.0, 2.0, 1.0]])])
    case('polyder complexo', 'polyder', [cin([[1j, 0.0, 1.0]])], [CM([[0.0, 0.0]], [[2.0, 0.0]])])
    case('polyder matriz: erro', 'polyder', [RM([[1.0, 2.0], [3.0, 4.0]])], throw='*')
    case('polyint([3 2 1]) = [1 1 1 0]', 'polyint', [RM([[3.0, 2.0, 1.0]])], [RM([[1.0, 1.0, 1.0, 0.0]])])
    case('polyint([3 2 1],5)', 'polyint', [RM([[3.0, 2.0, 1.0]]), SC(5.0)], [RM([[1.0, 1.0, 1.0, 5.0]])])
    case('polyint([1 0 0])', 'polyint', [RM([[1.0, 0.0, 0.0]])], [RM([[1.0 / 3.0, 0.0, 0.0, 0.0]])])
    case('polyint complexo', 'polyint', [cin([[2j, 0.0]])], [CM([[0.0, 0.0, 0.0]], [[1.0, 0.0, 0.0]])])

    # ---------------------------------------------------------- conv
    case('conv([1 2],[1 3]) = [1 5 6]', 'conv', [RM([[1.0, 2.0]]), RM([[1.0, 3.0]])], [RM([[1.0, 5.0, 6.0]])])
    case('conv coluna u: saida coluna', 'conv', [RM([[1.0], [2.0]]), RM([[1.0, 3.0]])],
         [RM([[1.0], [5.0], [6.0]])])
    x5 = [1.0, 2.0, 3.0, 4.0, 5.0]
    case("conv 'same' v impar", 'conv', [RM([x5]), RM([[1.0, 1.0, 1.0]]), TX('same')],
         [RM([conv_ref(x5, [1.0, 1.0, 1.0], 'same').tolist()])])
    case("conv 'same' v par (regra MATLAB)", 'conv', [RM([x5]), RM([[1.0, 1.0, 1.0, 1.0]]), TX('same')],
         [RM([conv_ref(x5, [1.0, 1.0, 1.0, 1.0], 'same').tolist()])])
    case("conv 'same' u mais curto que v", 'conv', [RM([[1.0, 2.0]]), RM([[1.0, 1.0, 1.0, 1.0, 1.0]]), TX('same')],
         [RM([conv_ref([1.0, 2.0], [1.0] * 5, 'same').tolist()])])
    case("conv 'valid'", 'conv', [RM([[1.0, 2.0, 3.0, 4.0]]), RM([[1.0, 1.0]]), TX('valid')], [RM([[3.0, 5.0, 7.0]])])
    case("conv 'valid' v maior que u: vazio", 'conv', [RM([[1.0, 2.0]]), RM([[1.0, 1.0, 1.0]]), TX('valid')],
         [Mc(1, 0, [])])
    case('conv complexa', 'conv', [cin([[1j, 1.0]]), cin([[1.0, -1j]])], [cin([[1j, 2.0, -1j]])])
    case('conv escalar u: orientacao de v', 'conv', [SC(2.0), RM([[1.0, 2.0]])], [RM([[2.0, 4.0]])])
    case("conv opcao invalida: erro", 'conv', [RM([[1.0]]), RM([[1.0]]), TX('bad')], throw='*')

    # ---------------------------------------------------------- deconv
    case('[q,r]=deconv([1 5 6],[1 2])', 'deconv', [RM([[1.0, 5.0, 6.0]]), RM([[1.0, 2.0]])],
         [RM([[1.0, 3.0]]), RM([[0.0, 0.0, 0.0]])])
    case('[q,r]=deconv([1 2 3],[1 1]) com resto', 'deconv', [RM([[1.0, 2.0, 3.0]]), RM([[1.0, 1.0]])],
         [RM([[1.0, 1.0]]), RM([[0.0, 0.0, 2.0]])])
    case('[q,r]=deconv com divisor nao unitario', 'deconv', [RM([[2.0, 6.0, 4.0]]), RM([[2.0, 2.0]])],
         [RM([[1.0, 2.0]]), RM([[0.0, 0.0, 0.0]])])
    case('[q,r]=deconv([1],[1 2 3]) divisor maior', 'deconv', [RM([[1.0]]), RM([[1.0, 2.0, 3.0]])],
         [SC(0.0), RM([[1.0]])])
    case('deconv divisor com zero inicial: erro', 'deconv', [RM([[1.0, 2.0]]), RM([[0.0, 1.0]])], throw='*')
    case('deconv complexa: badArgument', 'deconv', [cin([[1j, 2.0]]), RM([[1.0, 1.0]])], throw='*')

    # ---------------------------------------------------------- residue (invariantes)
    RES_CASES = [
        ('residue([1],[1 3 2]) polos reais', [1.0], [1.0, 3.0, 2.0], [-1.0, -2.0]),
        ('residue com termo direto', [1.0, 0.0, 0.0, 0.0], [1.0, 1.0], [-1.0]),
        ('residue polos complexos', [1.0], [1.0, 0.0, 1.0], [1j, -1j]),
        ('residue polo triplo', [1.0], [1.0, -3.0, 3.0, -1.0], [1.0, 1.0, 1.0]),
        ('residue polo duplo', [1.0, 2.0], [1.0, 2.0, 1.0], [-1.0, -1.0]),
        ('residue b de grau 2', [1.0, 0.0, 1.0], [1.0, -3.0, 2.0], [1.0, 2.0]),
        ('residue polos clusterizados', [1.0], [1.0, -2.001, 1.001], [1.0, 1.001]),
    ]
    for name, b, a, poles in RES_CASES:
        inv_case(name, 'residue', [RM([b]), RM([a])], 3, 'residue', tol=(1e-5 if 'triplo' in name else 1e-9),
                 b=b, a=a, pts=cpairs(FIXED_PTS), poles=cpairs(poles))
    case('residue complexa: badArgument', 'residue', [cin([[1j, 0.0]]), RM([[1.0, 1.0]])], throw='*')

# ================================================================ sinais, estatística e interpolação (lote 2)
def add_signal_cases_2():
    X5 = [1.0, 2.0, 3.0, 4.0, 5.0]
    X13 = [float(k * k % 7) - 2.0 for k in range(13)]
    X7 = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
    M32 = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
    M23 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]

    # ---------------------------------------------------------- fft / ifft
    case('fft(5) comprimento 1', 'fft', [RM([[5.0]])], [CM([[5.0]], [[0.0]])])
    case('fft([1 2]) comprimento 2', 'fft', [RM([[1.0, 2.0]])], [npo_row(np.fft.fft([1.0, 2.0]))])
    case('fft comprimento 7 (primo)', 'fft', [RM([X7])], [npo_row(np.fft.fft(X7))])
    case('fft comprimento 13 (primo)', 'fft', [RM([X13])], [npo_row(np.fft.fft(X13))])
    case('fft comprimento 8 (potencia de 2)', 'fft', [RM([X5 + [6.0, 7.0, 8.0]])],
         [npo_row(np.fft.fft(X5 + [6.0, 7.0, 8.0]))])
    case('fft com preenchimento N=5', 'fft', [RM([[1.0, 2.0, 3.0]]), SC(5.0)],
         [npo_row(np.fft.fft([1.0, 2.0, 3.0], 5))])
    case('fft com truncamento N=3', 'fft', [RM([X5]), SC(3.0)], [npo_row(np.fft.fft(X5, 3))])
    case('fft por coluna (matriz 3x2)', 'fft', [RM(M32)], [npo2(np.fft.fft(np.array(M32), axis=0))])
    case('fft(A,[],2) por linha', 'fft', [RM(M23), Mc(0, 0, []), SC(2.0)],
         [npo2(np.fft.fft(np.array(M23), axis=1))])
    case('fft(A,4,2) por linha com N=4', 'fft', [RM(M23), SC(4.0), SC(2.0)],
         [npo2(np.fft.fft(np.array(M23), n=4, axis=1))])
    case('fft complexa', 'fft', [cin([[1j, 2.0, -1.0 + 1j]])], [npo_row(np.fft.fft([1j, 2.0, -1.0 + 1j]))])
    case('fft com NaN: fatia inteira NaN', 'fft', [RM([[1.0, NAN], [2.0, 3.0]])],
         [CM([[3.0, NAN], [-1.0, NAN]], [[0.0, NAN], [0.0, NAN]])])
    case('fft([]) = []', 'fft', [Mc(0, 0, [])], [Mc(0, 0, [], [])])
    case('fft dim 3 com N=2: erro (tooManyDims)', 'fft', [RM(M23), SC(2.0), SC(3.0)], throw='*')
    case('fft(A,[],3) dim singleton = identidade complexa', 'fft', [RM(M23), Mc(0, 0, []), SC(3.0)],
         [CM(M23, [[0.0] * 3] * 2)])
    case('ifft([1 2 3 4])', 'ifft', [RM([[1.0, 2.0, 3.0, 4.0]])], [npo_row(np.fft.ifft([1.0, 2.0, 3.0, 4.0]))])
    xr7 = np.array(X7)
    case('ifft(fft(x)) recupera x (comprimento 7)', 'ifft', [npo_row(np.fft.fft(xr7))],
         [CM([list(xr7)], [[0.0] * 7])])
    case('ifft com N=4', 'ifft', [RM([[1.0, 2.0, 3.0]]), SC(4.0)], [npo_row(np.fft.ifft([1.0, 2.0, 3.0], 4))])
    case('ifft de espectro conjugado simetrico: complexo', 'ifft', [RM([[10.0, -2.0, -2.0, -2.0]])],
         [npo_row(np.fft.ifft([10.0, -2.0, -2.0, -2.0]))])
    case('ifft comprimento 1', 'ifft', [RM([[3.0]])], [CM([[3.0]], [[0.0]])])
    case('ifft por coluna', 'ifft', [npo2(np.fft.fft(np.array(M32), axis=0))],
         [npo2(np.array(M32, dtype=complex))])

    # ---------------------------------------------------------- fftshift / ifftshift
    case('fftshift([1..5])', 'fftshift', [RM([X5])], [RM([np.fft.fftshift(X5).tolist()])])
    case('ifftshift([1..5])', 'ifftshift', [RM([X5])], [RM([np.fft.ifftshift(X5).tolist()])])
    case('fftshift matriz 2x3 (duas dimensoes)', 'fftshift', [RM(M23)], [RM(np.fft.fftshift(np.array(M23)).tolist())])
    case('fftshift(A,1)', 'fftshift', [RM(M23), SC(1.0)], [RM(np.fft.fftshift(np.array(M23), axes=0).tolist())])
    case('fftshift(A,2)', 'fftshift', [RM(M23), SC(2.0)], [RM(np.fft.fftshift(np.array(M23), axes=1).tolist())])
    M33 = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]]
    case('ifftshift matriz 3x3', 'ifftshift', [RM(M33)], [RM(np.fft.ifftshift(np.array(M33)).tolist())])
    case('fftshift logico -> double', 'fftshift', [RM([[1.0, 0.0, 1.0]], logical=True)],
         [RM([np.fft.fftshift([1.0, 0.0, 1.0]).tolist()])])

    # ---------------------------------------------------------- filter
    case('filter FIR media [0.5 0.5]', 'filter', [RM([[0.5, 0.5]]), SC(1.0), RM([[1.0, 2.0, 3.0, 4.0]])],
         [RM([lfilter_ref([0.5, 0.5], [1.0], [1.0, 2.0, 3.0, 4.0])[0]])])
    case('filter IIR impulso [1 -0.5]', 'filter', [SC(1.0), RM([[1.0, -0.5]]), RM([[1.0, 0.0, 0.0, 0.0]])],
         [RM([lfilter_ref([1.0], [1.0, -0.5], [1.0, 0.0, 0.0, 0.0])[0]])])
    case('filter normaliza por a(1)', 'filter', [RM([[2.0, 0.0]]), RM([[2.0, -1.0]]), RM([[1.0, 1.0, 1.0]])],
         [RM([lfilter_ref([2.0, 0.0], [2.0, -1.0], [1.0, 1.0, 1.0])[0]])])
    yz, zz = lfilter_ref([1.0], [1.0, -0.5], [1.0, 1.0], [0.5])
    case('[y,zf]=filter com zi', 'filter', [SC(1.0), RM([[1.0, -0.5]]), RM([[1.0, 1.0]]), RM([[0.5]])], [RM([yz]), RM([[v] for v in zz])])
    bq, aq = [1.0, 1.0, 1.0], [1.0, -0.5]
    xq = [1.0, -2.0, 0.5, 3.0]
    case('filter b mais longo que a com zi', 'filter', [RM([bq]), RM([aq]), RM([xq]), RM([[0.2, -0.1]])],
         [RM([lfilter_ref(bq, aq, xq, [0.2, -0.1])[0]]), RM([[v] for v in lfilter_ref(bq, aq, xq, [0.2, -0.1])[1]])])
    XM42 = [[1.0, 2.0], [0.0, -1.0], [3.0, 0.5], [2.0, 2.0]]
    cols = [[r[j] for r in XM42] for j in range(2)]
    ycols = [lfilter_ref([1.0, 0.5], [1.0, -0.3], c)[0] for c in cols]
    case('filter por coluna (matriz 4x2)', 'filter',
         [RM([[1.0, 0.5]]), RM([[1.0, -0.3]]), RM(XM42)],
         [RM([[ycols[0][i], ycols[1][i]] for i in range(4)])])
    case('filter complexa', 'filter', [RM([[1.0]]), RM([[1.0, -0.5]]), cin([[1j, 1.0, 0.0]])],
         [cin([lfilter_ref([1.0], [1.0, -0.5], [1j, 1.0, 0.0])[0]])])
    case('filter com NaN na entrada: erro', 'filter', [SC(1.0), RM([[1.0, -0.5]]), RM([[1.0, NAN]])], throw='*')
    case('filter com a(1)=0: erro', 'filter', [SC(1.0), RM([[0.0, 1.0]]), RM([[1.0, 2.0]])], throw='*')
    case('filter com zi de tamanho errado: erro', 'filter',
         [SC(1.0), RM([[1.0, -0.5]]), RM([[1.0, 2.0]]), RM([[0.1, 0.2, 0.3]])], throw='*')

    # ---------------------------------------------------------- unwrap
    ph = [float(np.angle(np.exp(1j * 0.9 * k))) for k in range(30)]
    case('unwrap de fase em dente de serra', 'unwrap', [RM([ph])], [RM([np.unwrap(ph).tolist()])])
    case('unwrap por coluna', 'unwrap', [RM([[ph[i], ph[i] * 0.5] for i in range(10)])],
         [RM(np.unwrap(np.array([[ph[i], ph[i] * 0.5] for i in range(10)]), axis=0).tolist())])
    case('unwrap com cutoff 1', 'unwrap', [RM([ph]), SC(1.0)], [RM([np.unwrap(ph, discont=1.0).tolist()])])
    case('unwrap vetor coluna', 'unwrap', [RM([[v] for v in ph])], [RM([[v] for v in np.unwrap(ph).tolist()])])

    # ---------------------------------------------------------- janelas
    case('hamming(1)=1', 'hamming', [SC(1.0)], [RM([[1.0]])])
    case('hamming(0)=0x1', 'hamming', [SC(0.0)], [Mc(0, 1, [])])
    case('hamming(5) simetrica', 'hamming', [SC(5.0)], [RM(np.hamming(5).reshape(-1, 1).tolist())])
    case("hamming(8,'periodic')", 'hamming', [SC(8.0), TX('periodic')],
         [RM(np.hamming(9)[:-1].reshape(-1, 1).tolist())])
    case('hann(1)=1', 'hann', [SC(1.0)], [RM([[1.0]])])
    case('hann(6) simetrica (extremos nulos)', 'hann', [SC(6.0)], [RM(np.hanning(6).reshape(-1, 1).tolist())])
    case("hann(7,'periodic')", 'hann', [SC(7.0), TX('periodic')], [RM(np.hanning(8)[:-1].reshape(-1, 1).tolist())])
    case('blackman(6) simetrica', 'blackman', [SC(6.0)], [RM(np.blackman(6).reshape(-1, 1).tolist())])
    case("blackman(9,'symmetric')", 'blackman', [SC(9.0), TX('symmetric')], [RM(np.blackman(9).reshape(-1, 1).tolist())])
    case("blackman(9,'periodic')", 'blackman', [SC(9.0), TX('periodic')], [RM(np.blackman(10)[:-1].reshape(-1, 1).tolist())])

    # ---------------------------------------------------------- std / var
    x4 = [1.0, 2.0, 3.0, 4.0]
    case('std([1 2 3 4]) amostral', 'std', [RM([x4])], [SC(float(np.std(x4, ddof=1)))])
    case('std(x,1) populacional', 'std', [RM([x4]), SC(1.0)], [SC(float(np.std(x4, ddof=0)))])
    case('var(x,[]) = var(x,0)', 'var', [RM([x4]), Mc(0, 0, [])], [SC(float(np.var(x4, ddof=1)))])
    A32s = [[1.0, 2.0], [3.0, 5.0], [4.0, 9.0]]
    case('var matriz por coluna (dim 1)', 'var', [RM(A32s)], [RM([np.var(np.array(A32s), axis=0, ddof=1).tolist()])])
    case('var matriz dim 2 (w=0)', 'var', [RM(A32s), SC(0.0), SC(2.0)],
         [RM(np.var(np.array(A32s), axis=1, ddof=1).reshape(-1, 1).tolist())])
    case('std w=1 dim 2', 'std', [RM([[1.0, 2.0], [3.0, 5.0]]), SC(1.0), SC(2.0)],
         [RM([[float(np.std([1.0, 2.0], ddof=0))], [float(np.std([3.0, 5.0], ddof=0))]])])
    case('std de escalar = 0', 'std', [SC(5.0)], [SC(0.0)])
    case('std([]) = NaN', 'std', [Mc(0, 0, [])], [SC(NAN)])
    case('std com NaN propaga', 'std', [RM([[1.0, NAN, 3.0]])], [SC(NAN)])
    cx = [1 + 1j, 2 - 1j]
    case('std complexo: |x-media|^2, real', 'std', [cin([cx])], [SC(float(np.std(cx, ddof=1)))])
    case('[v,m]=var([1 2 3 4])', 'var', [RM([x4])], [SC(float(np.var(x4, ddof=1))), SC(2.5)])
    case('[s,m]=std complexo: media complexa', 'std', [cin([cx])], [SC(float(np.std(cx, ddof=1))), CS(1.5, 0.0)])
    case('var logico', 'var', [RM([[1.0, 0.0, 1.0, 1.0]], logical=True)], [SC(float(np.var([1, 0, 1, 1], ddof=1)))])

    # ---------------------------------------------------------- median / mode
    case('median([3 1 2]) = 2', 'median', [RM([[3.0, 1.0, 2.0]])], [SC(2.0)])
    case('median([4 1 3 2]) par = 2.5', 'median', [RM([[4.0, 1.0, 3.0, 2.0]])], [SC(2.5)])
    case('median matriz por coluna', 'median', [RM(A32s)], [RM([np.median(np.array(A32s), axis=0).tolist()])])
    case('median(A,2) por linha', 'median', [RM(A32s), SC(2.0)],
         [RM(np.median(np.array(A32s), axis=1).reshape(-1, 1).tolist())])
    case('median com NaN propaga', 'median', [RM([[1.0, NAN, 3.0]])], [SC(NAN)])
    case('median([]) = NaN', 'median', [Mc(0, 0, [])], [SC(NAN)])
    case('median com Inf', 'median', [RM([[1.0, INF, 2.0]])], [SC(2.0)])
    case('median escalar', 'median', [SC(7.0)], [SC(7.0)])
    case('median(zeros(0,3)) = NaN 1x3', 'median', [Mc(0, 3, [])], [RM([[NAN, NAN, NAN]])])
    case('mode([1 2 2 3 3]) = 2 (menor dos mais frequentes)', 'mode', [RM([[1.0, 2.0, 2.0, 3.0, 3.0]])],
         [SC(2.0)])
    case('[m,f]=mode([1 2 2 3 3])', 'mode', [RM([[1.0, 2.0, 2.0, 3.0, 3.0]])], [SC(2.0), SC(2.0)])
    case('mode empate: menor valor', 'mode', [RM([[3.0, 1.0, 3.0, 1.0]])], [SC(1.0)])
    case('mode por coluna', 'mode', [RM([[1.0, 2.0], [1.0, 3.0], [2.0, 3.0]])],
         [RM([[1.0, 3.0]])])
    case('[m,f]=mode por coluna', 'mode', [RM([[1.0, 2.0], [1.0, 3.0], [2.0, 3.0]])],
         [RM([[1.0, 3.0]]), RM([[2.0, 2.0]])])
    case('mode ignora NaN', 'mode', [RM([[NAN, 1.0, 1.0]])], [SC(1.0), SC(2.0)])
    case('mode([]) = NaN com f=0', 'mode', [Mc(0, 0, [])], [SC(NAN), SC(0.0)])
    case('mode so NaN: NaN com f=0', 'mode', [RM([[NAN, NAN]])], [SC(NAN), SC(0.0)])
    case('mode escalar', 'mode', [SC(5.0)], [SC(5.0), SC(1.0)])
    case('[m,f]=mode([1 2 3]) todos com freq 1', 'mode', [RM([[1.0, 2.0, 3.0]])], [SC(1.0), SC(1.0)])

    # ---------------------------------------------------------- trapz / cumtrapz / diff
    case('trapz([1 2 3]) = 4', 'trapz', [RM([[1.0, 2.0, 3.0]])], [SC(4.0)])
    case('trapz(x,y)', 'trapz', [RM([[0.0, 1.0, 3.0]]), RM([[0.0, 1.0, 1.0]])], [SC(2.5)])
    case('trapz matriz por coluna', 'trapz', [RM(M32)], [RM([[6.0, 8.0]])])
    case('trapz(y,2) por linha', 'trapz', [RM(M23), SC(2.0)],
         [RM([[float(np.trapezoid([1.0, 2.0, 3.0]))], [float(np.trapezoid([4.0, 5.0, 6.0]))]])])
    case('trapz complexo', 'trapz', [cin([[1j, 1.0, 2j]])], [CS(1.0, 1.5)])
    case('trapz de um ponto = 0', 'trapz', [RM([[5.0]])], [SC(0.0)])
    case('trapz([]) = 0', 'trapz', [Mc(0, 0, [])], [SC(0.0)])
    case('cumtrapz([1 2 3])', 'cumtrapz', [RM([[1.0, 2.0, 3.0]])], [RM([[0.0, 1.5, 4.0]])])
    case('cumtrapz(x,y)', 'cumtrapz', [RM([[0.0, 1.0, 3.0]]), RM([[0.0, 1.0, 1.0]])], [RM([[0.0, 0.5, 2.5]])])
    case('cumtrapz matriz por coluna', 'cumtrapz', [RM(M32)], [RM([[0.0, 0.0], [2.0, 3.0], [6.0, 8.0]])])
    case('cumtrapz um ponto', 'cumtrapz', [RM([[5.0]])], [RM([[0.0]])])
    case('cumtrapz complexo', 'cumtrapz', [cin([[1j, 1.0, 2j]])], [CM([[0.0, 0.5, 1.0]], [[0.0, 0.5, 1.5]])])
    case('diff([1 4 9 16]) = [3 5 7]', 'diff', [RM([[1.0, 4.0, 9.0, 16.0]])], [RM([[3.0, 5.0, 7.0]])])
    case('diff(x,2) = [2 2]', 'diff', [RM([[1.0, 4.0, 9.0, 16.0]]), SC(2.0)], [RM([[2.0, 2.0]])])
    case('diff(x,3) = [0]', 'diff', [RM([[1.0, 4.0, 9.0, 16.0]]), SC(3.0)], [RM([[0.0]])])
    case('diff(x,4) esgotado: 0x0 (regra documentada)', 'diff', [RM([[1.0, 4.0, 9.0, 16.0]]), SC(4.0)], [Mc(0, 0, [])])
    case('diff matriz por coluna', 'diff', [RM(M32)], [RM([[2.0, 2.0], [2.0, 2.0]])])
    case('diff(A,1,2) por linha', 'diff', [RM(M23), SC(1.0), SC(2.0)], [RM([[1.0, 1.0], [1.0, 1.0]])])
    case('diff(x,1,2) vetor com dim 2', 'diff', [RM([[1.0, 4.0, 9.0]]), SC(1.0), SC(2.0)], [RM([[3.0, 5.0]])])
    case('diff complexo', 'diff', [cin([[1j, 1.0 + 2j]])], [CS(1.0, 1.0)])
    case('diff(5) = 0x0', 'diff', [SC(5.0)], [Mc(0, 0, [])])
    case('diff dim 3: erro', 'diff', [RM(M23), SC(1.0), SC(3.0)], throw='*')

    # ---------------------------------------------------------- interp1
    xk = [0.0, 1.0, 2.0, 3.0]
    yk = [0.0, 1.0, 8.0, 27.0]
    case('interp1 linear nos nos', 'interp1', [RM([xk]), RM([yk]), RM([xk])], [RM([yk])])
    case('interp1 linear entre nos', 'interp1', [RM([xk]), RM([yk]), RM([[0.5, 1.5, 2.5]])],
         [RM([[0.5, 4.5, 17.5]])])
    case('interp1 linear fora = NaN', 'interp1', [RM([xk]), RM([yk]), RM([[-1.0, 4.0]])], [RM([[NAN, NAN]])])
    case("interp1 'extrap' linear", 'interp1', [RM([xk]), RM([yk]), RM([[-1.0, 4.0]]), TX('linear'), TX('extrap')],
         [RM([[-1.0, 46.0]])])
    case("interp1 'nearest' (empate para o ponto de cima)", 'interp1',
         [RM([xk]), RM([yk]), RM([[0.5, 1.4, 2.6]]), TX('nearest')], [RM([[1.0, 1.0, 27.0]])])
    case("interp1 'nearest' fora = NaN", 'interp1', [RM([xk]), RM([yk]), RM([[-3.0]]), TX('nearest')], [RM([[NAN]])])
    case("interp1 'nearest' extrap", 'interp1', [RM([xk]), RM([yk]), RM([[-3.0]]), TX('nearest'), TX('extrap')],
         [RM([[0.0]])])
    case("interp1 'previous'", 'interp1', [RM([xk]), RM([yk]), RM([[0.5, 1.9]]), TX('previous')], [RM([[0.0, 1.0]])])
    case("interp1 'next'", 'interp1', [RM([xk]), RM([yk]), RM([[0.5, 1.1, 2.2]]), TX('next')], [RM([[1.0, 8.0, 27.0]])])
    case("interp1 'spline' nos nos (cubica exata)", 'interp1', [RM([xk]), RM([yk]), RM([xk]), TX('spline')],
         [RM([yk])])
    case("interp1 'spline' entre nos", 'interp1', [RM([xk]), RM([yk]), SC(1.5), TX('spline')], [SC(3.375)])
    xs6 = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0]
    ys6 = [0.0, 1.0, 0.0, 1.0, 0.0, 1.0]
    xq6 = [0.5, 1.5, 2.7, 4.2]
    case("interp1 'spline' not-a-knot geral", 'interp1', [RM([xs6]), RM([ys6]), RM([xq6]), TX('spline')],
         [RM([[spline_nak_ref(xs6, ys6, v) for v in xq6]])], tol=1e-12)
    case("interp1 'spline' 'extrap' (polinomio extremo)", 'interp1',
         [RM([xs6]), RM([ys6]), RM([[-0.5, 5.5]]), TX('spline'), TX('extrap')],
         [RM([[spline_nak_ref(xs6, ys6, -0.5), spline_nak_ref(xs6, ys6, 5.5)]])], tol=1e-12)
    case("interp1 'spline' fora sem extrap = NaN", 'interp1', [RM([xs6]), RM([ys6]), SC(6.0), TX('spline')],
         [SC(NAN)])
    case('interp1 valor de extrapolacao 0', 'interp1', [RM([xk]), RM([yk]), RM([[-1.0, 0.5, 5.0]]), TX('linear'), SC(0.0)],
         [RM([[0.0, 0.5, 0.0]])])
    case('interp1 x desordenado', 'interp1', [RM([[2.0, 0.0, 3.0, 1.0]]), RM([[4.0, 0.0, 27.0, 1.0]]), SC(1.5)],
         [SC(2.5)])
    case('interp1 x duplicado: erro', 'interp1', [RM([[0.0, 1.0, 1.0]]), RM([[0.0, 1.0, 2.0]]), SC(0.5)], throw='*')
    case('interp1(y,xi) com x=1:n', 'interp1', [RM([[10.0, 20.0, 30.0]]), RM([[1.5, 2.5]])], [RM([[15.0, 25.0]])])
    case('interp1 xi matriz preserva forma', 'interp1',
         [RM([[0.0, 1.0, 2.0]]), RM([[0.0, 10.0, 20.0]]), RM([[0.5, 1.5], [0.25, 2.0]])],
         [RM([[5.0, 15.0], [2.5, 20.0]])])
    case('interp1 Y matriz por coluna', 'interp1',
         [RM([[0.0, 1.0, 2.0]]), RM([[0.0, 10.0], [1.0, 11.0], [4.0, 14.0]]), RM([[0.5, 1.5]])],
         [RM([[0.5, 10.5], [2.5, 12.5]])])
    case('interp1 complexo: badArgument', 'interp1', [RM([xk]), cin([[0.0, 1j, 2.0, 3.0]]), SC(1.0)], throw='*')
    case("interp1 'pchip' nao suportado: erro", 'interp1', [RM([xk]), RM([yk]), SC(1.5), TX('pchip')], throw='*')

    # ---------------------------------------------------------- logspace / meshgrid
    case('logspace(0,2,3)', 'logspace', [SC(0.0), SC(2.0), SC(3.0)], [RM([[1.0, 10.0, 100.0]])])
    case('logspace(0,1) padrao n=50', 'logspace', [SC(0.0), SC(1.0)], [RM([np.logspace(0, 1, 50).tolist()])])
    case('logspace(1,1,1) = 10', 'logspace', [SC(1.0), SC(1.0), SC(1.0)], [RM([[10.0]])])
    case('logspace(0,1,0) = 1x0', 'logspace', [SC(0.0), SC(1.0), SC(0.0)], [Mc(1, 0, [])])
    case('logspace(0,3,1) = 10^b', 'logspace', [SC(0.0), SC(3.0), SC(1.0)], [RM([[1000.0]])])
    case('logspace(0,1,2.7) n truncado para 2', 'logspace', [SC(0.0), SC(1.0), SC(2.7)], [RM([[1.0, 10.0]])])
    case('logspace(-2,2,5)', 'logspace', [SC(-2.0), SC(2.0), SC(5.0)], [RM([np.logspace(-2, 2, 5).tolist()])])
    X3, Y2 = np.meshgrid(np.array([1.0, 2.0, 3.0]), np.array([1.0, 2.0]))
    case('[X,Y]=meshgrid(1:3,1:2)', 'meshgrid', [RM([[1.0, 2.0, 3.0]]), RM([[1.0, 2.0]])],
         [RM(X3.tolist()), RM(Y2.tolist())], tol=0)
    XX, XY = np.meshgrid(np.array([1.0, 2.0, 3.0]), np.array([1.0, 2.0, 3.0]))
    case('meshgrid(x) com um argumento', 'meshgrid', [RM([[1.0, 2.0, 3.0]])], [RM(XX.tolist()), RM(XY.tolist())], tol=0)
    XC, YC = np.meshgrid(np.array([1.0, 2.0, 3.0]), np.array([4.0, 5.0]))
    case('meshgrid com entradas coluna (x(:))', 'meshgrid', [RM([[1.0], [2.0], [3.0]]), RM([[4.0], [5.0]])],
         [RM(XC.tolist()), RM(YC.tolist())], tol=0)
    case('meshgrid complexo: erro', 'meshgrid', [cin([[1j, 2.0]]), RM([[1.0]])], throw='*')


# ---------------------------------------------------------------- montagem
def build():
    add_real_elementary()
    add_complex_elementary()
    add_misc_elementary()
    add_array_cases()
    add_env_cases()
    add_linalg_cases()
    add_linalg_cases_2()
    add_signal_cases_1()
    add_signal_cases_2()

    ids = [c['id'] for c in CASES]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    assert not dup, dup[:10]
    unknown = set(SKIPS) - set(ids)
    assert not unknown, f'SKIPS com id inexistente: {sorted(unknown)}'
    for c in CASES:
        if c['id'] in SKIPS:
            c['skip'] = SKIPS[c['id']]

    doc = {
        'gerado_por': 'scripts/build-numpy-refs.py',
        'versoes': {'numpy': np.__version__, 'mpmath': mp.__version__},
        'tolerancia': {'relativa': TOL, 'escala': 'max(1, |esperado|)', 'casos_exatos': 'tol 0'},
        'casos': CASES,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1, allow_nan=False)
        fh.write('\n')
    print(f'{len(CASES)} casos -> {OS_REL(OUT)}')


def OS_REL(p):
    return os.path.relpath(p, os.path.join(HERE, '..'))


if __name__ == '__main__':
    build()
