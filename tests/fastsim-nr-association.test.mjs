import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';

// Resistores não lineares (NR, tabela linear por partes) em associações série/paralelo. A referência é independente do motor:
// cada ramo é uma função monótona i(v) e a árvore é resolvida por bisseção (série: mesma corrente, tensões somam; paralelo: mesma tensão,
// correntes somam). O motor precisa dar o mesmo resultado em `output()`, `step()` e `stepEvents()`, com `stepper` novo ou reutilizado.

// ---- caso mínimo reportado (regressão do aceite de "retorno ao segmento anterior" como solução de vértice) ----
const X = [0, 1, 2, 3, 4, 5];
const minimal = () => [
  { kind: 'V', id: 'V', a: '2', b: '0', input: 0 },
  { kind: 'NR', id: 'A', a: '1', b: '0', x: X, y: [0, 100, 100.1, 101.1, 111.1, 111.2], gmin: 0 },
  { kind: 'NR', id: 'B', a: '2', b: '1', x: X, y: [0, 10, 110, 110.1, 110.2, 111.2], gmin: 0 }
];

test('NR em série com patamares: output(), step() e stepEvents() dão a solução exata, sem aceitar retorno de segmento como vértice', () => {
  const I = 100.198019801980198, VA = 2.098019801980198, VB = 1.901980198019802;
  const check = (out, nome) => {
    assert.ok(Math.abs(out[0] - I) < 1e-9 * I, `${nome}: I_A ${out[0]}`);
    assert.ok(Math.abs(out[2] - I) < 1e-9 * I, `${nome}: I_B ${out[2]}`);
    assert.ok(Math.abs(out[1] - VA) < 1e-9, `${nome}: V_A ${out[1]}`);
    assert.ok(Math.abs(out[3] - VB) < 1e-9, `${nome}: V_B ${out[3]}`);
  };
  const net = createNetwork({ elements: minimal() });
  let out = new Float64Array(4);
  net.stepper(1e-5).output([], [4], out); check(out, 'output (stepper novo)');
  out = new Float64Array(4); net.stepper(1e-5).step(new Float64Array(0), [4], [], out); check(out, 'step (stepper novo)');
  out = new Float64Array(4); net.stepper(1e-5).stepEvents(new Float64Array(0), [4], [], [], out); check(out, 'stepEvents (stepper novo)');
  // reutilizado: o histórico de segmentos de passos anteriores não pode mudar a resposta
  const s = net.stepper(1e-5);
  for (const u of [0.5, 4, 1, 4, 3, 4]) {
    out = new Float64Array(4); s.output([], [u], out);
    if (u === 4) check(out, `output reutilizado u=${u}`);
    out = new Float64Array(4); s.step(new Float64Array(0), [u], [], out);
    if (u === 4) check(out, `step reutilizado u=${u}`);
  }
});

// ---- árvores série/paralelo de NR monótonos ----
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** Tabela monótona crescente por origem: y(0) = 0, inclinações de 1e-3 a 1e3 (patamares e degraus), vértice em x = 0. */
function leafTable(r) {
  const nl = 1 + Math.floor(r() * 3), nr = 1 + Math.floor(r() * 3);
  const slope = () => Math.pow(10, -3 + 6 * r() * (r() < 0.3 ? 1 : 0.5));
  const xs = [0], ys = [0];
  let x = 0, y = 0;
  for (let k = 0; k < nr; k++) { const dx = 0.2 + 4 * r(); y += slope() * dx; x += dx; xs.push(x); ys.push(y); }
  x = 0; y = 0;
  for (let k = 0; k < nl; k++) { const dx = 0.2 + 4 * r(); y -= slope() * dx; x -= dx; xs.unshift(x); ys.unshift(y); }
  return { x: xs, y: ys };
}
const pwl = (t, v) => {
  const n = t.x.length; let j = 0;
  if (v <= t.x[0]) j = 0; else if (v >= t.x[n - 1]) j = n - 2; else { while (t.x[j + 1] < v) j++; }
  return t.y[j] + (t.y[j + 1] - t.y[j]) * (v - t.x[j]) / (t.x[j + 1] - t.x[j]);
};
function bisect(f, target, lo, hi) {   // f crescente; encontra f(z) = target
  while (f(lo) > target) lo = lo * 2 - 1;
  while (f(hi) < target) hi = hi * 2 + 1;
  for (let k = 0; k < 55; k++) { const m = (lo + hi) / 2; if (f(m) < target) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

function tree(r, depth, ids) {
  if (depth === 0 || r() < 0.3) { const id = `E${ids.n++}`; return { kind: 'leaf', id, t: leafTable(r) }; }
  const n = 2 + Math.floor(r() * 2), ch = [];
  for (let k = 0; k < n; k++) ch.push(tree(r, depth - 1, ids));
  return { kind: r() < 0.5 ? 'ser' : 'par', ch };
}
const curr = (nd, v) => nd.kind === 'leaf' ? pwl(nd.t, v)
  : nd.kind === 'par' ? nd.ch.reduce((a, c) => a + curr(c, v), 0)
    : bisect((i) => nd.ch.reduce((a, c) => a + volt(c, i), 0), v, -1, 1);
const volt = (nd, i) => nd.kind === 'leaf' ? bisect((v) => pwl(nd.t, v), i, -1, 1)
  : nd.kind === 'ser' ? nd.ch.reduce((a, c) => a + volt(c, i), 0)
    : bisect((v) => curr(nd, v), i, -1, 1);
/** Distribui tensão V (entre os terminais do nó) pela árvore e guarda corrente e tensão de cada folha. */
function assign(nd, V, res) {
  if (nd.kind === 'leaf') { res.set(nd.id, { v: V, i: pwl(nd.t, V) }); return; }
  if (nd.kind === 'par') { for (const c of nd.ch) assign(c, V, res); return; }
  const I = curr(nd, V);
  for (const c of nd.ch) assign(c, volt(c, I), res);
}
let nodeCount = 0;
function build(nd, a, b, els) {
  if (nd.kind === 'leaf') { els.push({ kind: 'NR', id: nd.id, a, b, x: nd.t.x, y: nd.t.y, gmin: 0 }); return; }
  if (nd.kind === 'par') { for (const c of nd.ch) build(c, a, b, els); return; }
  let prev = a;
  nd.ch.forEach((c, k) => { const nxt = k === nd.ch.length - 1 ? b : `m${nodeCount++}`; build(c, prev, nxt, els); prev = nxt; });
}
const leaves = (nd, acc = []) => { if (nd.kind === 'leaf') acc.push(nd); else nd.ch.forEach((c) => leaves(c, acc)); return acc; };

test('associações série/paralelo de NR monótonos (inclinações de 1e-3 a 1e3, patamares, vértices em v = 0): solução = bisseção independente em output, step e stepEvents', () => {
  const r = rng(20241220);
  let casos = 0, maxErr = 0;
  for (let n = 0; n < 60; n++) {
    const ids = { n: 0 }, root = tree(r, 2, ids);
    if (root.kind === 'leaf') continue;
    const els = [{ kind: 'V', id: 'V', a: 'top', b: '0', input: 0 }];
    build(root, 'top', '0', els);
    const lv = leaves(root);
    const net = createNetwork({ elements: els });
    const s = net.stepper(1e-5);   // reutilizado por todas as tensões: o histórico de segmentos não pode afetar o resultado
    const volts = [0.7, 5, -2, 11, 0, -9, 3.3, 8];
    for (const V of volts) {
      const ref = new Map(); assign(root, V, ref);
      for (const modo of ['output', 'step', 'stepEvents', 'novo']) {
        const out = new Float64Array(2 * lv.length);
        if (modo === 'output') s.output([], [V], out);
        else if (modo === 'step') s.step(new Float64Array(0), [V], [], out);
        else if (modo === 'stepEvents') s.stepEvents(new Float64Array(0), [V], [], [], out);
        else net.stepper(1e-5).output([], [V], out);
        lv.forEach((l, k) => {
          const e = ref.get(l.id), ei = Math.abs(out[2 * k] - e.i) / (1e-6 + Math.abs(e.i)), ev = Math.abs(out[2 * k + 1] - e.v) / (1e-6 + Math.abs(e.v));
          maxErr = Math.max(maxErr, Math.min(ei, ev));
          // tolerância: em patamar (inclinação 1e-3) a corrente é bem condicionada e a tensão não; em degrau (1e3) ocorre o contrário; vale a menor das duas
          assert.ok(Math.min(ei, ev) < 1e-6, `rede ${n} V=${V} ${modo} ${l.id}: i=${out[2 * k]} (ref ${e.i}) v=${out[2 * k + 1]} (ref ${e.v})`);
        });
        casos++;
      }
    }
  }
  assert.ok(casos > 400, `casos verificados: ${casos}`);
  assert.ok(maxErr < 1e-6);
});

test('Kirchhoff nas associações: a corrente do ramo série é comum e a soma das tensões fecha a fonte, também no estado final reaproveitado', () => {
  const r = rng(77);
  for (let n = 0; n < 20; n++) {
    const a = leafTable(r), b = leafTable(r), c = leafTable(r);
    const els = [
      { kind: 'V', id: 'V', a: 'top', b: '0', input: 0 },
      { kind: 'NR', id: 'A', a: 'top', b: 'm', x: a.x, y: a.y, gmin: 0 },
      { kind: 'NR', id: 'B', a: 'm', b: '0', x: b.x, y: b.y, gmin: 0 },
      { kind: 'NR', id: 'C', a: 'top', b: '0', x: c.x, y: c.y, gmin: 0 }
    ];
    const s = createNetwork({ elements: els }).stepper(1e-5);
    for (const V of [6, -4, 2.5, 9, 0.1]) {
      const out = new Float64Array(6); s.step(new Float64Array(0), [V], [], out);
      const [iA, vA, iB, vB, iC, vC] = out;
      assert.ok(Math.abs(vA + vB - V) < 1e-7 * (1 + Math.abs(V)), `Kirchhoff de tensão: ${vA} + ${vB} != ${V}`);
      assert.ok(Math.abs(vC - V) < 1e-7 * (1 + Math.abs(V)));
      assert.ok(Math.abs(iA - iB) < 1e-6 * (1 + Math.abs(iA)), `corrente comum: ${iA} vs ${iB}`);
      assert.ok(Math.abs(iA - pwl(a, vA)) < 1e-6 * (1 + Math.abs(iA)) || Math.abs(vA - bisect((v) => pwl(a, v), iA, -1, 1)) < 1e-6 * (1 + Math.abs(vA)));
      assert.ok(Math.abs(iC - pwl(c, V)) < 1e-6 * (1 + Math.abs(iC)));
    }
  }
});
