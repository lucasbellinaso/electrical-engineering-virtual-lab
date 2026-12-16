"""Compare the example's FOC script with a discrete Modelica implementation."""
import csv, json, math, subprocess, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[3]
source = Path(__file__).resolve().parent
work = Path(tempfile.mkdtemp(prefix='eevl-foc-control-'))
subprocess.run(['node', str(source/'fastsim.mjs'), str(work/'fast.csv')], cwd=root, check=True)
model_path = str(source/'reference.mo').replace('\\', '/').replace('"', '\\"')
(work/'run.mos').write_text(f'''setCompiler("gcc");setCXXCompiler("g++");getVersion();
loadFile("{model_path}");simulate(FOCReference,stopTime=0.3999,numberOfIntervals=3999,tolerance=1e-10,outputFormat="csv");getErrorString();\n''')
run = subprocess.run(['omc','run.mos'], cwd=work, text=True, capture_output=True, check=True, timeout=90)
print(run.stdout)
if 'The simulation finished successfully' not in run.stdout or not (work/'FOCReference_res.csv').exists():
    raise RuntimeError(run.stdout + run.stderr)
with (work/'fast.csv').open() as f: fast=list(csv.DictReader(f))
with (work/'FOCReference_res.csv').open() as f: rows=list(csv.DictReader(f))
ref={}
for row in rows:
    n=int(float(row['n']))
    # Choose post-event value at the sample instant, never the preceding interval.
    if 0 <= n < 4000 and abs(float(row['time'])-n*0.0001)<1e-9:ref[n]=row
if len(fast)!=4000 or set(ref)!=set(range(4000)):
    raise RuntimeError(f'missing sample: FastSim {len(fast)}, Modelica {len(ref)}')
fields=['ia','ib','ic','wm','wref','vdc','ma','mb','mc','id','iq','idref','iqref','psi','wsl']
metrics={}
for field in fields:
    samples=[]
    for n,row in enumerate(fast):
        if int(row['n']) != n:raise RuntimeError(f'out-of-order sample {n}')
        a,b=float(row[field]),float(ref[n][field])
        if not math.isfinite(a) or not math.isfinite(b):raise RuntimeError(f'nonfinite {field}, {n}')
        samples.append((abs(a-b),n))
    maximum,at=max(samples)
    if maximum>1e-9:raise AssertionError(f'{field}: {maximum} at {at} exceeds 1e-9')
    metrics[field]={'max':maximum,'sample':at}
for n,row in enumerate(fast):
    if max(abs(float(row[x])) for x in ('ma','mb','mc'))>1+1e-12:raise AssertionError(f'modulator limit {n}')
    if math.hypot(float(row['idref']),float(row['iqref']))>15+1e-12:raise AssertionError(f'current limit {n}')
counts=[]
for start in range(0,4000,1000):
    counts.append({'start':start,'satI':sum(ref[n]['satI']=='1' for n in range(start,start+1000)),
                   'satV':sum(ref[n]['satV']=='1' for n in range(start,start+1000))})
if not (counts[0]['satI']==0 and counts[1]['satI']==1000 and counts[2]['satI']==1000 and counts[3]['satI']==0 and 0<sum(x['satV'] for x in counts)<4000):
    raise AssertionError(f'missing saturation coverage: {counts}')
print(json.dumps({'samples':len(fast),'errors':metrics,'saturation':counts,'workdir':str(work)},indent=2))
