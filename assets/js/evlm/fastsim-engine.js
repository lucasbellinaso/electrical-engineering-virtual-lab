/**
 * What the .evlm compiler (compile-fastsim.js) needs to know of the FastSim, in one place: its model format, its component descriptors,
 * its port rules, its literals and the names it gives submodel types. The compiler itself knows nothing of the engine or of the page.
 * @module evlm/fastsim-engine
 */
import { portSpecs, optionalPorts, parseLiteral, MODEL_FORMAT, STRING_PARAMS } from '../fastsim/model.js';
import { symbolFromExternal } from './symbol-drawings.js';
import { FASTSIM_MODEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { subTypeName, KEY_RE } from '../fastsim/submodel.js';
import { normalizeRegion, checkRegionSettings, validateRegionSet, parsePinValue } from '../editor/regions.js?v=1.1.183';
import { analyzeRegionBases } from '../editor/region-bases.js?v=1.1.183';
import { puFieldsOf, regionComponentsFromDrawings } from '../editor/region-pu-fields.js?v=1.1.183';
import { parseConversion, checkConversions, checkPuFields } from '../editor/region-conversions.js?v=1.1.183';
import { regionMessage } from '../editor/region-messages.js?v=1.1.183';
import { groupsOf } from '../editor/port-profile.js?v=1.1.183';

/** Região lida do texto: as bases manuais e decisões chegam como textos `'Comp.pino=Vb'` e viram `{pin, Vb}`; o que não casa fica inválido (o normalizador acusa). */
function withBases(raw) {
  let out = raw;
  if (raw.base) {
    const entries = (list) => (list ?? []).map((t) => (typeof t === 'string' ? parsePinValue(t) ?? { pin: t.split('=')[0], Vb: Number.NaN } : t));
    out = { ...out, base: { ...raw.base, points: entries(raw.base.points), decisions: entries(raw.base.decisions) } };
  }
  if (raw.conversions) out = { ...out, conversions: raw.conversions.map((t) => (typeof t === 'string' ? parseConversion(t) ?? { component: t, param: '', value: Number.NaN } : t)) };
  return out;
}

/** Diagnósticos das regiões SEP de um modelo lido do texto: `[{region, code, text}]` (configuração, dupla associação, aninhamento). Membros inexistentes são do validador. */
function checkRegions(raws, lang) {
  const out = [], regions = [], say = (id, d) => out.push({ region: id, code: d.code, text: regionMessage(d, lang) });
  for (const raw of raws.map(withBases)) {
    const { region, diagnostics } = normalizeRegion(raw);
    for (const d of diagnostics) say(raw.id, d);
    if (!region) continue;
    for (const d of checkRegionSettings(region)) if (d.severity === 'error' && !diagnostics.some((x) => x.code === d.code)) say(raw.id, d);
    regions.push(region);
  }
  for (const d of validateRegionSet(regions)) if (d.code !== 'member-unknown') say(d.id ?? d.inner ?? regions.find((r) => r.members.includes(d.component))?.id, d);
  return out;
}

/**
 * Bases e zonas das regiões (Etapa B2) sobre a rede lida do texto: `comps` = `[{id, type, params, pins: {pino: rede}}]` com os pinos elétricos já ligados.
 * Devolve `[{region, severity, code, text}]`; só regiões que declaram `anchor` ou `bases` são conferidas.
 */
function checkBases(raws, comps, reference, lang) {
  const out = [], ref = new Set(reference), regions = [], zones = new Map();
  for (const raw of raws.map(withBases)) {
    const { region } = normalizeRegion(raw);
    if (!region) continue;
    regions.push(region);
    const a = analyzeRegionBases(region, comps, { reference: ref });
    const zoneBase = (id) => { for (const [pin, b] of a.pins) if (pin.startsWith(`${id}.`) && b.Vb !== null && b.Vb !== undefined) return b; return null; };
    zones.set(region.id, zoneBase);
    for (const d of [...a.diagnostics, ...checkConversions(region, comps, { zoneBase })]) {
      out.push({ region: raw.id, severity: d.severity === 'error' ? 'error' : 'warning', code: d.code, text: regionMessage(d, lang) });
    }
  }
  // valores em pu escritos no campo (R='0.05pu'): precisam de região com base (B5)
  const zoneOf = (rid, id) => zones.get(rid)?.(id) ?? null;
  for (const d of checkPuFields(regions, comps, { zoneBase: zoneOf })) out.push({ region: d.region ?? regions.find((r) => r.members.includes(d.component))?.id ?? null, component: d.component, severity: 'error', code: d.code, text: regionMessage(d, lang) });
  return out;
}

/** Regiões (`sep_region`) que o modelo compilado leva para a execução, só quando algum campo está escrito em pu ou % (B5): `comps` = componentes da rede, `drawings` = os do IR. */
function runRegions(comps, drawings, idOf) { return puFieldsOf(comps).length ? regionComponentsFromDrawings(drawings, idOf) : []; }

export const FASTSIM_ENGINE = Object.freeze({
  name: 'fastsim', format: MODEL_FORMAT, types: FASTSIM_MODEL_TYPES, stringParams: STRING_PARAMS,
  portSpecs, optionalPorts, parseLiteral, subTypeName, keyRe: KEY_RE, checkRegions, checkBases, runRegions,
  /** Group ports of a component in the unifilar profile (`view='uni'`): [{group, set, pins}] (U5: `S=bus` is one pin per conductor, `bus.A` ...). */
  groupsOf,
  /** The symbol of a block from its `external` section, and what of it cannot be drawn. */
  symbolOf: symbolFromExternal,
});
