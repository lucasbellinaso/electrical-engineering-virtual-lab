import json,sys,numpy as np,matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
d=json.load(open(sys.argv[1]));W=2*np.pi*60;DT=5e-5;N=int(round(1/60/DT));T0=0.3;Vn=13800
arr=lambda x:np.array([x[str(i)] for i in range(len(x))]) if isinstance(x,dict) else np.array(x)
S={k:arr(v) for k,v in d['emt']['signals'].items()};r={k:np.array(v) for k,v in d['rms']['signals'].items()};rt=np.array(d['rms']['time'])
def ph(x):
    t=np.arange(len(x))*DT;return np.convolve(x*np.exp(-1j*W*t),np.ones(N)/N*2,'valid')
a=np.exp(2j*np.pi/3);V=(ph(S['va'])+a*ph(S['vb'])+a*a*ph(S['vc']))/3;t=np.arange(len(V))*DT+(N-1)/2*DT
Vm=np.abs(V)*np.sqrt(3/2)/Vn;Va=np.degrees(np.angle(V*np.exp(-1j*-np.pi/2)))
th=np.unwrap(S['G.theta']);tt=np.arange(len(th))*DT;de=np.degrees(th-W*tt);w=S['G.w'];dw=w/(W/2)-1
rd=np.degrees(r['G.delta']);
ref=(rt>0.2)&(rt<0.29)
series=[('Tensão da barra (pu de 13,8 kV)',t,Vm,rt,r['INV1.vmag']),('Ângulo da tensão da barra (°)',t,Va,rt,np.degrees(r['INV1.vang'])),
 ('Ângulo do rotor, variação (°)',tt,de-np.mean(np.interp(rt[ref],tt,de)),rt,rd-np.mean(rd[ref])),('Velocidade do rotor (pu − 1)',tt,dw,rt,r['G.speed'])]
fig,ax=plt.subplots(len(series),1,figsize=(9,10),sharex=True)
m=(rt>=0.1)&(abs(rt-T0)>1/60)&(abs(rt-T0-0.06)>1/60)
for q,(lab,t1,y1,t2,y2) in zip(ax,series):
    q.plot(t1,y1,lw=1.3,label='EMT trifásica (seq. positiva, DFT 60 Hz)');q.plot(t2,y2,'--',lw=1.3,label='RMS fasorial (fonte shunt de tensão)');q.set_ylabel(lab,fontsize=8);q.grid(alpha=.3)
    ev=np.interp(rt,t1,y1);err=(ev-y2)[m];print(f'{lab:52s} máx|erro| {np.max(np.abs(err)):.4g}  eficaz {np.sqrt(np.mean(err**2)):.4g}  excursão RMS {np.ptp(y2[m]):.4g}')
ax[0].legend(fontsize=8);ax[0].set_title('Falta trifásica de 60 ms (Rf = 5 Ω) no terminal da máquina, com inversor de tensão (R = 0,01 pu, X = 0,12 pu) na barra do meio',fontsize=10);ax[-1].set_xlabel('t (s)');fig.tight_layout();fig.savefig(sys.argv[2],dpi=110)
