import { parforMessage } from './parfor.js';
// Mensagens em espanhol (es). Mesmos códigos e parâmetros das tabelas pt-BR e do catálogo en (um teste confere).
// Terminologia: ventana de comandos, espacio de trabajo, punto de interrupción; nomes de função, variáveis, unidades
// e símbolos não são traduzidos. Tradução automática, ainda não revisada por pessoa (docs/I18N.md).

const q = (s) => `'${s}'`;
const dims = (r, c) => `${r}×${c}`;
const found = (s) => (s === '<eol>' ? 'el fin de la línea' : s === '<eof>' ? 'el fin del archivo' : q(s));
const expected = (s) => (s === '<identifier>' ? 'un identificador' : s === '<expression>' ? 'una expresión' : q(s));

const syntax = {
  unterminatedString: (p) => `Cadena sin terminar: falta el ${p.quote} de cierre.`,
  unterminatedBlockComment: () => "Comentario de bloque '%{' sin el '%}' correspondiente.",
  unexpectedChar: (p) => `Carácter inesperado ${q(p.char)}.`,
  invalidNumber: (p) => `Número no válido ${q(p.text)}.`,
  greekLookalike: (p) => `La letra griega ${q(p.char)} es idéntica a la latina ${q(p.latin)}; use ${q(p.latin)}.`,
  octaveComment: () => "'#' no inicia un comentario en EEVL Scripts; use '%'.",
  octaveNot: () => "'!' no es compatible; use '~' para la negación.",
  octaveNotEqual: () => "'!=' no es compatible; use '~=' para distinto.",
  octaveCompoundAssign: (p) => `'${p.op}' no es compatible; escriba la asignación completa, por ejemplo 'a = a ${p.op[0]} b'.`,
  octaveIncrement: (p) => `'${p.op}' no es compatible; escriba 'a = a ${p.op[0]} 1'.`,
  octaveEnd: (p) => `'${p.word}' es sintaxis de Octave; cierre el bloque con 'end'.`,
  octavePrintf: () => "'printf' es de Octave; use 'fprintf' o 'disp'.",
  unexpectedToken: (p) => (p.expected
    ? `Se esperaba ${expected(p.expected)}, pero se encontró ${found(p.found)}.`
    : `Símbolo inesperado: ${found(p.found)}.`),
  expectedStatementEnd: (p) => `Se esperaba ';', ',' o el fin de la línea, pero se encontró ${found(p.found)}.`,
  unclosedBracket: (p) => `Falta cerrar ${q(p.open)} (se esperaba ${q(p.close)}).`,
  missingEnd: (p) => (p.block === 'function' && p.name
    ? `La función '${p.name}' (línea ${p.line}) debe terminar con 'end'.`
    : `El bloque '${p.block}' abierto en la línea ${p.line} no se cerró con 'end'.`),
  strayKeyword: (p) => `'${p.word}' sin bloque correspondiente.`,
  reservedWord: (p) => `'${p.word}' es una palabra reservada (uso futuro) y no puede ser nombre de variable o función.`,
  unsupportedKeyword: (p) => `'${p.word}' todavía no es compatible en esta versión.`,
  dynamicFieldNotSupported: () => 'El campo dinámico x.(nombre) no es compatible en esta versión.',
  invalidAssignTarget: () => 'Lado izquierdo no válido en la asignación: use una variable, un índice o un campo.',
  endOutsideIndex: () => "'end' solo puede aparecer dentro de un índice, por ejemplo A(end).",
  functionInBlock: () => "'function' solo puede aparecer en el nivel del script (al final del archivo), no dentro de if, bucles ni switch.",
  nestedFunction: () => 'Las funciones anidadas no son compatibles; defina funciones locales al final del script.',
  statementAfterFunction: () => 'Después de la primera función local solo pueden aparecer otras funciones; mueva este código antes de las funciones.',
  constantAssignment: (p) => `${q(p.name)} es una constante${p.name === 'π' ? ' (igual a pi)' : ''} y no se puede redefinir; elija otro nombre.`,
  persistentTypeNotSupported: (p) => `'persistent' no se puede combinar con el tipo '${p.type}' en esta versión; quite el tipo.`,
  declExpectedName: (p) => `Se esperaba el nombre de la variable en la declaración '${p.type}', pero se encontró ${found(p.found)}.`,
};

const runtime = {
  dimMismatch: (p) => `Las dimensiones no coinciden en ${q(p.op)}: ${dims(p.r1, p.c1)} y ${dims(p.r2, p.c2)}.`,
  innerDimMismatch: (p) => `Las dimensiones internas no coinciden en ${q(p.op)}: ${dims(p.r1, p.c1)} y ${dims(p.r2, p.c2)}. Para multiplicar elemento a elemento, use '.*'.`,
  notSquare: (p) => `${q(p.op)} requiere una matriz cuadrada (se recibió ${dims(p.r, p.c)}).`,
  matrixPowerExponent: () => "En la potencia de matriz 'A^p', p debe ser un escalar entero. Para la potencia elemento a elemento, use '.^'.",
  domainError: (p, t) => `${t(p.what)}${p.index ? ` (elemento ${p.index}: ${p.value})` : ''}; el resultado sería complejo. Use ${p.suggestion}.`,
  singularMatrix: () => 'Matriz singular o mal condicionada: el sistema no tiene solución única.',
  nonFiniteSystem: () => 'El sistema A\\b contiene NaN o Inf; la solución no está definida.',
  typeError: (p, t) => `La operación ${q(t(p.op))} no está definida para ${t(p.type)}.`,
  logicalNaN: () => 'NaN no se puede convertir a lógico.',
  badIndex: (p, t) => `Índice no válido ${t(p.value)}: los índices deben ser enteros positivos o lógicos.`,
  indexOutOfBounds: (p) => (p.dim === 0
    ? `El índice ${p.index} está fuera de los límites: el arreglo tiene ${p.size} elemento(s).`
    : `El índice ${p.index} está fuera de los límites en la dimensión ${p.dim}: el tamaño es ${p.size}.`),
  logicalIndexTooLong: (p) => `Índice lógico con ${p.length} elementos para un arreglo de ${p.size} elementos.`,
  tooManyDims: () => 'Los arreglos con más de 2 dimensiones todavía no son compatibles.',
  assignCountMismatch: (p) => `La asignación tiene ${p.left} elemento(s) a la izquierda y ${p.right} a la derecha.`,
  deleteShape: () => 'Para eliminar elementos con [], use un único índice o ":" en todas las dimensiones menos una.',
  linearGrowthMatrix: () => 'No se puede ampliar una matriz con un índice lineal; use dos índices (A(i,j)).',
  concatMismatch: (p) => (p.dir === 'h'
    ? `Concatenación horizontal con distinto número de filas (${p.a} y ${p.b}).`
    : `Concatenación vertical con distinto número de columnas (${p.a} y ${p.b}).`),
  charRows: () => 'Las matrices de texto con varias filas quedan fuera de esta versión; use un texto por variable.',
  rangeStep: () => 'El paso de un rango a:p:b no puede ser NaN.',
  rangeTooLong: (p) => `El rango tendría ${p.n} elementos, por encima del límite de ${p.limit}.`,
  scalarRequired: (p, t) => `${q(t(p.what))} debe ser un escalar real.`,
  matrixTooLarge: (p) => `La matriz tendría ${p.n} elementos (${p.mb} MB), por encima del límite de ${p.limit} elementos.`,
  declClass: (p, t) => `${q(p.name)} se declaró ${p.decl}, pero recibió ${t(p.got)}.`,
  declSize: (p) => `${q(p.name)} tiene tamaño fijo ${dims(p.r, p.c)}, pero recibió ${dims(p.r2, p.c2)}. Para permitir otro tamaño, declare con varsize.`,
  declRedeclared: (p) => `${q(p.name)} ya se declaró como ${p.old}; no se puede declarar de nuevo como ${p.decl}.`,
  undefinedFunction: (p) => `Función o variable ${q(p.name)} no definida.${p.command === undefined ? '' : p.ambiguous
    ? ` ${q(p.command)} se leyó como sintaxis de comando porque ${q(p.name)} no es una variable en este punto; si quería una expresión, defina ${q(p.name)} antes o ponga un espacio después del operador.`
    : ` ${q(p.command)} se leyó como sintaxis de comando: una llamada a ${q(p.name)} con argumentos de texto.`}`,
  tooManyInputs: (p) => `${q(p.name)} acepta como máximo ${p.max} argumento(s) de entrada.`,
  tooFewInputs: (p) => `${q(p.name)} requiere al menos ${p.min} argumento(s) de entrada.`,
  tooManyOutputs: (p) => `${q(p.name)} devuelve como máximo ${p.max} valor(es).`,
  badArgument: (p, t) => `${q(t(p.name))}: ${p.detail}`,
  ticNotCalled: () => "Llame a 'tic' antes de 'toc'.",
  userError: (p, t) => t(p.message),
  nonFiniteMatrix: (p) => `${q(p.op)}: la matriz no puede contener NaN ni Inf.`,
  notPositiveDefinite: () => 'La matriz debe ser definida positiva.',
  sysExpected: (p) => `${q(p.name)}: el argumento ${p.which ? `${p.which} ` : ''}debe ser un sistema (tf, zpk o ss).`,
  sysOpUndefined: (p, t) => `La operación ${q(p.op)} no está definida para sistemas${p.hint ? `: ${t(p.hint)}` : ''}.`,
  sysTsMismatch: (p) => `Los sistemas tienen períodos de muestreo distintos (${p.a} y ${p.b}); convierta con c2d o d2c antes de combinarlos.`,
  sysSISORequired: (p) => `${q(p.name)} requiere un sistema SISO (una entrada y una salida).`,
  sysImproper: (p) => `${q(p.name)}: el sistema es impropio (más ceros que polos) y no tiene realización en espacio de estados.`,
  sysNotInvertible: () => 'El sistema no es invertible (numerador nulo o matriz D singular).',
  sysDelayInvalid: (p) => `${q(p.name)}: el retardo debe ser real, finito y ≥ 0${p.discrete ? ' y, en tiempo discreto, un número entero de muestras' : ' (en segundos)'}.`,
  sysDelayNotSupported: (p) => `${q(p.name)} aún no acepta sistemas ${p.mimo ? 'MIMO ' : ''}con retardo; ${p.mimo ? 'el retardo es solo para SISO.' : p.internal ? 'este sistema tiene retardos internos (de la realimentación o de paralelo con retardos distintos); aproxime con pade(sys, N).' : 'aproxime el retardo con pade(sys, N).'}`,
  sysExpDelay: () => "exp de un sistema solo está definida para el retardo puro exp(-T*s), con s = tf('s') continuo y T ≥ 0.",
  sysIllPosed: () => 'Lazo de realimentación mal planteado: I - H*G (término directo) es singular.',
  sysDimMismatch: (p) => `Las dimensiones de los sistemas no coinciden en ${q(p.op)}: ${p.a} (salidas×entradas) y ${p.b}.`,
  sysPowerExponent: () => "En la potencia de sistema 'G^n', n debe ser un escalar entero.",
  sysComplexGain: (p) => `Operación ${q(p.op)}: solo las ganancias reales se pueden combinar con sistemas.`,
  sysNeedsTs: (p) => `${q(p.name)}: la variable 'z' requiere el período de muestreo, como en ${p.name}('z', Ts).`,
  sysNotContinuous: (p) => `${q(p.name)} requiere un sistema de tiempo continuo.`,
  sysNotDiscrete: (p) => `${q(p.name)} requiere un sistema de tiempo discreto.`,
  sysNoProperty: (p) => `Los sistemas no tienen la propiedad ${q(p.name)} (use num, den, z, p, k, A, B, C, D, Ts, nin o nout).`,
  noEnvironment: (p) => `${q(p.name)} necesita el entorno del script (ventana de comandos y espacio de trabajo); no está disponible en este contexto.`,
  badFormat: (p) => `Formato ${q(p.name)} desconocido; use short, long, shortEng o longEng.`,
  noOutput: (p) => `${q(p.name)} no devuelve ningún valor.`,
  figureLimit: (p, t) => `Límite de gráficos alcanzado: ${t(p.what)} (máximo ${p.limit}).`,
  graphicsNotAvailable: (p) => `${q(p.name)} sin argumentos de salida dibuja un gráfico, y los gráficos llegan en la fase 7 de EEVL Scripts; pida los datos con salidas, por ejemplo ${p.hint}.`,
  fileNotFound: (p) => (p.noFolder
    ? `No hay ninguna carpeta abierta: no se puede leer el archivo ${q(p.name)}. Abra la carpeta que contiene el archivo (columna Carpeta).`
    : `Archivo ${q(p.name)} no encontrado en la carpeta abierta. Abra la carpeta que contiene el archivo (columna Carpeta).`),
  badFileName: (p) => `Nombre de archivo no válido ${q(p.name)}: use un archivo de la carpeta abierta, con '/' entre subcarpetas (sin '\\', '..' ni ':').`,
  fileTooLarge: (p) => `El archivo ${q(p.name)} es demasiado grande (${p.mb} MB); el límite es ${p.limit} MB.`,
  fileReadError: (p) => `No se pudo leer el archivo ${q(p.name)} de la carpeta abierta.`,
  fileHash: (p) => `El archivo ${q(p.name)} no es el que declara el script: el sha256 de la línea % @file es otro.`,
  fileLinkLimit: (p) => `El archivo ${q(p.name)} no se leyó: un script abierto desde un enlace lee hasta ${p.limit} archivos junto a él.`,
  fileNotSent: (p) => `El archivo ${q(p.name)} no se envió al script: el nombre no es un texto literal y los archivos de la carpeta superan ${p.limit} MB en total. Escriba el nombre entre comillas en la llamada.`,
  tooManyFiles: (p) => `Demasiados archivos escritos por un script (límite ${p.limit}).`,
  noSuchField: (p) => `La estructura no tiene el campo ${q(p.name)}${p.fields ? ` (campos: ${p.fields})` : ' (no tiene campos)'}.`,
  structArrayField: (p) => `${q('.' + p.name)} requiere una estructura 1×1, pero esta es ${p.size}; use s(k).${p.name} para un elemento.`,
  badFieldName: (p) => `Nombre de campo no válido ${q(p.name)}: use una letra seguida de letras, dígitos o _ (hasta 63 caracteres).`,
  fieldOnNonStruct: (p, t) => `No se puede crear el campo ${q(p.name)} en ${t(p.type)}: solo una estructura, o una variable nueva, recibe campos.`,
  structMismatch: (p) => `Las estructuras tienen campos diferentes (${p.a || 'ninguno'} y ${p.b || 'ninguno'}); todos los elementos de un arreglo de estructuras tienen los mismos campos.`,
  structShape: () => 'Los arreglos de estructuras son vectores fila (1×N) en esta versión; use un solo índice, s(k), o s(1, k).',
  structAssignValue: (p, t) => `s(k) = valor requiere una estructura, o [] para eliminar elementos; el valor es ${t(p.type)}.`,
  tableNames: (p) => p?.name ? `La tabla no tiene la variable ${q(p.name)}.` : "Use nombres válidos y únicos, uno por variable. Properties está reservado.",
  tableHeight: () => "Las variables deben tener la misma altura.",
  tableSchema: () => "Verifique los nombres, el orden, los tipos y los anchos de las variables. Use números, lógicos, celdas o estructuras, con el mismo tipo en cada variable al apilar.",
  tableIndex: () => "Use dos índices, T(filas,variables).",
  tableHeaderName: (p) => `El encabezado ${q(p.name)} no es un nombre de variable válido o se repite. Lea con 'VariableNamingRule', 'modify' (el predeterminado), que ajusta el nombre y guarda el encabezado en T.Properties.VariableDescriptions.`,
  combinationsFactor: (p) => `El factor ${p.k} de combinations (${q(p.name)}) es ${p.what}: use un vector, una celda, un arreglo de estructuras o una tabla, con un nivel por elemento o fila.`,
  combinationsTooLarge: (p) => `combinations daría ${p.rows} filas (factores ${p.factors}), por encima del límite de ${p.limit} elementos. Reduzca los niveles o divida el barrido en partes.`,
  sortKey: (p) => `No se puede ordenar por la variable${p.name ? ' ' + q(p.name) : ''} (${p.kind}): use números, lógicos o una celda de textos.`,
  tableRepeatedName: (p) => `El nombre ${q(p.name)} aparece en más de un factor. Dé nombres distintos a las variables (o use table(..., 'VariableNames', {...}) antes).`,
  groupKey: (p) => `La variable de grupo ${q(p.name)} (${p.kind}) no sirve de clave: use números reales o lógicos de una columna, o una celda de textos.`,
  groupData: (p) => `La variable ${q(p.name)} (${p.kind}) no se puede resumir: los métodos de groupsummary valen para números reales y lógicos.`,
  joinKey: (p) => `La clave ${q(p.name)} de la tabla de la ${p.side === 'left' ? 'izquierda' : 'derecha'} (${p.kind}) no sirve: use números reales o lógicos de una columna, o una celda de textos.`,
  joinNoKeys: () => "Las tablas no tienen variables con el mismo nombre para servir de clave: indíquelas con 'Keys', o 'LeftKeys' y 'RightKeys'.",
  joinRepeatedKey: (p) => `La clave (${p.key}) se repite en la tabla de la derecha: en join, cada clave de la derecha aparece una sola vez.`,
  joinMissingKey: (p) => `La clave (${p.key}) de la fila ${p.row} de la tabla de la izquierda no existe en la tabla de la derecha.`,
  fillText: (p) => `La variable de texto${p.name ? ' ' + q(p.name) : ''} solo se rellena con 'constant' y un texto, 'previous', 'next' o 'nearest' (sin 'linear' ni extremos numéricos).`,
  fillComplex: (p) => `fillmissing no rellena números complejos${p.name ? ' (' + q(p.name) + ')' : ''}: separe real(x) e imag(x).`,
  timetableTime: (p) => `El tiempo de un timetable${p.name ? ' (' + q(p.name) + ')' : ''} debe ser un vector real de una columna, en segundos, solo con valores finitos.`,
  timetableRepeated: (p) => `El instante t = ${p.time} se repite. Indique qué hacer con 'RepeatedTimes': 'first', 'last', 'mean' o 'step' (un escalón: el valor de antes y el de después).`,
  timetableUnsorted: (p) => `Los tiempos del timetable no están en orden creciente (t = ${p.time} viene después de un tiempo mayor): ordénelos con sortrows(TT).`,
  retimeVariable: (p) => `La variable ${q(p.name)} (${p.kind}) no puede cambiar de base de tiempo: retime y synchronize valen para números reales y lógicos.`,
  csvQuote: () => 'Una comilla doble abre un campo y no se cierra en el archivo. Cierre la comilla o escriba "" para una comilla dentro del texto.',
  tableWriteColumn: (p) => `La variable ${q(p.name)} no tiene representación CSV sin ambigüedad (${p.kind}). Grabe otra tabla solo con variables de números, lógicos o textos, por ejemplo T(:, {'Caso', 'Perda_W'}).`,
  braceNotCell: (p) => `Las llaves {…} indexan celdas y tablas; el valor es ${p.type}. Use paréntesis para indexar una matriz.`,
  cellMultiple: (p) => `c{…} eligió ${p.n} posiciones; aquí las llaves leen o escriben una posición a la vez. Use c(…) para obtener otra celda.`,
  cellAssign: (p) => `c(…) = valor en una celda pide otra celda, como c(2) = {valor}, o [] para borrar; el valor es ${p.type}. Use c{2} = valor para guardar el propio valor.`,
  cellConcat: () => 'Para unir con [ ], todos los valores deben ser celdas. Ponga el valor entre llaves: [c, {x}].',
  tableBraceAssign: () => 'T{…} = valor todavía no escribe en una tabla. Use T.nombre = columna para reemplazar una variable entera.',
  tableIndexAssign: () => 'T(…) = valor todavía no escribe en una tabla. Use T.nombre = columna para reemplazar una variable entera.',
  structArgs: () => "struct necesita pares nombre, valor, por ejemplo struct('a', 1, 'b', 'texto').",
  evlmArgs: (p) => `${q(p.name)} recibe el archivo .evlm y los parámetros en pares nombre, valor o en una estructura: ${p.name}('modelo.evlm', 'Kp', 10) o ${p.name}('modelo.evlm', p).`,
  modelArgs: () => "component recibe el modelo y los parámetros en pares nombre, valor: component('mosfet', 'Ron', 0.05) o component('cargas/rl.evlm', 'R', 2, 'pins', pins).",
  modelBad: (p) => `El valor de ${q(p.name)} no es un modelo de component(...) válido (en ${p.field}): use component(...) para construirlo.`,
  evlmBadValue: (p, t) => `El valor del parámetro ${q(p.name)} debe ser un número, un vector o matriz real, un texto o true/false; es ${t(p.type)}.`,
  evlmInvalid: (p) => `El modelo ${q(p.file)} no se puede simular con esos valores:\n${p.detail}`,
  evlmFailed: (p) => `La simulación de ${q(p.file)} falló: ${p.detail}`,
  parforEvlmFile: (p) => `${q(p.name)} no se envió a los Workers del parfor: escriba el nombre del archivo .evlm como texto en el cuerpo del parfor o en las funciones que llama (por ejemplo simulate('modelo.evlm')).`,
  parforSimpleC: () => 'los bloques simple_c necesitan el compilador de C, que no se ejecuta dentro de parfor: use for para este modelo.',
  asyncOnly: (p) => `${q(p.name)} espera el resultado del simulador y solo se puede llamar por su nombre, en un script o en una función; no por feval ni por un handle (@${p.name}).`,
  asyncInSyncCall: () => 'Una función que llama a simulate o validate no se puede usar aquí: ode45, integral, arrayfun y similares la llaman sin esperar. fminsearch, fminbnd y fzero esperan; en Fast Run, pásele la función directamente (@f, @(x) ... o una variable del mismo script o función) o use Run.',
};

const support = {
  internalError: (p) => `Error interno de EEVL Scripts: ${p.detail}`,
  recursionTooDeep: (p) => (p && p.limit ? `Recursión demasiado profunda: más de ${p.limit} llamadas anidadas de funciones (en '${p.name}').` : 'Recursión demasiado profunda: se superó el límite de llamadas anidadas.'),
  noOutput: (p) => `${q(p.name)} no devuelve ningún valor, pero el resultado se usó en una expresión.`,
  outputNotAssigned: (p) => `La salida ${q(p.output)} de la función ${q(p.name)} no se asignó antes del fin de la función.`,
  outputsMissing: (p) => `La asignación múltiple necesita al menos ${p.index} valor(es), pero la expresión devolvió ${p.got}.`,
  scalarLogicalRequired: (p) => `Los operandos de ${q(p.op)} deben ser escalares lógicos. Para arreglos, use '${p.op === '&&' ? '&' : '|'}' o all(...)/any(...).`,
  switchSubject: () => "La expresión del 'switch' debe ser un escalar o un texto.",
  fieldAccess: (p, t) => `No se puede acceder al campo ${q(p.name)} de ${t(p.type)}: solo las estructuras y los objetos 'sys' tienen campos.`,
  fieldNotFound: (p) => `El objeto 'sys' no tiene el campo ${q(p.name)}.`,
  argClass: (p, t) => `${q(p.func)}: el argumento ${q(p.name)} debe ser de la clase ${p.expected}, pero es ${t(p.got)}.`,
  argSize: (p) => `${q(p.func)}: el argumento ${q(p.name)} debe tener tamaño ${p.expected}, pero tiene ${p.r}×${p.c}.`,
  argValidator: (p) => `${q(p.func)}: el argumento ${q(p.name)} no cumple ${p.validator}.`,
  asyncHandle: (p) => `Un handle (@${p.name}) no puede apuntar a simulate ni a validate; llámela por su nombre, dentro de una función propia si necesita un handle.`,
  braceOnFunction: (p) => `${p.name} es una función: las llaves {…} solo indexan una variable (celda o tabla).`,
  nestedIndexAssign: () => 'La asignación indexada anidada, como a(1)(2) = x, no es compatible; use una variable intermedia.',
  breakOutsideLoop: (p) => `'${p.word}' solo se puede usar dentro de un bucle for o while.`,
  endInFunctionCall: (p) => `'end' solo vale dentro del índice de una variable; aquí ${q(p.name)} es una función.`,
  endOutsideIndex: () => "'end' solo puede aparecer dentro de un índice, por ejemplo A(end).",
  protectedName: (p) => `El nombre '${p.name}' pertenece a una función existente. Elija otro nombre.`,
  duplicateFunction: (p) => `La función local ${q(p.name)} está definida más de una vez (la primera en la línea ${p.line}).`,
  duplicateParam: (p) => `El nombre ${q(p.name)} aparece más de una vez en los parámetros de la función ${q(p.func)}.`,
  varargUnsupported: (p) => `${q(p.name)} (varargin/varargout) no es compatible en esta versión; declare los parámetros explícitamente.`,
  argumentsUnsupported: (p) => `Bloque 'arguments': ${p.what} no es compatible en esta versión.`,
  argumentsUnknownName: (p) => `Bloque 'arguments': ${q(p.name)} no es un parámetro de la función ${q(p.func)}.`,
  namedArgNotSupported: (p) => `El argumento con nombre (${p.name}=...) no es compatible en esta versión; pase los valores por posición.`,
  handleQualified: (p) => `El handle a un nombre calificado (@${p.name}) no es compatible en esta versión.`,
  persistentOutsideFunction: (p) => `'persistent' solo se puede usar dentro de una función (la variable ${q(p.name)} está en el nivel del script).`,
  persistentConflict: (p) => `La variable ${q(p.name)} no puede ser persistente: ya es parámetro, salida o fue asignada antes de la declaración 'persistent'.`,
  declAfterUse: (p) => `La variable ${q(p.name)} se declara después de haber sido asignada; declárela antes del primer uso.`,
  nestingTooDeep: (p) => `El script tiene un anidamiento demasiado profundo (${p.depth} niveles; el máximo es ${p.max}). Divida la expresión o el bloque en partes.`,
  nameCollision: (p) => `Los nombres ${q(p.a)} y ${q(p.b)} generan el mismo identificador interno; cambie el nombre de uno de ellos.`,
  parforFailed: p => parforMessage(p, 'es'),
  parforUnsupported: () => 'parfor requiere asignaciones independientes y(i), temporales locales y funciones numéricas sin efectos secundarios.',
  unsupportedMode: (p) => `El modo de traducción ${q(p.mode)} no es compatible con este traductor ('debug' y 'fast').`,
  noSection: (p) => `No hay sección (%%) en la línea ${p.line}.`,
  emptySelection: () => 'La selección está vacía: no hay nada que ejecutar.',
  badSelection: () => 'La selección no es válida para este texto.',
  invalidExportFunction: (p) => `El nombre ${q(p.name)} no puede usarse como función exportada.`,
  unknownExportFunction: (p) => `La función exportada ${q(p.name)} no está definida en el código.`,
  generatedCodeRejected: (p) => `El código generado fue rechazado por el validador de seguridad: ${p.detail}`,
};

const host = {
  workerFailed: (p) => `Falla en el Worker de ejecución: ${p.detail}`,
};

const example = (p) => (p.dims >= 2 ? `${p.name} = zeros(m, n)` : `${p.name} = zeros(1, n)`);

const diagnostics = {
  growInLoop: (p) => (p.form === 'end'
    ? `${q(p.name)} crece en cada vuelta del bucle (${p.name}(end+1) = ...): el vector se reasigna y se copia en cada paso. Si el tamaño final es conocido, preasigne antes del bucle, por ejemplo ${example(p)} o real ${example(p)}.`
    : `${q(p.name)} se crea o se amplía por indexación dentro del bucle sin preasignación: la memoria se reasigna en cada paso. Preasigne antes del bucle, por ejemplo ${example(p)} o real ${example(p)}.`),
  undefinedBeforeUse: (p) => `${q(p.name)} no es una variable asignada antes de este punto ni una función del script o del registro (¿nombre mal escrito?). Llegar a esta línea produce un error.`,
  commandAmbiguous: (p) => `${q(p.text)} se lee como sintaxis de comando, ${p.name}('...'), porque ${q(p.name)} no es una variable en este punto. Si quería una expresión, defina ${q(p.name)} antes o ponga un espacio después del operador (por ejemplo ${p.name} - 1).`,
  shadowsFunction: (p) => (p.name === 'i' || p.name === 'j'
    ? `${q(p.name)} también es la unidad imaginaria; tras esta asignación ${q(p.name)} deja de ser la unidad imaginaria en este script.`
    : `Asignar a ${q(p.name)} oculta la función del mismo nombre: ${p.name}(...) pasa a indexar la variable. Elija otro nombre.`),
  unusedVariable: (p) => `${q(p.name)} recibe un valor pero nunca se lee. Elimínela, úsela o termine la línea sin ';' para mostrarla.`,
};

const warnings = {
  'Graphics:decimated': (p) => `la serie con ${p.decimated} puntos se redujo a ${p.kept} para el gráfico (los valores del espacio de trabajo no cambian).`,
  'Graphics:decimated3': (p) => `la superficie de ${p.rows}×${p.cols} puntos se redujo a ${p.nr}×${p.nc} para el gráfico (los valores del espacio de trabajo no cambian).`,
  'Graphics:imaginaryIgnored': () => 'se ignoraron las partes imaginarias de X y/o Y complejos.',
  'EEVL:integral:tolerance': () => 'integral: no se alcanzó la tolerancia; el resultado puede ser impreciso.',
  'MATLAB:singularMatrix': () => 'Matriz singular con la precisión de trabajo.',
  'MATLAB:nearlySingularMatrix': (p) => `Matriz singular o mal condicionada; los resultados pueden ser imprecisos. RCOND = ${p.rcond}.`,
};

export const CATALOG_ES = { syntax, runtime, support, host, warnings, diagnostics };
