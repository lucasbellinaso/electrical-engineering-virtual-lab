/**
 * The FastSim editor's changes written back into the .evlm text (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.4).
 *
 *   diagramSteps(view, edited, {lang}) -> {steps, refused}
 *   applyDiagram(doc, edited, viewRevision) -> the result of doc.transaction, or throws EvlmEditError with the reasons
 *
 * `edited` is the model the editor holds now (buildModel() of the page), `view` the view it was drawn from. Every difference becomes an
 * edit of the document (edit.js), on the exact characters of its line: a component moved, rotated or mirrored (its layout line), an
 * argument changed in the inspector (its line, or the line of the for for an instance of an array), a component added, removed, renamed
 * or of another type (its netlist line), a pin reconnected (the net of its line: two nets joined keep the name the text uses elsewhere,
 * a net split gives the part away from its port or ground a new name), a wire, junction or net label of a stored drawing (its line of
 * `wires`), a drawing or note, a submodel made, renamed or deleted (its block), and what the page edits outside the diagram (dataSteps).
 * A difference the text cannot hold faithfully is refused with the reason, and nothing is written: the connections of one instance of an
 * array (they come from the line of the for), a pin list or code of a programmable block, two nets the text names elsewhere (the ground,
 * a port's, a probe's) joined, and the position of a symbol the automatic layout draws. The text is never rebuilt from the model.
 * @module evlm/fastsim-sync
 */
import { tableText } from '../fastsim/signal-file.js?v=1.1.183';
import { EvlmEditError } from './edit.js';
import { toNetlist, portSpecs } from '../fastsim/model.js';
import { STRING_PARAMS, createFastSimRegistry, subKeyOf, subTypeName, renameSubmodel } from '../fastsim/submodel.js';
import { sameTopology } from '../fastsim/text-model.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { FASTSIM_MODEL_TYPES, LABEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { isVisualBlock, groupNetsOf } from '../fastsim/visual-blocks.js?v=1.1.183';
import { componentPorts } from '../editor/document.js?v=1.1.183';
import { groupsOf, hiddenPhysicalPins } from '../editor/port-profile.js?v=1.1.183';
import { workLines } from './work.js';
import { instanceLine, drawingLine, junctionValue, labelValue, blockValue, fileText, literalText, quote, textMap, exprText, modelLines, SIDE_WORD, testedCall, scenarioCall } from './fastsim-print.js';

/** Parameters the view derives from the text (pin lists, code, function name): changed only in the text. */
const DERIVED = new Set(['nin', 'nout', 'inNames', 'outNames', 'parNames', 'fn', 'cSource', 'cWasm', 'cStamp']);
const MESSAGES = {
  'pt-BR': {
    structuralMix: 'Mudar {names} redesenha o diagrama: salve primeiro essa mudança da tabela, e depois as do diagrama.',
    stale: 'O texto tem erro de sintaxe: corrija-o na aba Texto, ou salve o texto como está.',
    reserved: 'O modelo usa seções reservadas que o FastSim ainda não simula: {names}.',
    type: '{id}: o tipo de uma instância de array vem da linha do for; edite-a no texto.',
    derived: '{id}: {name} vem das listas inputs, outputs e parameters ou do código no texto; edite lá.',
    auto: '{id}: este símbolo é desenhado pelo posicionamento automático e a posição dele não fica no texto.',
    junction: 'Um fio que o texto não guarda mudou; edite os fios no texto.',
    merge: 'A ligação em {what} junta {a} e {b}, redes que o texto usa pelo nome (terra, porta ou ponta de prova); para juntá-las, edite o texto (aba Texto).',
    buses: 'Dois barramentos do diagrama dividem um condutor (Separar ligado a Separar), e o texto não tem nome para essa rede; ligue os barramentos por um feixe ou use os pinos convencionais.',
    arrayWire: '{id}: as ligações de uma instância de array vêm da linha do for; edite-as no texto.',
    arrayGroup: '{id}: uma instância de array não muda de grupo sozinha; use group=... na linha do for, no texto.',
    arrayFlag: '{id}: uma instância de array não é desabilitada sozinha; use disabled=true na linha do for, no texto.',
    name: '{id}: o nome de um componente novo tem de ser um nome livre do .evlm (letras, números e _).',
    level: 'O submodelo {key} não está no texto: as mudanças dentro dele não podem ser escritas.',
    topology: 'As ligações escritas no texto não ficaram iguais às do diagrama; nada foi salvo. Edite as ligações na aba Texto.',
    unwritable: '{what}: {message}',
  },
  en: {
    structuralMix: 'Changing {names} redraws the diagram: save that table change first, then the diagram\'s.',
    stale: 'The text has a syntax error: fix it in the Text tab, or save the text as it is.',
    reserved: 'The model uses reserved sections the FastSim does not simulate yet: {names}.',
    type: '{id}: the type of an instance of an array comes from the line of the for; edit it in the text.',
    derived: '{id}: {name} comes from the inputs, outputs and parameters lists or from the code in the text; edit it there.',
    auto: '{id}: this symbol is drawn by the automatic layout and its position is not kept in the text.',
    junction: 'A wire the text does not keep changed; edit the wires in the text.',
    merge: 'The connection at {what} joins {a} and {b}, nets the text uses by name (ground, port or probe); to join them, edit the text (Text tab).',
    buses: 'Two buses of the diagram share one conductor (Split wired to Split), and the text has no name for that net; join the buses with a bundle or use the conventional pins.',
    arrayWire: '{id}: the connections of an array instance come from the line of the for; edit them in the text.',
    arrayGroup: '{id}: an array instance does not change its group on its own; write group=... in the line of the for, in the text.',
    arrayFlag: '{id}: an array instance is not disabled on its own; write disabled=true in the line of the for, in the text.',
    name: '{id}: the name of a new component must be a free .evlm name (letters, digits and _).',
    level: 'Submodel {key} is not in the text: changes inside it cannot be written.',
    topology: 'The connections written in the text did not come out the same as the diagram\'s; nothing was saved. Edit the connections in the Text tab.',
    unwritable: '{what}: {message}',
  },
  es: {
    structuralMix: 'Cambiar {names} redibuja el diagrama: guarde primero ese cambio de la tabla y después los del diagrama.',
    stale: 'El texto tiene un error de sintaxis: corríjalo en la pestaña Texto, o guarde el texto como está.',
    reserved: 'El modelo usa secciones reservadas que el FastSim todavía no simula: {names}.',
    type: '{id}: el tipo de una instancia de array viene de la línea del for; edítela en el texto.',
    derived: '{id}: {name} viene de las listas inputs, outputs y parameters o del código en el texto; edítelo allí.',
    auto: '{id}: este símbolo lo dibuja el posicionamiento automático y su posición no queda en el texto.',
    junction: 'Cambió un cable que el texto no guarda; edite los cables en el texto.',
    merge: 'La conexión en {what} une {a} y {b}, redes que el texto usa por nombre (tierra, puerto o sonda); para unirlas, edite el texto (pestaña Texto).',
    buses: 'Dos barras del diagrama comparten un conductor (Separar conectado a Separar), y el texto no tiene nombre para esa red; una las barras con un haz o use los pines convencionales.',
    arrayWire: '{id}: las conexiones de una instancia de array vienen de la línea del for; edítelas en el texto.',
    arrayGroup: '{id}: una instancia de array no cambia de grupo sola; escriba group=... en la línea del for, en el texto.',
    arrayFlag: '{id}: una instancia de array no se deshabilita sola; escriba disabled=true en la línea del for, en el texto.',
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
function valueText(spec, name, value, was, instance = false) {
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return value === Infinity ? 'inf' : value === -Infinity ? '-inf' : String(value);
  if (name === 'Ts' && String(value) === '-1') return 'inherit';
  const s = String(value);
  if (instance && /^'(?:[^']|'')*'$/s.test(s)) return s;   // the field of a submodel's instance already holds the text in quotes ('npc')
  if (spec?.type === 'enum' || STRING_PARAMS.has(name) || /^'.*'$/s.test(was ?? '') || /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*(?:pu|%)$/i.test(s)) return `'${s.replace(/'/g, "''")}'`;
  return s;
}
/** The level `key` of a model: its diagram and the library of submodels its netlist is read with. */
function level(model, key, root) {
  const m = key === root ? model : model.submodels?.[key];
  return m ? { model: m, diagram: m.diagram, reg: createFastSimRegistry({ ...(model.submodels ?? {}) }) } : null;
}
/** The text's name of one end of a wire of the editor ({componentId, portId} | {junctionId} | {point}), for addWire and setWire. */
function endOf(e, ids, renamed = new Map()) {
  if (e?.point) return { point: e.point };
  if (e?.junctionId !== undefined) return { junction: e.junctionId };
  if (String(e?.componentId).startsWith('PORT_')) return { port: e.componentId.slice(5) };
  return { component: renamed.has(e?.componentId) ? e.componentId : ids[e?.componentId] ?? e?.componentId, pin: e?.portId };
}
const wireKey = (w) => JSON.stringify([w.from, w.to, (w.vertices ?? []).map((p) => [p.x, p.y])]);

const GROUND = new Set(['ground', 'mech_ground', 'thermal_ground']);
/** Ports of the unifilar profile of a component (empty in the conventional one): when they change, its line is written again with the new pins. */
const profilePins = (c) => JSON.stringify(groupsOf(c.type, c.params).map((s) => [s.group, s.neutral?.id ?? null]));
/**
 * Pin -> net of the editor's netlist of one level: `${id}.${pin}` -> net, with the nets of each component. Group ports are kept as pins (`S`), and
 * `groupNets` tells which scalar nets are a conductor of one of their nets (`bus.A` in the text).
 */
function pinNets(level) {
  const nl = toNetlist({ ...level.model, diagram: level.diagram, netlist: undefined }, level.reg, { keepGroups: true }), at = new Map(), comps = new Map();
  for (const c of nl.components) { comps.set(c.id, c); for (const [p, n] of Object.entries(c.ports ?? {})) at.set(`${c.id}.${p}`, String(n)); }
  return { at, comps, groupNets: nl.groupNets ?? new Map(), ambiguous: nl.ambiguous === true };
}

/** Steps that write the editor's changes of one level into the text, and the reasons for what cannot be written. */
function levelSteps(view, key, base, ed, lang, steps, refused, notes) {
  const sources = view.sources[key] ?? {}, ids = view.ids[key] ?? {}, irModel = view.ir?.models?.[key];
  const renamed = new Map();   // editor id now -> editor id in the view (a component the editor renamed)
  const was = (id) => renamed.get(id) ?? id;
  const named = (id) => sources[was(id)] !== undefined;
  const textName = (id) => ids[was(id)] ?? was(id);
  const stored = Object.keys(sources).some((k) => k.startsWith('wire:'));   // the text holds the drawing of its wires
  const isLabel = (c) => LABEL_TYPES.includes(c.type) || isVisualBlock(c);   // drawn by a line of the wires section: a net label, an Agrupar, a Separar, a busbar
  const bc = new Map((base.diagram?.components ?? []).map((c) => [c.id, c])), ec = new Map((ed.diagram?.components ?? []).map((c) => [c.id, c]));
  const isAuto = (c) => !named(c.id) && !isDrawingType(c.type);   // a symbol the automatic layout draws (ground, net label)
  const added = [], removed = [], retyped = [];
  // drawings and notes: their whole line, printed from the editor
  for (const [id, c] of ec) {
    if (!isDrawingType(c.type)) continue;
    const b = bc.get(id), src = sources[`drawing:${id}`];
    if (b && src && same(pos(b), pos(c)) && same(b.params, c.params)) continue;
    const line = drawingLine(c, id, textName), value = line.slice(line.indexOf('=') + 1).trim();
    if (src) steps.push(['setLine', { model: key, key: `drawing:${id}`, value }]);
    else steps.push(['addLine', { model: key, section: 'drawings', line }]);
  }
  for (const [id, c] of bc) if (isDrawingType(c.type) && !ec.has(id) && sources[`drawing:${id}`]) steps.push(['removeLine', { model: key, key: `drawing:${id}` }]);
  // a mark of the instances of an array is in the line of the for: it can be written when all of them have it alike
  const marks = new Map(), mark = (id, name, value) => marks.set(`${name} ${sources[id].span[0]}`, { id, name, value });
  for (const [id, c] of ec) {
    if (isDrawingType(c.type) || (stored && isLabel(c))) continue;   // a net label of a stored drawing is a line of its wires (below)
    const b = bc.get(id);
    if (!b) { if (!(GROUND.has(c.type) && !stored) && !isLabel(c)) added.push(c); continue; }   // a ground or label the layout draws only marks a net
    if (isAuto(b)) { if (!same(pos(b), pos(c))) notes.push(say(lang, 'auto', { id })); continue; }
    const moved = !same(pos(b), pos(c));
    if (moved) steps.push(['move', { id, model: key, ...pos(c) }]);
    if ((b.disabled === true) !== (c.disabled === true)) { if (sources[id]?.index) mark(id, 'disabled', c.disabled === true); else steps.push(['setFlag', { id, model: key, name: 'disabled', on: c.disabled === true }]); }
    if ((b.group ?? '') !== (c.group ?? '')) { if (sources[id]?.index) mark(id, 'group', c.group ?? ''); else steps.push(['setFlag', { id, model: key, name: 'group', on: !!c.group, value: quote(c.group ?? '') }]); }
    // another type (the editor keeps the parameters both types have and maps the pins): the line is written again, with its nets
    if (b.type !== c.type || profilePins(b) !== profilePins(c)) { if (sources[id]?.index) refused.push(say(lang, 'type', { id })); else retyped.push(c); continue; }
    const changed = Object.keys({ ...b.params, ...c.params }).filter((k) => !same(b.params?.[k], c.params?.[k]));
    const desc = FASTSIM_MODEL_TYPES[c.type] ?? null, irc = irModel?.components.find((x) => x.name === textName(id));
    for (const k of changed) {
      if (id.startsWith('PORT_') || DERIVED.has(k) || (k === 'args' && c.type === 'simple_c') || (desc && !desc.params?.[k] && subKeyOf(c.type) === null)) { refused.push(say(lang, 'derived', { id, name: k })); continue; }
      if (c.type === 'from_file' && k === 'fileData' && !c.params[k] && !sources[id]?.index) { steps.push(['setFlag', { id, model: key, name: k, on: false }]); continue; }   // its table went to the files of the model
      steps.push(['setParam', { id, model: key, name: k, value: c.type === 'from_file' && k === 'file' ? fileText(c.params[k]) : valueText(desc?.params?.[k], k, c.params[k], irc?.params?.[k]?.expr, subKeyOf(c.type) !== null) }]);
    }
  }
  for (const { id, name, value } of marks.values()) {
    const all = [...ec.values()].filter((c) => sources[c.id]?.index && sources[c.id].span[0] === sources[id].span[0]);
    if (all.some((c) => (name === 'group' ? c.group ?? '' : c.disabled === true) !== value)) refused.push(say(lang, name === 'group' ? 'arrayGroup' : 'arrayFlag', { id }));
    else steps.push(['setFlag', { id, model: key, name, on: !!value, all: true, ...(name === 'group' ? { value: quote(value) } : {}) }]);
  }
  for (const [id, b] of bc) if (!ec.has(id) && !isDrawingType(b.type) && named(id)) removed.push(id);
  // a component that left with one name and came back with another, the same type, place and parameters: the editor renamed it
  for (const c of [...added]) {
    const old = removed.find((id) => !id.startsWith('PORT_') && !sources[id]?.index && bc.get(id).type === c.type && same(pos(bc.get(id)), pos(c)) && same(bc.get(id).params, c.params));
    if (old === undefined) continue;
    if (!IDENT_RE.test(c.id) || irModel?.components.some((x) => x.name !== textName(old) && (x.name === c.id || x.array === c.id))) { refused.push(say(lang, 'name', { id: c.id })); continue; }
    renamed.set(c.id, old);
    added.splice(added.indexOf(c), 1); removed.splice(removed.indexOf(old), 1);
    steps.unshift(['rename', { id: old, model: key, name: c.id }]);   // first: the steps after it name the component by its new name
  }
  if (refused.length) return;

  // connections: each net of the editor is a net of the text (its name comes from the pins the text already has), or a new net
  let topoChanged, E;
  try {
    // a renamed component is compared under the name it had: a rename alone changes no connection
    const edNl = toNetlist({ ...ed.model, diagram: ed.diagram, netlist: undefined }, ed.reg);
    if (renamed.size) edNl.components = edNl.components.map((c) => ({ ...c, id: was(c.id) }));
    topoChanged = added.length || removed.length || retyped.length || !sameTopology(toNetlist({ ...base.model, diagram: base.diagram, netlist: undefined }, base.reg), edNl);
    if (topoChanged) E = pinNets(ed);
  } catch (e) { refused.push(String(e?.message ?? e)); return; }
  if (topoChanged && E.ambiguous) { refused.push(say(lang, 'buses')); return; }
  if (topoChanged) {
    // the scalar net of a conductor is named after its bus (`bus.A`), never by its pins: on the editor's side, the nets of `groupNets`; on the
    // text's, the names below. `held`: such a net where the text has another name for it that it uses elsewhere (a ground, a port, a probe).
    const buses = groupNetsOf([...bc.values()].map((c) => ({ type: c.type, params: c.params, ports: Object.fromEntries(Object.entries(irModel?.components.find((x) => x.name === textName(c.id))?.pins ?? {}).map(([p, x]) => [p, x.net])) })));
    const isConductor = (t) => { const dot = String(t).lastIndexOf('.'); return dot > 0 && buses.has(t.slice(0, dot)) && buses.get(t.slice(0, dot)).includes(t.slice(dot + 1)); };
    const held = [];
    const grounded = new Set(), textNet = new Map(), used = new Set(Object.keys(irModel?.nets ?? {})), fixed = new Map(), joins = [];
    // nets the text names elsewhere than in pins: the ground, a port's net, a probe's net. Two of them cannot become one net here.
    fixed.set('gnd', 'gnd');
    for (const p of irModel?.ports ?? []) if (p.net) fixed.set(p.net, p.name);
    for (const p of irModel?.probes ?? []) if (p.net && !fixed.has(p.net)) fixed.set(p.net, p.name);
    const parent = new Map(), find = (x) => { while (parent.has(x)) x = parent.get(x); return x; };
    const anchors = new Map();   // text net -> the editor nets that hold its port or a ground
    const claim = (enet, tnet, what, anchor = false) => {
      if (E.groupNets.has(enet)) { if (fixed.has(tnet)) held.push([enet, tnet, what]); return; }
      if (isConductor(tnet) && !fixed.has(tnet)) return;   // it left the bus: a new net
      if (anchor) anchors.set(tnet, new Set([...(anchors.get(tnet) ?? []), enet]));
      if (!textNet.has(enet)) { textNet.set(enet, tnet); return; }
      const a = find(textNet.get(enet)), b = find(tnet);
      if (a !== b) { joins.push([a, b, what]); parent.set(b, a); }
    };
    const retypedIds = new Set(retyped.map((c) => c.id));
    // a port a submodel's instance does not have with the values it has now (`when=`): its pin leaves the line, and holds no net
    const has = (reg, c, pin) => { try { return componentPorts(reg, c).some((p) => p.id === pin); } catch { return true; } };
    const absent = (id, pin) => { const c = ec.get(id) ?? ec.get([...renamed].find(([, old]) => old === id)?.[0]); return !!c && subKeyOf(c.type) !== null && !has(ed.reg, c, pin); };
    const left = [];
    for (const c of E.comps.values()) {
      if (GROUND.has(c.type)) { for (const n of Object.values(c.ports ?? {})) { grounded.add(String(n)); claim(String(n), 'gnd', c.id, true); } continue; }
      if (!named(c.id) || retypedIds.has(c.id)) continue;
      if (c.type === 'port' || c.id.startsWith('PORT_')) {
        const port = irModel?.ports.find((p) => `PORT_${p.name}` === c.id);
        for (const n of Object.values(c.ports ?? {})) if (port) claim(String(n), port.net, c.id, true);
        continue;
      }
      const irc = irModel?.components.find((x) => x.name === textName(c.id));
      for (const [pin, x] of Object.entries(irc?.pins ?? {})) {
        if (absent(c.id, pin)) { if (bc.has(was(c.id)) && has(base.reg, bc.get(was(c.id)), pin)) left.push([c.id, pin]); continue; }
        // a pin the editor leaves unconnected is a net of its own
        let n = c.ports?.[pin];
        if (n === undefined) { n = `~${c.id}.${pin}`; E.at.set(`${c.id}.${pin}`, n); }
        claim(String(n), x.net, `${c.id}.${pin}`);
      }
    }
    // text nets the diagram joined: one name stays (the ground's, a port's or a probe's; else the one with the most pins), the pins of the
    // others take it
    const groups = new Map();
    for (const t of new Set([...parent.keys(), ...parent.values()])) groups.set(find(t), [...(groups.get(find(t)) ?? []), t]);
    const survivor = new Map();
    for (const [, names] of groups) {
      const all = [...new Set(names)], kept = all.filter((t) => fixed.has(t));
      if (kept.length > 1) {
        const [a, b] = kept, what = joins.find(([x, y]) => all.includes(x) && all.includes(y))?.[2] ?? '';
        refused.push(say(lang, 'merge', { a, b, what }));
        continue;
      }
      const size = (t) => irModel?.nets?.[t]?.endpoints?.length ?? 0;
      const s = kept[0] ?? [...all].sort((x, y) => size(y) - size(x) || (x < y ? -1 : 1))[0];
      for (const t of all) survivor.set(t, s);
      for (const t of all) if (anchors.has(t) && t !== s) anchors.set(s, new Set([...(anchors.get(s) ?? []), ...anchors.get(t)]));
    }
    if (refused.length) return;
    for (const [enet, t] of textNet) textNet.set(enet, survivor.get(find(t)) ?? t);
    // a text net split over two editor nets: the part with its port or ground, else the larger one, keeps the name; the others get new nets
    const parts = new Map();
    for (const [enet, tnet] of textNet) parts.set(tnet, [...(parts.get(tnet) ?? []), enet]);
    let k = 1;
    const fresh = () => { while (used.has(`n${k}`)) k++; used.add(`n${k}`); return `n${k}`; };
    for (const [tnet, enets] of parts) {
      if (enets.length < 2) continue;
      const size = (e) => [...E.at.values()].filter((x) => x === e).length;
      const anchored = enets.filter((e) => anchors.get(tnet)?.has(e));
      // every ground symbol is the same reference net: only the pins no ground reaches leave gnd
      const others = tnet === 'gnd' && enets.some((e) => grounded.has(e)) ? enets.filter((e) => !grounded.has(e))
        : anchored.length ? enets.filter((e) => !anchored.includes(e)) : [...enets].sort((a, b) => size(b) - size(a)).slice(1);
      for (const e of others) textNet.set(e, fresh());
    }
    // the conductors take the name of their bus
    for (const [enet, { net, cond }] of E.groupNets) {
      if (!textNet.has(net)) textNet.set(net, fresh());
      textNet.set(enet, `${textNet.get(net)}.${cond}`);
    }
    for (const [enet, tnet, what] of held) if (textNet.get(enet) !== tnet) refused.push(say(lang, 'merge', { a: tnet, b: textNet.get(enet), what }));
    if (refused.length) return;
    // every pin of the text whose net is not the one it now has gets it
    for (const c of E.comps.values()) {
      if (!named(c.id) || retypedIds.has(c.id) || c.type === 'port' || c.id.startsWith('PORT_') || GROUND.has(c.type)) continue;
      const irc = irModel?.components.find((x) => x.name === textName(c.id));
      for (const [pin, x] of Object.entries(irc?.pins ?? {})) {
        const n = E.at.get(`${c.id}.${pin}`);
        if (isConductor(x.net) && !fixed.has(x.net) && !textNet.has(n)) textNet.set(n, fresh());
        const t = textNet.get(n);
        if (t === undefined || t === x.net) continue;
        if (sources[was(c.id)]?.index) { refused.push(say(lang, 'arrayWire', { id: c.id })); break; }
        steps.push(['setPin', { id: c.id, model: key, pin, net: t }]);
      }
      // a port of a submodel that the line does not name (it came with another choice, or was left open) and is now wired
      if (subKeyOf(c.type) !== null) for (const [pin, net] of Object.entries(c.ports ?? {})) {
        const n = String(net);
        if (!irc || Object.hasOwn(irc.pins ?? {}, pin) || ![...E.at].some(([at, x]) => x === n && at !== `${c.id}.${pin}`)) continue;
        if (sources[was(c.id)]?.index) { refused.push(say(lang, 'arrayWire', { id: c.id })); break; }
        if (!textNet.has(n)) textNet.set(n, fresh());
        steps.push(['setPin', { id: c.id, model: key, pin, net: textNet.get(n) }]);
      }
    }
    for (const [id, pin] of left) { if (sources[was(id)]?.index) refused.push(say(lang, 'arrayWire', { id })); else steps.push(['setFlag', { id, model: key, name: pin, on: false }]); }
    for (const id of removed) steps.push(['remove', { id, model: key }]);
    /** The line with the submodel's name as the text writes it (a name used in two models has its own key in the editor: `boost_celula`). */
    const asWritten = (line) => line.replace(/^(\s*[^=]+=\s*)([A-Za-z_]\w*)(?=\()/, (all, head, type) => (view.ir?.models?.[type]?.sourceName ? head + view.ir.models[type].sourceName : all));
    /** The nets of the pins of a component the line is written for (an unconnected pin gets a net of its own). */
    const portsOf = (c) => {
      const ports = {}, wired = E.comps.get(c.id)?.ports ?? {};
      let pins = Object.keys(wired);
      try { const hidden = new Set(hiddenPhysicalPins(c.type, c.params)), group = groupsOf(c.type, c.params).flatMap((s) => [s.group, ...(s.neutral ? [s.neutral.id] : [])]); pins = [...new Set([...group, ...portSpecs(c.type, c.params ?? {}).map((x) => x.id).filter((p) => !hidden.has(p)), ...pins])]; } catch { /* a submodel: the pins it has */ }
      for (const pin of pins) {
        const n = wired[pin] === undefined ? `~${c.id}.${pin}` : String(wired[pin]);
        if (!textNet.has(n)) textNet.set(n, fresh());
        ports[pin] = textNet.get(n);
      }
      return Object.values(ports).some((n) => /\(/.test(n)) ? null : ports;
    };
    for (const c of retyped) {
      const ports = portsOf(c);
      if (!ports) { refused.push(say(lang, 'arrayWire', { id: c.id })); continue; }
      const line = asWritten(instanceLine({ ...c, ports }, textName(c.id), base.model.submodels ?? {}, []));
      steps.push(['setLine', { model: key, key: c.id, value: line.slice(line.indexOf('=') + 1).trim() }]);
    }
    for (const c of added) {
      const name = textName(c.id);
      if (!IDENT_RE.test(name) || irModel?.components.some((x) => x.name === name || x.array === name)) { refused.push(say(lang, 'name', { id: c.id })); continue; }
      const ports = portsOf(c);
      if (!ports) { refused.push(say(lang, 'arrayWire', { id: c.id })); continue; }
      steps.push(['addLine', { model: key, section: 'netlist', line: asWritten(instanceLine({ ...c, ports }, name, base.model.submodels ?? {}, [])) }]);
      steps.push(['move', { id: c.id, model: key, ...pos(c), _new: name }]);
    }
    if (refused.length) return;
  }
  // in a level the text does not place, the first move or new component fixes every component where the editor shows it, so the text
  // read again draws the same (new layout lines; the lines already written stay as they are)
  if (steps.some(([op, a]) => op === 'move' && a.model === key)) {
    const placed = new Set(steps.filter(([op, a]) => op === 'move' && a.model === key).map(([, a]) => a.id));
    for (const [id, c] of ec) if (named(id) && !sources[`layout:${was(id)}`] && !placed.has(id) && !isDrawingType(c.type)) steps.push(['move', { id, model: key, ...pos(c) }]);
  }
  if (!stored) return;   // the text has no wires: they are drawn again by the automatic layout
  // junctions and net labels: one line each in the wires section
  const wireNames = new Set(Object.keys(sources).filter((k) => k.startsWith('wire:')).map((k) => k.slice(5)));
  const taken = new Set([...wireNames, ...(irModel?.components ?? []).flatMap((x) => [x.name, x.array]).filter(Boolean)]);
  const put = (id, value) => {
    if (sources[`wire:${id}`]) steps.push(['setLine', { model: key, key: `wire:${id}`, value }]);
    else if (IDENT_RE.test(id) && !taken.has(id)) { taken.add(id); steps.push(['addLine', { model: key, section: 'wires', line: `${id} = ${value}` }]); }
    else refused.push(say(lang, 'name', { id }));
  };
  const drop = (id) => { if (sources[`wire:${id}`]) steps.push(['removeLine', { model: key, key: `wire:${id}` }]); };
  const bj = new Map((base.diagram.junctions ?? []).map((j) => [j.id, j])), ej = new Map((ed.diagram.junctions ?? []).map((j) => [j.id, j]));
  for (const [id, j] of ej) if (!bj.has(id) || !same(bj.get(id).position, j.position)) put(id, junctionValue(j));
  for (const id of bj.keys()) if (!ej.has(id)) drop(id);
  const bl = [...bc.values()].filter(isLabel), el = [...ec.values()].filter(isLabel), elIds = new Set(el.map((c) => c.id));
  for (const c of el) { const b = bc.get(c.id); if (!b || !same(pos(b), pos(c)) || b.type !== c.type || (isVisualBlock(c) ? !same(b.params, c.params) : (b.params?.name ?? '') !== (c.params?.name ?? ''))) put(c.id, isVisualBlock(c) ? blockValue(c) : labelValue(c)); }
  for (const b of bl) if (!ec.has(b.id)) drop(b.id);
  if (refused.length) return;
  const bw = new Map((base.diagram.wires ?? []).map((w) => [w.id, w])), ew = new Map((ed.diagram.wires ?? []).map((w) => [w.id, w]));
  const call = (w) => ({ from: endOf(w.from, ids, renamed), to: endOf(w.to, ids, renamed), via: (w.vertices ?? []).map((p) => ({ x: p.x, y: p.y })) });
  const ends = (w) => [w.from, w.to].every((e) => !e?.componentId || named(e.componentId) || elIds.has(e.componentId) || ec.get(e.componentId) && added.includes(ec.get(e.componentId)));
  // the wires of a component taken out go with its line (remove): one the diagram keeps, ending elsewhere now, is written again
  const gone = (w) => [w.from, w.to].some((x) => x?.componentId !== undefined && removed.includes(x.componentId));
  for (const [id, w] of bw) {
    const e = ew.get(id);
    if (gone(w)) { if (e && ends(e)) steps.push(['addWire', { model: key, name: id, ...call(e) }]); continue; }
    if (e && wireKey(e) === wireKey(w)) continue;
    if (!sources[`wire:${id}`]) {
      // a wire the layout draws: only the new name of a renamed component at its ends may change
      const back = (x) => (x?.componentId !== undefined ? { ...x, componentId: was(x.componentId) } : x);
      if (e && wireKey({ ...e, from: back(e.from), to: back(e.to) }) === wireKey(w)) continue;
      refused.push(say(lang, 'junction')); return;
    }
    steps.push(e && ends(e) ? ['setWire', { model: key, name: id, ...call(e) }] : ['removeWire', { model: key, name: id }]);
  }
  for (const [id, w] of ew) if (!bw.has(id) && ends(w)) steps.push(sources[`wire:${id}`] ? ['setWire', { model: key, name: id, ...call(w) }] : ['addWire', { model: key, ...call(w) }]);   // written, and left out of the view with the port it ends at (`when=`)
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const valueOf = (p) => (isObj(p) && 'value' in p ? p.value : p);
const oneLine = (t) => String(t).replace(/\s*\n\s*/g, ' ');
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** The choices of a parameter: texts in quotes, the ones of a number as they are. */
const choicesText = (p) => `[${p.choices.map((c) => (typeof valueOf(p) === 'string' && /^'/.test(valueOf(p)) ? quote(c) : c)).join(', ')}]`;
/** A run setting as the text writes it (the printer's form). */
const simValue = (v) => (typeof v === 'string' ? (IDENT_RE.test(v) ? v : quote(v)) : literalText(v));

/**
 * Steps that write what the page edits outside the diagram, for one level: the parameters table (value, unit, description; rows added
 * and taken out), constants, states, probes, the scripts (```evls init, functions, post), the run settings, the title and description,
 * and the external symbol of a submodel (its size, label and drawings, and the side and order of each pin). Each change goes to its own line or argument.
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
    (k, p) => `${k} = param(${[literalText(valueOf(p)), ...(p?.unit ? [`unit=${quote(p.unit)}`] : []), ...(p?.description ? [`label=${quote(oneLine(p.description))}`] : []), ...(p?.choices?.length ? [`choices=${choicesText(p)}`] : []), ...(p?.open === true ? ['open=true'] : [])].join(', ')})`,
    (b, p, k) => {
      const args = {}, drop = [];
      if (JSON.stringify(valueOf(b)) !== JSON.stringify(valueOf(p))) {
        args['0'] = literalText(valueOf(p));
        // the topology follows a structural parameter and the one that chooses the `case` of `variants`: the diagram is drawn again
        const ir = view.ir?.models?.[key];
        if (ir?.parameters?.[k]?.structural || Object.hasOwn(ir?.variants ?? {}, k)) structural.push(k);
      }
      if ((b?.unit ?? '') !== (p?.unit ?? '')) { if (p?.unit) args.unit = quote(p.unit); else drop.push('unit'); }
      if ((b?.description ?? '') !== (p?.description ?? '')) { if (p?.description) args.label = quote(oneLine(p.description)); else drop.push('label'); }
      if (JSON.stringify(b?.choices ?? []) !== JSON.stringify(p?.choices ?? [])) { if (p?.choices?.length) args.choices = choicesText(p); else drop.push('choices'); }
      if ((b?.open === true) !== (p?.open === true)) { if (p.open) args.open = 'true'; else drop.push('open'); }   // released to the reader of a protected model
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
  if (key === view.root) for (const f of new Set([...Object.keys(base.files ?? {}), ...Object.keys(ed.files ?? {})])) {
    if (base.files?.[f] !== ed.files?.[f]) steps.push(['setFence', { model: key, lang: 'csv', file: f, code: tableText(ed.files?.[f]) }]);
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
  if (key === view.root) {
    const of = (m) => new Map((m.scenarios ?? []).map((s) => [s.name, scenarioCall(s)])), bs = of(base), es = of(ed);
    for (const n of bs.keys()) if (!es.has(n)) steps.push(['removeStatement', { model: key, section: 'scenarios', name: n }]);
    for (const [n, call] of es) {
      if (!bs.has(n)) steps.push(['addLine', { model: key, section: 'scenarios', line: `${n} = ${call}` }]);
      else if (bs.get(n) !== call) steps.push(['setStatement', { model: key, section: 'scenarios', name: n, value: call }]);
    }
  }
  const had = workLines(base.work);
  for (const [f, text] of Object.entries(workLines(ed.work))) if (text !== had[f]) steps.push(['setTop', { model: key, name: f, value: text }]);
  const tested = testedCall(ed.tested);
  if (tested && tested !== testedCall(base.tested)) steps.push(['setTop', { model: key, name: 'tested', value: tested }]);
  const bx = base.external ?? {}, ex = ed.external ?? {};
  const irNames = new Map((view.ir?.models?.[key]?.external ?? []).map((e) => [e.name, e.type])), bs = bx.symbol ?? {}, es = ex.symbol ?? {};
  const box = Object.fromEntries(['width', 'height', 'label'].filter((k) => es[k]).map((k) => [k, k === 'label' ? quote(es.label) : literalText(es[k])]));
  const changed = ['width', 'height', 'label'].filter((k) => (bs[k] ?? '') !== (es[k] ?? ''));
  if (changed.length) {
    const args = Object.fromEntries(changed.filter((k) => k in box).map((k) => [k, box[k]]));
    if (irNames.has('symbol')) steps.push(['setStatementArgs', { model: key, section: 'external', name: 'symbol', args, drop: changed.filter((k) => !(k in box)) }]);
    else steps.push(['addLine', { model: key, section: 'external', line: `symbol = box(${Object.entries(box).map(([k, v]) => `${k}=${v}`).join(', ')})` }]);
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
  // the drawings of the symbol: each in its own line; the order of the lines is the order they are drawn in, so another order writes them all again
  const bd = bs.drawings ?? [], ed2 = es.drawings ?? [];
  if (JSON.stringify(bd) !== JSON.stringify(ed2)) {
    const was = new Map(bd.map((d) => [d.id, d])), now = new Set(ed2.map((d) => d.id)), valueOfLine = (d) => { const l = drawingLine(d, d.id, undefined, { symbol: true }); return l.slice(l.indexOf('=') + 1).trim(); };
    const kept = bd.filter((d) => now.has(d.id)).map((d) => d.id), inPlace = kept.every((id, i) => ed2[i]?.id === id);
    for (const d of bd) if (irNames.has(d.id) && !(inPlace && now.has(d.id))) steps.push(['removeStatement', { model: key, section: 'external', name: d.id }]);
    for (const d of ed2) {
      if (!inPlace || !was.has(d.id)) steps.push(['addLine', { model: key, section: 'external', line: `${d.id} = ${valueOfLine(d)}` }]);
      else if (JSON.stringify(was.get(d.id)) !== JSON.stringify(d)) steps.push(['setStatement', { model: key, section: 'external', name: d.id, value: valueOfLine(d) }]);
    }
  }
}

/** The edits that write the editor's model `edited` into the text of `view`, and the reasons for what cannot be written (nothing then). */
export function diagramSteps(view, edited, { lang = 'pt-BR' } = {}) {
  const steps = [], refused = [], notes = [], structural = [];
  if (!view?.model) return { steps, refused, notes, redraw: false };
  const placeholder = (k) => k in (view.placeholders ?? {});
  // a submodel the page renamed (its instances changed from one name to the other): its model line and the lines of its instances; the
  // rest is compared under the new name, so what the text writes inside it stays as written
  let model = view.model;
  const subs0 = Object.keys(view.model.submodels ?? {}), subs1 = Object.keys(edited.submodels ?? {});
  const instances = (m, k) => [[view.root, m], ...Object.entries(m.submodels ?? {})].flatMap(([lk, x]) => (lk === k ? [] : (x.diagram?.components ?? []).filter((c) => c.type === subTypeName(k)).map((c) => `${lk === k ? '' : lk}/${c.id}`))).sort();
  for (const from of subs0.filter((k) => !subs1.includes(k) && !placeholder(k) && view.sources[k])) {
    const was = instances(view.model, from);
    const to = subs1.filter((k) => !subs0.includes(k)).find((k) => (was.length ? same(instances(edited, k), was.map((x) => (x.startsWith(`${from}/`) ? `${k}/${x.slice(from.length + 1)}` : x)))
      : same((edited.submodels[k].diagram?.components ?? []).map((c) => c.id).sort(), (view.model.submodels[from].diagram?.components ?? []).map((c) => c.id).sort())));
    if (to === undefined) continue;
    if (!IDENT_RE.test(to)) { refused.push(say(lang, 'name', { id: to })); continue; }
    steps.push(['renameModel', { from, to }]);
    model = renameSubmodel(structuredClone(model), from, to);
    const alias = (o) => { const x = { ...o, [to]: o[from] }; delete x[from]; return x; };
    view = { ...view, model, sources: alias(view.sources), ids: alias(view.ids), ir: { ...view.ir, models: alias(view.ir.models) } };
    if (view.ir.models[to]?.sourceName) { const { sourceName, ...rest } = view.ir.models[to]; void sourceName; view.ir.models[to] = rest; }   // the text now writes `to`
  }
  const keys = [view.root, ...Object.keys({ ...(view.model.submodels ?? {}), ...(edited.submodels ?? {}) })].filter((k) => !placeholder(k));
  for (const key of new Set(keys)) {
    const base = level(view.model, key, view.root), ed = level(edited, key, view.root);
    if (!base && ed) {   // a submodel made in the page: its whole block, printed, before the end of the root model
      if (IDENT_RE.test(key)) steps.push(['addModel', { model: view.root, lines: modelLines(ed.model, { key, isRoot: false, subs: edited.submodels ?? {}, notes: [], depth: 0 }) }]);
      else refused.push(say(lang, 'name', { id: key }));
      continue;
    }
    if (base && !ed) { steps.push(['removeModel', { model: key, optional: true }]); continue; }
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
    // a port that the values in the text leave out (`when=`) and the editor, in doubt, still shows: its wire is kept, in the diagram and in the text, and joins nothing
    const ir = new Map((view.ir?.models?.[key]?.components ?? []).map((c) => [c.name, c])), ids = view.ids?.[key] ?? {};
    const live = (nl) => ({ ...nl, components: nl.components.map((c) => {
      const when = view.model.submodels?.[subKeyOf(c.type)]?.portWhen, pins = ir.get(ids[c.id] ?? c.id)?.pins;
      return !when || !pins ? c : { ...c, ports: Object.fromEntries(Object.entries(c.ports ?? {}).map(([p, n]) => [p, when[p] && !Object.hasOwn(pins, p) ? `~${c.id}.${p}` : n])) };
    }) });
    try { if (!sameTopology(live(toNetlist({ ...a.model, diagram: a.diagram, netlist: undefined }, a.reg)), live(toNetlist({ ...b.model, diagram: b.diagram, netlist: undefined }, b.reg)))) return false; }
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
  // the text read again must have the connections of the diagram: checked on the new view before it is kept, so a refused save leaves
  // the document, its revisions and its undo and redo as they were
  const accept = (v) => { if (!redraw && !sameConnections(v, edited)) throw new EvlmEditError('diagram', say(lang, 'topology')); };
  let r;
  try { r = doc.transaction(clean, viewRevision, { accept }); }
  catch (e) {
    if (e instanceof EvlmEditError) throw e;
    throw new EvlmEditError('diagram', say(lang, 'unwritable', { what: steps.map(([op, a]) => a.id ?? a.name ?? op).join(', '), message: e.message }));
  }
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

/** Why the current view cannot be simulated (the first error, what the FastSim does not run yet, a reserved section), or null. */
export function simulateBlock(view, { lang = 'pt-BR' } = {}) {
  if (!view) return null;
  if (view.canSimulate) return null;
  const p = view.problems ?? {};
  const first = p.syntax?.[0] ?? (p.validation ?? []).find((e) => e.severity === 'error') ?? p.engine?.[0];
  if (first) return first;
  return { code: 'E116', line: 1, col: 1, message: say(lang, 'reserved', { names: (view.ir?.reserved ?? []).join(', ') }) };
}
