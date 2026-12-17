"""Independent circuit equations: no FastSim matrices or trajectories as input.
SciPy DOP853 locates its own terminal current/voltage condition. Analytic roots
provide an additional check on reference tolerance sensitivity.
"""
import json, sys, platform
import numpy as np
import scipy
from scipy.integrate import solve_ivp

data = json.load(open(sys.argv[1]))
references = {}
for kind in ['off', 'on']:
    if kind == 'off':
        fun = lambda t, x: [(-11 - 2.01*x[0])/1e-3]
        event = lambda t, x: x[0]
        x0 = [.02]
        exact = np.log1p(.02*2.01/11)*1e-3/2.01
    else:
        fun = lambda t, x: [((10-x[0])/10-x[0]/1e9)/1e-6]
        event = lambda t, x: x[0]-1
        x0 = [0]
        eq = 10/(1+10/1e9)
        exact = -np.log1p(-1/eq)*1e-6/(.1+1e-9)
    event.terminal = True
    refs = []
    for tol in [1e-8, 1e-10, 1e-12]:
        for max_step in [1e-6, .25e-6, .0625e-6]:
            s = solve_ivp(fun, [0,8e-6], x0, method='DOP853',rtol=tol,atol=tol*.01,events=event,max_step=max_step,dense_output=True)
            t = float(s.t_events[0][0]); state = float(s.y_events[0][0][0])
            refs.append({'rtol':tol,'max_step':max_step,'time':t,'analytic_error_s':t-exact,'state':state})
    references[kind] = {'analytic_time':exact,'runs':refs}

summary=[]
for kind in ['off','on']:
    for variant in ['current','bracket']:
        rows=[r for r in data['results'] if r['kind']==kind and r['variant']==variant and 'magScale' in r]
        errors=[]; before=[]; after=[]
        expected_before=np.array([0.,1.]) if kind=='off' else np.array([1e-9,1.])
        expected_after=np.array([0.,0.]) if kind=='off' else np.array([0.,1.])
        for r in rows:
            if r.get('events'):
                e=r['events'][0]
                errors.append(abs(e['time']-references[kind]['analytic_time']))
                before.append(abs(np.array(e['before'])-expected_before))
                after.append(abs(np.array(e['after'])-expected_after))
        summary.append({'kind':kind,'variant':variant,'runs':len(rows),'failed':sum('error' in r for r in rows),'missing_event':sum(not r.get('events') for r in rows),'max_time_error_s':max(errors),'max_before_error_I_V':np.max(before,axis=0).tolist(),'max_after_error_I_V':np.max(after,axis=0).tolist()})
out={'python':platform.python_version(),'scipy':scipy.__version__,'references':references,'summary':summary}
json.dump(out,open(sys.argv[2],'w'),indent=2)
print(json.dumps(summary,indent=2))
