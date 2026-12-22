#!/usr/bin/env node
// Generator of the .evlm component catalog (docs/evlm/catalog.json and assets/js/evlm/catalog-data.js).
//
//   node scripts/build-evlm-catalog.mjs            # writes both files
//   node scripts/build-evlm-catalog.mjs --check    # builds and compares, writes nothing (exit 1 if they differ)
//
// The catalog is never edited by hand: it is read from the editor's own definitions (assets/js/editor/domains/fastsim.js), the engine's
// pin list (portSpecs of assets/js/fastsim/model.js) and the names shown in the FastSim window (experiments/fast-sim/locales.json).
// For each component: category, name prefix, pins (id, kind, vector, optional: may stay unconnected), parameters (value kind, default, unit, limits, fixed choices,
// condition `when`) and which parameters change the pins (`portsFrom`). docs/evlm/PLANO.md, PR 4.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FASTSIM_MODEL_TYPES, FASTSIM_CATEGORIES, vectorPinsOf } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs, optionalPorts, STRING_PARAMS } from '../assets/js/fastsim/model.js';
import { groupsOf } from '../assets/js/editor/port-profile.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CATALOG_JSON = join(ROOT, 'docs', 'evlm', 'catalog.json');
export const CATALOG_JS = join(ROOT, 'assets', 'js', 'evlm', 'catalog-data.js');
const LANGS = ['pt-BR', 'en', 'es'];
/** Editor types that are not netlist components: they belong to the `drawings` section. */
const SKIP = new Set(['drawing', 'note', 'sep_region']);

/** Value kind of a parameter, as the language sees it: number (number or expression), integer, bool, choice or text. */
function valueKind(name, s) {
  if (s.type === 'enum') return 'choice';
  if (s.type === 'boolean') return 'bool';
  if (s.type === 'integer' || s.integer) return 'integer';
  if (s.type === 'number') return 'number';
  return STRING_PARAMS.has(name) ? 'text' : 'number';
}
function param(name, s) {
  const kind = valueKind(name, s), out = { kind };
  if (s.default !== undefined) out.default = s.default;
  if (s.unit) out.unit = s.unit;
  if (kind === 'choice') out.choices = [...s.options];
  if (s.min !== undefined) out.min = s.min;
  if (s.max !== undefined) out.max = s.max;
  if (s.when) out.when = JSON.parse(JSON.stringify(s.when));
  if (s.hidden) out.hidden = true;
  if (s.multiline) out.multiline = true;
  return out;
}
const defaults = (d) => Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
function pins(type, params) {
  try { return portSpecs(type, params); } catch { return null; }
}
const pinKey = (list) => JSON.stringify(list?.map((p) => [p.id, p.dir]) ?? null);
/** Values worth trying for a parameter, to find out whether it changes the pins. */
function trials(name, s) {
  if (s.type === 'enum') return s.options;
  if (s.type === 'boolean') return [true, false];
  if (s.type === 'integer' || s.integer) {
    const lo = Number(s.min ?? 1), hi = Math.min(Number(s.max ?? lo + 3), lo + 3), vals = [];
    for (let v = lo; v <= hi; v++) vals.push(s.type === 'integer' ? v : String(v));
    return vals;
  }
  return ['1', '2', '3', '+++', '+-+-'];
}
function portsFrom(type, d, base) {
  const dflt = defaults(d), ref = pinKey(base), out = [];
  for (const [k, s] of Object.entries(d.params ?? {})) {
    if (trials(k, s).some((v) => pinKey(pins(type, { ...dflt, [k]: v })) !== ref)) out.push(k);
  }
  return out;
}

/** Pins of the unifilar profile (`view=uni`: grouped ports such as `S=bus`), when the type has one and its pins differ from the conventional ones: `unifilar: {ports}`. */
function unifilarOf(type, d, base) {
  if (!base || !d.params?.view?.options?.includes('uni')) return {};
  const uni = pins(type, { ...defaults(d), view: 'uni' });
  if (!uni || pinKey(uni) === pinKey(base)) return {};
  const sides = groupsOf(type, { ...defaults(d), view: 'uni' }), group = new Map(sides.map((x) => [x.group, [...x.set].join('')])), neutral = new Set(sides.flatMap((x) => (x.neutral ? [x.neutral.id] : [])));
  return { unifilar: { ports: uni.map((p) => ({ id: p.id, kind: p.dir, ...(group.has(p.id) ? { conductors: group.get(p.id) } : neutral.has(p.id) ? { neutral: true } : {}) })) } };
}

export function buildCatalog() {
  const locales = JSON.parse(readFileSync(join(ROOT, 'experiments', 'fast-sim', 'locales.json'), 'utf8'));
  const text = (key) => Object.fromEntries(LANGS.map((l) => [l, locales[l]?.[key]]).filter(([, v]) => typeof v === 'string'));
  const categoryOf = new Map(FASTSIM_CATEGORIES.flatMap((c) => c.types.map((t) => [t, c.id])));
  const components = {};
  for (const type of Object.keys(FASTSIM_MODEL_TYPES).sort()) {
    if (SKIP.has(type)) continue;
    const d = FASTSIM_MODEL_TYPES[type], base = pins(type, defaults(d)), vector = new Set(vectorPinsOf(type));
    let optional; try { optional = optionalPorts(type, defaults(d), base ?? undefined); } catch { optional = new Set(); }
    const params = {};
    for (const [k, s] of Object.entries(d.params ?? {})) {
      const label = text(`param.${type}.${k}`);
      params[k] = { ...param(k, s), ...(Object.keys(label).length ? { label } : Object.keys(text(`param.${k}`)).length ? { label: text(`param.${k}`) } : {}) };
    }
    const name = text(`type.${type}`);
    components[type] = {
      category: categoryOf.get(type) ?? null,
      palette: categoryOf.has(type),
      ...(d.prefix ? { prefix: d.prefix } : {}),
      ...(Object.keys(name).length ? { name } : {}),
      ...(d.primaryValueParam ? { primary: d.primaryValueParam } : {}),
      ports: base ? base.map((p) => ({ id: p.id, kind: p.dir, ...(vector.has(p.id) ? { vector: true } : {}), ...(optional.has(p.id) ? { optional: true } : {}) })) : [],
      portsFrom: base ? portsFrom(type, d, base) : [],
      ...unifilarOf(type, d, base),
      params,
    };
  }
  return {
    format: 'evlm-catalog',
    version: 1,
    engine: 'fastsim',
    generatedBy: 'scripts/build-evlm-catalog.mjs',
    kinds: {
      ports: { e: 'electrical', m: 'mechanical', th: 'thermal', in: 'signal input', out: 'signal output' },
      params: { number: 'number or expression', integer: 'whole number or expression', bool: 'true or false', choice: 'one of choices (unquoted word)', text: 'text in quotes' },
    },
    categories: FASTSIM_CATEGORIES.map((c) => c.id),
    components,
  };
}

/** JSON with one component per block, readable in a diff and by people. */
export function catalogJson(cat) { return JSON.stringify(cat, null, 1) + '\n'; }
export function catalogModule(cat) {
  return '// Generated by scripts/build-evlm-catalog.mjs from the editor definitions. Do not edit: run `node scripts/build-evlm-catalog.mjs`.\n'
    + `export default ${JSON.stringify(cat)};\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cat = buildCatalog(), files = [[CATALOG_JSON, catalogJson(cat)], [CATALOG_JS, catalogModule(cat)]];
  if (process.argv.includes('--check')) {
    const stale = files.filter(([f, t]) => { try { return readFileSync(f, 'utf8') !== t; } catch { return true; } });
    for (const [f] of stale) console.error(`desatualizado: ${f.slice(ROOT.length + 1)} (rode node scripts/build-evlm-catalog.mjs)`);
    process.exit(stale.length ? 1 : 0);
  }
  for (const [f, t] of files) writeFileSync(f, t);
  console.log(`${Object.keys(cat.components).length} componentes`);
}
