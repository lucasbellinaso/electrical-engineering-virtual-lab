// Regra de edição dos valores em pu ou % (docs/SEP-BASES.md, B5): além de o componente ser membro de uma Região SEP (regra do domínio), a zona dele precisa ter base válida.
// Precisa compilar a rede com o valor novo, por isso fica aqui (o domínio do editor não importa o modelo do FastSim). A página do FastSim a registra ao carregar.
import {setPuFieldGuard} from '../editor/domains/fastsim.js?v=1.1.183';
import {FORMAT, createRegistry, descriptorPorts} from '../editor/document.js?v=1.1.183';
import {fastsimDomain} from '../editor/domains/fastsim.js?v=1.1.183';
import {toNetlist} from './model.js';
import {puIssues, regionsOf} from '../editor/region-pu-fields.js?v=1.1.183';

const registry = createRegistry([fastsimDomain]);
const isElectrical = (type, pin, params) => { const d = registry.hasType(type) ? registry.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };

/** Mensagem de recusa se, com `value` em `comp.name`, a zona do componente não tem base; null se vale (ou se a rede não compila: outro erro, de outro lugar). */
export function puBaseProblem(state, comp, name, value, lang = 'pt-BR') {
  const next = {...state, components: state.components.map((x) => (x.id === comp.id ? {...x, params: {...x.params, [name]: value}} : x))};
  let issues;
  try { issues = puIssues(toNetlist({diagram: {format: FORMAT, ...next}}), regionsOf(next.components), {isElectrical, lang}); } catch { return null; }
  return issues.find((i) => i.component === comp.id && i.param === name)?.text ?? null;
}

setPuFieldGuard((state, comp, name, value, lang) => puBaseProblem(state, comp, name, value, lang));
