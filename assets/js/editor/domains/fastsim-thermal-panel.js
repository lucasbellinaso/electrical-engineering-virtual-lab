// Panel of the level 2 of the IGBT and the MOSFET of the Fast Sim (docs/FAST-SIM.md section 8): the equations with the values already filled in (they follow what is
// typed) and a button with the graphs of the switching energies. Pure functions (`levelTwoEquations`, `energyCurves`) plus the panel itself (DOM), plugged into
// the inspector through its `extraPanel` option. The values are those of the fields: numbers (engineering suffixes allowed) or, when a field holds a workspace
// variable or an expression, its text (the equation then shows the names and the graphs wait for numbers).

const NS = 'http://www.w3.org/2000/svg';
const SUFFIX = {T: 1e12, G: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, u: 1e-6, 'µ': 1e-6, n: 1e-9, p: 1e-12};

/** Number of a field text ("2.5e-3", "3m", "100u") or undefined when it is not a plain number. */
export function plainNumber(raw) {
  const s = String(raw ?? '').trim().replace(/^([+-]?[\d.]+(?:[eE][+-]?\d+)?)\s*([TGMkKmuµnp])?[A-Za-zΩ°/]*$/, (m, n, k) => String(Number(n) * (k ? SUFFIX[k] : 1)));
  const x = Number(s);
  return s !== '' && Number.isFinite(x) ? x : undefined;
}

const fmt = (x) => (typeof x === 'number' ? Number(x.toPrecision(4)).toString() : String(x));
const tick = (x) => Number(x.toPrecision(3)).toString();
/** Names of the parameters of each type: [value at T1, label] and which ones are voltages / resistances / energies. */
const SPEC = {
  igbt: { base: ['Vce0', 'rce', 'Vf', 'rf'], energies: ['Eon', 'Eoff', 'Err'], conduction: 'Vce = Vce0(T) + rce(T)·i      Vd = Vf(T) + rf(T)·i' },
  mosfet: { base: ['Ron', 'Vf', 'rf'], energies: ['Eon', 'Eoff', 'Err'], conduction: 'Vds = Ron(T)·i      Vd = Vf(T) + rf(T)·i' },
  diode: { base: ['Vf', 'Ron'], energies: ['Err'], conduction: 'Vd = Vf(T) + Ron(T)·i', diode: true },
};
/** An IGBT drawn without the antiparallel diode (`symbolStyle: no-diode`) has no diode curve, no recovery energy and no diode loss. */
const IGBT_NO_DIODE = { base: ['Vce0', 'rce'], energies: ['Eon', 'Eoff'], conduction: 'Vce = Vce0(T) + rce(T)·i' };
const specOf = (type, get) => (type === 'igbt' && get('symbolStyle') === 'no-diode' ? IGBT_NO_DIODE : SPEC[type]);
const EXPONENT = { Eon: 'bOn', Eoff: 'bOff', Err: 'bRr' };

/**
 * Lines of the equations of level 2. `get(name)` is the text of the field. Returns [{kind, text}], kind: 'title' | 'eq'.
 * Without T2 (empty): the quantities are constant and the lines say so.
 */
export function levelTwoEquations(type, get, t = (k) => k) {
  const spec = specOf(type, get);
  if (!spec) return [];
  const T1 = get('T1') ?? '25', T2 = String(get('T2') ?? '').trim(), two = T2 !== '';
  const val = (n) => { const raw = get(n); const x = plainNumber(raw); return x === undefined ? String(raw ?? '') : fmt(x); };
  const interp = (name, label) => two
    ? { kind: 'eq', text: `${label}(T) = ${val(name)} + (${val(name + '_2')} − ${val(name)})·(T − ${val('T1')})/(${T2} − ${val('T1')})` }
    : { kind: 'eq', text: `${label} = ${val(name)}` };
  const out = [{ kind: 'title', text: two ? t('thermal.interp', { T1: val('T1'), T2 }) : t('thermal.noT2') }];
  for (const n of spec.base) out.push(interp(n, n));
  out.push({ kind: 'title', text: t('thermal.conduction') });
  out.push({ kind: 'eq', text: spec.conduction });
  out.push({ kind: 'title', text: t('thermal.switching') });
  for (const n of spec.energies) out.push(interp(n, n));
  out.push({ kind: 'eq', text: `E = E(T)·(|v|/${val('Vref')})·(|i|/${val('Iref')})^b      b = ${spec.energies.map((n) => `${val(EXPONENT[n])} (${n})`).join(', ')}` });
  return out;
}

/**
 * Curves of the energy `which` ('Eon' | 'Eoff' | 'Err') in mJ against the current, 0 to 2·Iref: one curve per (temperature, voltage); voltages 0.5, 1 and 1.5 of Vref,
 * temperatures T1, T2 and a third above T2 (extrapolated); with no T2 only T1. Returns null while a needed value is not a number.
 * @returns {{curves: {T:number, vFrac:number, points:[number,number][]}[], Imax:number, Emax:number, b:number}|null}
 */
export function energyCurves(which, get, points = 41) {
  const n = (k) => plainNumber(get(k));
  const E1 = n(which), Vref = n('Vref'), Iref = n('Iref'), T1 = n('T1') ?? 25, T2raw = String(get('T2') ?? '').trim(), b = n(EXPONENT[which]) ?? 1;
  if (E1 === undefined || !(Vref > 0) || !(Iref > 0)) return null;
  const two = T2raw !== '', T2 = two ? Number(T2raw) : undefined, E2 = two ? n(which + '_2') : undefined;
  if (two && (!Number.isFinite(T2) || T2 === T1 || E2 === undefined)) return null;
  const temps = two ? [T1, T2, T2 + (T2 - T1) / 2] : [T1];
  const at = (T) => (two ? Math.max(0, E1 + (E2 - E1) * (T - T1) / (T2 - T1)) : E1);
  const Imax = 2 * Iref, curves = [];
  for (const T of temps) for (const vFrac of [0.5, 1, 1.5]) {
    const pts = [];
    for (let k = 0; k < points; k++) { const i = Imax * k / (points - 1); pts.push([i, 1e3 * at(T) * vFrac * (i / Iref) ** b]); }
    curves.push({ T, vFrac, points: pts });
  }
  return { curves, Imax, Emax: Math.max(1e-12, ...curves.flatMap((c) => c.points.map((p) => p[1]))), b };
}

const TEMP_COLORS = ['#2a7bd8', '#d86a2a', '#b3261e'];
const DASH = ['2 3', '', '7 3'];   // 0.5, 1 and 1.5 of Vref

function svg(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/** SVG of the curves: x current (A), y energy (mJ); colour by temperature, dash by voltage, legend below. */
export function drawEnergyChart(data, which, t = (k) => k) {
  const W = 320, H = 220, L = 44, R = 8, T = 22, B = 40, w = W - L - R, h = H - T - B;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': `${which}(i)`, class: 'fs-energy-chart' });
  const x = (i) => L + w * i / data.Imax, y = (e) => T + h * (1 - e / (data.Emax * 1.05));
  root.append(svg('path', { d: `M${L} ${T}V${T + h}H${L + w}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1 }));
  for (let k = 0; k <= 4; k++) {
    const e = data.Emax * 1.05 * k / 4, i = data.Imax * k / 4;
    root.append(svg('text', { x: L - 4, y: y(e) + 3, 'text-anchor': 'end', 'font-size': 9, fill: 'currentColor' }, tick(e)));
    root.append(svg('text', { x: x(i), y: T + h + 11, 'text-anchor': 'middle', 'font-size': 9, fill: 'currentColor' }, tick(i)));
  }
  root.append(svg('text', { x: L + w / 2, y: T + h + 23, 'text-anchor': 'middle', 'font-size': 9, fill: 'currentColor' }, t('thermal.axisI')));
  root.append(svg('text', { x: 4, y: 10, 'font-size': 10, fill: 'currentColor' }, t('thermal.axisE', { name: which })));
  const temps = [...new Set(data.curves.map((c) => c.T))];
  for (const c of data.curves) {
    const d = c.points.map(([i, e], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(e).toFixed(1)}`).join('');
    root.append(svg('path', { d, fill: 'none', stroke: TEMP_COLORS[temps.indexOf(c.T)], 'stroke-width': 1.5, ...(DASH[[0.5, 1, 1.5].indexOf(c.vFrac)] ? { 'stroke-dasharray': DASH[[0.5, 1, 1.5].indexOf(c.vFrac)] } : {}) }));
  }
  temps.forEach((T0, k) => {
    root.append(svg('path', { d: `M${L + k * 70} ${H - 8}h14`, stroke: TEMP_COLORS[k], 'stroke-width': 2, fill: 'none' }));
    root.append(svg('text', { x: L + k * 70 + 17, y: H - 5, 'font-size': 9, fill: 'currentColor' }, `${fmt(T0)} °C`));
  });
  return root;
}

/**
 * The panel for the inspector's `extraPanel` hook: {h, t, get, subscribe}. Only at level 2 (`level` = 'basic') of an `igbt` or `mosfet`.
 * Returns the element (or null) — it redraws by itself whenever a field changes.
 */
export function buildThermalPanel(comp, { h, t, get, subscribe }) {
  if (!SPEC[comp.type]) return null;
  const root = h('section', { class: 'fs-thermal', 'aria-label': t('thermal.title') });
  const eqBox = h('div', { class: 'fs-thermal-eq' });
  const graphBtn = h('button', { type: 'button', class: 'eev-btn', text: t('thermal.graph') });
  const which = h('select', { 'aria-label': t('thermal.which') });
  const fillWhich = () => {   // the energies follow the diode choice: no recovery energy Err without the diode
    const list = specOf(comp.type, get).energies, keep = which.value;
    which.replaceChildren(...list.map((k) => h('option', { value: k, text: k })));
    which.value = list.includes(keep) ? keep : list[0];
  };
  fillWhich();
  const chartBox = h('div', { class: 'fs-thermal-chart', hidden: true });
  const row = h('div', { class: 'eev-field' }, graphBtn, which);
  root.append(h('h4', { class: 'fs-thermal-title', text: t('thermal.title') }), eqBox, row, chartBox);
  let open = false;
  const render = () => {
    const visible = get('level') !== 'ideal' && !(SPEC[comp.type].diode && (get('thermal') ?? 'none') === 'none');
    root.hidden = !visible;
    if (!visible) return;
    fillWhich();
    eqBox.replaceChildren(...levelTwoEquations(comp.type, get, t).map((l) => h(l.kind === 'title' ? 'p' : 'code', { class: l.kind === 'title' ? 'eev-field-hint' : 'fs-thermal-line', text: l.text })));
    chartBox.hidden = !open;
    graphBtn.textContent = t(open ? 'thermal.graphHide' : 'thermal.graph');
    if (!open) return;
    const data = energyCurves(which.value, get);
    chartBox.replaceChildren(data ? h('div', {}, drawEnergyChart(data, which.value, t), h('p', { class: 'eev-field-hint', text: t('thermal.graphHint') })) : h('p', { class: 'eev-field-hint', text: t('thermal.graphNumbers') }));
  };
  graphBtn.addEventListener('click', () => { open = !open; render(); });
  which.addEventListener('change', render);
  subscribe(render);
  render();
  return root;
}
