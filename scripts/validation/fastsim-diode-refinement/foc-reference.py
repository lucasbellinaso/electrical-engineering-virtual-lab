"""Independent event integration on exported, frozen FastSim circuit matrices.
This checks the locator/integrator, NOT the independent physical model assembly
or the motor coupling. It does not replace the OpenModelica replay of PR #316.
"""
import json,sys
import numpy as np
from scipy.integrate import solve_ivp
data=json.load(open(sys.argv[1]));out=[]
for index,r in enumerate(data['records']):
    if r.get('error'): continue
    A=np.array(r['A']);B=np.array(r['B']);C=np.array(r['C']).reshape(r['ny'],r['nx']);D=np.array(r['D']).reshape(r['ny'],r['nu']+1)
    x=np.array(r['x']);u=np.r_[r['u'],1.];b=B@u
    k=next(k for k,f in enumerate(r['forced']) if f>=0);d=r['guards'][k]
    row=d['cur'] if d['on'] else d['volt'];threshold=d['ih'] if d['on'] else d['vf']
    def event(t,state): return d['sign']*(C[row]@state+D[row]@u)-threshold
    event.terminal=True;event.direction=-1 if d['on'] else 1
    runs=[]
    for tol in [1e-8,1e-10,1e-12]:
      for max_step in [r['duration']/4,r['duration']/16]:
        sol=solve_ivp(lambda t,x:A@x+b,[0,r['duration']],x,method='Radau',jac=A,events=event,rtol=tol,atol=tol*.001,max_step=max_step)
        if not len(sol.t_events[0]):runs.append({'rtol':tol,'max_step':max_step,'error':'no root'});continue
        t=float(sol.t_events[0][0]);state=sol.y_events[0][0]
        left=C@state+D@u;right=np.array(r['rightC'])@state+np.array(r['rightD'])@u
        runs.append({'rtol':tol,'max_step':max_step,'event_offset_s':t,'current_error_ns':(r['currentSeconds']-t)*1e9,'bracket_error_ns':(r['refinedSeconds']-t)*1e9,'guard':event(t,state),'left':left.tolist(),'right':right.tolist(),
          'candidate_before_error':(np.array(r['candidateBefore'])-left).tolist(),'candidate_after_error':(np.array(r['candidateAfter'])-right).tolist()})
    out.append({'record':index,'device':d['id'],'base_time_approx':r['time'],'start_offset':r['start'],'runs':runs})
json.dump(out,open(sys.argv[2],'w'),indent=2)
for r in out:
    print(r['record'],r['device'],[(v.get('current_error_ns'),v.get('bracket_error_ns')) for v in r['runs']])
