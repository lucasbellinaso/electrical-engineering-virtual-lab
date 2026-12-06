# Referência SciPy/NumPy para a correção do ptrim (controle clássico mal escalado, L·C ~ 5e-8 junto de 3e7).
# Uso: python3 scripts/reference/gen_ptrim_scaling.py  (na raiz do repositório)
import numpy as np, scipy.signal as ss, scipy.optimize as so, json
L=1000e-6;C=47e-6;Rmin=5;Rmax=10000;Vin=300;fsw=10000
Gp=([-1,2*fsw],[1,2*fsw])
def plant(R): return ([Vin],[L*C,L/R,1])
p1=np.abs(np.roots(plant(Rmin)[1]))
p1m=max(p1) if False else p1[0]
wz1=0.8*p1[0];wz2=wz1;wz3=1*p1[0];wp2=5*p1[0];k=5
def mul(*t):
    n=[1.];d=[1.]
    for a,b in t: n=np.polymul(n,a);d=np.polymul(d,b)
    return n,d
Gc=mul(([k],[1.]),([1/wz1,1],[1,0]),([1/wz2,1],[0,1]),([1/wz3,1],[1/wp2,1]))
out={}
for nm,R in (('nom',Rmin),('rmax',Rmax)):
    n,d=mul(Gc,Gp,plant(R))
    n=np.trim_zeros(n,'f');d=np.trim_zeros(d,'f')
    w=np.logspace(0,8,400001)
    _,h=ss.freqs(n,d,w)
    mag=np.abs(h);ph=np.unwrap(np.angle(h))
    # crossing |G|=1 (first, lowest freq? pick min |PM|)
    idx=np.where(np.diff(np.sign(mag-1))!=0)[0]
    res=[]
    for i in idx:
        f=lambda lw: abs(ss.freqs(n,d,[10**lw])[1][0])-1
        lw=so.brentq(f,np.log10(w[i]),np.log10(w[i+1]),xtol=1e-14)
        wc=10**lw;hh=ss.freqs(n,d,[wc])[1][0]
        pm=(np.degrees(np.angle(hh))+180)%360
        if pm>180: pm-=360
        res.append((wc,pm))
    # gm
    idp=np.where(np.diff(np.sign(np.imag(h)))!=0)[0]
    gms=[]
    for i in idp:
        f=lambda lw: np.imag(ss.freqs(n,d,[10**lw])[1][0])
        lw=so.brentq(f,np.log10(w[i]),np.log10(w[i+1]),xtol=1e-14)
        hh=ss.freqs(n,d,[10**lw])[1][0]
        if hh.real<0: gms.append((10**lw,1/abs(hh.real)))
    nc=np.polymul(n,[1]);dc=np.polyadd(d,n)
    pol=np.roots(dc)
    t=np.linspace(0,5e-3,200001)
    _,y=ss.step((n,dc),T=t)
    out[nm]=dict(num=n.tolist(),den=d.tolist(),pm=res,gm=gms,cl_den=dc.tolist(),cl_poles=[[z.real,z.imag] for z in pol],t=t.tolist(),y=y.tolist())
for v in out.values():   # step exato (scipy lsim ZOH em grade fina) a cada 5e-4 s, em t = 0..5e-3
    v['t']=v['t'][::20000]; v['y']=v['y'][::20000]
out['meta']=dict(numpy=np.__version__,scipy=__import__('scipy').__version__,gerador='scripts/reference/gen_ptrim_scaling.py',
  nota='polinomios por np.polymul sem corte de coeficientes pequenos; margens por brentq sobre ss.freqs; passo por ss.step')
json.dump(out,open('tests/fixtures/core-ptrim-scaling.json','w'),indent=1)
