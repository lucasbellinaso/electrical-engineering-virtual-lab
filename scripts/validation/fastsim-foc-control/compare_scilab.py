"""Replay identical recorded samples through Scilab and the example controller."""
import csv, json, math, os, subprocess, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[3]
source=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(prefix='eevl-foc-scilab-'))
subprocess.run(['node',str(source/'fastsim.mjs'),str(work/'fast.csv')],cwd=root,check=True)
with (work/'fast.csv').open() as f:fast=list(csv.DictReader(f))
with (work/'input.csv').open('w',newline='') as f:
    w=csv.writer(f)
    for row in fast:w.writerow([row[x] for x in ['n','ia','ib','ic','wm','wref','vdc']])
env=os.environ.copy();env.update(FOC_CONTROL_INPUT=str(work/'input.csv'),FOC_CONTROL_OUTPUT=str(work/'ref.csv'))
exe=env.get('SCILAB_BIN','scilab-cli')
r=subprocess.run([exe,'-nb','-f',str(source/'reference.sce')],cwd=root,env=env,text=True,capture_output=True,check=True,timeout=120)
print(r.stdout);print(r.stderr)
if not (work/'ref.csv').exists():raise RuntimeError('Scilab did not produce output')
with (work/'ref.csv').open() as f:ref=list(csv.reader(f))
if len(fast)!=4000 or len(ref)!=4000 or any(len(x)!=11 for x in ref):raise RuntimeError('unexpected row count or width')
fields=['ma','mb','mc','id','iq','idref','iqref','psi','wsl']; metrics={}
for j,field in enumerate(fields):
    data=[]
    for n,(a,b) in enumerate(zip(fast,ref)):
        if int(a['n'])!=n:raise RuntimeError('sample index mismatch')
        error=abs(float(a[field])-float(b[j]))
        if not math.isfinite(error):raise RuntimeError(f'nonfinite: {field} at {n}')
        data.append((error,n))
    maximum,index=max(data)
    if maximum>1e-9:raise AssertionError(f'{field}: {maximum} at {index} exceeds 1e-9')
    metrics[field]={'max':maximum,'sample':index}
counts=[]
for start in range(0,4000,1000):
    counts.append({'start':start,'satI':sum(float(ref[n][9]) for n in range(start,start+1000)),
                   'satV':sum(float(ref[n][10]) for n in range(start,start+1000))})
if not(counts[0]['satI']==0 and counts[1]['satI']==1000 and counts[2]['satI']==1000 and counts[3]['satI']==0 and 0<sum(x['satV'] for x in counts)<4000):raise AssertionError(f'saturation coverage {counts}')
print(json.dumps({'samples':len(fast),'errors':metrics,'saturation':counts,'workdir':str(work)},indent=2))
