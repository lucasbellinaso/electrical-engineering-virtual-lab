// Núcleo da ajuda do EEVL Scripts, sem DOM (usado por help.js e pela Command Window de app.js).
// Junta o índice gerado do Function Registry (doc, example, aliases; registry-index.js, sem imports, para que a
// página de ajuda não carregue o runtime) com as formas de uso de help-forms.js.
import { indexLookup as lookup, indexNames as functionNames } from '../../assets/js/script/runtime/registry-index.js';
import { HELP_FORMS, HELP_PRELUDE, CATEGORIES } from '../../assets/js/script/runtime/help-forms.js';

import { HELP_I18N, helpLang, loadHelpLang, isHelpLangLoaded } from './help-content/i18n/index.js';

export { HELP_PRELUDE, CATEGORIES, loadHelpLang, isHelpLangLoaded };

const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;

/** Normaliza para busca: minúsculas e sem acentos. */
export const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Reconhece o comando `help` da Command Window. Devolve null se a linha não é um pedido de ajuda
 * (então vai ao tradutor e ao runtime; num script `help sin` é sintaxe de comando e dá função não definida), ou {name} com name = null para `help` sozinho.
 * Aceita: help, help nome, help(), help("nome"), help('nome'), com `;` final opcional.
 */
export function parseHelpCommand(line) {
  const s = String(line).trim().replace(/;+\s*$/, '').trim();
  let m = /^help$/.exec(s) || /^help\s*\(\s*\)$/.exec(s);
  if (m) return { name: null };
  m = /^help\s+(\S+)$/.exec(s);
  if (m && NAME_RE.test(m[1])) return { name: m[1] };
  m = /^help\s*\(\s*(?:"([^"]*)"|'([^']*)')\s*\)$/.exec(s);
  if (m) {
    const n = (m[1] ?? m[2]).trim();
    return NAME_RE.test(n) ? { name: n } : { name: n, invalid: true };
  }
  return null;
}

/**
 * Entrada de ajuda de um nome (função principal ou alias), ou null. `lang` escolhe o idioma do `doc` e dos textos das
 * formas (pt-BR é o original do registro e de help-forms.js; en e es vêm de help-content/i18n, tradução automática não
 * revisada). O código das formas (`call`) nunca muda.
 */
export function helpEntry(name, lang = 'pt-BR') {
  const e = lookup(name);
  if (!e) return null;
  const h = HELP_FORMS[e.name];
  const tx = HELP_I18N[helpLang(lang)];
  const texts = tx && tx.forms[e.name];
  return {
    name: e.name,
    queried: name,
    alias: name !== e.name,
    aliases: e.aliases || [],
    doc: (tx && tx.docs[e.name]) || e.doc || '',
    example: e.example || '',
    cat: h ? h.cat : null,
    forms: h ? h.forms.map((f, i) => (texts && texts[i] ? { ...f, text: texts[i] } : f)) : [],
    related: h?.related || [],
    minIn: e.minIn,
    maxIn: e.maxIn,
    maxOut: e.maxOut,
  };
}

/** Todas as entradas na ordem de categoria e, dentro dela, a do registro. */
export function allEntries(lang = 'pt-BR') {
  const order = new Map(CATEGORIES.map((c, i) => [c, i]));
  return functionNames().map((n) => helpEntry(n, lang)).filter((e) => e && e.cat)
    .sort((a, b) => order.get(a.cat) - order.get(b.cat));
}

const allNames = () => {
  const names = new Set(functionNames());
  for (const n of functionNames()) for (const a of lookup(n).aliases || []) names.add(a);
  return [...names];
};

function editDistance(a, b) {
  const m = a.length; const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Até `max` nomes parecidos (prefixo, trecho contido ou distância de edição pequena), mais próximos primeiro. */
export function suggestNames(query, max = 5) {
  const q = fold(query);
  if (!q) return [];
  const scored = [];
  for (const n of allNames()) {
    const f = fold(n);
    let score = Infinity;
    if (f === q) score = 0;
    else if (f.startsWith(q) || q.startsWith(f)) score = 1 + Math.abs(f.length - q.length) / 100;
    else if (f.includes(q) && q.length >= 3) score = 2 + Math.abs(f.length - q.length) / 100;
    else {
      const d = editDistance(f, q);
      if (d <= (q.length <= 4 ? 1 : 2)) score = 3 + d;
    }
    if (score < Infinity) scored.push([score, n]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).slice(0, max).map((x) => x[1]);
}

/** Endereço da página de ajuda para uma função (caminho relativo à página do EEVL Scripts). */
export const helpUrl = (name) => (name ? `help.html#${encodeURIComponent(name)}` : 'help.html');

/**
 * Texto da ajuda de uma função para a Command Window. `labels` traz os rótulos traduzidos; o `doc` e o texto das
 * formas já vêm no idioma de `helpEntry(nome, lang)`. Devolve o texto sem o link; a página acrescenta o link para helpUrl(name).
 */
export function formatHelpText(entry, labels) {
  const L = { forms: 'Formas de uso:', see: 'Veja também:', alias: '{alias} é outro nome de {name}.', others: 'Outros nomes:', ...labels };
  const fill = (s, p) => s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));
  const out = [];
  out.push(entry.name);
  if (entry.alias) out.push(fill(L.alias, { alias: entry.queried, name: entry.name }));
  out.push('');
  out.push(`  ${entry.doc}`);
  if (entry.aliases.length) out.push(`  ${L.others} ${entry.aliases.join(', ')}`);
  out.push('');
  out.push(L.forms);
  for (const f of entry.forms) {
    out.push(`  ${f.call}`);
    out.push(`      ${f.text}`);
  }
  if (entry.related.length) { out.push(''); out.push(`${L.see} ${entry.related.join(', ')}`); }
  return `${out.join('\n')}\n`;
}

/** Ajuda de nome desconhecido, com sugestões. */
export function formatNotFound(name, labels) {
  const L = { notFound: "'{name}' não é uma função do EEVL Scripts.", didYouMean: 'Você quis dizer: {names}?', ...labels };
  const fill = (s, p) => s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));
  const sug = suggestNames(name);
  return `${fill(L.notFound, { name })}${sug.length ? `\n${fill(L.didYouMean, { names: sug.join(', ') })}` : ''}\n`;
}

/** Texto pesquisável (sem acentos, minúsculo) de uma entrada: nome, nomes alternativos, doc e formas. */
export function searchText(entry) {
  return fold([entry.name, ...entry.aliases, entry.doc, ...entry.forms.flatMap((f) => [f.call, f.text])].join('\n'));
}

/** Verdadeiro se todos os termos da consulta aparecem no texto (já normalizado com fold). */
export function matchesQuery(folded, query) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return terms.every((t) => folded.includes(t));
}
