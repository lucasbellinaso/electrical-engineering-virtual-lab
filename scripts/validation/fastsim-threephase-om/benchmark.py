"""Warm in-memory comparison: full FastSim PWM vs common-gate Modelica FMU.
Requires omc, cmake, gcc, node, zip, OPENMODELICAHOME. See README for caveats.
"""
import csv,json,math,os,re,subprocess,tempfile,zipfile,xml.etree.ElementTree as ET
from pathlib import Path
root=Path(__file__).resolve().parents[3];src=Path(__file__).resolve().parent
# First generate the exact gate sequence and independently verify the reference.
r=subprocess.run(['python3',str(src/'compare.py'),'2'],cwd=root,text=True,capture_output=True,check=True)
marker=r.stdout.rfind('\n{');assert marker>=0,r.stdout
prior=json.loads(r.stdout[marker+1:]);prev=Path(prior['workdir']);work=Path(tempfile.mkdtemp(prefix='eevl-threephase-bench-'))
# Encode the same gate pulses periodically, rather than replaying a long table.
# This evaluates gate conditions inside the FMU, while keeping exactly the
# recorded transition times of this fixed-modulator case.
gates=json.loads((prev/'fast-gates.json').read_text());model=(prev/'TriMotor.mo').read_text()
model=model.replace('Boolean Ha,La,Hb,Lb,Hc,Lc;','Boolean Ha,La,Hb,Lb,Hc,Lc;\nReal phase;').replace('equation\n','equation\nphase=mod(time,0.0001);\n',1)
for name,record in gates.items():
 times=record['time'];states=record['state'];first=[(t%1e-4,v) for t,v in zip(times,states) if t<1e-4-1e-13]
 if len(first)!=3:raise RuntimeError(f'not two edges per period: {name} {first}')
 t1,t2=first[1][0],first[2][0]
 for i in range(1,len(times)):
  expected=t1 if i%2==1 else t2
  if abs(times[i]%1e-4-expected)>1e-12:raise RuntimeError(f'nonperiodic gate {name} {i}')
 expr=f'(phase < {t1:.17g} or phase >= {t2:.17g})' if first[0][1] else f'(phase >= {t1:.17g} and phase < {t2:.17g})'
 model,n=re.subn(r'^'+name+r' = .*?;$',name+' = '+expr+';',model,flags=re.M)
 if n!=1:raise RuntimeError('cannot rewrite gate '+name)
(work/'TriMotor.mo').write_text(model)
(work/'build.mos').write_text('setCompiler("gcc");setCXXCompiler("g++");getVersion();setCommandLineOptions("--fmuCMakeBuild=false --fmiFlags=s:cvode");loadFile("TriMotor.mo");buildModelFMU(TriMotor,version="2.0",fmuType="cs");getErrorString();\n')
b=subprocess.run(['omc','build.mos'],cwd=work,text=True,capture_output=True,check=True);print(b.stdout)
if not (work/'TriMotor.fmu').exists():raise RuntimeError(b.stdout+b.stderr)
with zipfile.ZipFile(work/'TriMotor.fmu') as z:z.extractall(work/'fmu')
fmu=work/'fmu';xml=ET.parse(fmu/'modelDescription.xml').getroot();guid=xml.attrib['guid']
vr={v.attrib['name']:v.attrib['valueReference'] for v in xml.findall('./ModelVariables/ScalarVariable')}
expected={'ia':'10','ib':'11','ic':'12','va':'18','vb':'19','vc':'20','torque':'17','wm':'4'}
if any(vr.get(k)!=v for k,v in expected.items()):raise RuntimeError(f'unexpected FMI value references {vr}')
if 'cvode' not in (fmu/'resources'/'TriMotor_flags.json').read_text():raise RuntimeError('FMU not configured for CVODE')
home=os.environ.get('OPENMODELICAHOME')
if not home:raise RuntimeError('Set OPENMODELICAHOME')
subprocess.run(['gcc','-O2','-I'+str(Path(home)/'include/omc/c/fmi'),str(src/'fmu-bench.c'),'-o',str(work/'bench'),'-ldl','-lm'],check=True)
for i in range(3):
 for label,cmd in [('fast',['node',str(src/'warm-fast.mjs'),str(work/'fast.csv')]),('om',[str(work/'bench'),str(fmu/'binaries/linux64/TriMotor.so'),guid,(fmu/'resources').as_uri()+'/',str(work/'om.csv')])]:
  r=subprocess.run(cmd,cwd=root,text=True,capture_output=True,check=True);print(label,r.stdout.strip(),flush=True)
with (work/'fast.csv').open() as f:a=list(csv.DictReader(f))
with (work/'om.csv').open() as f:b=list(csv.DictReader(f))
with (prev/'fast-samples.csv').open() as f:recorded=list(csv.DictReader(f))
if len(a)!=501 or len(b)!=501 or len(recorded)!=501:raise RuntimeError('unexpected sample count')
limits={'ia':.03,'ib':.03,'ic':.03,'va':.1,'vb':.1,'vc':.1,'torque':1e-3,'wm':1e-4}
result={}
for n,limit in limits.items():
 d=[]
 for i,(x,y,z) in enumerate(zip(a,b,recorded)):
  if abs(float(x['time'])-i*2e-6)>1e-12 or abs(float(y['time'])-float(x['time']))>1e-12:raise RuntimeError('time grid mismatch')
  if float(x[n])!=float(z[n]):raise RuntimeError('recording instrumentation changed '+n)
  error=float(x[n])-float(y[n]);
  if not math.isfinite(error):raise RuntimeError('nonfinite output')
  d.append(error)
 maximum=max(map(abs,d));rms=math.sqrt(sum(x*x for x in d)/len(d))
 if maximum>limit:raise RuntimeError(f'{n} exceeded {limit}: {maximum}')
 result[n]={'max':maximum,'rms':rms}
print('errors',json.dumps(result));print('workdir',work)
