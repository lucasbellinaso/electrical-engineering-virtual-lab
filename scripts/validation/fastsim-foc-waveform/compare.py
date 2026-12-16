"""Compare a 2 ms window after a 1 s-equivalent closed-loop initialization."""
import csv,json,math,sys
from pathlib import Path
if len(sys.argv)!=6:raise SystemExit('usage: compare.py fast-wave.csv reference-wave.csv fast-control.csv reference-control.csv original-reference-control.csv')
with open(sys.argv[1]) as f:fast=list(csv.DictReader(f))
with open(sys.argv[2]) as f:ref=list(csv.reader(f))
with open(sys.argv[3]) as f:controlfast=list(csv.reader(f))
with open(sys.argv[4]) as f:controlref=list(csv.reader(f))
with open(sys.argv[5]) as f:controloriginal=list(csv.reader(f))
if len(fast)!=2001 or len(ref)!=2000 or len(controlfast)!=10001 or len(controlref)!=6021 or len(controloriginal)!=10001:raise RuntimeError('unexpected sample count')
for i,row in enumerate(ref):
 if len(row)!=6:raise RuntimeError(f'reference width {i}')
 t=.6+i*1e-6
 if abs(float(fast[i]['time'])-t)>1e-10 or abs(float(row[0])-t)>1e-10:raise RuntimeError(f'time mismatch {i}')
 if any(not math.isfinite(float(x)) for x in row):raise RuntimeError(f'nonfinite ref {i}')
# The filtered FastSim runner must reproduce the original unfiltered 1 µs run
# at every control instant available in the two-millisecond window.
for j in range(20):
 row=fast[j*100]; base=controlfast[6000+j]
 for k,col in enumerate(('wm','ia','ib','ic'),1):
  if abs(float(row[col])-float(base[k]))>1e-10:raise RuntimeError(f'FastSim instrumentation changed {col} at {j}')
# Each run must reproduce the prior 0.25 µs Scilab controller-grid trajectory.
for j in range(6021):
 if abs(float(controlref[j][0])-j*1e-4)>1e-10:raise RuntimeError(f'bad reference control time {j}')
 if any(abs(float(a)-float(b))>1e-10 for a,b in zip(controlref[j],controloriginal[j])):raise RuntimeError(f'Scilab instrumentation changed trajectory at {j}')
fields=('ia','ib','ic','vab');indices=(2,3,4,5);metrics={}
for key,k in zip(fields,indices):
 v=[]
 for i,row in enumerate(ref):
  z=float(fast[i][key]);y=float(row[k])
  if not math.isfinite(z):raise RuntimeError(f'nonfinite fast {key} at {i}')
  v.append((z-y,i))
 maximum=max(v,key=lambda x:abs(x[0]));
 metrics[key]={'max_abs':abs(maximum[0]),'at_s':.6+maximum[1]*1e-6,'rms':math.sqrt(sum(x*x for x,_ in v)/len(v))}
if len(ref)!=2000:raise RuntimeError('missing reference samples')
mean_diffs=[]
for cycle in range(20):
 a=sum(float(fast[i]['vab']) for i in range(cycle*100,(cycle+1)*100))/100
 b=sum(float(ref[i][5]) for i in range(cycle*100,(cycle+1)*100))/100
 mean_diffs.append(a-b)
aggregate=math.sqrt(sum((float(fast[i][key])-float(row[k]))**2 for i,row in enumerate(ref) for key,k in zip(('ia','ib','ic'),(2,3,4)))/(3*len(ref)))
large_voltage=sum(abs(float(fast[i]['vab'])-float(row[5]))>100 for i,row in enumerate(ref))
print(json.dumps({'current_three_phase_rms_A':aggregate,'voltage_samples_over_100V':large_voltage,'window_s':[.6,.602],'grid_s':1e-6,'samples':2000,'metrics':metrics,'line_voltage_cycle_mean_error':{'max_abs':max(map(abs,mean_diffs)),'rms':math.sqrt(sum(x*x for x in mean_diffs)/20)},'voltage_semantics':'FastSim recorded instant; Scilab voltage used over following 0.25 µs interval, selected using midpoint. Switch models and controller paths differ.'},indent=2))
