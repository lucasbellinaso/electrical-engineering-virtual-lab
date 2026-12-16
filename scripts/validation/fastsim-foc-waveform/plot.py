"""Plot a three-PWM-period detail from the compared sampled waveforms."""
import csv,sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
if len(sys.argv)!=4:raise SystemExit('usage: plot.py fast.csv reference.csv output.svg')
with open(sys.argv[1]) as f:fast=list(csv.DictReader(f))
with open(sys.argv[2]) as f:ref=list(csv.reader(f))
if len(fast)!=2001 or len(ref)!=2000:raise ValueError('unexpected data lengths')
idx=[i for i in range(2000) if .6004-1e-12<=float(fast[i]['time'])<.6007-1e-12]
t=[(float(fast[i]['time'])-.6)*1e3 for i in idx]
a=[float(fast[i]['ia']) for i in idx];b=[float(ref[i][2]) for i in idx]
v=[float(fast[i]['vab']) for i in idx];w=[float(ref[i][5]) for i in idx]
fig,ax=plt.subplots(3,1,figsize=(9,7.6),sharex=True,constrained_layout=True)
ax[0].plot(t,a,label='FastSim, amostras a 1 µs',lw=1.3);ax[0].plot(t,b,label='Scilab, referência 0,25 µs',lw=1.0,ls='--');ax[0].set_ylabel('Corrente ia (A)');ax[0].legend(loc='best')
ax[1].plot(t,[1000*(a[i]-b[i]) for i in range(len(a))],color='#7d3378');ax[1].set_ylabel('Δ corrente ia (mA)');ax[1].axhline(0,color='#888',lw=.6)
ax[2].plot(t,v,'.',ms=2,label='FastSim, instante');ax[2].plot(t,w,'.',ms=1.8,label='Scilab, subintervalo seguinte');ax[2].set_ylabel('Tensão vab (V)');ax[2].set_xlabel('Tempo após 0,6 s (ms)');ax[2].legend(loc='best')
for a in ax:a.grid(alpha=.25)
fig.suptitle('Controle em malha fechada — detalhe após degrau de carga')
fig.savefig(sys.argv[3],metadata={'Date':None});plt.close(fig)
