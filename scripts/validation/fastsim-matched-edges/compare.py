"""Evaluate both sides of recorded gate edges in the matched motor experiment."""
import bisect,csv,json,math,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[3]
run=subprocess.run(['python3',str(root/'scripts/validation/fastsim-threephase-matched/compare.py'),'0.05'],cwd=root,text=True,capture_output=True,check=True,timeout=120)
start=run.stdout.rfind('{\n  "step_us"')
if start<0:raise RuntimeError('missing matched experiment result')
result=json.loads(run.stdout[start:]);work=Path(result['workdir'])
g=json.loads((work/'fast-gates.json').read_text())
with (work/'fast-samples.csv').open() as f:fast={round(float(row['time']),12):row for row in csv.DictReader(f)}
with (work/'TriMotor_res.csv').open() as f:ref={round(float(row['time']),12):row for row in csv.DictReader(f)}
if set(g)!={s+p for s in 'HL' for p in 'abc'}:raise RuntimeError('missing gate traces')
all_edges=[(t,gate) for gate,trace in g.items() for t in trace['time'][1:]]
if len(all_edges)!=600:raise RuntimeError(f'expected 600 transitions, got {len(all_edges)}')
report={}
for offset in (50e-9,100e-9):
 errors={'v_before':[],'v_after':[],'i_before':[],'i_after':[],'voltage_jump':[]};checks=0
 for t,gate in all_edges:
  phase=gate[1];before=round(t-offset,12);after=round(t+offset,12)
  if before not in fast or after not in fast or before not in ref or after not in ref:raise RuntimeError(f'missing grid sample {gate} {t}')
  for side,ts in [('before',before),('after',after)]:
   # Verify all six commanded states, including dead time, at each measurement.
   for name,trace in g.items():
    idx=bisect.bisect_right(trace['time'],ts+1e-14)-1
    if idx<0 or int(float(ref[ts][name]))!=trace['state'][idx]:raise RuntimeError(f'gate mismatch {name} {ts}')
    checks+=1
   for signal in ('v','i'):
    error=float(fast[ts][signal+phase])-float(ref[ts][signal+phase])
    if not math.isfinite(error):raise RuntimeError('nonfinite')
    errors[signal+'_'+side].append((error,t,gate))
  jump=(float(fast[after]['v'+phase])-float(fast[before]['v'+phase]))-(float(ref[after]['v'+phase])-float(ref[before]['v'+phase]))
  errors['voltage_jump'].append((jump,t,gate))
 summary={}
 for name,values in errors.items():
  worst=max(values,key=lambda x:abs(x[0]));mx=abs(worst[0]);limit=.03 if name.startswith('i_') else .1 if name!='voltage_jump' else .2
  if mx>limit:raise AssertionError(f'{name} exceeds {limit}: {worst}')
  summary[name]={'max_abs':mx,'rms':math.sqrt(sum(v[0]**2 for v in values)/len(values)),'gate':worst[2],'edge_s':worst[1]}
 report[str(round(offset*1e9))+'ns']={'edges':len(all_edges),'gate_state_checks':checks,'errors':summary}
print(json.dumps({'step_us':0.05,'workdir':str(work),'offsets':report},indent=2))
