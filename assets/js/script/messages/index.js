// Catálogo trilíngue (pt-BR, en, es) das mensagens do Script Studio: erros de sintaxe, de tradução e de execução,
// avisos do runtime e falhas do Worker. Módulo ESM puro, sem DOM, usado pelo Worker, pelo condutor e pela página (lint).
//
// Contrato (docs/I18N.md, "Script Studio"): `code` e `params` são estáveis e independentes de idioma; o texto é uma
// função do idioma. Os textos pt-BR continuam nas tabelas de origem (errors.js, runtime/errors.js,
// translate/support-messages.js) e são os que o runtime grava em `message`; este módulo re-renderiza o mesmo
// código e os mesmos parâmetros em en ou es (`localizeError`). Identificadores, variáveis, unidades e nomes de função
// nos parâmetros nunca são traduzidos. Parâmetros que são frases em pt-BR (por exemplo `what`, `type`, `hint`) passam
// pela tabela de frases (`phrase`); o `detail` de `badArgument` pela tabela de detalhes (`localizeDetail`).
// Textos sem tradução caem em pt-BR (nunca em texto vazio).

import { MESSAGES_PT } from '../errors.js';
import { RUNTIME_MESSAGES_PT } from '../runtime/errors.js';
import { SUPPORT_MESSAGES_PT } from '../translate/support-messages.js';
import { DIAGNOSTIC_MESSAGES_PT } from '../translate/diagnostic-messages.js';
import { CATALOG_EN } from './catalog-en.js';
import { CATALOG_ES } from './catalog-es.js';
import { DETAILS, PHRASES, PHRASE_RULES } from './details.js';

export const LANGUAGES = Object.freeze(['pt-BR', 'en', 'es']);

/** Idioma de mensagens a partir de um código de idioma qualquer ('pt', 'en-US', 'es-MX'...). Padrão: pt-BR. */
export function normalizeLang(lang) {
  const b = String(lang || '').toLowerCase().slice(0, 2);
  if (b === 'en') return 'en';
  if (b === 'es') return 'es';
  return 'pt-BR';
}

/** Tabelas pt-BR de erros, na ordem em que um mesmo código é procurado (o suporte do tradutor vence o runtime). */
export const PT_TABLES = Object.freeze({ support: SUPPORT_MESSAGES_PT, runtime: RUNTIME_MESSAGES_PT, syntax: MESSAGES_PT });
const CATALOGS = { en: CATALOG_EN, es: CATALOG_ES };
const ORDER = ['support', 'runtime', 'syntax'];

// ---- frases e detalhes ----------------------------------------------------------------------------------

const PHRASE_INDEX = { en: 0, es: 1 };
/** Traduz uma frase curta (parâmetro) de pt-BR; o que não está na tabela (nomes, variáveis, código) fica como está. */
export function phrase(lang, text) {
  const l = normalizeLang(lang);
  if (l === 'pt-BR' || typeof text !== 'string') return text;
  const e = PHRASES[text];
  if (e) return e[PHRASE_INDEX[l]];
  for (const [re, to] of PHRASE_RULES) {
    if (!re.test(text)) continue;
    if (to === null) return text.replace(/ ou /g, l === 'en' ? ' or ' : ' o ');
    return text.replace(re, to[PHRASE_INDEX[l]]);
  }
  return text;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HOLE = /\{(\d+)\}/g;
const STATIC = new Map();
const DYNAMIC = [];
for (const [pt, en, es] of DETAILS) {
  if (!/\{\d+\}/.test(pt)) { STATIC.set(pt, { en, es }); continue; }
  const parts = pt.split(/\{\d+\}/);
  const order = [...pt.matchAll(HOLE)].map((m) => Number(m[1]));
  DYNAMIC.push({
    re: new RegExp(`^${parts.map(escapeRe).join('([\\s\\S]*?)')}$`),
    literal: parts.join('').length,
    order,
    en,
    es,
  });
}
DYNAMIC.sort((a, b) => b.literal - a.literal);

/**
 * Traduz o `detail` de `badArgument` (texto pt-BR gerado no ponto da chamada) para en/es. Sem correspondência,
 * devolve o texto original (por exemplo, mensagens vindas do núcleo numérico, que ficam em pt-BR).
 */
export function localizeDetail(detail, lang) {
  const l = normalizeLang(lang);
  if (l === 'pt-BR' || typeof detail !== 'string') return detail;
  const s = STATIC.get(detail);
  if (s) return s[l];
  // flagArg (fn-stats): "{what} deve ser 0 ou 1 (ou [] para o padrão)." — a lista de valores tem partes variáveis.
  const flag = /^(\S+) deve ser (-?[\d.]+(?: ou -?[\d.]+)*)( \(ou \[\] para o padrão\))?\.$/.exec(detail);
  if (flag) {
    const list = flag[2].replace(/ ou /g, l === 'en' ? ' or ' : ' o ');
    const dflt = flag[3] ? (l === 'en' ? ' (or [] for the default)' : ' (o [] para el valor por defecto)') : '';
    return l === 'en' ? `${flag[1]} must be ${list}${dflt}.` : `${flag[1]} debe ser ${list}${dflt}.`;
  }
  for (const d of DYNAMIC) {
    const m = d.re.exec(detail);
    if (!m) continue;
    const vals = [];
    d.order.forEach((n, i) => { vals[n] = phrase(l, m[i + 1]); });
    return d[l].replace(HOLE, (_, n) => (vals[Number(n)] ?? ''));
  }
  return detail;
}

// ---- erros ------------------------------------------------------------------------------------------------

function renderPt(table, code, params) {
  const fn = PT_TABLES[table][code];
  return fn ? fn(params) : null;
}

/**
 * Mensagem de um erro `{code, params}` no idioma pedido. `ptMessage` (a mensagem já gerada em pt-BR) identifica
 * qual tabela originou o erro quando o mesmo código existe em mais de uma (`noOutput`, `endOutsideIndex`).
 */
export function localizeError(code, params, lang, ptMessage) {
  const l = normalizeLang(lang);
  const p = params && typeof params === 'object' ? params : {};
  let table = null;
  const found = ORDER.filter((t) => PT_TABLES[t][code]);
  if (ptMessage !== undefined) {
    for (const t of found) {
      let r = null;
      try { r = renderPt(t, code, p); } catch { r = null; }
      if (r === ptMessage) { table = t; break; }
    }
  }
  if (!table) table = found[0] || null;
  if (l === 'pt-BR') return ptMessage !== undefined ? ptMessage : (table ? renderPt(table, code, p) : `Erro (${code}).`);
  const cat = CATALOGS[l];
  const fn = table && cat[table] && cat[table][code];
  const t = (s) => phrase(l, s);
  const pp = code === 'badArgument' ? { ...p, detail: localizeDetail(p.detail, l) } : p;
  if (fn) { try { return fn(pp, t); } catch { /* cai no pt-BR */ } }
  if (cat.host[code]) { try { return cat.host[code](p, t); } catch { /* idem */ } }
  if (ptMessage !== undefined) return ptMessage;
  return table ? renderPt(table, code, p) : (l === 'en' ? `Error (${code}).` : `Error (${code}).`);
}

/** Mensagem das falhas do host (Worker que não carrega): `workerFailed`. */
export function hostMessage(code, params, lang) {
  const l = normalizeLang(lang);
  if (l === 'pt-BR') return HOST_PT[code] ? HOST_PT[code](params) : code;
  return CATALOGS[l].host[code](params, (s) => phrase(l, s));
}
export const HOST_PT = {
  workerFailed: (p) => `Falha no Worker de execução: ${p.detail}`,
};

// ---- diagnósticos estáticos -------------------------------------------------------------------------------

export { DIAGNOSTIC_MESSAGES_PT };

/** Mensagem de um diagnóstico estático (`analyze`) `{code, params}` no idioma pedido; código desconhecido: o próprio código. */
export function localizeDiagnostic(code, params, lang) {
  const l = normalizeLang(lang);
  const p = params && typeof params === 'object' ? params : {};
  const fn = l === 'pt-BR' ? DIAGNOSTIC_MESSAGES_PT[code] : CATALOGS[l].diagnostics[code];
  if (!fn) return code;
  try { return fn(p); } catch { return code; }
}

// ---- avisos ---------------------------------------------------------------------------------------------

/** Textos pt-BR dos avisos do runtime com mensagem fixa, por identificador (o runtime emite o mesmo texto pt-BR). */
export const WARNINGS_PT = {
  'Graphics:decimated': (p) => `série com ${p.decimated} pontos reduzida a ${p.kept} para o gráfico (os valores do workspace não mudam).`,
  'Graphics:decimated3': (p) => `superfície de ${p.rows}×${p.cols} pontos reduzida a ${p.nr}×${p.nc} para o gráfico (os valores do workspace não mudam).`,
  'Graphics:imaginaryIgnored': () => 'as partes imaginárias de X e/ou Y complexos foram ignoradas.',
  'EEVL:integral:tolerance': () => 'integral: a tolerância não foi atingida; o resultado pode ser impreciso.',
  'MATLAB:singularMatrix': () => 'Matriz singular com a precisão de trabalho.',
  'MATLAB:nearlySingularMatrix': (p) => `Matriz singular ou mal condicionada; os resultados podem ser imprecisos. RCOND = ${p.rcond}.`,
};

/** Mensagem de um aviso do runtime no idioma pedido; avisos do usuário (identificador desconhecido) ficam como estão. */
export function localizeWarning(identifier, params, message, lang) {
  const l = normalizeLang(lang);
  if (l === 'pt-BR') return message;
  const fn = CATALOGS[l].warnings[identifier];
  if (!fn) return message;
  try { return fn(params || {}, (s) => phrase(l, s)); } catch { return message; }
}

/** Tabelas e catálogos expostos para os testes de paridade. */
export const CATALOGS_BY_LANG = Object.freeze({ en: CATALOG_EN, es: CATALOG_ES });
export { DETAILS, PHRASES, PHRASE_RULES };
