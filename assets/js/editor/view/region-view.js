// Desenho da Região SEP no Canvas: moldura tracejada, leve tom de fundo e cabeçalho com nome e resumo (modo, representação, frequência,
// potência-base). Só o cabeçalho e a borda são alvos de clique (editor-view, `regionFrameHit`): o interior é fundo comum, onde se desenham os
// componentes. Cores e fontes vêm de variáveis CSS do tema (assets/css/editor-shell.css, `.eev-region-*`); nenhum estado só por cor.
import {regionFromComponent} from '../region-component.js?v=1.1.183';
import {HEADER_HEIGHT} from '../regions.js?v=1.1.183';
import {REGION_TERMS} from '../region-messages.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const node = (doc, tag, attrs, text) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); if (text !== undefined) n.textContent = text; return n; };
const clip = (s, max) => (s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s);
/** Potência em VA com prefixo (100e6 -> '100 MVA'). */
export function formatSbase(va) {
  const units = [[1e9, 'GVA'], [1e6, 'MVA'], [1e3, 'kVA'], [1, 'VA']], [k, u] = units.find(([f]) => va >= f) ?? units[3];
  return `${Number((va / k).toPrecision(4))} ${u}`;
}
/** Resumo do cabeçalho: modo · representação · frequência · potência-base, no idioma. */
export function regionSummary(region, lang = 'pt-BR') {
  const T = REGION_TERMS[lang] ?? REGION_TERMS['pt-BR'];
  // bases (Etapa B): a tensão-base inicial e, se monofásica, a marca 1φ; regiões sem elas mantêm o resumo de antes
  const bases = [region.Vbase ? `${Number((region.Vbase / 1e3).toPrecision(5))} kV` : '', region.base?.phases === 'single' ? '1φ' : ''].filter(Boolean);
  return [T.mode[region.mode], T.representation[region.representation], `${Number(region.fNom.toPrecision(4))} Hz`, formatSbase(region.Sbase), ...bases].join(' · ');
}

export function renderSepRegion(group, component, doc = group.ownerDocument) {
  const lang = doc.documentElement?.lang || 'pt-BR';
  const {region} = regionFromComponent({...component, position: {x: 0, y: 0}});
  const w = region?.rect.w ?? (Number(component.params.width) || 480), h = region?.rect.h ?? (Number(component.params.height) || 320);
  const title = region?.name && region.name !== component.id ? `${component.id} · ${region.name}` : component.id;
  const head = Math.min(HEADER_HEIGHT, h);
  group.setAttribute('data-region', component.id);
  group.append(
    node(doc, 'rect', {class: 'eev-region-tint', x: 0, y: 0, width: w, height: h, rx: 4, fill: 'none', 'pointer-events': 'none'}),
    node(doc, 'rect', {class: 'eev-region-frame', x: 0, y: 0, width: w, height: h, rx: 4, fill: 'none', 'stroke-dasharray': '8 4'}),
    node(doc, 'rect', {class: 'eev-region-head', x: 0, y: 0, width: w, height: head, rx: 4}),
    node(doc, 'text', {class: 'eev-region-title', x: 8, y: 13, 'font-size': 12, 'font-weight': 600}, clip(title, Math.floor((w - 16) / 7))),
    node(doc, 'text', {class: 'eev-region-summary', x: 8, y: 25, 'font-size': 10}, region ? clip(regionSummary(region, lang), Math.floor((w - 16) / 5.6)) : ''),
  );
  return {node: group, bbox: {x: 0, y: 0, w, h}, hideLabel: true, region: true};
}
