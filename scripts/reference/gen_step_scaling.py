# Referência mpmath (80 dígitos) do degrau ZOH de tf mal escalado (fix-step). Uso: python3 scripts/reference/gen_step_scaling.py na raiz; exige tests/fixtures/core-ptrim-scaling.json.
import json, sys, mpmath as mp
mp.mp.dps=80
def stepref(num, den, t):
    den=[mp.mpf(x) for x in den]; num=[mp.mpf(x) for x in num]
    n=len(den)-1; a=[x/den[0] for x in den]
    num=[mp.mpf(0)]*(n+1-len(num))+num; b=[x/den[0] for x in num]
    D=b[0]
    A=mp.zeros(n,n); 
    for j in range(n): A[0,j]=-a[j+1]
    for i in range(1,n): A[i,i-1]=1
    B=mp.zeros(n,1); B[0]=1
    C=mp.zeros(1,n)
    for j in range(n): C[0,j]=b[j+1]-D*a[j+1]
    out=[]
    for tk in t:
        tk=mp.mpf(tk)
        M=mp.zeros(n+1,n+1)
        for i in range(n):
            for j in range(n): M[i,j]=A[i,j]*tk
            M[i,n]=B[i]*tk
        E=mp.expm(M)
        x=E[:n,n]
        out.append(float((C*x)[0]+D))
    return out
if __name__=='__main__':
    r=json.load(open('/home/claude/wt-fix-step/tests/fixtures/core-ptrim-scaling.json'))
    res={}
    for nm in ('nom','rmax'):
        n=r[nm]['num']; d=r[nm]['cl_den']
        # cl num = num (feedback unitário); den = d
        t=[5e-3*k/10 for k in range(11)]
        res[nm]=dict(t=t,y=stepref(n,d,t))
        print(nm, res[nm]['y'])
    json.dump(res,open('tests/fixtures/core-step-scaling-mpmath.json','w'))
