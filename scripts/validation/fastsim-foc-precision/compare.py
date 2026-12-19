"""Compare three 2 ms windows and verify instrumentation against control samples."""
import csv,json,math,sys
from pathlib import Path
if len(sys.argv)!=6: raise SystemExit('usage: compare.py LOG_DIR scilab-wave.csv scilab-controls.csv original-controls.csv fast-controls.csv')
logs,wave_path,controls_path,original_path,fast_controls_path=map(Path,sys.argv[1:])
def rows(path):
 with path.open() as f: return list(csv.reader(f))
wave,controls,original=map(rows,[wave_path,controls_path,original_path])
fast_controls=rows(fast_controls_path)
if len(wave)!=6000 or len(controls)!=9021 or len(original)!=10001: raise ValueError('unexpected Scilab sample count')
for j,row in enumerate(controls):
 if len(row)!=5 or not all(math.isfinite(float(x)) for x in row) or abs(float(row[0])-j*1e-4)>1e-10 or any(abs(float(a)-float(b))>1e-10 for a,b in zip(row,original[j])): raise ValueError(f'Scilab instrumentation changed control sample {j}')
result=[]
for window in (0.1,0.6,0.9):
 for step in (1,0.5):
  s=(logs/f'omc-{window}-{step:g}.log').read_text(); i=s.rfind('{\n  "speed_all_samples"')
  if i<0: raise ValueError('missing replay result')
  d=json.loads(s[i:]); work=Path(d['workdir'])
  with (work/'fast.csv').open() as f: fast=list(csv.DictReader(f))
  with (work/'Aligned_res.csv').open() as f: ref={round(float(z['time']),12):z for z in csv.DictReader(f)}
  gates=json.loads((work/'fast.csv.gates.json').read_text())
  edges=sorted(t-window for tr in gates.values() for t in tr['time'] if window+1e-12<t<window+.002-1e-12)
  near={'before':set(),'after':set()}
  for edge in edges:
   x=edge/1e-6
   for side,j in [('before',math.floor(x+1e-12)),('after',math.ceil(x-1e-12))]:
    t=j*1e-6
    if 0<=j<2001 and abs(t-edge)>1e-10 and not any(abs(t-e)<1e-10 for e in edges): near[side].add(j)
  near_result={}
  for side,js in near.items():
   pairs=[]
   for j in js:
    v=ref[round(j*1e-6,12)]; z=fast[j]
    pairs.append((max(abs(float(z[x])-float(v[x])) for x in ('ia','ib','ic')),abs(float(z['vab'])-float(v['vab'])),j))
   im=max(pairs,key=lambda x:x[0]); vm=max(pairs,key=lambda x:x[1])
   near_result[side]={'samples':len(pairs),'current_max_A':im[0],'voltage_max_V':vm[1],'voltage_max_at_s':window+vm[2]*1e-6}
  item={'window_s':window,'fast_step_us':step,'gate_edges':len(edges),'openmodelica':d['metrics'],'adjacent_grid':near_result}
  if step==1:
   if len(fast_controls)!=10001: raise ValueError('unexpected FastSim control sample count')
   for j in range(20):
    actual=fast[j*100]; expected=fast_controls[round(window*10000)+j]
    if any(abs(float(actual[key])-float(expected[k]))>1e-10 for k,key in enumerate(('wm','ia','ib','ic'),1)): raise ValueError(f'FastSim instrumentation changed sample {window} {j}')
   block=wave[int((window==.6)*2000+(window==.9)*4000):][:2000]
   e={k:[] for k in ('ia','ib','ic','vab')}
   for j,row in enumerate(block):
    t=window+j*1e-6
    if len(row)!=6 or not all(math.isfinite(float(x)) for x in row) or abs(float(row[0])-t)>1e-10 or abs(float(fast[j]['time'])-t)>1e-10: raise ValueError('waveform time mismatch')
    for key,k in zip(e,(2,3,4,5)): e[key].append(float(fast[j][key])-float(row[k]))
   item['scilab']={k:{'max_abs':max(map(abs,v)),'rms':math.sqrt(sum(x*x for x in v)/len(v))} for k,v in e.items()}
   item['scilab']['current_three_phase_rms_A']=math.sqrt(sum(x*x for k in ('ia','ib','ic') for x in e[k])/6000)
   item['scilab']['voltage_samples_over_100V']=sum(abs(x)>100 for x in e['vab'])
  result.append(item)
tight=[]
for step in (1,0.5):
 p=logs/f'tight-{step:g}.log'
 if p.exists():
  s=p.read_text();i=s.rfind('{\n  "speed_all_samples"')
  if i<0: raise ValueError('missing tolerance refinement result')
  d=json.loads(s[i:]);tight.append({'fast_step_us':step,'tolerance':d['tolerance'],'metrics':d['metrics']})
print(json.dumps({'scilab_control_samples_verified':len(controls),'results':result,'tolerance_refinement':tight},indent=2))
