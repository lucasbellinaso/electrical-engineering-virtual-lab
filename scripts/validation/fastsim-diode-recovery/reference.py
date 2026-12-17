"""Independent propagation of the captured FastSim continuous matrices. Run from repository root."""
import json
import subprocess
import mpmath as mp

mp.mp.dps = 60
models = subprocess.check_output(['node', '--input-type=module', '-e', """
import {createNetwork} from './assets/js/fastsim/network.js';
import {readFileSync} from 'node:fs';
const {spec,cases}=JSON.parse(readFileSync('tests/fixtures/fastsim-diode-foc.json'));
for (const c of cases) {
  for (const e of spec.elements) if (e.kind==='IGBTD') e.roff=c.roff;
  const n=createNetwork(spec);
  console.log(JSON.stringify([c,n.outputIndex(c.id+'.i'),n.continuousModel(c.sw,c.diodes)]));
}
"""], text=True)
for case, idx, model in map(json.loads, models.splitlines()):
    x, u = mp.matrix(case['x']), mp.matrix(case['u'] + [1])
    A = mp.matrix(model['A'])
    f = mp.matrix(model['B']) * u
    C = mp.matrix([model['C'][idx]])
    g = (mp.matrix([model['D'][idx]]) * u)[0]
    # Homogeneous augmented system, last state constant at one.
    n = len(x)
    M = mp.matrix(n+1)
    M[:n,:n] = A
    M[:n,n] = f
    initial = mp.matrix(case['x'] + [1])
    def current(t):
        return (C * (mp.expm(M*t)*initial)[:n,:])[0] + g
    end = mp.mpf(case['duration'])
    assert current(0) < 0 < current(end)
    root = mp.findroot(current, (end/2, end))
    assert 0 < root < end and abs(current(root)) < mp.mpf('1e-45')
    print(case['id'], case['roff'], mp.nstr(root, 19))
