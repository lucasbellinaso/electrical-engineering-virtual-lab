import {subSizeKeys} from '../editor/domains/fastsim-display-areas.js?v=1.1.183';
/**
 * Textual front-end of the fast simulator (docs/FAST-SIM-TEXT.md): `model ... end` text <-> `eevl-fastsim-model` JSON.
 * The text compiles to the JSON the engine already runs (it uses the `netlist` form of docs/FAST-SIM.md section 9); the engine is not touched.
 * Pure module (no DOM, no eval, no network). Embedded scripts are raw EEVL Scripts text, checked with the EEVL Scripts parser
 * (syntax only: they are never translated or run here).
 *
 * API: `parseModelText(text, opts) -> {ok, model, errors, warnings}`, `printModelText(model) -> text`,
 * `mergeTextIntoModel(model, parsed) -> {model, mode, topologyChanged, warnings}`, `sameTopology(a, b)`.
 * @module fastsim/text-model
 */
import { createLocator, isIdentStart, isIdentChar, tokenize } from '../script/lexer.js';
import { parse as parseScript } from '../script/parser.js';
import { FORMAT, emptyState, fromJSON, computeNets, endpointPosition } from '../editor/document.js?v=1.1.183';
import { followEnds, orthogonalizePath } from '../editor/wire-geometry.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { FASTSIM_MODEL_TYPES, LABEL_TYPES, canonicalMeterParams } from '../editor/domains/fastsim.js?v=1.1.183';
import { MODEL_FORMAT, DEFAULT_SIM, toNetlist, portSpecs, parseLiteral, validateModel, meterSignalName, METER_SIGNAL_PORT } from './model.js';
import { irregularities, wiresOfComponents } from '../editor/auto-layout.js';
import { buildDiagram, settleDiagram } from './netlist-diagram.js';
import { createFastSimRegistry, reconcileDiagram, KEY_RE, STRING_PARAMS, fmtValue, listSubPorts, subKeyOf, subTypeName } from './submodel.js';
import { POWER_METER_PORT_PARAMS, POWER_SPLIT_PORT_PARAMS, HARMONIC_METER_PORT_PARAMS, RMS_MEAN_PORT_PARAMS, PLL_PORT_PARAMS } from './measure-pins.js';

const DESC = FASTSIM_MODEL_TYPES;   // the engine's voltage sensor (canonical voltmeter), not the editor voltmeter
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
const isDrawing = (c) => isDrawingType(c?.type);
const GROUND_ALIASES = new Set(['0', 'gnd', 'GND']);
/** Reserved for the future modelling language (docs/MODELING-LANGUAGE.md of PR #27): recognised only to give a clear error. */
export const FUTURE_WORDS = Object.freeze(['equations', 'every', 'der', 'next', 'classdef']);
export const SECTION_WORDS = Object.freeze(['name', 'title', 'description', 'ports', 'constants', 'parameters', 'states', 'probes', 'init', 'functions', 'netlist', 'post', 'simulation', 'layout', 'wires', 'drawings', 'external', 'model']);
const SCRIPT_SECTIONS = new Set(['init', 'functions', 'post']);
const BLOCK_WORDS = new Set(['if', 'for', 'while', 'switch', 'parfor', 'function', 'try', 'spmd']);
const PORT_KINDS = { electrical: 'e', mechanical: 'm', thermal: 'th', input: 'in', output: 'out' };
const KIND_WORD = Object.fromEntries(Object.entries(PORT_KINDS).map(([w, k]) => [k, w]));
const PORT_ID = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };
const SIDES = { left: 'l', right: 'r', top: 't', bottom: 'b' };
const SIDE_WORD = Object.fromEntries(Object.entries(SIDES).map(([w, s]) => [s, w]));
/** Simulation settings that no longer exist (the period analyses are asked on each meter): files that still carry them open, and the text leaves them out. */
const RETIRED_SIM_KEYS = ['analysisPeriod'];
const SIM_KEYS = ['tStop', 'dt', 'decimation', 'recordInterval', 'mechDecimation', 'thermalDecimation', 'maxSwitchIter', 'cacheLimit', 'switchingEvents', 'autoDecimation', 'eventQuant', 'eventCacheLimit', 'integration', 'diodeLocalization', 'physicalCoupling', 'autoEventQuant', 'steadyStart'];
const SIM_STR = new Set(['integration', 'diodeLocalization', 'physicalCoupling']);
const SIM_BOOL = new Set(['switchingEvents', 'autoDecimation', 'autoEventQuant', 'steadyStart']);
/** Extra (structural or engine-only) parameters of types whose descriptors do not list them. */
const EXTRA_PARAMS = { quantizer: ['dtype'] };
const STRUCTURAL = ['signs', 'n', 'nin', 'nout'];
const COUNTS = ['n', 'nin', 'nout'];
/** Non-count parameters that also decide the ports of one type (selector.mode adds `idx`; mathfn.fn adds `v`; voltmeter.grounded=1 drops `n`; transformer3ph.windings=3 adds t1 t2 t3 tn; gearbox.angle=split/planetary adds q). */
const PORT_PARAMS = { latch: ['mode'], counter: ['mode'], lut: ['dimension'], power_meter: POWER_METER_PORT_PARAMS, power_split: POWER_SPLIT_PORT_PARAMS, harmonic_meter: HARMONIC_METER_PORT_PARAMS, rms_mean: RMS_MEAN_PORT_PARAMS, pll: PLL_PORT_PARAMS, selector: ['mode'], sigswitch: ['criterion'], mathfn: ['fn'], voltmeter: ['grounded'], integrator: ['layout'], dintegrator: ['layout'], transformer3ph: ['windings'], gearbox: ['angle'], filter: ['kind', 'hold'], dfilter: ['kind', 'hold'], pid: ['entry', 'derivOn', 'awin', 'hold'], resistor: ['extR'], inductor: ['extL'], capacitor: ['extC'] };
/** External control of the value of R, L and C: on, the pin `u` exists (off and absent are the same, for the topology signature). */
const EXT_KEYS = new Set(['extR', 'extL', 'extC']);
const structKeys = (type) => (PORT_PARAMS[type] ? [...STRUCTURAL, ...PORT_PARAMS[type]] : STRUCTURAL);

/* ----------------------------- messages (en, pt-BR, es) ----------------------------- */
const MSG = {
  en: {
    expectedModel: () => "Expected 'model Name ... end' at the start of the text.",
    afterEnd: () => "Unexpected text after the final 'end' of the model.",
    eof: (p) => `Unexpected end of text: '${p.what}' opened at line ${p.line} has no 'end'.`,
    futureWord: (p) => `'${p.word}' is reserved for future versions of the language and is not supported yet.`,
    unknownSection: (p) => `Unknown section or statement '${p.word}'. Sections: ${SECTION_WORDS.join(', ')}.`,
    dupSection: (p) => `Section '${p.word}' appears twice in the same model.`,
    expectedEol: (p) => `Unexpected text '${p.text}' after ${p.what}.`,
    expected: (p) => `Expected ${p.what}.`,
    badName: (p) => `Invalid name '${p.name}'.`,
    dupName: (p) => `Duplicate name '${p.name}' in ${p.where}.`,
    badLiteral: (p) => `'${p.name}': a numeric literal (number, inf, pi or [matrix]) is expected, found '${p.text}'.`,
    unterminatedString: () => 'Unterminated string: the closing quote is missing.',
    unclosed: (p) => `Missing '${p.close}'.`,
    unknownType: (p) => `Unknown component type '${p.type}'.`,
    labelType: (p) => `'${p.type}' is a net label of the diagram editor; in text, name the net instead.`,
    portType: () => "Component type 'port' is not written as an instance; declare the ports in the header and in a 'ports' section.",
    unknownSub: (p) => `Unknown submodel '${p.key}' (define it with a nested 'model ${p.key}(...) ... end').`,
    unknownArg: (p) => `'${p.name}' is not a port or a parameter of '${p.type}'. Ports: ${p.ports}. Parameters: ${p.params}.`,
    argTwice: (p) => `Argument '${p.name}' of '${p.type}' is given twice.`,
    tooMany: (p) => `Too many positional arguments for '${p.type}' (at most ${p.max}).`,
    posAfterNamed: () => 'Positional arguments must come before named arguments (name=value).',
    badNet: (p) => `Net name expected (identifier, number or quoted text), found '${p.text}'.`,
    badString: (p) => `Parameter '${p.name}' is text: write it between quotes, for example ${p.name}='value'.`,
    emptyArg: () => 'Empty argument.',
    dupId: (p) => `Duplicate instance name '${p.id}'.`,
    script: (p) => `Script of section '${p.section}': ${p.message}`,
    simKey: (p) => `Unknown simulation setting '${p.key}'. Known: ${SIM_KEYS.join(', ')}.`,
    simValue: (p) => `Simulation setting '${p.key}': ${p.bool ? 'true or false' : 'a number'} expected, found '${p.text}'.`,
    layoutSyntax: () => "Layout line: 'ID at (x, y) [rot degrees] [mirror]'.",
    layoutUnknown: (p) => `Layout of '${p.id}', which is not an instance of the netlist.`,
    drawingSyntax: () => 'Invalid drawing record. Each line in drawings must contain a JSON note or shape.',
    wiresSyntax: () => "Wires line: 'W1 from C1.p to J1 via (x, y) ...', 'junction J1 at (x, y)' or 'label NL1 net_label \"name\" at (x, y) [rot r] [mirror]'.",
    extSyntax: () => "External line: 'port NAME left|right|top|bottom [order]' or 'symbol label \"text\"'.",
    portDecl: () => "Port declaration: 'electrical|mechanical|thermal|input|output name[=net], ...'.",
    nested: () => 'Model definitions can only appear inside the main model (one level).',
    libReserved: (p) => `'${p.name}' is a component type; choose another name for the submodel.`,
    portUnknown: (p) => `Port '${p.name}' is declared in 'ports' but not in the model header.`,
    langTag: () => 'A language tag (en, pt-BR, es) is expected.',
    validate: (p) => p.message,
  },
  'pt-BR': {
    expectedModel: () => "Esperava 'model Nome ... end' no início do texto.",
    afterEnd: () => "Texto inesperado depois do 'end' final do modelo.",
    eof: (p) => `Fim inesperado do texto: '${p.what}' aberto na linha ${p.line} não tem 'end'.`,
    futureWord: (p) => `'${p.word}' é reservada para versões futuras da linguagem e ainda não é suportada.`,
    unknownSection: (p) => `Seção ou instrução desconhecida '${p.word}'. Seções: ${SECTION_WORDS.join(', ')}.`,
    dupSection: (p) => `A seção '${p.word}' aparece duas vezes no mesmo modelo.`,
    expectedEol: (p) => `Texto inesperado '${p.text}' depois de ${p.what}.`,
    expected: (p) => `Esperava ${p.what}.`,
    badName: (p) => `Nome inválido '${p.name}'.`,
    dupName: (p) => `Nome duplicado '${p.name}' em ${p.where}.`,
    badLiteral: (p) => `'${p.name}': esperava um literal numérico (número, inf, pi ou [matriz]), encontrou '${p.text}'.`,
    unterminatedString: () => 'Texto entre aspas não terminado: falta a aspa de fechamento.',
    unclosed: (p) => `Falta '${p.close}'.`,
    unknownType: (p) => `Tipo de componente desconhecido '${p.type}'.`,
    labelType: (p) => `'${p.type}' é um rótulo de rede do editor de diagramas; no texto, dê nome à rede.`,
    portType: () => "O tipo 'port' não se escreve como instância; declare as portas no cabeçalho e na seção 'ports'.",
    unknownSub: (p) => `Submodelo desconhecido '${p.key}' (defina-o com um 'model ${p.key}(...) ... end' interno).`,
    unknownArg: (p) => `'${p.name}' não é porta nem parâmetro de '${p.type}'. Portas: ${p.ports}. Parâmetros: ${p.params}.`,
    argTwice: (p) => `O argumento '${p.name}' de '${p.type}' foi dado duas vezes.`,
    tooMany: (p) => `Argumentos posicionais demais para '${p.type}' (no máximo ${p.max}).`,
    posAfterNamed: () => 'Argumentos posicionais devem vir antes dos nomeados (nome=valor).',
    badNet: (p) => `Esperava nome de rede (identificador, número ou texto entre aspas), encontrou '${p.text}'.`,
    badString: (p) => `O parâmetro '${p.name}' é texto: escreva-o entre aspas, por exemplo ${p.name}='valor'.`,
    emptyArg: () => 'Argumento vazio.',
    dupId: (p) => `Nome de instância duplicado '${p.id}'.`,
    script: (p) => `Script da seção '${p.section}': ${p.message}`,
    simKey: (p) => `Ajuste de simulação desconhecido '${p.key}'. Conhecidos: ${SIM_KEYS.join(', ')}.`,
    simValue: (p) => `Ajuste de simulação '${p.key}': esperava ${p.bool ? 'true ou false' : 'um número'}, encontrou '${p.text}'.`,
    layoutSyntax: () => "Linha de layout: 'ID at (x, y) [rot graus] [mirror]'.",
    layoutUnknown: (p) => `Layout de '${p.id}', que não é instância da netlist.`,
    drawingSyntax: () => 'Registro de desenho inválido. Cada linha em drawings deve conter uma nota ou forma em JSON.',
    wiresSyntax: () => "Linha de wires: 'W1 from C1.p to J1 via (x, y) ...', 'junction J1 at (x, y)' ou 'label NL1 net_label \"nome\" at (x, y) [rot r] [mirror]'.",
    extSyntax: () => "Linha de external: 'port NOME left|right|top|bottom [ordem]' ou 'symbol label \"texto\"'.",
    portDecl: () => "Declaração de portas: 'electrical|mechanical|thermal|input|output nome[=rede], ...'.",
    nested: () => 'Definições de modelo só podem aparecer dentro do modelo principal (um nível).',
    libReserved: (p) => `'${p.name}' é um tipo de componente; escolha outro nome para o submodelo.`,
    portUnknown: (p) => `A porta '${p.name}' está em 'ports' mas não no cabeçalho do modelo.`,
    langTag: () => 'Esperava um código de idioma (en, pt-BR, es).',
    validate: (p) => p.message,
  },
  es: {
    expectedModel: () => "Se esperaba 'model Nombre ... end' al inicio del texto.",
    afterEnd: () => "Texto inesperado después del 'end' final del modelo.",
    eof: (p) => `Fin inesperado del texto: '${p.what}' abierto en la línea ${p.line} no tiene 'end'.`,
    futureWord: (p) => `'${p.word}' está reservada para versiones futuras del lenguaje y aún no se admite.`,
    unknownSection: (p) => `Sección o instrucción desconocida '${p.word}'. Secciones: ${SECTION_WORDS.join(', ')}.`,
    dupSection: (p) => `La sección '${p.word}' aparece dos veces en el mismo modelo.`,
    expectedEol: (p) => `Texto inesperado '${p.text}' después de ${p.what}.`,
    expected: (p) => `Se esperaba ${p.what}.`,
    badName: (p) => `Nombre inválido '${p.name}'.`,
    dupName: (p) => `Nombre duplicado '${p.name}' en ${p.where}.`,
    badLiteral: (p) => `'${p.name}': se esperaba un literal numérico (número, inf, pi o [matriz]), se encontró '${p.text}'.`,
    unterminatedString: () => 'Texto entre comillas sin terminar: falta la comilla de cierre.',
    unclosed: (p) => `Falta '${p.close}'.`,
    unknownType: (p) => `Tipo de componente desconocido '${p.type}'.`,
    labelType: (p) => `'${p.type}' es una etiqueta de red del editor de diagramas; en el texto, dé nombre a la red.`,
    portType: () => "El tipo 'port' no se escribe como instancia; declare los puertos en el encabezado y en la sección 'ports'.",
    unknownSub: (p) => `Submodelo desconocido '${p.key}' (defínalo con un 'model ${p.key}(...) ... end' interno).`,
    unknownArg: (p) => `'${p.name}' no es puerto ni parámetro de '${p.type}'. Puertos: ${p.ports}. Parámetros: ${p.params}.`,
    argTwice: (p) => `El argumento '${p.name}' de '${p.type}' se dio dos veces.`,
    tooMany: (p) => `Demasiados argumentos posicionales para '${p.type}' (como máximo ${p.max}).`,
    posAfterNamed: () => 'Los argumentos posicionales deben ir antes de los nombrados (nombre=valor).',
    badNet: (p) => `Se esperaba un nombre de red (identificador, número o texto entre comillas), se encontró '${p.text}'.`,
    badString: (p) => `El parámetro '${p.name}' es texto: escríbalo entre comillas, por ejemplo ${p.name}='valor'.`,
    emptyArg: () => 'Argumento vacío.',
    dupId: (p) => `Nombre de instancia duplicado '${p.id}'.`,
    script: (p) => `Script de la sección '${p.section}': ${p.message}`,
    simKey: (p) => `Ajuste de simulación desconocido '${p.key}'. Conocidos: ${SIM_KEYS.join(', ')}.`,
    simValue: (p) => `Ajuste de simulación '${p.key}': se esperaba ${p.bool ? 'true o false' : 'un número'}, se encontró '${p.text}'.`,
    layoutSyntax: () => "Línea de layout: 'ID at (x, y) [rot grados] [mirror]'.",
    layoutUnknown: (p) => `Layout de '${p.id}', que no es instancia de la netlist.`,
    drawingSyntax: () => 'Registro de dibujo no válido. Cada línea en drawings debe contener una nota o forma en JSON.',
    wiresSyntax: () => "Línea de wires: 'W1 from C1.p to J1 via (x, y) ...', 'junction J1 at (x, y)' o 'label NL1 net_label \"nombre\" at (x, y) [rot r] [mirror]'.",
    extSyntax: () => "Línea de external: 'port NOMBRE left|right|top|bottom [orden]' o 'symbol label \"texto\"'.",
    portDecl: () => "Declaración de puertos: 'electrical|mechanical|thermal|input|output nombre[=red], ...'.",
    nested: () => 'Las definiciones de modelo solo pueden aparecer dentro del modelo principal (un nivel).',
    libReserved: (p) => `'${p.name}' es un tipo de componente; elija otro nombre para el submodelo.`,
    portUnknown: (p) => `El puerto '${p.name}' está en 'ports' pero no en el encabezado del modelo.`,
    langTag: () => 'Se esperaba un código de idioma (en, pt-BR, es).',
    validate: (p) => p.message,
  },
};

/* ----------------------------- small helpers ----------------------------- */
const isIdent = (s) => typeof s === 'string' && s.length > 0 && isIdentStart(s[0]) && [...s].every((c) => isIdentChar(c));
const isNetBare = (s) => isIdent(s) || /^\d+$/.test(s);
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const oneLine = (s) => String(s).replace(/\s*\n\s*/g, ' ');
const unquote = (t) => { const q = t[0]; return t.slice(1, -1).split(q + q).join(q); };
const isQuoted = (t) => t.length >= 2 && (t[0] === "'" || t[0] === '"') && t.at(-1) === t[0] && !new RegExp(`(^|[^${t[0]}])${t[0]}(?!${t[0]})`).test(t.slice(1, -1).split(t[0] + t[0]).join(''));
const paramDefault = (m) => String(m ?? '').trim();
const paramValueOf = (p) => (isObj(p) ? p.value : p);

/** Parameter names (descriptor order, then extras) and port ids of a built-in type given its structural parameters. */
function builtinSpec(type, given = {}) {
  const d = DESC[type];
  if (!d) return null;
  // port counts (n, nin, nout) have no textual default: the text always states them (the simulator's own default differs from the editor's for `script`)
  const defaults = Object.fromEntries(Object.entries(d.params).filter(([k]) => !COUNTS.includes(k)).map(([k, s]) => [k, s.default]));
  const params = [...Object.keys(d.params), ...(EXTRA_PARAMS[type] ?? []).filter((k) => !(k in d.params))];
  const struct = {};
  for (const k of structKeys(type)) if (given[k] !== undefined) struct[k] = given[k];
  let ports;
  try { ports = portSpecs(type, { ...defaults, ...struct }).map((p) => p.id); } catch { ports = (typeof d.ports === 'function' ? d.ports(defaults) : d.ports).map((p) => p.id); }
  return { ports, params, defaults };
}
const subSpecOf = sub => {
  const params = Object.fromEntries(Object.entries(sub?.parameters ?? {}).map(([k, p]) => [k, fmtValue(paramValueOf(p))]));
  const ports = listSubPorts(sub).ports.map(p => p.name);
  const keys = subSizeKeys(params, ports);
  return {ports, params: [...Object.keys(params), keys.cols, keys.rows],
    defaults: {...params, [keys.cols]: '0', [keys.rows]: '0'}};
};

/* ============================================================================================================================
 *  PARSER
 * ========================================================================================================================== */
class Stop extends Error {}

class TextParser {
  constructor(text, opts = {}) {
    this.s = String(text ?? '').replace(/\r\n?/g, '\n');
    this.i = 0;
    this.n = this.s.length;
    this.loc = createLocator(this.s);
    this.lang = MSG[opts.lang] ? opts.lang : 'en';
    this.opts = opts;
    this.errors = [];
    this.warnings = [];
  }

  /* ---- diagnostics ---- */
  fmt(code, params = {}) { return (MSG[this.lang][code] ?? MSG.en[code])(params); }
  diag(list, code, params, a, b = a + 1) {
    const l = this.loc(Math.min(a, this.n), Math.min(Math.max(b, a), this.n));
    list.push({ code, line: l.line, col: l.col, endLine: l.endLine, endCol: l.endCol, message: this.fmt(code, params) });
  }
  err(code, params, a, b) {
    this.diag(this.errors, code, params, a, b);
    if (this.errors.length >= 100) throw new Stop();
  }
  warn(code, params, a, b) { this.diag(this.warnings, code, params, a, b); }
  lineOf(i) { return this.loc(Math.min(i, this.n)).line; }

  /* ---- scanning ---- */
  skipInline() { while (this.i < this.n && ' \t\r\f\v ﻿'.includes(this.s[this.i])) this.i++; }
  skipToEol() { while (this.i < this.n && this.s[this.i] !== '\n') this.i++; }
  skipBlank() {
    for (;;) {
      this.skipInline();
      const c = this.s[this.i];
      if (c === '\n') this.i++;
      else if (c === '%') this.skipToEol();
      else return;
    }
  }
  eof() { return this.i >= this.n; }
  peekWord() {
    let j = this.i;
    if (j < this.n && isIdentStart(this.s[j])) { j++; while (j < this.n && isIdentChar(this.s[j])) j++; }
    return this.s.slice(this.i, j);
  }
  readWord() { const w = this.peekWord(); this.i += w.length; return w; }
  /** Rest of the line must be blank, `;` or a comment; consumes the newline and returns the comment text (without `%`). */
  endOfLine(what) {
    this.skipInline();
    if (this.s[this.i] === ';') { this.i++; this.skipInline(); }
    let comment = '';
    if (this.s[this.i] === '%') { const a = this.i + 1; this.skipToEol(); comment = this.s.slice(a, this.i).trim(); }
    if (this.i < this.n && this.s[this.i] !== '\n') {
      const a = this.i; this.skipToEol();
      this.err('expectedEol', { text: this.s.slice(a, Math.min(this.i, a + 30)).trim(), what }, a, this.i);
    }
    if (this.s[this.i] === '\n') this.i++;
    return comment;
  }
  /** Quoted text at `i` ('...' or "..."; doubled quote = quote). Returns the content or null (error already reported). */
  readQuoted() {
    const q = this.s[this.i], a = this.i;
    let j = this.i + 1, out = '';
    for (;;) {
      if (j >= this.n || this.s[j] === '\n') { this.err('unterminatedString', {}, a, j); this.i = j; return null; }
      if (this.s[j] === q) { if (this.s[j + 1] === q) { out += q; j += 2; continue; } j++; break; }
      out += this.s[j++];
    }
    this.i = j;
    return out;
  }
  /**
   * Expression text up to a top-level `,` or `)` (mode 'arg', newlines are blanks) or to the end of the line (mode 'line', also stops at `;`
   * and `%`). Comments are dropped, `...` continues on the next line, strings keep their quotes. Returns {text, start, end}.
   */
  scanExpr(mode) {
    const s = this.s, a = this.i, stack = [], out = [];
    let i = this.i;
    const prevIsValue = () => { const last = out.at(-1); return last !== undefined && (isIdentChar(last) || ')]}\'.'.includes(last)); };
    while (i < this.n) {
      const c = s[i];
      if (c === '\n') { if (mode === 'line') break; out.push(stack.includes('[') || stack.includes('{') ? '; ' : ' '); i++; continue; }
      if (c === '%') { if (mode === 'line') break; while (i < this.n && s[i] !== '\n') i++; continue; }
      if (c === '.' && s.startsWith('...', i)) { while (i < this.n && s[i] !== '\n') i++; if (i < this.n) i++; out.push(' '); continue; }
      if (c === '"' || (c === "'" && !prevIsValue())) {
        let j = i + 1;
        for (;;) {
          if (j >= this.n || s[j] === '\n') { this.err('unterminatedString', {}, i, j); i = j; break; }
          if (s[j] === c) { if (s[j + 1] === c) { j += 2; continue; } j++; break; }
          j++;
        }
        if (j > i) { out.push(s.slice(i, j)); i = j; }
        continue;
      }
      if (c === '(' || c === '[' || c === '{') stack.push(c);
      else if (c === ')' || c === ']' || c === '}') {
        if (!stack.length) { if (mode === 'arg' && c === ')') break; }
        else stack.pop();
      } else if (!stack.length && ((c === ',' && mode === 'arg') || (c === ';' && mode === 'line'))) break;
      out.push(c); i++;
    }
    this.i = i;
    return { text: out.join('').replace(/[ \t\r]+/g, ' ').trim(), start: a, end: i };
  }
  /** Items of a parenthesised list after the `(` has been consumed: [{name?, text, nameStart, start, end}]. */
  readArgs(what) {
    const args = [], open = this.i - 1;
    for (;;) {
      this.skipBlank();
      if (this.eof()) { this.err('unclosed', { close: ')' }, open, open + 1); return args; }
      if (this.s[this.i] === ')') { this.i++; return args; }
      const save = this.i, w = this.readWord();
      let name = null, nameStart = save;
      if (w) {
        this.skipInline();
        if (this.s[this.i] === '=' && this.s[this.i + 1] !== '=') { this.i++; this.skipInline(); name = w; } else this.i = save;
      }
      const r = this.scanExpr('arg');
      if (!r.text) this.err('emptyArg', {}, name ? this.i - 1 : r.start, this.i + 1);
      args.push({ name, text: r.text, nameStart, start: r.start, end: r.end });
      this.skipBlank();
      if (this.s[this.i] === ',') { this.i++; continue; }
      if (this.s[this.i] === ')') continue;
      this.err('unclosed', { close: ')' }, open, open + 1);
      this.skipToEol();
      return args;
    }
  }

  /* ---- file ---- */
  parse() {
    const root = { models: [] };
    try {
      this.skipBlank();
      if (this.peekWord() !== 'model') { this.err('expectedModel', {}, this.i, this.i + 1); return null; }
      const m = this.parseModel(false);
      if (m) {
        this.skipBlank();
        if (!this.eof()) this.err('afterEnd', {}, this.i, this.n);
        root.model = m;
      }
    } catch (e) { if (!(e instanceof Stop)) throw e; }
    return root.model ?? null;
  }

  /** `model Name[(ports, par=val)]` ... `end`; the cursor is at `model`. */
  parseModel(nested) {
    const kwAt = this.i;
    this.readWord();
    this.skipInline();
    let name = '';
    const nameAt = this.i;
    if (this.s[this.i] === '"' || this.s[this.i] === "'") name = this.readQuoted() ?? '';
    else { while (this.i < this.n && /[A-Za-z0-9_.\-Ͱ-Ͽ]/.test(this.s[this.i])) this.i++; name = this.s.slice(nameAt, this.i); }
    if (!name) { this.err('expected', { what: 'a model name' }, nameAt, nameAt + 1); this.skipToEol(); }
    const M = {
      name, nameAt, line: this.lineOf(kwAt), nested, nameProp: null, title: {}, description: {}, headerPorts: [], headerParams: [], portDecls: [], constants: {}, parameters: {}, states: {}, probes: [],
      scripts: {}, scriptAt: {}, simulation: null, layout: {}, layoutAt: {}, wiring: null, external: null, instances: null, models: [], seen: new Set(), instAt: new Map(),
    };
    this.skipInline();
    if (this.s[this.i] === '(') {
      const open = this.i; this.i++;
      for (const a of this.readArgs('header')) {
        if (a.name === null) {
          if (!isIdent(a.text)) this.err('badName', { name: a.text }, a.start, a.end); else M.headerPorts.push({ name: a.text, at: a.start });
        } else M.headerParams.push({ name: a.name, text: a.text, at: a.nameStart, valueAt: a.start });
      }
      void open;
    }
    this.endOfLine('the model header');
    for (;;) {
      this.skipBlank();
      if (this.eof()) { this.err('eof', { what: `model ${name}`, line: M.line }, this.n, this.n); return M; }
      const at = this.i, w = this.peekWord();
      if (w === 'end') { this.i += 3; this.endOfLine("the model's 'end'"); return M; }
      if (!w) { this.err('unknownSection', { word: this.s.slice(at, at + 12).split(/\s/)[0] }, at, at + 1); this.skipToEol(); continue; }
      this.i += w.length;
      this.section(M, w, at);
    }
  }

  /** Skips the body of a block whose header is on the current line, up to a line `end` with the same indentation. */
  skipBlock(at) {
    const lineStart = this.s.lastIndexOf('\n', at - 1) + 1, indent = this.s.slice(lineStart, at);
    this.skipToEol();
    while (this.i < this.n) {
      this.i++;
      const a = this.i;
      this.skipToEol();
      const ln = this.s.slice(a, this.i);
      if (ln.startsWith(indent) && /^end\b/.test(ln.slice(indent.length).trim()) && ln.slice(indent.length).search(/\S/) === 0) { return; }
    }
  }

  section(M, w, at) {
    if (FUTURE_WORDS.includes(w)) { this.err('futureWord', { word: w }, at, at + w.length); this.skipBlock(at); return; }
    if (w === 'model') {
      if (M.nested) { this.err('nested', {}, at, at + 5); this.i = at; this.parseModel(true); return; }
      this.i = at;
      const sub = this.parseModel(true);
      if (sub) M.models.push(sub);
      return;
    }
    if (!SECTION_WORDS.includes(w)) {
      this.err('unknownSection', { word: w }, at, at + w.length);
      this.skipInline();
      const blockLike = this.s[this.i] === '\n' || this.s[this.i] === '%' || this.i >= this.n;
      if (blockLike) this.skipBlock(at); else this.skipToEol();
      return;
    }
    const repeatable = w === 'title' || w === 'description';
    if (!repeatable) {
      if (M.seen.has(w)) this.err('dupSection', { word: w }, at, at + w.length);
      M.seen.add(w);
    }
    this.skipInline();
    switch (w) {
      case 'name': { M.nameProp = this.readTextValue(); this.endOfLine("'name'"); break; }
      case 'title': case 'description': {
        const ls = this.i;
        while (this.i < this.n && /[A-Za-z0-9-]/.test(this.s[this.i])) this.i++;
        const lang = this.s.slice(ls, this.i);
        if (!lang) { this.err('langTag', {}, ls, ls + 1); this.skipToEol(); this.endOfLine(w); break; }
        this.skipInline();
        const t = this.readTextValue();
        if (t !== null) M[w][lang] = t;
        this.endOfLine(w);
        break;
      }
      case 'ports': this.blockLines(M, w, at, () => this.portLine(M)); break;
      case 'constants': this.blockLines(M, w, at, () => this.valueLine(M, 'constants')); break;
      case 'parameters': this.blockLines(M, w, at, () => this.valueLine(M, 'parameters')); break;
      case 'states': this.blockLines(M, w, at, () => this.stateLine(M)); break;
      case 'probes': this.blockLines(M, w, at, () => this.probeLine(M)); break;
      case 'layout': this.blockLines(M, w, at, () => this.layoutLine(M)); break;
      case 'wires': M.wiring = { labels: [], junctions: [], wires: [] }; this.blockLines(M, w, at, () => this.wiresLine(M)); break;
      case 'drawings': M.drawings = []; this.blockLines(M, w, at, () => this.drawingLine(M)); break;
      case 'external': M.external = { ports: [], symbol: {} }; this.blockLines(M, w, at, () => this.externalLine(M)); break;
      case 'simulation': this.simulation(M, at); break;
      case 'netlist': this.netlist(M, at); break;
      default: this.script(M, w, at);
    }
  }

  readTextValue() {
    const c = this.s[this.i];
    if (c === "'" || c === '"') return this.readQuoted();
    const a = this.i;
    while (this.i < this.n && !/[\s%;]/.test(this.s[this.i])) this.i++;
    if (this.i === a) { this.err('expected', { what: 'a quoted text' }, a, a + 1); return null; }
    return this.s.slice(a, this.i);
  }

  /** Lines of a single-line-entry section up to `end`; `handle()` parses one entry starting at the cursor. */
  blockLines(M, w, at, handle) {
    this.endOfLine(`'${w}'`);
    for (;;) {
      this.skipBlank();
      if (this.eof()) { this.err('eof', { what: w, line: this.lineOf(at) }, this.n, this.n); return; }
      if (this.peekWord() === 'end') { this.i += 3; this.endOfLine(`the 'end' of '${w}'`); return; }
      try { handle(); } catch (e) { if (e instanceof Stop) throw e; throw e; }
    }
  }
  /** Reads `name = literal [% comment]` into constants / parameters. */
  valueLine(M, kind) {
    const at = this.i, name = this.readWord();
    if (!name) { this.err('badName', { name: this.s.slice(at, at + 10).split(/\s/)[0] }, at, at + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.skipInline();
    if (this.s[this.i] !== '=') { this.err('expected', { what: `'=' after '${name}'` }, this.i, this.i + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.i++; this.skipInline();
    const r = this.scanExpr('line'), commentAt = this.i;
    const comment = this.endOfLine('the value');
    if (name in M[kind]) this.err('dupName', { name, where: kind }, at, at + name.length);
    let value;
    try { value = parseLiteral(r.text); } catch { this.err('badLiteral', { name, text: r.text }, r.start, r.end || r.start + 1); return; }
    void commentAt;
    if (kind === 'constants') { M.constants[name] = value; return; }
    const p = { value }, m = /^\s*(?:\[([^\]]*)\])?\s*(.*)$/s.exec(comment) ?? [];
    if (m[1]?.trim()) p.unit = m[1].trim();
    if (m[2]?.trim()) p.description = m[2].trim();
    M.parameters[name] = p;
  }
  stateLine(M) {
    const at = this.i, name = this.readWord();
    if (!name) { this.err('badName', { name: this.s.slice(at, at + 10).split(/\s/)[0] }, at, at + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.skipInline();
    if (this.s[this.i] !== '=') { this.err('expected', { what: `'=' after '${name}'` }, this.i, this.i + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.i++; this.skipInline();
    const r = this.scanExpr('line');
    this.endOfLine('the expression');
    if (name in M.states) this.err('dupName', { name, where: 'states' }, at, at + name.length);
    if (!r.text) { this.err('expected', { what: 'an expression' }, r.start, r.start + 1); return; }
    M.states[name] = r.text;
  }
  /** `name = net` (net: net name or `Component.port`, optionally `:v,i` = variables of the pin). */
  probeLine(M) {
    const at = this.i, name = this.readWord();
    if (!name) { this.err('badName', { name: this.s.slice(at, at + 10).split(/\s/)[0] }, at, at + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.skipInline();
    if (this.s[this.i] !== '=') { this.err('expected', { what: `'=' after '${name}'` }, this.i, this.i + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.i++; this.skipInline();
    const a = this.i;
    while (this.i < this.n && !/[\s%;]/.test(this.s[this.i])) this.i++;
    let net = this.s.slice(a, this.i), vars = null;
    const colon = net.lastIndexOf(':');   // `name = Componente.porta:v,i`: variables of the pin (probe-vars.js)
    if (colon > 0 && /^[A-Za-z]+(,[A-Za-z]+)*$/.test(net.slice(colon + 1))) { vars = net.slice(colon + 1).split(','); net = net.slice(0, colon); }
    if (!net) { this.err('expected', { what: 'a net' }, a, a + 1); this.skipToEol(); this.endOfLine('the entry'); return; }
    this.endOfLine('the entry');
    if (M.probes.some((p) => p.name === name)) { this.err('dupName', { name, where: 'probes' }, at, at + name.length); return; }
    M.probes.push({ net, name, ...(vars ? { vars } : {}) });
  }
  portLine(M) {
    const at = this.i, kw = this.readWord(), kind = PORT_KINDS[kw];
    if (!kind) { this.err('portDecl', {}, at, at + Math.max(kw.length, 1)); this.skipToEol(); this.endOfLine('the entry'); return; }
    for (;;) {
      this.skipInline();
      const a = this.i, name = this.readWord();
      if (!name) { this.err('portDecl', {}, a, a + 1); this.skipToEol(); break; }
      this.skipInline();
      let net = name;
      if (this.s[this.i] === '=') {
        this.i++; this.skipInline();
        const n0 = this.i;
        if (this.s[this.i] === "'" || this.s[this.i] === '"') net = this.readQuoted() ?? name;
        else { while (this.i < this.n && /[A-Za-z0-9_Ͱ-Ͽ]/.test(this.s[this.i])) this.i++; net = this.s.slice(n0, this.i); }
        if (!net) { this.err('badNet', { text: '' }, n0, n0 + 1); net = name; }
        this.skipInline();
      }
      M.portDecls.push({ name, kind, net, at: a });
      if (this.s[this.i] === ',') { this.i++; continue; }
      break;
    }
    this.endOfLine('the port declaration');
  }
  layoutLine(M) {
    const at = this.i;
    let id;
    if (this.s[this.i] === "'" || this.s[this.i] === '"') id = this.readQuoted(); else id = this.readWord();
    const bad = () => { this.err('layoutSyntax', {}, at, Math.max(at + 1, this.i)); this.skipToEol(); this.endOfLine('the layout line'); };
    if (!id) return bad();
    this.skipInline();
    if (this.readWord() !== 'at') return bad();
    this.skipInline();
    if (this.s[this.i] !== '(') return bad();
    this.i++;
    const coord = () => { this.skipInline(); const a = this.i; const m = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(this.s.slice(this.i, this.i + 40)); if (!m) return null; this.i += m[0].length; void a; return Number(m[0]); };
    const x = coord(); this.skipInline();
    if (x === null || this.s[this.i] !== ',') return bad();
    this.i++;
    const y = coord(); this.skipInline();
    if (y === null || this.s[this.i] !== ')') return bad();
    this.i++;
    const L = { x, y, rotation: 0, mirror: false };
    for (;;) {
      this.skipInline();
      const w = this.readWord();
      if (!w) break;
      if (w === 'rot') { const r = coord(); if (r === null) return bad(); L.rotation = r; } else if (w === 'mirror') L.mirror = true; else return bad();
    }
    this.endOfLine('the layout line');
    if (id in M.layout) this.err('dupName', { name: id, where: 'layout' }, at, at + id.length);
    M.layout[id] = L; M.layoutAt[id] = at;
  }
  /** One line of the `wires` section (docs/FAST-SIM-TEXT.md section 10): `W1 from AM1.n to J1 via (x, y) ...`, `junction J1 at (x, y)`, `label NL1 net_label 'name' at (x, y) [rot r] [mirror]`. */
  wiresLine(M) {
    const at = this.i, r = this.scanExpr('line');
    this.endOfLine('the wires line');
    const text = r.text;
    const NUM = '([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)', PT = `\\(\\s*${NUM}\\s*,\\s*${NUM}\\s*\\)`;
    const bad = () => this.err('wiresSyntax', {}, at, Math.max(at + 1, r.end));
    const ep = (t) => {
      let m = /^\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)$/.exec(t);
      if (m) { const x = Number(m[1]), y = Number(m[2]); return Number.isFinite(x) && Number.isFinite(y) ? { point: { x, y } } : null; }
      m = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(t);
      if (m) return { componentId: m[1], portId: m[2] };
      m = /^([A-Za-z][A-Za-z0-9_]*)$/.exec(t);
      return m ? { junctionId: m[1] } : null;
    };
    let m = new RegExp(`^junction\\s+(\\S+)\\s+at\\s*${PT}$`).exec(text);
    if (m) { M.wiring.junctions.push({ id: m[1], x: Number(m[2]), y: Number(m[3]) }); return; }
    m = new RegExp(`^label\\s+(\\S+)\\s+(\\S+)\\s+('(?:[^']|'')*'|"(?:[^"]|"")*"|\\S+)\\s+at\\s*${PT}(?:\\s+rot\\s+${NUM})?(\\s+mirror)?$`).exec(text);
    if (m) {
      const q = m[3][0], name = q === "'" || q === '"' ? m[3].slice(1, -1).split(q + q).join(q) : m[3];
      M.wiring.labels.push({ id: m[1], type: m[2], name, x: Number(m[4]), y: Number(m[5]), rotation: m[6] === undefined ? 0 : Number(m[6]), mirror: !!m[7] });
      return;
    }
    m = new RegExp(`^(\\S+)\\s+from\\s+(\\([^)]*\\)|[^\\s()]+)\\s+to\\s+(\\([^)]*\\)|[^\\s()]+)(?:\\s+via\\s+((?:${PT}\\s*)+))?$`).exec(text);
    if (m) {
      const from = ep(m[2]), to = ep(m[3]);
      if (!from || !to) return bad();
      const via = [];
      for (const v of (m[4] ?? '').matchAll(new RegExp(PT, 'g'))) via.push({ x: Number(v[1]), y: Number(v[2]) });
      M.wiring.wires.push({ id: m[1], from, to, via });
      return;
    }
    bad();
  }
  drawingLine(M) {
    const at = this.i;
    this.skipToEol();
    const end = this.i;
    this.endOfLine('the drawing line');
    let component;
    // Raw JSON already escapes newlines and quotes. The expression scanner uses different quoting rules.
    try { component = JSON.parse(this.s.slice(at, end)); } catch { /* diagnosed below */ }
    if (!isDrawing(component)) this.err('drawingSyntax', {}, at, Math.max(at + 1, end));
    else M.drawings.push({component, at, end});
  }
  externalLine(M) {
    const at = this.i, w = this.readWord(), bad = () => { this.err('extSyntax', {}, at, Math.max(at + 1, this.i)); this.skipToEol(); this.endOfLine('the entry'); };
    this.skipInline();
    if (w === 'port') {
      const name = this.readWord(); this.skipInline();
      const side = SIDES[this.readWord()]; this.skipInline();
      if (!name || !side) return bad();
      const m = /^\d+/.exec(this.s.slice(this.i, this.i + 12));
      const p = { id: name, side };
      if (m) { this.i += m[0].length; p.order = Number(m[0]); }
      M.external.ports.push(p);
    } else if (w === 'symbol') {
      if (this.readWord() !== 'label') return bad();
      this.skipInline();
      const t = this.readTextValue();
      if (t === null) return bad();
      M.external.symbol.label = t;
    } else if (w === 'sep') {   // perfil SEP declarado: `sep analyses <análise>...` / `sep representations <representação>...` (conferido pelo editor; ver editor/sep-profile.js)
      const kind = this.readWord(); if (kind !== 'analyses' && kind !== 'representations') return bad();
      const list = [];
      for (;;) { this.skipInline(); const m = /^[A-Za-z0-9_-]+/.exec(this.s.slice(this.i, this.i + 40)); if (!m) break; this.i += m[0].length; list.push(m[0]); }   // palavras com hífen (power-flow)
      if (!list.length) return bad();
      M.external.sep = { ...(M.external.sep ?? {}), [kind]: list };
    } else return bad();
    this.endOfLine('the entry');
  }
  simulation(M, at) {
    const sim = {};
    const pair = () => {
      this.skipInline();
      const a = this.i, rawKey = this.readWord();
      const key = rawKey === 'motorCoupling' ? 'physicalCoupling' : rawKey;
      if (!key) return false;
      this.skipInline();
      if (this.s[this.i] !== '=') { this.err('expected', { what: `'=' after '${key}'` }, this.i, this.i + 1); this.skipToEol(); return false; }
      this.i++; this.skipInline();
      const v0 = this.i;
      while (this.i < this.n && !/[\s,%;]/.test(this.s[this.i])) this.i++;
      const text = this.s.slice(v0, this.i);
      if (!SIM_KEYS.includes(key)) this.err('simKey', { key }, a, a + key.length);
      else if (SIM_BOOL.has(key)) { if (text === 'true' || text === 'false') sim[key] = text === 'true'; else this.err('simValue', { key, text, bool: true }, v0, this.i + 1); }
      else if (SIM_STR.has(key)) { if (/^[a-z0-9_]+$/i.test(text)) sim[key] = text; else this.err('simValue', { key, text, bool: false }, v0, Math.max(this.i, v0 + 1)); }
      else { const x = text === '' ? NaN : Number(text); if (Number.isFinite(x)) sim[key] = x; else this.err('simValue', { key, text, bool: false }, v0, Math.max(this.i, v0 + 1)); }
      this.skipInline();
      if (this.s[this.i] === ',') this.i++;
      return true;
    };
    const lineEmpty = () => { this.skipInline(); return this.s[this.i] === '\n' || this.s[this.i] === '%' || this.i >= this.n; };
    if (lineEmpty()) {
      this.endOfLine("'simulation'");
      for (;;) {
        this.skipBlank();
        if (this.eof()) { this.err('eof', { what: 'simulation', line: this.lineOf(at) }, this.n, this.n); break; }
        if (this.peekWord() === 'end') { this.i += 3; this.endOfLine("the 'end' of 'simulation'"); break; }
        while (!lineEmpty()) if (!pair()) break;
        this.skipToEol(); if (this.s[this.i] === '\n') this.i++;
      }
    } else {
      for (;;) {
        while (!lineEmpty()) if (!pair()) break;
        if (this.s[this.i] === '%') this.skipToEol();
        if (/\.\.\.\s*$/.test(this.s.slice(this.s.lastIndexOf('\n', this.i - 1) + 1, this.i))) { this.i++; continue; }
        break;
      }
      this.endOfLine('the simulation settings');
    }
    M.simulation = sim;
  }

  /** Raw EEVL Scripts section: everything up to the `end` that closes it (block keywords are counted with the EEVL Scripts lexer). */
  script(M, w, at) {
    this.endOfLine(`'${w}'`);
    const start = this.i, firstLine = this.lineOf(start);
    const { tokens } = tokenize(this.s, { start, octave: true });
    let depth = 0, endTok = null;
    for (const t of tokens) {
      if (t.type !== 'kw') continue;
      if (BLOCK_WORDS.has(t.value)) depth++;
      else if (t.value === 'end' && !t.inBracket) { if (depth === 0) { endTok = t; break; } depth--; }
    }
    if (!endTok) { this.err('eof', { what: w, line: this.lineOf(at) }, this.n, this.n); this.i = this.n; return; }
    let body = this.s.slice(start, endTok.start);
    const lines = body.split('\n');
    const lastLine = lines.at(-1);
    if (lastLine.trim() === '') lines.pop(); else lines[lines.length - 1] = lastLine;   // code on the `end` line stays in the script
    // common indentation
    let common = null;
    for (const l of lines) {
      if (!l.trim()) continue;
      const ws = /^[ \t]*/.exec(l)[0];
      if (common === null) common = ws;
      else { let k = 0; while (k < common.length && k < ws.length && common[k] === ws[k]) k++; common = common.slice(0, k); }
    }
    const cut = common?.length ?? 0;
    const text = lines.map((l) => (l.trim() ? l.slice(cut) : l.replace(/[ \t]+$/, '') === '' ? '' : l.slice(Math.min(cut, l.length)))).join('\n').replace(/\s+$/, '');
    M.scripts[w] = text; M.scriptAt[w] = { line: firstLine, cut };
    this.i = endTok.end;
    this.endOfLine(`the 'end' of '${w}'`);
    if (text.trim()) {
      const r = parseScript(text, {});
      for (const e of r.errors) {
        const l = this.loc(this.n, this.n); void l;
        this.errors.push({ code: 'script', line: firstLine + e.loc.line - 1, col: e.loc.col + (e.loc.line === 1 || true ? cut : 0), endLine: firstLine + e.loc.endLine - 1, endCol: e.loc.endCol + cut, message: this.fmt('script', { section: w, message: e.message }) });
        if (this.errors.length >= 100) throw new Stop();
      }
    }
  }

  /** `netlist` ... `end`: instances `ID = type(args)`; kept raw (type resolution needs the submodel library). */
  netlist(M, at) {
    this.endOfLine("'netlist'");
    M.instances = [];
    for (;;) {
      this.skipBlank();
      if (this.eof()) { this.err('eof', { what: 'netlist', line: this.lineOf(at) }, this.n, this.n); return; }
      const w0 = this.i, w = this.peekWord();
      if (w === 'end') { this.i += 3; this.endOfLine("the 'end' of 'netlist'"); return; }
      if (FUTURE_WORDS.includes(w) && !/^[ \t]*=(?!=)/.test(this.s.slice(this.i + w.length, this.i + w.length + 12))) { this.err('futureWord', { word: w }, w0, w0 + w.length); this.skipToEol(); continue; }
      let id;
      if (this.s[this.i] === "'" || this.s[this.i] === '"') id = this.readQuoted(); else id = this.readWord();
      if (!id) { this.err('expected', { what: 'an instance: ID = type(...)' }, w0, w0 + 1); this.skipToEol(); continue; }
      this.skipInline();
      if (this.s[this.i] !== '=') { this.err('expected', { what: `'=' after '${id}'` }, this.i, this.i + 1); this.skipToEol(); continue; }
      this.i++; this.skipInline();
      const t0 = this.i;
      let type = this.readWord();
      while (type && this.s[this.i] === '.' && isIdentStart(this.s[this.i + 1] ?? '')) { this.i++; type += `.${this.readWord()}`; }
      if (!type) { this.err('expected', { what: 'a component type' }, t0, t0 + 1); this.skipToEol(); continue; }
      this.skipInline();
      if (this.s[this.i] !== '(') { this.err('expected', { what: `'(' after '${type}'` }, this.i, this.i + 1); this.skipToEol(); continue; }
      this.i++;
      const args = this.readArgs('instance');
      this.endOfLine('the instance');
      M.instances.push({ id, type, typeAt: t0, idAt: w0, args });
      if (!M.instAt.has(id)) M.instAt.set(id, w0);
    }
  }
}

/* ----------------------------- resolution of instances (needs the library) ----------------------------- */
/**
 * Text names of parameters that share their name with a pin. `points.y` (the table) is always `values`; `harmonic_meter.f1` (nominal frequency) is `f1nom`
 * when the `f1` input pin exists (f1pin on), so that `f1=` names the pin and the nominal value is not lost; `f1nom` is accepted in any case.
 */
const TEXT_PARAM_ALIAS = { points: { y: 'values' }, harmonic_meter: { f1: 'f1nom' } };
const ALWAYS_ALIASED = { points: new Set(['y']) };
const textParamName = (type, k, ports = []) => { const a = TEXT_PARAM_ALIAS[type]?.[k]; return a && (ALWAYS_ALIASED[type]?.has(k) || ports.includes(k)) ? a : k; };
const paramOfTextName = (type, name) => Object.entries(TEXT_PARAM_ALIAS[type] ?? {}).find(([, a]) => a === name)?.[0] ?? name;
/** Pin prefix of each port count whose pins are numbered (u1..u<nin>, y1..y<nout>). */
const COUNT_PIN = { nin: 'u', nout: 'y' };
/**
 * Port counts left out of an instance whose numbered pins are named: `script(u1=a, u2=b, y1=c)` means nin = 2, nout = 1. Without this the engine's default
 * (1) applied and u2 was refused, while the editor's script starts with 2 inputs and 2 outputs. Only counts the type has and the text did not give.
 */
function inferCounts(type, named, given) {
  const out = {};
  for (const [key, prefix] of Object.entries(COUNT_PIN)) {
    if (!(key in (DESC[type]?.params ?? {})) || given[key] !== undefined) continue;
    const re = new RegExp(`^${prefix}([1-9]\\d*)$`);
    const n = Math.max(0, ...named.map((a) => Number(re.exec(a.name)?.[1] ?? 0)));
    if (n > 1) out[key] = String(n);
  }
  return out;
}
function resolveInstances(P, M, lib) {
  const comps = [], seen = new Set();
  for (const inst of M.instances ?? []) {
    const { id, type, args } = inst;
    if (seen.has(id)) P.err('dupId', { id }, inst.idAt, inst.idAt + id.length);
    seen.add(id);
    const pos = args.filter((a) => a.name === null), named = args.filter((a) => a.name !== null);
    const firstNamed = args.findIndex((a) => a.name !== null);
    if (firstNamed >= 0 && args.slice(firstNamed).some((a) => a.name === null)) { const a = args.slice(firstNamed).find((x) => x.name === null); P.err('posAfterNamed', {}, a.start, a.end); }
    let canon = type, spec = null, isSub = false, inferred = {};
    const key = subKeyOf(type) ?? (!DESC[type] && lib[type] ? type : null);
    if (key !== null) {
      if (!lib[key]) { P.err('unknownSub', { key }, inst.typeAt, inst.typeAt + type.length); continue; }
      canon = subTypeName(key); spec = subSpecOf(lib[key]); isSub = true;
    } else if (type === 'port') { P.err('portType', {}, inst.typeAt, inst.typeAt + type.length); continue; }
    else if (isDrawingType(type)) { P.err('drawingSyntax', {}, inst.typeAt, inst.typeAt + type.length); continue; }
    else if (LABEL_TYPES.includes(type)) { P.err('labelType', { type }, inst.typeAt, inst.typeAt + type.length); continue; }
    else if (FUTURE_WORDS.includes(type)) { P.err('futureWord', { word: type }, inst.typeAt, inst.typeAt + type.length); continue; }
    else if (!DESC[type]) { P.err('unknownType', { type }, inst.typeAt, inst.typeAt + type.length); continue; }
    else {
      const given = {};
      for (const a of named) if (structKeys(type).includes(a.name)) given[a.name] = isQuoted(a.text) ? unquote(a.text) : a.text;
      inferred = inferCounts(type, named, given);
      Object.assign(given, inferred);
      spec = builtinSpec(type, given);
    }
    // A parameter named like a pin is written with its text name (points: table `y` -> `values`; harmonic_meter with f1pin: nominal `f1` -> `f1nom`).
    const slots = [...spec.ports, ...spec.params.map((k) => textParamName(type, k, spec.ports))];
    if (!isSub && TEXT_PARAM_ALIAS[type]) for (const [k, alias] of Object.entries(TEXT_PARAM_ALIAS[type])) if (spec.params.includes(k) && !slots.includes(alias)) slots.push(alias);
    const ports = {}, params = {}, usedBy = new Set();
    const assign = (name, a) => {
      if (usedBy.has(name)) { P.err('argTwice', { name, type }, a.nameStart ?? a.start, a.end); return; }
      usedBy.add(name);
      if (spec.ports.includes(name)) {
        const t = a.text;
        if (isNetBare(t)) ports[name] = t;
        else if (isQuoted(t)) ports[name] = unquote(t);
        else P.err('badNet', { text: t }, a.start, a.end);
      } else if (STRING_PARAMS.has(name) && !isSub) {
        if (isQuoted(a.text)) {
          const value=unquote(a.text);
          if ((type === 'simple_c' || type === 'c_function' || type === 'sim_dsp') && (name === 'cSource' || name === 'cStamp' || name === 'cFiles') && value.startsWith('__eevl_utf8__')) {
            try { params[name]=decodeURIComponent(value.slice(13)); } catch { P.err('badString', {name}, a.start, a.end); }
          } else params[name]=value;
        }
        else if (/^[A-Za-z0-9_][A-Za-z0-9_.]*$/.test(a.text)) params[name] = a.text;
        else P.err('badString', { name }, a.start, a.end);
      } else params[paramOfTextName(type, name)] = isQuoted(a.text) ? unquote(a.text) : a.text;
    };
    pos.forEach((a, k) => {
      if (k >= slots.length) { if (k === slots.length) P.err('tooMany', { type, max: slots.length }, a.start, a.end); return; }
      assign(slots[k], a);
    });
    for (const a of named) {
      if (!slots.includes(a.name)) {
        P.err('unknownArg', { name: a.name, type, ports: spec.ports.join(', ') || '-', params: spec.params.join(', ') || '-' }, a.nameStart, a.nameStart + a.name.length);
        continue;
      }
      assign(a.name, a);
    }
    comps.push({ id, type: canon, params: { ...inferred, ...params }, ports });
  }
  return comps;
}

/** Assembles the JSON of one parsed model (root or submodel). */
function assemble(P, M, lib, isRoot) {
  const out = { format: MODEL_FORMAT, version: 1, name: M.nested ? (M.nameProp ?? M.name) : (M.nameProp ?? M.name), title: M.title, description: M.description };
  const params = { ...M.parameters };
  for (const hp of M.headerParams) {
    if (params[hp.name]) P.err('dupName', { name: hp.name, where: 'parameters' }, hp.at, hp.at + hp.name.length);
    try { params[hp.name] = { value: parseLiteral(hp.text) }; } catch { P.err('badLiteral', { name: hp.name, text: hp.text }, hp.valueAt, hp.valueAt + Math.max(1, hp.text.length)); }
  }
  out.constants = M.constants; out.parameters = params; out.states = M.states;
  if (M.probes.length) out.probes = M.probes;
  out.scripts = { init: M.scripts.init ?? '', functions: M.scripts.functions ?? '', post: M.scripts.post ?? '' };
  if (M.simulation || isRoot) out.simulation = M.simulation ?? {};
  // ports: header order, then ports declared only in the `ports` section
  const decl = new Map();
  for (const d of M.portDecls) { if (decl.has(d.name)) P.err('dupName', { name: d.name, where: 'ports' }, d.at, d.at + d.name.length); decl.set(d.name, d); }
  const portList = [];
  for (const h of M.headerPorts) {
    if (portList.some((p) => p.name === h.name)) { P.err('dupName', { name: h.name, where: 'the header' }, h.at, h.at + h.name.length); continue; }
    const d = decl.get(h.name);
    portList.push({ name: h.name, kind: d?.kind ?? 'e', net: d?.net ?? h.name });
  }
  for (const d of M.portDecls) if (!M.headerPorts.some((h) => h.name === d.name)) { if (M.headerPorts.length) P.warn('portUnknown', { name: d.name }, d.at, d.at + d.name.length); portList.push({ name: d.name, kind: d.kind, net: d.net }); }
  const comps = resolveInstances(P, M, lib);
  const ids = new Set(comps.map((c) => c.id));
  for (const p of portList) {
    let id = `PORT_${p.name}`;
    while (ids.has(id)) id += '_';
    ids.add(id);
    comps.push({ id, type: 'port', params: { name: p.name, portKind: p.kind }, ports: { [PORT_ID[p.kind]]: p.net } });
  }
  if (M.instances || comps.length) out.netlist = { components: comps };
  out.external = M.external ?? { ports: [], symbol: {} };
  if (out.external.sep) { out.sep = out.external.sep; out.external = { ports: out.external.ports, symbol: out.external.symbol }; }   // perfil SEP declarado: em `sub.sep`
  out.submodels = {};
  const layout = {};
  for (const [id, L] of Object.entries(M.layout)) {
    if (!ids.has(id)) P.warn('layoutUnknown', { id }, M.layoutAt[id], M.layoutAt[id] + id.length);
    layout[id] = L;
  }
  if (Object.keys(layout).length) out.layout = layout;
  if (M.wiring && (M.wiring.wires.length || M.wiring.labels.length || M.wiring.junctions.length)) out.wiring = M.wiring;
  if (M.drawings) {
    const drawingRegistry = createFastSimRegistry();
    const used = new Set([...ids, ...(M.wiring?.labels ?? []).map((label) => label.id)]);
    out.drawings = [];
    for (const {component, at, end} of M.drawings) {
      try {
        if (used.has(component.id)) { P.err('dupId', {id: component.id}, at, end); continue; }
        const single = {format: FORMAT, ...emptyState('fastsim'), components: [component]};
        out.drawings.push(fromJSON(single, drawingRegistry).toJSON().components[0]);
        used.add(component.id);
      } catch { P.err('drawingSyntax', {}, at, end); }
    }
  }
  return out;
}

/**
 * Parses model text into an `eevl-fastsim-model` (netlist form; docs/FAST-SIM-TEXT.md).
 * @param {string} text
 * @param {{lang?:'en'|'pt-BR'|'es', validate?:boolean}} [opts]  `validate` (default true) runs `validateModel` and reports its findings as warnings
 * @returns {{ok:boolean, model:object|null, errors:Array<{line,col,message,code}>, warnings:Array}}
 */
export function parseModelText(text, opts = {}) {
  const P = new TextParser(text, opts);
  const M = P.parse();
  let model = null;
  if (M) {
    try {
      const lib = {};
      const subs = {};
      const KEYS = new Set();
      for (const S of M.models) {
        if (!KEY_RE.test(S.name)) P.err('badName', { name: S.name }, S.nameAt, S.nameAt + S.name.length);
        else if (DESC[S.name] || S.name === 'port' || LABEL_TYPES.includes(S.name)) P.err('libReserved', { name: S.name }, S.nameAt, S.nameAt + S.name.length);
        else if (KEYS.has(S.name)) P.err('dupName', { name: S.name, where: 'the model definitions' }, S.nameAt, S.nameAt + S.name.length);
        KEYS.add(S.name);
        const portNames = [...S.headerPorts.map((h) => h.name), ...S.portDecls.map((d) => d.name).filter((n) => !S.headerPorts.some((h) => h.name === n))];
        lib[S.name] = { _spec: true, ports: portNames, params: [...Object.keys(S.parameters), ...S.headerParams.map((h) => h.name)] };
      }
      const libView = Object.fromEntries(Object.entries(lib).map(([k, v]) => [k, { _view: v }]));
      void libView;
      // resolveInstances works with listSubPorts()/parameters of JSON-like submodels; build light views from the parsed headers
      const light = Object.fromEntries(M.models.map((S) => [S.name, {
        netlist: { components: lib[S.name].ports.map((n) => ({ id: `PORT_${n}`, type: 'port', params: { name: n, portKind: (S.portDecls.find((d) => d.name === n)?.kind) ?? 'e' } })) },
        parameters: Object.fromEntries([...Object.entries(S.parameters), ...S.headerParams.map((h) => [h.name, { value: h.text }])]),
      }]));
      model = assemble(P, M, light, true);
      for (const S of M.models) { const sub = assemble(P, S, light, false); subs[S.name] = sub; }
      model.submodels = subs;
      model.name = M.nameProp ?? M.name;
      for (const [k, s] of Object.entries(subs)) if (!M.models.find((x) => x.name === k)?.nameProp) s.name = k;
    } catch (e) { if (!(e instanceof Stop)) throw e; model = null; }
  }
  const errors = P.errors.sort((a, b) => a.line - b.line || a.col - b.col);
  if (!errors.length && model && opts.validate !== false) {
    let v;
    try { v = validateModel(model); } catch (e) { v = { errors: [String(e?.message ?? e)], warnings: [] }; }
    const at = (msg) => {
      const m = /^([^.:/\s]+)[./:]/.exec(msg);
      const pos = m ? M.instAt.get(m[1]) : undefined;
      return pos !== undefined ? P.loc(pos, pos + m[1].length) : P.loc(0, 0);
    };
    for (const msg of [...(v.errors ?? []), ...(v.warnings ?? [])]) {
      const l = at(msg);
      P.warnings.push({ code: 'validate', line: l.line, col: l.col, endLine: l.endLine, endCol: l.endCol, message: msg });
    }
  }
  return { ok: errors.length === 0 && model !== null, model: errors.length ? null : model, errors, warnings: P.warnings };
}

/* ============================================================================================================================
 *  PRINTER
 * ========================================================================================================================== */
const fmtNum = (v) => (v === Infinity ? 'inf' : v === -Infinity ? '-inf' : String(v));
const fmtLit = (v) => (typeof v === 'number' ? fmtNum(v) : fmtValue(v));
const netText = (n) => (isNetBare(String(n)) ? String(n) : quote(n));
const idText = (id) => (isIdent(id) ? id : quote(id));

/** Net id -> text name for the netlist derived from a diagram: ground '0', port names, labels, then n1, n2... in order of appearance. */
function nameDiagramNets(m, reg, comps) {
  const { state } = fromJSON(m.diagram, reg);
  const nets = computeNets(state, reg);
  const byId = new Map(nets.map((n) => [n.id, n]));
  const used = new Set(), names = new Map();
  const claim = (netId, wanted) => {
    if (names.has(netId) || !wanted) return;
    let name = wanted, k = 2;
    while (used.has(name)) name = `${wanted}_${k++}`;
    used.add(name); names.set(netId, name);
  };
  const GROUND = { ground: '0', mech_ground: 'gnd_m', thermal_ground: 'gnd_th' };
  for (const c of comps) if (GROUND[c.type]) for (const net of Object.values(c.ports)) if (!names.has(net)) { names.set(net, GROUND[c.type]); used.add(GROUND[c.type]); }
  // a named meter publishes its signal under its name: its net keeps that name in the text (other nets never take it)
  for (const c of comps) { const nm = meterSignalName(c); if (nm && c.ports[METER_SIGNAL_PORT[c.type]] === nm && !used.has(nm)) { used.add(nm); names.set(nm, nm); } }
  for (const c of comps) if (c.type === 'port') { const nm = String(c.params?.name ?? ''); if (!GROUND_ALIASES.has(nm) && isIdent(nm)) for (const net of Object.values(c.ports)) claim(net, nm); }
  for (const n of nets) for (const l of n.labels ?? []) if (isIdent(l.name) && !GROUND_ALIASES.has(l.name)) claim(n.id, l.name);
  for (const n of nets) for (const name of n.names ?? []) if (isIdent(name) && !GROUND_ALIASES.has(name)) claim(n.id, name);   // names kept apart from the drawing (`netNames`)
  let k = 1;
  const fresh = () => { let nm; do { nm = `n${k++}`; } while (used.has(nm)); used.add(nm); return nm; };
  for (const c of comps) for (const net of Object.values(c.ports)) if (!names.has(net)) names.set(net, fresh());
  void byId;
  return names;
}

/** The netlist of a model as printed: {instances:[component], ports:[{name,kind,net}]} with text net names. */
function printableNetlist(m, reg) {
  if (!isObj(m.netlist) && !isObj(m.diagram)) return { instances: [], ports: [], diagramMode: false };
  const diagramMode = !isObj(m.netlist);
  const nl = toNetlist(m, reg);
  let names = null;
  if (diagramMode) names = nameDiagramNets(m, reg, nl.components);
  const rename = (n) => (names ? names.get(n) : String(n));
  const instances = [], ports = [];
  for (const c of nl.components) {
    const cports = Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, rename(n)]));
    if (c.type === 'port') {
      const kind = ['e', 'm', 'th', 'in', 'out'].includes(c.params?.portKind) ? c.params.portKind : 'e';
      ports.push({ name: String(c.params?.name ?? ''), kind, net: Object.values(cports)[0], srcId: c.id });
    } else instances.push({ ...c, ports: cports });
  }
  // ids the parser gives to the port components (`PORT_<name>`), so that layout and wires can refer to them
  const taken = new Set(instances.map((c) => c.id));
  for (const p of ports) { let id = `PORT_${p.name}`; while (taken.has(id)) id += '_'; taken.add(id); p.id = id; }
  return { instances, ports, diagramMode };
}

function instanceLine(c, subs) {
  const key = subKeyOf(c.type);
  let spec;
  if (key !== null) spec = subs[key] ? subSpecOf(subs[key]) : null;
  else spec = builtinSpec(c.type, c.params ?? {});
  const portIds = spec ? spec.ports : [];
  const parts = [];
  for (const p of [...portIds.filter((p) => c.ports[p] !== undefined), ...Object.keys(c.ports).filter((p) => !portIds.includes(p))]) parts.push(`${p}=${netText(c.ports[p])}`);
  const order = [...(spec?.params ?? []), ...Object.keys(c.params ?? {}).filter((k) => !(spec?.params ?? []).includes(k))];
  for (const k of order) {
    const v = c.params?.[k];
    if (v === undefined) continue;
    const dflt = spec?.defaults?.[k];
    const preserve = (c.type === 'simple_c' || c.type === 'c_function' || c.type === 'sim_dsp') && (k === 'cSource' || k === 'cStamp' || k === 'cFiles');
    const s = typeof v === 'string' ? (preserve ? '__eevl_utf8__' + encodeURIComponent(v) : v.trim()) : Array.isArray(v) ? fmtValue(v) : typeof v === 'boolean' ? (v ? '1' : '0') : fmtNum(v);
    if (dflt !== undefined && paramDefault(dflt) === s) continue;
    parts.push(`${key === null ? textParamName(c.type, k, portIds) : k}=${STRING_PARAMS.has(k) && key === null ? quote(oneLine(s)) : s === '' ? "''" : oneLine(s)}`);
  }
  return `${idText(c.id)} = ${key !== null ? subTypeName(key) : c.type}(${parts.join(', ')})`;
}

function layoutOf(m, instances, ports = []) {
  const out = [];
  const ids = new Map(instances.map((c) => [c.id, c.id]));
  for (const p of ports) ids.set(p.srcId, p.id);   // port components are written as PORT_<name>
  if (isObj(m.diagram) && !isObj(m.netlist)) {
    for (const c of m.diagram.components ?? []) if (ids.has(c.id)) out.push([ids.get(c.id), { x: c.position?.x ?? 0, y: c.position?.y ?? 0, rotation: c.rotation ?? 0, mirror: !!c.mirror }]);
  } else if (isObj(m.layout)) {
    const valid = new Set(ids.values());
    for (const id of Object.keys(m.layout)) { const L = m.layout[id]; if (valid.has(id) && L) out.push([id, { x: L.x, y: L.y, rotation: L.rotation ?? 0, mirror: !!L.mirror }]); }
  }
  return out;
}

/**
 * The names of the nets written in a text (`flat`: the netlist of the text, one net name per pin) go to the drawing `d` (`netNames`) when the topology is the same and the
 * drawing is patched, not drawn again: the net of the drawing that has the pins of a net of the text takes its name; a net the text leaves with an automatic name has none. A name that a
 * label shows stays in the label; an anchor that already carries the name is kept as it is. Changes `d` in place.
 */
function syncNetNames(d, flat, reg, before) {
  const { state } = fromJSON(d, reg), nameAt = new Map(), was = new Map(), out = [], seen = new Set();
  const read = (f, m) => { for (const c of f.components ?? []) for (const [port, net] of Object.entries(c.ports ?? {})) m.set(`${c.id}.${port}`, String(net)); };
  read(flat, nameAt); read(before, was);
  if ([...nameAt].every(([k, v]) => was.get(k) === v)) return;   // no name changed in the text: the drawing stays as it is
  for (const n of computeNets(state, reg)) {
    const pins = n.ports.map((p) => `${p.componentId}.${p.portId}`).filter((k) => nameAt.has(k)), name = pins.length ? nameAt.get(pins[0]) : null;
    if (name && pins.length >= 2 && isIdent(name) && !GROUND_ALIASES.has(name)) {   // the labels of the net show the name that the text gives it
      for (const l of n.labels) if (l.name !== name) { const c = d.components.find((x) => x.id === l.componentId); if (c) c.params = { ...c.params, [reg.getType(c.type).netLabel.param]: name }; }
    }
    if (n.ports.some((p) => state.components.find((c) => c.id === p.componentId)?.type === 'port')) continue;   // a port gives the net its name
    if (!name || pins.length < 2 || !isIdent(name) || GROUND_ALIASES.has(name) || /^n?\d+$/i.test(name) || seen.has(name) || n.labels.length) continue;
    seen.add(name);
    out.push((d.netNames ?? []).find((x) => x.name === name && pins.includes(x.pin)) ?? { name, pin: pins[0] });
  }
  if (out.length) d.netNames = out; else delete d.netNames;
}

/** Lines of the `wires` section of a diagram model: labels, junctions and wires with stable ids (docs/FAST-SIM-TEXT.md section 10). */
function wireLines(m, reg, ports) {
  const d = m.diagram, out = [], idOf = new Map(ports.map((p) => [p.srcId, p.id]));
  const nm = (id) => idOf.get(id) ?? id;
  const pt = (p) => `(${fmtNum(p.x)}, ${fmtNum(p.y)})`;
  const ep = (e) => (e.componentId !== undefined ? `${nm(e.componentId)}.${e.portId}` : e.junctionId !== undefined ? e.junctionId : pt(e.point));
  for (const c of d.components ?? []) {
    if (!LABEL_TYPES.includes(c.type)) continue;
    const name = c.params?.[reg.getType(c.type).netLabel.param];
    out.push(`label ${c.id} ${c.type} ${quote(name)} at ${pt(c.position)}${c.rotation ? ` rot ${c.rotation}` : ''}${c.mirror ? ' mirror' : ''}`);
  }
  for (const j of d.junctions ?? []) out.push(`junction ${j.id} at ${pt(j.position)}`);
  for (const w of d.wires ?? []) out.push(`${w.id} from ${ep(w.from)} to ${ep(w.to)}${w.vertices?.length ? ` via ${w.vertices.map(pt).join(' ')}` : ''}`);
  return out;
}

function printOne(m, reg, subs, { key, isRoot, wires = false }) {
  const L = [];
  const I = (n, s) => `${'  '.repeat(n)}${s}`;
  const base = isRoot ? 1 : 2;
  const nl = printableNetlist(m, reg);
  const name = isRoot ? String(m.name || 'model') : key;
  const nameTxt = isRoot ? (/^[A-Za-z_][A-Za-z0-9_.\-]*$/.test(name) ? name : quote(name)) : name;
  const head = nl.ports.length ? `(${nl.ports.map((p) => p.name).join(', ')})` : '';
  L.push(I(base - 1, `model ${nameTxt}${head}`));
  if (!isRoot && m.name && m.name !== key) L.push(I(base, `name ${quote(oneLine(m.name))}`));
  for (const f of ['title', 'description']) for (const [lang, t] of Object.entries(m[f] ?? {})) if (/^[A-Za-z][A-Za-z0-9-]*$/.test(lang) && typeof t === 'string') L.push(I(base, `${f} ${lang} ${quote(oneLine(t))}`));
  if (nl.ports.length) {
    L.push(I(base, 'ports'));
    for (const p of nl.ports) L.push(I(base + 1, `${KIND_WORD[p.kind]} ${p.name}${String(p.net) !== p.name ? `=${netText(p.net)}` : ''}`));
    L.push(I(base, 'end'));
  }
  const cons = Object.entries(m.constants ?? {});
  if (cons.length) { L.push(I(base, 'constants')); for (const [k, v] of cons) L.push(I(base + 1, `${k} = ${fmtLit(paramValueOf(v))}`)); L.push(I(base, 'end')); }
  const pars = Object.entries(m.parameters ?? {});
  if (pars.length) {
    L.push(I(base, 'parameters'));
    for (const [k, p] of pars) {
      const unit = isObj(p) && p.unit ? `[${p.unit}]` : '', desc = isObj(p) && p.description ? oneLine(p.description) : '';
      const c = [unit, desc].filter(Boolean).join(' ');
      L.push(I(base + 1, `${k} = ${fmtLit(paramValueOf(p))}${c ? `   % ${c}` : ''}`));
    }
    L.push(I(base, 'end'));
  }
  const sts = Object.entries(m.states ?? {});
  if (sts.length) { L.push(I(base, 'states')); for (const [k, e] of sts) L.push(I(base + 1, `${k} = ${oneLine(e)}`)); L.push(I(base, 'end')); }
  const prs = Array.isArray(m.probes) ? m.probes : [];
  if (prs.length) { L.push(I(base, 'probes')); for (const p of prs) L.push(I(base + 1, `${p.name} = ${p.net}${Array.isArray(p.vars) && p.vars.length ? ':' + p.vars.join(',') : ''}`)); L.push(I(base, 'end')); }
  const script = (w) => {
    const t = String(m.scripts?.[w] ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (!t.trim()) return;
    L.push(I(base, w));
    for (const ln of t.split('\n')) L.push(ln.trim() ? I(base + 1, ln) : '');
    L.push(I(base, 'end'));
  };
  script('init'); script('functions');
  if (nl.instances.length) { L.push(I(base, 'netlist')); for (const c of nl.instances) L.push(I(base + 1, instanceLine(c, subs))); L.push(I(base, 'end')); }
  script('post');
  if (isObj(m.simulation) && Object.keys(m.simulation).length) {
    const keys = [...SIM_KEYS.filter((k) => k in m.simulation), ...Object.keys(m.simulation).filter((k) => !SIM_KEYS.includes(k) && !RETIRED_SIM_KEYS.includes(k))];
    L.push(I(base, `simulation ${keys.map((k) => `${k}=${typeof m.simulation[k] === 'boolean' || typeof m.simulation[k] === 'string' ? m.simulation[k] : fmtNum(m.simulation[k])}`).join(' ')}`));
  }
  const lay = layoutOf(m, nl.instances, nl.ports);
  if (lay.length) {
    L.push(I(base, 'layout'));
    for (const [id, p] of lay) L.push(I(base + 1, `${idText(id)} at (${fmtNum(p.x)}, ${fmtNum(p.y)})${p.rotation ? ` rot ${fmtNum(p.rotation)}` : ''}${p.mirror ? ' mirror' : ''}`));
    L.push(I(base, 'end'));
  }
  if (wires && isObj(m.diagram)) {
    const wl = wireLines(m, reg, nl.ports);
    if (wl.length) { L.push(I(base, 'wires')); for (const t of wl) L.push(I(base + 1, t)); L.push(I(base, 'end')); }
  }
  const drawings = isObj(m.diagram) ? m.diagram.components?.filter(isDrawing) : m.drawings;
  if (drawings?.length) {
    L.push(I(base, 'drawings'));
    for (const item of drawings) L.push(I(base + 1, JSON.stringify(item)));
    L.push(I(base, 'end'));
  }
  const ext = m.external;
  const sepOf = (e) => (isObj(e?.sep) ? e.sep : null) ?? (isObj(m.sep) ? m.sep : null);   // o perfil SEP declarado fica em `sub.sep` (e, lido do texto, em `external.sep`)
  const sep = sepOf(ext);
  if (isObj(ext) && ((ext.ports ?? []).length || ext.symbol?.label || sep)) {
    L.push(I(base, 'external'));
    for (const p of ext.ports ?? []) if (SIDE_WORD[p.side]) L.push(I(base + 1, `port ${p.id} ${SIDE_WORD[p.side]}${Number.isInteger(p.order) ? ` ${p.order}` : ''}`));
    if (ext.symbol?.label) L.push(I(base + 1, `symbol label ${quote(oneLine(ext.symbol.label))}`));
    for (const kind of ['analyses', 'representations']) if (Array.isArray(sep?.[kind]) && sep[kind].length) L.push(I(base + 1, `sep ${kind} ${sep[kind].filter((x) => /^[A-Za-z0-9_-]+$/.test(x)).join(' ')}`));
    L.push(I(base, 'end'));
  }
  if (!isRoot) L.push(I(base - 1, 'end'));
  return L;
}

/** Model JSON -> text (diagram models print the netlist derived from their connectivity plus a `layout` section; wires only with `{wires: true}`). */
export function printModelText(model, opts = {}) {
  const subs = model.submodels ?? {};
  const reg = createFastSimRegistry(subs);
  const wires = !!opts.wires;
  const lines = printOne(model, reg, subs, { key: null, isRoot: true, wires });
  for (const [k, s] of Object.entries(subs)) lines.push('', ...printOne(s, reg, subs, { key: k, isRoot: false, wires }));
  lines.push('end');
  return `${lines.join('\n')}\n`;
}

/* ============================================================================================================================
 *  TEXT -> EXISTING MODEL (merge policy, docs/FAST-SIM-TEXT.md section 3)
 * ========================================================================================================================== */
const canonType = (t) => { const k = subKeyOf(t); return k !== null ? t : t; };
/** Connectivity signature of a netlist: instances by id (+type, structural parameters), ports by name, and the partition of pins into nets.
 *  Nets named '0'/'gnd' or holding a ground component (per domain) are the reference net of their domain. */
function topologySignature(nl) {
  const comps = new Map(), pin = new Map();
  const GR = { ground: '@0', mech_ground: '@m', thermal_ground: '@th' };
  const groundOf = new Map();
  for (const c of nl.components) if (GR[c.type]) for (const n of Object.values(c.ports ?? {})) groundOf.set(String(n), GR[c.type]);
  for (const c of nl.components) {
    if (GR[c.type]) continue;   // ground symbols only mark reference nets (the diagram draws one per pin), they are not part of the signature
    const id = c.type === 'port' ? `port:${c.params?.name}` : c.id;
    const sv = (k) => c.params?.[k] ?? (k === 'layout' ? 'normal' : k === 'mode' && c.type === 'latch' ? 'latch' : k === 'mode' && c.type === 'counter' ? 'up' : k === 'dimension' && c.type === 'lut' ? '1' : undefined);   // the integrator's layout decides its pins; absent = normal (the latch's mode: absent = latch)
    const on = (k) => (EXT_KEYS.has(k) ? ([true, 'true'].includes(c.params?.[k]) ? 'true' : undefined) : sv(k));   // external control of R, L, C: off and absent are the same pins
    const sp = structKeys(c.type).filter((k) => on(k) !== undefined && c.type !== 'port').map((k) => `${k}=${k === 'signs' ? String(c.params[k]).length : String(on(k))}`).join(',');
    comps.set(id, `${canonType(c.type)}${c.type === 'port' ? `/${c.params?.portKind ?? 'e'}` : ''}|${sp}`);
    for (const [p, net] of Object.entries(c.ports ?? {})) pin.set(`${id}.${c.type === 'port' ? 'p' : p}`, GROUND_ALIASES.has(String(net)) ? '@0' : (groundOf.get(String(net)) ?? String(net)));
  }
  const groups = new Map();
  for (const [k, net] of pin) { if (!groups.has(net)) groups.set(net, []); groups.get(net).push(k); }
  const nets = [...groups.entries()].filter(([net, pins]) => net.startsWith('@') || pins.length > 1).map(([net, pins]) => `${net.startsWith('@') ? `${net} ` : ''}${pins.sort().join(' ')}`).sort();
  return { comps: [...comps.entries()].map(([k, v]) => `${k}:${v}`).sort(), nets };
}
/** True when two netlists ({components}) have the same instances, types and pin connectivity (net names are free; reference nets are merged). */
export function sameTopology(a, b) {
  const A = topologySignature(a), B = topologySignature(b);
  return JSON.stringify(A) === JSON.stringify(B);
}

const normalizedParams = (c, subs) => {
  const key = subKeyOf(c.type);
  const spec = key !== null ? (subs[key] ? subSpecOf(subs[key]) : null) : builtinSpec(c.type, c.params ?? {});
  const out = {};
  for (const k of spec?.params ?? []) out[k] = c.params?.[k] !== undefined ? String(c.params[k]).trim() : spec.defaults?.[k];
  return out;
};

/** Patches the diagram's component parameters / positions in place (diagram is a clone). Returns the number of changed parameters. */
function patchDiagram(diagram, parsedModel, reg, subs) {
  let changed = 0;
  const byId = new Map((parsedModel.netlist?.components ?? []).map((c) => [c.id, c]));
  for (const dc of diagram.components) {
    const pc = byId.get(dc.id);
    const meter = pc && METER_SIGNAL_PORT[dc.type] ? canonicalMeterParams(pc.type, pc.params ?? {}) : null;
    if (meter) {
      // a meter's editor parameters are its drawing (booleans, style, name): rebuilt from the canonical sensor, as buildDiagram does (the circle's
      // output is on when its signal port is connected); the reference (circle / differential) follows the canonical grounded flag
      if ((meter.symbolStyle === 'circle' || meter.symbolStyle === 'differential') && pc.ports?.[METER_SIGNAL_PORT[dc.type]] !== undefined) meter.output = true;
      for (const [k, v] of Object.entries(meter)) if (k in (reg.getType(dc.type).params ?? {}) && JSON.stringify(dc.params[k]) !== JSON.stringify(v)) { dc.params[k] = v; changed++; }
      for (const [k, spec] of Object.entries(reg.getType(dc.type).params ?? {})) {   // an analysis the text no longer asks for goes back to its default
        if (/^analysis/.test(k) && !(k in meter) && dc.params[k] !== spec.default) { dc.params[k] = spec.default; changed++; }
      }
    } else if (pc) {
      const d = reg.getType(dc.type), norm = normalizedParams(pc, subs);
      for (const k of Object.keys(d.params ?? {})) {
        const want = norm[k] !== undefined ? String(norm[k]) : (pc.params?.[k] !== undefined ? String(pc.params[k]) : undefined);
        if (want === undefined) continue;
        if (d.params[k].type === 'boolean') {   // text writes booleans as 1 / 0 (or true / false): the diagram keeps a real boolean
          const on = !['', '0', 'false'].includes(want.trim().toLowerCase());
          if (dc.params[k] !== on) { dc.params[k] = on; changed++; }
          continue;
        }
        if (String(dc.params[k]) !== want) { dc.params[k] = want; changed++; }
      }
    }
    if (pc && (dc.disabled === true) !== (pc.disabled === true)) { if (pc.disabled) dc.disabled = true; else delete dc.disabled; changed++; }
    if (pc && (dc.bypass === true) !== (pc.bypass === true)) { if (pc.bypass) dc.bypass = true; else delete dc.bypass; changed++; }
    if (pc && (dc.group ?? '') !== (pc.group ?? '')) { if (pc.group) dc.group = pc.group; else delete dc.group; changed++; }
    const L = parsedModel.layout?.[dc.id];
    if (L) {
      if (dc.position.x !== L.x || dc.position.y !== L.y) { dc.position = { x: L.x, y: L.y }; changed++; }
      if ((dc.rotation ?? 0) !== L.rotation) { dc.rotation = L.rotation; changed++; }
      if (!!dc.mirror !== !!L.mirror) { dc.mirror = !!L.mirror; changed++; }
    }
  }
  return changed;
}

const place = (c) => JSON.stringify([c.position, c.rotation ?? 0, !!c.mirror]);
/** Components of both drawings that are not in the same place. */
function movedComponents(before, after) {
  const was = new Map(before.components.map((c) => [c.id, place(c)]));
  return after.components.filter((c) => was.has(c.id) && was.get(c.id) !== place(c) && !isDrawing(c)).map((c) => c.id);
}
/** The wires of the parts that moved follow them with the least change, as in a drag on the Canvas: a wire is always horizontal and vertical runs. */
function followMoved(before, after, reg) {
  const straight = (pts) => pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);
  const moved = new Set(movedComponents(before, after)), attached = (e) => e?.componentId !== undefined && moved.has(e.componentId);
  for (const w of after.wires ?? []) {
    if (!attached(w.from) && !attached(w.to)) continue;
    const at = (s, e) => endpointPosition(s, reg, e), vertices = w.vertices ?? [], a = at(after, w.from), b = at(after, w.to);
    const a0 = at(before, w.from), b0 = at(before, w.to);
    if (!a || !b || !a0 || !b0 || straight([a, ...vertices, b])) continue;   // the text already has a path for the new position
    let pts = followEnds([a0, ...vertices, b0], a, b);
    if (!straight(pts)) pts = orthogonalizePath(pts);
    w.vertices = pts.slice(1, -1).map((p) => ({ x: p.x, y: p.y }));
  }
}
/** The same for the wires written in a text (`wiring`), whose parts moved since the drawing `before`. */
function followWiring(before, src, reg) {
  const doc = { junctions: (src.wiring.junctions ?? []).map((j) => ({ id: j.id, position: { x: j.x, y: j.y } })), wires: (src.wiring.wires ?? []).map((w) => ({ from: w.from, to: w.to, vertices: w.via ?? [] })),
    components: before.components.map((c) => { const L = src.layout?.[c.id]; return L ? { ...c, position: { x: L.x, y: L.y }, rotation: L.rotation ?? 0, mirror: !!L.mirror } : c; }) };
  followMoved({ ...before, junctions: doc.junctions }, doc, reg);
  const wires = (src.wiring.wires ?? []).map((w, i) => (doc.wires[i].vertices === (w.via ?? doc.wires[i].vertices) ? w : { ...w, via: doc.wires[i].vertices }));
  return wires.some((w, i) => w !== src.wiring.wires[i]) ? { ...src, wiring: { ...src.wiring, wires } } : src;
}
/** What the drawings of a model already break of the rules of the domains (an older file): warnings, `where` as in mergeTextIntoModel. Nothing is changed. */
export function modelIrregularities(model) {
  const reg = createFastSimRegistry(model.submodels ?? {});
  return [['model', model], ...Object.entries(model.submodels ?? {}).map(([k, s]) => [`submodel ${k}`, s])]
    .flatMap(([where, m]) => (isObj(m.diagram) ? drawnIrregularities(m.diagram, reg).map((d) => ({ ...d, where })) : []));
}
function drawnIrregularities(diagram, reg) {
  try { return irregularities(diagram, reg); } catch (e) { if (e?.name !== 'EditorError') throw e; return []; }   // a drawing that cannot be read is reported when it is loaded
}

/**
 * Applies parsed text to an existing model without mutating either. Policy (docs/FAST-SIM-TEXT.md section 3):
 *  - tables, scripts, simulation settings, external layout and titles always come from the text;
 *  - the text netlist is authoritative for connectivity. If the model has a `diagram` and the text has the same topology (same
 *    instances/types/connectivity) and no `wires` section, the diagram is kept and only its parameters and positions are patched
 *    (`mode: 'patched'`; wires, junctions and labels stay);
 *  - otherwise the diagram is rebuilt with the shared auto-layout (assets/js/editor/auto-layout.js): components that exist keep their
 *    placement, unchanged nets keep their wires, new components are placed next to their neighbours and only the affected nets are
 *    re-routed (`mode: 'relaid'` when a diagram existed, `'generated'` when there was none). The result is checked to reproduce exactly
 *    the connectivity of the text. A `wires` section in the text is the previous drawing that is restored first.
 *  - parts moved by the text have their wires routed again (the other wires stay), and the wires that the move would leave against a rule of the
 *    domains as well; a rule that the drawing already broke does not count, and is reported (`irregular-drawing`). `opts.moves: 'keep'`: the
 *    positions come from the Canvas, which has already settled its wires, and they are kept as they are;
 *  - if the layout fails, or if there is no drawing without a new violation of a hard rule (diagnostic of severity 'error', such as
 *    `domain-impossible` or `shaft-impossible`), nothing is drawn: the text netlist, which is valid and can be simulated, is stored without diagram (`mode: 'netlist'`, `layout.refused`), and the
 *    diagnostic says why. `model` is never changed, so whoever has a drawing on the screen can keep it (the Text tab does).
 * Submodels follow the same rule one by one. `opts.router` selects the router ('grid' default, 'pair').
 * `layout.rerouted`: wires written in the text were drawn in another way (fastsim-sync.js, writeDrawnWires, puts them in the text).
 * @returns {{model:object, mode:'patched'|'relaid'|'generated'|'netlist'|'text', topologyChanged:boolean, changes:number, layout:{placed:number, netsRouted:number, labelsAdded:number, diagnostics:object[], refused:boolean}, warnings:string[]}}
 */
export function mergeTextIntoModel(model, parsed, opts = {}) {
  const P = isObj(parsed) && 'model' in parsed ? parsed.model : parsed;
  const warnings = [];
  const fresh = clone(P);
  const old = model ? clone(model) : null;
  const subsOld = old?.submodels ?? {};
  const regOld = createFastSimRegistry(subsOld);
  let topologyChanged = false, changes = 0, allPatched = true, failed = false;
  const layout = { placed: 0, netsRouted: 0, labelsAdded: 0, diagnostics: [], refused: false };
  const subsNew = fresh.submodels ?? {};
  let regNew;
  const frame = (sub) => JSON.stringify([sub?.external?.ports ?? [], sub?.external?.symbol?.width, sub?.external?.symbol?.height]);
  const symbolsMoved = Object.keys(subsNew).some((k) => k in subsOld && frame(subsNew[k]) !== frame(subsOld[k]));
  const keepDrawings = (diagram, src, dst) => {
    const source = src.drawings ?? dst?.diagram?.components?.filter(isDrawing) ?? [];
    const components = diagram.components.filter((c) => !isDrawing(c));
    if (!source.length && components.length === diagram.components.length) return diagram;
    const used = new Set(components.map((c) => c.id));
    for (const drawing of source) {
      let id = drawing.id;
      while (used.has(id)) id += '_';
      used.add(id);
      components.push(id === drawing.id ? drawing : {...drawing, id});
    }
    regNew ??= createFastSimRegistry(subsNew);
    return fromJSON({...diagram, components}, regNew).toJSON();
  };
  const refuse = (next, diagnostics, where) => {   // the drawing breaks a hard rule (a wire over a shaft): it is never installed
    failed = layout.refused = true;
    layout.diagnostics.push(...diagnostics.map((d) => ({ ...d, where })));   // without a drawing, what else it could not keep does not matter
    next.diagram = null; delete next.wiring;
    return next;
  };
  /** The wires of the parts that the text moved are routed again: the diagram to install, or null after a refusal (`refused` has the reasons). */
  const settle = (before, after, reg, wiresOf, pinsMoved = false) => {
    if (opts.moves === 'keep') return { diagram: after };
    const moved = movedComponents(before, after);
    if (!moved.length && !wiresOf && !pinsMoved) return { diagram: after };
    const own = moved.length ? wiresOfComponents(after, reg, moved) : [];
    const r = settleDiagram({ registry: reg, before, beforeRegistry: regOld, after, reroute: wiresOf ? own.filter(wiresOf) : own });
    if (r.status === 'refused') return { diagram: null, refused: r.diagnostics };
    if (r.status === 'rerouted') layout.rerouted = true;
    return { diagram: r.document };
  };
  const rebuild = (dst, src, where) => {
    const next = { ...src };
    try {
      const drawn = src.wiring && dst && isObj(dst.diagram) ? followWiring(dst.diagram, src, regOld) : src;
      if (drawn !== src) layout.rerouted = true;
      const r = buildDiagram({ model: drawn, previous: dst && isObj(dst.diagram) ? dst.diagram : null, subs: subsNew, router: opts.router ?? 'grid', hierarchy: opts.hierarchy === true });
      if (opts.hierarchy === true) (layout.hierarchyTrials ??= []).push({where, trial: r.stats.hierarchyTrial ?? null});
      const errors = r.diagnostics.filter((d) => d.severity === 'error');   // without a drawing, what else it could not keep does not matter
      for (const w of r.warnings) warnings.push(`${where}: ${w}`);
      if (errors.length) return refuse(next, errors, where);
      if (src.wiring && dst && isObj(dst.diagram)) {   // the text has the wires too: the ones it did not change follow the parts it moved
        const wire = (w) => JSON.stringify([w.from, w.to, w.vertices]), was = new Map(dst.diagram.wires.map((w) => [w.id, wire(w)])), now = new Map(r.diagram.wires.map((w) => [w.id, wire(w)]));
        const s = settle(dst.diagram, r.diagram, regNew ??= createFastSimRegistry(subsNew), (id) => was.get(id) === now.get(id));
        if (!s.diagram) return refuse(next, s.refused, where);
        r.diagram = s.diagram;
      }
      layout.diagnostics.push(...[...r.diagnostics, ...drawnIrregularities(r.diagram, regNew ??= createFastSimRegistry(subsNew))].map((d) => ({ ...d, where })));   // the interface shows them by code, in its language
      layout.placed += r.stats.placed; layout.netsRouted += r.stats.netsRouted; layout.labelsAdded += r.stats.labelsAdded;
      next.diagram = keepDrawings(r.diagram, src, dst); delete next.netlist; delete next.layout; delete next.wiring; delete next.drawings;
    } catch (e) {
      failed = layout.refused = true;
      layout.diagnostics.push({ code: 'layout-failed', severity: 'error', params: { message: String(e.message) }, where });
      warnings.push(`${where}: automatic layout failed (${e.message}); the text netlist is kept without diagram`);
      next.diagram = null; delete next.wiring;
    }
    return next;
  };
  const apply = (dst, src, where) => {
    if (!src.netlist?.components?.length && !isObj(dst?.diagram)) {
      allPatched = false;
      if (!src.drawings?.length) return { ...src, diagram: null };
      const next = { ...src, diagram: keepDrawings({format: FORMAT, ...emptyState('fastsim')}, src, dst) };
      delete next.netlist; delete next.drawings;
      return next;
    }
    if (dst && isObj(dst.diagram)) {
      let same = false;
      const written = src.netlist ?? { components: [] }, uni = (written.components ?? []).some((c) => c.params?.view === 'uni');
      // the pins of the unifilar profile are compared as the conventional ones, and a component whose profile changed has other pins to draw
      const view = new Map((written.components ?? []).map((c) => [c.id, c.params?.view === 'uni']));
      const sameViews = dst.diagram.components.every((c) => !view.has(c.id) || view.get(c.id) === (c.params?.view === 'uni'));
      try { same = !src.wiring && sameViews && sameTopology(toNetlist({ ...dst, netlist: undefined }, regOld), uni ? toNetlist({ netlist: written }, regOld) : written); } catch (e) { warnings.push(`${where}: ${e.message}`); }
      if (same) {
        const next = { ...src };
        let d = clone(dst.diagram);
        changes += patchDiagram(d, src, regOld, subsOld);
        followMoved(dst.diagram, d, regOld);
        if (symbolsMoved) d = reconcileDiagram(d, regNew ??= createFastSimRegistry(subsNew));   // the wires follow the pins of a block whose symbol changed
        const reg = symbolsMoved ? regNew : regOld, s = settle(dst.diagram, d, reg, null, symbolsMoved);   // checked on the drawing that will be installed, with the pins where they end up
        if (!s.diagram) return refuse(next, s.refused, where);
        d = s.diagram;
        syncNetNames(d, uni ? toNetlist({ netlist: written }, regOld) : written, reg, toNetlist({ ...dst, netlist: undefined }, regOld));   // a name changed in the text follows the nets by their pins, with no new routing
        // a part put over the pins or the wires of another one would join their nets
        if (opts.moves !== 'keep' && movedComponents(dst.diagram, d).length && !sameTopology(toNetlist({ ...dst, netlist: undefined }, regOld), toNetlist({ ...dst, diagram: d, netlist: undefined }, reg))) {
          return refuse(next, [{ code: 'contact', severity: 'error', params: { components: movedComponents(dst.diagram, d).join(', ') } }], where);
        }
        layout.diagnostics.push(...drawnIrregularities(d, reg).map((x) => ({ ...x, where })));
        next.diagram = keepDrawings(d, src, dst); delete next.netlist; delete next.layout; delete next.wiring; delete next.drawings;
        return next;
      }
      if (!src.wiring) topologyChanged = true;
      allPatched = false;
      return rebuild(dst, src, where);
    }
    allPatched = false;
    return rebuild(dst, src, where);
  };
  const root = apply(old, fresh, 'model');
  root.submodels = {};
  for (const [k, s] of Object.entries(subsNew)) root.submodels[k] = apply(subsOld[k] ?? null, s, `submodel ${k}`);
  if (old) { root.format = MODEL_FORMAT; root.version = 1; }
  if (!root.simulation) root.simulation = {};
  const hadDiagram = !!(old && isObj(old.diagram));
  const mode = failed ? 'netlist' : allPatched && old ? 'patched' : !root.diagram ? 'text' : hadDiagram ? 'relaid' : 'generated';
  return { model: root, mode, topologyChanged, changes, layout, warnings };
}

export { DEFAULT_SIM };
