"""3-phase motor near diode extinction; grid comparison without interpolation.
Exploratory bounds selected before reference run: 0.03 A, 0.1 V, 1e-3 N.m, 1e-4 rad/s.
"""
import csv,json,math,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[3];source=Path(__file__).resolve().parent
step_us=float(sys.argv[1]) if len(sys.argv)>1 else 2.0
if step_us<=0 or abs(round(5000/step_us)*step_us-5000)>1e-9:raise ValueError('step must divide 5000 µs')
work=Path(tempfile.mkdtemp(prefix='eevl-threephase-'));prefix=work/'fast'
subprocess.run(['node',str(source/'fastsim.mjs'),str(prefix),str(step_us)],cwd=root,check=True)
g=json.loads((work/'fast-gates.json').read_text());assert set(g)=={s+p for p in 'abc' for s in 'HL'}
for k,record in g.items():
 t=record['time'];s=record['state'];assert len(t)==len(s)==101 and t[0]==0 and all(t[i]<t[i+1] for i in range(len(t)-1))
 assert all(v in (0,1) for v in s) and all(s[i]!=s[i+1] for i in range(len(s)-1))
for ph in 'abc':
 e=sorted([(t,v,s) for s in 'HL' for t,v in zip(g[s+ph]['time'],g[s+ph]['state'])],key=lambda x:(x[0],x[1]))
 states={'H':0,'L':0}
 for t,v,s in e:
  states[s]=v
  if states['H'] and states['L']:raise RuntimeError(f'shoot-through {ph} at {t}')
def expr(k):
 t=g[k]['time'];s=g[k]['state']; first=[(x%1e-4,v) for x,v in zip(t,s) if x<1e-4-1e-13]
 if len(first)!=3:raise RuntimeError(f'unexpected gates {k}: {first}')
 t1,t2=first[1][0],first[2][0]
 for i in range(1,len(t)):
  if abs(t[i]%1e-4-(t1 if i%2 else t2))>1e-12:raise RuntimeError(f'nonperiodic {k} {i}')
 return f'(phase < {t1:.17g} or phase >= {t2:.17g})' if first[0][1] else f'(phase >= {t1:.17g} and phase < {t2:.17g})'
# With both switches open, two off-state conductances provide a floating-leg
# region between the upper and lower diode-conduction thresholds.
model='''model TriMotor
constant Real Rs=1.405,Rr=1.395,Lm=0.1722,Ls=0.005839,Lr=0.005839,Lrr=Lr+Lm,p=2,J=0.0131,B=0.003,ron=0.01,vf=0.7,k=Lm/Lrr,Req=Rs+k*k*Rr,Leq=Ls+Lm-Lm*Lm/Lrr,rpar=1e6,a=Rr/Lrr,b=Lm*Rr/Lrr;
Real ila(start=0,fixed=true),ilb(start=0,fixed=true),ilc(start=0,fixed=true),pra(start=0,fixed=true),prb(start=0,fixed=true),wm(start=152.36724369910496,fixed=true);
Real ia,ib,ic,va,vb,vc,torque,ea,eb,ec,ialpha,ibeta,vn,phase;
Boolean Ha,La,Hb,Lb,Hc,Lc;
equation
phase=mod(time,0.0001);
ialpha=(2*ila-ilb-ilc)/3; ibeta=(ilb-ilc)/sqrt(3);
ea=k*(-a*pra-p*wm*prb); eb=-ea/2+sqrt(3)/2*k*(-a*prb+p*wm*pra);ec=-ea/2-sqrt(3)/2*k*(-a*prb+p*wm*pra);
ia=ila+Leq/rpar*der(ila);ib=ilb+Leq/rpar*der(ilb);ic=ilc+Leq/rpar*der(ilc);
va=vn+Req*ia+ea+Leq*der(ila); vb=vn+Req*ib+eb+Leq*der(ilb);vc=vn+Req*ic+ec+Leq*der(ilc);
ia+ib+ic=0;
der(pra)=-a*pra-p*wm*prb+b*ialpha;der(prb)=-a*prb+p*wm*pra+b*ibeta;
torque=1.5*p*k*(pra*ibeta-prb*ialpha);
J*der(wm)=torque-B*wm-(if time < 0.0025 then 0 else 2);
'''
for k in g:model+=k+' = '+expr(k)+';\n'
for ph in 'abc':
 model+=f'v{ph}=if H{ph} then 100-ron*i{ph} else if L{ph} then -ron*i{ph} else if noEvent(i{ph}>101.4e-9) then (100e-9-vf/ron-i{ph})/(1e-9+1/ron) else if noEvent(i{ph}< -101.4e-9) then (100e-9+(100+vf)/ron-i{ph})/(1e-9+1/ron) else (100e-9-i{ph})/(2e-9);\n'
model+='end TriMotor;\n';(work/'TriMotor.mo').write_text(model)
intervals=round(5000/step_us)
(work/'run.mos').write_text(f'setCompiler("gcc");setCXXCompiler("g++");getVersion();loadFile("TriMotor.mo");simulate(TriMotor,stopTime=0.005,numberOfIntervals={intervals},tolerance=1e-10,outputFormat="csv");getErrorString();\n')
r=subprocess.run(['omc','run.mos'],cwd=work,text=True,capture_output=True,check=True,timeout=90);print(r.stdout)
if 'The simulation finished successfully' not in r.stdout or not (work/'TriMotor_res.csv').exists():raise RuntimeError(r.stdout+r.stderr)
with (work/'fast-samples.csv').open() as f:fast=list(csv.DictReader(f))
with (work/'TriMotor_res.csv').open() as f:
 ref_rows=list(csv.DictReader(f))
ref={round(float(row['time']),12):row for row in ref_rows}
# Inspect recorded samples within dead intervals; sampling alone cannot prove continuous behavior.
for ph in 'abc':
 sequence=sorted([(t,s,v) for s in 'HL' for t,v in zip(g[s+ph]['time'],g[s+ph]['state'])],key=lambda z:(z[0],z[2]))
 states={'H':0,'L':0};start=None;count=0
 for t,side,value in sequence:
  states[side]=value
  if not states['H'] and not states['L'] and t>0 and start is None:start=t
  elif (states['H'] or states['L']) and start is not None:
   values=[float(row['i'+ph]) for row in ref_rows if start-1e-13<=float(row['time'])<=t+1e-13]
   if len(values)<2:raise RuntimeError(f'insufficient reference samples {ph} {start} {t}')
   if min(values)*max(values)<=0:print(f'sampled zero crossing {ph} {start} {t}')
   count+=1;start=None
 if count!=100:raise RuntimeError(f'{ph} expected 100 dead intervals, got {count}')
if len(fast)!=intervals+1:raise RuntimeError(f'FastSim sample count {len(fast)}')
# A positive resisting load must produce a clearly negative acceleration just after the step.
t0=0.0025; t1=t0+step_us*1e-6
for label, rows in [('FastSim',{round(float(x['time']),12):x for x in fast}),('OpenModelica',ref)]:
 if round(t0,12) not in rows or round(t1,12) not in rows:raise RuntimeError(f'{label}: missing load-step samples')
 acceleration=(float(rows[round(t1,12)]['wm'])-float(rows[round(t0,12)]['wm']))/(t1-t0)
 if not acceleration < -100:raise RuntimeError(f'{label}: unexpected acceleration after load step: {acceleration}')
 print(f'{label} post-step acceleration: {acceleration:.6g} rad/s²')
edges=[t for v in g.values() for t in v['time'][1:]]
failures=[]
limits={'ia':.03,'ib':.03,'ic':.03,'va':.1,'vb':.1,'vc':.1,'torque':1e-3,'wm':1e-4};result={}
for n,limit in limits.items():
 values=[];skipped=0
 for row in fast:
  t=float(row['time']);k=round(t,12)
  if k not in ref:raise RuntimeError(f'OpenModelica missing grid sample t={t}')
  if n.startswith(('i','v')) and any(abs(t-e)<1e-12 for e in edges):skipped+=1;continue
  err=float(row[n])-float(ref[k][n]);
  if not math.isfinite(err):raise RuntimeError(f'nonfinite {n} t={t}')
  values.append((abs(err),err,t))
 if not values:raise RuntimeError(f'no samples for {n}')
 mx=max(values);rms=math.sqrt(sum(v[1]**2 for v in values)/len(values))
 if mx[0]>limit:failures.append(f'{n} max {mx[0]} exceeds {limit}')
 result[n]={'max':mx[0],'at_s':mx[2],'rms':rms,'count':len(values),'skipped_edges':skipped}
print(json.dumps({'step_us':step_us,'boundaries':len(edges),'errors':result,'failures':failures,'workdir':str(work)},indent=2))
if failures:raise SystemExit('acceptance bounds exceeded')

