"""One half-bridge: FastSim device network vs independent OpenModelica DAE.
Pass criteria fixed: <=1e-4 A and <=1e-3 V at grid samples and both sides of gates.
"""
import csv,json,math,subprocess,tempfile,sys
from pathlib import Path
root=Path(__file__).resolve().parents[3];source=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(prefix='eevl-halfbridge-'));prefix=work/'fast'
step_us=float(sys.argv[1]) if len(sys.argv)>1 else 1.0
count=round(100/step_us)
if step_us<=0 or abs(count*step_us-100)>1e-9: raise ValueError('step in µs must divide 100')
subprocess.run(['node',str(source/'fastsim.mjs'),str(prefix),str(step_us)],cwd=root,check=True)
gates=json.loads((work/'fast-2-gates.json').read_text())
assert gates==json.loads((work/'fast--2-gates.json').read_text()),'gate sequences differ'
(work/'HalfBridge.mo').write_text((source/'HalfBridge.mo').read_text())
override=','.join(f't{k+1}={float(e[0]):.17g}' for k,e in enumerate(gates))
mos='setCompiler("gcc");setCXXCompiler("g++");getVersion();loadFile("HalfBridge.mo");\n'
for initial,name in [(2,'positive'),(-2,'negative')]:
 mos+=f'simulate(HalfBridge,stopTime=0.0001,numberOfIntervals={count},tolerance=1e-10,outputFormat="csv",fileNamePrefix="{name}",simflags="-override=i0={initial},{override}");\n'
mos+='getErrorString();\n';(work/'run.mos').write_text(mos)
r=subprocess.run(['omc','run.mos'],cwd=work,check=True,text=True,capture_output=True)
print(r.stdout)
if r.stdout.count('The simulation finished successfully')!=2: raise RuntimeError(r.stdout+r.stderr)
for initial,name in [(2,'positive'),(-2,'negative')]:
 with (work/f'fast-{initial}.csv').open() as f:fast=list(csv.DictReader(f))
 with (work/f'{name}_res.csv').open() as f: ref=list(csv.DictReader(f))
 with (work/f'fast-{initial}-segments.csv').open() as f:seg=list(csv.DictReader(f))
 # t=0 fast output is projected before switching; compare actual switched right limit separately.
 errors={'i':[],'v':[],'iH':[],'iL':[]}; edgeErrors={'i':[],'v':[],'iH':[],'iL':[]}
 def match(v, k):
  rows=[x for x in ref if abs(float(x['time'])-v)<1e-12]
  if not rows:raise RuntimeError(f'missing reference t={v}')
  return rows[k]
 for row in fast[1:]:
  t=float(row['time']);r0=match(t,-1)
  assert int(float(row['gH']))==int(float(r0['gH'])) and int(float(row['gL']))==int(float(r0['gL']))
  for n in errors:errors[n].append(abs(float(row[n])-float(r0[n])))
 for t,h,l in gates:
  before=[x for x in seg if abs(float(x['time'])+float(x['duration'])-t)<1e-13]
  after=[x for x in seg if abs(float(x['time'])-t)<1e-13]
  model=[x for x in ref if abs(float(x['time'])-t)<1e-13]
  assert len(before)==len(after)==1 and len(model)>=2, (t,len(before),len(after),len(model))
  for data,refRow,suffix in [(before[0],model[0],'End'),(after[0],model[-1],'Start')]:
   assert int(float(data['gH']))==int(float(refRow['gH'])) and int(float(data['gL']))==int(float(refRow['gL']))
   for n,field in [('i','i'),('v','v'),('iH','iH'),('iL','iL')]:edgeErrors[n].append(abs(float(data[field+suffix])-float(refRow[n])))
 # In each dead-time interval, check the reverse-conducting diode and its leg clamp.
 dead=[x for x in seg if int(x['gH'])==0 and int(x['gL'])==0]
 assert len(dead)>=2
 for x in dead:
  if initial>0: assert float(x['iLStart']) < -1 and float(x['vStart']) < -0.7
  else: assert float(x['iHStart']) < -1 and float(x['vStart']) > 100.7
 for group in [errors,edgeErrors]:
  for n,values in group.items():assert max(values)<({'v':1e-3}.get(n,1e-4)),(initial,n,max(values))
 print(json.dumps({'initial':initial,'step_us':step_us,'sampleCount':len(fast)-1,'switchEdges':len(gates),'deadSegments':len(dead),'maxGridError':{n:max(x) for n,x in errors.items()},'maxBothSidesError':{n:max(x) for n,x in edgeErrors.items()}},indent=2))
print('artifacts',work)
