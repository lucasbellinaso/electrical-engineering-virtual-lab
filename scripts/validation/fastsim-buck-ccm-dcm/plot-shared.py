"""Compare the plant with shared PWM and the independently generated PWM edges."""
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

out = Path('comparison'); out.mkdir(exist_ok=True)
x = json.loads(Path('fastsim-1us.json').read_text())
a = np.genfromtxt('shared.csv', delimiter=',', names=True)
b = np.genfromtxt('omc-1us.csv', delimiter=',', names=True)
def clean(a):
    t = a['time']
    assert np.all(np.diff(t) >= 0)
    return a[np.r_[np.diff(t) > 0, True]]
a, b = clean(a), clean(b)
t = np.asarray(x['t']); valid = (t >= a['time'][0]) & (t <= a['time'][-1]); t = t[valid]
assert np.max(np.diff(a['time'])) < 5e-6 and a['time'][-1] >= .079998
il, vo = (np.asarray(x[k])[valid] for k in ('i','v'))
refi, refv = (np.interp(t, a['time'], a[k]) for k in ('iL','vo'))
st, sv = np.asarray(x['switchT']), np.asarray(x['switchV'])
# Closed-loop OMC duty is read at each midcycle (away from controller events).
Ts=100e-6
mid = (np.arange(800)+.5)*Ts
idx=np.searchsorted(b['time'], mid, side='right')-1
duty=b['duty'][idx]
ideal=np.empty(1600); ideal[0::2]=(np.arange(800)+duty/2)*Ts; ideal[1::2]=(np.arange(800)+1-duty/2)*Ts
assert len(st[1:]) == len(ideal)
diff=(st[1:]-ideal)*1e6
print('PWM independente: diferença de borda FastSim - OpenModelica, us: RMS %.6g, máx %.6g' % (np.sqrt(np.mean(diff**2)), np.max(np.abs(diff))))
for name,left,right in [('transitorio',.0295,.032),('ccm',.025,.0255),('dcm',.075,.0755),('global',0,.08)]:
    win=(t>=left)&(t<=right)
    print(f'{name} PWM comum: iL RMS {np.sqrt(np.mean((il[win]-refi[win])**2)):.9g} A, max {np.max(np.abs(il[win]-refi[win])):.9g} A; vo RMS {np.sqrt(np.mean((vo[win]-refv[win])**2)):.9g} V, max {np.max(np.abs(vo[win]-refv[win])):.9g} V')
    fig, axes=plt.subplots(5,1,figsize=(12,11),sharex=True,constrained_layout=True)
    # staircase at the actual common event times
    sel=(st>=left-0.0002)&(st<=right+0.0002)
    axes[0].step(st[sel]*1000,sv[sel],where='post',label='PWM comum',color='black'); axes[0].set_ylabel('PWM'); axes[0].set_ylim(-.15,1.2)
    for ax,y,z,label,unit in [(axes[1],il,refi,'iL','A'),(axes[2],vo,refv,'vo','V')]:
        ax.plot(t[win]*1000,z[win],label='OpenModelica',lw=1.3); ax.plot(t[win]*1000,y[win],label='FastSim',lw=1,ls='--'); ax.set_ylabel(f'{label} ({unit})'); ax.legend(loc='best')
    axes[3].plot(t[win]*1000,(il[win]-refi[win])*1000); axes[3].set_ylabel('ΔiL (mA)')
    axes[4].plot(t[win]*1000,(vo[win]-refv[win])*1000); axes[4].set_ylabel('Δvo (mV)'); axes[4].set_xlabel('Tempo (ms)')
    for ax in axes: ax.grid(alpha=.25); ax.set_xlim(left*1000,right*1000)
    fig.suptitle('Buck: FastSim × OpenModelica com PWM comum — '+name)
    fig.savefig(out/f'{name}.png',dpi=150); plt.close(fig)
fig, ax=plt.subplots(figsize=(12,3),constrained_layout=True)
ax.plot(ideal*1000,diff,'.',ms=2); ax.axhline(0,color='black',lw=.7); ax.axvline(30,color='red',ls='--'); ax.set(xlabel='Tempo (ms)',ylabel='Δ borda (µs)',title='Bordas do PWM independente: FastSim − OpenModelica'); ax.grid(alpha=.25)
fig.savefig(out/'bordas-pwm-independente.png',dpi=150)
