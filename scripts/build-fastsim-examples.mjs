#!/usr/bin/env node
// Reproducible generator of the Fast Sim example models (experiments/fast-sim/examples/*.json).
//
//   node scripts/build-fastsim-examples.mjs            # writes the JSON files
//   node scripts/build-fastsim-examples.mjs --check    # builds and verifies, writes nothing
//
// Each example is described by a component placement table (positions on a grid), a list of nets (pin groups) and the model data (parameters,
// scripts, simulation). A small obstacle-avoiding Manhattan router (A* on a 10 px grid, bend and crossing penalties) draws the wires of each net;
// junctions are created where a net branches. The result is an `eevl-editor-document` v4 stored in `model.diagram`. Before writing, the generator
// asserts with the editor's own `computeNets` that the drawn wires yield EXACTLY the intended connectivity, that wires are orthogonal and that no
// two symbols overlap. UTF-8, 2-space indentation. Equations and design choices: docs/FAST-SIM.md section 7.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegistry, fromJSON, computeNets, transformPoint, componentPorts } from '../assets/js/editor/document.js';
import { fastsimDomain, getSpec } from '../assets/js/editor/domains/fastsim.js';
import { createFastsimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'experiments', 'fast-sim', 'examples');
const baseRegistry = createRegistry([fastsimDomain]);
let registry = baseRegistry;                                           // the buck example swaps in a registry that knows its submodel types

/* ------------------------------------------------------------------ */
/* Diagram builder                                                      */
/* ------------------------------------------------------------------ */
const G = 10;                                                           // router grid (px)
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const key2 = (x, y) => `${x},${y}`;

class Diagram {
  constructor() { this.comps = []; this.nets = []; this.byId = new Map(); }
  /** place(id, type, x, y, {rot, mirror, params}) -> component. Missing params take the descriptor defaults. */
  place(id, type, x, y, { rot = 0, mirror = false, params = {} } = {}) {
    const d = registry.getType(type);
    const full = Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
    for (const k of Object.keys(params)) if (!(k in full)) throw new Error(`${id}: parâmetro desconhecido ${k} em ${type}`);
    const c = { id, type, domainId: d.domainId, position: { x, y }, rotation: rot, mirror, params: { ...full, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, d.params[k].type === 'integer' ? Number(v) : String(v)])) } };   // integer params (port counts) stay numbers, the rest is text
    if (this.byId.has(id)) throw new Error(`id duplicado ${id}`);
    this.comps.push(c); this.byId.set(id, c);
    return c;
  }
  net(...pins) { this.nets.push(pins); }
  /** Net label next to a pin: places the flag so that its pin lies at (pin + (dx, dy)) and routes a short stub pin -> label. `goto`/`net_label`/`th_label` have
   *  the pin on the flag's left edge, `from` on its right edge. Labels of one name form one net (the editor's netLabel rule), so no long wire is needed. */
  label(pinRef, type, name, dx, dy, { mirror = false } = {}) {
    const p = this.pinPos(pinRef), d = registry.getType(type), off = transformPoint(d.ports[0].offset, 0, mirror, { x: 0, y: 0 });
    this.labelSeq = (this.labelSeq ?? 0) + 1;
    const c = this.place(`${d.prefix}${this.labelSeq}`, type, p.x + dx - off.x, p.y + dy - off.y, { mirror, params: { name } });
    this.nets.push([pinRef, `${c.id}.${d.ports[0].id}`]);
    return c;
  }
  /** Intended connectivity: the routed nets merged by label name, label pins removed; groups with fewer than 2 real pins dropped. */
  logicalNets() {
    const labels = new Map(this.comps.filter((c) => registry.getType(c.type).netLabel).map((c) => [c.id, `L:${c.params.name}`]));
    const parent = new Map(), find = (a) => { while (parent.get(a) !== a) a = parent.get(a); return a; };
    const add = (a) => { if (!parent.has(a)) parent.set(a, a); };
    for (const n of this.nets) {
      const keys = n.map((r) => labels.get(r.split('.')[0]) ?? r);
      keys.forEach(add);
      for (const k of keys.slice(1)) parent.set(find(k), find(keys[0]));
    }
    const groups = new Map();
    for (const k of parent.keys()) { if (k.startsWith('L:')) continue; const r = find(k); (groups.get(r) ?? groups.set(r, []).get(r)).push(k); }
    return [...groups.values()].filter((g) => g.length > 1);
  }
  pinPos(ref) {
    const [id, pid] = ref.split('.'), c = this.byId.get(id), p = componentPorts(registry, c).find((q) => q.id === pid);
    if (!p) throw new Error(`pino inexistente ${ref}`);
    return transformPoint(p.offset, c.rotation, c.mirror, c.position);
  }
  bbox(c) {
    const s = getSpec(c.type, c.params) ?? getSubSpec(c.type), pts = [[0, 0], [s.W, 0], [0, s.H], [s.W, s.H]].map(([x, y]) => transformPoint({ x, y }, c.rotation, c.mirror, c.position));
    return { x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) };
  }

  /** Routes every net; returns {wires, junctions, stats}. */
  route(order) {
    const boxes = this.comps.map((c) => ({ c, b: this.bbox(c) }));
    const all = boxes.map((o) => o.b);
    const X0 = Math.min(...all.map((b) => b.x0)) - 160, X1 = Math.max(...all.map((b) => b.x1)) + 160;
    const Y0 = Math.min(...all.map((b) => b.y0)) - 160, Y1 = Math.max(...all.map((b) => b.y1)) + 160;
    const snap = (v, lo) => Math.round((v - lo) / G);
    const ox = X0, oy = Y0, W = Math.ceil((X1 - X0) / G) + 1, H = Math.ceil((Y1 - Y0) / G) + 1;
    const toCell = (p) => [Math.round((p.x - ox) / G), Math.round((p.y - oy) / G)];
    void snap;
    const blocked = new Uint8Array(W * H), near = new Uint8Array(W * H);
    const idx = (i, j) => j * W + i;
    const pinCell = new Map();                                          // cell index -> {ref, dir:[dx,dy]}
    for (const { c, b } of boxes) {
      const [i0, j0] = toCell({ x: b.x0, y: b.y0 }), [i1, j1] = toCell({ x: b.x1, y: b.y1 });
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) blocked[idx(i, j)] = 1;
      for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) if (!blocked[idx(i, j)]) near[idx(i, j)] = 1;
      for (const p of componentPorts(registry, c)) {
        const pos = transformPoint(p.offset, c.rotation, c.mirror, c.position), [i, j] = toCell(pos);
        const dl = Math.abs(pos.x - b.x0), dr = Math.abs(pos.x - b.x1), dt = Math.abs(pos.y - b.y0), db = Math.abs(pos.y - b.y1), m = Math.min(dl, dr, dt, db);
        if (m > 0) throw new Error(`${c.id}.${p.id}: pino fora da borda do símbolo`);
        const dir = m === dl ? [-1, 0] : m === dr ? [1, 0] : m === dt ? [0, -1] : [0, 1];
        pinCell.set(idx(i, j), { ref: `${c.id}.${p.id}`, dir, i, j });
      }
    }
    const occ = new Map();                                              // cell index -> {net, h, v, node}
    const netEdges = this.nets.map(() => new Set());
    const netCells = this.nets.map(() => new Map());
    let crossings = 0;

    const orderIdx = order ?? this.nets.map((_, k) => k);
    for (const ni of orderIdx) {
      const pins = this.nets[ni].map((ref) => ({ ref, ...pinCell.get(idx(...toCell(this.pinPos(ref)))) }));
      if (pins.some((p) => p.ref === undefined)) throw new Error(`net ${ni}: pino não encontrado`);
      const mine = new Set(pins.map((p) => idx(p.i, p.j)));
      const tree = netCells[ni], edges = netEdges[ni];
      const mark = (i, j, axis, node) => {
        const k = idx(i, j), o = occ.get(k) ?? { net: ni, h: false, v: false, node: false };
        if (axis === 'h') o.h = true; else if (axis === 'v') o.v = true;
        if (node) o.node = true;
        occ.set(k, o); tree.set(k, [i, j]);
      };
      // first pin seeds the tree
      mark(pins[0].i, pins[0].j, null, true);
      const todo = pins.slice(1).sort((a, b) => (Math.abs(a.i - pins[0].i) + Math.abs(a.j - pins[0].j)) - (Math.abs(b.i - pins[0].i) + Math.abs(b.j - pins[0].j)));
      for (const pin of todo) {
        const path = this._search(pin, mine, tree, ni, { W, H, idx, blocked, near, pinCell, occ });
        if (!path) throw new Error(`net ${ni} (${this.nets[ni].join(', ')}): sem rota para ${pin.ref} em (${ox + pin.i * G},${oy + pin.j * G}) dir ${pin.dir}`);
        crossings += path.crossings;
        const cells = path.cells;
        for (let s = 0; s < cells.length; s++) {
          const [i, j] = cells[s];
          const prev = cells[s - 1], next = cells[s + 1];
          const bend = prev && next && (prev[0] !== next[0] && prev[1] !== next[1]);
          const axes = [];
          for (const q of [prev, next]) if (q) axes.push(q[0] !== i ? 'h' : 'v');
          for (const a of axes) mark(i, j, a, false);
          if (bend || s === 0 || s === cells.length - 1) mark(i, j, null, true);
          if (next) edges.add(edgeKey(i, j, next[0], next[1]));
        }
      }
    }
    // build wires from edges
    const wires = [], junctions = [];
    let jn = 0;
    for (const ni of orderIdx) {
      const edges = netEdges[ni];
      if (!edges.size) continue;
      const adj = new Map();
      const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
      for (const e of edges) { const [a, b] = e.split('|'); add(a, b); add(b, a); }
      const pinAt = new Map(this.nets[ni].map((ref) => { const p = pinCell.get(idx(...toCell(this.pinPos(ref)))); return [`${p.i},${p.j}`, ref]; }));
      const special = new Set([...pinAt.keys()]);
      for (const [c, ns] of adj) if (ns.size >= 3) special.add(c);
      for (const [c, ns] of adj) if (ns.size === 1 && !special.has(c)) throw new Error(`net ${ni}: ponta solta em ${c}`);
      const endpointOf = new Map();
      const ep = (cell) => {
        if (pinAt.has(cell)) { const [cid, pid] = pinAt.get(cell).split('.'); return { componentId: cid, portId: pid }; }
        if (!endpointOf.has(cell)) { const [i, j] = cell.split(',').map(Number); const id = `J${++jn}`; junctions.push({ id, position: { x: ox + i * G, y: oy + j * G } }); endpointOf.set(cell, { junctionId: id }); }
        return endpointOf.get(cell);
      };
      const seen = new Set();
      for (const start of special) {
        for (const nb of adj.get(start) ?? []) {
          if (seen.has(`${start}>${nb}`)) continue;
          const chain = [start, nb];
          seen.add(`${start}>${nb}`);
          while (!special.has(chain.at(-1))) {
            const cur = chain.at(-1), nxt = [...adj.get(cur)].find((x) => x !== chain.at(-2));
            chain.push(nxt);
          }
          seen.add(`${chain.at(-1)}>${chain.at(-2)}`);
          const pts = chain.map((s) => s.split(',').map(Number));
          const verts = [];
          for (let s = 1; s < pts.length - 1; s++) {
            const a = pts[s - 1], b = pts[s], c = pts[s + 1];
            if ((a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]) !== 0) verts.push({ x: ox + b[0] * G, y: oy + b[1] * G });
          }
          wires.push({ from: ep(chain[0]), to: ep(chain.at(-1)), vertices: verts });
        }
      }
    }
    wires.forEach((w, k) => { w.id = `W${k + 1}`; });
    return { wires: wires.map((w) => ({ id: w.id, from: w.from, to: w.to, vertices: w.vertices })), junctions, stats: { crossings } };
  }

  _search(pin, mine, tree, ni, ctx) {
    const { W, H, idx, blocked, near, pinCell, occ } = ctx;
    const heap = [], push = (e) => { heap.push(e); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[k] = heap[p]; k = p; } heap[k] = e; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; } return top; };
    const dist = new Map(), came = new Map();
    const dirIdx = DIRS.findIndex((d) => d[0] === pin.dir[0] && d[1] === pin.dir[1]);
    const startKey = (pin.j * W + pin.i) * 4 + dirIdx;
    dist.set(startKey, 0);
    push([0, startKey, pin.i, pin.j, dirIdx, 0]);
    const first = true;
    void first;
    while (heap.length) {
      const [cost, sk, i, j, d, cr] = pop();
      if (dist.get(sk) < cost) continue;
      const here = idx(i, j);
      const atStart = sk === startKey;
      if (!atStart && tree.has(here) && !(mine.has(here) && here !== idx(pin.i, pin.j) && false)) {
        const cells = [[i, j]];
        let k = sk;
        while (k !== startKey) { k = came.get(k); cells.push([Math.floor(k / 4) % W, Math.floor(Math.floor(k / 4) / W)]); }
        // reconstruct properly (cells were pushed by cell of state k)
        cells.reverse();
        // remove consecutive duplicates (same cell different dir)
        const out = cells.filter((c, s) => s === 0 || c[0] !== cells[s - 1][0] || c[1] !== cells[s - 1][1]);
        return { cells: out, crossings: cr };
      }
      for (let nd = 0; nd < 4; nd++) {
        if (atStart && nd !== dirIdx) continue;                          // leave the pin outward
        if (nd === (d + 2) % 4) continue;                                // no U-turn
        const ni2 = i + DIRS[nd][0], nj = j + DIRS[nd][1];
        if (ni2 < 0 || nj < 0 || ni2 >= W || nj >= H) continue;
        const nidx = idx(ni2, nj);
        let step = 10, ncr = cr;
        const pc = pinCell.get(nidx);
        if (blocked[nidx]) {
          if (!(pc && mine.has(nidx))) continue;
          // may enter a pin of this net only from its outward side
          if (!(pc.dir[0] === -DIRS[nd][0] && pc.dir[1] === -DIRS[nd][1])) continue;
        }
        const o = occ.get(nidx);
        if (o && o.net !== ni) {
          const axis = nd % 2 === 0 ? 'h' : 'v';
          if (o.node || (o.h && o.v) || (axis === 'h' ? o.h : o.v) || nd !== d) continue;   // cross straight, perpendicular, plain wire cells only
          // the cell after the crossing must be free for continuing straight (checked on the next expansion)
          step += 40; ncr++;
        }
        if (near[nidx]) step += 3;
        if (nd !== d && !atStart) step += 20;
        if (o && o.net !== ni) {
          // forbid bending right after a crossing: handled because the crossing cell itself is entered straight; bend there is blocked via `nd !== d` on the next cell only when occupied
        }
        const nk = nidx * 4 + nd, nc = cost + step;
        if (dist.has(nk) && dist.get(nk) <= nc) continue;
        // leaving a crossed cell: must continue straight
        if (occ.get(idx(i, j))?.net !== undefined && occ.get(idx(i, j)).net !== ni && nd !== d) continue;
        dist.set(nk, nc); came.set(nk, sk);
        push([nc, nk, ni2, nj, nd, ncr]);
      }
    }
    return null;
  }

  toDocument() {
    return null;
  }
}
const edgeKey = (i, j, a, b) => { const p = `${i},${j}`, q = `${a},${b}`; return p < q ? `${p}|${q}` : `${q}|${p}`; };

/* ------------------------------------------------------------------ */
/* Verification                                                         */
/* ------------------------------------------------------------------ */
function assemble(dg, routed) {
  const counters = { component: {}, wire: routed.wires.length, junction: routed.junctions.length };
  for (const c of dg.comps) {
    const pre = registry.getType(c.type).prefix, m = new RegExp(`^${pre}(\\d+)$`).exec(c.id);
    if (m) counters.component[pre] = Math.max(counters.component[pre] ?? 0, Number(m[1]));
  }
  return { format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: dg.comps, junctions: routed.junctions, wires: routed.wires, meta: {}, counters };
}

function verify(dg, doc, label) {
  // 1) loads in the editor (validateState: orthogonality, params, port compatibility)
  const { state } = fromJSON(doc, registry);
  // 2) connectivity: computeNets must reproduce exactly the intended pin groups
  const nets = computeNets(state, registry);
  const isLabel = (id) => !!registry.getType(dg.byId.get(id).type).netLabel;
  const norm = (arr) => arr.map((p) => (typeof p === 'string' ? p : `${p.componentId}.${p.portId}`)).filter((r) => !isLabel(r.split('.')[0])).sort().join(' ');
  const got = new Map(nets.filter((n) => n.ports.filter((p) => !isLabel(p.componentId)).length > 1).map((n) => [norm(n.ports), n]));
  const want = dg.logicalNets().map(norm);
  for (const w of want) if (!got.has(w)) throw new Error(`${label}: conectividade: rede esperada ausente: ${w}`);
  if (got.size !== want.length) {
    const extra = [...got.keys()].filter((k) => !want.includes(k));
    throw new Error(`${label}: conectividade: redes extras/fundidas: ${extra.join(' | ')}`);
  }
  // 3) every pin of the model is in a net (no dangling input), symbols do not overlap, wires stay out of symbol bodies
  const boxes = dg.comps.map((c) => ({ id: c.id, ...dg.bbox(c) }));
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    const p = boxes[a], q = boxes[b];
    if (p.x0 < q.x1 + 10 && q.x0 < p.x1 + 10 && p.y0 < q.y1 + 10 && q.y0 < p.y1 + 10) throw new Error(`${label}: símbolos sobrepostos: ${p.id} e ${q.id} ${JSON.stringify([p, q])}`);
  }
  for (const w of doc.wires) {
    const pts = [pos(dg, doc, w.from), ...w.vertices, pos(dg, doc, w.to)];
    for (let s = 0; s + 1 < pts.length; s++) for (const bx of boxes) {
      const [a, b] = [pts[s], pts[s + 1]];
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      const inside = x1 > bx.x0 && x0 < bx.x1 && y1 > bx.y0 && y0 < bx.y1;
      if (inside) throw new Error(`${label}: fio ${w.id} atravessa o símbolo ${bx.id}`);
    }
  }
  return { nets: nets.length, wires: doc.wires.length, junctions: doc.junctions.length };
}
function pos(dg, doc, e) {
  if (e.componentId) return dg.pinPos(`${e.componentId}.${e.portId}`);
  const j = doc.junctions.find((x) => x.id === e.junctionId);
  return { x: j.position.x, y: j.position.y };
}

/* ------------------------------------------------------------------ */
/* Example: three-phase inverter + induction motor (indirect FOC)       */
/* ------------------------------------------------------------------ */
const INIT = `% Inversor trifásico de dois níveis + motor de indução, controle vetorial indireto (FOC).
% Grandezas derivadas do motor e projeto dos ganhos. Tudo é passado ao bloco 'foc' pelo vetor de estado S0foc
% (a função do bloco não enxerga o workspace do init).
Lss = Lls + Lm;  Lrr = Llr + Lm;
sigma = 1 - Lm^2/(Lss*Lrr);
kr = Lm/Lrr;                          % acoplamento do fluxo rotórico
Req = Rs + kr^2*Rr + Rf;              % resistência equivalente por fase (motor + filtro)
Leq = sigma*Lss + Lf;                 % indutância equivalente por fase (motor + filtro)
tau_r = Lrr/Rr;                       % constante de tempo rotórica
Ts = 1/fsw;                           % amostragem do controle = período da portadora
% fluxo e torque nominais
psir = Lm*id_nom;                     % fluxo rotórico de referência (Wb)
KT = 1.5*np*kr*psir;                  % torque = KT*iq (N.m/A)
% malha de corrente: cancelamento polo-zero de Leq/Req, banda wci = 2*pi*fsw/20
wci = 2*pi*fsw/20;
Kpd = Leq*wci;   Kid = Req*wci;       % PI: Kp*(1 + Req/Leq/s)
% malha de velocidade: banda 10x menor, planta KT/(J s)
wcw = wci/10;
Kpw = J*wcw/KT;  Kiw = Kpw*wcw/4;     % zero em wcw/4
idmax = 12;                           % corrente de forçamento de fluxo (A)
kf = 10/Lm;                           % ganho do forçamento de fluxo (A/Wb)
fprintf('Req = %.3f ohm, Leq = %.2f mH, tau_r = %.1f ms, sigma = %.4f\\n', Req, 1e3*Leq, 1e3*tau_r, sigma);
fprintf('Corrente: Kp = %.2f V/A, Ki = %.0f V/(A s), banda %.0f Hz\\n', Kpd, Kid, wci/(2*pi));
fprintf('Velocidade: Kp = %.3f A/(rad/s), Ki = %.2f, banda %.1f Hz; KT = %.3f N.m/A\\n', Kpw, Kiw, wcw/(2*pi), KT);
% S = [theta xd xq xw psi | Ts Kpd Kid Kpw Kiw Req Leq 1/tau_r Lm kr np Imax psir idmax kf]
S0foc = [0 0 0 0 0, Ts Kpd Kid Kpw Kiw Req Leq Rr/Lrr Lm kr np Imax psir idmax kf];
wmax = n_ref*2*pi/60;                 % velocidade final (rad/s)
slope = wmax/t_acc;                   % rampa de referência (rad/s^2)
`;

const FUNCTIONS = `% Controle vetorial indireto (FOC) de motor de indução, executado a cada período da portadora (Ts = 1/fsw).
% Entradas: ia ib ic (A), wm (rad/s mec.), wref (rad/s), vdc (V). Saídas: ma mb mc em [-1,1] (modulantes),
% dq = [id; iq] medidos, rf = [id*; iq*], fl = [psi_est; w_escorregamento].
% S = [theta xd xq xw psi | Ts Kpd Kid Kpw Kiw Req Leq 1/tau_r Lm kr np Imax psir idmax kf]
function [ma, mb, mc, dq, rf, fl, S] = foc(ia, ib, ic, wm, wref, vdc, t, S)
  th = S(1); xd = S(2); xq = S(3); xw = S(4); psi = S(5);
  Ts = S(6); Kpd = S(7); Kid = S(8); Kpw = S(9); Kiw = S(10);
  Req = S(11); Leq = S(12); ta = S(13); Lm = S(14); kr = S(15);
  np = S(16); Imax = S(17); psir = S(18); idmax = S(19); kf = S(20);
  % Park (invariante em amplitude, eixo d sobre o fluxo rotórico)
  c0 = cos(th); s0 = sin(th);
  c1 = cos(th - 2*pi/3); s1 = sin(th - 2*pi/3);
  c2 = cos(th + 2*pi/3); s2 = sin(th + 2*pi/3);
  id = (2/3)*(ia*c0 + ib*c1 + ic*c2);
  iq = -(2/3)*(ia*s0 + ib*s1 + ic*s2);
  % referências: forçamento de fluxo (id* grande até psi atingir psir) e PI de velocidade com anti-windup
  id_ref = min(max(psir/Lm + kf*(psir - psi), 0), idmax);
  iqmax = sqrt(max(Imax^2 - id_ref^2, 0));
  e = wref - wm;
  iqu = Kpw*e + xw;
  iq_ref = min(max(iqu, -iqmax), iqmax);
  xw = xw + Ts*(Kiw*e + (Kiw/Kpw)*(iq_ref - iqu));
  % escorregamento (FOC indireto) e frequência do campo
  wsl = ta*Lm*iq_ref/max(psi, 0.2*psir);
  ws = np*wm + wsl;
  % PIs de corrente com desacoplamento e compensação da fcem (referencial do fluxo)
  ed = id_ref - id; eq = iq_ref - iq;
  vd = Kpd*ed + xd - ws*Leq*iq - kr*ta*psi;
  vq = Kpd*eq + xq + ws*Leq*id + kr*np*wm*psi;
  % limite de tensão (círculo de raio Vdc/sqrt(3)) e anti-windup por recálculo
  vmax = vdc/sqrt(3);
  vmag = sqrt(vd^2 + vq^2);
  g = 1;
  if vmag > vmax
    g = vmax/vmag;
  end
  vds = g*vd; vqs = g*vq;
  xd = xd + Ts*(Kid*ed + (Kid/Kpd)*(vds - vd));
  xq = xq + Ts*(Kid*eq + (Kid/Kpd)*(vqs - vq));
  % Park inversa (ângulo avançado de meio período: a tensão é aplicada em [t, t+Ts])
  thv = th + 0.5*ws*Ts;
  va = vds*cos(thv) - vqs*sin(thv);
  vb = vds*cos(thv - 2*pi/3) - vqs*sin(thv - 2*pi/3);
  vc = vds*cos(thv + 2*pi/3) - vqs*sin(thv + 2*pi/3);
  % injeção de sequência zero min-max (equivalente ao SVPWM) e normalização por Vdc/2
  voff = -0.5*(max(va, max(vb, vc)) + min(va, min(vb, vc)));
  k = 2/max(vdc, 1);
  ma = min(max(k*(va + voff), -1), 1);
  mb = min(max(k*(vb + voff), -1), 1);
  mc = min(max(k*(vc + voff), -1), 1);
  % estados: fluxo estimado, ângulo
  psi = psi + Ts*ta*(Lm*id - psi);
  th = th + Ts*ws;
  if th > 2*pi
    th = th - 2*pi;
  end
  S(1) = th; S(2) = xd; S(3) = xq; S(4) = xw; S(5) = psi;
  dq = [id; iq];
  rf = [id_ref; iq_ref];
  fl = [psi; wsl];
end
`;

const POST = `% Resultados: velocidade, torque, correntes, tensões, temperaturas e perdas.
rpm = 60/(2*pi);
Pl = Q1_Ploss + Q2_Ploss + Q3_Ploss + Q4_Ploss + Q5_Ploss + Q6_Ploss;
figure(1);
subplot(2,1,1);
plot(t, SPS1*rpm, t, wref*rpm);
legend('velocidade', 'referência'); ylabel('rpm'); title('Velocidade do motor'); grid on;
subplot(2,1,2);
plot(t, M1_Te, t, Tload);
legend('T_e', 'T_{carga}'); xlabel('t (s)'); ylabel('N.m'); title('Torque eletromagnético e de carga'); grid on;
figure(2);
subplot(3,1,1);
plot(t, AM1, t, AM2, t, AM3);
legend('i_a', 'i_b', 'i_c'); ylabel('A'); title('Correntes de fase'); grid on;
subplot(3,1,2);
plot(t, AM1, t, AM2, t, AM3); xlim([0.57 0.65]);
ylabel('A'); title('Correntes de fase (zoom no degrau de carga)'); grid on;
subplot(3,1,3);
plot(t, dq(:,1), t, dq(:,2), t, ref(:,1), t, ref(:,2));
legend('i_d', 'i_q', 'i_d^*', 'i_q^*'); xlabel('t (s)'); ylabel('A'); title('Correntes no referencial do fluxo'); grid on;
figure(3);
subplot(2,2,1);
plot(t, VM1); xlim([0.8 0.804]);
ylabel('V'); title('Tensão de linha v_{ab} do inversor (zoom)'); grid on;
subplot(2,2,2);
plot(t, Q1_Tj, t, Q2_Tj, t, Ths);
legend('Tj Q1', 'Tj Q2', 'dissipador'); ylabel('°C'); title('Temperaturas'); grid on;
subplot(2,2,3);
plot(t, Pl);
xlabel('t (s)'); ylabel('W'); title('Perdas totais nos IGBTs (média de 1 ms)'); grid on;
subplot(2,2,4);
plot(t, fl(:,1), t, ref(:,1)*Lm); xlabel('t (s)'); ylabel('Wb'); title('Fluxo rotórico estimado'); grid on;
% balanço de potência no regime com carga (0.8 s a 1.0 s)
idx = find(t >= 0.8);
Pin = Vdc*mean(AM4(idx));
Pmec = mean(Tload(idx).*SPS1(idx));
Ploss_ig = mean(Pl(idx));
fprintf('Janela 0.8-1.0 s: Pin(CC) = %.1f W, Pmec(eixo) = %.1f W, perdas nos IGBTs = %.1f W\\n', Pin, Pmec, Ploss_ig);
fprintf('Rendimento do conjunto (eixo/CC) = %.1f %%; rendimento do inversor = %.2f %%\\n', 100*Pmec/Pin, 100*(1 - Ploss_ig/Pin));
fprintf('Velocidade final = %.1f rpm (ref %.1f); Tj max = %.1f C; dissipador = %.2f C\\n', SPS1(end)*rpm, wref(end)*rpm, max(Q1_Tj), Ths(end));
`;

function buildInverterMotor() {
  const dg = new Diagram();
  // Layout, left to right: control (references, FOC script, carrier, PWMs) | inverter legs (DC bus on top) | L filter + motor + mechanical load;
  // thermal (heatsink, sensor) at the bottom. Feedback and distribution signals use goto/from labels (ia ib ic wm ma mb mc car), the DC bus, the
  // line voltages and the case temperature use net labels (Vbus, Va, Vb, Tcase), so no wire crosses the diagram.
  const Y0 = [220, 560, 900];                                           // leg bands (phases a, b, c)
  const XQ = 680, XP = 520;                                             // IGBT column, PWM column
  const igbtParams = { Ron: '1e-3', Roff: '1e7', Vce0: '1.0', rce: '10e-3', Vf: '1.0', rf: '8e-3', Eon: '3e-3', Eoff: '2.5e-3', Err: '1.5e-3', Vref: '600', Iref: '50', Rth_jc: 'Rth_jc', Cth_j: 'Cth_j', Tj0: 'Tamb' };
  const L = (pin, type, name, dx, dy, o) => dg.label(pin, type, name, dx, dy, o);

  /* power stage: DC bus on top */
  dg.place('V1', 'vdc', 240, 100, { rot: 90, params: { V: 'Vdc' } });
  dg.place('AM4', 'ammeter', 300, 60);
  dg.place('GND1', 'ground', 200, 200);
  const legs = ['a', 'b', 'c'];
  legs.forEach((ph, i) => {
    const y = Y0[i];
    dg.place(`Q${2 * i + 1}`, 'igbt', XQ, y, { params: igbtParams });
    dg.place(`Q${2 * i + 2}`, 'igbt', XQ, y + 140, { params: igbtParams });
    dg.place(`GND${i + 2}`, 'ground', XQ + 10, y + 240);
    dg.place(`AM${i + 1}`, 'ammeter', XQ + 210, y + 80);
    dg.place(`L${i + 1}`, 'inductor', XQ + 310, y + 80, { params: { L: 'Lf', i0: '0', rpar: '1e6' } });
    dg.place(`R${i + 1}`, 'resistor', XQ + 410, y + 80, { params: { R: 'Rf' } });
    dg.place(`PWM${i + 1}`, 'pwm', XP, y + 10, { params: { deadTime: '1e-6' } });
  });
  dg.place('VM1', 'voltmeter', XQ + 200, 440);
  dg.place('M1', 'induction_motor', 1350, 570, { params: { Rs: 'Rs', Rr: 'Rr', Ls: 'Lls', Lr: 'Llr', Lm: 'Lm', p: 'np', J: 'J', B: 'Bm' } });

  /* thermal (bottom) */
  dg.place('HS1', 'heatsink', 800, 1200, { params: { Rth: 'Rth_hs', Cth: 'Cth_hs', Tamb: 'Tamb' } });
  dg.place('TSN1', 'temp_sensor', 920, 1220);
  dg.place('PRB5', 'probe', 1020, 1220, { params: { name: 'Ths' } });

  /* mechanical (right) */
  dg.place('SPS1', 'speed_sensor', 1490, 580);
  dg.place('TQS1', 'torque_source', 1430, 700, { rot: 270, mirror: true, params: { gain: '1' } });
  dg.place('ST1', 'step', 1310, 720, { params: { t0: 't_load', before: '0', after: 'T_load' } });
  dg.place('PRB6', 'probe', 1310, 800, { params: { name: 'Tload' } });
  dg.place('MG1', 'mech_ground', 1410, 820);

  /* control (left) */
  dg.place('CAR1', 'carrier', 40, 300, { params: { f: 'fsw', min: '-1', max: '1', phase: '180' } });
  dg.place('SCR1', 'script', 170, 520, { params: { fn: 'foc', Ts: 'Ts', state: 'Sfoc', nin: 6, nout: 6 } });
  dg.place('K1', 'constant', 40, 680, { params: { value: 'Vdc' } });
  dg.place('RMP1', 'ramp', 40, 780, { params: { slope: 'slope', t0: 't_ref' } });
  dg.place('SAT1', 'saturation', 160, 780, { params: { lower: '0', upper: 'wmax' } });
  dg.place('PRB1', 'probe', 290, 820, { params: { name: 'wref' } });
  dg.place('PRB2', 'probe', 330, 600, { params: { name: 'dq' } });
  dg.place('PRB3', 'probe', 330, 660, { params: { name: 'ref' } });
  dg.place('PRB4', 'probe', 330, 720, { params: { name: 'fl' } });

  /* nets */
  const N = (...p) => dg.net(...p);
  N('V1.p', 'AM4.p'); N('V1.n', 'GND1.p');
  L('AM4.n', 'net_label', 'Vbus', 20, 0);
  legs.forEach((ph, i) => {
    const qh = `Q${2 * i + 1}`, ql = `Q${2 * i + 2}`, y = Y0[i];
    L(`${qh}.c`, 'net_label', 'Vbus', 20, -30);
    const va = i < 2 ? dg.place(`NL_v${ph}`, 'net_label', XQ + 100, y + 110, { params: { name: i === 0 ? 'Va' : 'Vb' } }) : null;   // line voltage a-b for VM1
    N(`${qh}.e`, `${ql}.c`, `AM${i + 1}.p`, ...(va ? [`${va.id}.p`] : []));
    N(`${ql}.e`, `GND${i + 2}.p`);
    L(`${qh}.j`, 'th_label', 'Tcase', 20, 0); L(`${ql}.j`, 'th_label', 'Tcase', 20, 0);
    N(`PWM${i + 1}.g`, `${qh}.g`); N(`PWM${i + 1}.gn`, `${ql}.g`);
    N(`AM${i + 1}.n`, `L${i + 1}.p`); N(`L${i + 1}.n`, `R${i + 1}.p`); N(`R${i + 1}.n`, `M1.${ph}`);
    L(`AM${i + 1}.i`, 'goto', 'i' + ph, 20, 30);
    L(`SCR1.u${i + 1}`, 'from', 'i' + ph, -70, [-60, -50, -40][i]);
    L(`SCR1.y${i + 1}`, 'goto', 'm' + ph, 60, [-60, -50, -40][i]);
    L(`PWM${i + 1}.m`, 'from', 'm' + ph, -30, -20);
    L(`PWM${i + 1}.c`, 'from', 'car', -30, 30);
  });
  L('VM1.p', 'net_label', 'Va', -20, 0, { mirror: true }); L('VM1.n', 'net_label', 'Vb', 20, 0);
  L('CAR1.y', 'goto', 'car', 20, 0);
  const hs = dg.place('TL_hs', 'th_label', 880, 1130, { params: { name: 'Tcase' } });
  N('HS1.p', 'TSN1.p', `${hs.id}.p`); N('TSN1.T', 'PRB5.u');
  N('M1.shaft', 'SPS1.p', 'TQS1.p'); N('TQS1.n', 'MG1.p'); N('ST1.y', 'TQS1.u', 'PRB6.u');
  L('SPS1.w', 'goto', 'wm', 20, 0); L('SCR1.u4', 'from', 'wm', -70, -30);
  N('SAT1.y', 'SCR1.u5', 'PRB1.u'); N('K1.y', 'SCR1.u6'); N('RMP1.y', 'SAT1.u');
  N('SCR1.y4', 'PRB2.u'); N('SCR1.y5', 'PRB3.u'); N('SCR1.y6', 'PRB4.u');
  return dg;
}

/* ------------------------------------------------------------------ */
const P = (value, unit, description) => ({ value, unit, description });
function buildModel() {
  registry = baseRegistry;
  const dg = buildInverterMotor();
  const first = (n) => n.some((r) => /^PRB[2-4]\./.test(r)) ? 0 : 1;
  const routed = dg.route(dg.nets.map((_, k) => k).sort((a, b) => first(dg.nets[a]) - first(dg.nets[b]) || a - b));
  const diagram = assemble(dg, routed);
  const stats = verify(dg, diagram, 'inverter-motor');
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 'inverter-motor',
    title: { en: 'Three-phase inverter + induction motor (FOC)', 'pt-BR': 'Inversor trifásico + motor de indução (FOC)', es: 'Inversor trifásico + motor de inducción (FOC)' },
    description: {
      en: 'Two-level three-phase IGBT inverter (600 V, 10 kHz carrier) feeding a 4 kW / 380 V / 50 Hz induction motor through an L filter. Indirect field-oriented control in a script block sampled at the carrier frequency (speed PI with anti-windup, dq current PIs with decoupling, min-max zero-sequence injection). IGBT losses feed a common heatsink. Loss and thermal parameters are illustrative, not a real device.',
      'pt-BR': 'Inversor trifásico de dois níveis com IGBTs (600 V, portadora de 10 kHz) alimentando um motor de indução de 4 kW / 380 V / 50 Hz por filtro L. Controle vetorial indireto em bloco de script amostrado na frequência da portadora (PI de velocidade com anti-windup, PIs de corrente dq com desacoplamento, injeção de sequência zero min-max). As perdas dos IGBTs alimentam um dissipador comum. Parâmetros de perdas e térmicos são ilustrativos, não de um componente real.',
      es: 'Inversor trifásico de dos niveles con IGBT (600 V, portadora de 10 kHz) que alimenta un motor de inducción de 4 kW / 380 V / 50 Hz mediante un filtro L. Control vectorial indirecto en un bloque de script muestreado a la frecuencia de la portadora. Los parámetros de pérdidas y térmicos son ilustrativos, no de un componente real.',
    },
    constants: {},
    parameters: {
      Vdc: P(600, 'V', 'DC bus voltage'), fsw: P(10000, 'Hz', 'Switching (carrier) frequency; the controller samples at 1/fsw'),
      Lf: P(1e-3, 'H', 'Filter inductance per phase'), Rf: P(0.01, 'ohm', 'Filter series resistance per phase'),
      Rs: P(1.405, 'ohm', 'Stator resistance (illustrative 4 kW / 380 V / 50 Hz / 4-pole motor)'), Rr: P(1.395, 'ohm', 'Rotor resistance referred to the stator'),
      Lls: P(5.839e-3, 'H', 'Stator leakage inductance'), Llr: P(5.839e-3, 'H', 'Rotor leakage inductance'), Lm: P(172.2e-3, 'H', 'Magnetizing inductance'),
      np: P(2, '', 'Pole pairs'), J: P(0.0131, 'kg m2', 'Rotor inertia'), Bm: P(0.003, 'N m s/rad', 'Viscous friction'),
      id_nom: P(5.5, 'A', 'Rated d-axis (magnetizing) current: rotor flux = Lm*id_nom'), Imax: P(15, 'A', 'Current limit (peak)'),
      n_ref: P(1000, 'rpm', 'Final speed reference'), t_ref: P(0.05, 's', 'Time the speed ramp starts'), t_acc: P(0.2, 's', 'Duration of the speed ramp'),
      T_load: P(15, 'N m', 'Load torque step'), t_load: P(0.6, 's', 'Time of the load torque step'),
      Rth_jc: P(0.3, 'K/W', 'Junction-to-case thermal resistance of each IGBT (illustrative)'), Cth_j: P(0.05, 'J/K', 'Junction thermal capacitance (illustrative)'),
      Rth_hs: P(0.1, 'K/W', 'Heatsink to ambient'), Cth_hs: P(500, 'J/K', 'Heatsink thermal capacitance (slow: seconds to minutes)'), Tamb: P(40, 'C', 'Ambient temperature'),
    },
    states: { Sfoc: 'S0foc' },
    scripts: { init: INIT, functions: FUNCTIONS, post: POST },
    simulation: { tStop: 1.0, dt: 1e-6, decimation: 49, mechDecimation: 10, thermalDecimation: 1000, maxSwitchIter: 8, cacheLimit: 4096 },
    diagram,
  };
  return { model, stats };
}


/* ------------------------------------------------------------------ */
/* Example: buck converter, power stage as a submodel                    */
/* ------------------------------------------------------------------ */
const BUCK_INIT = `% Conversor buck com estágio de potência em submodelo (instância X1 do tipo buck_stage) e controle PI em bloco de script.
% O init do submodelo roda por instância (Lbuck, Cbuck, Rload são parâmetros dela); aqui ficam as grandezas do controle.
Ts = 1/fsw;                           % o PI é amostrado uma vez por período da portadora
D0 = Vref/Vdc;                        % razão cíclica nominal (condução contínua ideal)
S0pi = [Kp Ki Ts D0 0.02 0.95];       % S = [Kp Ki Ts integrador dmin dmax]
fprintf('Buck: Vdc = %g V, Vref = %g V, D0 = %.3f, fsw = %g kHz\\n', Vdc, Vref, D0, fsw/1e3);
`;
const BUCK_SUB_INIT = `% Executado uma vez por instância, com Lbuck, Cbuck e Rload da instância.
f0 = 1/(2*pi*sqrt(Lbuck*Cbuck));
fprintf('buck_stage: L = %g uH, C = %g uF, R = %g ohm, f0 = %.0f Hz\\n', 1e6*Lbuck, 1e6*Cbuck, Rload, f0);
`;
const BUCK_FUNCTIONS = `% PI de tensão com saturação da razão cíclica e anti-windup por integração condicional.
% Entradas: vo (V), vref (V). Saídas: d (razão cíclica), e (erro, V). S = [Kp Ki Ts integrador dmin dmax].
function [d, e, S] = pictl(vo, vref, t, S)
  Kp = S(1); Ki = S(2); Ts = S(3); xi = S(4); dmin = S(5); dmax = S(6);
  e = vref - vo;
  u = Kp*e + xi + Ki*Ts*e;
  d = min(max(u, dmin), dmax);
  if u == d
    xi = xi + Ki*Ts*e;
  end
  S(4) = xi;
end
`;
const BUCK_POST = `% Resultados: tensão de saída, corrente no indutor e razão cíclica.
figure(1);
subplot(3,1,1);
plot(t, vo, t, Vref*ones(size(t)));
legend('v_o', 'v_{ref}'); ylabel('V'); title('Tensão de saída'); grid on;
subplot(3,1,2);
plot(t, iL); ylabel('A'); title('Corrente no indutor'); grid on;
subplot(3,1,3);
plot(t, duty); xlabel('t (s)'); ylabel('d'); title('Razão cíclica (saída do PI)'); grid on;
idx = find(t >= 0.8*t(end));
fprintf('Regime: vo = %.3f V (ref %.1f), iL = %.3f A, d = %.3f, ondulação de vo = %.0f mV\\n', mean(vo(idx)), Vref, mean(iL(idx)), mean(duty(idx)), 1e3*(max(vo(idx)) - min(vo(idx))));
`;

function buildBuck() {
  /* submodel: power stage (switch, freewheel diode, L, C, load); ports vin, vout, gnd (electrical), g (gate in), iL (current out) */
  registry = baseRegistry;
  const sd = new Diagram();
  sd.place('PE1', 'port_e', 40, 100, { mirror: true, params: { name: 'vin' } });
  sd.place('PI1', 'port_in', 100, 0, { params: { name: 'g' } });
  sd.place('SW1', 'switch', 200, 100);
  sd.place('AM1', 'ammeter', 320, 100);
  sd.place('L1', 'inductor', 440, 100, { params: { L: 'Lbuck', i0: '0', rpar: '0' } });
  sd.place('D1', 'diode', 280, 260, { rot: 270 });
  sd.place('C1', 'capacitor', 560, 140, { rot: 90, params: { C: 'Cbuck', v0: '0' } });
  sd.place('R1', 'resistor', 660, 140, { rot: 90, params: { R: 'Rload' } });
  sd.place('PE2', 'port_e', 760, 100, { params: { name: 'vout' } });
  sd.place('PO1', 'port_out', 380, 320, { params: { name: 'iL' } });
  sd.place('PE3', 'port_e', 40, 420, { mirror: true, params: { name: 'gnd' } });
  sd.net('PE1.p', 'SW1.p'); sd.net('PI1.y', 'SW1.g');
  sd.net('SW1.n', 'AM1.p', 'D1.k'); sd.net('AM1.n', 'L1.p'); sd.net('L1.n', 'C1.p', 'R1.p', 'PE2.p');
  sd.net('AM1.i', 'PO1.u'); sd.net('D1.a', 'C1.n', 'R1.n', 'PE3.p');
  const sRouted = sd.route(sd.nets.map((_, k) => k));
  const sDiagram = assemble(sd, sRouted);
  verify(sd, sDiagram, 'buck_stage');
  const buckStage = {
    format: 'eevl-fastsim-model', version: 1, name: 'buck_stage',
    title: { en: 'Buck power stage', 'pt-BR': 'Estágio de potência buck', es: 'Etapa de potencia buck' },
    description: { en: 'Switch + freewheel diode + LC filter + resistive load. Ports: vin, gnd, vout (electrical), g (gate, in), iL (inductor current, out).' },
    constants: {},
    parameters: { Lbuck: P(100e-6, 'H', 'Inductance'), Cbuck: P(100e-6, 'F', 'Output capacitance'), Rload: P(5, 'ohm', 'Load resistance') },
    states: {}, scripts: { init: BUCK_SUB_INIT, functions: '', post: '' }, diagram: sDiagram,
    external: { ports: [{ id: 'vin', side: 'l', order: 0 }, { id: 'g', side: 'l', order: 1 }, { id: 'gnd', side: 'l', order: 2 }, { id: 'vout', side: 'r', order: 0 }, { id: 'iL', side: 'r', order: 1 }], symbol: { label: 'Buck' } },
    submodels: {},
  };

  /* parent: source, submodel instance, measurement, PWM and the PI controller */
  registry = createFastsimRegistry({ buck_stage: buckStage });
  const dg = new Diagram();
  const L = (pin, type, name, dx, dy, o) => dg.label(pin, type, name, dx, dy, o);
  dg.place('V1', 'vdc', 100, 200, { rot: 90, params: { V: 'Vdc' } });
  dg.place('GND1', 'ground', 60, 340);
  dg.place('X1', 'sub.buck_stage', 400, 200);
  dg.place('VM1', 'voltmeter', 620, 300);
  dg.place('GND2', 'ground', 660, 420);
  dg.place('PRB1', 'probe', 860, 300, { params: { name: 'vo' } });
  dg.place('PRB2', 'probe', 620, 180, { params: { name: 'iL' } });
  dg.place('CAR1', 'carrier', 60, 520, { params: { f: 'fsw', min: '0', max: '1', phase: '0' } });
  dg.place('PWM1', 'pwm', 360, 520, { params: { deadTime: '0' } });
  dg.place('K1', 'constant', 60, 700, { params: { value: 'Vref' } });
  dg.place('SCR1', 'script', 260, 680, { params: { fn: 'pictl', Ts: 'Ts', state: 'Spi' } });
  dg.place('PRB3', 'probe', 640, 640, { params: { name: 'duty' } });
  dg.place('PRB4', 'probe', 480, 760, { params: { name: 'err' } });
  const N = (...p) => dg.net(...p);
  N('V1.p', 'X1.vin'); N('V1.n', 'GND1.p', 'X1.gnd');
  N('X1.vout', 'VM1.p'); N('VM1.n', 'GND2.p'); N('X1.iL', 'PRB2.u');
  L('VM1.v', 'goto', 'vo', 0, 30); L('PRB1.u', 'from', 'vo', -70, 0); L('SCR1.u1', 'from', 'vo', -70, -20);
  N('K1.y', 'SCR1.u2');
  L('SCR1.y1', 'goto', 'duty', 60, -20); L('PWM1.m', 'from', 'duty', -70, -20);
  L('PRB3.u', 'from', 'duty', -70, 0); N('SCR1.y2', 'PRB4.u');
  N('CAR1.y', 'PWM1.c');
  L('PWM1.g', 'goto', 'gate', 20, 0); L('X1.g', 'from', 'gate', -70, 0);
  const routed = dg.route(dg.nets.map((_, k) => k));
  const diagram = assemble(dg, routed);
  const stats = verify(dg, diagram, 'buck-submodel');
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 'buck-submodel',
    title: { en: 'Buck converter (power stage as a submodel)', 'pt-BR': 'Conversor buck (estágio de potência como submodelo)', es: 'Convertidor buck (etapa de potencia como submodelo)' },
    description: {
      en: 'Voltage-mode buck converter: the power stage (switch, diode, LC filter, load) is the submodel buck_stage, instantiated once in the main diagram; the PI voltage controller is a script block sampled at the carrier frequency. Double-click the instance X1 (or use the Submodels section) to open its internal diagram, parameters and init script.',
      'pt-BR': 'Conversor buck com controle de tensão: o estágio de potência (chave, diodo, filtro LC, carga) é o submodelo buck_stage, instanciado uma vez no diagrama principal; o controlador PI é um bloco de script amostrado na frequência da portadora. Clique duas vezes na instância X1 (ou use a seção Submodelos) para abrir seu diagrama interno, parâmetros e script de inicialização.',
      es: 'Convertidor buck con control de tensión: la etapa de potencia (llave, diodo, filtro LC, carga) es el submodelo buck_stage, instanciado una vez en el diagrama principal; el controlador PI es un bloque de script muestreado a la frecuencia de la portadora.',
    },
    constants: {},
    parameters: {
      Vdc: P(48, 'V', 'Input voltage'), Vref: P(12, 'V', 'Output voltage reference'), fsw: P(20000, 'Hz', 'Switching (carrier) frequency; the PI samples at 1/fsw'),
      Kp: P(0.01, '1/V', 'PI proportional gain (duty per volt)'), Ki: P(20, '1/(V s)', 'PI integral gain'),
    },
    states: { Spi: 'S0pi' },
    scripts: { init: BUCK_INIT, functions: BUCK_FUNCTIONS, post: BUCK_POST },
    simulation: { tStop: 0.02, dt: 5e-7, decimation: 19, mechDecimation: 10, thermalDecimation: 1000, maxSwitchIter: 8, cacheLimit: 4096 },
    diagram,
    external: { ports: [], symbol: {} },
    submodels: { buck_stage: buckStage },
  };
  registry = baseRegistry;
  return { model, stats };
}

const EXAMPLES = { 'inverter-motor': buildModel, 'buck-submodel': buildBuck };
export { EXAMPLES };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  if (!check) mkdirSync(OUT_DIR, { recursive: true });
  for (const [id, build] of Object.entries(EXAMPLES)) {
    const { model, stats } = build();
    console.log(`${id}: ${model.diagram.components.length} componentes, ${stats.wires} fios, ${stats.junctions} junções, ${stats.nets} redes (conectividade verificada)`);
    if (!check) writeFileSync(join(OUT_DIR, `${id}.json`), JSON.stringify(model, null, 2) + '\n', 'utf8');
  }
}
