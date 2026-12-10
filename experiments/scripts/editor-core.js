// Núcleo do editor do EEVL Scripts (sem DOM e sem CodeMirror): listas de autocompletar, palavra sob o cursor, ajuda da
// palavra e diagnósticos de sintaxe. Usado por editor.js e testado em Node (tests/script-studio-ui.test.mjs).
import { MATLAB_KEYWORDS, UNSUPPORTED_V1, DECL_TYPES, DECL_MODIFIER, isIdentChar } from '../../assets/js/script/lexer.js';
import { parse } from '../../assets/js/script/parser.js';
import { names as functionNames, lookup } from '../../assets/js/script/runtime/registry.js';
import { helpEntry, helpUrl, loadHelpLang, isHelpLangLoaded } from './help-core.js';
import { sectionRanges, sectionAtLine } from '../../assets/js/script/exec/debug.js';
import { formatIndentation } from '../../assets/js/script/format.js';
import { localizeError, localizeDiagnostic } from '../../assets/js/script/messages/index.js';
import { analyze } from '../../assets/js/script/translate/diagnostics.js';

export { helpEntry, helpUrl, loadHelpLang, isHelpLangLoaded, sectionRanges, sectionAtLine };

/** Palavras-chave oferecidas (as do lexer, sem as que o EEVL Scripts recusa ou reserva). */
export const KEYWORD_COMPLETIONS = [...MATLAB_KEYWORDS].filter((w) => !UNSUPPORTED_V1.has(w) && w !== 'classdef').sort();
/** Tipos de declaração e o modificador, do lexer (os que também são funções, como `real`, aparecem uma vez, como função). */
export const DECL_COMPLETIONS = [...DECL_TYPES, DECL_MODIFIER].sort();

let cache = null;
/**
 * Entradas de autocompletar estáticas, a partir do Function Registry e da ajuda: [{label, kind, name, detail}].
 * `kind`: 'function' (inclui aliases; `name` é a função principal), 'keyword', 'type', 'constant'.
 * `detail` das funções é a primeira forma de uso de help-forms.js.
 */
export function staticCompletions() {
  if (cache) return cache;
  const out = [];
  const seen = new Set();
  const add = (e) => { if (!seen.has(e.label)) { seen.add(e.label); out.push(e); } };
  for (const n of functionNames()) {
    const h = helpEntry(n);
    const detail = h && h.forms.length ? h.forms[0].call : '';
    add({ label: n, kind: 'function', name: n, detail });
    for (const a of lookup(n).aliases || []) add({ label: a, kind: 'function', name: n, detail });
  }
  for (const w of KEYWORD_COMPLETIONS) add({ label: w, kind: 'keyword', name: w, detail: '' });
  for (const w of DECL_COMPLETIONS) add({ label: w, kind: 'type', name: w, detail: '' });
  add({ label: 'π', kind: 'constant', name: 'π', detail: '' });
  cache = out;
  return out;
}

/** Palavra (identificador do EEVL Scripts, com letras gregas) que contém ou toca `pos` em `text`; null se não há. */
export function wordAt(text, pos) {
  let from = Math.min(pos, text.length);
  let to = from;
  while (from > 0 && isIdentChar(text[from - 1])) from--;
  while (to < text.length && isIdentChar(text[to])) to++;
  if (from === to) return null;
  const word = text.slice(from, to);
  return /^\d/.test(word) ? null : { word, from, to };
}

/**
 * Diagnósticos de sintaxe do parser do EEVL Scripts: [{from, to, line, col, code, message}], posições em unidades UTF-16 (as
 * mesmas do CodeMirror). `message` é a do console, no idioma `lang` (pt-BR, en ou es). Intervalos vazios viram 1 caractere.
 */
export function lintDiagnostics(source, limit = 50, lang = 'pt-BR') {
  if (!source.trim()) return [];
  let errors;
  try { errors = parse(source).errors; } catch { return []; }
  const n = source.length;
  const out = [];
  for (const e of errors.slice(0, limit)) {
    let from = Math.min(e.loc.start, n);
    let to = Math.min(Math.max(e.loc.end, from), n);
    if (to === from) { if (from < n && source[from] !== '\n') to = from + 1; else if (from > 0) { from -= 1; to = from + 1; } }
    out.push({ from, to, line: e.loc.line, col: e.loc.col, code: e.code, message: localizeError(e.code, e.params, lang, e.message) });
  }
  return out;
}

/**
 * Diagnósticos estáticos (avisos e dicas do `analyze` do tradutor) no mesmo formato de lintDiagnostics, com `severity`
 * ('warning' | 'info'): [{from, to, line, col, severity, code, message}]. `knownVariables`: nomes do workspace atual
 * (o editor os informa; `undefinedBeforeUse` não acusa um nome que já existe nele). `showInfo: false` omite as dicas.
 * Script com erro de sintaxe não tem diagnósticos estáticos (os erros já aparecem).
 */
export function staticDiagnostics(source, { lang = 'pt-BR', knownVariables = [], projectScripts = [], projectFunctions = [], showInfo = true, limit = 50 } = {}) {
  if (!source.trim()) return [];
  const n = source.length;
  const out = [];
  for (const d of analyze(source, { knownVariables, projectScripts, projectFunctions })) {
    if (d.severity === 'info' && !showInfo) continue;
    if (out.length >= limit) break;
    const from = Math.min(d.start, n);
    const to = Math.min(Math.max(d.end, from + 1), n);
    out.push({ from, to, line: d.line, col: d.col, severity: d.severity, code: d.code, message: d.severity==='error'?localizeError(d.code,d.params,lang):localizeDiagnostic(d.code, d.params, lang) });
  }
  return out;
}

/** Erros de sintaxe (`severity: 'error'`) seguidos dos diagnósticos estáticos; é o que o lint ao vivo e o painel Problemas mostram. */
export function allDiagnostics(source, opts = {}) {
  const errs = lintDiagnostics(source, opts.limit ?? 50, opts.lang || 'pt-BR').map((d) => ({ ...d, severity: 'error' }));
  return errs.length ? errs : staticDiagnostics(source, opts);
}

/**
 * Breakpoints depois de uma edição: mapeia as posições (linhas pelo início) pelas mudanças do texto e descarta o que
 * perdeu a linha inteira. Sem DOM nem CodeMirror: `changes` são os intervalos [fromA, toA] do texto antigo (`oldText`)
 * e `mapPos(pos)` leva uma posição antiga à nova (assoc +1: inserir no início da linha leva o breakpoint com o texto).
 * Devolve as novas posições, ordenadas e sem duas na mesma linha de `newText`.
 */
export function mapBreakpointPositions(positions, oldText, newText, changes, mapPos) {
  const lineOf = (text, pos) => {
    const from = pos <= 0 ? 0 : text.lastIndexOf('\n', pos - 1) + 1;
    const nl = text.indexOf('\n', pos);
    return { from, to: nl < 0 ? text.length : nl };
  };
  const out = [];
  const seen = new Set();
  for (const pos of positions) {
    const l = lineOf(oldText, pos);
    const hasNext = l.to < oldText.length;
    const removed = changes.some(([fa, ta]) => ta > fa && fa <= l.from && ta >= l.to + (hasNext ? 1 : 0));
    if (removed) continue;
    const np = Math.min(mapPos(pos), newText.length);
    const nl = lineOf(newText, np);
    if (seen.has(nl.from)) continue;
    seen.add(nl.from);
    out.push(nl.from);
  }
  return out.sort((a, b) => a - b);
}

/**
 * Formatador de indentação (fase 1) como mudanças do editor: só troca espaços no começo das linhas, nunca o resto do texto.
 * `fromLine`/`toLine` (1-based, inclusivos) limitam as linhas alteradas à seleção; o alvo de cada bloco continua sendo
 * calculado com o arquivo inteiro. Script com erro de sintaxe não é reformatado ({ok:false, errors}).
 * Devolve {ok, changes: [{from, to, insert}], changedLines}; posições em UTF-16, no texto com quebras \n.
 */
export function formatChanges(text, { fromLine = 1, toLine = Infinity } = {}, options = {}) {
  const r = formatIndentation(text, options);
  if (!r.ok) return { ok: false, errors: r.errors, changes: [], changedLines: 0 };
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const changes = [];
  for (const e of r.edits) {
    if (e.line < fromLine || e.line > toLine) continue;
    const from = starts[e.line - 1];
    if (from === undefined) continue;
    const to = from + e.oldIndent.length;
    if (text.slice(from, to) !== e.oldIndent) continue; // defesa: só mexe onde o texto confere
    changes.push({ from, to, insert: e.newIndent });
  }
  return { ok: true, changes, changedLines: changes.length };
}

/** Aplica `changes` (de formatChanges) a um texto; usado nos testes e como referência do que o editor faz. */
export function applyChanges(text, changes) {
  let out = '';
  let at = 0;
  for (const c of [...changes].sort((a, b) => a.from - b.from)) { out += text.slice(at, c.from) + c.insert; at = c.to; }
  return out + text.slice(at);
}
