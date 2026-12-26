/**
 * Built-in calls of the .evlm language (docs/evlm/README.md): what each section accepts, with the named arguments of each call.
 * Components come from the catalog (catalog.js); this table is the language itself and is written by hand, next to the reference.
 * `pos` is the number of positional arguments the call takes ([min, max]); `kw` the named arguments, or null when any name is accepted
 * (drawings keep their style arguments open).
 * @module evlm/language
 */

const PLACE = ['x', 'y', 'rot', 'mirror'];
const DRAW = null;   // drawings: free style arguments (color, size, strokeStyle, ...)
const CHECK_TIME = ['after', 'before', 'label', 'scenario'];   // `scenario`: the check only counts in that scenario, or in those

/** Calls accepted in each section. */
export const SECTION_CALLS = Object.freeze({
  ports: {
    input: { pos: [0, 0], kw: ['size', 'unit', 'label', 'type', 'when', 'net'], role: 'in' },
    output: { pos: [0, 0], kw: ['size', 'unit', 'label', 'type', 'when', 'net', 'initial'], role: 'out' },
    electrical: { pos: [0, 0], kw: ['size', 'conductors', 'net', 'unit', 'label', 'when'], role: 'e' },   // `conductors`: grouped port with named conductors (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md 5.5)
    mechanical: { pos: [0, 0], kw: ['net', 'unit', 'label', 'when'], role: 'm' },
    thermal: { pos: [0, 0], kw: ['net', 'unit', 'label', 'when'], role: 'th' },
    phasor: { pos: [0, 0], kw: ['size', 'representation', 'V_base', 'net', 'unit', 'label', 'when'], role: 'ph' },   // phasor domain (docs/evlm/FASORIAL.md)
    enable: { pos: [0, 0], kw: ['outputs', 'states', 'label'], role: 'enable' },
    trigger: { pos: [0, 0], kw: ['edge', 'runAtStart', 'label'], role: 'trigger' },
  },
  constants: { const: { pos: [1, 1], kw: ['unit', 'label'] } },
  parameters: { param: { pos: [1, 1], kw: ['unit', 'label', 'min', 'max', 'choices', 'labels', 'role', 'group', 'when', 'structural', 'interface', 'open'] } },
  requirements: { require: { pos: [1, 1], kw: ['message'] } },
  states: { state: { pos: [1, 1], kw: [] } },
  scenarios: { scenario: { pos: [0, 0], kw: ['label', 'values', 'tStop', 'dt', 'decimation', 'disabled', 'save', 'shows'] } },   // sets of values of the root parameters (docs/FAST-SIM.md, "Cenários"): `values={G: 50, ctrl: 'pi'}`
  probes: { probe: { pos: [0, 0], kw: ['net', 'vars', 'label'] } },
  files: { remote: { pos: [1, 1], kw: ['name', 'auth', 'sha256', 'commit'] } },
  checks: {
    steady: { pos: [1, 1], kw: ['min', 'max', ...CHECK_TIME] },
    settle: { pos: [1, 1], kw: ['within', 'target', 'before', 'label', 'scenario'] },
    peak: { pos: [1, 1], kw: ['min', 'max', ...CHECK_TIME] },
    rms: { pos: [1, 1], kw: ['target', 'tol', 'min', 'max', ...CHECK_TIME] },
    mean: { pos: [1, 1], kw: ['target', 'tol', 'min', 'max', ...CHECK_TIME] },
    overshoot: { pos: [1, 1], kw: ['max', 'after', 'label', 'scenario'] },
    match: { pos: [1, 1], kw: ['reference', 'column', 'abs', 'rel', ...CHECK_TIME] },   // against a table of the model (```csv file=name)
    expect: { pos: [1, 1], kw: CHECK_TIME, expression: true },
  },
  external: {
    box: { pos: [0, 0], kw: ['width', 'height', 'label'] },
    pin: { pos: [0, 0], kw: ['side', 'order', 'x', 'y'] },
    sep_profile: { pos: [0, 0], kw: ['analyses', 'representations'] },
    pen: { pos: [0, 0], kw: DRAW }, highlight: { pos: [0, 0], kw: DRAW }, line: { pos: [0, 0], kw: DRAW }, arrow: { pos: [0, 0], kw: DRAW },
    circle: { pos: [0, 0], kw: DRAW }, image: { pos: [0, 0], kw: DRAW }, note: { pos: [0, 0], kw: DRAW },
    glyph: { pos: [1, 1], kw: ['x', 'y', 'rot', 'mirror', 'color', 'when', 'view'] },   // the symbol of a component of the catalog, drawn inside the block's
  },
  layout: { place: { pos: [0, 0], kw: PLACE } },
  wires: {
    wire: { pos: [2, 2], kw: ['via'] },
    junction: { pos: [0, 0], kw: ['x', 'y'] },
    net_label: { pos: [1, 1], kw: PLACE },
    // drawing-only blocks of the unifilar profile: Agrupar, Separar and the busbar (the netlist names the conductors: `S=bus`, `p=bus.A`)
    mux: { pos: [0, 0], kw: ['n', 'as', 'lines', 'conductors', ...PLACE] },
    demux: { pos: [0, 0], kw: ['n', 'as', 'lines', 'conductors', ...PLACE] },
    busbar: { pos: [0, 0], kw: ['conductors', 'taps', 'pitch', ...PLACE] },
    phase_order: { pos: [0, 0], kw: ['order', ...PLACE] },
    phase_select: { pos: [0, 0], kw: ['phase', ...PLACE] },
  },
  drawings: {
    ...Object.fromEntries(['pen', 'highlight', 'line', 'arrow', 'box', 'circle', 'image', 'note'].map((k) => [k, { pos: [0, 0], kw: DRAW }])),
    // Região SEP (docs/SEP-REGION-CANVAS.md): retângulo, configurações da região e membros por nome; só gráfico, sem efeito nos motores
    sep_region: { pos: [0, 0], kw: [...PLACE, 'width', 'height', 'label', 'mode', 'drawing', 'representation', 'analysis', 'flow_method', 'flow_tolerance', 'flow_iterations', 'rms_method', 'rms_sync_model', 'rms_step', 'rms_t_stop', 'rms_relays', 'rms_oltcs', 'rms_inverters', 'rms_control_dt', 'rms_reference', 'rms_angle_ref', 'rms_svcs', 'rms_load_kpf', 'rms_load_kqf', 'rms_load_freq_loads', 'f_nom', 'S_base', 'V_base', 'unit_power',
      'unit_voltage', 'unit_impedance', 'init', 'show_flow', 'show_flow_buses', 'show_flow_branches', 'show_voltage_colors', 'collapsed', 'members', 'extra', 'phases', 'anchor', 'bases', 'base_decisions', 'conversions'] },
  },
});

/** Lines of a model outside the sections: `title = text(...)`, `simulation = transient(...)`, `alias = library('file.evlm')`. */
export const MODEL_LINES = Object.freeze({
  title: { text: { pos: [0, 1], kw: ['pt_BR', 'en', 'es'] } },
  description: { text: { pos: [0, 1], kw: ['pt_BR', 'en', 'es'] } },
  references: { works: { pos: [1, 10], kw: [] } },   // os trabalhos a citar por quem usa o modelo (docs/EVLIB.md): citações completas, só informação
  provenance: { source: { pos: [0, 0], kw: ['library', 'title', 'version', 'component', 'sha256', 'authors', 'license'] } },   // de que biblioteca o modelo foi copiado (docs/EVLIB.md)
  tested: { eevl: { pos: [0, 0], kw: ['version', 'date'] } },   // a versão do EEVL e o dia em que o autor simulou o modelo: só informação
  simulation: { transient: { pos: [0, 0], kw: ['tStop', 'tStart', 'dt', 'decimation', 'recordInterval', 'mechDecimation', 'thermalDecimation', 'maxSwitchIter',
    'cacheLimit', 'switchingEvents', 'autoDecimation', 'eventQuant', 'eventCacheLimit', 'integration', 'diodeLocalization', 'physicalCoupling', 'autoEventQuant', 'steadyStart', 'open'] } },   // `open=true`: the reader of a protected model may change it
  system: { power_system: { pos: [0, 0], kw: ['f_nom', 'S_base', 'frame', 'angle_ref'] } },   // settings of the phasor domain (docs/evlm/FASORIAL.md)
  analysis: {
    op: { pos: [0, 0], kw: [] },
    dc: { pos: [0, 0], kw: null },
    ac: { pos: [0, 0], kw: ['input', 'amp', 'out', 'fstart', 'fstop', 'points'] },
    transient: { pos: [0, 0], kw: ['tStop', 'tStart', 'dt', 'decimation'] },
  },
});
/**
 * Representations of a phasor port (`phasor(representation=...)`): one phasor per terminal in positive, negative or zero sequence, or
 * three per terminal as phases (abc) or as the sequences 0, 1, 2 (012). The default is positive. Reserved in 1.0: no engine solves them yet.
 */
export const PHASOR_REPRESENTATIONS = Object.freeze(['positive', 'negative', 'zero', 'abc', '012']);
/** Frames of the phasor domain (`system = power_system(frame=...)`); 1.0 has the synchronous frame at the nominal frequency. */
export const PHASOR_FRAMES = Object.freeze(['synchronous']);
export const LIBRARY_CALL = Object.freeze({ library: { pos: [1, 1], kw: [] } });

/** Arguments of a submodel instance besides its ports and parameters: the size of its symbol box. */
export const SUBMODEL_INSTANCE_ARGS = Object.freeze(['symbolCols', 'symbolRows']);
/** Arguments every netlist component accepts. */
export const UNIVERSAL_ARGS = Object.freeze({ disabled: 'bool', bypass: 'bool', group: 'text' });   // `group='MRAC'`: parts that go in and out of the simulation together

/**
 * Netlist arguments and components of the language 1.0 that the catalog does not list yet (docs/evlm/PLANO.md, PRs 7 and 13).
 * `pins` are nets (kind), `nets` take a list or map of nets, `params` an expression, `fn` a function name, `file` a file name.
 */
export const NETLIST_EXTENSIONS = Object.freeze({
  carrier: { pins: { sync: 'out' } },
  points: { aliases: { values: 'y' } },               // the table parameter y is written values (y is the output pin)
  harmonic_meter: { aliases: { f1nom: 'f1' } },        // the nominal frequency, when f1 is the frequency input pin
  script: { nets: { inputs: 'in', outputs: 'out' }, replacesPins: true },
  simple_c: { nets: { inputs: 'in', outputs: 'out' }, params: ['parameters'], replacesPins: true },
});
export const NETLIST_LANGUAGE_COMPONENTS = Object.freeze({
  c_function: { nets: { inputs: 'in', outputs: 'out' }, fn: true, file: true, params: ['parameters'] },
  blackbox: { nets: { inputs: 'in', outputs: 'out' }, file: true, params: ['parameters'] },
  bus: { reserved: true },
});

/** Words that are values in any expression. */
export const VALUE_WORDS = Object.freeze(['true', 'false', 'inf', 'pi', 'none', 'inherit', 'continuous', 'auto', 'gnd', 'Inf', 'NaN', 'eps']);
/** Functions accepted in expressions of parameters, requirements and checks. */
export const MATH_FUNCTIONS = Object.freeze(['sqrt', 'abs', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp',
  'log', 'log10', 'log2', 'min', 'max', 'floor', 'ceil', 'round', 'fix', 'mod', 'rem', 'sign', 'real', 'imag', 'conj', 'angle', 'deg2rad',
  'rad2deg', 'mean', 'rms', 'sum', 'prod', 'numel', 'length', 'size', 'zeros', 'ones', 'eye', 'linspace', 'any', 'all', 'isempty']);
/** Nets that are the reference of every physical domain. */
export const REFERENCE_NETS = Object.freeze(['gnd', '0']);
