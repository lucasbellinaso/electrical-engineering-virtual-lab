// Perfil SEP de um componente personalizado (submodelo `sub.*`): as análises e representações de região em que ele declara poder ser usado.
// A declaração é CONFERIDA (docs/SEP-REGION-CANVAS.md, "Perfil SEP declarado"): cada peça do submodelo precisa aceitar cada combinação declarada; uma declaração que as peças não sustentam é erro, não confiança no autor.
// Módulo puro, sem DOM. A região consulta o resultado por `setSepProfileProvider` (regions.js).
import {flowTerminals, METERS, SINGLE_PHASE, singlePole, regionFlowNetwork} from '../fastsim/sep-flow-network.js';
import {flattenModel} from '../fastsim/model.js';
import {listSubPorts} from '../fastsim/submodel.js';
import {compatibility, classifyType, checkRegionSettings, REGION_MODES, REGION_ANALYSES, REGION_REPRESENTATIONS} from './regions.js?v=1.1.183';
import {isDrawingType} from './drawing.js?v=1.1.183';

export const SEP_PROFILE_ANALYSES = Object.freeze(Object.values(REGION_ANALYSES).flat());
export const SEP_PROFILE_REPRESENTATIONS = Object.freeze([...new Set(Object.values(REGION_REPRESENTATIONS).flat())]);
const SUB = 'sub.';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `{analyses, representations}` normalizado (só valores conhecidos, sem repetição, na ordem canônica) ou null se não há declaração. */
export function normalizeSepProfile(raw) {
  if (!isObj(raw)) return null;
  const pick = (v, all) => (Array.isArray(v) ? all.filter((x) => v.includes(x)) : []);
  const analyses = pick(raw.analyses, SEP_PROFILE_ANALYSES), representations = pick(raw.representations, SEP_PROFILE_REPRESENTATIONS);
  return analyses.length || representations.length ? {analyses, representations} : null;
}

/** Combinações análise × representação declaradas que existem em alguma região (o modo da região as liga). */
export function declaredPairs(profile) {
  const out = [];
  for (const analysis of profile?.analyses ?? []) for (const representation of profile?.representations ?? []) {
    const mode = REGION_MODES.find((m) => REGION_ANALYSES[m].includes(analysis) && REGION_REPRESENTATIONS[m].includes(representation));
    if (!mode) continue;
    // a mesma regra de checkRegionSettings (só erros): curto-circuito exige abc ou 012; uma região inválida não existe, então o par não é oferecido
    if (checkRegionSettings({id: 'probe', mode, analysis, representation, fNom: 50, Sbase: 1e6, Vbase: null}).some((d) => d.severity === 'error')) continue;
    out.push({analysis, representation, mode});
  }
  return out;
}

/**
 * Peça que o solucionador de fluxo (`regionFlowNetwork`) representa: terminais trifásicos, terra, medidores e, por fase (abc/012), R, L e C monofásicos e a chave de um polo. Em sequência positiva um R monofásico
 * interno vira `flow-unsupported`: o bloco precisa de R/L/C trifásicos (resistor3ph...). É a mesma lista do solucionador, não só a permissão de desenho da região.
 */
const flowAccepts = (c, representation) => c.type === 'ground' || c.type === 'phase_tap' || METERS.has(c.type) || !!flowTerminals(c.type, c.params ?? {}) || (representation !== 'positive' && (SINGLE_PHASE.has(c.type) || singlePole(c)));

/** Diagnósticos de ligação do fluxo que a conferência exige limpos: o que depende só de como as peças do bloco estão ligadas. Fonte, carga e valores dependem do circuito onde o bloco entra. */
const TOPOLOGY_CODES = new Set(['flow-open-phase', 'flow-phase-grounded', 'flow-phase-short', 'flow-phase-order']);
/**
 * Ligações das peças trifásicas do bloco, pelo mesmo solucionador (`regionFlowNetwork`): fase aberta, fase aterrada, fases em curto ou ordem das fases trocada entre peças ligadas.
 * O bloco é achatado numa instância de prova com cada porta numa rede própria. Devolve os códigos achados (sem repetição); um bloco que não se achata devolve `flatten-failed` (não aprova as ligações).
 */
function topologyCodes(sub, scope, representation, analysis) {
  try {
    const ports = listSubPorts(sub).ports.map((p) => p.id ?? p.name).filter(Boolean);
    let key = '__sep_probe'; while (Object.hasOwn(scope, key)) key += '_';   // chave livre: um submodelo irmão com o nome da prova não pode ser trocado por ela
    const model = {name: 'probe', netlist: {components: [{id: 'X', type: `sub.${key}`, params: {}, ports: Object.fromEntries(ports.map((id) => [id, `n_${id}`]))}]}, submodels: {...scope, [key]: sub}};
    const flat = flattenModel(model);
    const region = {id: 'probe', members: flat.components.map((c) => String(c.id).split('/')[0]), representation, analysis, fNom: 50, Sbase: 1e6, Vbase: null};
    return [...new Set(regionFlowNetwork(flat.components, region).diagnostics.filter((d) => TOPOLOGY_CODES.has(d.code)).map((d) => d.code))];
  } catch { return ["flatten-failed"]; }   // um bloco que não se achata não prova as ligações: não passa
}

/** Tipos que a conferência olha: os componentes elétricos e de controle do submodelo (desenhos e portas do submodelo não contam). */
const isPiece = (c) => c && typeof c.type === 'string' && !isDrawingType(c.type) && !/^port(_[a-z]+)?$/.test(c.type);

/**
 * Confere o perfil declarado de `sub` (`{diagram|netlist, sep}`) contra as peças. `subs`: os submodelos do modelo (para as peças `sub.*`, que precisam declarar e sustentar o mesmo perfil).
 * @returns {{ok:boolean, profile:object|null, issues:{code:string, type?:string, analysis?:string, representation?:string, key?:string}[]}}
 */
export function checkSepProfile(sub, subs = {}, seen = new Set()) {
  const profile = normalizeSepProfile(sub?.sep);
  if (!profile) return {ok: false, profile: null, issues: [{code: 'sep-profile-none'}]};
  const pairs = declaredPairs(profile);
  if (!pairs.length) return {ok: false, profile, issues: [{code: 'sep-profile-empty'}]};
  const pieces = (sub?.diagram?.components ?? sub?.netlist?.components ?? []).filter(isPiece);
  const scope = {...subs, ...(isObj(sub?.submodels) ? sub.submodels : {})};   // submodelos aninhados valem dentro deste
  const issues = [], flagged = new Set();
  const flag = (issue) => { const k = JSON.stringify(issue); if (!flagged.has(k)) { flagged.add(k); issues.push(issue); } };
  for (const {analysis, representation, mode} of pairs) {
    const region = {id: 'probe', mode, analysis, representation};
    for (const c of pieces) {
      if (c.type.startsWith(SUB)) {   // outro componente personalizado: precisa ter perfil conferido que cubra a combinação
        const key = c.type.slice(SUB.length), inner = scope[key];
        if (!inner || seen.has(key)) { flag({code: inner ? 'sep-profile-cycle' : 'sep-profile-missing-sub', type: c.type}); continue; }
        const r = checkSepProfile(inner, scope, new Set([...seen, key]));
        if (!r.ok || !r.profile.analyses.includes(analysis) || !r.profile.representations.includes(representation)) flag({code: 'sep-profile-piece', type: c.type, analysis, representation});
        continue;
      }
      if (classifyType(c.type) === 'unclassified') { flag({code: 'sep-profile-piece', type: c.type, analysis, representation}); continue; }
      const k = compatibility(c.type, region);
      if (!k.ok) flag({code: 'sep-profile-piece', type: c.type, analysis, representation, reason: k.reason});
      else if ((analysis === 'power-flow' || analysis === 'short-circuit') && !flowAccepts(c, representation)) flag({code: 'sep-profile-piece', type: c.type, analysis, representation, reason: 'flow-unsupported'});
    }
  }
  // ligações: só onde as peças já passaram (sem duplicar o motivo) e só nas análises de fluxo
  if (!issues.length) for (const {analysis, representation} of pairs) {
    if (analysis !== 'power-flow' && analysis !== 'short-circuit') continue;
    for (const reason of topologyCodes(sub, scope, representation, analysis)) flag({code: 'sep-profile-topology', analysis, representation, reason});
  }
  return {ok: issues.length === 0, profile, issues};
}

/** Função para `setSepProfileProvider`: o perfil conferido do submodelo de `type` (ou null). `getSubs`: os submodelos do modelo aberto. */
export const sepProfileProviderFor = (getSubs) => (type) => {
  if (typeof type !== 'string' || !type.startsWith(SUB)) return null;
  const subs = getSubs() ?? {}, sub = subs[type.slice(SUB.length)];
  const r = sub ? checkSepProfile(sub, subs, new Set([type.slice(SUB.length)])) : null;
  return r?.ok ? {...r.profile, pairs: declaredPairs(r.profile).map((p) => `${p.analysis}/${p.representation}`)} : null;
};
