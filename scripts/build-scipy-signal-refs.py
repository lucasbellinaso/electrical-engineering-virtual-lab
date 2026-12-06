#!/usr/bin/env python3
"""Gera tests/fixtures/signal-scipy-refs.json: referências do scipy.signal para butter, filtfilt, lfilter_zi e lfilter com zi.

Ferramenta de desenvolvimento (o site não depende de Python); numpy e scipy são instalados fora do repositório.
Os valores são gravados com repr (precisão total) junto com as versões usadas. Não há Octave neste fluxo: os casos
equivalentes para o Octave estão em tests/script-studio/octave/cases.mjs (ids p2-butter-*, p2-filtfilt-*, a gerar com
node scripts/build-octave-refs.mjs --only-missing).
Convenção: butter(n, Wn) do scipy com Wn normalizado por Nyquist (fs=2), igual ao MATLAB/Octave.
filtfilt com padtype='odd' e padlen = 3*(max(len(a), len(b)) - 1) (convenção do MATLAB; o padrão do scipy é 3*max(...)).
Uso: python3 scripts/build-scipy-signal-refs.py
"""
import json
import os

import numpy as np
import scipy
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'tests', 'fixtures', 'signal-scipy-refs.json'))

butter = []


def add(n, wn, typ, analog=False):
    b, a = signal.butter(n, wn, btype=typ, analog=analog, output='ba')
    z, p, k = signal.butter(n, wn, btype=typ, analog=analog, output='zpk')
    butter.append(dict(n=n, Wn=wn, type=typ, analog=analog, b=[float(v) for v in b], a=[float(v) for v in a],
                       k=float(k), pabs=sorted(float(v) for v in np.abs(p))))


for n in (1, 2, 3, 4, 5, 8):
    for w in (0.05, 0.2, 0.5, 0.9):
        add(n, w, 'low')
        add(n, w, 'high')
for n in (1, 2, 3, 4, 6):
    for w in ([0.1, 0.3], [0.4, 0.6], [0.05, 0.95]):
        add(n, w, 'bandpass')
        add(n, w, 'stop')
for n in (1, 2, 4, 6):
    add(n, 1000.0, 'low', True)
    add(n, float(2 * np.pi * 50), 'high', True)
    add(n, [100.0, 400.0], 'bandpass', True)
    add(n, [100.0, 400.0], 'stop', True)

rng = np.random.default_rng(1)
ff = []


def addff(b, a, x):
    pl = 3 * (max(len(a), len(b)) - 1)
    ff.append(dict(b=[float(v) for v in b], a=[float(v) for v in a], x=[float(v) for v in x],
                   y=[float(v) for v in signal.filtfilt(b, a, x, padtype='odd', padlen=pl)],
                   zi=[float(v) for v in signal.lfilter_zi(b, a)]))


for (n, w, typ) in [(2, 0.2, 'low'), (4, 0.1, 'low'), (3, 0.3, 'high'), (2, [0.1, 0.4], 'bandpass'), (1, 0.5, 'low'), (5, 0.05, 'low')]:
    b, a = signal.butter(n, w, btype=typ)
    addff(b, a, np.cumsum(rng.standard_normal(60)) + np.sin(np.arange(60) / 3))
x = np.sin(np.arange(30) / 2.0)
addff([0.2, 0.3, 0.5], [1.0], x)
addff([0.5, 0.2], [1, -0.6, 0.2], x)

b, a = signal.butter(3, 0.25)
x = rng.standard_normal(20)
zi = rng.standard_normal(3)
y, zf = signal.lfilter(b, a, x, zi=zi)
lf = dict(b=list(map(float, b)), a=list(map(float, a)), x=list(map(float, x)), zi=list(map(float, zi)),
          y=list(map(float, y)), zf=list(map(float, zf)))

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(dict(scipy=scipy.__version__, numpy=np.__version__, butter=butter, filtfilt=ff, lfilter=lf), f)
    f.write('\n')
print(f'{len(butter)} butter, {len(ff)} filtfilt')
