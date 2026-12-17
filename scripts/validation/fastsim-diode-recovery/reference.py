"""Independent propagation of the captured FastSim continuous matrices. Run from repository root."""
import json
import subprocess
import mpmath as mp

mp.mp.dps = 60
models = subprocess.check_output(['node', '--input-type=module', '-e', """
import {createNetwork} from './assets/js/fastsim/network.js';
import {readFileSync} from 'node:fs';
const foc=JSON.parse(readFileSync('tests/fixtures/fastsim-diode-foc.json'));
const dab=JSON.parse(readFileSync('tests/fixtures/fastsim-dab-extinction.json'));
for (const id of ['MQ6','MQ7']) {
  const n=createNetwork(dab.spec);
  const {x,u,duration,sw,diodes}=dab;
  console.log(JSON.stringify([{id,x,u,duration},n.outputIndex(id+'.i'),n.continuousModel(sw,diodes)]));
}
const {spec,cases}=foc;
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
    guess = (end/2, end) if 'roff' in case else (end/8, end/4)
    root = mp.findroot(current, guess)
    assert 0 < root < end and abs(current(root)) < mp.mpf('1e-45')
    print(case['id'], case.get('roff', 'DAB'), mp.nstr(root, 19))
