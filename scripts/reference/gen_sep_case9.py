"""Independent polar-coordinate power-flow reference for MATPOWER case9 (6.0).
Data: https://matpower.org/docs/ref/matpower6.0/case9.html
Reproduce: python scripts/reference/gen_sep_case9.py
Requires NumPy and SciPy only during development.
"""
import json
from pathlib import Path
import numpy as np
import scipy
from scipy.optimize import root

# Numerical input data transcribed from the public case9 table; total 100 MVA.
lines = [
    (1,4,0,.0576,0),(4,5,.017,.092,.158),(5,6,.039,.17,.358),
    (3,6,0,.0586,0),(6,7,.0119,.1008,.209),(7,8,.0085,.072,.149),
    (8,2,0,.0625,0),(8,9,.032,.161,.306),(9,4,.01,.085,.176),
]
p = np.array([0,1.63,.85,0,-.9,0,-1,0,-1.25])
q = np.array([0,0,0,0,-.3,0,-.35,0,-.5])
Y = np.zeros((9,9),dtype=complex)
for f,t,r,x,b in lines:
    y=1/complex(r,x)
    Y[f-1,f-1] += y+1j*b/2
    Y[t-1,t-1] += y+1j*b/2
    Y[f-1,t-1] -= y
    Y[t-1,f-1] -= y

def state(x):
    angle=np.r_[0,x[:8]]
    vm=np.r_[1,1,1,x[8:]]
    V=vm*np.exp(1j*angle)
    S=V*np.conj(Y@V)
    return V,S

def mismatch(x):
    V,S=state(x)
    return np.r_[S.real[1:]-p[1:],S.imag[3:]-q[3:]]

result=root(mismatch,np.r_[np.zeros(8),np.ones(6)],tol=1e-11)
if not result.success or np.max(np.abs(mismatch(result.x)))>1e-10:
    raise RuntimeError(result.message)
V,S=state(result.x)
def pairs(values):
    return [[float(v.real),float(v.imag)] for v in values]
fixture={"source":"https://matpower.org/docs/ref/matpower6.0/case9.html",
         "reference":{"numpy":np.__version__,"scipy":scipy.__version__,
                      "method":"scipy.optimize.root (hybr), polar mismatch",
                      "residual":float(np.max(np.abs(mismatch(result.x))))},
         "baseMVA":100,"branches":lines,"p":p.tolist(),"q":q.tolist(),
         "voltage":pairs(V),"power":pairs(S)}
out=Path(__file__).resolve().parents[2]/'tests'/'fixtures'/'sep-case9.json'
out.write_text(json.dumps(fixture,indent=2)+'\n',encoding='utf-8')
print(out,fixture["reference"])
