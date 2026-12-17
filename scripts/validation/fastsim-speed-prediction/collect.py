"""Collect local compare.py logs into a portable, explicitly scoped result file."""
import json,sys
from pathlib import Path
if len(sys.argv)!=3:raise SystemExit('usage: collect.py LOG_DIRECTORY OUTPUT.json')
folder=Path(sys.argv[1]);out=[]
for window in ('0.02','0.1','0.6','0.9'):
 for mode in ('held','extrapolate'):
  for mech in ((10,) if window=='0.02' else (10,5,1)):
   name=f'pred-final-{window}-{mode}-{mech}.log' if mech==10 else f'pred-verify-{window}-{mode}-{mech}.log'
   raw=(folder/name).read_text();pos=raw.rfind('{\n  "speed_all_samples"')
   if pos<0:raise RuntimeError(f'missing result: {name}')
   item=json.loads(raw[pos:]);out.append({k:item[k] for k in ('step_us','mechanical_us','fastsim_mode','window_start_s','tolerance','matched_gate_transitions','gate_state_checks','metrics')})
Path(sys.argv[2]).write_text(json.dumps({'eevl_main':'c686029f936e983e0820ea20498434396483e283','scope':'2 ms windows, gates and initial states taken from each FastSim run, no engineering acceptance bounds','results':out},indent=2)+'\n')
