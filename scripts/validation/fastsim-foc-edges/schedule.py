"""Export six recorded FastSim gate states at each transition in the window."""
import bisect,csv,json,sys
if len(sys.argv)!=3:raise SystemExit('usage: schedule.py fast.gates.json schedule.csv')
with open(sys.argv[1]) as f:g=json.load(f)
names=[f'Q{i}' for i in range(1,7)]
if set(g)!=set(names):raise RuntimeError('missing switches')
states=[];events=[]
for j,k in enumerate(names):
 t=g[k]['time'];v=g[k]['state'];i=bisect.bisect_right(t,.6+1e-13)-1
 if i<0:raise RuntimeError('missing initial state')
 states.append(v[i])
 for time,state in zip(t[i+1:],v[i+1:]):
  if time>=.602-1e-13:break
  if time>.6+1e-13:events.append((time,j,state))
events.sort();timeline=[(.6,*states)];i=0
while i<len(events):
 t=events[i][0]
 while i<len(events) and abs(events[i][0]-t)<1e-14:
  _,q,v=events[i];states[q]=v;i+=1
 for q in (0,2,4):
  if states[q] and states[q+1]:raise RuntimeError(f'shoot-through {t} phase {q//2}')
 timeline.append((t,*states))
if len(events)!=240:raise RuntimeError(f'expected 240 transitions, got {len(events)}')
with open(sys.argv[2],'w',newline='') as f:csv.writer(f).writerows(timeline)
print(f'{len(events)} transitions in {len(timeline)-1} time points, plus initial state')
