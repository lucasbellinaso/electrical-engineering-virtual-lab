"""Replay recorded gates in a matched Modelica electrical network from a FastSim snapshot."""
import bisect,csv,json,math,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[3];source=Path(__file__).resolve().parent
step=float(sys.argv[1]) if len(sys.argv)>1 else 1.0
if step not in (1,.5):raise ValueError('step must be 1 or 0.5 µs')
tol=float(sys.argv[2]) if len(sys.argv)>2 else 1e-10
if not math.isfinite(tol) or not 1e-13<=tol<=1e-8:raise ValueError('tolerance must be between 1e-13 and 1e-8')
mech=int(sys.argv[3]) if len(sys.argv)>3 else 10
if mech not in (1,5,10):raise ValueError('mechanical step must be 1, 5, or 10 µs')
mode=sys.argv[4] if len(sys.argv)>4 else 'continuous'
if mode not in ('continuous','held'):raise ValueError('mode must be continuous or held')
work=Path(tempfile.mkdtemp(prefix='eevl-aligned-'));prefix=work/'fast.csv'
r=subprocess.run(['node',str(source/'fastsim.mjs'),str(prefix),str(step),str(mech)],cwd=root,check=True,text=True,capture_output=True);print(r.stdout)
state=json.loads(Path(str(prefix)+'.state.json').read_text());g=json.loads(Path(str(prefix)+'.gates.json').read_text())
expected=['i(L1)','i(L2)','i(L3)','i(M1_La)','i(M1_Lb)','i(M1_Lc)']
if state['names']!=expected or abs(state['time']-.6)>1e-12 or len(state['motors'])!=1:raise RuntimeError('unexpected snapshot')
# At 1 µs, prove the two observers do not alter the original waveform or gates.
if step==1 and mech==10:
 baseline=work/'baseline.csv'
 subprocess.run(['node',str(root/'scripts/validation/fastsim-foc-edges/fastsim.mjs'),str(baseline)],cwd=root,check=True,text=True,capture_output=True)
 if prefix.read_bytes()!=baseline.read_bytes() or Path(str(prefix)+'.gates.json').read_bytes()!=Path(str(baseline)+'.gates.json').read_bytes():raise RuntimeError('state observer altered trajectory')
with prefix.open() as fh:fast=list(csv.DictReader(fh))
initial=state['x'];rot=state['motors'][0]['state'];wm=state['ym'][0]
def f(x):return format(float(x),'.17g')
def gate_expr(k):
 tr=g[k];idx=bisect.bisect_right(tr['time'],.6+1e-13)-1
 if idx<0:raise RuntimeError('missing gate initial state')
 on=tr['state'][idx];start=0.0 if on else None;intervals=[]
 for t,v in zip(tr['time'][idx+1:],tr['state'][idx+1:]):
  t-=.6
  if t>=.002-1e-13:break
  if v==on:raise RuntimeError('duplicate gate state')
  if v:start=t
  else:
   if start is None:raise RuntimeError('invalid gate event')
   intervals.append((start,t));start=None
  on=v
 if start is not None:intervals.append((start,.002001))
 if len(intervals) not in (20,21):raise RuntimeError(f'unexpected gate sequence {k}: {len(intervals)}')
 return ' or '.join('(time >= '+f(a)+' and time < '+f(b)+')' for a,b in intervals)
model='''model Aligned
constant Real Rs=1.405,Rr=1.395,Lm=.1722,Ls=.005839,Lr=.005839,Lf=.001,Rf=.01,Lrr=Lr+Lm,p=2,J=.0131,B=.003,ron=.001,vf=1,G=1e-7,rpar=1e6,k=Lm/Lrr,Req=Rs+k*k*Rr,Leq=Ls+Lm-Lm*Lm/Lrr,a=Rr/Lrr,b=Lm*Rr/Lrr;
'''
for j,ph in enumerate('abc'):
 model+=f'Real if{ph}(start={f(initial[j])},fixed=true),im{ph}(start={f(initial[j+3])},fixed=true);\n'
model+=f'Real pra(start={f(rot["psia"])},fixed=true),prb(start={f(rot["psib"])},fixed=true),wm(start={f(wm)},fixed=true);\n'
model+='Real ia,ib,ic,va,vb,vc,vab,ea,eb,ec,ialpha,ibeta,vn,torque;\nBoolean Ha,La,Hb,Lb,Hc,Lc;\nequation\n'
model+='''ialpha=(2*ima-imb-imc)/3;ibeta=(imb-imc)/sqrt(3);
ea=k*(-a*pra-p*wm*prb); eb=-ea/2+sqrt(3)/2*k*(-a*prb+p*wm*pra);ec=-ea/2-sqrt(3)/2*k*(-a*prb+p*wm*pra);
'''
for ph in 'abc':
 model+=f'i{ph}=if{ph}+Lf/rpar*der(if{ph}); i{ph}=im{ph}+Leq/rpar*der(im{ph});\n'
 model+=f'v{ph}=vn+(Rf+Req)*i{ph}+e{ph}+Lf*der(if{ph})+Leq*der(im{ph});\n'
model+='''ia+ib+ic=0;
der(pra)=-a*pra-p*wm*prb+b*ialpha;der(prb)=-a*prb+p*wm*pra+b*ibeta;
torque=1.5*p*k*(pra*ibeta-prb*ialpha);J*der(wm)=torque-B*wm-15;
vab=va-vb;
'''
for index,phase in enumerate('abc'):
 for gate,idx in [('H',2*index+1),('L',2*index+2)]:model+=f'{gate}{phase} = {gate_expr("Q"+str(idx))};\n'
for ph in 'abc':
 model+=f'v{ph}=if H{ph} then 600-ron*i{ph} else if L{ph} then -ron*i{ph} else if noEvent(i{ph}>(600+2*vf)*G) then (600*G-vf/ron-i{ph})/(G+1/ron) else if noEvent(i{ph}< -(600+2*vf)*G) then (600*G+(600+vf)/ron-i{ph})/(G+1/ron) else (600*G-i{ph})/(2*G);\n'
if mode=='held':
 # Replay measured FastSim speed as a zero-order hold: diagnostic, not an independent simulation.
 samples=[float(fast[j]['wm']) for j in range(0,2001,mech)]
 model=model.replace('wm(start='+f(wm)+',fixed=true)', 'wm')
 expr=' else '.join(('if time < '+f((i+1)*mech*1e-6)+' then '+f(w)) for i,w in enumerate(samples[:-1]))+' else '+f(samples[-1])
 model=model.replace('J*der(wm)=torque-B*wm-15;', 'wm='+expr+';')
model+='end Aligned;\n';(work/'Aligned.mo').write_text(model)
(work/'run.mos').write_text(f'setCompiler("gcc");setCXXCompiler("g++");getVersion();loadFile("Aligned.mo");simulate(Aligned,stopTime=0.002,numberOfIntervals=2000,tolerance={tol:.17g},outputFormat="csv");getErrorString();\n')
r=subprocess.run(['omc','run.mos'],cwd=work,text=True,capture_output=True,check=True,timeout=120);print(r.stdout)
if 'The simulation finished successfully' not in r.stdout or not (work/'Aligned_res.csv').exists():raise RuntimeError(r.stdout+r.stderr)
with prefix.open() as fh:fast=list(csv.DictReader(fh))
with (work/'Aligned_res.csv').open() as fh:ref={round(float(row['time']),12):row for row in csv.DictReader(fh)}
if len(fast)!=2001:raise RuntimeError('bad FastSim window')
edges=[t-.6 for tr in g.values() for t in tr['time'] if .6<t<.602]
if len(edges)!=240:raise RuntimeError(f'expected 240 gate edges, got {len(edges)}')
checks=0
for j in range(2001):
 t=round(j*1e-6,12)
 if any(abs(t-e)<1e-10 for e in edges):continue
 if t not in ref:raise RuntimeError(f'missing reference sample {t}')
 for idx,ph in enumerate('abc'):
  for side,num in [('H',2*idx+1),('L',2*idx+2)]:
   trace=g['Q'+str(num)];k=bisect.bisect_right(trace['time'],.6+t+1e-13)-1
   if k<0 or int(float(ref[t][side+ph]))!=trace['state'][k]:raise RuntimeError(f'gate mismatch at {t}')
   checks+=1
metrics={}
for field in ('ia','ib','ic','vab','wm'):
 vals=[];skip=0
 for j,row in enumerate(fast):
  t=round(j*1e-6,12)
  if field=='wm' and mode=='continuous' and j%mech:continue # Physical reference: compare mechanical update instants.
  # Held replay: compare speed at every electrical output sample.
  if t not in ref:raise RuntimeError(f'missing reference sample {t}')
  if field!='wm' and any(abs(t-e)<1e-10 for e in edges):skip+=1;continue
  error=float(row[field])-float(ref[t][field])
  if not math.isfinite(error):raise RuntimeError(f'nonfinite {field}')
  vals.append((error,t))
 worst=max(vals,key=lambda v:abs(v[0]));
 if field=='wm' and mode=='held' and abs(worst[0])>1e-10:raise AssertionError('speed replay mismatch')
 metrics[field]={'max_abs':abs(worst[0]),'at_s':worst[1]+.6,'rms':math.sqrt(sum(x*x for x,_ in vals)/len(vals)),'count':len(vals),'skipped_near_edges':skip}
speed_all=[float(row['wm'])-float(ref[round(j*1e-6,12)]['wm']) for j,row in enumerate(fast)]
speed_full={'max_abs':max(map(abs,speed_all)),'mean_signed':sum(speed_all)/len(speed_all),'count':len(speed_all)}
if mode=='held' and speed_full['max_abs']>1e-10:raise AssertionError('speed replay differs on output grid')
initial_acceleration=float(ref[0]['der(wm)']) if mode=='continuous' else None
sensitivity=2*(.1722/.178039)*math.hypot(rot['psia'],rot['psib'])
print(json.dumps({'speed_all_samples':speed_full,'initial_reference_acceleration_rad_s2':initial_acceleration,'emf_sensitivity_V_per_rad_s':sensitivity,'workdir':str(work),'step_us':step,'mechanical_us':mech,'reference_mode':mode,'tolerance':tol,'matched_gate_transitions':len(edges),'gate_state_checks':checks,'metrics':metrics,'state':state},indent=2))
