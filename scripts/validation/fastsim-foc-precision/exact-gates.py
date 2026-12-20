"""Compare accepted-substep one-sided values with Modelica event rows."""
import bisect,csv,json,math,sys
from pathlib import Path
if len(sys.argv)!=4: raise SystemExit('usage: exact-gates.py observed.csv baseline.csv modelica-workdir')
p,baseline,root=map(Path,sys.argv[1:])
if p.read_bytes()!=baseline.read_bytes() or Path(str(p)+'.gates.json').read_bytes()!=Path(str(baseline)+'.gates.json').read_bytes():raise RuntimeError('observer changed waveform or gates')
segments=json.loads(Path(str(p)+'.segments.json').read_text());gates=json.loads(Path(str(p)+'.gates.json').read_text());window=.6
sensors={n:s['out'] for s in segments[0]['sensors'] for r in segments[0]['records'] if r['sig']==s['sig'] for n in r['names']}
rows={}
with (root/'Aligned_res.csv').open() as f:
 for row in csv.DictReader(f):rows.setdefault(round(float(row['time']),12),[]).append(row)
fields=('Ha','La','Hb','Lb','Hc','Lc');result=[]
for a,b in zip(segments,segments[1:]):
 t=a['end']
 if abs(t-b['start'])>2e-14 or a['switches']==b['switches']:continue
 before=[];after=[]
 for n in range(1,7):
  tr=gates[f'Q{n}'];k=bisect.bisect_left(tr['time'],t-2e-14);m=bisect.bisect_right(tr['time'],t+2e-14)-1
  if k==0 or m<0:raise RuntimeError('missing gate state')
  before.append(tr['state'][k-1]);after.append(tr['state'][m])
 rr=rows.get(round(t-window,12),[])
 left=[z for z in rr if [int(float(z[k])) for k in fields]==before];right=[z for z in rr if [int(float(z[k])) for k in fields]==after]
 if not left or not right:raise RuntimeError(f'missing matching Modelica event at {t}')
 errors={}
 for side,fast,ref in [('before',a['v1'],left[0]),('after',b['v0'],right[-1])]:
  errors[side]={}
  for fk,rk in [('VM1','vab'),('AM1','ia'),('AM2','ib'),('AM3','ic')]:
   value=fast[sensors[fk]]-float(ref[rk])
   if not math.isfinite(value):raise RuntimeError('nonfinite comparison')
   errors[side][fk]=value
 result.append({'time_s':t,'errors':errors})
if len(result)!=240:raise RuntimeError(f'expected 240 gate events, got {len(result)}')
summary={}
for side in ('before','after'):
 summary[side]={}
 for sig in ('VM1','AM1','AM2','AM3'):
  worst=max(result,key=lambda x:abs(x['errors'][side][sig]));summary[side][sig]={'max_abs':abs(worst['errors'][side][sig]),'at_s':worst['time_s']}
print(json.dumps({'window_s':[.6,.602],'matched_events':len(result),'matched_gate_states':6*2*len(result),'summary':summary},indent=2))
