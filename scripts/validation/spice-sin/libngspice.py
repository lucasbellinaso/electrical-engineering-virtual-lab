#!/usr/bin/env python3
"""Run the checked-in netlists through libngspice; print actual nearby samples."""
import ctypes as c
import ctypes.util
from pathlib import Path

class Vector(c.Structure):
    _fields_ = [('name', c.c_char_p), ('type', c.c_int), ('flags', c.c_short),
                ('real', c.POINTER(c.c_double)), ('complex', c.c_void_p), ('length', c.c_int)]

library = ctypes.util.find_library('ngspice')
if not library:
    raise SystemExit('libngspice não encontrada')
lib = c.CDLL(library)
callback_type = c.CFUNCTYPE(c.c_int, c.c_char_p, c.c_int, c.c_void_p)
messages = []
@callback_type
def output(message, ident, user):
    messages.append(message.decode(errors='replace'))
    return 0
lib.ngSpice_Init.argtypes = [callback_type, callback_type, c.c_void_p, c.c_void_p, c.c_void_p, c.c_void_p, c.c_void_p]
lib.ngSpice_Init(output, output, None, None, None, None, None)
lib.ngSpice_Circ.argtypes = [c.POINTER(c.c_char_p)]
lib.ngSpice_Command.argtypes = [c.c_char_p]
lib.ngGet_Vec_Info.argtypes = [c.c_char_p]
lib.ngGet_Vec_Info.restype = c.POINTER(Vector)
print(next((m for m in messages if 'ngspice-' in m), 'versão não identificada'))
for path in sorted(Path(__file__).parent.glob('*.cir')):
    lines = [line.encode() for line in path.read_text().splitlines()]
    deck = (c.c_char_p * (len(lines) + 1))(*lines, None)
    if lib.ngSpice_Circ(deck) or lib.ngSpice_Command(b'run'):
        raise RuntimeError(f'Falha: {path}: {messages[-10:]}')
    vectors = []
    for name in (b'time', b'v(n0)', b'v(n90)', b'v(nm90)'):
        ptr = lib.ngGet_Vec_Info(name)
        if not ptr or not ptr.contents.real:
            raise RuntimeError(f'Vetor ausente: {name!r}; {messages[-10:]}')
        vec = ptr.contents
        vectors.append([vec.real[i] for i in range(vec.length)])
    times = vectors[0]
    print(path.name)
    delay = 0.1 if '100m' in path.name else 0
    targets = [0, 0.0999, 0.1, 0.1001] if delay else [0, 0.0001]
    for target in targets:
        i = min(range(len(times)), key=lambda j: abs(times[j] - target))
        print('  alvo=%.7g t=%.12g v0=%+.9g v90=%+.9g v-90=%+.9g' %
              (target, times[i], *(v[i] for v in vectors[1:])))
    lib.ngSpice_Command(b'destroy all')
