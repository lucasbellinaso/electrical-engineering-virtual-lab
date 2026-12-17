// Lógica pura do menu de Exemplos (sem DOM; testada em Node, tests/script-studio-examples-ui.test.mjs).
// Decide o que fazer ao escolher um exemplo: ativar a aba existente (mesmo nome, sem alterações), abrir uma aba nova
// (nome único se houver aba com o mesmo nome e alterações) ou recusar por limite de abas.
import { uniqueName, LIMITS } from './files-core.js';

/** Textos do exemplo no idioma (título, resumo, fonte); cai para pt-BR. */
export function exampleView(example, lang) {
  const pick = (o) => (o && (o[lang] ?? o['pt-BR'])) || '';
  return { id: example.id, file: example.file, title: pick(example.title), summary: pick(example.summary), source: pick(example.source) };
}

/**
 * Plano ao escolher `example`. `tabs`: [{ id, name, text, savedText }]. Devolve
 *  { action: 'activate', id }            já existe aba com esse nome (sem alterações): só ativa;
 *  { action: 'open', name, text }        aba nova (name único se a existente tem alterações), não modificada;
 *  { action: 'full', max }               20 abas: mensagem existente.
 * Em 'activate' o texto da aba não é trocado (o usuário pode ter trocado de idioma; a aba é a mesma não modificada).
 */
export function planOpenExample(tabs, example, lang, max = LIMITS.maxTabs, {matchSource = false} = {}) {
  const view = exampleView(example, lang);
  const same = tabs.find((t) => t.name.toLowerCase() === view.file.toLowerCase());
  // A restored user file can have the same name without being the requested example.
  if (same && same.savedText === same.text && (!matchSource || Object.values(example.source).includes(same.text))) return { action: 'activate', id: same.id };
  if (tabs.length >= max) return { action: 'full', max };
  return { action: 'open', name: uniqueName(view.file, tabs.map((t) => t.name)), text: view.source };
}

/** Itens do menu (sem onSelect): título, resumo em segunda linha (detail) e dica. */
export function exampleMenuItems(examples, lang) {
  return examples.map((ex) => { const v = exampleView(ex, lang); return { id: `ex-${v.id}`, exampleId: v.id, label: v.title, detail: v.summary, tip: `${v.summary} (${v.file})` }; });
}
