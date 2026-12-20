import { parforMessage } from './parfor.js';
// Mensagens em inglês (en). Mesmos códigos e mesmos parâmetros das tabelas pt-BR (um teste confere). O segundo
// argumento `t` traduz parâmetros que são frases em pt-BR. Terminologia do MATLAB/Octave; nomes de função, variáveis,
// unidades e símbolos não são traduzidos. Tradução automática, ainda não revisada por pessoa (docs/I18N.md).

const q = (s) => `'${s}'`;
const dims = (r, c) => `${r}×${c}`;
const found = (s) => (s === '<eol>' ? 'the end of the line' : s === '<eof>' ? 'the end of the file' : q(s));
const expected = (s) => (s === '<identifier>' ? 'an identifier' : s === '<expression>' ? 'an expression' : q(s));

const syntax = {
  unterminatedString: (p) => `Unterminated string: the closing ${p.quote} is missing.`,
  unterminatedBlockComment: () => "Block comment '%{' without the matching '%}'.",
  unexpectedChar: (p) => `Unexpected character ${q(p.char)}.`,
  invalidNumber: (p) => `Invalid number ${q(p.text)}.`,
  greekLookalike: (p) => `The Greek letter ${q(p.char)} looks identical to the Latin ${q(p.latin)}; use ${q(p.latin)}.`,
  octaveComment: () => "'#' does not start a comment in EEVL Scripts; use '%'.",
  octaveNot: () => "'!' is not supported; use '~' for negation.",
  octaveNotEqual: () => "'!=' is not supported; use '~=' for not equal.",
  octaveCompoundAssign: (p) => `'${p.op}' is not supported; write the full assignment, for example 'a = a ${p.op[0]} b'.`,
  octaveIncrement: (p) => `'${p.op}' is not supported; write 'a = a ${p.op[0]} 1'.`,
  octaveEnd: (p) => `'${p.word}' is Octave syntax; close the block with 'end'.`,
  octavePrintf: () => "'printf' is an Octave function; use 'fprintf' or 'disp'.",
  unexpectedToken: (p) => (p.expected
    ? `Expected ${expected(p.expected)}, but found ${found(p.found)}.`
    : `Unexpected symbol: ${found(p.found)}.`),
  expectedStatementEnd: (p) => `Expected ';', ',' or the end of the line, but found ${found(p.found)}.`,
  unclosedBracket: (p) => `Missing ${q(p.close)} to close ${q(p.open)}.`,
  missingEnd: (p) => (p.block === 'function' && p.name
    ? `The function '${p.name}' (line ${p.line}) must end with 'end'.`
    : `The '${p.block}' block opened at line ${p.line} was not closed with 'end'.`),
  strayKeyword: (p) => `'${p.word}' without a matching block.`,
  reservedWord: (p) => `'${p.word}' is a reserved word (future use) and cannot be a variable or function name.`,
  unsupportedKeyword: (p) => `'${p.word}' is not supported yet in this version.`,
  dynamicFieldNotSupported: () => 'Dynamic fields x.(name) are not supported in this version.',
  invalidAssignTarget: () => 'Invalid left-hand side of the assignment: use a variable, an index or a field.',
  endOutsideIndex: () => "'end' can only appear inside an index, for example A(end).",
  functionInBlock: () => "'function' can only appear at script level (at the end of the file), not inside if, loops or switch.",
  nestedFunction: () => 'Nested functions are not supported; define local functions at the end of the script.',
  statementAfterFunction: () => 'Only other functions may follow the first local function; move this code before the functions.',
  constantAssignment: (p) => `${q(p.name)} is a constant${p.name === 'π' ? ' (equal to pi)' : ''} and cannot be redefined; choose another name.`,
  persistentTypeNotSupported: (p) => `'persistent' cannot be combined with the type '${p.type}' in this version; remove the type.`,
  declExpectedName: (p) => `Expected the variable name in the '${p.type}' declaration, but found ${found(p.found)}.`,
};

const runtime = {
  dimMismatch: (p) => `Dimensions do not match in ${q(p.op)}: ${dims(p.r1, p.c1)} and ${dims(p.r2, p.c2)}.`,
  innerDimMismatch: (p) => `Inner dimensions do not match in ${q(p.op)}: ${dims(p.r1, p.c1)} and ${dims(p.r2, p.c2)}. For element-wise multiplication, use '.*'.`,
  notSquare: (p) => `${q(p.op)} requires a square matrix (got ${dims(p.r, p.c)}).`,
  matrixPowerExponent: () => "In the matrix power 'A^p', p must be an integer scalar. For element-wise power, use '.^'.",
  domainError: (p, t) => `${t(p.what)}${p.index ? ` (element ${p.index}: ${p.value})` : ''}; the result would be complex. Use ${p.suggestion}.`,
  singularMatrix: () => 'Singular or ill-conditioned matrix: the system has no unique solution.',
  nonFiniteSystem: () => 'The system A\\b contains NaN or Inf; the solution is not defined.',
  typeError: (p, t) => `Operation ${q(t(p.op))} is not defined for ${t(p.type)}.`,
  logicalNaN: () => 'NaN cannot be converted to logical.',
  badIndex: (p, t) => `Invalid index ${t(p.value)}: indices must be positive integers or logical values.`,
  indexOutOfBounds: (p) => (p.dim === 0
    ? `Index ${p.index} is out of bounds: the array has ${p.size} element(s).`
    : `Index ${p.index} is out of bounds in dimension ${p.dim}: the size is ${p.size}.`),
  logicalIndexTooLong: (p) => `Logical index with ${p.length} elements for an array of ${p.size} elements.`,
  tooManyDims: () => 'Arrays with more than 2 dimensions are not supported yet.',
  assignCountMismatch: (p) => `The assignment has ${p.left} element(s) on the left and ${p.right} on the right.`,
  deleteShape: () => 'To delete elements with [], use a single index or ":" in all dimensions but one.',
  linearGrowthMatrix: () => 'A matrix cannot grow with a linear index; use two indices (A(i,j)).',
  concatMismatch: (p) => (p.dir === 'h'
    ? `Horizontal concatenation with a different number of rows (${p.a} and ${p.b}).`
    : `Vertical concatenation with a different number of columns (${p.a} and ${p.b}).`),
  charRows: () => 'Multi-row character arrays are outside this version; use one text per variable.',
  rangeStep: () => 'The step of a range a:p:b cannot be NaN.',
  rangeTooLong: (p) => `The range would have ${p.n} elements, above the limit of ${p.limit}.`,
  scalarRequired: (p, t) => `${q(t(p.what))} must be a real scalar.`,
  matrixTooLarge: (p) => `The matrix would have ${p.n} elements (${p.mb} MB), above the limit of ${p.limit} elements.`,
  declClass: (p, t) => `${q(p.name)} was declared ${p.decl}, but received ${t(p.got)}.`,
  declSize: (p) => `${q(p.name)} has fixed size ${dims(p.r, p.c)}, but received ${dims(p.r2, p.c2)}. To allow another size, declare it with varsize.`,
  declRedeclared: (p) => `${q(p.name)} was already declared as ${p.old}; it cannot be declared again as ${p.decl}.`,
  undefinedFunction: (p) => `Undefined function or variable ${q(p.name)}.${p.command === undefined ? '' : p.ambiguous
    ? ` ${q(p.command)} was read as command syntax because ${q(p.name)} is not a variable at this point; if you meant an expression, define ${q(p.name)} first or put a space after the operator.`
    : ` ${q(p.command)} was read as command syntax: a call to ${q(p.name)} with text arguments.`}`,
  tooManyInputs: (p) => `${q(p.name)} accepts at most ${p.max} input argument(s).`,
  tooFewInputs: (p) => `${q(p.name)} requires at least ${p.min} input argument(s).`,
  tooManyOutputs: (p) => `${q(p.name)} returns at most ${p.max} value(s).`,
  badArgument: (p, t) => `${q(t(p.name))}: ${p.detail}`,
  ticNotCalled: () => "Call 'tic' before 'toc'.",
  userError: (p, t) => t(p.message),
  nonFiniteMatrix: (p) => `${q(p.op)}: the matrix cannot contain NaN or Inf.`,
  notPositiveDefinite: () => 'The matrix must be positive definite.',
  sysExpected: (p) => `${q(p.name)}: the ${p.which ? `${p.which} ` : ''}argument must be a system (tf, zpk or ss).`,
  sysOpUndefined: (p, t) => `Operation ${q(p.op)} is not defined for systems${p.hint ? `: ${t(p.hint)}` : ''}.`,
  sysTsMismatch: (p) => `The systems have different sample times (${p.a} and ${p.b}); convert with c2d or d2c before combining them.`,
  sysSISORequired: (p) => `${q(p.name)} requires a SISO system (one input and one output).`,
  sysImproper: (p) => `${q(p.name)}: the system is improper (more zeros than poles) and has no state-space realization.`,
  sysNotInvertible: () => 'The system is not invertible (zero numerator or singular D matrix).',
  sysDelayInvalid: (p) => `${q(p.name)}: the delay must be real, finite and ≥ 0${p.discrete ? ' and, in discrete time, an integer number of samples' : ' (in seconds)'}.`,
  sysDelayNotSupported: (p) => `${q(p.name)} does not accept ${p.mimo ? 'MIMO ' : ''}systems with time delay yet; ${p.mimo ? 'delays are SISO only.' : p.internal ? 'this system has internal delays (from feedback or from parallel with different delays); approximate with pade(sys, N).' : 'approximate the delay with pade(sys, N).'}`,
  sysExpDelay: () => "exp of a system is only defined for the pure delay exp(-T*s), with continuous s = tf('s') and T ≥ 0.",
  sysIllPosed: () => 'Ill-posed feedback loop: I - H*G (direct term) is singular.',
  sysDimMismatch: (p) => `System dimensions do not match in ${q(p.op)}: ${p.a} (outputs×inputs) and ${p.b}.`,
  sysPowerExponent: () => "In the system power 'G^n', n must be an integer scalar.",
  sysComplexGain: (p) => `Operation ${q(p.op)}: only real gains can be combined with systems.`,
  sysNeedsTs: (p) => `${q(p.name)}: the variable 'z' requires the sample time, as in ${p.name}('z', Ts).`,
  sysNotContinuous: (p) => `${q(p.name)} requires a continuous-time system.`,
  sysNotDiscrete: (p) => `${q(p.name)} requires a discrete-time system.`,
  sysNoProperty: (p) => `Systems do not have the property ${q(p.name)} (use num, den, z, p, k, A, B, C, D, Ts, nin or nout).`,
  noEnvironment: (p) => `${q(p.name)} needs the script environment (command window and workspace); it is not available in this context.`,
  badFormat: (p) => `Unknown format ${q(p.name)}; use short, long, shortEng or longEng.`,
  noOutput: (p) => `${q(p.name)} does not return a value.`,
  figureLimit: (p, t) => `Graphics limit reached: ${t(p.what)} (maximum ${p.limit}).`,
  graphicsNotAvailable: (p) => `${q(p.name)} without output arguments draws a plot, and plots arrive in phase 7 of EEVL Scripts; request the data with outputs, for example ${p.hint}.`,
  fileNotFound: (p) => (p.noFolder
    ? `No folder is open: the file ${q(p.name)} cannot be read. Open the folder that contains the file (Folder column).`
    : `File ${q(p.name)} not found in the open folder. Open the folder that contains the file (Folder column).`),
  badFileName: (p) => `Invalid file name ${q(p.name)}: use only the name of a file in the root of the folder (no '/', '\\', '..' or ':').`,
  fileTooLarge: (p) => `The file ${q(p.name)} is too large (${p.mb} MB); the limit is ${p.limit} MB.`,
  fileReadError: (p) => `Could not read the file ${q(p.name)} from the open folder.`,
  fileNotSent: (p) => `The file ${q(p.name)} was not sent to the script: the name is not a literal string and the folder files exceed ${p.limit} MB in total. Write the name in quotes in the call.`,
  tooManyFiles: (p) => `Too many files written by one script (limit ${p.limit}).`,
  noSuchField: (p) => `The structure has no field ${q(p.name)}${p.fields ? ` (fields: ${p.fields})` : ' (it has no fields)'}.`,
  structArrayField: (p) => `${q('.' + p.name)} needs a 1×1 structure, but this one is ${p.size}; use s(k).${p.name} for one element.`,
  badFieldName: (p) => `Invalid field name ${q(p.name)}: use a letter followed by letters, digits or _ (up to 63 characters).`,
  fieldOnNonStruct: (p, t) => `Cannot create the field ${q(p.name)} in ${t(p.type)}: only a structure, or a new variable, takes fields.`,
  structMismatch: (p) => `The structures have different fields (${p.a || 'none'} and ${p.b || 'none'}); all elements of a structure array have the same fields.`,
  structShape: () => 'Structure arrays are row vectors (1×N) in this version; use a single index, s(k), or s(1, k).',
  structAssignValue: (p, t) => `s(k) = value needs a structure, or [] to remove elements; the value is ${t(p.type)}.`,
  tableNames: (p) => p?.name ? `The table has no variable ${q(p.name)}.` : "Use unique, valid names, one per variable. Properties is reserved.",
  tableHeight: () => "Variables must have equal heights.",
  tableSchema: () => "Check variable names, order, types and widths. Use numbers, logicals, cells or structs, with the same type in each variable when stacking.",
  tableIndex: () => "Use two indices, T(rows,variables).",
  tableHeaderName: (p) => `Header ${q(p.name)} is not a valid variable name or is repeated. Read with 'VariableNamingRule', 'modify' (the default), which adjusts the name and keeps the header in T.Properties.VariableDescriptions.`,
  combinationsFactor: (p) => `Factor ${p.k} of combinations (${q(p.name)}) is ${p.what}: use a vector, a cell, a struct array or a table, with one level per element or row.`,
  combinationsTooLarge: (p) => `combinations would give ${p.rows} rows (factors ${p.factors}), above the limit of ${p.limit} elements. Reduce the levels or split the sweep into parts.`,
  sortKey: (p) => `Cannot sort by variable${p.name ? ' ' + q(p.name) : ''} (${p.kind}): use numbers, logicals or a cell of texts.`,
  tableRepeatedName: (p) => `The name ${q(p.name)} appears in more than one factor. Give the variables different names (or use table(..., 'VariableNames', {...}) first).`,
  groupKey: (p) => `Grouping variable ${q(p.name)} (${p.kind}) cannot be a key: use real or logical numbers in one column, or a cell of texts.`,
  groupData: (p) => `Variable ${q(p.name)} (${p.kind}) cannot be summarized: groupsummary methods apply to real and logical numbers.`,
  joinKey: (p) => `Key ${q(p.name)} of the ${p.side} table (${p.kind}) cannot be used: use real or logical numbers in one column, or a cell of texts.`,
  joinNoKeys: () => "The tables have no variables with the same name to use as keys: name them with 'Keys', or 'LeftKeys' and 'RightKeys'.",
  joinRepeatedKey: (p) => `Key (${p.key}) is repeated in the right table: in join, each right key appears only once.`,
  joinMissingKey: (p) => `Key (${p.key}) of row ${p.row} of the left table does not exist in the right table.`,
  fillText: (p) => `Text variable${p.name ? ' ' + q(p.name) : ''} can only be filled with 'constant' and a text, 'previous', 'next' or 'nearest' (no 'linear' or numeric end values).`,
  fillComplex: (p) => `fillmissing does not fill complex numbers${p.name ? ' (' + q(p.name) + ')' : ''}: split real(x) and imag(x).`,
  csvQuote: () => 'A double quote opens a field and is not closed in the file. Close the quote or write "" for a quote inside the text.',
  tableWriteColumn: (p) => `Variable ${q(p.name)} has no unambiguous CSV representation (${p.kind}). Write another table with only numeric, logical or text variables, for example T(:, {'Caso', 'Perda_W'}).`,
  braceNotCell: (p) => `Braces {…} index cells and tables; the value is ${p.type}. Use parentheses to index a matrix.`,
  cellMultiple: (p) => `c{…} selected ${p.n} positions; braces read or write one position at a time here. Use c(…) to get another cell.`,
  cellAssign: (p) => `c(…) = value on a cell takes another cell, such as c(2) = {value}, or [] to delete; the value is ${p.type}. Use c{2} = value to store the value itself.`,
  cellConcat: () => 'To join with [ ], every value must be a cell. Put the value in braces: [c, {x}].',
  tableBraceAssign: () => 'T{…} = value does not write into a table yet. Use T.name = column to replace a whole variable.',
  tableIndexAssign: () => 'T(…) = value does not write into a table yet. Use T.name = column to replace a whole variable.',
  structArgs: () => "struct needs name, value pairs, for example struct('a', 1, 'b', 'text').",
  evlmArgs: (p) => `${q(p.name)} takes the .evlm file and the parameters as name, value pairs or in a structure: ${p.name}('modelo.evlm', 'Kp', 10) or ${p.name}('modelo.evlm', p).`,
  modelArgs: () => "component takes the model and the parameters as name, value pairs: component('mosfet', 'Ron', 0.05) or component('cargas/rl.evlm', 'R', 2, 'pins', pins).",
  modelBad: (p) => `The value of ${q(p.name)} is not a valid component(...) model (at ${p.field}): use component(...) to build it.`,
  evlmBadValue: (p, t) => `The value of the parameter ${q(p.name)} must be a number, a real vector or matrix, a text or true/false; it is ${t(p.type)}.`,
  evlmInvalid: (p) => `The model ${q(p.file)} cannot be simulated with these values:\n${p.detail}`,
  evlmFailed: (p) => `The simulation of ${q(p.file)} failed: ${p.detail}`,
  parforEvlmFile: (p) => `${q(p.name)} was not sent to the parfor Workers: write the .evlm file name as text in the parfor body or in the functions it calls (for example simulate('model.evlm')).`,
  parforSimpleC: () => 'simple_c blocks need the C compiler, which does not run inside parfor: use for for this model.',
  asyncOnly: (p) => `${q(p.name)} waits for the simulator's result and can only be called by name, in a script or a function; not through feval or a handle (@${p.name}).`,
  asyncInSyncCall: () => 'A function that calls simulate or validate cannot be used here: ode45, integral, arrayfun and the like call it without waiting. fminsearch, fminbnd and fzero wait; in Fast Run, pass the function to them directly (@f, @(x) ... or a variable of the same script or function) or use Run.',
};

const support = {
  internalError: (p) => `EEVL Scripts internal error: ${p.detail}`,
  recursionTooDeep: (p) => (p && p.limit ? `Recursion too deep: more than ${p.limit} nested function calls (in '${p.name}').` : 'Recursion too deep: the limit of nested calls was exceeded.'),
  noOutput: (p) => `${q(p.name)} does not return a value, but the result was used in an expression.`,
  outputNotAssigned: (p) => `The output ${q(p.output)} of the function ${q(p.name)} was not assigned before the end of the function.`,
  outputsMissing: (p) => `The multiple assignment needs at least ${p.index} value(s), but the expression returned ${p.got}.`,
  scalarLogicalRequired: (p) => `The operands of ${q(p.op)} must be logical scalars. For arrays, use '${p.op === '&&' ? '&' : '|'}' or all(...)/any(...).`,
  switchSubject: () => "The 'switch' expression must be a scalar or a text.",
  fieldAccess: (p, t) => `Cannot access the field ${q(p.name)} of ${t(p.type)}: only structures and 'sys' objects have fields.`,
  fieldNotFound: (p) => `The 'sys' object has no field ${q(p.name)}.`,
  argClass: (p, t) => `${q(p.func)}: the argument ${q(p.name)} must be of class ${p.expected}, but it is ${t(p.got)}.`,
  argSize: (p) => `${q(p.func)}: the argument ${q(p.name)} must have size ${p.expected}, but it has ${p.r}×${p.c}.`,
  argValidator: (p) => `${q(p.func)}: the argument ${q(p.name)} does not satisfy ${p.validator}.`,
  asyncHandle: (p) => `A handle (@${p.name}) cannot point to simulate or validate; call it by name, inside a function of your own if you need a handle.`,
  braceOnFunction: (p) => `${p.name} is a function: braces {…} only index a variable (cell or table).`,
  nestedIndexAssign: () => 'Nested indexed assignment, such as a(1)(2) = x, is not supported; use an intermediate variable.',
  breakOutsideLoop: (p) => `'${p.word}' can only be used inside a for or while loop.`,
  endInFunctionCall: (p) => `'end' only works inside the index of a variable; here ${q(p.name)} is a function.`,
  endOutsideIndex: () => "'end' can only appear inside an index, for example A(end).",
  protectedName: (p) => `The name '${p.name}' belongs to an existing function. Choose another name.`,
  duplicateFunction: (p) => `The local function ${q(p.name)} is defined more than once (first at line ${p.line}).`,
  duplicateParam: (p) => `The name ${q(p.name)} appears more than once in the parameters of the function ${q(p.func)}.`,
  varargUnsupported: (p) => `${q(p.name)} (varargin/varargout) is not supported in this version; declare the parameters explicitly.`,
  argumentsUnsupported: (p) => `'arguments' block: ${p.what} is not supported in this version.`,
  argumentsUnknownName: (p) => `'arguments' block: ${q(p.name)} is not a parameter of the function ${q(p.func)}.`,
  namedArgNotSupported: (p) => `Named arguments (${p.name}=...) are not supported in this version; pass the values by position.`,
  handleQualified: (p) => `A handle to a qualified name (@${p.name}) is not supported in this version.`,
  persistentOutsideFunction: (p) => `'persistent' can only be used inside a function (the variable ${q(p.name)} is at script level).`,
  persistentConflict: (p) => `The variable ${q(p.name)} cannot be persistent: it is already a parameter, an output, or was assigned before the 'persistent' declaration.`,
  declAfterUse: (p) => `The variable ${q(p.name)} is declared after it was already assigned; declare it before its first use.`,
  nestingTooDeep: (p) => `The script is nested too deeply (${p.depth} levels; the maximum is ${p.max}). Split the expression or the block into parts.`,
  nameCollision: (p) => `The names ${q(p.a)} and ${q(p.b)} produce the same internal identifier; rename one of them.`,
  parforFailed: p => parforMessage(p, 'en'),
  parforUnsupported: () => 'parfor requires independent y(i) assignments, local temporaries and pure numerical functions.',
  unsupportedMode: (p) => `Translation mode ${q(p.mode)} is not supported by this translator ('debug' and 'fast').`,
  noSection: (p) => `There is no section (%%) at line ${p.line}.`,
  emptySelection: () => 'The selection is empty: there is nothing to run.',
  badSelection: () => 'The selection is not valid for this text.',
  invalidExportFunction: (p) => `The name ${q(p.name)} cannot be used as an exported function.`,
  unknownExportFunction: (p) => `The exported function ${q(p.name)} is not defined in the code.`,
  generatedCodeRejected: (p) => `The generated code was rejected by the security validator: ${p.detail}`,
};

const host = {
  workerFailed: (p) => `Execution Worker failure: ${p.detail}`,
};

const example = (p) => (p.dims >= 2 ? `${p.name} = zeros(m, n)` : `${p.name} = zeros(1, n)`);

const diagnostics = {
  growInLoop: (p) => (p.form === 'end'
    ? `${q(p.name)} grows on every loop pass (${p.name}(end+1) = ...): the array is reallocated and copied at each step. If the final size is known, preallocate before the loop, for example ${example(p)} or real ${example(p)}.`
    : `${q(p.name)} is created or extended by indexing inside the loop without preallocation: memory is reallocated at each step. Preallocate before the loop, for example ${example(p)} or real ${example(p)}.`),
  undefinedBeforeUse: (p) => `${q(p.name)} is not a variable assigned before this point, nor a script or registry function (misspelled?). Reaching this line raises an error.`,
  commandAmbiguous: (p) => `${q(p.text)} is read as command syntax, ${p.name}('...'), because ${q(p.name)} is not a variable at this point. If you meant an expression, define ${q(p.name)} first or put a space after the operator (for example ${p.name} - 1).`,
  shadowsFunction: (p) => (p.name === 'i' || p.name === 'j'
    ? `${q(p.name)} is also the imaginary unit; after this assignment ${q(p.name)} no longer means the imaginary unit in this script.`
    : `Assigning to ${q(p.name)} hides the function of the same name: ${p.name}(...) now indexes the variable. Choose another name.`),
  unusedVariable: (p) => `${q(p.name)} is assigned a value but never read. Remove it, use it, or end the line without ';' to display it.`,
};

const warnings = {
  'Graphics:decimated': (p) => `series with ${p.decimated} points reduced to ${p.kept} for the plot (the workspace values do not change).`,
  'Graphics:decimated3': (p) => `surface of ${p.rows}×${p.cols} points reduced to ${p.nr}×${p.nc} for the plot (the workspace values do not change).`,
  'Graphics:imaginaryIgnored': () => 'the imaginary parts of complex X and/or Y were ignored.',
  'EEVL:integral:tolerance': () => 'integral: the tolerance was not met; the result may be inaccurate.',
  'MATLAB:singularMatrix': () => 'Matrix is singular to working precision.',
  'MATLAB:nearlySingularMatrix': (p) => `Matrix is singular or badly conditioned; results may be inaccurate. RCOND = ${p.rcond}.`,
};

export const CATALOG_EN = { syntax, runtime, support, host, warnings, diagnostics };
