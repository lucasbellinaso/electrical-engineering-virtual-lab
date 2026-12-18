import csv,json,math,sys
with open(sys.argv[1]) as f: fast=json.load(f)
with open(sys.argv[2]) as f: rows=list(csv.DictReader(f))
t=[float(r['time']) for r in rows]; last=t[-1]
import bisect
results={}
for name,col in [('VM1','vdc'),('AM1','c_AM1.i'),('AM2','c_AM2.i'),('AM3','c_AM3.i')]:
 errors=[]
 for k,ts in fast['t'].items():
  if ts>last+1e-13:break
  j=bisect.bisect_right(t,ts+1e-15)-1
  if j<0:continue
  if j+1<len(t) and t[j+1]>t[j] and ts>t[j]:
   a=(ts-t[j])/(t[j+1]-t[j]); val=float(rows[j][col])*(1-a)+float(rows[j+1][col])*a
  else:val=float(rows[j][col])
  errors.append(val-fast['signals'][name][k])
 results[name]={'unit':'V' if name=='VM1' else 'A','samples':len(errors),'rms_difference':math.sqrt(sum(x*x for x in errors)/len(errors)),'maximum_absolute_difference':max(abs(x) for x in errors)}
print(json.dumps({'duration_s':last,'comparison_interval_s':[0,last],'comparison_step_s':2e-5,'comparison':'OpenModelica minus FastSim','signals':results,'qualification':'Partial startup only. The 300 ms run did not converge past approximately 1.365 ms; no full validation.'},indent=2))
