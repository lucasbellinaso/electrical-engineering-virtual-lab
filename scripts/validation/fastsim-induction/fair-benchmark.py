"""Compare cold-process simulations against exp(-100t). Requires omc, gcc, make, node."""
import csv,json,math,os,re,statistics,subprocess,tempfile,time
from pathlib import Path
root=Path(__file__).resolve().parents[3]; source=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(prefix='eevl-fair-bench-'))
(work/'Decay.mo').write_text((source/'Decay.mo').read_text())
(work/'build.mos').write_text('setCompiler("gcc");setCXXCompiler("g++");getVersion();loadFile("Decay.mo");buildModel(Decay,stopTime=1,numberOfIntervals=10000,tolerance=1e-9,outputFormat="csv");getErrorString();\n')
t=time.perf_counter();b=subprocess.run(['omc','build.mos'],cwd=work,capture_output=True,text=True,check=True)
if 'Decay_init.xml' not in b.stdout or not (work/'Decay').exists(): raise RuntimeError(b.stdout+b.stderr)
print('openmodelica_build_ms',1000*(time.perf_counter()-t),flush=True);print(b.stdout,flush=True)
cases={'fast':['node',str(source/'fair-fast.mjs'),str(work/'fast.csv')], 'om':['./Decay','-s=dassl','-tolerance=1e-9','-outputFormat=csv','-variableFilter=x','-r='+str(work/'om.csv'),'-noEventEmit','-lv=LOG_STATS']}
for kind,cmd in cases.items():
 measurements=[]
 for i in range(14):
  t=time.perf_counter();r=subprocess.run(cmd,cwd=root if kind=='fast' else work,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,check=True);wall=1000*(time.perf_counter()-t)
  if kind=='fast': d=json.loads(r.stdout)
  else:
   if 'The simulation finished successfully' not in r.stdout:raise RuntimeError(r.stdout)
   d={}
   for line in r.stdout.splitlines():
    m=re.search(r'([\d.eE+-]+)s\s+(?:\[\s*[\d.]+%\]\s+)?(reading init.xml|pre-initialization|initialization|solver \(excl. callbacks\)|creating output-file|simulation|total)$',line)
    if m:d[m.group(2)]=1000*float(m.group(1))
  d['wallMs']=wall
  if i>=3: measurements.append(d)
 print(kind,json.dumps({k:statistics.median(x[k] for x in measurements) for k in measurements[0]}),flush=True)
 with (work/(kind+'.csv')).open() as f: rows=list(csv.DictReader(f))
 if len(rows)!=10001:raise RuntimeError(f'{kind}: {len(rows)} rows')
 diffs=[]
 for i,row in enumerate(rows):
  t=float(row['time'])
  if abs(t-i*1e-4)>1e-12:raise RuntimeError(f'{kind}: time mismatch {t}')
  diffs.append(float(row['x'])-math.exp(-100*t))
 print(kind,'maxError',max(map(abs,diffs)),'rmsError',math.sqrt(sum(x*x for x in diffs)/len(diffs)),flush=True)
print('files',work)
