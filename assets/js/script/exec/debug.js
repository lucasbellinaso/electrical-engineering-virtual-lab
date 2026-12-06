// EEVL Script Studio · fase 8 · núcleo da depuração: funções puras (sem DOM, sem Worker).
// Referência: docs/SCRIPT-EXECUTION.md, seção "Depuração".
//
//   resolveBreakpoints(executableLines, lines)  breakpoint em linha sem instrução vai para a próxima linha executável
//   sectionRanges(source)                       seções delimitadas por linhas `%%`
//   prepareRun({source, kind, line|index, from, to})
//                                               Run Section / Run Selection: texto a traduzir, com os números de
//                                               linha (e de coluna) do arquivo original
//
// Run Section e Run Selection NÃO recortam o texto: trocam por espaços tudo que está fora do trecho (e das funções
// locais do arquivo), preservando as quebras de linha. O texto resultante tem o mesmo tamanho, as mesmas linhas e as
// mesmas colunas do original; os erros de sintaxe e de execução já saem com a linha do arquivo original, sem
// deslocamentos a compensar.

import { parse, tokenize } from '../parser.js';
import { makeCompileError } from '../translate/support.js';

/** `lines`: linhas pedidas (inteiros >= 1, em qualquer ordem). Devolve [{line, resolved}] na mesma ordem:
 *  `resolved` é a menor linha executável >= line, ou null se não há (breakpoint depois da última instrução). */
export function resolveBreakpoints(executableLines, lines) {
  const exec = executableLines ? [...executableLines].sort((a, b) => a - b) : null;
  const out = [];
  for (const raw of lines || []) {
    const line = Math.trunc(Number(raw));
    if (!Number.isFinite(line) || line < 1) continue;
    if (!exec) { out.push({ line, resolved: line }); continue; } // sem tradução ainda: vale como pedido
    let lo = 0;
    let hi = exec.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (exec[mid] < line) lo = mid + 1; else hi = mid; }
    out.push({ line, resolved: lo < exec.length ? exec[lo] : null });
  }
  return out;
}

function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/**
 * Seções do arquivo: [{index, title, startLine, endLine, marker}]. Uma seção começa numa linha `%%` (a mesma regra
 * do lexer: a linha, sem espaços nas pontas, começa com `%%`; o resto é o título) e vai até a linha antes do
 * próximo `%%`. O trecho antes do primeiro `%%` é a seção 0 (sem marcador). Só contam os `%%` do nível do script
 * (fora de blocos for/if/while/switch e de funções); se o arquivo tem erro de sintaxe, valem os do lexer.
 */
export function sectionRanges(source) {
  const src = String(source ?? '');
  const total = lineStarts(src).length;
  const parsed = parse(src);
  let marks;
  if (parsed.ok) {
    marks = parsed.ast.body.filter((s) => s.type === 'Section').map((s) => ({ line: s.loc.line, title: s.title }));
  } else {
    const lex = tokenize(src);
    marks = lex.tokens.filter((t) => t.type === 'section').map((t) => ({ line: lex.locate(t.start).line, title: t.value }));
  }
  const out = [];
  if (marks.length === 0 || marks[0].line > 1) {
    out.push({ index: 0, title: '', startLine: 1, endLine: marks.length ? marks[0].line - 1 : total, marker: false });
  }
  marks.forEach((m, i) => {
    out.push({ index: out.length, title: m.title, startLine: m.line, endLine: i + 1 < marks.length ? marks[i + 1].line - 1 : total, marker: true });
  });
  return out;
}

/** Seção que contém a linha (a última se passar do fim). */
export function sectionAtLine(ranges, line) {
  const l = Math.max(1, Math.trunc(Number(line)) || 1);
  return ranges.find((r) => l >= r.startLine && l <= r.endLine) || ranges[ranges.length - 1];
}

/** Troca por espaço tudo que está fora dos intervalos [from, to) (quebras de linha ficam). */
export function maskSource(source, keep) {
  const keepMark = new Uint8Array(source.length);
  for (const { from, to } of keep) for (let i = Math.max(0, from); i < Math.min(source.length, to); i++) keepMark[i] = 1;
  let out = '';
  let runStart = 0;
  // monta por trechos (evita concatenar caractere a caractere em arquivos grandes)
  for (let i = 0; i <= source.length; i++) {
    const c = i < source.length ? source.charCodeAt(i) : -1;
    const keepHere = i < source.length && (keepMark[i] === 1 || c === 10 || c === 13);
    const prevKeep = i > 0 && (keepMark[i - 1] === 1 || source.charCodeAt(i - 1) === 10 || source.charCodeAt(i - 1) === 13);
    if (i === source.length || (i > runStart && keepHere !== prevKeep)) {
      out += prevKeep ? source.slice(runStart, i) : ' '.repeat(i - runStart);
      runStart = i;
    }
  }
  return out;
}

/** Intervalos das funções locais (só se o arquivo inteiro tem sintaxe válida). */
function functionRanges(source) {
  const parsed = parse(source);
  if (!parsed.ok) return [];
  return (parsed.ast.functions || []).map((f) => ({ from: f.loc.start, to: f.loc.end }));
}

const fail = (code, params = {}) => ({ ok: false, error: makeCompileError(code, params, null) });

/**
 * Run Section / Run Selection. Entrada: `{source, kind: 'section' | 'selection', line | index | from, to}`;
 * `from`/`to` são deslocamentos (índices UTF-16) do texto selecionado, `to` exclusivo.
 * Saída: `{ok: true, source: textoMascarado, startLine, endLine}` ou `{ok: false, error}` (`noSection`, `emptySelection`,
 * `badSelection`). As funções locais do arquivo continuam disponíveis (no Run Section sempre; no Run Selection, as que
 * não se sobrepõem parcialmente à seleção), mas as instruções fora do trecho não executam.
 */
export function prepareRun(m) {
  const src = String(m.source ?? '');
  const starts = lineStarts(src);
  const lineEnd = (line) => (line < starts.length ? starts[line] : src.length); // início da linha seguinte
  if (m.kind === 'section') {
    const ranges = sectionRanges(src);
    const r = m.index !== undefined && m.index !== null ? ranges[m.index] : sectionAtLine(ranges, m.line);
    if (!r) return fail('noSection', { line: m.line ?? null });
    const keep = [{ from: starts[r.startLine - 1], to: lineEnd(r.endLine) }, ...functionRanges(src)];
    return { ok: true, source: maskSource(src, keep), startLine: r.startLine, endLine: r.endLine, title: r.title };
  }
  if (m.kind === 'selection') {
    const from = Math.trunc(Number(m.from));
    const to = Math.trunc(Number(m.to));
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > src.length || from > to) return fail('badSelection');
    const text = src.slice(from, to);
    if (!text.trim()) return fail('emptySelection');
    // funções: as que ficam inteiras fora ou inteiras dentro da seleção; sobreposição parcial (seleção dentro de uma função) as exclui
    const fns = functionRanges(src).filter((f) => f.to <= from || f.from >= to || (f.from >= from && f.to <= to));
    const lineOf = (off) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; }
      return lo + 1;
    };
    return { ok: true, source: maskSource(src, [{ from, to }, ...fns]), startLine: lineOf(from), endLine: lineOf(Math.max(from, to - 1)) };
  }
  return fail('badSelection');
}
