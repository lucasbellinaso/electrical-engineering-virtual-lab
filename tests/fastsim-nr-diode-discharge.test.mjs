import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';

// Descarga de um capacitor com resistência série (rser) sobre um diodo e um resistor não linear por partes (NR), no motor de rede do Fast Sim.
// O diodo (Vf = 0,7 V) fica bloqueado enquanto a tensão no nó está abaixo de Vf. O NR tem três pontos (0; 0,69; 2 V) e portanto dois segmentos, com
// vértice em 0,69 V. Em cada segmento j (i = s v + o) o nó satisfaz v = vc − R i, logo dvc/dt = −(s vc + o) / (C (1 + R s)): uma exponencial.
// A solução analítica por trechos troca de segmento no instante em que v chega ao vértice. O motor é comparado a ela em instantes de fim de passo.

const R = 1, CAP = 1e-6, VF = 0.7, X = [0, 0.69, 2], Y = [0, 0.069, 1.379];
const seg = (j) => { const s = (Y[j + 1] - Y[j]) / (X[j + 1] - X[j]); return { s, o: Y[j] - s * X[j] }; };
const terminal = (vc, j) => { const { s, o } = seg(j); return (vc - R * o) / (1 + R * s); };

/** Solução analítica por trechos (diodo bloqueado): tensão do capacitor e do nó em T, e o instante da mudança de segmento (Infinity se não houver). */
function analytic(vc0, T) {
  let vc = vc0, t = 0, j = terminal(vc0, 1) >= X[1] ? 1 : 0, tSwitch = Infinity;
  while (t < T) {
    const { s, o } = seg(j), tau = CAP * (1 + R * s) / s, vinf = -o / s;
    let dt = T - t;
    if (j > 0) {
      const vcb = X[j] * (1 + R * s) + R * o;   // tensão do capacitor para a qual o nó chega ao vértice inferior do segmento
      if (vc > vcb && vinf < vcb) { const tb = tau * Math.log((vc - vinf) / (vcb - vinf)); if (tb < dt) { t += tb; vc = vcb; j--; if (tSwitch === Infinity) tSwitch = t; continue; } }
    }
    vc = vinf + (vc - vinf) * Math.exp(-dt / tau); t += dt;
  }
  return { vc, v: terminal(vc, j), j, tSwitch };
}

const elements = (v0) => [
  { id: 'C', kind: 'C', a: '1', b: '0', value: CAP, v0, rser: R },
  { id: 'D', kind: 'D', a: '1', b: '0', vf: VF, ron: 0.01, roff: 1e6 },
  { id: 'N', kind: 'NR', a: '1', b: '0', x: X, y: Y, gmin: 0 }
];
/** Roda n passos de dt; devolve, por passo, o instante, vc, as saídas [iD, vD, iN, vN] (fim do passo) e o estado dos diodos. Como o motor do Fast Sim, avalia as saídas em t = 0. */
function run(v0, dt, T, opts = {}) {
  const s = createNetwork({ elements: elements(v0) }).stepper(dt, opts), x = new Float64Array([v0]), out = new Float64Array(4), rows = [];
  s.output(x, [], out);
  rows.push({ t: 0, vc: v0, out: Array.from(out) });
  const n = Math.round(T / dt);
  for (let k = 1; k <= n; k++) { s.step(x, [], [], out); rows.push({ t: k * dt, vc: x[0], out: Array.from(out) }); }
  return rows;
}

test('caso reportado (v0 = 0,7789 V, dt = 10 µs): o diodo permanece bloqueado e a tensão final é a analítica, não 0,6357 V', () => {
  const rows = run(0.7789, 1e-5, 1e-5), a = analytic(0.7789, 1e-5);
  assert.ok(Math.abs(rows[1].out[1] - a.v) < 1.5e-4, `v = ${rows[1].out[1]}, analítica ${a.v}`);
  assert.ok(Math.abs(rows[1].vc - a.vc) < 1.5e-4, `vc = ${rows[1].vc}, analítica ${a.vc}`);
  for (const r of rows) assert.ok(r.out[0] > -1e-6 && r.out[0] < 1e-5, `corrente do diodo ${r.out[0]} A: deveria estar bloqueado (só fuga v/roff)`);
  // com a tolerância de ciclo zero o resultado é o mesmo (nada depende de aceitar uma configuração aproximada)
  const z = run(0.7789, 1e-5, 1e-5, { cycleTol: 0 });
  assert.ok(Math.abs(z[1].out[1] - rows[1].out[1]) < 1e-9, `cycleTol=0: ${z[1].out[1]} vs ${rows[1].out[1]}`);
});

test('condições iniciais próximas de Vf e passos de 10 µs a 1 µs: erro limitado e menor com dt menor; nunca corrente reversa no diodo', () => {
  for (const v0 of [0.7789, 0.7785, 0.775, 0.77, 0.765, 0.76]) {
    const err = {};
    for (const dt of [1e-5, 5e-6, 2e-6, 1e-6]) {
      const rows = run(v0, dt, 1e-5), a = analytic(v0, 1e-5);
      err[dt] = Math.abs(rows[rows.length - 1].out[1] - a.v);
      assert.ok(err[dt] < 1.5e-4, `v0=${v0} dt=${dt}: erro ${err[dt]} V`);
      for (const r of rows) assert.ok(r.out[0] > -1e-6, `v0=${v0} dt=${dt} t=${r.t}: corrente reversa no diodo ${r.out[0]} A`);
    }
    assert.ok(err[1e-6] < 5e-6, `v0=${v0}: com dt = 1 µs o erro é ${err[1e-6]} V`);
    assert.ok(err[1e-6] <= err[1e-5] + 1e-9, `v0=${v0}: o erro não pode crescer com a redução de dt (${err[1e-6]} > ${err[1e-5]})`);
  }
});

test('descarga completa por trechos (30 µs, passando pelo vértice do NR): tensão do nó e do capacitor em vários instantes contra a solução analítica e o instante da mudança de segmento', () => {
  for (const dt of [2e-6, 1e-6, 2.5e-7]) {
    const rows = run(0.7789, dt, 3e-5);
    const tol = dt >= 2e-6 ? 1.5e-4 : dt >= 1e-6 ? 1e-4 : 2e-5;
    for (const r of rows) {
      if (r.t === 0) continue;
      const a = analytic(0.7789, r.t);
      assert.ok(Math.abs(r.out[1] - a.v) < tol, `dt=${dt} t=${r.t}: v ${r.out[1]} vs ${a.v}`);
      assert.ok(Math.abs(r.vc - a.vc) < tol, `dt=${dt} t=${r.t}: vc ${r.vc} vs ${a.vc}`);
    }
    // o instante em que o nó cruza 0,69 V: o primeiro passo do motor com tensão abaixo do vértice deve estar a no máximo um passo do analítico
    const ref = analytic(0.7789, 3e-5).tSwitch, first = rows.find((r) => r.out[1] < X[1] - 1e-9);
    assert.ok(first && Math.abs(first.t - ref) <= dt + 1e-12, `dt=${dt}: mudança de segmento em ${first && first.t} s, analítica em ${ref} s`);
  }
});

test('balanço de energia nos passivos: a energia do capacitor só diminui e é igual à dissipada em rser, diodo e NR (nenhuma geração artificial), com o diodo bloqueado e conduzindo', () => {
  for (const [v0, dt] of [[0.7789, 1e-5], [0.7789, 1e-6], [0.7789, 1e-7], [0.765, 2e-6], [0.765, 1e-7], [0.9, 1e-6], [0.9, 1e-7], [1.2, 1e-6], [1.2, 1e-7], [0.9, 1e-5]]) {
    const rows = run(v0, dt, 6e-5);
    // i do capacitor: soma das correntes do diodo e do NR (ramos em paralelo no nó); potência dissipada = v·(iD + iN) + R·i² no passo (trapézio)
    const power = (r) => { const i = r.out[0] + r.out[2]; return r.out[1] * i + R * i * i; };
    const energy = (r) => 0.5 * CAP * r.vc * r.vc;
    let dissipated = 0;
    for (let k = 1; k < rows.length; k++) {
      assert.ok(rows[k].vc <= rows[k - 1].vc + 1e-12, `v0=${v0} dt=${dt} t=${rows[k].t}: a tensão do capacitor não pode subir (${rows[k - 1].vc} → ${rows[k].vc})`);
      assert.ok(energy(rows[k]) <= energy(rows[k - 1]) + 1e-15, `v0=${v0} dt=${dt} t=${rows[k].t}: energia gerada artificialmente`);
      assert.ok(power(rows[k]) >= -1e-9, `v0=${v0} dt=${dt} t=${rows[k].t}: potência dissipada negativa ${power(rows[k])} W`);
      dissipated += (k === 1 ? power(rows[1]) : 0.5 * (power(rows[k]) + power(rows[k - 1]))) * dt;   // em t = 0 o estado do diodo ainda não foi resolvido: o 1º passo usa a potência do fim dele
    }
    const stored = energy(rows[0]) - energy(rows[rows.length - 1]);
    if (dt <= 1e-7) assert.ok(Math.abs(stored - dissipated) <= 0.02 * stored + 1e-12,   // fechamento do balanço: o trapézio só é preciso com dezenas de passos por constante de tempo (τ ≈ 2 µs); com dt maior só valem as desigualdades acima
       `v0=${v0} dt=${dt}: energia cedida pelo capacitor ${stored} J, dissipada ${dissipated} J`);
  }
});

test('diodo conduzindo: com o nó acima de Vf a corrente do diodo é positiva e a tensão fica a Vf + ron·i; ao descer abaixo de Vf ele bloqueia sem corrente reversa', () => {
  const rows = run(1.2, 1e-6, 6e-5);
  let on = 0;
  for (const r of rows.slice(1)) {   // t = 0: as saídas iniciais não resolvem o estado dos diodos (isso é feito no primeiro passo)
    const iD = r.out[0], vD = r.out[1];
    assert.ok(iD > -1e-6, `t=${r.t}: corrente reversa ${iD} A`);
    if (iD > 1e-6) { on++; assert.ok(Math.abs(vD - (VF + 0.01 * iD)) < 1e-3 * (1 + Math.abs(vD)), `t=${r.t}: conduzindo com v = ${vD}, esperado ${VF + 0.01 * iD}`); }
    else assert.ok(vD < VF + 1e-3, `t=${r.t}: bloqueado com v = ${vD} acima de Vf`);
  }
  assert.ok(on > 0, 'o diodo conduz no início');
  assert.ok(rows[rows.length - 1].out[1] < VF, 'ao final o nó está abaixo de Vf');
});
