// Valores em pu ou % escritos direto no campo do componente (Etapa B5, plano unifilar): `R1.R = 0.05pu`, `L1.L = 8%`, `C1.C = 2pu`. O texto do campo é a origem do valor;
// na montagem da rede do FastSim ele vira o valor em SI com a base da ZONA do componente (Vb) e a `S_base` da região (Zb = Vb²/Sb, ω = 2π·f_nom da região). O EEVL Spice não
// reconhece a sintaxe: ela só vale para R do `resistor`, L do `indutor` e C do `capacitor` que são membros de uma Região SEP com base declarada. Módulo puro, sem DOM.
import {conversionToSI, checkPuFields, bankFactor, puFieldUnsupported} from './region-conversions.js?v=1.1.183';
import {basesReport, netlistForBases} from './region-bases-model.js?v=1.1.183';
import {regionMessage} from './region-messages.js?v=1.1.183';
import {SEP_REGION_PARAMS, regionParamDefaults, regionFromComponent} from './region-component.js?v=1.1.183';

const PU_FIELD = /^\s*((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(pu|%)\s*$/i;

/** `'0.05pu'` / `'8 %'` -> `{value, unit}` (unit `pu` ou `%`), ou null se o texto não é um valor com unidade pu. Só números positivos. */
export function parsePuField(text) {
  const m = PU_FIELD.exec(String(text ?? ''));
  if (!m) return null;
  const value = Number(m[1]);
  return Number.isFinite(value) && value > 0 ? {value, unit: m[2].toLowerCase()} : null;
}

/** Valor em SI como o texto que o campo guarda (10 algarismos significativos). */
export const siText = (v) => String(Number(v.toPrecision(10)));

/** Os campos (componente, parâmetro, valor) escritos em pu na lista de componentes da rede. */
export function puFieldsOf(components) {
  const out = [];
  for (const c of components) for (const [k, v] of Object.entries(c.params ?? {})) {
    if (typeof v === 'string' && /(pu|%)\s*$/i.test(v) && PU_FIELD.test(v)) out.push({id: c.id, type: c.type, param: k, text: v, ...parsePuField(v)});
  }
  return out;
}

/**
 * Converte os campos em pu de `netlist.components` (rede do FastSim com os pinos ligados) para SI. `regions`: regiões normalizadas (com `members`, `Sbase`, `fNom`);
 * `isElectrical(type, pin, params)` como em `basesReport`. Devolve `{components, converted: [{id, param, text, si}]}`; os componentes sem campo em pu voltam como estão.
 * Lança `Error` com o motivo quando o campo não vale: parâmetro não aceito, componente fora de região, região sem base ou zona sem base.
 */
export function resolvePuFields(netlist, regions, {isElectrical = () => true} = {}) {
  const fields = puFieldsOf(netlist.components);
  if (!fields.length) return {components: netlist.components, converted: []};
  const reports = new Map(), converted = [], bad = (id, text) => { throw new Error(`fastsim: ${id}: ${text}`); };
  const patch = new Map();
  for (const f of fields) {
    const ref = `${f.id}.${f.param}`;
    const comp = netlist.components.find((x) => x.id === f.id);
    if (puFieldUnsupported(f.type, f.param, comp.params)) bad(f.id, `o valor em ${f.unit} ('${f.text}') só vale para R, L e C (resistor, indutor, capacitor, elemento dos bancos trifásicos com entrada por elemento e Rf, Rg, Lf e Lg da falta e impedância total da linha): parâmetro ${f.param} de ${f.type}`);
    const region = regions.find((r) => r.members.includes(f.id));
    if (!region) bad(f.id, `o valor em ${f.unit} de ${ref} ('${f.text}') precisa de uma Região SEP com base: ponha ${f.id} entre os membros de uma região`);
    if (!reports.has(region.id)) reports.set(region.id, basesReport(region, netlist, {isElectrical}));
    const report = reports.get(region.id);
    let zone = null;
    for (const [pin, b] of report.pins) if (pin.startsWith(`${f.id}.`) && b.Vb !== null && b.Vb !== undefined) { zone = b; break; }
    if (!report.declared || !zone) bad(f.id, `o valor em ${f.unit} de ${ref} ('${f.text}') precisa da base da zona de ${f.id} na região ${region.id}: defina a barra inicial (anchor) ou uma base manual`);
    const si = conversionToSI({component: f.id, param: f.param, value: f.value, unit: f.unit, Sb: region.Sbase, Vb: zone.Vb}, f.type, {fNom: region.fNom, factor: bankFactor(f.type, comp.params)});
    if (si === null || !Number.isFinite(si) || !(si > 0)) bad(f.id, `o valor em ${f.unit} de ${ref} ('${f.text}') não dá um parâmetro válido`);
    (patch.get(f.id) ?? patch.set(f.id, {}).get(f.id))[f.param] = siText(si);
    converted.push({id: f.id, param: f.param, text: f.text, si: siText(si)});
  }
  return {components: netlist.components.map((c) => (patch.has(c.id) ? {...c, params: {...c.params, ...patch.get(c.id)}} : c)), converted};
}

/**
 * Componentes `sep_region` (como no editor) de uma lista `drawings` do IR do texto: os argumentos como foram escritos, com os nomes do texto levados aos ids da rede por `idOf`
 * (membros e pinos `Comp.pino`). É o que o modelo compilado leva para que a execução sem editor converta os campos em pu.
 */
export function regionComponentsFromDrawings(drawings, idOf = (n) => n) {
  const out = [];
  for (const x of drawings ?? []) {
    if (x.type !== 'sep_region') continue;
    const params = regionParamDefaults(x.mode), pinId = (t) => String(t).replace(/^([^.=\s]+)\./, (m, c) => `${idOf(c)}.`), list = (v) => (Array.isArray(v) ? v : [v]);
    for (const [k, v] of Object.entries(x)) {
      if (!(k in SEP_REGION_PARAMS) || k === 'members') continue;
      params[k] = k === 'anchor' ? pinId(v) : (k === 'bases' || k === 'base_decisions' || k === 'conversions') ? JSON.stringify(list(v).map(pinId)) : v;
    }
    if (x.members !== undefined) params.members = JSON.stringify(list(x.members).map((n) => idOf(String(n))));
    out.push({id: x.name, type: 'sep_region', domainId: 'fastsim', position: {x: x.x ?? 0, y: x.y ?? 0}, rotation: 0, mirror: false, params});
  }
  return out;
}

/** Regiões normalizadas dos componentes `sep_region` de uma lista (diagrama do editor ou `drawings` do modelo). */
export const regionsOf = (components) => (components ?? []).filter((c) => c.type === 'sep_region').map((c) => regionFromComponent(c).region).filter(Boolean);

/**
 * Campos em pu ou % que não valem agora, com o motivo no idioma: `[{component, param, code, text}]`. `netlist`: a rede como escrita (valores sem converter); `regions`: as regiões do
 * desenho. É o que o editor mostra na hora da edição, ao mover para fora ou apagar a região; a simulação só roda sem nenhum item.
 */
export function puIssues(netlist, regions, {isElectrical = () => true, lang = 'pt-BR'} = {}) {
  const fields = puFieldsOf(netlist.components);
  if (!fields.length) return [];
  const {comps} = netlistForBases(netlist), reports = new Map();
  const zoneBase = (rid, id) => {
    if (!reports.has(rid)) reports.set(rid, basesReport(regions.find((r) => r.id === rid), netlist, {isElectrical}));
    for (const [pin, b] of reports.get(rid).pins) if (pin.startsWith(`${id}.`) && b.Vb !== null && b.Vb !== undefined) return b;
    return null;
  };
  return checkPuFields(regions, comps, {zoneBase}).map((d) => ({component: d.component, param: d.ref.split('.').pop(), code: d.code, text: regionMessage(d, lang)}));
}

/** O componente `id` é membro de alguma região `sep_region` do estado do editor? (`members` é JSON no parâmetro da região.) */
export function regionOfMember(components, id) {
  for (const c of components ?? []) {
    if (c.type !== 'sep_region') continue;
    let m = []; try { m = JSON.parse(c.params?.members ?? '[]'); } catch { m = []; }
    if (Array.isArray(m) && m.includes(id)) return c.id;
  }
  return null;
}
