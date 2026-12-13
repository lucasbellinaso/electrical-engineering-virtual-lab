#!/usr/bin/env python3
"""Compare same-grid FastSim and OpenModelica CSVs; skip duplicate event rows."""
import csv, math, sys
from pathlib import Path
p=Path(sys.argv[1] if len(sys.argv)>1 else '.')
with (p/'result.csv').open() as f:
    rows=list(csv.DictReader(f))
ref={round(float(r['time']),9): r for r in rows}
windows=[(0,1),(.55,.65),(.8,1)]
metrics={win:{n:[0.,0.,0] for n in ('ia','ib','ic','torque','wm')} for win in windows}
with (p/'fastsim.csv').open() as f:
 for r in csv.DictReader(f):
  t=float(r['time']); q=ref.get(round(t,9))
  if q is None: raise RuntimeError(f'missing reference time {t}')
  for lo,hi in windows:
   if lo <= t <= hi:
    for n in ('ia','ib','ic','torque','wm'):
     diff=float(r[n])-float(q[n]); acc=metrics[(lo,hi)][n]
     acc[0]+=diff*diff; acc[1]=max(acc[1],abs(diff));acc[2]+=1
for win, group in metrics.items():
 print('window',win)
 for n,(sq,peak,count) in group.items(): print(f'  {n}: RMS={math.sqrt(sq/count):.8g} max={peak:.8g} n={count}')
