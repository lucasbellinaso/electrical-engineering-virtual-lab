// Ponto de entrada do runtime do EEVL Scripts (fase 2): reúne valores, operadores, indexação,
// formatação, declarações e o registro de funções num único objeto `rt`, que o JavaScript gerado
// pelo tradutor (fase 3) recebe. Módulo ESM puro, sem DOM. Ver docs/SCRIPT-RUNTIME.md.

export * from './value.js';
export { nameList } from './table.js';
export { braceRef, braceAsgn, braceContent, cellLiteral } from './cell.js';
export * from './ops.js';
export * from './indexing.js';
export * from './format.js';
export * from './decl.js';
export { lookup, callFunction, names as functionNames, registry } from './registry.js';
export { ScriptError } from './errors.js';
export * from './io.js';
export { resetFigures, takeFigureOps, takeFigureExports, resetFigureExportLimits, setFigureHook, snapshotFigures, restoreFigures, dropFigures, adoptFigure, notationState, restoreNotation } from './figures.js';
// Usados pelo executor (fase 3): propriedades de sistemas (G.num), estado por execução de avisos e do gerador aleatório.
export { sysProperty } from './sys.js';
export { resetWarningState } from './fn-text.js';
export { resetRandom } from './fn-env.js';
