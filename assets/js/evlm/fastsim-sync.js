/**
 * The Fast Sim editor's changes written back into the .evlm text (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.4).
 *
 *   diagramSteps(view, edited, {lang}) -> {steps, refused}
 *   applyDiagram(doc, edited, viewRevision) -> the result of doc.transaction, or throws EvlmEditError with the reasons
 *
 * `edited` is the model the editor holds now (buildModel() of the page), `view` the view it was drawn from. Every difference becomes an
 * edit of the document (edit.js), on the exact characters of its line: a component moved, rotated or mirrored (its layout line), an
 * argument changed in the inspector (its line, or the line of the for for an instance of an array), a stored wire moved, added or removed
 * without changing the connections. A difference the text cannot hold faithfully is refused with the reason, and nothing is written:
 * adding, removing or reconnecting components in the diagram (the netlist is edited in the text for now), the code and the pin lists of
 * a programmable block, drawings and notes, junctions and labels, and the ground symbols the automatic layout draws. The text is never
 * rebuilt from the model.
 * @module evlm/fastsim-sync
 */
import { EvlmEditError } from './edit.js';
import { toNetlist, portSpecs } from '../fastsim/model.js';
import { STRING_PARAMS, createFastsimRegistry, subKeyOf } from '../fastsim/submodel.js';
import { sameTopology } from '../fastsim/text-model.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { FASTSIM_MODEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { instanceLine, drawingLine, literalText, quote, textMap, exprText, modelLines, SIDE_WORD } from './fastsim-print.js';

/** Parameters the view derives from the text (pin lists, code, function name): changed only in the text. */
const DERIVED = new Set(['nin', 'nout', 'inNames', 'outNames', 'fn', 'cSource', 'cWasm', 'cStamp']);
const MESSAGES = {
  'pt-BR': {
    structuralMix: 'Mudar {names} redesenha o diagrama: salve primeiro essa mudança da tabela, e depois as do diagrama.',
    stale: 'O texto tem erro de sintaxe: corrija-o na aba Texto, ou salve o texto como está.',
    reserved: 'O modelo usa seções reservadas que o Fast Sim ainda não simula: {names}.',
    type: '{id}: o tipo de um componente é mudado no texto.',
    derived: '{id}: {name} vem das listas inputs/outputs ou do código no texto; edite lá.',
    auto: '{id}: este símbolo é desenhado pelo posicionamento automático e a posição dele não fica no texto.',
    junction: 'Junções e rótulos de rede ainda são editados no texto.',
    merge: 'A ligação em {what} junta as redes {a} e {b} do texto; para juntar duas redes, renomeie uma delas no texto (aba Texto).',
    arrayWire: '{id}: as ligações de uma instância de array vêm da linha do for; edite-as no texto.',
    name: '{id}: o nome de um componente novo tem de ser um nome livre do .evlm (letras, números e _).',
    level: 'O submodelo {key} não está no texto: as mudanças dentro dele não podem ser escritas.',
    topology: 'As ligações escritas no texto não ficaram iguais às do diagrama; nada foi salvo. Edite as ligações na aba Texto.',
    unwritable: '{what}: {message}',
  },
  en: {
    structuralMix: 'Changing {names} redraws the diagram: save that table change first, then the diagram\'s.',
    stale: 'The text has a syntax error: fix it in the Text tab, or save the text as it is.',
    reserved: 'The model uses reserved sections the Fast Sim does not simulate yet: {names}.',
    type: '{id}: the type of a component is changed in the text.',
    derived: '{id}: {name} comes from the inputs/outputs lists or from the code in the text; edit it there.',
    auto: '{id}: this symbol is drawn by the automatic layout and its position is not kept in the text.',
    junction: 'Junctions and net labels are still edited in the text.',
    merge: 'The connection at {what} joins the text nets {a} and {b}; to join two nets, rename one of them in the text (Text tab).',
    arrayWire: '{id}: the connections of an array instance come from the line of the for; edit them in the text.',
    name: '{id}: the name of a new component must be a free .evlm name (letters, digits and _).',
    level: 'Submodel {key} is not in the text: changes inside it cannot be written.',
    topology: 'The connections written in the text did not come out the same as the diagram\'s; nothing was saved. Edit the connections in the Text tab.',
    unwritable: '{what}: {message}',
  },
  es: {
    structuralMix: 'Cambiar {names} redibuja el diagrama: guarde primero ese cambio de la tabla y después los del diagrama.',
    stale: 'El texto tiene un error de sintaxis: corríjalo en la pestaña Texto, o guarde el texto como está.',
    reserved: 'El modelo usa secciones reservadas que el Fast Sim todavía no simula: {names}.',
    type: '{id}: el tipo de un componente se cambia en el texto.',
    derived: '{id}: {name} viene de las listas inputs/outputs o del código en el texto; edítelo allí.',
    auto: '{id}: este símbolo lo dibuja el posicionamiento automático y su posición no queda en el texto.',
    junction: 'Las uniones y etiquetas de red todavía se editan en el texto.',
    merge: 'La conexión en {what} une las redes {a} y {b} del texto; para unir dos redes, renombre una de ellas en el texto (pestaña Texto).',
    arrayWire: '{id}: las conexiones de una instancia de array vienen de la línea del for; edítelas en el texto.',
    name: '{id}: el nombre de un componente nuevo debe ser un nombre libre del .evlm (letras, números y _).',
    level: 'El submodelo {key} no está en el texto: los cambios dentro de él no se pueden escribir.',
    topology: 'Las conexiones escritas en el texto no quedaron iguales a las del diagrama; no se guardó nada. Edite las conexiones en la pestaña Texto.',
    unwritable: '{what}: {message}',
  },
};
const say = (lang, kind, params = {}) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pos = (c) => ({ x: c.position?.x ?? 0, y: c.position?.y ?? 0, rotation: c.rotation ?? 0, mirror: !!c.mirror });
/** A parameter value of the editor as .evlm text: words of a choice are quoted, numbers and expressions are written as they are. */
function valueText(spec, name, value, was) {
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return value === Infinity ? 'inf' : value === -Infinity ? '-inf' : String(value);
  if (name === 'Ts' && String(value) === '-1') return 'inherit';
  const s = String(value);
  if (spec?.type === 'enum' || STRING_PARAMS.has(name) || /^'.*'$/s.test(was ?? '')) return `'${s.replace(/'/g, "''")}'`;
  return s;
}
/** The level `key` of a model: its diagram and the library of submodels its netlist is read with. */
function level(model, key, root) {
  const m = key === root ? model : model.submodels?.[key];
  return m ? { model: m, diagram: m.diagram, reg: createFastsimRegistry({ ...(model.submodels ?? {}) }) } : null;
}
/** The text's name of one end of a wire of the editor ({componentId, portId} | {junctionId} | {point}), for addWire and setWire. */
function endOf(e, ids) {
  if (e?.point) return { point: e.point };
  if (e?.junctionId !== undefined) return { junction: e.junctionId };
  if (String(e?.componentId).startsWith('PORT_')) return { port: e.componentId.slice(5) };
  return { component: ids[e?.componentId] ?? e?.componentId, pin: e?.portId };
}
const wireKey = (w) => JSON.stringify([w.from, w.to, (w.vertices ?? []).map((p) => [p.x, p.y])]);

const GROUND = new Set(['ground', 'mech_ground', 'thermal_ground']);
/** Pin -> net of the editor's netlist of one level: `${id}.${pin}` -> net, with the nets of each component. */
function pinNets(level) {
  const nl = toNetlist({ ...level.model, diagram: level.diagram, netlist: undefined }, level.reg), at = new Map(), comps = new Map();
  for (const c of nl.components) { comps.set(c.id, c); for (const [p, n] of Object.entries(c.ports ?? {})) at.set(`${c.id}.${p}`, String(n)); }
  return { at, comps };
}

/** Steps that write the editor's changes of one level into the text, and the reasons for what cannot be written. */
function levelSteps(view, key, base, ed, lang, steps, refused, notes) {
  const sources = view.sources[key] ?? {}, ids = view.ids[key] ?? {}, irModel = view.ir?.models?.[key];
  const named = (id) => sources[id] !== undefined;
  const textName = (id) => ids[id] ?? id;
  const stored = Object.keys(sources).some((k) => k.startsWith('wire:'));   // the text holds the drawing of its wires
  const bc = new Map((base.diagram?.components ?? []).map((c) => [c.id, c])), ec = new Map((ed.diagram?.components ?? []).map((c) => [c.id, c]));
  const isAuto = (c) => !named(c.id) && !isDrawingType(c.type);   // a symbol the automatic layout draws (ground, net label)
  const added = [], removed = [];
  // drawings and notes: their whole line, printed from the editor
  for (const [id, c] of ec) {
    if (!isDrawingType(c.type)) continue;
    const b = bc.get(id), src = sources[`drawing:${id}`];
    if (b && src && same(pos(b), pos(c)) && same(b.params, c.params)) continue;
    const line = drawingLine(c, id), value = line.slice(line.indexOf('=') + 1).trim();
    if (src) steps.push(['setLine', { model: key, key: `drawing:${id}`, value }]);
    else steps.push(['addLine', { model: key, section: 'drawings', line }]);
  }
  for (const [id, c] of bc) if (isDrawingType(c.type) && !ec.has(id) && sources[`drawing:${id}`]) steps.push(['removeLine', { model: key, key: `drawing:${id}` }]);
  for (const [id, c] of ec) {
    if (isDrawingType(c.type)) continue;
    const b = bc.get(id);
    if (!b) { if (!(GROUND.has(c.type) && !stored)) added.push(c); continue; }   // a ground added where the layout draws grounds only marks gnd
    if (isAuto(b)) { if (!same(pos(b), pos(c))) notes.push(say(lang, 'auto', { id })); continue; }
    if (b.type !== c.type) { refused.push(say(lang, 'type', { id })); continue; }
    const moved = !same(pos(b), pos(c)), changed = Object.keys({ ...b.params, ...c.params }).filter((k) => !same(b.params?.[k], c.params?.[k]));
    if (moved) steps.push(['move', { id, model: key, ...pos(c) }]);
    const desc = FASTSIM_MODEL_TYPES[c.type] ?? null, irc = irModel?.components.find((x) => x.name === textName(id));
    for (const k of changed) {
      if (id.startsWith('PORT_') || DERIVED.has(k) || (desc && !desc.params?.[k] && subKeyOf(c.type) === null)) { refused.push(say(lang, 'derived', { id, name: k })); continue; }
      steps.push(['setParam', { id, model: key, name: k, value: valueText(desc?.params?.[k], k, c.params[k], irc?.params?.[k]?.expr) }]);
    }
  }
  for (const [id, b] of bc) if (!ec.has(id) && !isDrawingType(b.type) && named(id)) removed.push(id);
  if (refused.length) return;

  // connections: each net of the editor is a net of the text (its name comes from the pins the text already has), or a new net
  let topoChanged, E;
  try {
    topoChanged = added.length || removed.length || !sameTopology(toNetlist({ ...base.model, diagram: base.diagram, netlist: undefined }, base.reg), toNetlist({ ...ed.model, diagram: ed.diagram, netlist: undefined }, ed.reg));
    if (topoChanged) E = pinNets(ed);
  } catch (e) { refused.push(String(e?.message ?? e)); return; }
  if (topoChanged) {
    const grounded = new Set(), merged = new Set(), textNet = new Map(), used = new Set(Object.keys(irModel?.nets ?? {}));
    const claim = (enet, tnet, what) => {
      if (!textNet.has(enet)) { textNet.set(enet, tnet); return; }
      if (textNet.get(enet) === tnet) return;
      const pair = [textNet.get(enet), tnet].sort().join(' ');
      if (!merged.has(pair)) { merged.add(pair); refused.push(say(lang, 'merge', { a: textNet.get(enet), b: tnet, what })); }
    };
    for (const c of E.comps.values()) {
      if (GROUND.has(c.type)) { for (const n of Object.values(c.ports ?? {})) { grounded.add(String(n)); claim(String(n), 'gnd', c.id); } continue; }
      if (!named(c.id)) continue;
      if (c.type === 'port' || c.id.startsWith('PORT_')) {
        const port = irModel?.ports.find((p) => `PORT_${p.name}` === c.id);
        for (const n of Object.values(c.ports ?? {})) if (port) claim(String(n), port.net, c.id);
        continue;
      }
      const irc = irModel?.components.find((x) => x.name === textName(c.id));
      for (const [pin, x] of Object.entries(irc?.pins ?? {})) {
        // a pin the editor leaves unconnected is a net of its own
        let n = c.ports?.[pin];
        if (n === undefined) { n = `~${c.id}.${pin}`; E.at.set(`${c.id}.${pin}`, n); }
        claim(String(n), x.net, `${c.id}.${pin}`);
      }
    }
    // a text net split over two editor nets: the pins away from the larger part get a new net, where their line can take it
    const parts = new Map();
    for (const [enet, tnet] of textNet) parts.set(tnet, [...(parts.get(tnet) ?? []), enet]);
    let k = 1;
    const fresh = () => { while (used.has(`n${k}`)) k++; used.add(`n${k}`); return `n${k}`; };
    for (const [tnet, enets] of parts) {
      if (enets.length < 2) continue;
      const size = (e) => [...E.at.values()].filter((x) => x === e).length;
      // every ground symbol is the same reference net: only the pins no ground reaches leave gnd
      const others = tnet === 'gnd' && enets.some((e) => grounded.has(e)) ? enets.filter((e) => !grounded.has(e)) : [...enets].sort((a, b) => size(b) - size(a)).slice(1);
      for (const e of others) {
        const t = fresh();
        textNet.set(e, t);
        for (const [pinKey, n] of E.at) {
          if (n !== e) continue;
          const [id, pin] = [pinKey.slice(0, pinKey.lastIndexOf('.')), pinKey.slice(pinKey.lastIndexOf('.') + 1)];
          if (!named(id) || E.comps.get(id)?.type === 'port' || GROUND.has(E.comps.get(id)?.type)) continue;
          if (sources[id]?.index) { refused.push(say(lang, 'arrayWire', { id })); continue; }
          steps.push(['setPin', { id, model: key, pin, net: t }]);
        }
      }
    }
    for (const id of removed) steps.push(['remove', { id, model: key }]);
    for (const c of added) {
      const name = textName(c.id);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || irModel?.components.some((x) => x.name === name || x.array === name)) { refused.push(say(lang, 'name', { id: c.id })); continue; }
      const ports = {}, wired = E.comps.get(c.id)?.ports ?? {};
      let pins = Object.keys(wired);
      try { pins = [...new Set([...portSpecs(c.type, c.params ?? {}).map((x) => x.id), ...pins])]; } catch { /* a submodel: the pins it has */ }
      for (const pin of pins) {
        const n = wired[pin] === undefined ? `~${c.id}.${pin}` : String(wired[pin]);   // an unconnected pin gets a net of its own
        if (!textNet.has(n)) textNet.set(n, fresh());
        ports[pin] = textNet.get(n);
      }
      if (Object.values(ports).some((n) => /\(/.test(n))) { refused.push(say(lang, 'arrayWire', { id: c.id })); continue; }
      steps.push(['addLine', { model: key, section: 'netlist', line: instanceLine({ ...c, ports }, name, base.model.submodels ?? {}, []) }]);
      steps.push(['move', { id: c.id, model: key, ...pos(c), _new: name }]);
    }
    if (refused.length) return;
  }
  // in a level the text does not place, the first move or new component fixes every component where the editor shows it, so the text
  // read again draws the same (new layout lines; the lines already written stay as they are)
  if (steps.some(([op, a]) => op === 'move' && a.model === key)) {
    const placed = new Set(steps.filter(([op, a]) => op === 'move' && a.model === key).map(([, a]) => a.id));
    for (const [id, c] of ec) if (named(id) && !sources[`layout:${id}`] && !placed.has(id) && !isDrawingType(c.type)) steps.push(['move', { id, model: key, ...pos(c) }]);
  }
  if (!stored) return;   // the text has no wires: they are drawn again by the automatic layout
  if (!same((base.diagram.junctions ?? []).map((j) => [j.id, j.position]), (ed.diagram.junctions ?? []).map((j) => [j.id, j.position]))) { refused.push(say(lang, 'junction')); return; }
  const bw = new Map((base.diagram.wires ?? []).map((w) => [w.id, w])), ew = new Map((ed.diagram.wires ?? []).map((w) => [w.id, w]));
  const call = (w) => ({ from: endOf(w.from, ids), to: endOf(w.to, ids), via: (w.vertices ?? []).map((p) => ({ x: p.x, y: p.y })) });
  const ends = (w) => [w.from, w.to].every((e) => !e?.componentId || named(e.componentId) || ec.get(e.componentId) && added.includes(ec.get(e.componentId)));
  for (const [id, w] of bw) {
    const e = ew.get(id);
    if (e && wireKey(e) === wireKey(w)) continue;
    if (!sources[`wire:${id}`]) { refused.push(say(lang, 'junction')); return; }
    steps.push(e && ends(e) ? ['setWire', { model: key, name: id, ...call(e) }] : ['removeWire', { model: key, name: id }]);
  }
  for (const [id, w] of ew) if (!bw.has(id) && ends(w)) steps.push(['addWire', { model: key, ...call(w) }]);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const valueOf = (p) => (isObj(p) && 'value' in p ? p.value : p);
const oneLine = (t) => String(t).replace(/\s*\n\s*/g, ' ');
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A run setting as the text writes it (the printer's form). */
const simValue = (v) => (typeof v === 'string' ? (IDENT_RE.test(v) ? v : quote(v)) : literalText(v));

/**
 * Steps that write what the page edits outside the diagram, for one level: the parameters table (value, unit, description; rows added
 * and taken out), constants, states, probes, the scripts (```evls init, functions, post), the run settings, the title and description,
 * and the external symbol of a submodel (its label and the side and order of each pin). Each change goes to its own line or argument.
 */
function dataSteps(view, key, base, ed, steps, structural = []) {
  const named = (section, bmap, emap, line, args) => {
    for (const [k, e] of Object.entries(emap ?? {})) {
      if (!(k in (bmap ?? {}))) { steps.push(['addLine', { model: key, section, line: line(k, e) }]); continue; }
      const a = args(bmap[k], e, k);
      if (a) steps.push(['setStatementArgs', { model: key, section, name: k, ...a }]);
    }
    for (const k of Object.keys(bmap ?? {})) if (!(k in (emap ?? {}))) steps.push(['removeStatement', { model: key, section, name: k }]);
  };
  named('parameters', base.parameters, ed.parameters,
    (k, p) => `${k} = param(${[literalText(valueOf(p)), ...(p?.unit ? [`unit=${quote(p.unit)}`] : []), ...(p?.description ? [`label=${quote(oneLine(p.description))}`] : [])].join(', ')})`,
    (b, p, k) => {
      const args = {}, drop = [];
      if (JSON.stringify(valueOf(b)) !== JSON.stringify(valueOf(p))) {
        args['0'] = literalText(valueOf(p));
        if (view.ir?.models?.[key]?.parameters?.[k]?.structural) structural.push(k);   // the topology follows: the diagram is drawn again
      }
      if ((b?.unit ?? '') !== (p?.unit ?? '')) { if (p?.unit) args.unit = quote(p.unit); else drop.push('unit'); }
      if ((b?.description ?? '') !== (p?.description ?? '')) { if (p?.description) args.label = quote(oneLine(p.description)); else drop.push('label'); }
      return Object.keys(args).length || drop.length ? { args, drop } : null;
    });
  named('constants', base.constants, ed.constants, (k, v) => `${k} = const(${literalText(valueOf(v))})`,
    (b, v) => (JSON.stringify(valueOf(b)) !== JSON.stringify(valueOf(v)) ? { args: { 0: literalText(valueOf(v)) } } : null));
  named('states', base.states, ed.states, (k, e) => `${k} = state(${exprText(e)})`,
    (b, e) => (String(b) !== String(e) ? { args: { 0: exprText(e) } } : null));
  // probes: a probe line is short, so a changed one is written again whole
  const bp = new Map((base.probes ?? []).map((p) => [p.name, p])), ep = new Map((ed.probes ?? []).map((p) => [p.name, p]));
  const probeLine = (p) => `${p.name} = probe(net=${p.net}${Array.isArray(p.vars) && p.vars.length ? `, vars=[${p.vars.map(quote).join(', ')}]` : ''})`;
  for (const [n, p] of ep) {
    if (bp.has(n) && JSON.stringify(bp.get(n)) === JSON.stringify(p)) continue;
    if (bp.has(n)) steps.push(['removeStatement', { model: key, section: 'probes', name: n }]);
    steps.push(['addLine', { model: key, section: 'probes', line: probeLine(p) }]);
  }
  for (const n of bp.keys()) if (!ep.has(n)) steps.push(['removeStatement', { model: key, section: 'probes', name: n }]);
  for (const w of ['init', 'functions', 'post']) {
    const b = String(base.scripts?.[w] ?? '').replace(/\s+$/, ''), e = String(ed.scripts?.[w] ?? '').replace(/\s+$/, '');
    if (b !== e) steps.push(['setFence', { model: key, lang: 'evls', target: w, code: e }]);
  }
  if (key === view.root || isObj(ed.simulation) && Object.keys(ed.simulation).length) {
    const bs = isObj(base.simulation) ? base.simulation : {}, es = isObj(ed.simulation) ? ed.simulation : {};
    if (JSON.stringify(bs) !== JSON.stringify(es)) {
      const ir = view.ir?.models?.[key];
      if (!ir?.simulation) { if (Object.keys(es).length) steps.push(['setTop', { model: key, name: 'simulation', value: `transient(${Object.entries(es).map(([k, v]) => `${k}=${simValue(v)}`).join(', ')})` }]); }
      else {
        const args = {}, drop = [];
        for (const [k, v] of Object.entries(es)) if (JSON.stringify(bs[k]) !== JSON.stringify(v)) args[k] = simValue(v);
        for (const k of Object.keys(bs)) if (!(k in es)) drop.push(k);
        steps.push(['setTopArgs', { model: key, name: 'simulation', args, drop }]);
      }
    }
  }
  for (const f of ['title', 'description']) {
    if (JSON.stringify(base[f] ?? {}) === JSON.stringify(ed[f] ?? {})) continue;
    const t = textMap(ed[f]);
    if (t) steps.push(['setTop', { model: key, name: f, value: `text(${t})` }]);
  }
  const bx = base.external ?? {}, ex = ed.external ?? {};
  if ((bx.symbol?.label ?? '') !== (ex.symbol?.label ?? '')) {
    const has = (view.ir?.models?.[key]?.external ?? []).some((e) => e.name === 'symbol');
    if (has) steps.push(['setStatementArgs', { model: key, section: 'external', name: 'symbol', args: ex.symbol?.label ? { label: quote(ex.symbol.label) } : {}, drop: ex.symbol?.label ? [] : ['label'] }]);
    else if (ex.symbol?.label) steps.push(['addLine', { model: key, section: 'external', line: `symbol = box(label=${quote(ex.symbol.label)})` }]);
  }
  const pins = (x) => new Map((x.ports ?? []).filter((p) => SIDE_WORD[p.side]).map((p) => [p.id, p]));
  const bpins = pins(bx), epins = pins(ex), irPins = new Set((view.ir?.models?.[key]?.external ?? []).filter((e) => e.type === 'pin').map((e) => e.name));
  const pinArgs = (p) => ({ side: SIDE_WORD[p.side], ...(Number.isInteger(p.order) ? { order: String(p.order + 1) } : {}) });
  for (const [id, p] of epins) {
    const b = bpins.get(id);
    if (b && b.side === p.side && b.order === p.order) continue;
    if (irPins.has(id)) steps.push(['setStatementArgs', { model: key, section: 'external', name: id, args: pinArgs(p), drop: Number.isInteger(p.order) ? [] : ['order'] }]);
    else steps.push(['addLine', { model: key, section: 'external', line: `${id} = pin(${Object.entries(pinArgs(p)).map(([k, v]) => `${k}=${v}`).join(', ')})` }]);
  }
  for (const id of bpins.keys()) if (!epins.has(id) && irPins.has(id)) steps.push(['removeStatement', { model: key, section: 'external', name: id }]);
}

/** The edits that write the editor's model `edited` into the text of `view`, and the reasons for what cannot be written (nothing then). */
export function diagramSteps(view, edited, { lang = 'pt-BR' } = {}) {
  const steps = [], refused = [], notes = [], structural = [];
  if (!view?.model) return { steps, refused, notes, redraw: false };
  const placeholder = (k) => k in (view.placeholders ?? {});
  const keys = [view.root, ...Object.keys({ ...(view.model.submodels ?? {}), ...(edited.submodels ?? {}) })].filter((k) => !placeholder(k));
  for (const key of new Set(keys)) {
    const base = level(view.model, key, view.root), ed = level(edited, key, view.root);
    if (!base && ed) {   // a submodel made in the page: its whole block, printed, before the end of the root model
      if (IDENT_RE.test(key)) steps.push(['addModel', { model: view.root, lines: modelLines(ed.model, { key, isRoot: false, subs: edited.submodels ?? {}, notes: [], depth: 0 }) }]);
      else refused.push(say(lang, 'name', { id: key }));
      continue;
    }
    if (base && !ed) { steps.push(['removeModel', { model: key }]); continue; }
    if (!view.sources[key]) { if (!same(base.diagram, ed.diagram)) refused.push(say(lang, 'level', { key })); continue; }
    dataSteps(view, key, base.model, ed.model, steps, structural);
    if (same(base.diagram, ed.diagram)) continue;
    if (structural.length) { refused.push(say(lang, 'structuralMix', { names: structural.join(', ') })); continue; }
    levelSteps(view, key, base, ed, lang, steps, refused, notes);
  }
  // a structural parameter changed (a count of phases, say): the text holds the change, and the diagram is drawn again from it
  return refused.length ? { steps: [], refused, notes, redraw: false } : { steps, refused, notes, redraw: structural.length > 0 };
}

/** True when every level of `view` has the connections of the editor's model (the check that the text now holds the diagram). */
function sameConnections(view, edited) {
  for (const key of [view.root, ...Object.keys(view.model?.submodels ?? {})]) {
    const a = level(view.model, key, view.root), b = level(edited, key, view.root);
    if (!a?.diagram || !b?.diagram || !view.sources[key]) continue;
    try { if (!sameTopology(toNetlist({ ...a.model, diagram: a.diagram, netlist: undefined }, a.reg), toNetlist({ ...b.model, diagram: b.diagram, netlist: undefined }, b.reg))) return false; }
    catch { return false; }
  }
  return true;
}
/**
 * Writes the editor's changes into the document as one transaction (one step of undo), or refuses all of them with the reasons. The text
 * read again must have the connections of the diagram, or nothing is written. `notes` lists what the text does not keep (the position of
 * a symbol the automatic layout draws), for the page to say.
 */
export function applyDiagram(doc, edited, viewRevision, { lang = 'pt-BR' } = {}) {
  const { steps, refused, notes, redraw } = diagramSteps(doc.view, edited, { lang });
  if (refused.length) throw new EvlmEditError('diagram', refused.join('\n'));
  if (!steps.length) return { view: doc.view, steps, notes, redraw: false };
  const clean = steps.map(([op, a]) => [op, Object.fromEntries(Object.entries(a).filter(([k]) => k !== '_new'))]);
  let r;
  try { r = doc.transaction(clean, viewRevision); }
  catch (e) {
    if (e instanceof EvlmEditError) throw e;
    throw new EvlmEditError('diagram', say(lang, 'unwritable', { what: steps.map(([op, a]) => a.id ?? a.name ?? op).join(', '), message: e.message }));
  }
  if (!redraw && !sameConnections(doc.view, edited)) { doc.undo(); throw new EvlmEditError('diagram', say(lang, 'topology')); }
  return { ...r, steps, notes, redraw };
}

/**
 * What a save writes, and the document the page keeps after it (docs/FAST-SIM-TEXT.md, "Salvar"):
 *   - text edited in the Text tab and not applied (`dirtyText`): that text, as typed, even with a syntax error; it becomes the document;
 *   - a document the editor generated and nobody wrote in (`generated`), or no document yet (a .json, a new model): printed again from the
 *     editor's model, so components can be added, removed and reconnected freely;
 *   - a document someone wrote: the diagram's changes go into their own lines (applyDiagram), or the save is refused with the reasons.
 * Returns {text, doc, generated, notes}; throws EvlmEditError when nothing can be written.
 */
export function evlmSaveText({ doc = null, generated = false, dirtyText = null, model, lang = 'pt-BR', create, print }) {
  if (dirtyText !== null && dirtyText !== undefined) {
    const d = doc ?? create(dirtyText);
    if (d.text !== dirtyText) d.setText(dirtyText);
    return { text: dirtyText, doc: d, generated: false, notes: [] };
  }
  if (!doc || generated) {
    const text = print(model);
    if (doc && doc.text === text) return { text, doc, generated: true, notes: [] };
    const d = doc ?? create(text);
    if (d.text !== text) d.setText(text);
    return { text, doc: d, generated: true, notes: [] };
  }
  if (!doc.view.editable) throw new EvlmEditError('syntax', (MESSAGES[lang] ?? MESSAGES.en).stale);
  const r = applyDiagram(doc, model, doc.viewRevision, { lang });
  return { text: doc.text, doc, generated: false, notes: r.notes ?? [], redraw: !!r.redraw };
}

/** Why the current view cannot be simulated (the first error, what the Fast Sim does not run yet, a reserved section), or null. */
export function simulateBlock(view, { lang = 'pt-BR' } = {}) {
  if (!view) return null;
  if (view.canSimulate) return null;
  const p = view.problems ?? {};
  const first = p.syntax?.[0] ?? (p.validation ?? []).find((e) => e.severity === 'error') ?? p.engine?.[0];
  if (first) return first;
  return { code: 'E116', line: 1, col: 1, message: say(lang, 'reserved', { names: (view.ir?.reserved ?? []).join(', ') }) };
}
