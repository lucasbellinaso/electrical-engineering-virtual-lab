"""Warm comparison with compiled OMC model. Requires omc, gcc, make, node."""
import csv,json,math,re,statistics,subprocess,tempfile,time
from pathlib import Path
root=Path(__file__).resolve().parents[3];source=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(prefix='eevl-warm-benchmark-'))
(work/'Decay.mo').write_text((source/'Decay.mo').read_text())
(work/'build.mos').write_text('setCompiler("gcc");setCXXCompiler("g++");getVersion();loadFile("Decay.mo");buildModel(Decay,stopTime=1,numberOfIntervals=10000,tolerance=1e-11,outputFormat="csv");getErrorString();\n')
t=time.perf_counter();build=subprocess.run(['omc','build.mos'],cwd=work,text=True,capture_output=True,check=True)
if not (work/'Decay').exists() or 'Decay_init.xml' not in build.stdout:raise RuntimeError(build.stdout+build.stderr)
print('omc_build_ms',1000*(time.perf_counter()-t));print(build.stdout)
f=subprocess.run(['node',str(source/'warm-fast.mjs'),str(work/'fast.csv')],cwd=root,text=True,capture_output=True,check=True)
print('fast',f.stdout.strip(),flush=True)
timings=[]
for i in range(61):
 t=time.perf_counter();r=subprocess.run(['./Decay','-s=dassl','-tolerance=1e-11','-outputFormat=csv','-variableFilter=x','-r='+str(work/'om.csv'),'-noEventEmit','-lv=LOG_STATS'],cwd=work,capture_output=True,text=True,check=True);wall=1000*(time.perf_counter()-t)
 if 'The simulation finished successfully' not in r.stdout:raise RuntimeError(r.stdout)
 d={'wallMs':wall}
 for line in r.stdout.splitlines():
  m=re.search(r'([\d.eE+-]+)s\s+(?:\[\s*[\d.]+%\]\s+)?(reading init.xml|pre-initialization|initialization|solver \(excl. callbacks\)|creating output-file|simulation|total)$',line)
  if m:d[m.group(2)]=1000*float(m.group(1))
 if i>=20:timings.append(d)
print('om',json.dumps({k:statistics.median(t[k] for t in timings) for k in timings[0]}))
for fname in ('fast.csv','om.csv'):
 with (work/fname).open() as f:rows=list(csv.DictReader(f))
 if len(rows)!=10001:raise RuntimeError(f'{fname}: wrong count {len(rows)}')
 errors=[]
 for i,r in enumerate(rows):
  t=float(r['time'])
  if abs(t-i*1e-4)>1e-12:raise RuntimeError(f'{fname}: wrong time {t}')
  errors.append(float(r['x'])-math.exp(-100*t))
 print(fname,'maxError',max(map(abs,errors)),'rmse',math.sqrt(sum(e*e for e in errors)/len(errors)))
print('files',work)
