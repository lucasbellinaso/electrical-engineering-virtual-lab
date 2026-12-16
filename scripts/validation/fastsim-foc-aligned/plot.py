"""Plot the residual dead-time event from the recorded data."""
import csv,sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
if len(sys.argv)!=5:raise SystemExit('usage: plot.py fast.csv aligned-modelica.csv ideal-scilab-replay.csv output.svg')
with open(sys.argv[1]) as f:fast=list(csv.DictReader(f))
with open(sys.argv[2]) as f:ref={round(float(row['time']),12):row for row in csv.DictReader(f)}
with open(sys.argv[3]) as f:ideal=list(csv.reader(f))
idx=range(1635,1650);t=[(float(fast[i]['time'])-.6016)*1e6 for i in idx]
fig,ax=plt.subplots(2,1,sharex=True,figsize=(9,6),constrained_layout=True)
series=[('FastSim',[float(fast[i]['vab']) for i in idx],'o-'),('OpenModelica alinhado',[float(ref[round(i*1e-6,12)]['vab']) for i in idx],'x--'),('Scilab, diodo ideal',[float(ideal[i][5]) for i in idx],'.:')]
for label,y,style in series:ax[0].plot(t,y,style,label=label,markersize=3)
for label,y,style in [('FastSim',[float(fast[i]['ia'])*1e3 for i in idx],'o-'),('OpenModelica alinhado',[float(ref[round(i*1e-6,12)]['ia'])*1e3 for i in idx],'x--'),('Scilab, diodo ideal',[float(ideal[i][2])*1e3 for i in idx],'.:')]:ax[1].plot(t,y,style,label=label,markersize=3)
ax[0].set_ylabel('Tensão vab (V)');ax[1].set_ylabel('Corrente ia (mA)');ax[1].set_xlabel('Tempo após 0.6016 s (µs)');ax[0].legend();
for a in ax:a.grid(alpha=.25)
fig.suptitle('Tempo morto com portas gravadas — amostras de 1 µs')
fig.savefig(sys.argv[4],metadata={'Date':None});plt.close(fig)
