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
 * Elementos não lineares por tabela PWL (NR, NL, NC; docs/FAST-SIM.md seção 8, "Elementos não lineares"): cada elemento tem um
 * segmento ativo k (parte da chave de topologia, como o estado de um diodo). NR: i = G_k v + I_k (Norton, offset na coluna constante);
 * NL: λ(i) com L_k = dλ/di do segmento (estado = corrente, λ contínuo porque a tabela é contínua); NC: q(v) com C_k = dq/dv. Segmentos de
 * NR são verificados no fim do passo (iteração como os diodos); os de NL/NC (variáveis de estado) dividem o passo no cruzamento.
 *
 * Convenções de sinal: corrente de R/L/C/V/SW/D positiva de `a` para `b` dentro do elemento; D: a = anodo, b = catodo;
 * IGBTD: a = coletor, b = emissor (corrente positiva c→e; o diodo antiparalelo conduz de e→c).
 * Nó '0' ou 'gnd' é a referência; nós citados em elementos e não declarados são criados automaticamente.
 *
 * @module fastsim/network
 */
import { msolve, inv } from '../core/matrix.js';
import { activeKernels } from '../core/wasm-kernels.js';
import { c2dSlope, c2dWithSlope } from '../core/control.js';
import { eigvals } from '../core/eigen.js';

const GROUND = new Set(['0', 'gnd', 'GND', 0]);

/**
 * Tabela linear por partes (pontos (x_j, y_j), x estritamente crescente): segmento k vai de x_k a x_{k+1}; os extremos são
 * extrapolados linearmente (segmentos 0 e n-2 se estendem ao infinito). `slope[k]`, `off[k]` com y = slope·x + off no segmento k.
 * @param {ArrayLike<number>} xs @param {ArrayLike<number>} ys @param {string} who  nome para mensagens
 */
export function makeTable(xs, ys, who) {
  const n = xs?.length;
  if (!(n >= 2) || !ys || ys.length !== n) throw new Error(`fastsim: ${who}: tabela deve ter >= 2 pontos e x, y de mesmo comprimento`);
  const x = Float64Array.from(xs), y = Float64Array.from(ys);
  for (let k = 0; k < n; k++) if (!Number.isFinite(x[k]) || !Number.isFinite(y[k])) throw new Error(`fastsim: ${who}: tabela com valor não finito`);
  for (let k = 1; k < n; k++) if (!(x[k] > x[k - 1])) throw new Error(`fastsim: ${who}: x da tabela deve ser estritamente crescente`);
  const slope = new Float64Array(n - 1), off = new Float64Array(n - 1);
  for (let k = 0; k < n - 1; k++) { slope[k] = (y[k + 1] - y[k]) / (x[k + 1] - x[k]); off[k] = y[k] - slope[k] * x[k]; }
  return { n, nseg: n - 1, x, y, slope, off, tol: 1e-9 * (x[n - 1] - x[0]) };
}
/** Segmento de `v` na tabela; com `cur >= 0` mantém o segmento corrente se v está dentro dele ± tol (histerese que evita vibração na fronteira). */
export function locateSegment(tb, v, cur = -1) {
  const m = tb.nseg;
  if (cur >= 0 && (cur === 0 || v >= tb.x[cur] - tb.tol) && (cur === m - 1 || v <= tb.x[cur + 1] + tb.tol)) return cur;
  let lo = 0, hi = m - 1;   // maior k com x[k] <= v (k >= 1), senão 0
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tb.x[mid] <= v) lo = mid; else hi = mid - 1; }
  return lo;
}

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
 * @property {'R'|'L'|'M'|'MR'|'MC'|'C'|'V'|'I'|'SW'|'D'|'IGBTD'|'THY'|'E'|'G'|'F'|'H'|'XF'|'NR'|'NL'|'NC'} kind
 * @property {string} [a] @property {string} [b]  nós (IGBTD: a=coletor, b=emissor; também aceita c/e)
 * @property {number} [value] R (Ω), L (H), M (H, mútua), C (F)
 * @property {number} [i0] corrente inicial de L  @property {number} [v0] tensão inicial de C
 * @property {number} [rpar] resistência em paralelo ao L (regulariza cortes de indutores)
 * @property {number} [rser] resistência em série ao C (regulariza laços de capacitores/fontes)
 * @property {number} [input] índice em u (V/I)  @property {number} [gain] ganho da entrada (padrão 1)
 * @property {number} [ron] @property {number} [roff] @property {number} [vf]
 * @property {string} [l1] @property {string} [l2]  ids dos indutores de M e MR; de MC, `c1` e `c2` são os ids dos capacitores
 *   MR: resistência acoplada em série com os indutores, queda R·i(l2) no ramo l1 e R·i(l1) no ramo l2; com l1 = l2, resistência própria em série (dentro de `rpar`, se houver). Sem nó extra.
 *   MC: termo fora da diagonal da matriz de capacitâncias, i(c1) += C·dv(c2)/dt e vice-versa (negativo entre os condutores de uma linha; a matriz completa deve ser definida positiva).
 * @property {string} [cp] @property {string} [cn]  nós de controle de E (VCVS) e G (VCCS); `gain` = ganho (E, F), transcondutância (G) ou transresistência (H)
 * @property {string} [ctrl]  id de um elemento V (p.ex. amperímetro de 0 V) cuja corrente (a→b interno) controla F (CCCS) e H (CCVS)
 * @property {ArrayLike<number>} [x] @property {ArrayLike<number>} [y]  NR: pontos (v, i); NL: (i, λ); NC: (v, q); x estritamente crescente
 * @property {number} [gmin]  NR: condutância somada à tabela (i += gmin·v; regulariza trechos de inclinação ~0)
 * @property {string} [sa] @property {string} [sb]  XF (transformador ideal): nós do secundário; `a`,`b` = primário e `ratio` = n com v(a,b) = n·v(sa,sb), i(sa) = −n·i(a)
 * @property {number} [ih]  THY: corrente de manutenção (A) quando o gate está desligado
 * @property {boolean} [initialOn] THY: initial conducting topology, subject to network consistency
 * @property {boolean} [tvar]  D/IGBTD/THY: `ron`/`vf` variáveis em execução (`stepper.setDeviceBins`; dependência da temperatura de junção, docs/FAST-SIM.md seção 8)
 */

/**
 * @typedef {Object} Topology  entrada do cache
 * @property {string} key @property {Float64Array} Ad @property {Float64Array} Bd
 * @property {Float64Array} C @property {Float64Array} D
 */

/**
 * Trabalho mínimo nx·(nx + nu + 1) para usar o kernel WebAssembly no passo: abaixo dele a cópia de x e u custa mais que
 * a conta (medido em Node 22: empate perto de nx = 6; nx = 20 é 2× mais rápido). Ver docs/WASM-KERNELS.md.
 */
export const WASM_MIN_WORK = 100;
/** O mesmo para as saídas (`evalOut`), em ny·(nx + nu + 1) produtos. */
export const WASM_MIN_WORK_OUT = 200;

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
  const Ls = [], Cs = [], Vs = [], Is = [], Rs = [], SWs = [], Ds = [], Ms = [], MRs = [], MCs = [], Es = [], Gs = [], Fs = [], Hs = [], NRs = [], XFs = [];
  const all = [];
  let nu = 0;
  const inputOwners = [];
  const COUPLING = new Set(['M', 'MR', 'MC']);   // sem nós: ligam estados de outros elementos
  const reg = (kind, el) => {
    if (!COUPLING.has(kind) || el.id !== undefined) {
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
  // parasitic resistances of the passive elements (`rser` of C/NC, `rpar` of L/NL): omitted or 0 = none; negative, NaN or infinite is refused, never corrected
  const passive = (e, key) => {
    const x = e[key];
    if (x === undefined) return 0;
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) throw new Error(`fastsim: ${e.id}: ${key} deve ser finito e ≥ 0 (valor: ${x})`);
    return x;
  };
  const useInput = (el) => {
    if (!Number.isInteger(el.input) || el.input < 0) throw new Error(`fastsim: ${el.id}: 'input' deve ser inteiro >= 0`);
    if (el.input + 1 > nu) nu = el.input + 1;
    (inputOwners[el.input] ||= []).push(el.id);
  };
  // Conventional IGBT (`reverseBlock`): the channel conducts only collector -> emitter and only with the gate high; it is a hidden one-way element
  // (`<id>_ch`: an ideal diode of resistance Ron, enabled by the gate of its IGBTD) in parallel with the antiparallel diode of the IGBTD itself, which
  // conducts in both gate states. Without the flag (MOSFET) the channel stays a plain Ron in both directions with the gate high and the body diode ignored.
  const withChannels = (list) => list.flatMap((e) => (e.kind === 'IGBTD' && e.reverseBlock
    ? [e, { id: `${e.id}_ch`, kind: 'D', a: e.a ?? e.c, b: e.b ?? e.e, ron: e.ron, roff: 1e18, vf: 0, tvar: e.tvar, chOf: e.id }] : [e]));
  for (const e of withChannels(spec.elements || [])) {
    const kind = e.kind;
    reg(kind, e);
    const a = COUPLING.has(kind) ? -1 : node(e.a ?? e.c ?? e.p), b = COUPLING.has(kind) ? -1 : node(e.b ?? e.e ?? e.n);
    const base = { id: e.id, kind, a, b };
    const ctlNodes = () => ({ cp: node(e.cp), cn: node(e.cn ?? '0') });
    if (kind === 'R') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: R deve ser > 0`);
      Rs.push({ ...base, value, g: 1 / value, ctl: !!e.ctl });
    } else if (kind === 'L') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: L deve ser > 0`);
      const o = { ...base, value, i0: num(e.i0, 'i0', e, 0), gpar: passive(e, 'rpar') ? 1 / e.rpar : 0, ctl: !!e.ctl };
      Ls.push(o);
    } else if (kind === 'NL') {
      const tbl = makeTable(e.x, e.y, `${e.id}`);
      if (tbl.slope.some((s) => !(s > 0))) throw new Error(`fastsim: ${e.id}: λ(i) deve ser estritamente crescente (L_k > 0)`);
      Ls.push({ ...base, kind: 'L', nl: 'NL', tbl, value: tbl.slope[locateSegment(tbl, num(e.i0, 'i0', e, 0))], i0: num(e.i0, 'i0', e, 0), gpar: passive(e, 'rpar') ? 1 / e.rpar : 0 });
    } else if (kind === 'NC') {
      const tbl = makeTable(e.x, e.y, `${e.id}`);
      if (tbl.slope.some((s) => !(s > 0))) throw new Error(`fastsim: ${e.id}: q(v) deve ser estritamente crescente (C_k > 0)`);
      Cs.push({ ...base, kind: 'C', nl: 'NC', tbl, value: tbl.slope[locateSegment(tbl, num(e.v0, 'v0', e, 0))], v0: num(e.v0, 'v0', e, 0), rser: passive(e, 'rser') });
    } else if (kind === 'NR') {
      const gmin = num(e.gmin, 'gmin', e, 0);
      if (!(gmin >= 0)) throw new Error(`fastsim: ${e.id}: gmin deve ser >= 0`);
      const xs = Array.from(e.x ?? []);
      const tbl = makeTable(xs, Array.from(e.y ?? [], (yy, k) => yy + gmin * xs[k]), `${e.id}`);
      if (!e.signed && tbl.slope.some((s) => !(s >= 0))) throw new Error(`fastsim: ${e.id}: i(v) deve ser não decrescente (inclinação >= 0)`);   // `signed` (cpl_dc): a carga de potência constante tem inclinação negativa
      NRs.push({ ...base, tbl, gmin, bank: !!e.bank, signed: !!e.signed });
    } else if (kind === 'C') {
      const value = num(e.value, 'value', e);
      if (!(value > 0)) throw new Error(`fastsim: ${e.id}: C deve ser > 0`);
      Cs.push({ ...base, value, v0: num(e.v0, 'v0', e, 0), rser: passive(e, 'rser'), ctl: !!e.ctl });
    } else if (kind === 'V' || kind === 'I') {
      useInput(e);
      (kind === 'V' ? Vs : Is).push({ ...base, input: e.input, gain: num(e.gain, 'gain', e, 1) });
    } else if (kind === 'SW') {
      SWs.push({ ...base, ron: num(e.ron, 'ron', e, 1e-3), roff: num(e.roff, 'roff', e, 1e6) });
    } else if (kind === 'D' || kind === 'IGBTD' || kind === 'THY') {
      { const ron = num(e.ron, 'ron', e, 1e-3), vf = num(e.vf, 'vf', e, 0);
        Ds.push({ ...base, ron, roff: num(e.roff, 'roff', e, 1e6), vf, ron0: ron, vf0: vf, tvar: !!e.tvar, igbt: kind === 'IGBTD', uni: !!e.reverseBlock, chOf: e.chOf, thy: kind === 'THY', ih: kind === 'THY' ? num(e.ih, 'ih', e, 0) : 0, initialOn: kind === 'THY' && e.initialOn === true }); }
    } else if (kind === 'E') {
      Es.push({ ...base, ...ctlNodes(), gain: num(e.gain, 'gain', e) });
    } else if (kind === 'G') {
      Gs.push({ ...base, ...ctlNodes(), gain: num(e.gain, 'gain', e) });
    } else if (kind === 'F' || kind === 'H') {
      if (typeof e.ctrl !== 'string') throw new Error(`fastsim: ${e.id}: 'ctrl' (id de elemento V) obrigatório`);
      (kind === 'F' ? Fs : Hs).push({ ...base, ctrl: e.ctrl, gain: num(e.gain, 'gain', e) });
    } else if (kind === 'XF') {
      const ratio = num(e.ratio, 'ratio', e);
      if (!ratio) throw new Error(`fastsim: ${e.id}: ratio deve ser ≠ 0`);
      XFs.push({ ...base, sa: node(e.sa), sb: node(e.sb), ratio, tapped: !!e.tapped });
    } else if (kind === 'M') {
      Ms.push({ id: e.id, l1: e.l1, l2: e.l2, value: num(e.value, 'value', e) });
    } else if (kind === 'MR') {
      MRs.push({ id: e.id, l1: e.l1, l2: e.l2, value: num(e.value, 'value', e) });
    } else if (kind === 'MC') {
      MCs.push({ id: e.id, c1: e.c1, c2: e.c2, value: num(e.value, 'value', e) });
    } else throw new Error(`fastsim: tipo de elemento desconhecido '${kind}'`);
    all.push(e);
  }
  const nn = nodeNames.length;
  const nL = Ls.length, nC = Cs.length, nx = nL + nC;
  const lIndex = new Map(Ls.map((l, k) => [l.id, k]));
  const cIndex = new Map(Cs.map((c, k) => [c.id, k]));
  const vIndex = new Map(Vs.map((v, k) => [v.id, k]));
  const elementById = new Map();
  for (const l of [Ls, Cs, Vs, Is, Rs, SWs, Ds, Es, Gs, Fs, Hs, NRs, XFs]) for (const e of l) elementById.set(e.id, e);
  for (const f of [...Fs, ...Hs]) if (!vIndex.has(f.ctrl)) throw new Error(`fastsim: ${f.id}: elemento de controle '${f.ctrl}' não é uma fonte de tensão V (use um amperímetro/fonte de 0 V)`);
  const vdep = [...Es, ...Hs];
  const vdepIndex = new Map(vdep.map((d, k) => [d.id, k]));

  // Segmentos ativos dos elementos não lineares (NR: tensão; NL/NC: estado). `segEls[j]` = {el, tbl, sidx (índice em x, -1 para NR)}.
  const segEls = [];
  for (const r of NRs) { r.si = segEls.length; segEls.push({ el: r, tbl: r.tbl, sidx: -1 }); }
  Ls.forEach((l, k) => { if (l.tbl) { l.si = segEls.length; segEls.push({ el: l, tbl: l.tbl, sidx: k }); } });
  Cs.forEach((c, k) => { if (c.tbl) { c.si = segEls.length; segEls.push({ el: c, tbl: c.tbl, sidx: nL + k }); } });
  const nseg = segEls.length, nNR = NRs.length;
  const stateSegs = [];   // índices em segEls cujo segmento depende do estado (NL, NC)
  segEls.forEach((s, j) => { if (s.sidx >= 0) stateSegs.push(j); });
  const nss = stateSegs.length;
  const segInit = Int32Array.from(segEls, (s) => locateSegment(s.tbl, s.sidx < 0 ? 0 : s.sidx < nL ? Ls[s.sidx].i0 : Cs[s.sidx - nL].v0));
  const Lval = (k, seg) => (Ls[k].tbl ? Ls[k].tbl.slope[seg[Ls[k].si]] : Ls[k].value);
  const Cval = (k, seg) => (Cs[k].tbl ? Cs[k].tbl.slope[seg[Cs[k].si]] : Cs[k].value);

  // Matriz de indutâncias (com mútuas) e sua inversa (com NL: recalculada por segmento)
  const makeLinv = (seg) => {
    const Lmat = Array.from({ length: nL }, (_, i) => { const r = new Array(nL).fill(0); r[i] = Lval(i, seg); return r; });
    for (const m of Ms) {
      const i = lIndex.get(m.l1), j = lIndex.get(m.l2);
      if (i === undefined || j === undefined || i === j) throw new Error(`fastsim: mútua ${m.id ?? ''}: indutores inválidos`);
      Lmat[i][j] += m.value; Lmat[j][i] += m.value;
    }
    if (!nL) return [];
    try { return inv(Lmat); } catch (err) {
      throw singularError('fastsim: matriz de indutâncias singular (acoplamento k >= 1 entre indutores)', err);
    }
  };
  const Linv = makeLinv(segInit);
  const hasNL = Ls.some((l) => l.tbl);
  // Resistências acopladas em série com os indutores (MR): [i, j, R] = queda R·i_j no ramo i
  const Rx = MRs.flatMap((m) => {
    const i = lIndex.get(m.l1), j = lIndex.get(m.l2);
    if (i === undefined || j === undefined) throw new Error(`fastsim: resistência mútua ${m.id ?? ''}: indutores inválidos`);
    return i === j ? [[i, i, m.value]] : [[i, j, m.value], [j, i, m.value]];
  });
  // Matriz de capacitâncias com termos fora da diagonal (MC) e sua inversa; sem MC cada capacitor é independente (null)
  const makeCinv = (seg) => {
    if (!MCs.length) return null;
    const Cmat = Array.from({ length: nC }, (_, i) => { const r = new Array(nC).fill(0); r[i] = Cval(i, seg); return r; });
    for (const m of MCs) {
      const i = cIndex.get(m.c1), j = cIndex.get(m.c2);
      if (i === undefined || j === undefined || i === j) throw new Error(`fastsim: capacitância mútua ${m.id ?? ''}: capacitores inválidos`);
      Cmat[i][j] += m.value; Cmat[j][i] += m.value;
    }
    try { return inv(Cmat); } catch (err) { throw singularError('fastsim: matriz de capacitâncias singular', err); }
  };
  const Cinv = makeCinv(segInit), hasNC = Cs.some((c) => c.tbl);
  // R, L and C whose value comes from a control signal (`ctl`; docs/FAST-SIM.md, "Valor por controle externo"): the value in use is part of the topology key
  // and is set by the stepper's setControlledValue; the placeholder given here only serves the checks and the time constants before the first value.
  const ctlEls = [...Rs, ...Ls, ...Cs].filter((e) => e.ctl), hasCtlL = Ls.some((l) => l.ctl);
  const ctlIndexOf = new Map(ctlEls.map((e, k) => [e.id, k]));
  for (const m of [...Ms, ...MRs]) for (const id of [m.l1, m.l2]) if (Ls[lIndex.get(id)]?.ctl) throw new Error(`fastsim: ${id}: indutor com valor por controle externo não pode ter acoplamento mútuo`);
  for (const m of MCs) for (const id of [m.c1, m.c2]) if (Cs[cIndex.get(id)]?.ctl) throw new Error(`fastsim: ${id}: capacitor com valor por controle externo não pode ter capacitância mútua`);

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
  for (const r of NRs) {
    addOutput({ name: `${r.id}.i`, kind: 'ielem', el: r });
    addOutput({ name: `${r.id}.v`, kind: 'v', a: r.a, b: r.b });
  }
  // Terminal current of every inductor, positive a -> b: iL (the state, probe `type:'i'`) plus the current of the parallel resistance, vL/Rpar (equal to iL without `rpar`)
  for (const l of Ls) addOutput({ name: `${l.id}.iTerminal`, kind: 'ielem', el: l, term: true });
  const nrOut = NRs.map((r) => ({ volt: outputIndex.get(`${r.id}.v`), si: r.si, tbl: r.tbl, bk: r.bank ? NRs.filter((q) => q.bank).indexOf(r) : -1 }));
  const dioOut = dioList.map((d) => ({ cur: outputIndex.get(`${d.id}.i`), volt: outputIndex.get(`${d.id}.v`), sign: d.igbt ? -1 : 1, sw: d.igbt ? swIndexOf.get(d.id) : d.chOf ? swIndexOf.get(d.chOf) : -1, skip: d.igbt && !d.uni ? 1 : d.chOf ? 2 : 0, thy: d.thy ? swIndexOf.get(d.id) : -1, ih: d.ih }));
  const varDev = dioList.filter((d) => d.tvar), nvar = varDev.length, varIndexOf = new Map(varDev.map((d, k) => [d.id, k]));
  const bankNR = NRs.filter((r) => r.bank), nbank = bankNR.length, bankIndexOf = new Map(bankNR.map((r, k) => [r.id, k]));
  const tapXF = XFs.filter((x) => x.tapped), ntap = tapXF.length;   // ideal transformers whose ratio changes while running (voltage regulator)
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

  const xfIndex = new Map(XFs.map((x, k) => [x.id, k]));
  const nvs = Vs.length + Cs.length + vdep.length + XFs.length;
  const nz = nn + nvs;
  const ncol = nx + nu + 1;

  /**
   * Constrói o modelo contínuo para os estados dados.
   * @param {Uint8Array|number[]} sw estados das chaves (ordem de switchIds)
   * @param {Uint8Array|number[]} dio estados efetivos dos diodos (ordem de diodeIds)
   * @param {Int32Array|number[]} [seg] segmentos ativos dos elementos não lineares (ordem de segEls)
   * @param {Float64Array|null} [ratios] relações em uso dos transformadores ideais com `tapped` (padrão: as iniciais)
   */
  function buildContinuous(sw, dio, seg = segInit, ratios = null) {
    // Use a branch-current unknown for each conducting SCR. Computing its current as
    // (Va - Vk - Vf) / Ron loses the sign when Ron/Roff spans many orders of magnitude.
    const thyRows = new Map();
    for (let k = 0; k < ndio; k++) if (dioList[k].thy && dio[k]) thyRows.set(dioList[k].id, nz + thyRows.size);
    const size = nz + thyRows.size;
    const M = Array.from({ length: size }, () => new Array(size).fill(0));
    const R = Array.from({ length: size }, () => new Array(ncol).fill(0));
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
    for (const r of NRs) { const k = seg[r.si]; stampG(r.a, r.b, r.tbl.slope[k]); stampI(r.a, r.b, nx + nu, r.tbl.off[k]); }   // i = G_k v + I_k (Norton)
    for (let k = 0; k < nL; k++) {
      const l = Ls[k];
      if (l.gpar) stampG(l.a, l.b, l.gpar);
      stampI(l.a, l.b, k, 1);
    }
    for (const i of Is) stampI(i.a, i.b, nx + i.input, i.gain);
    for (const s of SWs) stampG(s.a, s.b, sw[swIndexOf.get(s.id)] ? 1 / s.ron : 1 / s.roff);
    for (let k = 0; k < ndio; k++) {
      const d = dioList[k];
      if (thyRows.has(d.id)) continue; // stamped below as v(a)-v(b)-Ron*i = Vf
      let g, anode, cathode, vfOn = false;
      if (d.igbt && !d.uni && sw[swIndexOf.get(d.id)]) { g = 1 / d.ron; }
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
    // transformador ideal (XF): v(a,b) = ratio·v(sa,sb); corrente z entra por `a` (sai por `b`) e −ratio·z entra por `sa` (sai por `sb`); só linhas de restrição, sem estado
    for (const x of XFs) {
      if (x.a >= 0) { M[x.a][row] += 1; M[row][x.a] += 1; }
      if (x.b >= 0) { M[x.b][row] -= 1; M[row][x.b] -= 1; }
      const ratio = x.tapped && ratios ? ratios[tapXF.indexOf(x)] : x.ratio;
      if (x.sa >= 0) { M[x.sa][row] -= ratio; M[row][x.sa] -= ratio; }
      if (x.sb >= 0) { M[x.sb][row] += ratio; M[row][x.sb] += ratio; }
      row++;
    }
    for (const d of dioList) if (thyRows.has(d.id)) sourceRow(d.a, d.b, d.ron, nx + nu, d.vf);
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
    for (const [i, j, r] of Rx) vL[i][j] -= r;   // coluna j do estado = corrente do indutor j
    const F = [];
    const LinvC = hasNL || hasCtlL ? makeLinv(seg) : Linv;
    for (let i = 0; i < nL; i++) {
      const r = new Array(ncol).fill(0);
      for (let j = 0; j < nL; j++) { const w = LinvC[i][j]; if (w) for (let c = 0; c < ncol; c++) r[c] += w * vL[j][c]; }
      F.push(r);
    }
    const CinvC = hasNC ? makeCinv(seg) : Cinv;
    for (let k = 0; k < nC; k++) {
      if (CinvC) {
        const r = new Array(ncol).fill(0);
        for (let j = 0; j < nC; j++) { const w = CinvC[k][j], zr = Z[nn + Vs.length + j]; if (w) for (let c = 0; c < ncol; c++) r[c] += w * zr[c]; }
        F.push(r); continue;
      }
      const zr = Z[nn + Vs.length + k];
      const cv = Cval(k, seg);
      F.push(zr.map((v) => v / cv));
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
          case 'L': { r[lIndex.get(e.id)] = 1; if (o.term && e.gpar) { const d = dv(); for (let c = 0; c < ncol; c++) r[c] += e.gpar * d[c]; } break; }
          case 'C': { const z = Z[nn + Vs.length + cIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'V': { const z = Z[nn + vIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'E': case 'H': { const z = Z[nn + Vs.length + nC + vdepIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'XF': { const z = Z[nn + Vs.length + nC + vdep.length + xfIndex.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
          case 'G': { const p = V(e.cp), q = V(e.cn); for (let c = 0; c < ncol; c++) r[c] = e.gain * (p[c] - q[c]); break; }
          case 'F': { const z = Z[nn + vIndex.get(e.ctrl)]; for (let c = 0; c < ncol; c++) r[c] = e.gain * z[c]; break; }
          case 'I': r[nx + e.input] = e.gain; break;
          case 'NR': { const k = seg[e.si], d = dv(); for (let c = 0; c < ncol; c++) r[c] = e.tbl.slope[k] * d[c]; r[nx + nu] += e.tbl.off[k]; break; }
          case 'SW': { const g = sw[swIndexOf.get(e.id)] ? 1 / e.ron : 1 / e.roff; const d = dv(); for (let c = 0; c < ncol; c++) r[c] = g * d[c]; break; }
          default: { // D / IGBTD
            const k = dioIndexOf.get(e.id);
            if (thyRows.has(e.id)) { const z = Z[thyRows.get(e.id)]; for (let c = 0; c < ncol; c++) r[c] = z[c]; break; }
            const d = dv();
            if (e.igbt && !e.uni && sw[swIndexOf.get(e.id)]) { const g = 1 / e.ron; for (let c = 0; c < ncol; c++) r[c] = g * d[c]; break; }
            const on = dio[k], g = on ? 1 / e.ron : 1 / e.roff;
            for (let c = 0; c < ncol; c++) r[c] = g * d[c];
            // D: i(a→b) = g(va−vb) − g·vf·on ; IGBTD (c→e): i = g(vc−ve) + g·vf·on
            if (on && e.vf) r[nx + nu] += (e.igbt ? 1 : -1) * g * e.vf;
            // conventional IGBT: the current of the element is the diode's plus the one-way channel's (its own output `<id>_ch.i` is the channel alone)
            if (e.uni) { const ch = elementById.get(`${e.id}_ch`), gc = dio[dioIndexOf.get(ch.id)] ? 1 / ch.ron : 1 / ch.roff; for (let c = 0; c < ncol; c++) r[c] += gc * d[c]; }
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
   * @param {{cacheLimit?:number, maxSwitchIter?:number, wasmMinWork?:number}} [opts] `wasmMinWork` substitui WASM_MIN_WORK; `simd: false` dispensa o módulo SIMD e `simdBudget` limita a memória dele, em f64 (testes)
   */
  function stepper(dt, opts = {}) {
    if (!(dt > 0) || !Number.isFinite(dt)) throw new Error('fastsim: dt deve ser > 0');
    sealed = true;
    const cacheLimit = Math.max(1, opts.cacheLimit ?? 4096);
    const maxSwitchIter = Math.max(1, opts.maxSwitchIter ?? 8);
    // Localização do cruzamento de segmento dos NR algébricos: por padrão só em redes com diodos (opção `localizeNR`), onde a comutação antecipada do NR muda também o
    // estado do diodo no trecho; sem diodos mantém-se o comportamento por passo inteiro (e a recuperação por divisão ao meio) dos testes existentes.
    const locateNR = nNR > 0 && (opts.localizeNR ?? (ndio > 0 || NRs.some((r) => r.signed)));   // cpl_dc (inclinação negativa): cada trecho cruza no máximo um vértice
    const NR_CUTS = 8, NR_CUT_SLOPE = 0.25;   // máximo de divisões por cruzamento de segmento de NR algébrico em um mesmo trecho
    const CAREFUL_FROM = 4, CAREFUL_MAX = 1500, CYCLE_TOL = opts.cycleTol ?? 1e-6;
    const tolI = opts.diodeTolI ?? 1e-12, tolV = opts.diodeTolV ?? 1e-9;
    const ny = outputs.length, nb = nu + 1;
    // Produto Ad·x + Bd·[u;1] em WebAssembly quando initKernels() ativou o módulo (core/wasm-kernels.js); resultado idêntico
    // bit a bit. Em redes muito pequenas a cópia de x e u custa mais que a conta: fica o JavaScript.
    const kern = activeKernels(), wasmMv = kern && nx > 0 && nx * (nx + nb) >= (opts.wasmMinWork ?? WASM_MIN_WORK) ? kern.stateSpace(nx, nu) : null;
    // Com o módulo SIMD ativo, um trecho com a topologia fixa (saídas do início, propagação, saídas do fim) é uma só chamada: `intervalAhead`.
    let simd = kern?.network && nx > 0 && opts.simd !== false ? kern.network(nx, nu, ny, opts.simdBudget) : null;
    const wasmOut = kern && ny * (nx + nb) >= (opts.wasmMinWork ?? WASM_MIN_WORK_OUT) ? kern.outputs(ny, nx, nu) : null;
    /** @type {Map<string, Topology>} */
    const cache = new Map();
    const diodeStates = Uint8Array.from(dioList, (d) => d.initialOn ? 1 : 0);
    const eff = new Uint8Array(ndio);          // estados efetivos (gate ligado ⇒ diodo do IGBTD não conta)
    const lastSw = new Uint8Array(nsw), lastEff = new Uint8Array(ndio);
    const swNorm = new Uint8Array(nsw);
    const gateThy = new Uint8Array(nsw);   // comando de gate dos tiristores (fora da chave de topologia: só o estado do diodo importa)
    let topo = null;
    const st = { cacheHits: 0, cacheMisses: 0, buildMs: 0 };
    // elementos não lineares: segmento ativo (parte da chave), segmentos forçados após um cruzamento dividido, contadores
    const segState = Int32Array.from(segInit), lastSeg = new Int32Array(nseg), forced = new Int32Array(nseg).fill(-1);
    const nchk = ndio + nNR;
    const segSt = { switches: 0, splits: 0, diodeSplits: 0 };
    // localização do cruzamento por zero dos diodos (opts.locateDiodes; docs/FAST-SIM.md seção 9): o passo é dividido no instante interpolado
    const locate = !!opts.locateDiodes && ndio > 0;
    const precise = locate && !!opts.preciseDiodes;
    const trialCache = precise ? new Map() : null;
    const dForce = new Int8Array(ndio).fill(-1), fq = new Int32Array(ndio);
    // parâmetros dependentes da temperatura: bins relativos (ron = ron0·(1 + w·rBin), vf = vf0·(1 + w·vBin)); parte da chave de topologia
    const binW = opts.binWidth ?? 0.01;
    const bins = new Int32Array(2 * nvar), lastBins = new Int32Array(2 * nvar);
    // curve of each NR with `bank` (docs/FAST-SIM.md, gerador fotovoltaico): the id of the curve in use is part of the topology key, so every curve builds its matrices once
    const nrV = new Float64Array(nbank);   // last voltage seen across each bank NR (to relocate the active segment when its table is replaced)
    const nrBin = new Int32Array(nbank), lastNrBin = new Int32Array(nbank), bankSet = new Uint8Array(nbank);
    const xfKey = new Int32Array(ntap), lastXfKey = new Int32Array(ntap), xfRatio = Float64Array.from(tapXF, (x) => x.ratio);   // tap in use of each one: part of the topology key
    const nctl = ctlEls.length, ctlVal = Float64Array.from(ctlEls, (e) => e.value), lastCtl = new Float64Array(nctl), ctlSet = new Uint8Array(nctl);   // value in use of each R, L, C with `ctl`: part of the topology key
    /** Writes the stepper's values into the elements that buildContinuous reads (R: conductance; L, C: value). */
    const loadCtl = () => { for (let k = 0; k < nctl; k++) { const e = ctlEls[k]; e.value = ctlVal[k]; if (e.kind === 'R') e.g = 1 / ctlVal[k]; } };
    const dvf = Float64Array.from(dioList, (d) => d.vf);
    const splitQ = Math.max(1, Math.floor(Math.round(1 / (opts.tauQuant ?? 1e-6)) / 64));   // resolução do instante de cruzamento (unidades de dt/nq)
    const xs = new Float64Array(nx), xn = new Float64Array(nx), ys = new Float64Array(ny), y0 = new Float64Array(ny);
    /* Input shape inside the step (see c2dSlope): the inputs listed by setSlopeInputs follow the parabola through their start, middle and end values instead of a staircase.
     * `u` then carries the value at the middle of the interval; `du` (end − start) and `dk` (2(start + end) − 4·middle) the rest of the shape (inside sub-steps with `sample`
     * the network samples them itself). Without the list nothing changes. */
    let slopeIdx = [], nsl = 0;
    const du = new Float64Array(nu), dk = new Float64Array(nu), slA = new Float64Array(nu), slB = new Float64Array(nu), slC = new Float64Array(nu);
    /** Libera as cópias em painéis de uma topologia ou discretização que sai do cache, ou só as da inclinação. */
    const dropSlope = (obj) => { if (obj.simdSlope) { simd?.free(obj.simdSlope); obj.simdSlope = 0; } };
    const dropPacked = (obj) => {
      dropSlope(obj);
      if (obj.simdState) { simd?.free(obj.simdState); obj.simdState = 0; }
      if (obj.simdOutputs) { simd?.free(obj.simdOutputs); obj.simdOutputs = 0; }
    };
    const evictOldest = (map) => { const [key, obj] = map.entries().next().value; map.delete(key); dropPacked(obj); };
    /** Encerra o SIMD (fim da simulação ou falta de memória no módulo): daqui em diante, os outros kernels ou o JavaScript, com o mesmo resultado. */
    const closeSimd = () => {
      if (!simd) return;
      simd.dispose(); simd = null;
      for (const map of [cache, tauCache]) for (const obj of map.values()) obj.simdOutputs = obj.simdState = obj.simdSlope = 0;
    };
    /** Matrices Bs and Bq (nx × nsl) of a discretization, computed on first use and kept with it. */
    const keepSlope = (obj, r) => {
      const fs = new Float64Array(nx * nsl), fq = new Float64Array(nx * nsl);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nsl; j++) { fs[i * nsl + j] = r.Bs[i][j]; fq[i * nsl + j] = r.Bq[i][j]; }
      obj.Bs = fs; obj.Bq = fq; obj.BsN = nsl; dropSlope(obj);
      return obj;
    };
    /** Discretization of a topology over h: with shaped inputs, Bs and Bq come from the same exponential (c2dWithSlope). */
    const discretize = (cont, h) => (!nx ? { Ad: [], Bd: [], Bs: [], Bq: [] } : c2dWithSlope(cont.A, cont.B, slopeIdx, h));
    const slopeMat = (obj, cont, h) => {
      if (obj.Bs && obj.BsN === nsl) return obj;
      const cols = cont.B.map((row) => slopeIdx.map((j) => row[j]));
      return keepSlope(obj, nx ? c2dSlope(cont.A, cols, h) : { Bs: [], Bq: [] });
    };
    /** The parabola is close to the straight line (a sine is, to second order; an onset or a jump inside the interval is not). */
    const smoothInput = (u0, d, k, um) => Math.abs(k) <= 0.25 * Math.abs(d) + 2e-3 * Math.max(Math.abs(u0), Math.abs(um), Math.abs(u0 + d));
    const addSlope = (m, d, k, xo) => { for (let i = 0; i < nx; i++) { let a = 0; for (let j = 0; j < nsl; j++) a += m.Bs[i * nsl + j] * d[j] + m.Bq[i * nsl + j] * k[j]; xo[i] += a; } };
    /** Segmentos de estado (NL/NC) a partir de x; `forced` (cruzamento dividido) vale uma vez. */
    function selectStateSegs(x) {
      for (let q = 0; q < nss; q++) {
        const j = stateSegs[q], sg = segEls[j];
        if (forced[j] >= 0) { segState[j] = forced[j]; forced[j] = -1; continue; }
        segState[j] = locateSegment(sg.tbl, x[sg.sidx], segState[j]);
      }
    }
    let inconsistency = '';
    function convergenceError(where, offset = 0) {
      const e = new Error(`fastsim: não convergiu em ${maxSwitchIter} iterações (${where}): ${inconsistency}. Pontes de diodos ligadas a fontes ou transformadores sem indutância costumam oscilar na comutação: acrescente indutância de comutação (dispersão ll de transformador, ou um indutor em série).`);
      e.code = 'FASTSIM_CONVERGENCE';
      e.offset = offset;
      return e;
    }
    /** Conta (e, se apply, aplica) segmentos de NR cuja tensão y saiu do segmento ativo. */
    // Careful mode (after CAREFUL_FROM iterations of the same point): the diode / NR state is solved one exchange at a time, in a fixed order (diodes, then NR
    // segments: the least-index rule of principal pivoting), and each NR moves only to the neighbouring segment. A solution at a vertex of a piecewise-linear
    // curve (a point exactly on a segment boundary, a diode at its knee) is inconsistent for both adjacent states and the exchanges cycle. The cycle is detected on the
    // WHOLE configuration (diode states and every segment), not on one element, and the best configuration visited is accepted only if its residuals are within
    // CYCLE_TOL: the relative gap between the line of the active segment and the curve at the computed voltage (NR), the relative violation of the diode condition.
    // Otherwise the iteration goes on to the limit and ends in a convergence error: no silent wrong solution.
    // One context for the whole configuration (diode states + every NR segment), shared by the two checks of the loop: phase 0 (start of the interval: diode
    // conditions at y0, the NR segments are frozen there) and phase 1 (end of the interval / output: NR segments at y1). `seen[phase]` holds the configurations
    // already visited by that check; `res` holds, per configuration, the residual measured by each check. A repeated configuration means a cycle.
    // `need` = checks that apply in the loop that owns the context (bit 0: start check, bit 1: end check); a configuration is only valid once EVERY applicable check was
    // evaluated on it (a residual that was never measured is unknown, not zero).
    const care = { seen: [new Set(), new Set()], res: new Map(), acc: [false, false], need: 3 };
    const resetCareful = (need) => { care.seen[0].clear(); care.seen[1].clear(); care.res.clear(); care.acc[0] = care.acc[1] = false; care.need = need; };
    /** Violation of the constitutive equation of an NR whose active segment is `cur` while the voltage v belongs to `target`: the LARGER of two dimensionless
     *  measures. The current residual (gap between the active line and the curve at v, relative to 1 + |curve|) alone is blind where the curve is flat (the IEC
     *  region far from Voc: a tiny current gap is a large voltage error); the distance of v to the boundary vertex it would have to cross (relative to the table
     *  span, times 10) alone is blind where the slope jumps by orders of magnitude. Only a point near the vertex AND with a small current gap is accepted as a
     *  solution at the vertex instead of a segment of its own. */
    const nrViolation = (tb, cur, target, v) => {
      if (target === cur) return 0;
      const line = tb.slope[cur] * v + tb.off[cur], curve = tb.slope[target] * v + tb.off[target];
      const sc = Math.max(Math.abs(tb.y[0]), Math.abs(tb.y[tb.y.length - 1]), Math.abs(curve), 1e-12), res = Math.abs(line - curve) / sc;   // relative to the scale of the table, not to a fixed 1 A
      const vx = target > cur ? tb.x[cur + 1] : tb.x[cur], span = tb.x[tb.x.length - 1] - tb.x[0];
      return Math.max(res, span > 0 ? 0.01 * Math.abs(v - vx) / span : Infinity);
    };
    function flipNR(y, apply, single = false) {
      let flips = 0;
      for (let k = 0; k < nNR; k++) {
        const r = nrOut[k], cur = segState[r.si], target = locateSegment(r.tbl, y[r.volt], cur);
        if (r.bk >= 0) nrV[r.bk] = y[r.volt];
        if (target === cur || nrViolation(r.tbl, cur, target, y[r.volt]) <= 1e-12) continue;   // at a vertex / collinear segments the active line reproduces the curve at v
        flips++; if (!apply) inconsistency = `${segEls[r.si].el.id}: segmento NR inconsistente`;
        if (apply) { segState[r.si] = single ? cur + Math.sign(target - cur) : target; segSt.switches++; if (single) return flips; }
      }
      return flips;
    }
    /** Largest residual at y of what the check of this phase verifies (0 = consistent): phase 0 the diode conditions (relative current / voltage violation),
     *  phase 1 the constitutive equation of every NR (`nrViolation`). */
    function configResidual(y, phase) {
      let w = 0;
      if (phase === 1) for (let k = 0; k < nNR; k++) { const r = nrOut[k], cur = segState[r.si]; w = Math.max(w, nrViolation(r.tbl, cur, locateSegment(r.tbl, y[r.volt], cur), y[r.volt])); }
      else for (let k = 0; k < ndio; k++) {
        const d = dioOut[k];
        if (gateHolds(d)) continue;
        if (diodeStates[k]) w = Math.max(w, (turnOffCurrent(d) - tolI - d.sign * y[d.cur]) / (1 + Math.abs(y[d.cur])));
        else if (d.thy < 0 || gateThy[d.thy]) w = Math.max(w, (d.sign * y[d.volt] - dvf[k] - tolV) / (1 + Math.abs(y[d.volt])));
      }
      return w;
    }
    /** One careful exchange (phase 0: one diode; phase 1: one NR segment, toward the neighbour). Returns the number of changes (0 = consistent), or a negative code
     *  when the configuration cycles and no configuration of the cycle is valid: -1 = the start of the interval is consistent in some configuration of the cycle and the
     *  contradiction comes from the end of it (the interval is too long: the caller raises a convergence error that `recoverySplits` answers by subdividing),
     *  -2 = the contradiction is at the start (nothing to subdivide). A repeated configuration is a cycle (for example a solution at a vertex of the curve): the
     *  configuration of the cycle with the smallest violation is accepted only if EVERY applicable check was evaluated on it and its worst violation is within CYCLE_TOL. */
    function carefulStep(y, apply, phase) {
      if (!apply) return (phase === 0 ? flipDiodes(y, false, false) : 0) + (phase === 1 ? flipNR(y, false) : 0);
      if (care.acc[phase]) { care.acc[phase] = false; return 0; }
      const key = `${diodeStates.join('')}|${segState.join(',')}`;
      let e = care.res.get(key);
      if (!e) care.res.set(key, e = { w: [NaN, NaN], d: diodeStates.slice(), s: segState.slice() });
      e.w[phase] = configResidual(y, phase);
      if (care.seen[phase].has(key)) {
        const known = (c) => ((care.need & 1) === 0 || !Number.isNaN(c.w[0])) && ((care.need & 2) === 0 || !Number.isNaN(c.w[1]));
        let b = null, bw = Infinity, startOk = false;
        for (const c of care.res.values()) {
          if (!Number.isNaN(c.w[0]) && c.w[0] <= CYCLE_TOL) startOk = true;
          if (!known(c)) continue;
          const m = Math.max((care.need & 1) ? c.w[0] : 0, (care.need & 2) ? c.w[1] : 0);
          if (m < bw) { bw = m; b = c; }
        }
        if (b && bw <= CYCLE_TOL) { diodeStates.set(b.d); segState.set(b.s); care.acc[0] = care.acc[1] = true; return 1; }   // re-evaluate the topology with the accepted configuration
        care.seen[0].clear(); care.seen[1].clear(); care.res.clear();
        return startOk ? -1 : -2;
      }
      care.seen[phase].add(key);
      return phase === 0 ? flipDiodes(y, true, false, true) : flipNR(y, true, true);
    }
    /** Conta (e, se apply, aplica) diodos e segmentos de NR inconsistentes em y; NR só é verificado no fim do passo (`atEnd`). */
    // With gate asserted an SCR may establish current below Ih; without gate it must be latched.
    const turnOffCurrent = (d) => d.thy >= 0 && gateThy[d.thy] ? 0 : d.ih;
    /** The gate fixes the state of this diode: the diode of a MOSFET/legacy IGBTD is off with the gate high (the channel replaces it); the one-way channel of a conventional IGBT is off with the gate low. */
    const gateHolds = (d) => (d.skip === 1 ? !!swNorm[d.sw] : d.skip === 2 ? !swNorm[d.sw] : false);
    function flipDiodes(y, apply, atEnd, single = false) {
      let flips = 0;
      for (let k = 0; k < ndio; k++) {
        const d = dioOut[k];
        if (gateHolds(d)) continue;
        if (atEnd && dForce[k] >= 0) continue;   // cruzou zero no fim deste trecho encurtado: o novo estado vale a partir do próximo trecho
        if (diodeStates[k]) { if (d.sign * y[d.cur] < turnOffCurrent(d) - tolI) { flips++; if (!apply) inconsistency = `${dioList[k].id}: corrente abaixo do limite`; if (apply) diodeStates[k] = 0; if (apply && single) return flips; } }
        else if (d.sign * y[d.volt] > dvf[k] + tolV && (d.thy < 0 || gateThy[d.thy])) { flips++; if (!apply) inconsistency = `${dioList[k].id}: tensão acima de Vf`; if (apply) diodeStates[k] = 1; if (apply && single) return flips; }
      }
      if (atEnd && nNR) flips += flipNR(y, apply);
      return flips;
    }
    const res = { iterations: 0, topologyKey: '' };
    // Eventos dentro do passo: sub-intervalos de duração m·dt/nq (m fracionário nas bordas conhecidas das fontes), com (Ad,Bd) em um LRU próprio (C,D são os da topologia).
    const nq = Math.max(1, Math.round(1 / (opts.tauQuant ?? 1e-6)));
    const tauLimit = Math.max(1, opts.eventCacheLimit ?? 8192);
    /** @type {Map<string, {Ad:Float64Array, Bd:Float64Array}>} */
    const tauCache = new Map();
    const stE = { subSteps: 0, tauHits: 0, tauMisses: 0 };
    const y1 = new Float64Array(ny);
    const recover = nx > 0 && nchk > 0 && maxSwitchIter > 1 && nq > 1;
    // One reusable checkpoint per stepper. x is written only after convergence.
    const savedDiodes = diodeStates.slice(), savedSegments = segState.slice();
    const savedForced = forced.slice(), savedDForce = dForce.slice();
    let recoverySplits = 0;
    const beforeBoundary = new Float64Array(ny), beforeDiodes = diodeStates.slice(), afterDiodes = diodeStates.slice();
    let hook = null, hookAll = false, switchHook = null;
    const switchSnapshot = new Uint8Array(nsw);
    const notifySwitches = (offset) => { if (switchHook) { for (let k = 0; k < nsw; k++) switchSnapshot[k] = isThy[k] ? gateThy[k] : swNorm[k]; switchHook(offset, switchSnapshot); } };

    function lookup() {
      for (let k = 0; k < ndio; k++) {
        eff[k] = gateHolds(dioOut[k]) ? 0 : diodeStates[k];
      }
      let changed = topo === null;
      if (!changed) {
        for (let k = 0; k < nsw; k++) if (swNorm[k] !== lastSw[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < ndio; k++) if (eff[k] !== lastEff[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < nseg; k++) if (segState[k] !== lastSeg[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < bins.length; k++) if (bins[k] !== lastBins[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < nbank; k++) if (nrBin[k] !== lastNrBin[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < ntap; k++) if (xfKey[k] !== lastXfKey[k]) { changed = true; break; }
        if (!changed) for (let k = 0; k < nctl; k++) if (ctlVal[k] !== lastCtl[k]) { changed = true; break; }
      }
      if (!changed) { st.cacheHits++; return topo; }
      lastSw.set(swNorm); lastEff.set(eff); lastSeg.set(segState); lastBins.set(bins); lastNrBin.set(nrBin); lastXfKey.set(xfKey); lastCtl.set(ctlVal);
      let key = '';
      for (let k = 0; k < nsw; k++) key += swNorm[k];
      key += '|';
      for (let k = 0; k < ndio; k++) key += eff[k];
      if (nseg) key += `|${segState.join(',')}`;   // segmentos ativos dos elementos NR/NL/NC fazem parte da topologia
      if (nvar) key += `|T${bins.join(',')}`;     // bins de Ron/Vf dependentes da temperatura também
      if (nbank) key += `|N${nrBin.join(',')}`;   // curva em uso de cada NR com `bank`
      if (ntap) key += `|X${xfKey.join(',')}`;    // relação em uso de cada transformador ideal com `tapped`
      if (nctl) key += `|V${ctlVal.join(',')}`;   // valor em uso de cada R, L, C com controle externo (texto exato do número: mesmo valor, mesma topologia)
      let t = cache.get(key);
      if (t) { cache.delete(key); cache.set(key, t); st.cacheHits++; topo = t; return t; }
      st.cacheMisses++;
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (nctl) loadCtl();
      const c = buildContinuous(swNorm, eff, segState, xfRatio);
      const dz = discretize(c, dt);
      t = { key, Ad: flat(dz.Ad, nx, nx), Bd: flat(dz.Bd, nx, nb), C: flat(c.C, ny, nx), D: flat(c.D, ny, nb), cont: { A: c.A, B: c.B } };
      if (nsl) keepSlope(t, dz);
      st.buildMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      cache.set(key, t);
      if (cache.size > cacheLimit) evictOldest(cache);
      topo = t; return t;
    }

    /** Cópias em painéis, feitas no primeiro uso. Falso se o módulo ficou sem memória: o SIMD é encerrado e o chamador segue sem ele. */
    const packedOutputs = (t) => { if (t.simdOutputs ||= simd.packOutputs(t.C, t.D)) return true; closeSimd(); return false; };
    const packedInterval = (t, obj, h) => {
      if (!packedOutputs(t)) return false;
      if (nsl) slopeMat(obj, t.cont, h);
      if ((obj.simdState ||= simd.packState(obj.Ad, obj.Bd)) && (!nsl || (obj.simdSlope ||= simd.packSlope(obj.Bs, obj.Bq, nsl)))) return true;
      closeSimd(); return false;
    };
    function evalOut(t, x, u, y) {
      const { C, D } = t;
      if (simd && packedOutputs(t)) { simd.outputs(t.simdOutputs, x, u, y); return; }
      if (wasmOut) { wasmOut(C, D, x, u, y); return; }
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

    /** Forma da entrada j no trecho, medida por `sample`: variação em slB, curvatura em slC (nenhuma, se não é suave). */
    const shapeAt = (j, um) => { const k = 2 * (2 * slA[j] + slB[j]) - 4 * um; if (smoothInput(slA[j], slB[j], k, um)) slC[j] = k; else { slB[j] = 0; slC[j] = 0; } };
    /** O mesmo, para a parte [start, start + mm] da parábola do passo inteiro. */
    const shapeOfPart = (mm, start) => { const w = mm / nq, sc = (start + mm / 2) / nq - 0.5; for (let j = 0; j < nsl; j++) { const q = slopeIdx[j]; slB[j] = (du[q] + 2 * dk[q] * sc) * w; slC[j] = dk[q] * w * w; } };
    /**
     * Trecho de subCore0 numa só chamada, com a topologia `t` e a discretização `obj` (já prontas: `packedInterval`), antes de saber se os diodos aceitam o início. Mesmas contas, na
     * mesma ordem; só as entradas são avaliadas nos três instantes antes delas. Deixa y0 pronto; o fim fica na sessão até `simd.result`. Se o
     * início for recusado, nada do integrador mudou (`simd.startInputs` devolve u).
     */
    function intervalAhead(t, obj, u, mm, start, sample) {
      if (hold) holdAt(u, start / nq);
      simd.start(xs, u);
      if (sample) {
        for (let j = 0; j < nsl; j++) slA[j] = u[slopeIdx[j]];
        sample(dt * (start + mm) / nq, true); simd.end(u);
        for (let j = 0; j < nsl; j++) slB[j] = u[slopeIdx[j]] - slA[j];
        sample(dt * (start + mm / 2) / nq, false); simd.middle(u);
        for (let j = 0; j < nsl; j++) shapeAt(j, u[slopeIdx[j]]);
      } else if (hold) {
        shapeOfPart(mm, start);
        holdAt(u, (start + mm / 2) / nq); simd.middle(u);
        holdAt(u, (start + mm) / nq); simd.end(u);
      }
      if (nsl) simd.slope(slB, slC, nsl);
      const initial = ndio > 0 || hook !== null;
      simd.interval(t.simdOutputs, obj.simdState, nsl ? obj.simdSlope : 0, nsl, initial, !(sample || hold));
      if (initial) { if (hookAll) simd.initialOutputs(y0); else simd.initialRows(diodeRows, y0); }
    }

    // A real crossing changes topology at the boundary. Resolve the algebraic
    // state there with x fixed, never replay the interval in the new topology.
    function settleBoundary(u, y, offset, state = xn) {
      if (!nchk) return 0;
      for (let it = 1; ; it++) {
        if (!flipDiodes(y, it < maxSwitchIter, true)) return it - 1;
        if (it >= maxSwitchIter) throw convergenceError('fim do trecho', offset);
        evalOut(lookup(), state, u, y);
      }
    }

    function loadSwitches(sw) {
      for (let k = 0; k < nsw; k++) setSw(k, sw && sw[k] ? 1 : 0);
    }
    function setSw(k, v) { if (isThy[k]) { gateThy[k] = v; swNorm[k] = 0; } else swNorm[k] = v; }

    let consumed = 0;
    /** Avança até `m/nq·dt` com os estados de chaves atuais (swNorm); y de fim em y1. Com NL/NC o avanço pode parar no cruzamento de um
     *  segmento (`consumed` = m efetivamente avançado, a rotina externa continua). @returns {number} iterações */
    /* Without `sample` the inputs with a shape (du, dk) are held at their value at the position of each check inside a sub-interval: start, middle and end of it (`slBase` = value at the middle of the whole step, as the caller gave it). */
    const slBase = new Float64Array(nu), trA = new Float64Array(nu), trB = new Float64Array(nu), trC = new Float64Array(nu), trE = new Float64Array(nu);
    let hold = false;
    const holdAt = (u, f) => { const e = f - 0.5; for (let j = 0; j < nsl; j++) { const q = slopeIdx[j]; u[q] = slBase[q] + du[q] * e + dk[q] * e * e; } };
    function subCore(x, u, m, detect, start, sample) {
      if (!nsl || sample) return subCore0(x, u, m, detect, start, sample);
      for (let j = 0; j < nsl; j++) slBase[slopeIdx[j]] = u[slopeIdx[j]];
      hold = true;
      try { return subCore0(x, u, m, detect, start, sample); } finally { hold = false; for (let j = 0; j < nsl; j++) u[slopeIdx[j]] = slBase[slopeIdx[j]]; }
    }
    function subCore0(x, u, m, detect, start, sample) {
      xs.set(x);
      if (nss) selectStateSegs(xs);
      if (locate) for (let k = 0; k < ndio; k++) if (dForce[k] >= 0) { diodeStates[k] = dForce[k]; dForce[k] = -1; }   // diodo que cruzou zero no trecho anterior
      let mm = m, itTot = 0, t, ad, bd, detNL = detect && nss > 0, detD = detect && locate, again = false, nrCuts = detect && locateNR ? 0 : NR_CUTS;
      for (;;) {
        let it = 0;
        const h = dt * mm / nq;
        // The state uses midpoint ZOH. Device tests and losses use the two
        // one-sided limits, including after a retry shortens this interval.
        if (sample) sample(dt * start / nq, false);
        for (;;) {
          it++;
          t = lookup();
          // Discretização já conhecida: calcula o trecho inteiro de uma vez. Senão (ou no modo cuidadoso), o caminho por partes abaixo.
          const tauKey = mm === nq ? '' : `${t.key}@${mm}`;
          const obj = !simd || (it > CAREFUL_FROM && nNR > 0) || (precise && nx === 1 && mm !== nq && !nsl) ? undefined : mm === nq ? t : tauCache.get(tauKey), ahead = obj !== undefined && packedInterval(t, obj, h);
          if (ahead) intervalAhead(t, obj, u, mm, start, sample);
          else if (hold) holdAt(u, start / nq);
          if (ndio || hook) {
            // After CAREFUL_FROM iterations the diode / NR state is solved jointly, one change per iteration in a fixed order (diodes, then NR segments): the
            // least-index exchange rule of principal pivoting, which terminates for monotone networks where simultaneous changes cycle.
            if (it === CAREFUL_FROM + 1) resetCareful(3);
            const careful = it > CAREFUL_FROM && nNR > 0, lim = careful ? Math.max(maxSwitchIter, CAREFUL_MAX) : maxSwitchIter;
            if (ahead) { /* y0 pronto */ } else if (hookAll || careful) evalOut(t, xs, u, y0); else evalRows(t, xs, u, y0);
            const cr = careful ? carefulStep(y0, it < lim, 0) : ndio && flipDiodes(y0, it < lim, false);
            if (cr < 0) throw convergenceError(`ciclo de configuração no subpasso t=${dt * start / nq} s`, cr === -1 ? dt * (start + mm) / nq : dt * start / nq);
            if (cr) {
              if (it >= lim) throw convergenceError(`início do subpasso t=${dt * start / nq} s`, dt * start / nq);
              if (ahead) simd.startInputs(u);
              continue;
            }
          }
          if (ahead) {
            if (mm !== nq) { tauCache.delete(tauKey); tauCache.set(tauKey, obj); stE.tauHits++; }
            simd.result(xn, y1);
            simd.endInputs(u);
          } else {
          if (nsl) {   // value at the middle of the sub-interval and the shape (change, curvature) over it
            if (sample) {
              for (let j = 0; j < nsl; j++) slA[j] = u[slopeIdx[j]];
              sample(dt * (start + mm) / nq, true);
              for (let j = 0; j < nsl; j++) slB[j] = u[slopeIdx[j]] - slA[j];
              sample(dt * (start + mm / 2) / nq, false);
              for (let j = 0; j < nsl; j++) shapeAt(j, u[slopeIdx[j]]);
            } else {
              shapeOfPart(mm, start);
              holdAt(u, (start + mm / 2) / nq);
            }
          } else if (sample) sample(dt * (start + mm / 2) / nq, false);
          if (precise && nx === 1 && mm !== nq && !nsl) {
            xn[0] = scalarZoh(t, xs[0], u, h);
          } else {
            if (mm === nq) { ad = t.Ad; bd = t.Bd; } else {
              let tt = tauCache.get(tauKey);
              if (tt) { tauCache.delete(tauKey); tauCache.set(tauKey, tt); stE.tauHits++; } else {
                stE.tauMisses++;
                const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
                const dz = discretize(t.cont, h);
                tt = { Ad: flat(dz.Ad, nx, nx), Bd: flat(dz.Bd, nx, nb) };
                if (nsl) keepSlope(tt, dz);
                st.buildMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
                tauCache.set(tauKey, tt);
                if (tauCache.size > tauLimit) evictOldest(tauCache);
              }
              ad = tt.Ad; bd = tt.Bd;
            }
            if (wasmMv) wasmMv(ad, bd, xs, u, xn);
            else for (let i = 0; i < nx; i++) {
              let s = bd[i * nb + nu];
              for (let j = 0; j < nx; j++) s += ad[i * nx + j] * xs[j];
              for (let j = 0; j < nu; j++) s += bd[i * nb + j] * u[j];
              xn[i] = s;
            }
            if (nsl) addSlope(slopeMat(mm === nq ? t : tauCache.get(tauKey), t.cont, h), slB, slC, xn);
          }
          if (hold) holdAt(u, (start + mm) / nq);
          if (sample) sample(dt * (start + mm) / nq, true);
          evalOut(t, xn, u, y1);
          }
          if (nchk === 0) break;
          if (detD && flipDiodes(y1, false, true)) {
            const m1 = precise ? refineCrossing(mm, sample, t, u, start) : diodeSplit(mm, sample);
            if (m1 === 0) {
              if (it >= maxSwitchIter) throw convergenceError('fronteira de diodo', dt * start / nq);
              commitDiodes();
              if (sample) sample(dt * start / nq, false);
              continue;
            }
            if (m1 > 0) { mm = m1; detD = false; again = true; segSt.diodeSplits++; break; }
          }
          // Segment crossing of an algebraic NR (its voltage is not a state): the interval is cut where the voltage reaches the vertex (linear interpolation between the
          // start and end voltages, as for the NL/NC state segments) instead of using the end segment for the whole interval, which switched it early by up to a step.
          if (nrCuts < NR_CUTS && flipNR(y1, false)) {
            if (hold) holdAt(u, start / nq);
            evalOut(t, xs, u, y0);
            if (hold) holdAt(u, (start + mm) / nq);
            let fmin = Infinity;
            for (let k = 0; k < nNR; k++) {
              const r = nrOut[k], cur = segState[r.si], target = locateSegment(r.tbl, y1[r.volt], cur);
              if (target === cur || locateSegment(r.tbl, y0[r.volt], cur) !== cur) continue;
              // only a vertex where the slope changes enough to matter: between nearly collinear segments (a finely sampled smooth curve) an early or late switch is
              // below the table's own interpolation error and a cut would only add sub-intervals (and matrix exponentials)
              const s1 = r.tbl.slope[cur], s2 = r.tbl.slope[target];
              if (Math.abs(s2 - s1) <= NR_CUT_SLOPE * Math.max(Math.abs(s1), Math.abs(s2))) continue;
              const bp = r.tbl.x[target > cur ? cur + 1 : cur], f = (bp - y0[r.volt]) / (y1[r.volt] - y0[r.volt]);
              if (f > 0 && f < fmin) fmin = f;
            }
            if (fmin < 1) {
              const m1 = Math.max(splitQ, Math.round(fmin * mm / splitQ) * splitQ);
              if (m1 < mm) { mm = m1; nrCuts++; again = true; segSt.splits++; if (precise) { dForce.fill(-1); detD = locate; } break; }
            }
          }
          // The diode state was consistent at the beginning. Any subsequent
          // crossing left after event localization belongs to the next interval.
          { if (it === CAREFUL_FROM + 1 && !(ndio || hook)) resetCareful(2);
            const careful = it > CAREFUL_FROM, lim = careful ? Math.max(maxSwitchIter, CAREFUL_MAX) : maxSwitchIter;
            const cr = !nNR ? 0 : careful ? carefulStep(y1, it < lim, 1) : flipNR(y1, it < lim);
            if (cr < 0) throw convergenceError(`ciclo de configuração no subpasso t=${dt * (start + mm) / nq} s`, cr === -1 ? dt * (start + mm) / nq : dt * start / nq);
            if (!cr) break;
            if (it >= lim) throw convergenceError(`fim do subpasso t=${dt * (start + mm) / nq} s`, dt * (start + mm) / nq); }
        }
        itTot += it;
        if (again) { again = false; continue; }
        if (detNL) {
          // cruzamento de segmento de NL/NC: interpola linearmente o instante e divide o passo (a trecho seguinte usa o segmento vizinho)
          let fmin = Infinity;
          for (let q = 0; q < nss; q++) {
            const j = stateSegs[q], sg = segEls[j], a = xs[sg.sidx], b = xn[sg.sidx], cur = segState[j];
            const ns = locateSegment(sg.tbl, b, cur);
            if (ns === cur) continue;
            const bp = sg.tbl.x[ns > cur ? cur + 1 : cur], f = (bp - a) / (b - a);
            if (f < fmin) fmin = f;
          }
          if (fmin < Infinity) {
            const m1 = Math.max(splitQ, Math.round(fmin * mm / splitQ) * splitQ);
            if (m1 < mm) {
              for (let q = 0; q < nss; q++) {   // elementos que cruzam neste mesmo instante passam ao segmento vizinho no próximo trecho
                const j = stateSegs[q], sg = segEls[j], a = xs[sg.sidx], b = xn[sg.sidx], cur = segState[j];
                const ns = locateSegment(sg.tbl, b, cur);
                if (ns === cur) continue;
                const f = ((sg.tbl.x[ns > cur ? cur + 1 : cur]) - a) / (b - a);
                if (Math.max(splitQ, Math.round(f * mm / splitQ) * splitQ) === m1) forced[j] = ns > cur ? cur + 1 : cur - 1;
              }
              // An earlier magnetic/capacitive boundary invalidates the pending diode batch.
              if (precise) { dForce.fill(-1); detD = locate; }
              mm = m1; detNL = false; segSt.splits++;
              continue;
            }
          }
        }
        break;
      }
      // Loss integration belongs to the accepted interval, before its right-hand
      // transition. Never send a rejected trial to the hook.
      if (hook && ndio) { beforeBoundary.set(y1); beforeDiodes.set(diodeStates); }
      if (precise && commitDiodes()) evalOut(lookup(), xn, u, y1);
      itTot += settleBoundary(u, y1, dt * (start + mm) / nq);
      if (hook) {
        if (ndio) { afterDiodes.set(diodeStates); diodeStates.set(beforeDiodes); }
        hook(dt * mm / nq, y0, ndio ? beforeBoundary : y1, swNorm, dt * start / nq);
        if (ndio) diodeStates.set(afterDiodes);
      }
      stE.subSteps++;
      x.set(xn);
      consumed = mm;
      return itTot;
    }
    function commitDiodes() {
      let changed = false;
      for (let k = 0; k < ndio; k++) if (dForce[k] >= 0) {
        diodeStates[k] = dForce[k];
        dForce[k] = -1;
        changed = true;
      }
      return changed;
    }
    function scalarZoh(topology, x, u, h) {
      const a = topology.cont.A[0][0], row = topology.cont.B[0];
      let forcing = row[nu];
      for (let j = 0; j < nu; j++) forcing += row[j] * u[j];
      return Math.exp(a * h) * x + forcing * (a === 0 ? h : Math.expm1(a * h) / a);
    }
    // Trial topology and initial continuous state remain fixed. No lookup,
    // hysteresis, hooks, losses or accepted-state writes inside root trials.
    function refineCrossing(mm, sample, topology, u, start) {
      const timeTol = opts.refineTimeTol ?? 1e-13;
      const maxIter = opts.refineMaxIter ?? 80;
      if (!(timeTol > 0 && Number.isFinite(timeTol)) || !Number.isInteger(maxIter) || maxIter < 1)
        throw new RangeError('fastsim: tolerâncias de localização inválidas');
      const roots = [];
      const trialX = new Float64Array(nx), trialY = new Float64Array(ny);
      const savedU = sample || nsl ? Array.from(u) : null;
      /* Shape of the inputs over the trial interval [start, start + q]: values at its start, middle and end (sampled, or read from the parabola of the whole step), the
       * middle one left in `u` for the propagation and the end ones in trE for the guard. Same rule as in subCore0, including the staircase for a non-smooth input. */
      const trial = (q) => {
        const f0 = start / nq, f1 = (start + q) / nq, fm = (start + q / 2) / nq;
        if (sample) {
          sample(dt * start / nq, false); for (let j = 0; j < nsl; j++) trA[j] = u[slopeIdx[j]];
          sample(dt * (start + q) / nq, true); for (let j = 0; j < nsl; j++) trE[j] = u[slopeIdx[j]];
          sample(dt * (start + q / 2) / nq, false);
        } else for (let j = 0; j < nsl; j++) { const i = slopeIdx[j], at = (f) => slBase[i] + du[i] * (f - 0.5) + dk[i] * (f - 0.5) ** 2; trA[j] = at(f0); trE[j] = at(f1); u[i] = at(fm); }
        for (let j = 0; j < nsl; j++) {
          const b = trE[j] - trA[j], k = 2 * (trA[j] + trE[j]) - 4 * u[slopeIdx[j]];
          if (smoothInput(trA[j], b, k, u[slopeIdx[j]])) { trB[j] = b; trC[j] = k; } else { trB[j] = 0; trC[j] = 0; }
        }
      };
      const evalAt = (q, d, on, threshold) => {
        if (nsl) trial(q); else if (sample) sample(dt * (start + q / 2) / nq, false);
        if (nx === 1 && !nsl) {
          trialX[0] = scalarZoh(topology, xs[0], u, dt * q / nq);
        } else {
          let Ad = [], Bd = [];
          const key = topology.key + "@" + q;
          const hit = trialCache.get(key);
          if (hit) ({ Ad, Bd } = hit);
          else {
            const dz = discretize(topology.cont, dt * q / nq);
            ({ Ad, Bd } = dz);
            if (trialCache.size >= Math.min(64, tauLimit)) trialCache.delete(trialCache.keys().next().value);
            trialCache.set(key, nsl ? keepSlope({ Ad, Bd }, dz) : { Ad, Bd });
          }
          for (let i = 0; i < nx; i++) {
            let v = Bd[i][nu];
            for (let j = 0; j < nx; j++) v += Ad[i][j] * xs[j];
            for (let j = 0; j < nu; j++) v += Bd[i][j] * u[j];
            trialX[i] = v;
          }
          if (nsl) addSlope(slopeMat(trialCache.get(key), topology.cont, dt * q / nq), trB, trC, trialX);
        }
        if (sample) sample(dt * (start + q) / nq, true);   // every channel at the end of the trial, also those without a shape (the guard sees them as subCore0 does)
        else if (nsl) for (let j = 0; j < nsl; j++) u[slopeIdx[j]] = trE[j];
        evalRows(topology, trialX, u, trialY);
        return on ? threshold - d.sign * trialY[d.cur] : d.sign * trialY[d.volt] - threshold;
      };
      try {
        for (let k = 0; k < ndio; k++) {
          const d = dioOut[k], on = !!diodeStates[k];
          if (gateHolds(d) || !on && d.thy >= 0 && !gateThy[d.thy]) continue;
          const threshold = on ? turnOffCurrent(d) : dvf[k], magTol = on ? tolI : tolV;
          let a = 0, b = mm;
          let ga = on ? threshold - d.sign*y0[d.cur] : d.sign*y0[d.volt] - threshold;
          let gb = on ? threshold - d.sign*y1[d.cur] : d.sign*y1[d.volt] - threshold;
          if (!(ga <= magTol && gb > magTol)) continue;
          // A tiny violation tolerated at the previous endpoint is already on
          // the outgoing side. Commit at this start, without a zero-length step.
          if (ga >= 0) { roots.push({k,a:0,b:0}); continue; }
          let converged = false, exhausted = false, probe = NaN;
          for (let it = 0; it < maxIter; it++) {
            if ((b-a)*dt/nq <= timeTol && gb <= magTol) { converged = true; break; }
            let q = a - ga*(b-a)/(gb-ga);
            // Verify the other side of a near-root estimate, never infer it.
            if (probe > a && probe < b) q = probe;
            probe = NaN;
            if (it%4 === 3 || !(q>a && q<b)) q=(a+b)/2;
            if (!(q > a && q < b)) { exhausted = true; break; }
            const g = evalAt(q, d, on, threshold);
            if (!Number.isFinite(g)) throw Error('fastsim: condição de diodo não finita');
            const delta = Math.min(timeTol*nq/dt*.45, .4*magTol*(b-a)/(gb-ga));
            if (Math.abs(g)<=magTol) probe=q+(g>0?-delta:delta);
            if (g > 0) { b = q; gb = g; } else { a = q; ga = g; }
          }
          if (!converged) {
            const error = new Error('fastsim: falha ao localizar evento de '+dioList[k].id);
            error.code = 'DIODE_REFINEMENT_FAILED';
            // A shorter ZOH propagation can resolve a guard that jumps across
            // the tolerance between adjacent representable trial durations.
            // Restart one time tolerance before the incoming endpoint (or
            // halfway to it for very short roots). This is a trial prefix,
            // not an accepted root. All diode guards remain active on it.
            if (exhausted && (b-a)*dt/nq <= timeTol && gb > magTol) {
              const prefix = Math.max(a / 2, a - timeTol*nq/dt);
              if (prefix > 0 && prefix < a) error.retryPrefix = prefix;
            }
            error.offset = dt * (start + b) / nq;
            error.bracket = {a:dt*a/nq,b:dt*b/nq,ga,gb};
            throw error;
          }
          roots.push({k, a, b});
        }
      } finally { if (savedU) for (let j = 0; j < u.length; j++) u[j] = savedU[j]; }
      if (!roots.length) return -1;
      const best = Math.min(...roots.map(r=>r.b));
      // Group only overlapping uncertainty intervals at the earliest boundary.
      // Near-but-distinct roots remain separate (no arbitrary time hysteresis).
      for (const r of roots) if (r.a <= best && r.b >= best)
        dForce[r.k] = diodeStates[r.k] ? 0 : 1;
      return best;
    }
    /**
     * Instante (múltiplo de dt/nq·splitQ, em unidades dt/nq) do primeiro cruzamento de diodo/tiristor dentro do trecho de `mm` unidades, por interpolação linear
     * entre as saídas do início (y0) e do fim provisório (y1) com a topologia atual: corrente direta cruzando `ih` (desliga) ou tensão direta cruzando `vf` (liga).
     * Marca em `dForce` os diodos que cruzam nesse instante (ficam forçados ao novo estado no início do próximo trecho). Devolve -1 se não há cruzamento antes do fim.
     */
    function diodeSplit(mm, sample) {
      let best = mm;
      for (let k = 0; k < ndio; k++) {
        const d = dioOut[k];
        fq[k] = -1;
        if (gateHolds(d)) continue;
        let f = -1;
        if (diodeStates[k]) {
          const i0 = d.sign * y0[d.cur], i1 = d.sign * y1[d.cur];
          const threshold = turnOffCurrent(d);
          if (i1 < threshold - tolI && i0 >= threshold - tolI) f = (i0 - threshold) / (i0 - i1);
        } else if (d.sign * y1[d.volt] > dvf[k] + tolV && (d.thy < 0 || gateThy[d.thy])) {
          const v0 = d.sign * y0[d.volt], v1 = d.sign * y1[d.volt];
          if (v0 <= dvf[k] + tolV) f = (dvf[k] - v0) / (v1 - v0);
        }
        if (!(f >= 0)) continue;
        // Rounding a source-driven turn-on backwards can immediately undo it
        // when the next interval checks its actual starting voltage.
        const q = sample ? Math.max(1, Math.ceil(f * mm)) : Math.max(splitQ, Math.round(f * mm / splitQ) * splitQ);
        fq[k] = q;
        if (q < best) best = q;
      }
      if (best >= mm) return -1;
      for (let k = 0; k < ndio; k++) if (fq[k] === best) dForce[k] = diodeStates[k] ? 0 : 1;
      return best;
    }
    /** Avança `m/nq·dt` (dividindo nos cruzamentos de segmentos de NL/NC e de diodos, se houver). @returns {number} iterações */
    function subStep(x, u, m, start = 0, sample) {
      if (!recover && !nss && !locate) return subCore(x, u, m, false, start, sample);
      let rem = m, total = 0, guard = 0, cuts = 0, limit = m;
      while (rem > 0) {
        const offset = start + m - rem, size = Math.min(rem, limit);
        const detect = guard < 4 * (nss + ndio) + 16;
        if (precise && !detect) throw convergenceError('limite de eventos', dt * offset / nq);
        if (!recover && !precise) total += subCore(x, u, size, detect, offset, sample);
        else {
          if (ndio) { savedDiodes.set(diodeStates); savedDForce.set(dForce); }
          if (nseg) { savedSegments.set(segState); savedForced.set(forced); }
          const switches = segSt.switches, splits = segSt.splits, crossings = segSt.diodeSplits;
          try {
            total += subCore(x, u, size, detect, offset, sample);
          } catch (error) {
            if (!precise && error.code !== 'FASTSIM_CONVERGENCE') throw error;
            diodeStates.set(savedDiodes); dForce.set(savedDForce);
            segState.set(savedSegments); forced.set(savedForced);
            segSt.switches = switches; segSt.splits = splits; segSt.diodeSplits = crossings;
            const prefix = precise && error.code === 'DIODE_REFINEMENT_FAILED' && error.retryPrefix;
            if (!recover || (!prefix && error.code !== 'FASTSIM_CONVERGENCE')) throw error;
            // Shortening the interval cannot fix a contradiction at its start.
            if (error.offset <= dt * offset / nq || cuts >= 8) throw error;
            const next = prefix || Math.floor(size / 2);
            // The fractional prefix must advance both clocks and stay inside
            // this attempt. A zero-length retry must never reach a loss hook.
            if (!(next > 0 && next < size && rem - next < rem &&
                  dt * (offset + next) / nq > dt * offset / nq)) throw error;
            limit = next;
            cuts++;
            recoverySplits++;
            continue;
          }
        }
        rem -= consumed;
        // Grow only after a successful step. Never cross the next PWM event.
        limit = Math.min(m, 2 * size);
        guard++;
      }
      return total;
    }

    const api = {
      diodeStates,
      /** Shape of the inputs of setSlopeInputs inside the step: change (end − start) and curvature (2(start + end) − 4·middle). Filled by the caller before `step`; `stepEvents` with `sample` measures them itself. */
      du, dk,
      smoothInput,
      /** Inputs treated as piecewise linear inside the step (see c2dSlope). Pass [] to return to the staircase. */
      setSlopeInputs(list) {
        slopeIdx = Array.from(new Set(list)).filter((j) => Number.isInteger(j) && j >= 0 && j < nu).sort((a, b) => a - b);
        nsl = slopeIdx.length; du.fill(0); dk.fill(0);
        for (const t of cache.values()) { t.Bs = null; dropSlope(t); }
        for (const t of tauCache.values()) { t.Bs = null; dropSlope(t); }
        if (trialCache) trialCache.clear();   // as matrizes de teste da localização dependem dos índices escolhidos
      },
      /**
       * Avança um passo dt. Atualiza x in place; escreve y (fim do passo) em out.
       * @param {Float64Array} x @param {ArrayLike<number>} u @param {Uint8Array|number[]} switchStates
       * @param {Float64Array} [out] @returns {{iterations:number, topologyKey:string}}
       */
      step(x, u, switchStates, out) {
        loadSwitches(switchStates);
        notifySwitches(0);
        if (nss || locate || recover) {   // NL/NC e cruzamentos de diodos: o passo pode ser dividido (mesmo caminho dos eventos)
          const it = subStep(x, u, nq);
          if (out) for (let i = 0; i < ny; i++) out[i] = y1[i];
          res.iterations = it; res.topologyKey = topo.key;
          return res;
        }
        if (nsl) for (let j = 0; j < nsl; j++) slBase[slopeIdx[j]] = u[slopeIdx[j]];
        xs.set(x);
        let it = 0, t;
        for (;;) {
          it++;
          t = lookup();
          if (nsl) holdAt(u, 0);   // entradas com forma: início do passo para a consistência inicial
          // consistência no início do passo (x conhecido): detecta diodos que devem comutar numa transição rígida
          if (ndio) {
            if (it === CAREFUL_FROM + 1) resetCareful(3);
            const careful = it > CAREFUL_FROM && nNR > 0, lim = careful ? Math.max(maxSwitchIter, CAREFUL_MAX) : maxSwitchIter;
            if (careful) evalOut(t, xs, u, y0); else evalRows(t, xs, u, y0);
            const cr = careful ? carefulStep(y0, it < lim, 0) : flipDiodes(y0, it < lim, false);
            if (cr < 0) throw convergenceError('ciclo de configuração no passo', cr === -1 ? dt : 0);
            if (cr) {
              if (it >= lim) throw convergenceError('início do passo');
              continue;
            }
          }
          if (simd && !nchk && packedInterval(t, t, dt)) {   // sem diodos nem segmentos: o passo inteiro numa chamada
            simd.start(xs, u);
            if (nsl) {
              holdAt(u, 0.5); simd.middle(u); holdAt(u, 1); simd.end(u);
              for (let j = 0; j < nsl; j++) { slA[j] = du[slopeIdx[j]]; slB[j] = dk[slopeIdx[j]]; }
              simd.slope(slA, slB, nsl);
            }
            simd.interval(t.simdOutputs, t.simdState, nsl ? t.simdSlope : 0, nsl, false, !nsl);
            simd.result(xn, ys);
            break;
          }
          if (nsl) holdAt(u, 0.5);   // a propagação usa o valor do meio e os termos de inclinação/curvatura
          const { Ad, Bd } = t;
          if (wasmMv) wasmMv(Ad, Bd, xs, u, xn);
          else for (let i = 0; i < nx; i++) {
            let s = Bd[i * nb + nu];
            for (let j = 0; j < nx; j++) s += Ad[i * nx + j] * xs[j];
            for (let j = 0; j < nu; j++) s += Bd[i * nb + j] * u[j];
            xn[i] = s;
          }
          if (nsl) { for (let j = 0; j < nsl; j++) { slA[j] = du[slopeIdx[j]]; slB[j] = dk[slopeIdx[j]]; } addSlope(slopeMat(t, t.cont, dt), slA, slB, xn); }
          if (nsl) holdAt(u, 1);   // saídas e verificação do fim do passo com o valor do fim
          evalOut(t, xn, u, ys);
          if (nchk === 0) break;
          // consistência no fim do passo
          // Without event localization the diode transition is sampled at the
          // next boundary. Retrying with its end state can invalidate the start.
          { if (it === CAREFUL_FROM + 1 && !ndio) resetCareful(2);
            const careful = it > CAREFUL_FROM, lim = careful ? Math.max(maxSwitchIter, CAREFUL_MAX) : maxSwitchIter;
            const cr = !nNR ? 0 : careful ? carefulStep(ys, it < lim, 1) : flipNR(ys, it < lim);
            if (cr < 0) throw convergenceError('ciclo de configuração no passo', cr === -1 ? dt : 0);
            if (!cr) break;
            if (it >= lim) throw convergenceError('fim do passo', dt); }
        }
        if (nsl) holdAt(u, 0);
        if (hook) { if (hookAll) evalOut(t, xs, u, y0); else if (!ndio) evalRows(t, xs, u, y0); hook(dt, y0, ys, swNorm, 0); }
        if (nsl) holdAt(u, 1);
        it += settleBoundary(u, ys, dt);
        if (nsl) holdAt(u, 0.5);   // u volta ao valor do meio
        x.set(xn);
        if (out) for (let i = 0; i < ny; i++) out[i] = ys[i];
        res.iterations = it; res.topologyKey = topo.key;
        return res;
      },
      /**
       * Define (ou remove, com null) o gancho `(h, yInicio, yFim, estadosDasChaves)` chamado após cada sub-intervalo aceito
       * (um por `step`; um por trecho em `stepEvents`). `yInicio` já usa a topologia do trecho (depois de comutar chaves/diodos).
       */
      setSubStepHook(fn, options = {}) { hook = fn || null; hookAll = !!fn && !!options.allOutputs; },
      /** Libera a memória do módulo SIMD. Chamar no fim da simulação; o integrador continua utilizável, sem SIMD. */
      dispose() { closeSimd(); },
      /** f64 em uso no módulo SIMD (0: não está em uso). */
      simdUsed: () => simd?.used() ?? 0,
      /** Comandos aplicados, após agrupar comutações simultâneas; offset relativo ao passo. */
      setSwitchHook(fn) { switchHook = fn || null; },
      /**
       * Passo dt com comutações em instantes exatos. `events = [{tau, switchIndex, newState}]` (tau em segundos dentro de [0, dt],
       * qualquer ordem); `switchStates` são os estados no início do passo. O passo é dividido nos instantes (quantizados em
       * dt·tauQuant); cada trecho usa (Ad(h), Bd(h)) por `c2d` em cache LRU (chave topologia + h quantizado). Diodos como em `step`
       * (verificados no início e no fim de cada trecho). Eventos {tau, source:true} preservam o tempo exato.
       * sample(tau, left) atualiza u in place para cada avaliação, pelo lado esquerdo quando left=true. Deve depender só de tau e left: sem estado, sorteio nem
       * ordem, porque o número e a ordem das chamadas mudam com o motor (com SIMD, os três instantes do trecho são amostrados antes da conta, que pode ser descartada).
       * @param {Float64Array} x @param {ArrayLike<number>} u @param {Uint8Array|number[]} switchStates
       * @param {Array<{tau:number, switchIndex?:number, newState?:number|boolean, source?:boolean}>} events @param {Float64Array} [out] @param {(tau:number, left:boolean)=>void} [sample] @param {number} [duration] intervalo até o próximo relógio
       */
      stepEvents(x, u, switchStates, events, out, sample, duration = dt) {
        // Keep the topology, hysteresis, recovery and caches across clock cuts.
        const end = duration === dt ? nq : duration / dt * nq;
        if (!(end > 0 && end <= nq)) throw new RangeError('fastsim: duração fora de (0, dt]');
        if (!events || events.length === 0) {
          if (!sample && end === nq) return api.step(x, u, switchStates, out);
          loadSwitches(switchStates);
          notifySwitches(0);
          res.iterations = subStep(x, u, end, 0, sample);
          if (out) out.set(y1);
          res.topologyKey = topo.key;
          return res;
        }
        loadSwitches(switchStates);
        notifySwitches(0);
        const evs = events.map((e, i) => {
          const ticks = e.tau / dt * nq;
          const n = e.source || e.tau === duration ? ticks : Math.round(ticks);
          return { n: Math.min(end, Math.max(0, n)), tau: e.tau, k: e.source ? -1 : e.switchIndex, v: e.newState ? 1 : 0, i };
        }).sort((a, b) => a.n - b.n || a.tau - b.tau || a.i - b.i);
        { // descarta eventos que não mudam o estado corrente (evita dividir o passo à toa)
          const cur = Uint8Array.from(swNorm.map((v, k) => (isThy[k] ? gateThy[k] : v))); let w = 0;
          for (const ev of evs) {
            if (ev.k !== -1) {
              if (cur[ev.k] === ev.v) continue;
              cur[ev.k] = ev.v;
            }
            evs[w++] = ev;
          }
          evs.length = w;
        }
        let nPrev = 0, total = 0, e = 0;
        while (true) {
          const nNext = e < evs.length ? evs[e].n : end;
          if (nNext > nPrev) { total += subStep(x, u, nNext - nPrev, nPrev, sample); nPrev = nNext; }
          if (e >= evs.length) break;
          while (e < evs.length && evs[e].n === nNext) { if (evs[e].k !== -1) setSw(evs[e].k, evs[e].v); e++; }
          notifySwitches(dt * nNext / nq);
          // Apply the whole batch before observing the right limit, even if
          // there is no following interval. No state advance or loss hook.
          if (nNext === end) {
            if (sample) sample(duration, false);
            evalOut(lookup(), x, u, y1);
            total += settleBoundary(u, y1, duration, x);
          }
        }
        if (out) for (let i = 0; i < ny; i++) out[i] = y1[i];
        res.iterations = total; res.topologyKey = topo ? topo.key : '';
        return res;
      },
      /**
       * Dependência da temperatura (elementos com `tvar`): fixa os bins relativos de `ron` e `vf` do elemento `id`:
       * `ron = ron0·(1 + w·rBin)`, `vf = vf0·(1 + w·vBin)` (w = `binWidth`, padrão 1 %; limitados a ≥ 10 % do nominal / ≥ 0). Os bins fazem parte da chave de topologia
       * (cada combinação monta/discretiza a rede uma vez); chamar só em instantes esparsos (passos térmicos). Devolve se algo mudou.
       */
      setDeviceBins(id, rBin, vBin) {
        const k = varIndexOf.get(id);
        if (k === undefined) throw new Error(`fastsim: '${id}' não é um dispositivo com parâmetros dependentes da temperatura (tvar)`);
        const rb = Math.max(Math.round(rBin), Math.ceil(-0.9 / binW)), vb = Math.max(Math.round(vBin), -Math.floor(1 / binW));
        if (bins[2 * k] === rb && bins[2 * k + 1] === vb) return false;
        bins[2 * k] = rb; bins[2 * k + 1] = vb;
        const d = varDev[k];
        d.ron = d.ron0 * (1 + binW * rb); d.vf = d.vf0 * (1 + binW * vb);
        dvf[dioIndexOf.get(id)] = d.vf;
        // conventional IGBT: the one-way channel `<id>_ch` shares the Ron of its IGBTD (same junction), so it follows rBin; its Vf is 0 and never follows vBin (only the antiparallel diode's does)
        if (d.uni) {
          const kc = varIndexOf.get(`${id}_ch`), ch = varDev[kc];
          bins[2 * kc] = rb; bins[2 * kc + 1] = 0;   // the channel's own bins are part of the topology key like the parent's, so A -> B -> A returns to the cached topology
          ch.ron = ch.ron0 * (1 + binW * rb);
        }
        return true;
      },
      /**
       * Valor do R, L ou C `id` com controle externo (`ctl`), em Ω, H ou F, finito e > 0; vale do próximo passo em diante (o valor é constante no passo).
       * A primeira chamada só fixa o valor (i0 e v0 são a corrente e a tensão com o primeiro valor). Nas seguintes, numa troca de L ou C o estado `x` é
       * reescalado para conservar o fluxo λ = L·i (i ← i·L_antes/L_depois) ou a carga q = C·v (v ← v·C_antes/C_depois): a forma fisicamente consistente
       * v = d(L·i)/dt, i = d(C·v)/dt com o valor constante por trechos. Devolve se algo mudou.
       */
      setControlledValue(id, value, x) {
        const k = ctlIndexOf.get(id);
        if (k === undefined) throw new Error(`fastsim: '${id}' não é um R, L ou C com valor por controle externo`);
        const e = ctlEls[k], q = { R: 'R', L: 'L', C: 'C' }[e.kind];
        if (typeof value !== 'number' || !Number.isFinite(value) || !(value > 0)) {
          const err = new Error(`fastsim: ${id}: o valor de ${q} vindo do controle externo deve ser finito e > 0 (valor: ${value})`);
          err.code = 'FASTSIM_CONTROL_VALUE';
          throw err;
        }
        if (ctlSet[k] && ctlVal[k] === value) return false;
        if (ctlSet[k] && x && e.kind !== 'R') {
          // x·old/new in the order that neither overflows nor underflows in between (flux or charge first, then the ratio); a nonzero state that still rounds to 0 is refused like an infinite one;
          // a subnormal product loses digits: then the ratio, if it is a normal number
          const j = e.kind === 'L' ? lIndex.get(id) : nL + cIndex.get(id), kept = x[j] * ctlVal[k], ratio = ctlVal[k] / value;
          const normal = (v) => Number.isFinite(v) && Math.abs(v) >= 2.2250738585072014e-308;
          const next = x[j] === 0 ? 0 : normal(kept) || !normal(ratio) && Number.isFinite(kept) && kept !== 0 ? kept / value : x[j] * ratio;
          if (!Number.isFinite(next) || (next === 0 && x[j] !== 0)) {   // a change so large that the conserved flux or charge no longer fits a finite current or voltage: refused, never clipped
            const err = new Error(`fastsim: ${id}: a troca de ${q} de ${ctlVal[k]} para ${value} leva ${e.kind === 'L' ? 'a corrente' : 'a tensão'} a um valor não finito ou nulo (conservação de ${e.kind === 'L' ? 'fluxo' : 'carga'})`);
            err.code = 'FASTSIM_CONTROL_VALUE';
            throw err;
          }
          x[j] = next;
        }
        ctlSet[k] = 1; ctlVal[k] = value;
        return true;
      },
      /** Troca a relação do transformador ideal `id` (elemento com `tapped`). `key`: inteiro que identifica a relação na chave de topologia (0 = a inicial). Devolve se algo mudou. */
      setRatio(id, key, ratio) {
        const k = tapXF.findIndex((x) => x.id === id);
        if (k < 0) throw new Error(`fastsim: '${id}' não é um transformador ideal de relação variável (tapped)`);
        if (xfKey[k] === key) return false;
        xfKey[k] = key; xfRatio[k] = ratio;
        return true;
      },
      /**
       * Troca a curva do resistor não linear `id` (elemento com `bank`). `curve` é (a) um vetor com a corrente absorvida nos MESMOS pontos x da tabela original
       * (gerador fotovoltaico) ou (b) uma tabela inteira `{x, y}` de outro comprimento (carga/gerador de potência constante: vértices que dependem da potência).
       * A gmin do elemento é somada aqui. `bin` = identificador da curva (inteiro; a mesma curva deve sempre ter o mesmo identificador, pois ele entra na chave de
       * topologia). Em (b) a tabela compartilhada é alterada no lugar e o segmento ativo é localizado de novo pela última tensão do resistor, que é contínua.
       * Chamar antes de avançar o passo; devolve se algo mudou.
       */
      setNrCurve(id, bin, curve) {
        const k = bankIndexOf.get(id);
        if (k === undefined) throw new Error(`fastsim: '${id}' não é um resistor não linear com curva variável (bank)`);
        if (nrBin[k] === bin && bankSet[k]) return false;
        const r = bankNR[k], tb = r.tbl;
        if (curve && curve.x && curve.y) {
          const nt = makeTable(curve.x, r.gmin ? Array.from(curve.y, (yy, j) => yy + r.gmin * curve.x[j]) : curve.y, id);
          Object.assign(tb, nt);
          segState[r.si] = locateSegment(tb, nrV[k]);
        } else {
          if (!curve || curve.length !== tb.n) throw new Error(`fastsim: ${id}: a curva deve ter ${tb.n} pontos`);
          for (let j = 0; j < tb.n; j++) tb.y[j] = curve[j] + r.gmin * tb.x[j];
          for (let j = 0; j < tb.nseg; j++) { tb.slope[j] = (tb.y[j + 1] - tb.y[j]) / (tb.x[j + 1] - tb.x[j]); tb.off[j] = tb.y[j] - tb.slope[j] * tb.x[j]; }
        }
        nrBin[k] = bin; bankSet[k] = 1;
        return true;
      },
      /** Resolve the right limit after an input jump without advancing time or accumulating losses. */
      resolveInputs(x, u, out, offset) {
        evalOut(lookup(), x, u, out);
        settleBoundary(u, out, offset, x);
      },
      /**
       * Saídas `outs` no fim de um passo inteiro a partir de `x` com as entradas `u`, sem avançar o estado e na topologia de `sw`, e a sua sensibilidade às entradas `ins`: `{y, G}`, com `G` por linhas (saída × entrada).
       * Os vetores devolvidos são reutilizados. Um diodo que mude durante o passo não é previsto.
       */
      predict(x, u, sw, outs, ins) {
        if (sw) loadSwitches(sw);
        const t = lookup();
        if (t.reach?.outs !== outs) {   // linhas C·Ad e C·Bd + D das saídas pedidas, guardadas com a topologia
          const m = outs.length, cx = new Float64Array(m * nx), cu = new Float64Array(m * nb), G = new Float64Array(m * ins.length);
          for (let i = 0; i < m; i++) {
            const o = outs[i];
            for (let q = 0; q < nb; q++) cu[i * nb + q] = t.D[o * nb + q];
            for (let r = 0; r < nx; r++) { const g = t.C[o * nx + r]; if (!g) continue; for (let j = 0; j < nx; j++) cx[i * nx + j] += g * t.Ad[r * nx + j]; for (let q = 0; q < nb; q++) cu[i * nb + q] += g * t.Bd[r * nb + q]; }
            for (let j = 0; j < ins.length; j++) G[i * ins.length + j] = cu[i * nb + ins[j]];
          }
          t.reach = { outs, cx, cu, G, y: new Float64Array(m) };
        }
        const { cx, cu, G, y } = t.reach;
        for (let i = 0; i < y.length; i++) { let v = cu[i * nb + nu]; for (let q = 0; q < nu; q++) v += cu[i * nb + q] * u[q]; for (let j = 0; j < nx; j++) v += cx[i * nx + j] * x[j]; y[i] = v; }
        return { y, G };
      },
      /**
       * Autovalores de um passo quando as entradas `ins` seguem h·e = N·Δy das saídas `outs` (`N` por linhas, constante), na topologia de `sw`, só os que trocam de sinal a cada passo ou quase (parte real negativa):
       * `radius`, o maior módulo (acima de 1 o acoplamento diverge), e `gap`, a menor distância angular até o meio ciclo por passo (λ = −1) entre os pouco amortecidos.
       */
      coupledModes(sw, outs, ins, N, h) {
        if (sw) loadSwitches(sw);
        const t = lookup(), m = outs.length, range = (n) => Array.from({ length: n }, (_, i) => i);
        const c0 = outs.map((o) => range(nx).map((j) => t.C[o * nx + j])), c1 = c0.map((row) => range(nx).map((j) => row.reduce((v, g, r) => v + (g ? g * t.Ad[r * nx + j] : 0), 0)));
        const G = c0.map((row, i) => ins.map((q) => row.reduce((v, g, r) => v + (g ? g * t.Bd[r * nb + q] : 0), t.D[outs[i] * nb + q])));
        const K = msolve(range(m).map((i) => range(m).map((k) => (i === k ? h : 0) - range(m).reduce((v, o) => v + N[i * m + o] * G[o][k], 0))), range(m).map((i) => range(nx).map((j) => range(m).reduce((v, o) => v + N[i * m + o] * (c1[o][j] - c0[o][j]), 0))));
        const fast = eigvals(range(nx).map((r) => range(nx).map((j) => K.reduce((v, row, k) => v + t.Bd[r * nb + ins[k]] * row[j], t.Ad[r * nx + j])))).filter(([re, im]) => re < 0 && Math.hypot(re, im) > 0.9);
        return { radius: Math.max(0, ...fast.map(([re, im]) => Math.hypot(re, im))), gap: Math.min(...fast.map(([re, im]) => Math.abs(Math.atan2(im, -re)))) };
      },
      /** Apenas observação ao fim do passo, sem alterar segmentos nem chaves. */
      project(x, u, out) { evalOut(lookup(), x, u, out); return out; },
      /** Saídas para (x,u) com a topologia atual (ou com `switchStates`, se dado). */
      output(x, u, out, switchStates) {
        if (switchStates) loadSwitches(switchStates);
        else if (topo === null) loadSwitches(null);
        if (nseg) {   // segmentos coerentes com (x, u): estado de NL/NC por x; NR por iteração com a tensão calculada
          if (nss) selectStateSegs(x);
          for (let it = 1; ; it++) {
            evalOut(lookup(), x, u, out);
          { if (it === CAREFUL_FROM + 1) resetCareful(2);
            const careful = it > CAREFUL_FROM, lim = careful ? Math.max(maxSwitchIter, CAREFUL_MAX) : maxSwitchIter;
            const cr = !nNR ? 0 : careful ? carefulStep(out, it < lim, 1) : flipNR(out, it < lim);
            if (cr < 0) throw convergenceError('ciclo de configuração na saída');
            if (!cr) break;
            if (it >= lim) throw convergenceError('saída'); }
          }
          return out;
        }
        evalOut(lookup(), x, u, out);
        return out;
      },
      stats() { return { topologies: cache.size, cacheHits: st.cacheHits, cacheMisses: st.cacheMisses, buildMs: st.buildMs, subSteps: stE.subSteps, recoverySplits, tauCacheSize: tauCache.size, tauHits: stE.tauHits, tauMisses: stE.tauMisses, segmentSwitches: segSt.switches, segmentSplits: segSt.splits, diodeSplits: segSt.diodeSplits, segments: Array.from(segState) }; },
    };
    return api;
  }

  return {
    domain, nx, nu, get ny() { return outputs.length; },
    x0, switchIds, diodeIds, stateNames, inputNames, 
    /** Elementos lineares por partes no trecho inicial: `state`, índice em x (−1: resistor, sem estado), e os limites do trecho nele. */
    initialSegments: segEls.map(({ el, tbl, sidx }, j) => { const k = segInit[j]; return { id: el.id, state: sidx, lo: k === 0 ? -Infinity : tbl.x[k], hi: k === tbl.slope.length - 1 ? Infinity : tbl.x[k + 1] }; }),
    get outputNames() { return outputs.map((o) => o.name); },
    outputIndex: (name) => outputIndex.get(name) ?? -1,
    nodeNames,
    addProbe, stepper,
    /** Sonda a tensão de cada diodo, tiristor e IGBT/MOSFET, antes de `stepper()`: `[{id, out, vf, kind}]`, com `out` o índice da saída. */
    probeDevices: () => dioList.map((d) => ({ id: d.id, vf: d.vf, kind: d.igbt ? 'igbt' : d.thy ? 'thyristor' : 'diode', out: addOutput({ name: `__steady_${d.id}`, kind: 'v', a: d.a, b: d.b }) })),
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

