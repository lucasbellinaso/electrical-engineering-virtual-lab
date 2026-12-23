/**
 * Drawing of a circuit file as a standalone SVG, without opening its application: FastSim models (.evlm, .json) and Spice circuits
 * (netlist or LTspice .asc). It is the same picture as "Export SVG" of the two applications. Nothing is simulated.
 * @module editor/view/circuit-image
 */
import {createDocument, createRegistry, fromJSON} from '../document.js?v=1.1.183';
import {createCommandStack} from '../commands.js?v=1.1.183';
import {parseBundleDomain} from '../conductors.js?v=1.1.183';
import {FASTSIM_DOMAIN_ID} from '../domains/fastsim.js?v=1.1.183';
import {fastsimSymbolRenderer} from '../domains/fastsim-view.js?v=1.1.183';
import {setScriptPinInfo} from '../domains/fastsim-script-pins.js?v=1.1.183';
import {setSepProfileProvider} from '../regions.js?v=1.1.183';
import {sepProfileProviderFor} from '../sep-profile.js?v=1.1.183';
import {createFastSimRegistry} from '../../fastsim/submodel.js';
import {evlmView} from '../../evlm/fastsim-view.js';
import {ANALOG_DOMAIN_ID, analogDomain} from '../domains/analog.js?v=1.1.183';
import {analogViewAdapter} from '../domains/analog-view.js?v=1.1.183';
import {parseNetlistText} from '../domains/analog-sync.js?v=1.1.183';
import {convertLtspiceAscToNetlist} from '../domains/ltspice-asc.js?v=1.1.183';
import {createEditorView} from './editor-view.js?v=1.1.183';
import {CANVAS_EXPORT_RULES, selfContainedSvg} from './canvas-export.js?v=1.1.183';

const MODEL_FORMAT = 'eevl-fastsim-model';
const TEX_WAIT_MS = 4000;

/** Marks of the wires that carry several conductors, which are drawn thicker. */
function bundleWires(doc) {
  const wires = new Map();
  for (const net of doc.nets()) if (net.kind === 'bundle') {
    const set = parseBundleDomain(net.domain);
    for (const wire of net.wires) wires.set(wire, {'data-bundle': '1', ...(set?.identified ? {'data-conductors': set.set} : {})});
  }
  return (id) => wires.get(id);
}

/** {registry, state, symbolRenderer} of a FastSim model. */
function readFastSim(text, name, lang) {
  let model;
  if (/\.json$/i.test(name)) {
    model = JSON.parse(text);
    if (model?.format !== MODEL_FORMAT) throw new Error(`format must be "${MODEL_FORMAT}"`);
  } else {
    const view = evlmView(text, {lang});
    if (!view.model) { const problem = view.problems.syntax[0]; throw new Error(`${problem.line}: ${problem.message}`); }
    ({model} = view);
  }
  const submodels = model.submodels ?? {};
  // The outline that a component of the model has inside a power system region.
  setSepProfileProvider(sepProfileProviderFor(() => submodels));
  // The names of the pins of a script block come from its function.
  setScriptPinInfo((component) => (component.type === 'script' ? {functions: model.scripts?.functions ?? '', widths: {}} : null));
  const registry = createFastSimRegistry(submodels);
  return {registry, domain: FASTSIM_DOMAIN_ID, state: model.diagram ? fromJSON(model.diagram, registry).state : null, symbolRenderer: fastsimSymbolRenderer};
}

function readSpice(text, name, files) {
  const registry = createRegistry([analogDomain]);
  const symbols = Object.fromEntries(Object.entries(files).filter(([path]) => /\.asy$/i.test(path)));
  const netlist = /\.asc$/i.test(name) ? convertLtspiceAscToNetlist(text, {title: name, symbols}).netlist : text;
  const result = parseNetlistText(netlist, {registry, keepNodeNames: true, files});
  const problem = result.diagnostics.find(({severity}) => severity === 'error');
  if (problem) throw new Error(problem.line ? `${problem.line}: ${problem.message}` : problem.message);
  return {registry, domain: ANALOG_DOMAIN_ID, state: result.state, symbolRenderer: analogViewAdapter.symbolRenderer};
}

/**
 * SVG text of the circuit in a file. Throws an Error with the first problem of the text, or with the code `empty` when there is nothing drawn.
 * `kind`: 'fastsim' or 'spice'. `files`: {path: text}, what `.include` and `.lib` read.
 */
export async function circuitImage(text, {name, kind, lang = 'pt-BR', files = {}}) {
  const {registry, domain, state, symbolRenderer} = kind === 'fastsim' ? readFastSim(text, name, lang) : readSpice(text, name, files);
  if (!state?.components.length) throw Object.assign(new Error('empty'), {code: 'empty'});
  const doc = createDocument({domain, registry});
  const stack = createCommandStack(doc);
  stack.applyState(state, 'open');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true'); host.inert = true;
  Object.assign(host.style, {position: 'fixed', left: '-100000px', top: '0', width: '1000px', height: '700px', visibility: 'hidden'});
  document.body.append(host);
  // The labels are measured with the text of the drawing, whatever the page has.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`${CANVAS_EXPORT_RULES}.eev-comp{font-family:"Segoe UI","Liberation Sans","DejaVu Sans",Arial,Helvetica,sans-serif}`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  // Texts of the interface of the editor are never part of the drawing.
  const view = createEditorView(host, {doc, stack, registry, symbolRenderer, i18n: {t: (key) => key}, wireInfo: bundleWires(doc)});
  try {
    // The formulas of the symbols arrive after the first drawing. One that cannot be typeset stays as plain text.
    const limit = Date.now() + TEX_WAIT_MS;
    do await new Promise((done) => setTimeout(done, 40)); while (view.svg.querySelector('[data-tex-pending]') && Date.now() < limit);
    const svg = await selfContainedSvg(view);
    if (!svg) throw Object.assign(new Error('empty'), {code: 'empty'});
    return svg;
  } finally { 
    view.destroy(); host.remove();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
  }
}
