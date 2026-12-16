"""Compare independent-gate and FastSim-gate replay in the 2 ms FOC window."""
import bisect,csv,json,math,sys
if len(sys.argv)!=7:raise SystemExit('usage: compare_replay.py fast.csv independent.csv replay.csv replay-controls.csv original-controls.csv gate-schedule.csv')
with open(sys.argv[1]) as f:fast=list(csv.DictReader(f))
with open(sys.argv[2]) as f:ind=list(csv.reader(f))
with open(sys.argv[3]) as f:replay=list(csv.reader(f))
with open(sys.argv[4]) as f:controls=list(csv.reader(f))
with open(sys.argv[5]) as f:original=list(csv.reader(f))
with open(sys.argv[6]) as f:schedule=[[float(v) for v in row] for row in csv.reader(f)]
if len(fast)!=2001 or len(ind)!=2000 or len(replay)!=2000 or len(controls)!=6021 or len(original)!=6021:raise RuntimeError('unexpected data size')
# Replay begins only after the sample at 0.6 s: check earlier trajectory in both cases.
for i in range(6001):
 if any(abs(float(a)-float(b))>1e-10 for a,b in zip(controls[i],original[i])):raise RuntimeError(f'pre-replay trajectory changed at control sample {i}')
if len(schedule)!=241 or any(len(row)!=7 for row in schedule):raise RuntimeError('invalid gate schedule')
times=[row[0] for row in schedule]; checked=0
for row in replay:
 t=float(row[0]); idx=bisect.bisect_right(times,t+1e-14)-1
 if idx<0:raise RuntimeError('missing initial replay gates')
 g=schedule[idx][1:]
 if g[0]+g[1]>1 or g[2]+g[3]>1 or g[4]+g[5]>1:raise RuntimeError('gate overlap')
 # When both relevant legs are commanded on, the ideal replay voltage is known.
 if g[0]+g[1]==1 and g[2]+g[3]==1:
  if abs(float(row[5])-600*(g[0]-g[2]))>1e-8:raise RuntimeError(f'replay voltage does not follow prescribed gates at {t}')
  checked+=1
if checked<1000:raise RuntimeError(f'insufficient commanded-state checks: {checked}')
def calc(rows):
 values={k:[] for k in ('ia','ib','ic','vab')};large=[]
 for i,row in enumerate(rows):
  t=.6+i*1e-6
  if abs(float(fast[i]['time'])-t)>1e-10 or abs(float(row[0])-t)>1e-10:raise RuntimeError(f'grid {i}')
  for k,j in zip(values,(2,3,4,5)):
   error=float(fast[i][k])-float(row[j])
   if not math.isfinite(error):raise RuntimeError(f'nonfinite {k} {i}')
   values[k].append(error)
  if abs(values['vab'][-1])>100:large.append({'time_s':t,'fast_vab':float(fast[i]['vab']),'reference_vab':float(row[5]),'fast_ia':float(fast[i]['ia']),'reference_ia':float(row[2])})
 metrics={k:{'max_abs':max(map(abs,v)),'rms':math.sqrt(sum(x*x for x in v)/len(v))} for k,v in values.items()}
 metrics['three_phase_current_rms_A']=math.sqrt(sum(x*x for k in ('ia','ib','ic') for x in values[k])/(3*len(rows)))
 return {'metrics':metrics,'samples_above_100V':len(large),'large':large}
print(json.dumps({'samples':2000,'prescribed_gate_voltage_checks':checked,'common_gates':'replay of FastSim gate transitions within 0.6–0.602 s, split exactly at recorded event times','independent':calc(ind),'replay':calc(replay),'limitations':'different initial states, motor/switch and diode models; no claim of fully closed-loop replay'},indent=2))
