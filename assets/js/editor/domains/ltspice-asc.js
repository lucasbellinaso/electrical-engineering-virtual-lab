// Import the bounded LTspice schematic subset exported by the EEVL analog labs.
// This is a text adapter only: it does not execute LTspice directives or ASC code.
import {parseSpiceNumber} from './analog.js?v=1.1.139';
const MAX_ASC_BYTES = 512 * 1024;

export class LtspiceAscError extends Error {
  constructor(message, line = 0) { super(message); this.name = 'LtspiceAscError'; this.line = line; }
}

const pointKey = (x, y) => `${x},${y}`;
const finiteCoord = (v, line) => {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > 1e7) throw new LtspiceAscError(`Invalid ASC coordinate "${v}".`, line);
  return n;
};

function pinOffsets(symbol, line) {
  const name = symbol.toLowerCase();
  if (name === 'res') return [[16, 16], [16, 96]];
  if (name === 'cap') return [[16, 0], [16, 64]];
  if (name === 'voltage') return [[0, 16], [0, 96]];
  if (name === 'npn' || name === 'pnp') return [[64, 0], [0, 48], [64, 96]]; // C, B, E
  if (name === 'nmos' || name === 'pmos') return [[48, 0], [0, 80], [48, 96]]; // D, G, S
  if (name === 'njf' || name === 'pjf') return [[48, 0], [0, 64], [48, 96]]; // D, G, S
  throw new LtspiceAscError(`ASC symbol "${symbol}" is outside the EEVL lab export subset.`, line);
}

function transformedPin(origin, offset, orientation, line) {
  let [x, y] = offset;
  switch (orientation) {
    case 'R0': break;
    case 'R90': [x, y] = [-y, x]; break;
    case 'R180': [x, y] = [-x, -y]; break;
    case 'R270': [x, y] = [y, -x]; break;
    default: throw new LtspiceAscError(`Unsupported ASC symbol orientation "${orientation}".`, line);
  }
  return [origin[0] + x, origin[1] + y];
}

class DisjointSet {
  parent = new Map();
  add(key) { if (!this.parent.has(key)) this.parent.set(key, key); }
  find(key) {
    this.add(key);
    const p = this.parent.get(key);
    if (p !== key) this.parent.set(key, this.find(p));
    return this.parent.get(key);
  }
  union(a, b) { const x = this.find(a), y = this.find(b); if (x !== y) this.parent.set(y, x); }
}

function isOnSegment(p, w) {
  const [x, y] = p;
  return w.x1 === w.x2 ? x === w.x1 && y >= Math.min(w.y1, w.y2) && y <= Math.max(w.y1, w.y2)
    : y === w.y1 && x >= Math.min(w.x1, w.x2) && x <= Math.max(w.x1, w.x2);
}

function spiceName(value, line, what) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value) || value.includes('__')) throw new LtspiceAscError(`Invalid ${what} "${value}" in ASC.`, line);
  return value;
}
const modelNumber = (value) => String(+Number(value).toPrecision(12));

/**
 * Convert EEVL's generated LTspice `.asc` schematics to the editor's SPICE subset.
 * Returns `{netlist, warnings, stats}`. Unknown drawing commands, symbols, and
 * simulator directives are rejected so a partial conversion cannot appear valid.
 */
export function convertLtspiceAscToNetlist(text, {title = 'Imported LTspice schematic'} = {}) {
  if (typeof text !== 'string' || new Blob([text]).size > MAX_ASC_BYTES) throw new LtspiceAscError('ASC file is empty or exceeds 512 KB.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!lines.some((x) => /^Version\s+4\s*$/i.test(x.trim()))) throw new LtspiceAscError('Expected LTspice ASCII schematic Version 4.');
  const wires = [], flags = [], symbols = [], directives = [], warnings = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || /^Version\s+4$/i.test(raw) || /^SHEET\s+/i.test(raw) || /^WINDOW\s+/i.test(raw)) continue;
    let m;
    if ((m = /^WIRE\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(raw))) {
      const [x1, y1, x2, y2] = m.slice(1).map((v) => finiteCoord(v, i + 1));
      if (x1 !== x2 && y1 !== y2) throw new LtspiceAscError('Only orthogonal ASC wires are supported.', i + 1);
      wires.push({x1, y1, x2, y2, line: i + 1}); continue;
    }
    if ((m = /^FLAG\s+(\S+)\s+(\S+)\s+(.+)$/i.exec(raw))) {
      const x = finiteCoord(m[1], i + 1), y = finiteCoord(m[2], i + 1), name = m[3].trim();
      if (!/^[A-Za-z0-9_.$:-]{1,64}$/.test(name)) throw new LtspiceAscError(`Unsupported ASC flag name "${name}".`, i + 1);
      flags.push({x, y, name, line: i + 1}); continue;
    }
    if ((m = /^SYMBOL\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(raw))) {
      current = {symbol: m[1], x: finiteCoord(m[2], i + 1), y: finiteCoord(m[3], i + 1), orientation: m[4].toUpperCase(), line: i + 1, attrs: {}};
      current.pins = pinOffsets(current.symbol, current.line).map((p) => transformedPin([current.x, current.y], p, current.orientation, current.line));
      symbols.push(current); continue;
    }
    if ((m = /^SYMATTR\s+(InstName|Value)\s+(.+)$/i.exec(raw))) {
      if (!current) throw new LtspiceAscError('SYMATTR without a preceding SYMBOL.', i + 1);
      const key = m[1].toLowerCase();
      if (current.attrs[key]) throw new LtspiceAscError(`Duplicate ${m[1]} attribute.`, i + 1);
      current.attrs[key] = m[2].trim(); continue;
    }
    if ((m = /^TEXT\s+\S+\s+\S+\s+\S+\s+\S+\s+([!;])(.*)$/i.exec(raw))) {
      if (m[1] === ';') continue; // drawing annotation, not simulator input
      const body = m[2].trim();
      // LTspice ASC stores newline as the two characters backslash+n inside TEXT.
      for (const part of body.split(/\\n/)) { const d = part.trim().replace(/^!/, ''); if (d) directives.push({text: d, line: i + 1}); }
      continue;
    }
    if (/^(?:FLAG|WIRE|SYMBOL|SYMATTR|TEXT)\b/i.test(raw)) throw new LtspiceAscError(`Malformed ASC record: ${raw.slice(0, 80)}.`, i + 1);
    throw new LtspiceAscError(`ASC record is outside the EEVL lab export subset: "${raw.slice(0, 80)}".`, i + 1);
  }
  if (!symbols.length) throw new LtspiceAscError('The ASC schematic contains no components.');

  const dsu = new DisjointSet(), points = new Map();
  const remember = (p) => { const k = pointKey(...p); dsu.add(k); points.set(k, p); return k; };
  for (const w of wires) { remember([w.x1, w.y1]); remember([w.x2, w.y2]); }
  for (const s of symbols) for (const p of s.pins) remember(p);
  for (const f of flags) remember([f.x, f.y]);
  for (let i = 0; i < wires.length; i++) for (let j = i + 1; j < wires.length; j++) {
    const a = wires[i], b = wires[j];
    if (a.x1 === a.x2 && b.y1 === b.y2 && Math.min(b.x1, b.x2) <= a.x1 && a.x1 <= Math.max(b.x1, b.x2) && Math.min(a.y1, a.y2) <= b.y1 && b.y1 <= Math.max(a.y1, a.y2)) remember([a.x1, b.y1]);
    else if (a.y1 === a.y2 && b.x1 === b.x2 && Math.min(a.x1, a.x2) <= b.x1 && b.x1 <= Math.max(a.x1, a.x2) && Math.min(b.y1, b.y2) <= a.y1 && a.y1 <= Math.max(b.y1, b.y2)) remember([b.x1, a.y1]);
  }
  for (const w of wires) {
    const keys = [...points].filter(([, p]) => isOnSegment(p, w)).map(([k]) => k);
    for (let i = 1; i < keys.length; i++) dsu.union(keys[0], keys[i]);
  }
  const namedByRoot = new Map(), rootByName = new Map();
  for (const f of flags) {
    const root = dsu.find(pointKey(f.x, f.y)), name = f.name === '0' ? '0' : spiceName(f.name, f.line, 'node name');
    const prior = rootByName.get(name.toLowerCase());
    if (prior && prior !== root) dsu.union(root, prior);
    else rootByName.set(name.toLowerCase(), root);
  }
  // Normalize after label unions, rejecting two different labels on one net.
  for (const f of flags) {
    const root = dsu.find(pointKey(f.x, f.y)), name = f.name === '0' ? '0' : f.name;
    const previous = namedByRoot.get(root);
    if (previous && previous.toLowerCase() !== name.toLowerCase()) throw new LtspiceAscError(`Conflicting ASC labels "${previous}" and "${name}" share one net.`, f.line);
    namedByRoot.set(root, name);
  }
  const rootNodes = new Map(); let nodeIndex = 1;
  const nodeAt = (p) => {
    const root = dsu.find(pointKey(...p));
    if (namedByRoot.has(root)) return namedByRoot.get(root);
    if (!rootNodes.has(root)) rootNodes.set(root, `N${String(nodeIndex++).padStart(3, '0')}`);
    return rootNodes.get(root);
  };

  const ids = new Set(), cards = [], generatedCards = [], generatedModelCards = [], jfetModels = new Map();
  for (const s of symbols) {
    const {instname: originalId, value = ''} = s.attrs;
    if (!originalId) throw new LtspiceAscError(`Symbol "${s.symbol}" has no InstName.`, s.line);
    spiceName(originalId, s.line, 'instance name');
    const sym = s.symbol.toLowerCase(), id = sym === 'njf' || sym === 'pjf' ? `M${originalId.slice(1)}` : originalId;
    if (ids.has(id.toLowerCase())) throw new LtspiceAscError(`Duplicate ASC instance name "${id}".`, s.line);
    ids.add(id.toLowerCase());
    const n = s.pins.map(nodeAt);
    if (sym === 'res' || sym === 'cap') {
      if (!value) throw new LtspiceAscError(`${id} has no Value attribute.`, s.line);
      cards.push(`${id} ${n[0]} ${n[1]} ${value}`);
    } else if (sym === 'voltage') {
      if (!value) throw new LtspiceAscError(`${id} has no Value attribute.`, s.line);
      const waveform = value.replace(/^SINE\s*\(/i, 'SIN(');
      cards.push(`${id} ${n[0]} ${n[1]} ${waveform}`);
    } else if (sym === 'npn' || sym === 'pnp') {
      if (!value) throw new LtspiceAscError(`${id} has no model name.`, s.line);
      cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${value}`);
    } else {
      if (!value) throw new LtspiceAscError(`${id} has no model name.`, s.line);
      if (sym === 'nmos' || sym === 'pmos') cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${n[2]} ${value}`);
      else {
        const model = spiceName(value, s.line, 'JFET model name');
        let config = jfetModels.get(model.toLowerCase());
        if (!config) {
          const modelLine = directives.find((d) => new RegExp(`^\\.model\\s+${model}\\s+(?:NJF|PJF)\\b`, 'i').test(d.text));
          if (!modelLine) throw new LtspiceAscError(`JFET model "${model}" is missing or unsupported.`, s.line);
          const m = /^\.model\s+(\S+)\s+(NJF|PJF)\s*\(([^)]*)\)/i.exec(modelLine.text);
          if (!m) throw new LtspiceAscError(`Could not parse JFET model "${model}".`, modelLine.line);
          const par = {beta: 1e-4, vto: -2, lambda: 0, is: 1e-14, n: 1, isr: 0, nr: 2, cgs: 0, cgd: 0, pb: 1, m: 0.5, fc: 0.5, rd: 0, rs: 0, b: 1,
            alpha: 0, vk: 0, xti: 3, eg: 1.11, tnom: 27, tcv: 0, vtotc: 0, betatce: 0, bex: 0, kf: 0, af: 1, nlev: 0, gdsnoi: 1};
          const keys = new Map(Object.keys(par).map((key) => [key.toUpperCase(), key])), seen = new Set();
          const modelTokens = m[3].trim().split(/\s+/).filter(Boolean);
          for (const token of modelTokens) {
            const assignment = /^([A-Za-z]+)\s*=\s*([^\s)]+)$/.exec(token);
            if (!assignment) throw new LtspiceAscError(`Invalid LTspice JFET model parameter "${token}".`, modelLine.line);
            const key = assignment[1].toUpperCase(), target = keys.get(key);
            if (!target) throw new LtspiceAscError(`Unsupported LTspice JFET model parameter "${assignment[1]}".`, modelLine.line);
            if (seen.has(key)) throw new LtspiceAscError(`Duplicate JFET model parameter "${assignment[1]}".`, modelLine.line);
            seen.add(key);
            try { par[target] = parseSpiceNumber(assignment[2]); }
            catch { throw new LtspiceAscError(`Invalid JFET model parameter ${assignment[1]}=${assignment[2]}.`, modelLine.line); }
          }
          if (!modelTokens.length) throw new LtspiceAscError(`JFET model "${model}" has an empty parameter list.`, modelLine.line);
          if (!(par.beta > 0 && Number.isFinite(par.vto) && par.vto < 0 && par.lambda >= 0 && par.rd >= 0 && par.rs >= 0))
            throw new LtspiceAscError(`JFET model "${model}" needs BETA > 0, VTO < 0, and LAMBDA/RD/RS >= 0.`, modelLine.line);
          if (!(par.is > 0 && par.n > 0 && par.isr >= 0 && par.nr > 0 && par.cgs >= 0 && par.cgd >= 0 && par.pb > 0 && par.m > 0 && par.m < 1 && par.fc > 0 && par.fc < 1))
            throw new LtspiceAscError(`JFET model "${model}" has invalid gate-junction or capacitance parameters.`, modelLine.line);
          if (par.b !== 1) throw new LtspiceAscError(`JFET model "${model}" uses B=${par.b}; only the LTspice level-1 default B=1 is represented by the available MOS1 channel.`, modelLine.line);
          if (par.alpha !== 0 || par.vk !== 0) throw new LtspiceAscError(`JFET model "${model}" uses impact-ionization parameters ALPHA/VK, which are not implemented.`, modelLine.line);
          if (par.tnom !== 27 || par.tcv !== 0 || par.vtotc !== 0 || par.betatce !== 0 || par.bex !== 0 || par.xti !== 3 || par.eg !== 1.11)
            throw new LtspiceAscError(`JFET model "${model}" has temperature behavior beyond the fixed 27 °C solver setting.`, modelLine.line);
          const mosKind = m[2].toUpperCase() === 'PJF' ? 'PMOS' : 'NMOS';
          const mosParams = [
            `VTO=${modelNumber(par.vto)}`, `KP=${modelNumber(2 * par.beta)}`,
            ...(par.lambda ? [`LAMBDA=${modelNumber(par.lambda)}`] : []), ...(par.rd ? [`RD=${modelNumber(par.rd)}`] : []), ...(par.rs ? [`RS=${modelNumber(par.rs)}`] : []),
          ];
          directives[directives.indexOf(modelLine)] = {text: `.model ${model} ${mosKind}(${mosParams.join(' ')})`, line: modelLine.line};
          config = {...par, polarity: mosKind === 'PMOS' ? 'p' : 'n', line: modelLine.line};
          jfetModels.set(model.toLowerCase(), config);
          if (par.kf !== 0 || par.nlev !== 0 || par.gdsnoi !== 1) warnings.push(`JFET model "${model}" noise parameters are not simulated by EEVL.`);
        }
        cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${n[2]} ${model}`);
        warnings.push(`${originalId} renamed ${id} because the EEVL MOSFET netlist card uses the M designator.`);
        warnings.push(`JFET ${id} is represented by its level-1 channel plus explicit gate-source and gate-drain junction diodes, including leakage and depletion capacitance; its drawing expands into three solver elements.`);
        for (const terminal of ['GS', 'GD']) {
          const diodeId = `D_${id}_${terminal}`, modelId = `EEVL_${id}_${terminal}`;
          spiceName(diodeId, s.line, 'generated gate-diode name'); spiceName(modelId, s.line, 'generated gate-diode model name');
          if (ids.has(diodeId.toLowerCase())) throw new LtspiceAscError(`Generated JFET diode name "${diodeId}" collides with another symbol.`, s.line);
          ids.add(diodeId.toLowerCase());
          if (directives.some((d) => /^\.model\s+(\S+)/i.exec(d.text)?.[1]?.toLowerCase() === modelId.toLowerCase())
            || generatedModelCards.some((d) => /^\.model\s+(\S+)/i.exec(d)?.[1]?.toLowerCase() === modelId.toLowerCase()))
            throw new LtspiceAscError(`Generated JFET diode model name "${modelId}" is already used.`, s.line);
          const gateDiodeParams = [`IS=${modelNumber(config.is)}`, `N=${modelNumber(config.n)}`, `ISR=${modelNumber(config.isr)}`, `NR=${modelNumber(config.nr)}`, `CJO=${modelNumber(terminal === 'GS' ? config.cgs : config.cgd)}`, `VJ=${modelNumber(config.pb)}`, `M=${modelNumber(config.m)}`, `FC=${modelNumber(config.fc)}`];
          generatedModelCards.push(`.model ${modelId} D(${gateDiodeParams.join(' ')})`);
          const reverse = config.polarity === 'p';
          const channel = terminal === 'GS' ? n[2] : n[0];
          generatedCards.push(`${diodeId} ${reverse ? channel : n[1]} ${reverse ? n[1] : channel} ${modelId}`);
        }
      }
    }
  }

  const modelLines = [], analysis = [];
  for (const d of directives) {
    const line = d.text.trim();
    if (/^\.model\s+/i.test(line)) { modelLines.push(line); continue; }
    if (/^\.tran\s+/i.test(line)) {
      const args = line.replace(/^\.tran\s+/i, '').trim().split(/\s+/);
      if (args.length < 2 || args.length > 4) throw new LtspiceAscError('ASC .tran must use the lab four-argument form.', d.line);
      const [step, stop, start = '0', maxstep] = args;
      if (step === '0') {
        const hasMaxStep = maxstep && maxstep !== '0';
        let defaultStep;
        try { defaultStep = parseSpiceNumber(stop) / 1000; }
        catch { throw new LtspiceAscError('Invalid stop time in LTspice .tran card.', d.line); }
        const tstep = hasMaxStep ? maxstep : String(defaultStep);
        analysis.push(`.tran ${tstep} ${stop} ${start}`);
        if (!hasMaxStep) warnings.push('LTspice .tran used automatic maximum step; EEVL uses stop/1000 as the output step.');
      } else analysis.push(`.tran ${step} ${stop} ${start}${maxstep ? ` ${maxstep}` : ''}`);
      continue;
    }
    if (/^\.(?:temp|options)\b/i.test(line)) { warnings.push(`Ignored LTspice environment directive: ${line.split(/\s+/)[0]}.`); continue; }
    throw new LtspiceAscError(`Unsupported LTspice directive "${line.split(/\s+/)[0]}".`, d.line);
  }
  modelLines.push(...generatedModelCards);
  cards.push(...generatedCards);
  if (!analysis.some((line) => /^\.tran\b/i.test(line))) throw new LtspiceAscError('No supported .tran analysis directive was found.');
  const uniqueModels = new Set();
  for (const line of modelLines) {
    const name = /^\.model\s+(\S+)/i.exec(line)?.[1]?.toLowerCase();
    if (name && uniqueModels.has(name)) throw new LtspiceAscError(`Duplicate model "${name}" in ASC.`);
    if (name) uniqueModels.add(name);
  }
  const netlist = [String(title).replace(/[\r\n]+/g, ' ').trim() || 'Imported LTspice schematic', ...cards, ...modelLines, ...analysis, '.end', ''].join('\n');
  return {netlist, warnings: [...new Set(warnings)], stats: {components: cards.length, wires: wires.length, labels: flags.length}};
}
