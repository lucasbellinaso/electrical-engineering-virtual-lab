/**
 * Rede linear por partes (PWL) para o simulador rápido de sistemas chaveados (docs/FAST-SIM.md, seções 1 e 5).
 *
 * Método: para cada topologia (estados de chaves + diodos) os estados são x = [i_L; v_C]. Indutores viram fontes de
 * corrente x_k, capacitores viram fontes de tensão x_k; monta-se a MNA densa da rede resistiva
 * (tensões de nó + correntes de fontes de tensão), resolve-se uma vez com LU para todas as colunas do lado
 * direito [x | u | 1] e obtém-se v_L e i_C, logo dx/dt = A x + B [u;1]. A coluna constante "1" carrega as quedas Vf dos
 * diodos (Norton: condutância 1/ron e fonte de corrente vf/ron). Saídas y = C x + D [u;1]. Discretização exata ZOH
 * com `c2d`, em cache por topologia (LRU).
 *
 * Analogias (mesmo código, sem casos especiais): mecânico rotacional = velocidade↔tensão, torque↔corrente,
 * inércia J = capacitor ao nó de referência, atrito B = resistor de valor 1/B, mola = indutor 1/k; térmico =
 * temperatura↔tensão, potência↔corrente, Rth = resistor, Cth = capacitor.
 *
 * Convenções de sinal: corrente de R/L/C/V/SW/D positiva de `a` para `b` dentro do elemento; D: a = anodo, b = catodo;
 * IGBTD: a = coletor, b = emissor (corrente positiva c→e; o diodo antiparalelo conduz de e→c).
 * Nó '0' ou 'gnd' é a referência; nós citados em elementos e não declarados são criados automaticamente.
 *
 * @module fastsim/network
 */
import { msolve, inv } from '../core/matrix.js';
import { c2d } from '../core/control.js';
import { eigvals } from '../core/eigen.js';

const GROUND = new Set(['0', 'gnd', 'GND', 0]);

/** @param {string} message @param {Error} [cause] */
function singularError(message, cause) {
  const e = new Error(message);
  e.code = 'FASTSIM_SINGULAR';
  if (cause) e.cause = cause;
  return e;
}

/**
 * @typedef {Object} NetElement
 * @property {string} id
 * @property {'R'|'L'|'M'|'C'|'V'|'I'|'SW'|'D'|'IGBTD'|'THY'|'E'|'G'|'F'|'H'} kind
 * @property {string} [a] @property {string} [b]  nós (IGBTD: a=coletor, b=emissor; também aceita c/e)
 * @property {number} [value] R (Ω), L (H), M (H, mútua), C (F)
 * @property {number} [i0] corrente inicial de L  @property {number} [v0] tensão inicial de C
 * @property {number} [rpar] resistência em paralelo ao L (regulariza cortes de indutores)
 * @property {number} [rser] resistência em série ao C (regulariza laços de capacitores/fontes)
 * @property {number} [input] índice em u (V/I)  @property {number} [gain] ganho da entrada (padrão 1)
 * @property {number} [ron] @property {number} [roff] @property {number} [vf]
 * @property {string} [l1] @property {string} [l2]  ids dos indutores de M
 * @property {string} [cp] @property {string} [cn]  nós de controle de E (VCVS) e G (VCCS); `gain` = ganho (E, F), transcondutância (G) ou transresistência (H)
 * @property {string} [ctrl]  id de um elemento V (p.ex. amperímetro de 0 V) cuja corrente (a→b interno) controla F (CCCS) e H (CCVS)
 * @property {number} [ih]  THY: corrente de manutenção (A); abaixo dela o tiristor desliga
 */

/**
 * @typedef {Object} Topology  entrada do cache
 * @property {string} key @property {Float64Array} Ad @property {Float64Array} Bd
 * @property {Float64Array} C @property {Float64Array} D
 */

/**
 * Cria a rede.
 * @param {{domain?:string, nodes?:string[], elements:NetElement[], probes?:object[]}} spec
 */
export function createNetwork(spec) {
  const domain = spec.domain || 'electrical';
  const nodeNames = [];
  const nodeIdx = new Map();
  const node = (name) => {
    if (name === undefined || name === null) throw new Error('fastsim: elemento sem nó');
    if (GROUND.has(name)) return -1;
    const s = String(name);
    let k = nodeIdx.get(s);
    if (k === undefined) { k = nodeNames.length; nodeNames.push(s); nodeIdx.set(s, k); }
    return k;
  };
  for (const n of spec.nodes || []) node(n);

  const ids = new Set();
  const Ls = [], Cs = [], Vs = [], Is = [], Rs = [], SWs = [], Ds = [], Ms = [], Es = [], Gs = [], Fs = [], Hs = [];
  const all = [];
  let nu = 0;
  const inputOwners = [];
  const reg = (kind, el) => {
    if (kind !== 'M' || el.id !== undefined) {
      if (el.id === undefined) throw new Error(`fastsim: elemento ${kind} sem id`);
      if (ids.has(el.id)) throw new Error(`fastsim: id duplicado '${el.id}'`);
      ids.add(el.id);
    }
  };
  const num = (v, name, el, dflt) => {
    const x = v === undefined ? dflt : v;
    if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`fastsim: ${el.id}: ${name} inválido`);
    return x;
  };
  const useInput = (el) => {
    if (!Number.isInteger(el.input) || el.input < 0) throw new Error(`fastsim: ${el.id}: 'input' deve ser inteiro >= 0`);
    if (el.input + 1 > nu) nu = el.input + 1;
    (inputOwners[el.input] ||= []).push(el.id);
  };
  for (const e of spec.elements || []) {
    const kind = e.kind;
    reg(kind, e);
    const a = kind === 'M' ? -1 : node(e.a ?? e.c ?? e.p), b = kind === 'M' ? -1 : node(e.b ?? e.e ?? e.n);
    const base = { id: e.id, kind, a, b };
    const ctlNodes = () => ({ cp: node(e.cp), cn: node(e.cn ?? '0') });
    if (kind === 'R') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: R deve ser > 0`);
      Rs.push({ ...base, g: 1 / value });
    } else if (kind === 'L') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: L deve ser > 0`);
      const o = { ...base, value, i0: num(e.i0, 'i0', e, 0), gpar: e.rpar ? 1 / e.rpar : 0 };
      Ls.push(o);
    } else if (kind === 'C') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: C deve ser > 0`);
      Cs.push({ ...base, value, v0: num(e.v0, 'v0', e, 0), rser: num(e.rser, 'rser', e, 0) });
    } else if (kind === 'V' || kind === 'I') {
      useInput(e);
      (kind === 'V' ? Vs : Is).push({ ...base, input: e.input, gain: num(e.gain, 'gain', e, 1) });
    } else if (kind === 'SW') {
      SWs.push({ ...base, ron: num(e.ron, 'ron', e, 1e-3), roff: num(e.roff, 'roff', e, 1e6) });
    } else if (kind === 'D' || kind === 'IGBTD' || kind === 'THY') {
      Ds.push({ ...base, ron: num(e.ron, 'ron', e, 1e-3), roff: num(e.roff, 'roff', e, 1e6), vf: num(e.vf, 'vf', e, 0), igbt: kind === 'IGBTD', thy: kind === 'THY', ih: kind === 'THY' ? num(e.ih, 'ih', e, 0) : 0 });
    } else if (kind === 'E') {
      Es.push({ ...base, ...ctlNodes(), gain: num(e.gain, 'gain', e) });
    } else if (kind === 'G') {
      Gs.push({ ...base, ...ctlNodes(), gain: num(e.gain, 'gain', e) });
    } else if (kind === 'F' || kind === 'H') {
      if (typeof e.ctrl !== 'string') throw new Error(`fastsim: ${e.id}: 'ctrl' (id de elemento V) obrigatório`);
      (kind === 'F' ? Fs : Hs).push({ ...base, ctrl: e.ctrl, gain: num(e.gain, 'gain', e) });
    } else if (kind === 'M') {
      Ms.push({ id: e.id, l1: e.l1, l2: e.l2, value: num(e.value, 'value', e) });
    } else throw new Error(`fastsim: tipo de elemento desconhecido '${kind}'`);
    all.push(e);
  }
  const nn = nodeNames.length;
  const nL = Ls.length, nC = Cs.length, nx = nL + nC;
  const lIndex = new Map(Ls.map((l, k) => [l.id, k]));
  const cIndex = new Map(Cs.map((c, k) => [c.id, k]));
  const vIndex = new Map(Vs.map((v, k) => [v.id, k]));
  const elementById = new Map();
  for (const l of [Ls, Cs, Vs, Is, Rs, SWs, Ds, Es, Gs, Fs, Hs]) for (const e of l) elementById.set(e.id, e);
  for (const f of [...Fs, ...Hs]) if (!vIndex.has(f.ctrl)) throw new Error(`fastsim: ${f.id}: elemento de controle '${f.ctrl}' não é uma fonte de tensão V (use um amperímetro/fonte de 0 V)`);
  const vdep = [...Es, ...Hs];
  const vdepIndex = new Map(vdep.map((d, k) => [d.id, k]));

  // Matriz de indutâncias (com mútuas) e sua inversa
  const Lmat = Array.from({ length: nL }, (_, i) => { const r = new Array(nL).fill(0); r[i] = Ls[i].value; return r; });
  for (const m of Ms) {
    const i = lIndex.get(m.l1), j = lIndex.get(m.l2);
    if (i === undefined || j === undefined || i === j) throw new Error(`fastsim: mútua ${m.id ?? ''}: indutores inválidos`);
    Lmat[i][j] += m.value; Lmat[j][i] += m.value;
  }
  let Linv = [];
  if (nL) {
    try { Linv = inv(Lmat); } catch (err) {
      throw singularError('fastsim: matriz de indutâncias singular (acoplamento k >= 1 entre indutores)', err);
    }
  }

  // Chaves e diodos
  const switchIds = [], diodeIds = [];
  const swList = [];   // {el, kind:'SW'|'IGBTD'}
  for (const e of all) if (e.kind === 'SW' || e.kind === 'IGBTD' || e.kind === 'THY') {
    swList.push(elementById.get(e.id)); switchIds.push(e.id);
  }
  const dioList = [];
  for (const e of all) if (e.kind === 'D' || e.kind === 'IGBTD' || e.kind === 'THY') { dioList.push(elementById.get(e.id)); diodeIds.push(e.id); }
  const swIndexOf = new Map(switchIds.map((id, k) => [id, k]));
  const dioIndexOf = new Map(diodeIds.map((id, k) => [id, k]));
  const nsw = switchIds.length, ndio = diodeIds.length;

  const stateNames = [...Ls.map((l) => `i(${l.id})`), ...Cs.map((c) => `v(${c.id})`)];
  const inputNames = Array.from({ length: nu }, (_, k) => (inputOwners[k] || [`u${k}`]).join('+'));

  // Saídas: internas (por chave/diodo) primeiro, depois sondas
  /** @type {{name:string, kind:string, [k:string]:any}[]} */
  const outputs = [];
  const outputIndex = new Map();
  const addOutput = (o) => {
    if (outputIndex.has(o.name)) throw new Error(`fastsim: saída duplicada '${o.name}'`);
    outputIndex.set(o.name, outputs.length); outputs.push(o); return outputs.length - 1;
  };
  for (const s of SWs) {
    addOutput({ name: `${s.id}.i`, kind: 'ielem', el: s });
    addOutput({ name: `${s.id}.v`, kind: 'v', a: s.a, b: s.b });
  }
  for (const d of Ds) {
    addOutput({ name: `${d.id}.i`, kind: 'ielem', el: d });
    addOutput({ name: `${d.id}.v`, kind: 'v', a: d.a, b: d.b });
  }
  const dioOut = dioList.map((d) => ({ cur: outputIndex.get(`${d.id}.i`), volt: outputIndex.get(`${d.id}.v`), sign: d.igbt ? -1 : 1, vf: d.vf, sw: d.igbt ? swIndexOf.get(d.id) : -1, thy: d.thy ? swIndexOf.get(d.id) : -1, ih: d.ih }));
  const isThy = switchIds.map((id) => !!elementById.get(id).thy);
  let sealed = false;

  /**
   * Registra uma sonda. `{id, type:'v', a, b}` (tensão a−b) ou `{id, type:'i', element}`.
   * Deve ser chamada antes de `stepper()`. @returns {number} índice da saída
   */
  function addProbe(p) {
    if (sealed) throw new Error('fastsim: addProbe deve ser chamado antes de stepper()');
    if (!p || p.id === undefined) throw new Error('fastsim: sonda sem id');
    if (p.type === 'v') return addOutput({ name: p.id, kind: 'v', a: node(p.a), b: node(p.b ?? '0') });
    if (p.type === 'i') {
      const el = elementById.get(p.element);
      if (!el) throw new Error(`fastsim: sonda '${p.id}': elemento '${p.element}' inexistente`);
      return addOutput({ name: p.id, kind: 'ielem', el });
    }
    throw new Error(`fastsim: sonda '${p.id}': tipo '${p.type}' inválido`);
  }
  for (const p of spec.probes || []) addProbe(p);

  const x0 = () => Float64Array.from([...Ls.map((l) => l.i0), ...Cs.map((c) => c.v0)]);

  const nvs = Vs.length + Cs.length + vdep.length;
  const nz = nn + nvs;
  const ncol = nx + nu + 1;

  /**
   * Constrói o modelo contínuo para os estados dados.
   * @param {Uint8Array|number[]} sw estados das chaves (ordem de switchIds)
   * @param {Uint8Array|number[]} dio estados efetivos dos diodos (ordem de diodeIds)
   */
  function buildContinuous(sw, dio) {
    const M = Array.from({ length: nz }, () => new Array(nz).fill(0));
    const R = Array.from({ length: nz }, () => new Array(ncol).fill(0));
    const stampG = (a, b, g) => {
      if (a >= 0) M[a][a] += g;
      if (b >= 0) M[b][b] += g;
      if (a >= 0 && b >= 0) { M[a][b] -= g; M[b][a] -= g; }
    };
    // fonte de corrente a→b de valor val*[coluna col]
    const stampI = (a, b, col, val) => {
      if (a >= 0) R[a][col] -= val;
      if (b >= 0) R[b][col] += val;
    };
    for (const r of Rs) stampG(r.a, r.b, r.g);
    for (let k = 0; k < nL; k++) {
      const l = Ls[k];
      if (l.gpar) stampG(l.a, l.b, l.gpar);
      stampI(l.a, l.b, k, 1);
    }
    for (const i of Is) stampI(i.a, i.b, nx + i.input, i.gain);
    for (const s of SWs) stampG(s.a, s.b, sw[swIndexOf.get(s.id)] ? 1 / s.ron : 1 / s.roff);
    for (let k = 0; k < ndio; k++) {
      const d = dioList[k];
      let g, anode, cathode, vfOn = false;
      if (d.igbt && sw[swIndexOf.get(d.id)]) { g = 1 / d.ron; }
      else {
        anode = d.igbt ? d.b : d.a; cathode = d.igbt ? d.a : d.b;
        if (dio[k]) { g = 1 / d.ron; vfOn = true; } else g = 1 / d.roff;
      }
      stampG(d.a, d.b, g);
      if (vfOn && d.vf) stampI(anode, cathode, nx + nu, -g * d.vf);
    }
    let row = nn;
    const sourceRow = (a, b, rser, col, val) => {
      if (a >= 0) { M[row][a] += 1; M[a][row] += 1; }
      if (b >= 0) { M[row][b] -= 1; M[b][row] -= 1; }
      if (rser) M[row][row] -= rser;
      R[row][col] += val;
      row++;
    };
    for (const v of Vs) sourceRow(v.a, v.b, 0, nx + v.input, v.gain);
    for (let k = 0; k < nC; k++) sourceRow(Cs[k].a, Cs[k].b, Cs[k].rser, nL + k, 1);
    // fontes dependentes: E (VCVS) e H (CCVS) têm linha própria (corrente do ramo); G (VCCS) e F (CCCS) só entram em KCL
    const cRow = (id) => nn + vIndex.get(id);
    for (const d of vdep) {
      if (d.a >= 0) { M[row][d.a] += 1; M[d.a][row] += 1; }
      if (d.b >= 0) { M[row][d.b] -= 1; M[d.b][row] -= 1; }
      if (d.kind === 'E') { if (d.cp >= 0) M[row][d.cp] -= d.gain; if (d.cn >= 0) M[row][d.cn] += d.gain; } else M[row][cRow(d.ctrl)] -= d.gain;
      row++;
    }
    for (const g of Gs) {
      for (const [n, sg] of [[g.a, 1], [g.b, -1]]) {
        if (n < 0) continue;
        if (g.cp >= 0) M[n][g.cp] += sg * g.gain;
        if (g.cn >= 0) M[n][g.cn] -= sg * g.gain;
      }
    }
    for (const f of Fs) { const c = cRow(f.ctrl); if (f.a >= 0) M[f.a][c] += f.gain; if (f.b >= 0) M[f.b][c] -= f.gain; }

    let Z;
    try { Z = msolve(M, R, { relTol: 1e-14 }); } catch (err) {
      if (err && err.code === 'SINGULAR_MATRIX') {
        throw singularError(`fastsim: rede singular (domínio ${domain}). Causa provável: laço de capacitores/fontes de tensão, `
          + 'corte de indutores/fontes de corrente, ou nó flutuante sem caminho ao terra; use rser (capacitor) ou rpar (indutor) para regularizar', err);
      }
      throw err;
    }
    for (const rowv of Z) for (const v of rowv) if (!Number.isFinite(v)) throw singularError('fastsim: rede singular (solução não finita). Causa provável: laço de capacitores/fontes ou corte de indutores/fontes', null);

    const zero = new Array(ncol).fill(0);
    const V = (a) => (a < 0 ? zero : Z[a]);
    // dx/dt
    const vL = Ls.map((l) => { const va = V(l.a), vb = V(l.b); return va.map((x, c) => x - vb[c]); });
    const F = [];
    for (let i = 0; i < nL; i++) {
      const r = new Array(ncol).fill(0);
      for (let j = 0; j < nL; j++) { const w = Linv[i][j]; if (w) for (let c = 0; c < ncol; c++) r[c] += w * vL[j][c]; }
      F.push(r);
    }
    for (let k = 0; k < nC; k++) {
      const zr = Z[nn + Vs.length + k];
      F.push(zr.map((v) => v / Cs[k].value));
    }
    const A = F.map((r) => r.slice(0, nx));
    const B = F.map((r) => r.slice(nx));
    // saídas
    const Cm = [], Dm = [];
    for (const o of outputs) {
      const r = new Array(ncol).fill(0);
      if (o.kind === 'v') {
        const va = V(o.a), vb = V(o.b);
        for (let c = 0; c < ncol; c++) r[c] = va[c] - vb[c];
      } else {
        const e = o.el;
        const dv = () => { const va = V(e.a), vb = V(e.b); return va.map((x, c) => x - vb[c]); };
        switch (e.kind) {
          case 'R': { const d = dv(); for (let c = 0; c < ncol; c++) r[c] = e.g * d[c]; break; }
          case 'L': r[lIndex.get(e.id)] = 1; break;
          case 'C': { const z = Z[nn + Vs.length + cIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'V': { const z = Z[nn + vIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'E': case 'H': { const z = Z[nn + Vs.length + nC + vdepIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'G': { const p = V(e.cp), q = V(e.cn); for (let c = 0; c < ncol; c++) r[c] = e.gain * (p[c] - q[c]); break; }
          case 'F': { const z = Z[nn + vIndex.get(e.ctrl)]; for (let c = 0; c < ncol; c++) r[c] = e.gain * z[c]; break; }
          case 'I': r[nx + e.input] = e.gain; break;
          case 'SW': { const g = sw[swIndexOf.get(e.id)] ? 1 / e.ron : 1 / e.roff; const d = dv(); for (let c = 0; c < ncol; c++) r[c] = g * d[c]; break; }
          default: { // D / IGBTD
            const k = dioIndexOf.get(e.id);
            const d = dv();
            if (e.igbt && sw[swIndexOf.get(e.id)]) { const g = 1 / e.ron; for (let c = 0; c < ncol; c++) r[c] = g * d[c]; break; }
            const on = dio[k], g = on ? 1 / e.ron : 1 / e.roff;
            for (let c = 0; c < ncol; c++) r[c] = g * d[c];
            // D: i(a→b) = g(va−vb) − g·vf·on ; IGBTD (c→e): i = g(vc−ve) + g·vf·on
            if (on && e.vf) r[nx + nu] += (e.igbt ? 1 : -1) * g * e.vf;
          }
        }
      }
      Cm.push(r.slice(0, nx)); Dm.push(r.slice(nx));
    }
    return { A, B, C: Cm, D: Dm };
  }

  const flat = (M, rows, cols) => {
    const f = new Float64Array(rows * cols);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) f[i * cols + j] = M[i][j];
    return f;
  };

  /**
   * Cria um integrador discreto exato (ZOH) de passo fixo `dt`.
   * @param {number} dt
   * @param {{cacheLimit?:number, maxSwitchIter?:number}} [opts]
   */
  function stepper(dt, opts = {}) {
    if (!(dt > 0) || !Number.isFinite(dt)) throw new Error('fastsim: dt deve ser > 0');
    sealed = true;
    const cacheLimit = Math.max(1, opts.cacheLimit ?? 4096);
    const maxSwitchIter = Math.max(1, opts.maxSwitchIter ?? 8);
    const tolI = opts.diodeTolI ?? 1e-12, tolV = opts.diodeTolV ?? 1e-9;
    const ny = outputs.length, nb = nu + 1;
    /** @type {Map<string, Topology>} */
    const cache = new Map();
    const diodeStates = new Uint8Array(ndio);
    const eff = new Uint8Array(ndio);          // estados efetivos (gate ligado ⇒ diodo do IGBTD não conta)
    const lastSw = new Uint8Array(nsw), lastEff = new Uint8Array(ndio);
    const swNorm = new Uint8Array(nsw);
    const gateThy = new Uint8Array(nsw);   // comando de gate dos tiristores (fora da chave de topologia: só o estado do diodo importa)
    let topo = null;
    const st = { cacheHits: 0, cacheMisses: 0, buildMs: 0 };
    const xs = new Float64Array(nx), xn = new Float64Array(nx), ys = new Float64Array(ny), y0 = new Float64Array(ny);
    /** Conta (e, se apply, aplica) diodos inconsistentes em y. */
    function flipDiodes(y, apply) {
      let flips = 0;
      for (let k = 0; k < ndio; k++) {
        const d = dioOut[k];
        if (d.sw >= 0 && swNorm[d.sw]) continue;
        if (diodeStates[k]) { if (d.sign * y[d.cur] < d.ih - tolI) { flips++; if (apply) diodeStates[k] = 0; } }
        else if (d.sign * y[d.volt] > d.vf + tolV && (d.thy < 0 || gateThy[d.thy])) { flips++; if (apply) diodeStates[k] = 1; }
      }
      return flips;
    }
    const res = { iterations: 0, topologyKey: '' };
    // Eventos dentro do passo: sub-intervalos de duração m·dt/nq (m inteiro), com (Ad,Bd) em um LRU próprio (C,D são os da topologia).
    const nq = Math.max(1, Math.round(1 / (opts.tauQuant ?? 1e-6)));
    const tauLimit = Math.max(1, opts.eventCacheLimit ?? 8192);
    /** @type {Map<string, {Ad:Float64Array, Bd:Float64Array}>} */
    const tauCache = new Map();
    const stE = { subSteps: 0, tauHits: 0, tauMisses: 0 };
    const y1 = new Float64Array(ny);
    let hook = null;

    function lookup() {
      for (let k = 0; k < ndio; k++) {
        const s = dioList[k].igbt ? swNorm[swIndexOf.get(dioList[k].id)] : 0;
        eff[k] = s ? 0 : diodeStates[k];
      }
      let changed = topo === null;
      if (!changed) {
        for (let k = 0; k < nsw; k++) if (swNorm[k] !== lastSw[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < ndio; k++) if (eff[k] !== lastEff[k]) { changed = true; break; }
      }
      if (!changed) { st.cacheHits++; return topo; }
      lastSw.set(swNorm); lastEff.set(eff);
      let key = '';
      for (let k = 0; k < nsw; k++) key += swNorm[k];
      key += '|';
      for (let k = 0; k < ndio; k++) key += eff[k];
      let t = cache.get(key);
      if (t) { cache.delete(key); cache.set(key, t); st.cacheHits++; topo = t; return t; }
      st.cacheMisses++;
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const c = buildContinuous(swNorm, eff);
      let Ad = [], Bd = [];
      if (nx) ({ Ad, Bd } = c2d(c.A, c.B, dt));
      t = { key, Ad: flat(Ad, nx, nx), Bd: flat(Bd, nx, nb), C: flat(c.C, ny, nx), D: flat(c.D, ny, nb), cont: { A: c.A, B: c.B } };
      st.buildMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      cache.set(key, t);
      if (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
      topo = t; return t;
    }

    function evalOut(t, x, u, y) {
      const { C, D } = t;
      for (let i = 0; i < ny; i++) {
        let s = D[i * nb + nu];
        for (let j = 0; j < nu; j++) s += D[i * nb + j] * u[j];
        for (let j = 0; j < nx; j++) s += C[i * nx + j] * x[j];
        y[i] = s;
      }
    }

    // linhas de saída que importam à verificação de diodos (e às perdas): demais só no fim do passo
    const diodeRows = new Int32Array([...new Set(dioOut.flatMap((d) => [d.cur, d.volt]))]);
    function evalRows(t, x, u, y) {
      const { C, D } = t;
      for (let r = 0; r < diodeRows.length; r++) {
        const i = diodeRows[r];
        let s = D[i * nb + nu];
        for (let j = 0; j < nu; j++) s += D[i * nb + j] * u[j];
        for (let j = 0; j < nx; j++) s += C[i * nx + j] * x[j];
        y[i] = s;
      }
    }

    function loadSwitches(sw) {
      for (let k = 0; k < nsw; k++) setSw(k, sw && sw[k] ? 1 : 0);
    }
    function setSw(k, v) { if (isThy[k]) { gateThy[k] = v; swNorm[k] = 0; } else swNorm[k] = v; }

    /** Avança `m/nq·dt` com os estados de chaves atuais (swNorm); y de fim em y1. @returns {number} iterações */
    function subStep(x, u, m) {
      xs.set(x);
      const h = dt * m / nq;
      let it = 0, t, ad, bd;
      for (;;) {
        it++;
        t = lookup();
        if (ndio || hook) {
          evalRows(t, xs, u, y0);
          if (ndio && flipDiodes(y0, it < maxSwitchIter) && it < maxSwitchIter) continue;
        }
        if (m === nq) { ad = t.Ad; bd = t.Bd; } else {
          const k = `${t.key}@${m}`;
          let tt = tauCache.get(k);
          if (tt) { tauCache.delete(k); tauCache.set(k, tt); stE.tauHits++; } else {
            stE.tauMisses++;
            const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            let Ad = [], Bd = [];
            if (nx) ({ Ad, Bd } = c2d(t.cont.A, t.cont.B, h));
            tt = { Ad: flat(Ad, nx, nx), Bd: flat(Bd, nx, nb) };
            st.buildMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
            tauCache.set(k, tt);
            if (tauCache.size > tauLimit) tauCache.delete(tauCache.keys().next().value);
          }
          ad = tt.Ad; bd = tt.Bd;
        }
        for (let i = 0; i < nx; i++) {
          let s = bd[i * nb + nu];
          for (let j = 0; j < nx; j++) s += ad[i * nx + j] * xs[j];
          for (let j = 0; j < nu; j++) s += bd[i * nb + j] * u[j];
          xn[i] = s;
        }
        evalOut(t, xn, u, y1);
        if (ndio === 0) break;
        if (!flipDiodes(y1, it < maxSwitchIter) || it >= maxSwitchIter) break;
      }
      stE.subSteps++;
      if (hook) hook(h, y0, y1, swNorm);
      x.set(xn);
      return it;
    }

    const api = {
      diodeStates,
      /**
       * Avança um passo dt. Atualiza x in place; escreve y (fim do passo) em out.
       * @param {Float64Array} x @param {ArrayLike<number>} u @param {Uint8Array|number[]} switchStates
       * @param {Float64Array} [out] @returns {{iterations:number, topologyKey:string}}
       */
      step(x, u, switchStates, out) {
        loadSwitches(switchStates);
        xs.set(x);
        let it = 0, t;
        for (;;) {
          it++;
          t = lookup();
          // consistência no início do passo (x conhecido): detecta diodos que devem comutar numa transição rígida
          if (ndio) {
            evalRows(t, xs, u, y0);
            if (flipDiodes(y0, it < maxSwitchIter) && it < maxSwitchIter) continue;
          }
          const { Ad, Bd } = t;
          for (let i = 0; i < nx; i++) {
            let s = Bd[i * nb + nu];
            for (let j = 0; j < nx; j++) s += Ad[i * nx + j] * xs[j];
            for (let j = 0; j < nu; j++) s += Bd[i * nb + j] * u[j];
            xn[i] = s;
          }
          evalOut(t, xn, u, ys);
          if (ndio === 0) break;
          // consistência no fim do passo
          if (!flipDiodes(ys, it < maxSwitchIter) || it >= maxSwitchIter) break;
        }
        if (hook) { if (!ndio) evalRows(t, xs, u, y0); hook(dt, y0, ys, swNorm); }
        x.set(xn);
        if (out) for (let i = 0; i < ny; i++) out[i] = ys[i];
        res.iterations = it; res.topologyKey = t.key;
        return res;
      },
      /**
       * Define (ou remove, com null) o gancho `(h, yInicio, yFim, estadosDasChaves)` chamado após cada sub-intervalo aceito
       * (um por `step`; um por trecho em `stepEvents`). `yInicio` já usa a topologia do trecho (depois de comutar chaves/diodos).
       */
      setSubStepHook(fn) { hook = fn || null; },
      /**
       * Passo dt com comutações em instantes exatos. `events = [{tau, switchIndex, newState}]` (tau em segundos dentro de [0, dt],
       * qualquer ordem); `switchStates` são os estados no início do passo. O passo é dividido nos instantes (quantizados em
       * dt·tauQuant); cada trecho usa (Ad(h), Bd(h)) por `c2d` em cache LRU (chave topologia + h quantizado). Diodos como em `step`
       * (verificados no início e no fim de cada trecho). Sem eventos ⇒ idêntico a `step`.
       * @param {Float64Array} x @param {ArrayLike<number>} u @param {Uint8Array|number[]} switchStates
       * @param {{tau:number, switchIndex:number, newState:number|boolean}[]} events @param {Float64Array} [out]
       */
      stepEvents(x, u, switchStates, events, out) {
        if (!events || events.length === 0) return api.step(x, u, switchStates, out);
        loadSwitches(switchStates);
        const evs = events.map((e, i) => ({ n: Math.min(nq, Math.max(0, Math.round(e.tau / dt * nq))), k: e.switchIndex, v: e.newState ? 1 : 0, i }))
          .sort((a, b) => a.n - b.n || a.i - b.i);
        { // descarta eventos que não mudam o estado corrente (evita dividir o passo à toa)
          const cur = Uint8Array.from(swNorm.map((v, k) => (isThy[k] ? gateThy[k] : v))); let w = 0;
          for (const ev of evs) if (cur[ev.k] !== ev.v) { cur[ev.k] = ev.v; evs[w++] = ev; }
          evs.length = w;
        }
        let nPrev = 0, total = 0, e = 0;
        while (true) {
          const nNext = e < evs.length ? evs[e].n : nq;
          if (nNext > nPrev) { total += subStep(x, u, nNext - nPrev); nPrev = nNext; }
          if (e >= evs.length) break;
          while (e < evs.length && evs[e].n === nNext) { setSw(evs[e].k, evs[e].v); e++; }
        }
        if (out) for (let i = 0; i < ny; i++) out[i] = y1[i];
        res.iterations = total; res.topologyKey = topo ? topo.key : '';
        return res;
      },
      /** Saídas para (x,u) com a topologia atual (ou com `switchStates`, se dado). */
      output(x, u, out, switchStates) {
        if (switchStates) loadSwitches(switchStates);
        else if (topo === null) loadSwitches(null);
        evalOut(lookup(), x, u, out);
        return out;
      },
      stats() { return { topologies: cache.size, cacheHits: st.cacheHits, cacheMisses: st.cacheMisses, buildMs: st.buildMs, subSteps: stE.subSteps, tauCacheSize: tauCache.size, tauHits: stE.tauHits, tauMisses: stE.tauMisses }; },
    };
    return api;
  }

  return {
    domain, nx, nu, get ny() { return outputs.length; },
    x0, switchIds, diodeIds, stateNames, inputNames,
    get outputNames() { return outputs.map((o) => o.name); },
    outputIndex: (name) => outputIndex.get(name) ?? -1,
    nodeNames,
    addProbe, stepper,
    /**
     * Escalas de tempo da topologia dada (padrão: todas as chaves e diodos desligados): autovalores λ de A por `eigvals` (core/eigen.js).
     * `tauMin = 1/max|λ|` (dinâmica mais rápida, inclui oscilação), `tauMax = 1/min|Re λ|` entre autovalores com |Re λ| > 1e-9·max|λ|
     * (mais lenta; Infinity sem dinâmica), `n` = número de autovalores não nulos. Sem estados: tauMin = tauMax = Infinity.
     * @returns {{tauMin:number, tauMax:number, n:number}}
     */
    timeConstants(sw = new Uint8Array(nsw), dio = new Uint8Array(ndio)) {
      if (!nx) return { tauMin: Infinity, tauMax: Infinity, n: 0 };
      const lam = eigvals(buildContinuous(sw, dio).A);
      const mod = lam.map(([re, im]) => Math.hypot(re, im)), top = Math.max(...mod);
      if (!(top > 0)) return { tauMin: Infinity, tauMax: Infinity, n: 0 };
      const re = lam.map(([r]) => Math.abs(r)).filter((r) => r > 1e-9 * top);
      return { tauMin: 1 / top, tauMax: re.length ? 1 / Math.min(...re) : Infinity, n: mod.filter((m) => m > 1e-9 * top).length };
    },
    /** Modelo contínuo (A,B,C,D; B e D com coluna extra constante) para depuração/testes. */
    continuousModel: (sw = new Uint8Array(nsw), dio = new Uint8Array(ndio)) => buildContinuous(sw, dio),
  };
}
