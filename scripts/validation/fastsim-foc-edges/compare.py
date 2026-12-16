"""Compare recorded gate timings and explain large sampled voltage differences."""
import bisect,csv,json,math,sys
from pathlib import Path
if len(sys.argv)!=9:raise SystemExit('usage: compare.py fast.csv fast.gates.json ref.csv ref-gates.csv previous-fast.csv previous-ref.csv ref-controls.csv previous-ref-controls.csv')
fast_path,gate_path,ref_path,ref_gate_path,previous_fast,previous_ref,controls,previous_controls=map(Path,sys.argv[1:])
for a,b in ((fast_path,previous_fast),(ref_path,previous_ref),(controls,previous_controls)):
 if a.read_bytes()!=b.read_bytes():raise RuntimeError(f'gate instrumentation changed the prior trajectory: {a} {b}')
with fast_path.open() as f:fast=list(csv.DictReader(f))
with ref_path.open() as f:ref=list(csv.reader(f))
with gate_path.open() as f:raw=json.load(f)
with ref_gate_path.open() as f:rows=list(csv.reader(f))
if len(fast)!=2001 or len(ref)!=2000 or set(raw)!={f'Q{i}' for i in range(1,7)}:raise RuntimeError('missing samples or gates')
ref_gates={f'Q{i}':[] for i in range(1,7)}
for row in rows:
 t,idx,value=float(row[0]),int(float(row[1])),int(float(row[2]))
 if idx not in range(1,7) or value not in (0,1) or not math.isfinite(t):raise RuntimeError('invalid reference gate')
 ref_gates[f'Q{idx}'].append((t,value))
errors=[];by_gate={}
for name,trace in raw.items():
 times=trace['time']; states=trace['state']; r=ref_gates[name]
 if len(times)!=len(states) or not r or abs(r[0][0]-.6)>1e-12:raise RuntimeError(f'bad trace {name}')
 if any(times[i]>=times[i+1] for i in range(len(times)-1)) or any(r[i][0]>=r[i+1][0] for i in range(len(r)-1)):raise RuntimeError(f'unsorted trace {name}')
 initial=states[bisect.bisect_right(times,.6+1e-13)-1]
 if initial!=r[0][1]:raise RuntimeError(f'initial gate differs: {name}')
 fe=[(t,v) for t,v in zip(times,states) if .6+1e-12<t<.602-1e-12]; se=[(t,v) for t,v in r[1:] if t<.602-1e-12]
 if len(fe)!=len(se) or len(fe)!=40:raise RuntimeError(f'edge count {name}: {len(fe)} {len(se)}')
 ds=[]
 for a,b in zip(fe,se):
  if a[1]!=b[1]:raise RuntimeError(f'edge polarity mismatch: {name}')
  d=(a[0]-b[0])*1e9;ds.append(d);errors.append(d)
 by_gate[name]={'edges':len(ds),'max_abs_ns':max(map(abs,ds)),'rms_ns':math.sqrt(sum(x*x for x in ds)/len(ds))}
large=[]
for i,row in enumerate(ref):
 t=float(row[0]);tfast=float(fast[i]['time']);
 if abs(t-(.6+i*1e-6))>1e-10 or abs(t-tfast)>1e-10:raise RuntimeError(f'time mismatch {i}')
 vf=float(fast[i]['vab']);vr=float(row[5]);
 if not(math.isfinite(vf) and math.isfinite(vr)):raise RuntimeError('nonfinite voltage')
 if abs(vf-vr)<=100:continue
 unequal=[];states={}
 for name,trace in raw.items():
  j=bisect.bisect_right(trace['time'],t+1e-13)-1; r=ref_gates[name]
  k=bisect.bisect_right([z[0] for z in r],t+1e-13)-1
  if j<0 or k<0:raise RuntimeError('missing gate state')
  fv,sv=trace['state'][j],r[k][1];states[name]=[fv,sv]
  if fv!=sv:unequal.append(name)
 large.append({'time_s':t,'fast_vab':vf,'reference_vab':vr,'different_gates':unequal,
  'fast_ia':float(fast[i]['ia']),'reference_ia':float(row[2]),'states':states})
print(json.dumps({'window_s':[.6,.602],'voltage_grid_us':1,'scilab_gate_grid_us':.25,'matched_transitions':len(errors),'gate_timing_max_abs_ns':max(map(abs,errors)),'gate_timing_rms_ns':math.sqrt(sum(x*x for x in errors)/len(errors)),'gates':by_gate,'large_voltage_threshold_V':100,'large_voltage_samples':len(large),'large_with_different_gate_states':sum(bool(x['different_gates']) for x in large),'large_with_same_gate_states':sum(not x['different_gates'] for x in large),'large':large},indent=2))
