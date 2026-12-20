// Funções de estruturas do Function Registry: struct, isstruct e isfield (docs/SCRIPT-RUNTIME.md "Estruturas").
// Módulo ESM puro, sem DOM. Os valores e as regras de campo estão em struct.js; isequal (fn-env.js) compara estruturas.

import { fail } from './errors.js';
import { entry } from './fnlib.js';
import { isStruct, isFieldName, scalarStruct } from './struct.js';

/** struct(): 1×1 sem campos; struct('a', 1, 'b', 'x'): 1×1 com os campos na ordem dada (um nome repetido fica com o último valor). */
function struct(args) {
  if (args.length % 2 !== 0) fail('structArgs');
  const pairs = [];
  for (let k = 0; k < args.length; k += 2) {
    const name = args[k];
    if (typeof name !== 'string') fail('structArgs');
    if (!isFieldName(name)) fail('badFieldName', { name });
    pairs.push([name, args[k + 1]]);
  }
  return [scalarStruct(pairs)];
}

/** isfield(s, 'nome'): verdadeiro se s é estrutura e tem o campo (falso para qualquer outro valor). */
function isfield(args) {
  const [s, name] = args;
  if (typeof name !== 'string') return [false];
  return [isStruct(s) && s.fields.includes(name)];
}

export const ENTRIES = [
  entry({
    name: 'struct', fn: struct, minIn: 0, maxIn: Infinity, onComplex: 'n/a', retKind: 'struct',
    doc: "Estrutura 1×1 com campos nomeados: struct('a', 1, 'b', 'texto'); struct() não tem campos.",
    example: "s = struct('Kp', 10, 'nome', 'PI')",
  }),
  entry({
    name: 'isstruct', fn: (a) => [isStruct(a[0])], onComplex: 'n/a', retKind: 'logical',
    doc: 'Verdadeiro se o valor é uma estrutura (ou um array de estruturas).', example: "isstruct(struct('a', 1))",
  }),
  entry({
    name: 'isfield', fn: isfield, minIn: 2, maxIn: 2, onComplex: 'n/a', retKind: 'logical',
    doc: 'Verdadeiro se a estrutura tem o campo com esse nome; falso se o valor não é estrutura.', example: "isfield(struct('a', 1), 'a')",
  }),
];

/** Argumentos de exemplo para o teste que chama todas as entradas do registro. */
export const SAMPLES = { struct: ['a', 1], isfield: [2, 'a'] };
