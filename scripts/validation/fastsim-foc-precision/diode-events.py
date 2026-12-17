"""Report isolated diode-state changes at shared accepted-substep boundaries."""
import json,math,sys
from pathlib import Path
if len(sys.argv)!=3:raise SystemExit('usage: diode-events.py observed.csv baseline.csv')
p,baseline=map(Path,sys.argv[1:])
if p.read_bytes()!=baseline.read_bytes() or Path(str(p)+'.gates.json').read_bytes()!=Path(str(baseline)+'.gates.json').read_bytes():raise RuntimeError('observer changed waveform or gates')
segments=json.loads(Path(str(p)+'.segments.json').read_text());m={n:s['out'] for s in segments[0]['sensors'] for r in segments[0]['records'] if r['sig']==s['sig'] for n in r['names']}; events=[];gate_events=0;simultaneous=0
for a,b in zip(segments,segments[1:]):
 if abs(a['end']-b['start'])>2e-14:continue
 changes=[{'id':a['diodeIds'][i],'before':u,'after':v} for i,(u,v) in enumerate(zip(a['diodes'],b['diodes'])) if u!=v]
 if a['switches']!=b['switches']:
  gate_events+=1;simultaneous+=bool(changes);continue
 if not changes:continue
 event={'time_s':a['end'],'diodes':changes,'switch_states':a['switches'],'signals':{}}
 for name in ('AM1','AM2','AM3','VM1'):
  left,right=a['v1'][m[name]],b['v0'][m[name]]
  if not math.isfinite(left) or not math.isfinite(right):raise RuntimeError('nonfinite boundary')
  event['signals'][name]={'before':left,'after':right}
 events.append(event)
print(json.dumps({'gate_boundaries':gate_events,'boundaries_with_gate_and_diode_changes':simultaneous,'diode_only_boundaries':events},indent=2))
