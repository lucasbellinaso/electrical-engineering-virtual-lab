"""Restart event-detecting Modelica from a FastSim grid snapshot near Q1 extinction."""
import csv,json,os,re,subprocess,sys,tempfile
from pathlib import Path
if len(sys.argv)!=4:raise SystemExit('usage: local-diode-reference.py comparison.log snapshot.extra-state.json diode-events.json')
log,snapshot_path,events_path=map(Path,sys.argv[1:]);s=log.read_text();i=s.rfind('{\n  "speed_all_samples"')
if i<0:raise RuntimeError('comparison log missing')
d=json.loads(s[i:]);snapshot=json.loads(snapshot_path.read_text());events=json.loads(events_path.read_text())
t0=snapshot['time'];window=.6
if abs(t0-.601641)>1e-12 or snapshot['names']!=['i(L1)','i(L2)','i(L3)','i(M1_La)','i(M1_Lb)','i(M1_Lc)']:raise RuntimeError('unexpected initial state')
model=(Path(d['workdir'])/'Aligned.mo').read_text()
if 'noEvent' in model:raise RuntimeError('model must locate diode events')
model=model.replace('model Aligned','model LocalEvent').replace('end Aligned;','end LocalEvent;')
vals=dict(zip(['ifa','ifb','ifc','ima','imb','imc'],snapshot['x']));vals.update({'pra':snapshot['motors'][0]['state']['psia'],'prb':snapshot['motors'][0]['state']['psib'],'wm':snapshot['ym'][0]})
for key,v in vals.items():
 model,n=re.subn(r'\b'+key+r'\(start=[^,]+,fixed=true\)',f'{key}(start={v:.17g},fixed=true)',model)
 if n!=1:raise RuntimeError(f'bad state {key}')
model=re.sub(r'\btime\b',f'(time+{t0-window:.17g})',model)
work=Path(tempfile.mkdtemp(prefix='eevl-local-diode-'));(work/'LocalEvent.mo').write_text(model)
(work/'run.mos').write_text('setCompiler("gcc");setCXXCompiler("g++");loadFile("LocalEvent.mo");simulate(LocalEvent,stopTime=0.000005,numberOfIntervals=20000,tolerance=1e-11,outputFormat="csv");getErrorString();\n')
r=subprocess.run(['omc','run.mos'],cwd=work,text=True,capture_output=True,timeout=120,check=True)
if 'The simulation finished successfully' not in r.stdout:raise RuntimeError(r.stdout+r.stderr)
# Both are the same condition, with ±2*Vf added to 600 V in the off-state threshold.
off=float(os.environ.get('EVL_ROFF','0'))
if off not in (1e7,1e9):raise RuntimeError('set EVL_ROFF to 1e7 or 1e9')
threshold=-(600+2)/off;event_rows=[]
with (work/'LocalEvent_res.csv').open() as fh:
 for row in csv.DictReader(fh):
  t=float(row['time'])+t0
  if .6016415<t<.6016419 and abs(float(row['ia'])-threshold)<1e-10 and int(float(row['Ha']))==int(float(row['La']))==0:event_rows.append(row)
if len(event_rows)<2:raise RuntimeError('missing Modelica event rows')
fast=[e for e in events['diode_only_boundaries'] if any(q['id']=='Q1' for q in e['diodes']) and .6016415<e['time_s']<.6016419]
if len(fast)!=1:raise RuntimeError('missing FastSim diode event')
rt=float(event_rows[0]['time'])+t0;ft=fast[0]['time_s']
print(json.dumps({'initial_snapshot_s':t0,'reference_event_s':rt,'fast_event_s':ft,'difference_ns':(ft-rt)*1e9,'reference_current_A':float(event_rows[0]['ia']),'reference_vab_before':float(event_rows[0]['vab']),'reference_vab_after':float(event_rows[-1]['vab']),'fast_signals':fast[0]['signals'],'workdir':str(work)},indent=2))
