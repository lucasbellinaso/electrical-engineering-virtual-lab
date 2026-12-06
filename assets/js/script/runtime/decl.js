// Declarações de tipo do Script Studio (fase 2): verificação dinâmica de `int real complex bool char sys`.
// Usada pelo modo de depuração (fase 3) e pelo modo rápido onde a inferência não consegue provar o tipo.
// Referência: docs/SCRIPT-STUDIO.md seção 6.1 e item 9 da seção 8 (declaração violada é sempre erro).
//
// Registro de declaração: { name, typeName, varsize, size }. `size` é null até a primeira atribuição e
// vira [linhas, colunas] nela (variáveis de tamanho fixo). O registro é mutável de propósito: o
// executor guarda um por variável declarada, e `checkAssign` fixa o tamanho nele.
//
// Decisões (para confirmação do autor):
//  - `int`: double real com todos os elementos inteiros. NaN, Inf e -Inf NÃO são inteiros (erro).
//    `[]` é aceito (vácuo). Lógico e texto não são aceitos.
//  - `int` aceita |v| <= 2^53 - 1 (9007199254740991). 2^53 é REJEITADO de propósito: nele 2^53 + 1 == 2^53 em double,
//    então um contador que chegasse lá pararia em silêncio; rejeitando 2^53 o estouro vira erro declClass "fora da
//    faixa exata de inteiros (±2^53)". Vale em atribuição inteira, indexada e em matrizes, nos dois modos.
//    `class(x)` de uma variável `int` continua 'double': `int` é uma restrição, não uma classe.
//  - `real`: double real. Lógico e texto são ERRO (a declaração violada é sempre erro, seção 8 item 9;
//    converter true em 1 mudaria a classe sem aviso). Complexo é erro.
//  - `complex`: double real ou complexo; real é convertido para complexo com parte imaginária 0
//    (conversão decidida só pelo tipo, a classe real está contida na complexa). Lógico e texto: erro.
//  - `bool`: lógico escalar ou matriz lógica; números são erro. `char`: texto. `sys`: type === 'sys'.
//  - Inicializar (ou primeira atribuição) com `[]` (0×0) torna a variável `varsize` automaticamente
//    (seção 6.1). Só 0×0 tem esse efeito; 0×3, por exemplo, fixa o tamanho 0×3.
//  - Variável varsize não tem verificação de tamanho, só de classe e complexidade.
//  - A verificação acontece sobre o valor inteiro: atribuições indexadas que fazem a variável crescer
//    passam o valor novo inteiro para checkAssign e recebem declSize se o tamanho for fixo.
//  - `redeclare` com o mesmo tipo devolve a declaração existente (sem erro); com outro tipo, declRedeclared.

import { fail } from './errors.js';
import {
  classOf, isComplex, sizeOf, describe, makeMatrix, complexScalar,
} from './value.js';

/** Maior |v| aceito por `int`: 2^53 - 1. Em 2^53 o próximo inteiro já não existe (2^53 + 1 == 2^53), então `c = c + 1` ficaria parado sem erro. */
export const INT_MAX = 9007199254740991;

export const TYPE_NAMES = Object.freeze(['int', 'real', 'complex', 'bool', 'char', 'sys']);

const DECL_DESCRIPTION = {
  int: 'int (número inteiro)',
  real: 'real (número real)',
  complex: 'complex (número complexo)',
  bool: 'bool (lógico)',
  char: 'char (texto)',
  sys: 'sys (sistema)',
};

/** Descrição pt-BR do tipo declarado, para a mensagem declClass. */
export function describeDecl(typeName) {
  return DECL_DESCRIPTION[typeName];
}

export function declare(name, typeName, { varsize = false } = {}) {
  if (!TYPE_NAMES.includes(typeName)) throw new RangeError(`Tipo de declaração desconhecido: ${typeName}`);
  return { name, typeName, varsize: !!varsize, size: null };
}

/** Re-declaração: outro tipo é erro; o mesmo tipo devolve a declaração existente. */
export function redeclare(oldDecl, typeName) {
  if (!TYPE_NAMES.includes(typeName)) throw new RangeError(`Tipo de declaração desconhecido: ${typeName}`);
  if (oldDecl.typeName === typeName) return oldDecl;
  return fail('declRedeclared', { name: oldDecl.name, old: oldDecl.typeName, decl: typeName });
}

function classError(decl, got) {
  return fail('declClass', { name: decl.name, decl: describeDecl(decl.typeName), got });
}

function allIntegers(v) {
  if (typeof v === 'number') return Number.isInteger(v);
  const re = v.re;
  for (let k = 0; k < re.length; k++) if (!Number.isInteger(re[k])) return false;
  return true;
}

function outOfExactRange(v) {
  if (typeof v === 'number') return Math.abs(v) > INT_MAX;
  const re = v.re;
  for (let k = 0; k < re.length; k++) if (Math.abs(re[k]) > INT_MAX) return true;
  return false;
}

function hasNonFinite(v) {
  if (typeof v === 'number') return !Number.isFinite(v);
  const re = v.re;
  for (let k = 0; k < re.length; k++) if (!Number.isFinite(re[k])) return true;
  return false;
}

/** Converte (se permitido) ou rejeita; devolve o valor a guardar. */
function checkClass(decl, value) {
  const cls = classOf(value);
  switch (decl.typeName) {
    case 'int':
      if (cls !== 'double' || isComplex(value)) return classError(decl, describe(value));
      if (hasNonFinite(value)) return classError(decl, 'um valor real com NaN ou Inf (não inteiro)');
      if (!allIntegers(value)) return classError(decl, 'um valor real não inteiro');
      if (outOfExactRange(value)) return classError(decl, 'um valor fora da faixa exata de inteiros (±2^53); o limite aceito é 2^53 - 1');
      return value;
    case 'real':
      if (cls !== 'double' || isComplex(value)) return classError(decl, describe(value));
      return value;
    case 'complex':
      if (cls !== 'double') return classError(decl, describe(value));
      if (isComplex(value)) return value;
      if (typeof value === 'number') return complexScalar(value, 0);
      return makeMatrix(value.rows, value.cols, value.re.slice(), new Float64Array(value.re.length), false);
    case 'bool':
      if (cls !== 'logical') return classError(decl, describe(value));
      return value;
    case 'char':
      if (cls !== 'char') return classError(decl, describe(value));
      return value;
    case 'sys':
      if (!(value && value.type === 'sys')) return classError(decl, describe(value));
      return value;
    default:
      return classError(decl, describe(value));
  }
}

/**
 * Verifica a atribuição de `value` à variável declarada e devolve o valor a guardar (convertido,
 * se for o caso). Lança ScriptError declClass ou declSize. Não altera `value`.
 * Efeito no registro: a primeira atribuição fixa `decl.size` (ou torna varsize, se for []).
 */
export function checkAssign(decl, value) {
  const stored = checkClass(decl, value);
  if (decl.varsize) return stored;
  const [r2, c2] = sizeOf(stored);
  if (decl.size === null) {
    if (r2 === 0 && c2 === 0) decl.varsize = true; // inicialização com [] implica varsize
    else decl.size = [r2, c2];
    return stored;
  }
  const [r, c] = decl.size;
  if (r !== r2 || c !== c2) fail('declSize', { name: decl.name, r, c, r2, c2 });
  return stored;
}

