"""Plot sampled waveforms; switching voltages are samples, not reconstructed events."""
import csv,json,sys
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
if len(sys.argv)!=4: raise SystemExit('usage: plot.py LOG_DIR scilab-wave.csv output.svg')
logs,wave_path,out=map(Path,sys.argv[1:])
with wave_path.open() as f: wave=list(csv.reader(f))
if len(wave)!=6000: raise ValueError('expected 6000 waveform samples')
fig,axes=plt.subplots(3,2,figsize=(12,8.4),layout='constrained')
for n,(win,title) in enumerate([(0.1,'Aceleração'),(0.6,'Degrau de carga'),(0.9,'Regime com carga')]):
 s=(logs/f'omc-{win}-1.log').read_text(); d=json.loads(s[s.rfind('{\n  "speed_all_samples"'):]);root=Path(d['workdir'])
 with (root/'fast.csv').open() as f: fast=list(csv.DictReader(f))[:2000]
 ref=wave[n*2000:(n+1)*2000];x=[i/1000 for i in range(2000)]
 axes[n,0].plot(x,[float(r['ia']) for r in fast],label='FastSim',linewidth=1.3)
 axes[n,0].plot(x,[float(r[2]) for r in ref],label='Scilab',linewidth=.9,linestyle='--')
 axes[n,0].set_ylabel(title+'\nCorrente a (A)')
 axes[n,1].scatter(x[::5],[float(r['vab']) for r in fast][::5],s=2,label='FastSim',alpha=.5)
 axes[n,1].scatter(x[::5],[float(r[5]) for r in ref][::5],s=2,label='Scilab',alpha=.5)
 axes[n,1].set_ylabel('Tensão ab (V)')
 for ax in axes[n]: ax.grid(alpha=.2);ax.set_xlabel('Tempo desde início da janela (ms)')
axes[0,0].legend(loc='best');axes[0,1].legend(loc='best')
fig.suptitle('Malha fechada: corrente a 1 µs; tensão exibida a 5 µs, sem reconstruir bordas')
fig.savefig(out)
