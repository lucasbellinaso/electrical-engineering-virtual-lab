// Tradução automática (espanhol), NÃO revisada por pessoa, das descrições do Function Registry (`doc`) e dos textos das
// formas de uso de help-forms.js. Mapas por nome de função: o registro e o código das formas não são duplicados.
// `FORMS[nome]` é a lista de textos na mesma ordem de `HELP_FORMS[nome].forms`; o teste tests/script-help-i18n.test.mjs
// confere nomes, quantidades e que nomes de função e código citados no texto não mudam.

export const DOCS = {
 "simulate": "Simula un modelo .evlm de la carpeta abierta: r = simulate('modelo.evlm', 'Kp', 10) da r.t, r.signals, r.time, r.checks, r.passed, r.params y r.info, con todas las muestras grabadas.",
 "validate": "Comprueba un modelo .evlm de la carpeta abierta con los valores dados, sin simular: [ok, problemas] = validate('modelo.evlm', 'Kp', 2000).",
 "component": "Descriptor de un modelo para un parámetro de modelo del .evlm: Q = component('mosfet', 'Ron', 0.05) (catálogo), component('#carga_rl') (submodelo del propio archivo) o component('cargas/rl.evlm', 'R', 2) (archivo de la carpeta), con 'pins', estructura para conectar puertos de nombres distintos; va en simulate('m.evlm', 'SwitchModel', Q).",
 "ismodel": "Verdadero si el valor es un descriptor de modelo, como lo arma component(...).",
 "struct": "Estructura 1×1 con campos con nombre: struct('a', 1, 'b', 'texto'); struct() no tiene campos.",
 "cell": "Celda con [] en cada posición: cell(n) es n×n, cell(m, n) es m×n. Guarde un valor con c{k} = valor.",
 "iscell": "Verdadero si el valor es una celda.",
 "iscellstr": "Verdadero si el valor es una celda en la que toda posición es texto.",
 "num2cell": "Cada elemento de una matriz en una posición de una celda de la misma forma.",
 "cell2mat": "Une el contenido de una celda en una matriz: cada fila lado a lado, luego una sobre la otra.",
 "readtable": "Lee una tabla de un archivo de texto delimitado de la carpeta abierta: la primera línea da los nombres, y el tipo de cada variable sale de sus campos (números, true/false o texto). Opciones: 'Delimiter', 'DecimalSeparator', 'ReadVariableNames', 'VariableNamingRule', 'TreatAsMissing'.",
 "writetable": "Graba una tabla en un archivo de texto delimitado de la carpeta abierta, con los nombres en la primera línea y números que se leen iguales. Opciones: 'Delimiter', 'DecimalSeparator', 'WriteVariableNames'. Las estructuras, los complejos y las celdas que no son texto se rechazan.",
 "table2struct": "Un registro por fila, en un array de estructuras 1×N: table2struct(T). Con 'ToScalar', true, una estructura 1×1 con cada variable entera en un campo.",
 "struct2table": "Una fila por registro de un array de estructuras, con los nombres de los campos. En una estructura 1×1 cada campo ya es una variable; use 'AsArray', true para tratarla como un registro.",
 "combinations": "Todas las combinaciones de los factores, una por fila, con el último factor variando más rápido. Cada factor es un vector, una celda, un arreglo de estructuras o una tabla; los nombres vienen de las variables. Un factor vacío da cero filas.",
 "sortrows": "Ordena las filas de una tabla o matriz, de forma estable. sortrows(T, 'Perda_W'), sortrows(T, {'a','b'}, {'ascend','descend'}), sortrows(A, -2) (columna 2 descendente). [B, i] = sortrows(...) devuelve también el orden. NaN va al final con 'ascend'.",
 "head": "Las primeras k filas (8 si se omite) de una tabla, matriz o celda.",
 "tail": "Las últimas k filas (8 si se omite) de una tabla, matriz o celda.",
 "summary": "Resumen de cada variable de una tabla: tamaño, tipo, mínimo, mediana, máximo y ausentes (NaN) de los números, conteo de true/false de los lógicos y textos vacíos. Sin salida, imprime; con salida, devuelve una estructura con un campo por variable.",
 "groupsummary": "Resumen por grupo: groupsummary(T, 'Carga', 'mean', 'Perda_W') da una fila por valor de Carga, en orden ascendente, con GroupCount y mean_Perda_W. Métodos: mean, sum, min, max, range, median, std, var, nnz, nummissing (los NaN se ignoran). Un valor ausente en la clave forma un grupo al final ('IncludeMissingGroups', false lo quita).",
 "join": "Agrega a la tabla A las variables de B por la clave: join(A, B) usa las variables con el mismo nombre; 'Keys', 'LeftKeys' y 'RightKeys' eligen. Mantiene el orden de A; cada clave de A debe existir en B, y las claves de B no se repiten.",
 "rmmissing": "Quita las filas con algún ausente (NaN, o '' en una celda de textos); en un vector, los elementos. 'MinNumMissing', n quita solo las que tienen al menos n; 'DataVariables' elige las variables de una tabla. [Y, tf] = rmmissing(X) da las filas quitadas.",
 "fillmissing": "Rellena los ausentes columna por columna: 'constant' v, 'previous', 'next', 'nearest' o 'linear' (por la posición o por 'SamplePoints'). 'EndValues' decide los extremos: 'extrap' (predeterminado), 'none', 'previous', 'next' o un número. [Y, tf] = fillmissing(...) da dónde rellenó.",
 "timetable": "Tabla con el tiempo (en segundos) en la primera variable, Time: timetable(t, x, y), timetable(x, 'SampleRate', fs), timetable(x, 'TimeStep', dt, 'StartTime', t0) o timetable(x, 'RowTimes', t). Úsela con retime y synchronize.",
 "table2timetable": "Timetable a partir de una tabla: la primera variable pasa a ser el tiempo, o la variable (o el vector) de 'RowTimes'.",
 "timetable2table": "Tabla común a partir de un timetable, con el tiempo como primera variable.",
 "istimetable": "Verdadero si el valor es un timetable.",
 "retime": "Lleva un timetable a otra base de tiempo: retime(TT, t, 'linear') o retime(TT, 'regular', 'previous', 'TimeStep', dt). Métodos: fillwithmissing (predeterminado), fillwithconstant, previous (retención de orden cero), next, nearest, linear, y mean, sum, min, max, count por intervalo. Fuera de los datos da NaN ('EndValues', 'extrap' o un número lo cambian); los tiempos repetidos son error ('RepeatedTimes': first, last, mean o step, que trata el instante como un escalón).",
 "synchronize": "Une timetables en una base de tiempo común: synchronize(TT1, TT2) en la unión de los tiempos, sin interpolar (NaN donde no hay muestra); synchronize(TT1, TT2, 'union', 'linear'), 'intersection', 'first', 'last', un vector o 'regular' con 'TimeStep'. Mismas políticas que retime. Los nombres repetidos reciben _1, _2.",
 "table": "Agrupa variables de igual altura. Use table(L,C) o table(L,C,'VariableNames',{'x','y'}). Consulte T.Properties.VariableNames y filtre con T(T.x>0,:).",
 "height": "Número de filas.",
 "width": "Número de variables de la tabla o columnas de la matriz.",
 "istable": "Verdadero para tablas.",
 "isstruct": "Verdadero si el valor es una estructura (o un arreglo de estructuras).",
 "isfield": "Verdadero si la estructura tiene el campo con ese nombre; falso si el valor no es una estructura.",
 "pow2db": "Potencia en decibelios: 10·log10(y), elemento a elemento (para magnitudes use mag2db). 0 da -Inf; un valor negativo es un error.",
 "db2pow": "Potencia a partir de decibelios: 10^(ydb/10), elemento a elemento.",
 "sinc": "Seno cardinal normalizado sin(πx)/(πx), con sinc(0) = 1, elemento a elemento.",
 "rectpuls": "Pulso rectangular de ancho w (por defecto 1) centrado en 0: 1 para -w/2 ≤ t < w/2 y 0 fuera.",
 "tripuls": "Pulso triangular de ancho w (por defecto 1) e inclinación s en [-1, 1] (por defecto 0): pico 1 en t = s·w/2 y cero fuera de (-w/2, w/2).",
 "square": "Onda cuadrada de período 2π y amplitud 1: +1 durante duty % del período (por defecto 50) y -1 en el resto.",
 "sawtooth": "Diente de sierra de período 2π: sube de -1 a 1 en la fracción width del período (por defecto 1) y vuelve a -1 en el resto; width = 0,5 da la onda triangular.",
 "chirp": "Coseno de frecuencia variable que va de f0 en t = 0 a f1 en t = t1: chirp(t, f0, t1, f1, método, phi), con método 'linear' (por defecto), 'quadratic' o 'logarithmic' y fase inicial phi en grados. Valores por defecto f0 = 0, t1 = 1, f1 = 100.",
 "upsample": "Aumenta la tasa por un factor entero n intercalando n-1 ceros entre muestras; upsample(x, n, fase) desplaza las muestras. Matriz: por columna.",
 "downsample": "Reduce la tasa por un factor entero n conservando una muestra de cada n: x(fase+1:n:end). Matriz: por columna. No filtra antes (use filter para evitar el aliasing).",
 "hilbert": "Señal analítica x + j·H{x} por la FFT (por columna): la parte imaginaria es la transformada de Hilbert; abs da la envolvente y angle la fase instantánea. hilbert(x, n) usa n puntos.",
 "periodogram": "Densidad espectral de potencia unilateral: [pxx, f] = periodogram(x, ventana, nfft, fs). Ventana rectangular por defecto (o un vector del tamaño de x), nfft por defecto max(256, 2^nextpow2(N)); sin fs, f en rad/muestra. Use [] para mantener un valor por defecto.",
 "pwelch": "Densidad espectral de potencia por el método de Welch (promedio de periodogramas con ventana y solapados): [pxx, f] = pwelch(x, ventana, noverlap, nfft, fs). Por defecto: 8 segmentos con ventana de Hamming y 50 % de solapamiento.",
 "bandpower": "Potencia media mean(|x|²) de una señal (por columna en matrices).",
 "qfunc": "Función Q de la normal estándar: Q(x) = ½·erfc(x/√2), probabilidad de que una normal estándar supere x.",
 "qfuncinv": "Inversa de la función Q: x tal que Q(x) = y, para y en [0, 1] (NaN fuera).",
 "latexname": "Define la notación LaTeX de una variable.",
 "d2d": "d2d(sys, Ts[, método[, Wc]]): cambia el período de muestreo mediante d2c y c2d con el mismo método. Métodos 'zoh' (por defecto), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (Wc por debajo de Nyquist en ambos períodos), 'matched' (SISO) y 'euler' (didáctico).",
 "c2dm": "[numd, dend] = c2dm(num, den, Ts[, método[, Wc]]) o [Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, Ts[, método[, Wc]]): mismo cálculo de c2d, con salida en coeficientes (filas) o matrices. Métodos 'zoh' (por defecto), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc en rad/s), 'matched' (SISO), 'euler' (directo, didáctico) e 'impulse' (sistemas estrictamente propios). Ts positivo finito; sin sistemas impropios.",
 "zeros": "Matriz de ceros: zeros(n), zeros(m,n) o zeros([m n]).",
 "ones": "Matriz de unos: ones(n), ones(m,n) o ones([m n]).",
 "eye": "Matriz identidad: eye(n), eye(m,n) o eye([m n]).",
 "size": "Tamaño: size(A) da [filas columnas]; size(A,k) da una dimensión; [r,c] = size(A).",
 "numel": "Número de elementos.",
 "length": "Mayor dimensión (0 si está vacío).",
 "isempty": "Verdadero si el valor no tiene elementos.",
 "linspace": "n puntos igualmente espaciados de a hasta b (n = 100 por defecto).",
 "repmat": "Repite la matriz: repmat(A, m, n) o repmat(A, [m n]).",
 "abs": "Valor absoluto (módulo, si es complejo). Siempre real.",
 "sqrt": "Raíz cuadrada. Un real negativo es un error (use complexsqrt); un complejo da un complejo.",
 "complexsqrt": "Raíz cuadrada con resultado siempre complejo.",
 "exp": "Exponencial elemento a elemento; exp(-T*s), con s = tf('s'), es el retardo puro de T segundos.",
 "log": "Logaritmo natural. Un real negativo es un error (use complexlog); log(0) = -Inf.",
 "complexlog": "Logaritmo natural con resultado siempre complejo.",
 "power": "Potencia elemento a elemento (a.^b). Una base negativa con exponente no entero es un error (use complexpower).",
 "complexpower": "Potencia elemento a elemento con resultado siempre complejo.",
 "sin": "Seno (radianes).",
 "cos": "Coseno (radianes).",
 "real": "Parte real.",
 "imag": "Parte imaginaria.",
 "conj": "Complejo conjugado.",
 "angle": "Argumento en radianes, en (-π, π].",
 "round": "Redondea al entero más cercano; las mitades se alejan de cero.",
 "mod": "Resto de la división con el signo del divisor; mod(x, 0) = x.",
 "sum": "Suma por columna (o a lo largo de dim).",
 "prod": "Producto por columna (o a lo largo de dim).",
 "mean": "Media por columna (o a lo largo de dim); mean([]) = NaN.",
 "max": "Máximo: max(A), [m,i] = max(A), max(A,[],dim) y max(A,B) con broadcasting. NaN se ignora.",
 "min": "Mínimo: min(A), [m,i] = min(A), min(A,[],dim) y min(A,B) con broadcasting. NaN se ignora.",
 "tan": "Tangente (radianes).",
 "asin": "Arcoseno. Un real con |x| > 1 es un error (use complexasin); un complejo da un complejo.",
 "acos": "Arcocoseno. Un real con |x| > 1 es un error (use complexacos); un complejo da un complejo.",
 "atan": "Arcotangente, en (-π/2, π/2).",
 "atan2": "Arcotangente de cuatro cuadrantes atan2(Y, X), en [-π, π], con broadcasting. Solo reales.",
 "sinh": "Seno hiperbólico.",
 "cosh": "Coseno hiperbólico.",
 "tanh": "Tangente hiperbólica.",
 "asinh": "Arcoseno hiperbólico.",
 "acosh": "Arcocoseno hiperbólico. Un real menor que 1 es un error (use complexacosh).",
 "atanh": "Arcotangente hiperbólica. Un real con |x| > 1 es un error (use complexatanh); atanh(1) = Inf.",
 "log10": "Logaritmo decimal. Un real negativo es un error (use complexlog10); log10(0) = -Inf.",
 "log2": "Logaritmo en base 2. Un real negativo es un error (use complexlog2). [f,e] = log2(x) da x = f·2^e con |f| en [0.5, 1).",
 "complexasin": "Arcoseno con resultado siempre complejo (asin de 2 da 1.5708 - 1.3170i).",
 "complexacos": "Arcocoseno con resultado siempre complejo.",
 "complexacosh": "Arcocoseno hiperbólico con resultado siempre complejo.",
 "complexatanh": "Arcotangente hiperbólica con resultado siempre complejo.",
 "complexlog10": "Logaritmo decimal con resultado siempre complejo.",
 "complexlog2": "Logaritmo en base 2 con resultado siempre complejo.",
 "floor": "Redondea hacia -Inf (complejo: parte real e imaginaria por separado).",
 "ceil": "Redondea hacia +Inf (complejo: parte real e imaginaria por separado).",
 "fix": "Redondea hacia cero (complejo: parte real e imaginaria por separado).",
 "sign": "Signo: -1, 0 o 1; para complejos, z./abs(z) (0 en 0).",
 "idivide": "División entera de enteros: idivide(a, b, opt), opt = 'fix' (por defecto, hacia cero), 'floor', 'ceil' o 'round' (las mitades se alejan de cero), con broadcasting. a y b deben ser enteros; b = 0 es un error.",
 "rem": "Resto de la división con el signo del dividendo; rem(x, 0) = NaN. Compare mod (signo del divisor).",
 "hypot": "Hipotenusa sqrt(a^2 + b^2) sin desbordamiento intermedio; los complejos entran por su módulo. Siempre real.",
 "nthroot": "Raíz n-ésima real. x negativo exige n entero impar (nthroot(-8, 3) = -2); de lo contrario es un error.",
 "horzcat": "Concatenación horizontal, equivalente a [A, B, ...].",
 "vertcat": "Concatenación vertical, equivalente a [A; B; ...].",
 "cat": "cat(dim, A, B, ...): dim = 1 es vertical, dim = 2 es horizontal. dim > 2 no es compatible (solo 2-D).",
 "fliplr": "Invierte el orden de las columnas (espejo izquierda-derecha).",
 "flipud": "Invierte el orden de las filas (espejo arriba-abajo).",
 "circshift": "Desplaza circularmente: circshift(A, k) (primera dimensión no singleton), circshift(A, k, dim) o circshift(A, [kr kc]).",
 "tril": "Parte triangular inferior: tril(A) o tril(A, k) (k > 0 incluye diagonales por encima de la principal).",
 "triu": "Parte triangular superior: triu(A) o triu(A, k) (k < 0 incluye diagonales por debajo de la principal).",
 "find": "Índices de los elementos no nulos: find(X), find(X, n), find(X, n, 'last'), [r, c] = find(X), [r, c, v] = find(X).",
 "any": "Verdadero si algún elemento es no nulo (por columna o a lo largo de dim); any([]) es falso.",
 "all": "Verdadero si todos los elementos son no nulos (por columna o a lo largo de dim); all([]) es verdadero.",
 "nnz": "Número de elementos no nulos.",
 "sort": "Ordena (estable): sort(A), sort(A, dim), sort(A, 'descend'), [B, I] = sort(A). NaN queda al final (al principio en descend).",
 "unique": "Valores sin repetición, ordenados: C = unique(A), [C, ia, ic] = unique(A) con C = A(ia) y A(:) = C(ic); opciones 'first' (por defecto), 'last', 'stable'. Cada NaN es distinto. Sin 'rows'.",
 "cumsum": "Suma acumulada por columna (o a lo largo de dim).",
 "cumprod": "Producto acumulado por columna (o a lo largo de dim).",
 "dot": "Producto escalar (conjuga el primer argumento): dot(A, B) o dot(A, B, dim).",
 "cross": "Producto vectorial de vectores de 3 elementos (o 3×N / N×3 a lo largo de la dimensión de tamaño 3).",
 "isscalar": "Verdadero si el valor tiene exactamente un elemento (1×1).",
 "isvector": "Verdadero para vectores fila 1×N o columna N×1 (N ≥ 0).",
 "isrow": "Verdadero para un vector fila (1×N).",
 "iscolumn": "Verdadero para un vector columna (N×1).",
 "ismatrix": "Verdadero para cualquier valor 2-D (todos los valores de esta versión).",
 "islogical": "Verdadero si el valor es lógico.",
 "ischar": "Verdadero si el valor es texto (char).",
 "isnumeric": "Verdadero si el valor es numérico (double, real o complejo); lógico y texto no lo son.",
 "isfloat": "Verdadero si el valor es de punto flotante (double).",
 "isreal": "Verdadero si el valor no se guarda como complejo (un complejo con parte imaginaria cero sigue siendo complejo).",
 "logical": "Convierte números en lógicos: distinto de cero pasa a verdadero. NaN es un error.",
 "complex": "Construye un valor complejo a partir de las partes real e imaginaria; el resultado es siempre complejo.",
 "isnan": "Elemento a elemento: verdadero donde hay NaN (en cualquier parte, si es complejo).",
 "isinf": "Elemento a elemento: verdadero donde hay Inf o -Inf (en cualquier parte, si es complejo).",
 "isfinite": "Elemento a elemento: verdadero donde el valor es finito (NaN e Inf dan falso).",
 "isequal": "Verdadero si todos los argumentos tienen el mismo tamaño y valores iguales (cualquier clase numérica, texto o lógico; estructuras con los mismos campos, en cualquier orden); NaN ≠ NaN.",
 "ismember": "flag = ismember(A, S): verdadero donde el elemento de A está en S. [flag, loc] también da el menor índice en S (0 si no está).",
 "xor": "O exclusivo elemento a elemento, con broadcasting.",
 "pi": "π = 3,14159...; pi(m,n) da una matriz m×n de π.",
 "Inf": "Infinito; Inf(m,n) da una matriz m×n de Inf.",
 "NaN": "Not-a-Number; NaN(m,n) da una matriz m×n de NaN.",
 "true": "Lógico verdadero; true(m,n) da una matriz lógica m×n de verdaderos.",
 "false": "Lógico falso; false(m,n) da una matriz lógica m×n de falsos.",
 "i": "Unidad imaginaria 0+1i.",
 "j": "Unidad imaginaria 0+1i.",
 "eps": "eps = 2^-52; eps(x) es el espaciado entre x y el siguiente double (eps(0) = 2^-1074, eps(Inf) = NaN).",
 "intmax": "Mayor entero de la clase (por defecto int32), devuelto como double.",
 "realmax": "Mayor double finito (1,7977e+308).",
 "realmin": "Menor double normalizado positivo (2,2251e-308).",
 "flintmax": "Mayor entero consecutivo exacto en double (2^53).",
 "rand": "Números pseudoaleatorios uniformes en (0,1); rand(m,n) da una matriz m×n. Generador propio (no coincide con el de MATLAB).",
 "randn": "Números pseudoaleatorios normales (media 0, desviación 1); randn(m,n) da una matriz m×n. Generador propio.",
 "randi": "Enteros aleatorios uniformes: randi(imax, m, n) en 1..imax, randi([imin imax], m, n) en imin..imax.",
 "randperm": "Permutación aleatoria de 1..n en fila: randperm(n), o k valores sin repetición: randperm(n, k). Mismo generador que rand (rng lo reproduce).",
 "rng": "rng(semilla), rng('default') o rng('shuffle') reinicia el generador; s = rng devuelve la semilla actual (rng(x) devuelve la anterior).",
 "tic": "Inicia el cronómetro; t = tic devuelve un id (microsegundos) para usar en toc(t).",
 "toc": "Segundos transcurridos desde el último tic (o desde toc(id) con el id de t = tic).",
 "sprintf": "Da formato a datos como texto: sprintf(fmt, A, ...). Acepta %d %i %u %f %e %g %x %o %c %s %%, indicadores, ancho y precisión; el formato se recicla sobre todos los elementos.",
 "fprintf": "Escribe texto con formato en la salida: fprintf(fmt, ...) o fprintf(1, fmt, ...). Devuelve el número de bytes escritos.",
 "num2str": "Convierte un número en texto: num2str(x), num2str(x, precisión) o num2str(x, formato). El texto vuelve igual; los vectores fila usan el espaciado de MATLAB.",
 "mat2str": "Texto que reproduce la matriz en sintaxis MATLAB: mat2str(A) o mat2str(A, n) con n dígitos (por defecto 15).",
 "strcmp": "Verdadero si los dos argumentos son texto con el mismo contenido (distingue mayúsculas). Un no texto da falso.",
 "strcmpi": "Como strcmp, pero ignora mayúsculas y minúsculas.",
 "strncmp": "Compara los n primeros caracteres de dos textos; falso si alguno tiene menos de n caracteres.",
 "strncmpi": "Como strncmp, pero ignora mayúsculas y minúsculas.",
 "strcat": "Concatena textos, eliminando el espacio en blanco final de cada argumento.",
 "upper": "Convierte el texto a mayúsculas; los valores que no son texto vuelven sin cambios.",
 "lower": "Convierte el texto a minúsculas; los valores que no son texto vuelven sin cambios.",
 "strtrim": "Elimina espacios en blanco (y nulos) del inicio y del final de un texto.",
 "strrep": "Reemplaza las apariciones de un fragmento por otro: strrep(texto, antiguo, nuevo).",
 "str2double": "Convierte texto en un número real; NaN si el texto no es un número válido. Acepta Inf, NaN y notación científica; un texto complejo como 3+4i es un error (use complex).",
 "error": "Interrumpe el script con un mensaje: error(msg), error(fmt, args...) o error(id, fmt, args...) con id en el formato paquete:id.",
 "warning": "Emite una advertencia sin interrumpir: warning(msg), warning(fmt, args...) o warning(id, fmt, args...). warning('off', id) silencia una advertencia.",
 "assert": "Lanza un error si la condición no es verdadera: assert(cond), assert(cond, msg) o assert(cond, fmt, args...).",
 "det": "Determinante de una matriz cuadrada (eliminación de Gauss con pivoteo parcial). det([]) = 1.",
 "inv": "Inversa de una matriz cuadrada. Una singular devuelve Inf y advierte; una casi singular advierte con RCOND.",
 "pinv": "Pseudoinversa de Moore–Penrose mediante SVD; pinv(A, tol) descarta los valores singulares ≤ tol.",
 "rank": "Rango numérico (valores singulares > tol; por defecto max(size(A))*eps(norm(A))).",
 "trace": "Traza (suma de la diagonal) de una matriz cuadrada.",
 "norm": "Norma: vectores con p = 1, 2 (por defecto), Inf, -Inf, 'fro' o p > 0; matrices con 1, 2 (por defecto), Inf o 'fro'.",
 "cond": "Número de condición: cond(A) por la norma 2 (SVD); cond(A, p) con p = 1, Inf o 'fro' para matriz cuadrada.",
 "lu": "[L,U,P] = lu(A): P*A = L*U; [L,U] = lu(A) devuelve L permutada; Y = lu(A) devuelve U+L-I.",
 "qr": "[Q,R] = qr(A) con Q*R = A; qr(A,0) o qr(A,'econ') es económico; [Q,R,P] = qr(A) con pivoteo de columnas (A*P = Q*R); R = qr(A).",
 "chol": "R = chol(A): R superior con R'*R = A (A simétrica definida positiva). [R,p] = chol(A) no da error (p > 0 si falla). 'lower' devuelve L con L*L' = A.",
 "svd": "s = svd(A) (columna de valores singulares); [U,S,V] = svd(A) con U*S*V' = A; svd(A,'econ') o svd(A,0) económico.",
 "eig": "e = eig(A) (columna compleja de autovalores); [V,D] = eig(A) con A*V = V*D. El resultado es siempre complejo (use real(...)).",
 "expm": "Exponencial de una matriz cuadrada (escalado y cuadratura con Padé).",
 "logm": "Logaritmo principal de una matriz; error si no existe el resultado real (autovalor real ≤ 0).",
 "sqrtm": "Raíz cuadrada principal de una matriz; error si no existe la raíz real (autovalor real negativo).",
 "null": "Base ortonormal del espacio nulo de A (mediante SVD); A*null(A) ≈ 0.",
 "orth": "Base ortonormal de la imagen de A (mediante SVD).",
 "kron": "Producto de Kronecker de dos o más matrices.",
 "diag": "diag(v) construye una matriz diagonal; diag(v, k) usa la k-ésima diagonal; diag(M) extrae la diagonal como columna.",
 "reshape": "Reorganiza los elementos (orden por columnas): reshape(A, m, n), reshape(A, [m n]) o con un [] en lugar de una dimensión.",
 "roots": "Raíces del polinomio p (coeficientes de la mayor a la menor potencia): columna compleja. Los ceros a la izquierda se ignoran y los ceros a la derecha pasan a ser raíces nulas.",
 "poly": "Polinomio (fila) con las raíces dadas en un vector, o polinomio característico de una matriz cuadrada real.",
 "polyval": "Valor del polinomio p en x, elemento a elemento (x real o complejo). polyval(p, x, [], mu) usa (x - mu(1))/mu(2).",
 "polyfit": "Ajuste polinómico de grado n por mínimos cuadrados: fila de coeficientes. Solo devuelve p (sin S ni mu).",
 "polyder": "Derivada del polinomio p; polyder(a, b) es la derivada del producto; [q, d] = polyder(b, a) da la derivada de b/a.",
 "polyint": "Integral del polinomio p con constante de integración k (por defecto 0).",
 "conv": "Convolución de vectores (producto de polinomios); forma 'full' (por defecto), 'same' o 'valid'.",
 "deconv": "División de polinomios: [q, r] = deconv(b, a), con b = conv(a, q) + r (r del tamaño de b).",
 "residue": "Fracciones parciales de b(s)/a(s): [r, p, k] con residuos r, polos p (columnas complejas) y término directo k.",
 "fft": "Transformada discreta de Fourier por columna (o a lo largo de dim); fft(x, N) completa con ceros o trunca. Resultado siempre complejo.",
 "ifft": "Transformada inversa de Fourier por columna (o a lo largo de dim). Resultado siempre complejo, aunque la parte imaginaria sea nula.",
 "fftshift": "Mueve la componente de frecuencia cero al centro (vector: el propio eje; matriz: las dos dimensiones, o solo dim).",
 "ifftshift": "Inversa de fftshift.",
 "filter": "Filtro digital y = filter(b, a, x) (forma directa II transpuesta) en la primera dimensión no singleton; [y, zf] = filter(b, a, x, zi) usa y devuelve el estado.",
 "butter": "Filtro de Butterworth: [b, a] = butter(n, Wn) pasa-bajas digital de orden n, con Wn en (0, 1) normalizado por la frecuencia de Nyquist; butter(n, Wn, 'high'), butter(n, [W1 W2]) (pasa-banda, orden 2n), butter(n, [W1 W2], 'stop'); butter(n, Wn, 's') es el filtro analógico (Wn en rad/s). Prototipo analógico, transformación de banda y bilineal con pre-distorsión.",
 "filtfilt": "Filtrado de fase cero: y = filtfilt(b, a, x) filtra hacia adelante y hacia atrás (respuesta |H|²), con reflexión impar de 3·(max(length(a), length(b)) - 1) muestras en los bordes y condiciones iniciales de régimen. x necesita más muestras que eso; matriz: por columna.",
 "unwrap": "Elimina saltos de fase mayores que cutoff (por defecto π) sumando múltiplos de 2π, por columna.",
 "hamming": "Ventana de Hamming de N puntos (columna); 'periodic' opcional (por defecto 'symmetric').",
 "hann": "Ventana de Hann de N puntos (columna, extremos nulos en la forma simétrica); 'periodic' opcional.",
 "blackman": "Ventana de Blackman de N puntos (columna); 'periodic' opcional (por defecto 'symmetric').",
 "std": "Desviación estándar por columna: std(x), std(x, w) con w = 0 (N-1) o 1 (N), std(x, w, dim). Segunda salida: la media.",
 "var": "Varianza por columna: var(x), var(x, w) con w = 0 (N-1) o 1 (N), var(x, w, dim). Segunda salida: la media.",
 "median": "Mediana por columna (o a lo largo de dim). NaN se propaga.",
 "mode": "Valor más frecuente por columna (el menor en caso de empate); [m, f] también da la frecuencia.",
 "trapz": "Integral por el método de los trapecios: trapz(y), trapz(x, y), trapz(x, y, dim); por columna en matrices.",
 "cumtrapz": "Integral acumulada por trapecios (mismo tamaño que y, empieza en 0): cumtrapz(y), cumtrapz(x, y), cumtrapz(x, y, dim).",
 "diff": "Diferencias entre elementos adyacentes: diff(x), diff(x, n) (orden n), diff(x, n, dim).",
 "interp1": "Interpolación 1-D: interp1(x, y, xi, método), con 'linear' (por defecto), 'nearest', 'previous', 'next' o 'spline'; fuera del rango da NaN, o use 'extrap' o un valor.",
 "logspace": "n puntos (por defecto 50) espaciados logarítmicamente de 10^a hasta 10^b.",
 "xcorr": "Correlación cruzada r(m) = Σ x(n+m)·conj(y(n)): [r, lags] = xcorr(x), xcorr(x, y), xcorr(x, maxlag), xcorr(x, y, maxlag) y, al final, 'none' (por defecto), 'biased', 'unbiased' o 'coeff'. Solo vectores.",
 "freqz": "Respuesta en frecuencia de un filtro digital H = B(e^{jw})/A(e^{jw}): [h, w] = freqz(b, a, n) con n puntos en [0, π) (por defecto 512), o freqz(b, a, w) en un vector w (rad/muestra). h y w son columnas (con un vector w fila, h y w salen en fila).",
 "meshgrid": "Mallas 2-D: [X, Y] = meshgrid(x, y) (o meshgrid(x)); X repite x en las filas e Y repite y en las columnas.",
 "quantile": "Cuantiles por columna (o a lo largo de dim), p en [0,1], método de MATLAB/Octave (interpolación lineal entre los puntos medios de las posiciones); NaN se ignora.",
 "prctile": "Percentiles por columna (o a lo largo de dim), p en [0,100]; mismo método y tratamiento de NaN que quantile.",
 "iqr": "Rango intercuartílico (cuantil 0,75 menos cuantil 0,25) por columna o a lo largo de dim; NaN se ignora.",
 "range": "Amplitud (máximo menos mínimo) por columna o a lo largo de dim; NaN se ignora.",
 "bounds": "[S, L] = bounds(x): mínimo y máximo por columna (o a lo largo de dim); NaN se ignora.",
 "skewness": "Asimetría por columna: skewness(x, flag, dim); flag 1 (por defecto) sin corrección de sesgo, 0 con corrección. NaN se propaga; un dato constante da NaN.",
 "kurtosis": "Curtosis por columna (normal = 3): kurtosis(x, flag, dim); flag 1 (por defecto) sin corrección de sesgo, 0 con corrección. NaN se propaga; un dato constante da NaN.",
 "mad": "Desviación absoluta por columna: mad(x, opt, dim); opt 0 (por defecto) es la desviación absoluta media, 1 la mediana. NaN se propaga.",
 "zscore": "[Z, mu, sigma] = zscore(x, flag, dim): (x - media)/desviación por columna; flag 0 (por defecto) usa N-1, 1 usa N; una desviación nula divide por 1.",
 "cummax": "Máximo acumulado por columna (o a lo largo de dim); [M, I] también da los índices. NaN se ignora.",
 "cummin": "Mínimo acumulado por columna (o a lo largo de dim); [M, I] también da los índices. NaN se ignora.",
 "movmean": "Media móvil centrada con ventana k (o [antes después]); en los extremos la ventana se trunca. NaN en la ventana da NaN.",
 "cov": "Covarianza: cov(x) (varianza de un vector, matriz p×p para una matriz N×p), cov(x, y) (2×2), cov(x, opt) y cov(x, y, opt); opt 0 usa N-1, 1 usa N.",
 "corrcoef": "Coeficientes de correlación de Pearson: corrcoef(x) (matriz p×p de las columnas) o corrcoef(x, y) (2×2).",
 "histcounts": "[N, edges] = histcounts(x, nbins) o histcounts(x, edges): conteos por clase [e_k, e_k+1), la última cerrada; NaN se ignora. Sin número automático de clases.",
 "hist": "[counts, centers] = hist(x, nbins) (10 por defecto) o hist(x, centers): conteos por centro de clase, sin dibujar.",
 "erf": "Función error, elemento a elemento (reales): erf(Inf) = 1.",
 "erfc": "Función error complementaria 1 - erf(x), elemento a elemento (reales).",
 "erfinv": "Inversa de erf, para y en [-1, 1] (±1 da ±Inf; fuera del intervalo da NaN).",
 "erfcinv": "Inversa de erfc, para y en [0, 2] (0 da Inf, 2 da -Inf; fuera del intervalo da NaN).",
 "normpdf": "Densidad de la normal: normpdf(x), normpdf(x, mu, sigma) con broadcasting; sigma <= 0 da NaN.",
 "normcdf": "Distribución acumulada de la normal: normcdf(x), normcdf(x, mu, sigma) con broadcasting; sigma <= 0 da NaN.",
 "norminv": "Inversa de la distribución normal: norminv(p), norminv(p, mu, sigma) con broadcasting; p fuera de [0, 1] o sigma <= 0 da NaN.",
 "gamma": "Función gamma, elemento a elemento (reales); gamma(n + 1) = n!; los polos dan Inf.",
 "gammaln": "Logaritmo de la función gamma, para x >= 0 (negativo es un error, como en MATLAB); sin desbordamiento para x grande.",
 "beta": "Función beta B(z, w) = gamma(z) gamma(w) / gamma(z + w), z y w >= 0, con broadcasting.",
 "betaln": "Logaritmo de la función beta, z y w >= 0, con broadcasting.",
 "factorial": "Factorial de enteros no negativos, elemento a elemento; n > 170 da Inf.",
 "nchoosek": "nchoosek(n, k) es el coeficiente binomial; nchoosek(v, k) con un vector v lista las combinaciones de k elementos, una por fila.",
 "tf": "Función de transferencia: tf(num, den[, Ts]), tf('s'), tf('z', Ts) o tf(sys), con 'InputDelay', T opcional (s; discreto: muestras). Se aceptan impropias; solo SISO.",
 "zpk": "Ceros, polos y ganancia: zpk(z, p, k[, Ts]), zpk('s'), zpk('z', Ts) o zpk(sys). Raíces complejas en pares conjugados.",
 "ss": "Espacio de estados: ss(A, B, C, D[, Ts]), ss(D) (ganancia estática) o ss(sys). Acepta MIMO.",
 "tfdata": "[num, den, Ts] = tfdata(sys, 'v'): coeficientes (filas, orden decreciente) y período de muestreo.",
 "zpkdata": "[z, p, k, Ts] = zpkdata(sys, 'v'): ceros y polos (columnas complejas), ganancia y período de muestreo.",
 "ssdata": "[A, B, C, D, Ts] = ssdata(sys): matrices del espacio de estados (convierte tf y zpk propios).",
 "series": "Conexión en serie: series(sys1, sys2) es sys2*sys1 (la salida de sys1 alimenta sys2).",
 "parallel": "Conexión en paralelo: parallel(sys1, sys2) es sys1+sys2.",
 "feedback": "Realimentación: feedback(G, H[, sign]); sign = -1 (por defecto, negativa) o +1. H puede ser una ganancia.",
 "minreal": "Cancela polos y ceros coincidentes (tolerancia relativa √ε por defecto). SISO.",
 "pole": "Polos del sistema (columna compleja): raíces de den (tf), p (zpk) o autovalores de A (ss).",
 "zero": "Ceros del sistema SISO (columna compleja; vacía sin ceros).",
 "damp": "[wn, zeta, p] = damp(sys): frecuencia natural (rad/s), amortiguamiento y polos, en orden creciente de wn.",
 "dcgain": "Ganancia en régimen permanente: G(0) (continuo) o G(1) (discreto); Inf con integrador. ss MIMO da la matriz de ganancias.",
 "isstable": "Verdadero si todos los polos están en el semiplano izquierdo (continuo) o dentro del círculo unitario (discreto).",
 "order": "Orden del sistema: grado del denominador (tf), número de polos (zpk) o de estados (ss).",
 "isct": "Verdadero si el sistema es de tiempo continuo.",
 "isdt": "Verdadero si el sistema es de tiempo discreto.",
 "evalfr": "Valor de G en el punto s (o z, en discreto): evalfr(G, 1j). Real en real, complejo en complejo.",
 "freqresp": "Respuesta en frecuencia H(jω) (o H(e^{jωTs})) en un vector de frecuencias en rad/s; columna compleja.",
 "bode": "[mag, fase, w] = bode(sys[, w]): módulo absoluto, fase en grados (desenvuelta) y frecuencias en rad/s. Sin gráfico.",
 "nyquist": "[re, im, w] = nyquist(sys[, w]): parte real e imaginaria de G(jω) (o G(e^{jωTs})) en ω > 0, en columnas, y las frecuencias en rad/s. Sin gráfico (sin salidas da error hasta la fase 7).",
 "nichols": "[mag, fase, w] = nichols(sys[, w]): módulo absoluto, fase en grados (desenvuelta) y frecuencias en rad/s, como bode. Sin gráfico (sin salidas da error hasta la fase 7).",
 "pzmap": "[p, z] = pzmap(sys): polos y ceros de un sistema SISO (columnas complejas, como pole y zero). Sin gráfico (sin salidas da error hasta la fase 7).",
 "rlocus": "[r, k] = rlocus(sys[, k]): lugar de las raíces de 1 + K·G = 0; r(:, j) son los polos de lazo cerrado con la ganancia k(j) (r compleja, una rama por fila) y k es una fila. Sin gráfico (sin salidas da error hasta la fase 7).",
 "margin": "[Gm, Pm, Wcg, Wcp] = margin(L): margen de ganancia (absoluto), de fase (grados) y las frecuencias de cruce (rad/s).",
 "step": "[y, t, x] = step(sys[, t | Tfinal]): respuesta al escalón unitario (columnas), sin gráfico. Una entrada.",
 "impulse": "[y, t, x] = impulse(sys[, t | Tfinal]): respuesta al impulso unitario (columnas), sin gráfico. Una entrada.",
 "lsim": "[y, t, x] = lsim(sys, u, t[, x0]): simulación con entrada arbitraria (t uniforme; entrada mantenida entre muestras).",
 "initial": "[y, t, x] = initial(sys, x0[, t]): respuesta libre a la condición inicial x0 (sistema ss).",
 "stepinfo": "Métricas del escalón, fila [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]; stepinfo(sys) o stepinfo(y, t).",
 "pade": "[num, den] = pade(T, N): aproximación de Padé de orden N de e^(-sT); pade(sys, N) sustituye el retardo continuo de sys por la aproximación.",
 "c2d": "c2d(sys, Ts[, método[, Wc]]): discretiza conservando TF/SS/ZPK. Métodos 'zoh' (por defecto), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc en rad/s), 'matched' (SISO), 'euler' (directo, didáctico) e 'impulse' (sistemas estrictamente propios).",
 "d2c": "d2c(sys[, método[, Wc]]): convierte discreto a continuo. Métodos 'zoh' (por defecto), 'tustin', 'bilinear' (alias de Tustin), 'prewarp' (exige Wc en rad/s), 'matched' (SISO, logaritmo principal) y 'euler' (inversa de Euler directo).",
 "ctrb": "Matriz de controlabilidad [B AB ... A^(n-1)B]: ctrb(A, B) o ctrb(sys).",
 "obsv": "Matriz de observabilidad [C; CA; ...; CA^(n-1)]: obsv(A, C) u obsv(sys).",
 "place": "Asignación de polos (SISO): K = place(A, B, p), con A - B*K de polos p (conjugados en pares).",
 "acker": "Asignación de polos por Ackermann (SISO): K = acker(A, B, p).",
 "lyap": "Ecuación de Lyapunov continua: X = lyap(A, Q) resuelve A*X + X*A' + Q = 0 (n ≤ 12).",
 "dlyap": "Ecuación de Lyapunov discreta: X = dlyap(A, Q) resuelve A*X*A' - X + Q = 0 (n ≤ 12).",
 "care": "[X, L, G] = care(A, B, Q[, R]): Riccati continua; L = autovalores de A - B*G (complejos), G = R⁻¹B'X.",
 "dare": "[X, L, G] = dare(A, B, Q[, R]): Riccati discreta; L = autovalores de A - B*G (complejos).",
 "lqr": "[K, S, e] = lqr(A, B, Q, R[, N]) o lqr(sys, Q, R[, N]): regulador LQ continuo, u = -K*x; e = autovalores de A - B*K.",
 "dlqr": "[K, S, e] = dlqr(A, B, Q, R[, N]) o dlqr(sys, Q, R[, N]): regulador LQ discreto.",
 "lqe": "[L, P, E] = lqe(A, G, C, QN, RN): estimador de Kalman continuo.",
 "dlqe": "[L, P, E] = dlqe(A, G, C, QN, RN): estimador de Kalman discreto (predictor).",
 "disp": "Muestra valores en la consola sin el nombre. Varios argumentos (extensión): escalares y textos en la misma línea separados por espacio; matrices en líneas nuevas.",
 "print": "Como disp: print(\"Resultado:\", a). Escalares en la misma línea, matrices en una línea nueva. (En MATLAB y Octave, print exporta figuras.)",
 "clc": "Limpia la consola.",
 "clear": "Borra variables del espacio de trabajo: clear() borra todas; clear(\"x\", \"y\") solo las nombradas.",
 "format": "Formato de visualización: format(\"short\"), \"long\", \"shortEng\", \"longEng\"; format() vuelve a short.",
 "who": "Lista los nombres de las variables del espacio de trabajo.",
 "exist": "Comprueba si existe una variable en el espacio de trabajo: exist('x', 'var') devuelve 1 si existe y 0 si no (incluidas las variables creadas con ;).",
 "class": "Clase del valor, como texto: \"double\", \"logical\", \"char\", \"function_handle\" o \"tf\"/\"zpk\"/\"ss\".",
 "π": "Constante π = 3,14159... (igual que pi); π(m,n) da una matriz m×n de π. No se puede asignar.",
 "ode45": "[t, y] = ode45(f, tspan, y0): resuelve y' = f(t, y) con Dormand–Prince 5(4) de paso adaptativo. f(t, y) recibe t escalar e y columna; y devuelve una fila por instante. Opciones en pares: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\".",
 "ode23": "[t, y] = ode23(f, tspan, y0): resuelve y' = f(t, y) con Bogacki–Shampine 3(2) de paso adaptativo. f(t, y) recibe t escalar e y columna; y devuelve una fila por instante. Opciones en pares: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\".",
 "fzero": "[x, fval, exitflag] = fzero(f, x0): raíz de f(x) = 0 (Brent–Dekker) a partir de un punto x0 o de un intervalo [a b] con cambio de signo. Opciones en pares: \"TolX\", \"MaxIter\", \"MaxFunEvals\".",
 "fsolve": "[x, fval, exitflag] = fsolve(f, x0): resuelve el sistema no lineal F(x) = 0 por Newton–Raphson. x conserva la forma de x0 y fval la forma devuelta por f. Opciones en pares: \"TolFun\", \"TolX\", \"MaxIter\", \"DiffType\", \"LineSearch\", \"Jacobian\".",
 "integral": "[q, errbnd] = integral(f, a, b): integral definida (Simpson adaptativo). f se llama con escalares; a y b pueden ser ±Inf si f decae. Opciones en pares: \"AbsTol\", \"RelTol\".",
 "fminsearch": "[x, fval, exitflag] = fminsearch(f, x0): mínimo local sin derivadas (símplex de Nelder–Mead). f recibe x con el formato de x0. Opciones en pares: \"TolX\", \"TolFun\", \"MaxIter\", \"MaxFunEvals\".",
 "fminbnd": "[x, fval, exitflag] = fminbnd(f, x1, x2): mínimo local de f(x) en el intervalo [x1, x2] (Brent: sección áurea y parábola). f nunca se evalúa en los extremos. Opciones en pares: \"TolX\" (1e-4), \"MaxIter\", \"MaxFunEvals\".",
 "figure": "Crea una figura (figure) o hace que la figura n sea la actual (figure(n)); devuelve el número.",
 "gcf": "Número de la figura actual (crea una si no hay).",
 "groot": "Referencia a la raíz gráfica (0).",
 "set": "Define PlotStyle de una figura o DefaultFigurePlotStyle de la raíz gráfica.",
 "get": "Consulta PlotStyle de una figura o DefaultFigurePlotStyle de la raíz gráfica.",
 "exportgraphics": "Exporta la figura a SVG o PNG en la carpeta de trabajo o mediante descarga.",
 "clf": "Limpia la figura actual (todos los ejes).",
 "cla": "Limpia los ejes actuales.",
 "close": "Cierra la figura actual, la figura n o todas: close(), close(n), close(\"all\").",
 "hold": "Mantiene (hold(\"on\")) o no (hold(\"off\")) el contenido de los ejes en los siguientes gráficos; sin argumento alterna. También vale la sintaxis de comando: hold on, hold off.",
 "subplot": "Divide la figura en m×n ejes y hace que el p-ésimo (contado por filas) sea el actual: subplot(m, n, p); p puede ser un vector.",
 "plot": "Gráfico de líneas: plot(y), plot(x, y), plot(x, y, \"-r\"), varios pares, y pares LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize.",
 "semilogx": "Como plot con eje x logarítmico.",
 "semilogy": "Como plot con eje y logarítmico.",
 "loglog": "Como plot con los dos ejes logarítmicos.",
 "stem": "Tallo y marcador por muestra (señales discretas): stem(y), stem(x, y), \"filled\".",
 "stairs": "Gráfico en escalones (el valor se mantiene hasta la siguiente muestra).",
 "bar": "Gráfico de barras: bar(y), bar(x, y), bar(x, y, ancho), \"stacked\"; una matriz pasa a ser una serie por columna.",
 "scatter": "Dispersión: scatter(x, y), con tamaño s (área), color c (texto, [r g b], un vector de valores por punto o una matriz n×3 de RGB) y \"filled\".",
 "area": "Curva con el área hasta el eje x rellena: area(y), area(x, y).",
 "histogram": "Histograma: histogram(x), histogram(x, nbins), histogram(x, edges), con \"Normalization\" (count, probability, pdf...) y \"BinWidth\".",
 "errorbar": "Línea con barras de error: errorbar(y, err), errorbar(x, y, err), errorbar(x, y, neg, pos), con especificación de línea.",
 "polarplot": "Gráfico en coordenadas polares: polarplot(theta, rho[, \"-r\"]) con theta en radianes; polarplot(rho) usa ángulos de 0 a 2π.",
 "polar": "Nombre heredado de polarplot (MATLAB no lo recomienda desde R2016a): polar(theta, rho[, \"-r\"]).",
 "yyaxis": "Ejes y duales: yyaxis(\"right\") o yyaxis(\"left\") elige el lado en que actúan los próximos plot, ylabel y ylim. También vale la sintaxis de comando: yyaxis right.",
 "fill": "Polígono relleno: fill(x, y, color), con \"FaceAlpha\" y \"EdgeColor\"; matrices: un polígono por columna.",
 "contour": "Curvas de nivel: contour(Z), contour(X, Y, Z), con un número n o un vector de niveles (contour(X, Y, Z, n)).",
 "contourf": "Curvas de nivel rellenas: contourf(Z), contourf(X, Y, Z[, n]); niveles equidistantes.",
 "title": "Título de los ejes actuales.",
 "xlabel": "Etiqueta del eje x.",
 "ylabel": "Etiqueta del eje y.",
 "sgtitle": "Título general de la figura (sobre los subplots).",
 "legend": "Leyenda: legend(\"a\", \"b\"), legend(\"show\"), legend(\"off\"), con \"Location\", \"northwest\".",
 "grid": "Cuadrícula de los ejes: grid(\"on\"), grid(\"off\"), grid(\"minor\"); sin argumento alterna.",
 "axis": "Límites y escala: axis([xmin xmax ymin ymax]), axis(\"equal\"), axis(\"tight\"), axis(\"auto\").",
 "xlim": "Límites del eje x: xlim([min max]) o xlim(\"auto\").",
 "ylim": "Límites del eje y: ylim([min max]) o ylim(\"auto\").",
 "text": "Texto en las coordenadas de los datos: text(x, y, \"texto\").",
 "drawnow": "Sin efecto (los gráficos se envían a la página por lotes); existe por compatibilidad.",
 "readmatrix": "Lee datos numéricos de un archivo de texto delimitado de la carpeta abierta (csv, txt, dat...). El encabezado y el delimitador se detectan automáticamente; un campo vacío o de texto se convierte en NaN. Opciones: 'Delimiter', 'DecimalSeparator', 'NumHeaderLines', 'Range', 'EmptyValue'.",
 "csvread": "Lee números de un archivo CSV (delimitador coma) de la carpeta abierta; csvread(archivo, R, C) empieza en la fila R y la columna C (base 0). Un campo vacío o de texto se convierte en 0 y no hay encabezado automático (como en Octave).",
 "dlmread": "Lee números de un archivo delimitado de la carpeta abierta: dlmread(archivo, delim, R, C), con R y C en base 0. El delimitador se detecta si se omite; un campo vacío o de texto se convierte en 0 (o en el valor de 'emptyvalue'); sin encabezado automático (como en Octave).",
 "writematrix": "Escribe una matriz real o lógica en un archivo de texto delimitado en la carpeta abierta, con hasta 15 cifras significativas. Opciones: 'Delimiter' (',' por defecto, ';', tabulador, espacio, '|' o 'comma', 'semi', 'tab', 'space', 'bar'), 'DecimalSeparator', 'WriteMode'.",
 "csvwrite": "Escribe una matriz real en CSV en la carpeta abierta con 5 cifras significativas (como MATLAB; Octave escribe con precisión completa; para más precisión use writematrix o la opción 'precision'). csvwrite(archivo, A, R, C) deja R filas y C columnas vacías al inicio.",
 "dlmwrite": "Escribe una matriz real en un archivo delimitado en la carpeta abierta: dlmwrite(archivo, A, delim, R, C). Precisión por defecto de 5 cifras significativas (como MATLAB; Octave usa precisión completa); opciones 'precision', 'newline', 'roffset', 'coffset', '-append'.",
 "plot3": "Línea 3-D: plot3(x, y, z[, \"-r\"]), varios tríos, matrices (una curva por columna) y pares LineWidth, DisplayName, Color, Marker...",
 "scatter3": "Dispersión 3-D: scatter3(x, y, z[, S[, C]]), con tamaño S (área), color C (un color, valores por el colormap o RGB por punto) y \"filled\".",
 "surf": "Superficie 3-D: surf(Z), surf(X, Y, Z[, C]) coloreada por Z (colormap), con pares FaceAlpha, EdgeColor, FaceColor, DisplayName.",
 "mesh": "Malla 3-D: mesh(Z), mesh(X, Y, Z[, C]): aristas coloreadas por Z, caras del color de fondo (líneas ocultas).",
 "shading": "Bordes de las superficies: shading(\"flat\") (sin bordes), shading(\"interp\") (igual que flat) o shading(\"faceted\") (bordes negros).",
 "zlabel": "Etiqueta del eje z (ejes 3-D).",
 "zlim": "Límites del eje z: zlim([min max]) o zlim(\"auto\").",
 "view": "Punto de vista 3-D: view(az, el) en grados (por defecto -37.5, 30), view([az el]), view(2) (desde arriba) y view(3).",
 "colorbar": "Barra de colores de los ejes 3-D: colorbar() la activa, colorbar(\"off\") la desactiva.",
 "colormap": "Mapa de colores de los ejes 3-D: colormap(\"parula\") (por defecto, aproximado), \"jet\", \"gray\" o \"viridis\".",
 "fftplot": "Espectro de amplitud de un lado de una señal simulada: fftplot(t, x) o fftplot(x, fs). Dibuja cuando se llama como instrucción; [f, A, dc] = fftplot(...) solo calcula (f en Hz, A en la amplitud de la señal, dc = media). La amplitud es siempre lineal; para ver el espectro en dB use mag2db(A). El tiempo no uniforme se remuestrea, con aviso. Opciones: 'window' ('rect', 'hann', 'hamming', 'blackman'), 'tstart', 'tend', 'fmax', 'scale' (eje de frecuencia: 'linear' o 'log'), 'detrend' (quita la media, por defecto 1), 'nfft'.",
 "thd": "Armónicos y distorsión armónica total: [p, A, dc] = thd(t, x, f1, N) suma los armónicos 1 a N de f1 sobre períodos enteros (sin fuga). p es la THD en % de la fundamental (difiere del thd de MATLAB, que da dB), A(k) la amplitud del k-ésimo armónico, dc la media. Opciones 'tstart', 'tend', 'periods' (últimos períodos). Como instrucción, dibuja las barras y escribe la tabla.",
 "mag2db": "Magnitud lineal a decibelios: mag2db(m) = 20*log10(m), elemento a elemento. m debe ser real y >= 0; mag2db(0) = -Inf. Para ver el espectro de fftplot en dB: [f, A] = fftplot(t, u); plot(f, mag2db(A)).",
 "db2mag": "Decibelios a magnitud lineal: db2mag(d) = 10^(d/20), elemento a elemento. Inversa de mag2db.",
 "rms": "Valor eficaz sqrt(mean(abs(x).^2)) por columna de una matriz; un escalar para un vector. Para muestras con paso variable use winstats(t, x).",
 "winstats": "Medidas de una señal en una ventana, integrando en el tiempo (válido para paso variable): [rms, media, pp, xmax, xmin, xfinal] = winstats(t, x). Ventana por 'tstart'/'tend' o por períodos enteros: 'f' (frecuencia) y 'periods' (por defecto: todos los períodos enteros que caben, terminando en tend).",
 "sigfreq": "Frecuencia de la señal: [f, T] = sigfreq(t, x). Por defecto cuenta cruces ascendentes por la media (histéresis de 25% del pico a pico, interpolación lineal); 'method', 'fft' usa el pico del espectro. Opciones 'tstart', 'tend'. Da NaN, con aviso, si hay menos de 2 cruces.",
 "pq": "Potencias de tensión y corriente simuladas en la última ventana de 200 ms (10 ciclos en 50 Hz, 12 en 60 Hz): [P, Q, S, FP, cosphi, P1, Q1, S1, N, PH, DI, DV, DH] = pq(t, v, i, f1). FP = P/S usa los valores totales; cosphi = P1/S1 es el factor de desplazamiento de la fundamental (son salidas distintas). Q es Q1 (IEEE 1459, por defecto), la de Budeanu o N de Fryze, según 'method'. N = sqrt(S^2 - P^2); PH, DI, DV y DH son de la IEEE 1459. f1 = 0 pide corriente continua (Q = 0). Opciones: 'method' ('ieee1459', 'fryze', 'budeanu'), 'hmax' (por defecto 50), 'cycles' o 'window' (s), 'tend'. Referencia didáctica, sin declaración de conformidad con la IEEE 1459 ni con la IEC 61000-4-7."
};

export const FORMS = {
 "simulate": ["simula el modelo .evlm de la carpeta abierta con los valores del texto; r tiene t, signals, time, checks, passed, params e info", "parámetros en pares nombre, valor: el compilador comprueba tipo, límites y requisitos antes de simular", "los parámetros en una estructura, un campo por parámetro", "verdadero si todos los checks pasaron ([] si el modelo no tiene checks)"],
 "validate": ["comprueba el modelo con esos valores sin simular: verdadero si no hay error y el Fast Sim lo simula", "problemas: arreglo de estructuras con where, severity, code, line, col y message"],
 "component": ["descriptor de un modelo del catálogo, con parámetros internos en pares nombre, valor", "un submodelo del propio archivo .evlm (# al comienzo)", "el modelo principal de un archivo .evlm de la carpeta abierta (rl.evlm#sub: uno de sus submodelos)", "conecta los puertos de la interfaz a puertos del modelo de nombres distintos", "en simulate(archivo, nombre, Q) el descriptor va como valor del parámetro de modelo; vuelve en r.params"],
 "ismodel": ["verdadero si el valor es un descriptor de modelo, como lo arma component"],
 "struct": ["estructura 1×1 con los campos en el orden dado", "estructura 1×1 sin campos", "asignar con punto crea la estructura y los campos, también anidados", "arreglo de estructuras 1×N: los elementos nuevos quedan con los campos vacíos ([])"],
 "cell": ["celda 2×3 con [] en cada posición; guarde un valor con c{k} = valor"],
 "iscell": ["verdadero si el valor es una celda"],
 "iscellstr": ["verdadero si toda posición de la celda es texto"],
 "num2cell": ["cada elemento en una posición de una celda de la misma forma"],
 "cell2mat": ["une el contenido de la celda en una matriz"],
 "readtable": ["lee una tabla de texto delimitado; nombres de la primera línea, tipos de los campos"],
 "writetable": ["graba la tabla como texto delimitado, con los nombres en la primera línea"],
 "table2struct": ["un registro por fila, en un array de estructuras 1×N"],
 "struct2table": ["una fila por registro, con los nombres de los campos"],
 "combinations": ["todas las combinaciones, una por fila; el último factor varía más rápido"],
 "sortrows": ["ordena las filas por la variable, de forma estable"],
 "head": ["las primeras k filas (8 si se omite)"],
 "tail": ["las últimas k filas (8 si se omite)"],
 "summary": ["imprime tamaño, tipo, mínimo, mediana, máximo y ausentes de cada variable"],
 "groupsummary": ["una fila por grupo, con GroupCount y mean_x; NaN ignorado"],
 "join": ["las variables de la derecha por la clave, en el orden de la izquierda"],
 "rmmissing": ["quita las filas (o elementos) con ausentes"],
 "fillmissing": ["rellena los ausentes por el método; EndValues decide los extremos"],
 "timetable": ["el tiempo en segundos en la primera variable, Time"],
 "table2timetable": ["la primera variable pasa a ser el tiempo"],
 "timetable2table": ["tabla común, con el tiempo en la primera variable"],
 "istimetable": ["verdadero para un timetable"],
 "retime": ["otra base de tiempo por el método; NaN fuera de los datos"],
 "synchronize": ["base común (unión de los tiempos), sin interpolar por defecto"],
 "table": ["Agrupa variables de igual altura. Use table(L,C) o table(L,C,'VariableNames',{'x','y'}). Consulte T.Properties.VariableNames y filtre con T(T.x>0,:)."],
 "height": ["Número de filas."],
 "width": ["Número de variables de la tabla o columnas de la matriz."],
 "istable": ["Verdadero para tablas."],
 "isstruct": ["verdadero si el valor es una estructura (o un arreglo de estructuras)"],
 "isfield": ["verdadero si la estructura tiene el campo; falso si el valor no es una estructura"],
 "pow2db": ["potencia en dB: 10·log10(y); 0 da -Inf (un valor negativo es un error)"],
 "db2pow": ["potencia a partir de dB: 10^(ydb/10)"],
 "sinc": ["seno cardinal normalizado sin(πx)/(πx), con sinc(0) = 1"],
 "rectpuls": ["pulso rectangular de ancho 0,4 centrado en t = 0,5 (1 para -w/2 ≤ t < w/2)", "ancho por defecto 1"],
 "tripuls": ["pulso triangular simétrico de ancho 0,6 centrado en t = 0,5", "inclinación s en [-1, 1]: el pico queda en t = s·w/2 (aquí en el borde izquierdo)"],
 "square": ["onda cuadrada de período 2π (aquí 3 Hz), amplitud ±1", "ciclo de trabajo del 25 %"],
 "sawtooth": ["diente de sierra de período 2π, de -1 a 1", "onda triangular (width = 0,5)"],
 "chirp": ["barrido lineal de 0 Hz en t = 0 a 10 Hz en t = 1", "frecuencia f0·β^t ('logarithmic', exige f0 y f1 > 0); también 'quadratic'", "fase inicial en grados (90° da un seno)"],
 "upsample": ["intercala n-1 ceros entre las muestras", "con fase: las muestras empiezan en la posición fase+1"],
 "downsample": ["conserva una muestra de cada n (no filtra antes)", "con fase: x(fase+1:n:end)"],
 "hilbert": ["señal analítica; imag(z) es la transformada de Hilbert de u", "envolvente de la señal (y angle(z) da la fase instantánea)", "con 16 puntos de FFT"],
 "periodogram": ["PSD unilateral; sin fs, f en rad/muestra; nfft por defecto max(256, 2^nextpow2(N))", "con ventana, nfft = 64 y fs = 10 Hz (f en Hz)", "[] mantiene el valor por defecto del argumento"],
 "pwelch": ["Welch: 8 segmentos, ventana de Hamming y 50 % de solapamiento", "ventana de Hamming de 64 puntos, solapamiento de 32, nfft = 128 y fs = 1000 Hz"],
 "bandpower": ["potencia media mean(|x|²); por columna en matrices"],
 "qfunc": ["función Q: probabilidad de que una normal estándar supere x"],
 "qfuncinv": ["inversa de la función Q (NaN fuera de [0, 1])"],
 "latexname": ["notación automática de la variable"],
 "d2d": [
  "cambia el período de muestreo con zoh",
  "remuestrea mediante un modelo continuo intermedio con Tustin",
  "alias de tustin",
  "Wc en rad/s debe estar por debajo de Nyquist en ambos períodos",
  "remuestreo SISO por polos y ceros, sujeto a los límites de la inversa",
  "remuestreo didáctico mediante Euler directo y su inversa"
 ],
 "zeros": [
  "matriz n×n de ceros",
  "matriz m×n de ceros",
  "las dimensiones vienen de un vector [m n]",
  "mismo tamaño que otra matriz"
 ],
 "ones": [
  "matriz n×n de unos",
  "matriz m×n de unos",
  "las dimensiones vienen de un vector [m n]"
 ],
 "eye": [
  "matriz identidad n×n",
  "identidad m×n (unos en la diagonal principal)",
  "las dimensiones vienen de un vector [m n]"
 ],
 "size": [
  "vector fila [filas columnas]",
  "tamaño en la dimensión k (1 = filas, 2 = columnas)",
  "filas y columnas en variables separadas"
 ],
 "numel": [
  "número de elementos (filas × columnas)"
 ],
 "length": [
  "mayor dimensión (0 si el valor está vacío)"
 ],
 "isempty": [
  "verdadero si el valor no tiene elementos"
 ],
 "linspace": [
  "100 puntos igualmente espaciados de a hasta b",
  "n puntos igualmente espaciados de a hasta b"
 ],
 "repmat": [
  "repite A en m filas y n columnas de bloques",
  "las repeticiones vienen de un vector [m n]",
  "repite A n veces en ambas direcciones"
 ],
 "abs": [
  "valor absoluto elemento a elemento (módulo, si es complejo); siempre real"
 ],
 "sqrt": [
  "raíz cuadrada elemento a elemento; un real negativo es un error",
  "con entrada compleja, devuelve un complejo",
  "nombre alternativo (alias) de sqrt"
 ],
 "complexsqrt": [
  "raíz cuadrada con resultado siempre complejo; acepta un real negativo"
 ],
 "exp": [
  "exponencial elemento a elemento",
  "con s = tf('s'), exp(-T*s) es el retardo puro de T segundos"
 ],
 "log": [
  "logaritmo natural; un real negativo es un error, log(0) = -Inf",
  "nombre alternativo (alias) de log"
 ],
 "complexlog": [
  "logaritmo natural con resultado siempre complejo; acepta un real negativo"
 ],
 "power": [
  "potencia elemento a elemento, como x.^y; una base negativa con exponente no entero es un error",
  "nombre alternativo (alias) de power"
 ],
 "complexpower": [
  "potencia elemento a elemento con resultado siempre complejo",
  "nombre alternativo (alias) de complexpower"
 ],
 "sin": [
  "seno elemento a elemento, x en radianes"
 ],
 "cos": [
  "coseno elemento a elemento, x en radianes"
 ],
 "real": [
  "parte real"
 ],
 "imag": [
  "parte imaginaria"
 ],
 "conj": [
  "complejo conjugado"
 ],
 "angle": [
  "argumento en radianes, en (-π, π]"
 ],
 "round": [
  "redondea al entero más cercano; las mitades se alejan de cero"
 ],
 "idivide": [
  "cociente entero de a entre b, truncado hacia cero (opción por defecto 'fix'); a y b son enteros",
  "opt (aquí 'floor'): 'fix' (hacia cero), 'floor' (-Inf), 'ceil' (+Inf) o 'round' (el más cercano, las mitades se alejan de cero); b = 0 es un error"
 ],
 "mod": [
  "resto de la división con el signo del divisor; mod(x, 0) = x"
 ],
 "sum": [
  "suma por columna (de un vector, la suma total)",
  "suma a lo largo de la dimensión dim (2 = por fila)"
 ],
 "prod": [
  "producto por columna (de un vector, el producto total)",
  "producto a lo largo de la dimensión dim"
 ],
 "mean": [
  "media por columna (de un vector, la media total)",
  "media a lo largo de la dimensión dim"
 ],
 "max": [
  "máximo por columna (NaN se ignora)",
  "máximo y el índice donde ocurre",
  "máximo a lo largo de la dimensión dim",
  "máximo e índice a lo largo de la dimensión dim",
  "máximo elemento a elemento entre dos matrices (con broadcasting)"
 ],
 "min": [
  "mínimo por columna (NaN se ignora)",
  "mínimo y el índice donde ocurre",
  "mínimo a lo largo de la dimensión dim",
  "mínimo e índice a lo largo de la dimensión dim",
  "mínimo elemento a elemento entre dos matrices (con broadcasting)"
 ],
 "tan": [
  "tangente elemento a elemento, x en radianes"
 ],
 "asin": [
  "arcoseno; un real con |x| > 1 es un error (use complexasin)"
 ],
 "acos": [
  "arcocoseno; un real con |x| > 1 es un error (use complexacos)"
 ],
 "atan": [
  "arcotangente, en (-π/2, π/2)"
 ],
 "atan2": [
  "arcotangente de cuatro cuadrantes, en [-π, π]; solo reales, con broadcasting"
 ],
 "sinh": [
  "seno hiperbólico"
 ],
 "cosh": [
  "coseno hiperbólico"
 ],
 "tanh": [
  "tangente hiperbólica"
 ],
 "asinh": [
  "arcoseno hiperbólico"
 ],
 "acosh": [
  "arcocoseno hiperbólico; un real menor que 1 es un error (use complexacosh)"
 ],
 "atanh": [
  "arcotangente hiperbólica; un real con |x| > 1 es un error (use complexatanh)"
 ],
 "log10": [
  "logaritmo decimal; un real negativo es un error (use complexlog10)"
 ],
 "log2": [
  "logaritmo en base 2; un real negativo es un error (use complexlog2)",
  "descompone x = f·2^e, con |f| en [0,5, 1)"
 ],
 "complexasin": [
  "arcoseno con resultado siempre complejo"
 ],
 "complexacos": [
  "arcocoseno con resultado siempre complejo"
 ],
 "complexacosh": [
  "arcocoseno hiperbólico con resultado siempre complejo"
 ],
 "complexatanh": [
  "arcotangente hiperbólica con resultado siempre complejo"
 ],
 "complexlog10": [
  "logaritmo decimal con resultado siempre complejo"
 ],
 "complexlog2": [
  "logaritmo en base 2 con resultado siempre complejo"
 ],
 "floor": [
  "redondea hacia -Inf"
 ],
 "ceil": [
  "redondea hacia +Inf"
 ],
 "fix": [
  "redondea hacia cero"
 ],
 "sign": [
  "signo: -1, 0 o 1; para complejos, z./abs(z)"
 ],
 "rem": [
  "resto de la división con el signo del dividendo; rem(x, 0) = NaN"
 ],
 "hypot": [
  "hipotenusa sqrt(x^2 + y^2) sin desbordamiento intermedio; siempre real"
 ],
 "nthroot": [
  "raíz n-ésima real; x negativo exige n entero impar"
 ],
 "horzcat": [
  "concatena lado a lado; igual que [A, B]",
  "acepta cualquier número de argumentos"
 ],
 "vertcat": [
  "apila en filas; igual que [A; A]",
  "acepta cualquier número de argumentos"
 ],
 "cat": [
  "dim = 1: apila verticalmente",
  "dim = 2: concatena lado a lado"
 ],
 "fliplr": [
  "invierte el orden de las columnas (espejo izquierda-derecha)"
 ],
 "flipud": [
  "invierte el orden de las filas (espejo arriba-abajo)"
 ],
 "circshift": [
  "desplaza circularmente k posiciones (primera dimensión no singleton)",
  "desplaza k posiciones a lo largo de la dimensión dim",
  "desplaza [filas columnas] a la vez"
 ],
 "tril": [
  "parte triangular inferior (ceros por encima de la diagonal)",
  "ceros por encima de la k-ésima diagonal (k > 0 incluye diagonales por encima de la principal)"
 ],
 "triu": [
  "parte triangular superior (ceros por debajo de la diagonal)",
  "ceros por debajo de la k-ésima diagonal (k < 0 incluye diagonales por debajo de la principal)"
 ],
 "find": [
  "índices lineales de los elementos no nulos",
  "los n primeros índices",
  "los n últimos índices",
  "fila y columna de los elementos no nulos",
  "fila, columna y valor de los elementos no nulos"
 ],
 "any": [
  "verdadero si algún elemento es no nulo (por columna)",
  "a lo largo de la dimensión dim"
 ],
 "all": [
  "verdadero si todos los elementos son no nulos (por columna)",
  "a lo largo de la dimensión dim"
 ],
 "nnz": [
  "número de elementos no nulos"
 ],
 "sort": [
  "orden creciente (estable; NaN al final)",
  "ordena a lo largo de la dimensión dim",
  "orden decreciente",
  "orden decreciente a lo largo de la dimensión dim",
  "valores ordenados y los índices originales"
 ],
 "unique": [
  "valores sin repetición, en orden creciente (cada NaN cuenta como distinto)",
  "también los índices: c = x(ia) y x(:) = c(ic); ia e ic son columnas",
  "ia apunta a la última aparición ('first', la primera, es el valor por defecto)",
  "en el orden en que aparecen los valores, sin ordenar (no se combina con \"last\")"
 ],
 "cumsum": [
  "suma acumulada por columna",
  "suma acumulada a lo largo de la dimensión dim"
 ],
 "cumprod": [
  "producto acumulado por columna",
  "producto acumulado a lo largo de la dimensión dim"
 ],
 "dot": [
  "producto escalar (conjuga el primer argumento)",
  "producto escalar a lo largo de la dimensión dim"
 ],
 "cross": [
  "producto vectorial de vectores de 3 elementos",
  "a lo largo de la dimensión de tamaño 3 (aquí, las columnas de una matriz 3×N)"
 ],
 "isscalar": [
  "verdadero si el valor tiene exactamente un elemento (1×1)"
 ],
 "isvector": [
  "verdadero para vectores fila 1×N o columna N×1"
 ],
 "isrow": [
  "verdadero para un vector fila (1×N)"
 ],
 "iscolumn": [
  "verdadero para un vector columna (N×1)"
 ],
 "ismatrix": [
  "verdadero para cualquier valor 2-D (todos, en esta versión)"
 ],
 "islogical": [
  "verdadero si el valor es lógico"
 ],
 "ischar": [
  "verdadero si el valor es texto (char)"
 ],
 "isnumeric": [
  "verdadero si el valor es numérico (double); lógico y texto no lo son"
 ],
 "isfloat": [
  "verdadero si el valor es de punto flotante (double)"
 ],
 "isreal": [
  "verdadero si el valor no se guarda como complejo"
 ],
 "logical": [
  "convierte números en lógicos: distinto de cero pasa a verdadero; NaN es un error"
 ],
 "complex": [
  "construye a + bi a partir de las partes real e imaginaria",
  "convierte en complejo (parte imaginaria cero) un valor real"
 ],
 "isnan": [
  "verdadero donde hay NaN, elemento a elemento"
 ],
 "isinf": [
  "verdadero donde hay Inf o -Inf, elemento a elemento"
 ],
 "isfinite": [
  "verdadero donde el valor es finito (NaN e Inf dan falso)"
 ],
 "isequal": [
  "verdadero si los dos tienen el mismo tamaño y valores iguales",
  "acepta tres o más argumentos"
 ],
 "ismember": [
  "verdadero donde el elemento de x está en S",
  "también da el menor índice en S (0 si no está)"
 ],
 "xor": [
  "O exclusivo elemento a elemento, con broadcasting"
 ],
 "pi": [
  "la constante π = 3,14159...",
  "matriz m×n de π"
 ],
 "Inf": [
  "infinito",
  "matriz m×n de Inf",
  "nombre alternativo, en minúsculas"
 ],
 "NaN": [
  "Not-a-Number",
  "matriz m×n de NaN",
  "nombre alternativo, en minúsculas"
 ],
 "true": [
  "lógico verdadero",
  "matriz lógica m×n de verdaderos"
 ],
 "false": [
  "lógico falso",
  "matriz lógica m×n de falsos"
 ],
 "i": [
  "unidad imaginaria 0+1i"
 ],
 "j": [
  "unidad imaginaria 0+1i (convención de la ingeniería eléctrica)"
 ],
 "eps": [
  "precisión relativa del double: 2^-52",
  "espaciado entre x y el siguiente double"
 ],
 "intmax": [
  "mayor entero de 32 bits con signo, como double",
  "mayor entero de la clase: int8, int16, int32, uint8, uint16 o uint32"
 ],
 "realmax": [
  "mayor double finito (1,7977e+308)"
 ],
 "realmin": [
  "menor double normalizado positivo (2,2251e-308)"
 ],
 "flintmax": [
  "mayor entero consecutivo exacto en double (2^53)"
 ],
 "rand": [
  "un número pseudoaleatorio uniforme en (0,1)",
  "matriz n×n",
  "matriz m×n",
  "las dimensiones vienen de un vector [m n]"
 ],
 "randn": [
  "un número pseudoaleatorio normal (media 0, desviación 1)",
  "matriz n×n",
  "matriz m×n",
  "las dimensiones vienen de un vector [m n]"
 ],
 "randi": [
  "entero aleatorio de 1 a 10",
  "matriz m×n de enteros de 1 a 10",
  "matriz m×n de enteros de 5 a 10",
  "las dimensiones vienen de un vector [m n]"
 ],
 "randperm": [
  "permutación aleatoria de 1..n, en fila (mismo generador que rand; rng la reproduce)",
  "k valores distintos sorteados de 1..n, sin repetición"
 ],
 "rng": [
  "reinicia el generador con la semilla 42 (secuencia reproducible)",
  "vuelve a la semilla por defecto (0)",
  "semilla variable, a partir del reloj",
  "devuelve la semilla actual"
 ],
 "tic": [
  "inicia el cronómetro",
  "devuelve un id para usar en toc(id)"
 ],
 "toc": [
  "segundos desde el último tic (sin salida, escribe el mensaje en la consola)",
  "devuelve los segundos en una variable",
  "segundos desde el tic que generó el id"
 ],
 "sprintf": [
  "da formato a datos como texto (%d %i %u %f %e %g %x %o %c %s %%)",
  "el formato se recicla sobre todos los elementos"
 ],
 "fprintf": [
  "escribe texto con formato en la consola",
  "con el identificador 1 (salida estándar)",
  "devuelve el número de bytes escritos"
 ],
 "num2str": [
  "convierte un número en texto",
  "con 8 dígitos significativos",
  "con un formato de sprintf"
 ],
 "mat2str": [
  "texto que reproduce la matriz en sintaxis MATLAB",
  "con 4 dígitos (por defecto 15)"
 ],
 "strcmp": [
  "verdadero si los dos textos son iguales (distingue mayúsculas)"
 ],
 "strcmpi": [
  "como strcmp, ignorando mayúsculas y minúsculas"
 ],
 "strncmp": [
  "compara solo los n primeros caracteres"
 ],
 "strncmpi": [
  "como strncmp, ignorando mayúsculas y minúsculas"
 ],
 "strcat": [
  "concatena textos (elimina el espacio en blanco final de cada argumento)"
 ],
 "upper": [
  "convierte el texto a mayúsculas"
 ],
 "lower": [
  "convierte el texto a minúsculas"
 ],
 "strtrim": [
  "elimina espacios del inicio y del final"
 ],
 "strrep": [
  "reemplaza las apariciones de un fragmento por otro"
 ],
 "str2double": [
  "convierte texto en un número real; NaN si no es un número válido"
 ],
 "error": [
  "interrumpe el script con un mensaje",
  "el mensaje acepta formato (como sprintf)",
  "con identificador paquete:id"
 ],
 "warning": [
  "emite una advertencia sin interrumpir el script",
  "el mensaje acepta formato (como sprintf)",
  "con identificador paquete:id",
  "silencia la advertencia con ese identificador"
 ],
 "assert": [
  "error si la condición no es verdadera",
  "con mensaje propio",
  "el mensaje acepta formato (como sprintf)"
 ],
 "det": [
  "determinante de una matriz cuadrada"
 ],
 "inv": [
  "inversa de una matriz cuadrada; una singular devuelve Inf y advierte"
 ],
 "pinv": [
  "pseudoinversa de Moore–Penrose, mediante SVD",
  "descarta los valores singulares menores o iguales que tol"
 ],
 "rank": [
  "rango numérico (valores singulares por encima de la tolerancia por defecto)",
  "rango con la tolerancia tol"
 ],
 "trace": [
  "traza (suma de la diagonal) de una matriz cuadrada"
 ],
 "norm": [
  "norma 2 (euclidiana de un vector, espectral de una matriz)",
  "norma 1",
  "norma infinito",
  "norma de Frobenius",
  "norma p de un vector, con p > 0"
 ],
 "cond": [
  "número de condición por la norma 2 (SVD)",
  "norma 1 (matriz cuadrada)",
  "norma infinito (matriz cuadrada)",
  "norma de Frobenius (matriz cuadrada)"
 ],
 "lu": [
  "descomposición P*A = L*U",
  "L ya incluye la permutación (A = L*U)",
  "devuelve U + L - I en una sola matriz"
 ],
 "qr": [
  "descomposición A = Q*R",
  "forma económica",
  "forma económica",
  "con pivoteo de columnas (A*P = Q*R)",
  "solo el factor R"
 ],
 "chol": [
  "R superior con R'*R = A (A simétrica definida positiva)",
  "no da error: p > 0 indica que A no es definida positiva",
  "factor triangular inferior L con L*L' = A"
 ],
 "svd": [
  "valores singulares, en columna",
  "descomposición U*S*V' = A",
  "forma económica",
  "forma económica"
 ],
 "eig": [
  "autovalores, en columna (compleja)",
  "autovectores V y autovalores D, con A*V = V*D"
 ],
 "expm": [
  "exponencial de una matriz cuadrada"
 ],
 "logm": [
  "logaritmo principal de una matriz; error si no existe el resultado real"
 ],
 "sqrtm": [
  "raíz cuadrada principal de una matriz; error si no existe la raíz real"
 ],
 "null": [
  "base ortonormal del espacio nulo de A (mediante SVD)"
 ],
 "orth": [
  "base ortonormal de la imagen de A (mediante SVD)"
 ],
 "kron": [
  "producto de Kronecker de dos matrices",
  "producto de Kronecker de tres o más matrices"
 ],
 "diag": [
  "matriz diagonal con el vector x en la diagonal principal",
  "vector en la k-ésima diagonal (k > 0 por encima, k < 0 por debajo)",
  "extrae la diagonal principal de una matriz, como columna"
 ],
 "reshape": [
  "reorganiza los elementos (por columnas) en m×n",
  "las dimensiones vienen de un vector [m n]",
  "un [] en lugar de una dimensión permite calcularla"
 ],
 "roots": [
  "raíces del polinomio p, en columna compleja"
 ],
 "poly": [
  "polinomio con las raíces de un vector, o polinomio característico de una matriz cuadrada real"
 ],
 "polyval": [
  "valor del polinomio p en x, elemento a elemento",
  "usa la variable centrada y escalada (x - mu(1))/mu(2)"
 ],
 "polyfit": [
  "ajuste polinómico de grado n por mínimos cuadrados; devuelve solo los coeficientes"
 ],
 "polyder": [
  "derivada del polinomio p",
  "derivada del producto p*q",
  "derivada del cociente p/q, en numerador y denominador"
 ],
 "polyint": [
  "integral del polinomio p (constante de integración 0)",
  "integral con constante de integración c"
 ],
 "conv": [
  "convolución de vectores (producto de polinomios)",
  "parte central, del tamaño del primer argumento ('full' es el valor por defecto)",
  "solo las muestras calculadas sin relleno con ceros"
 ],
 "deconv": [
  "división de polinomios: p = conv(q, quo) + rem"
 ],
 "residue": [
  "fracciones parciales de num(s)/den(s): residuos, polos y término directo"
 ],
 "fft": [
  "transformada discreta de Fourier (por columna); resultado complejo",
  "completa con ceros o trunca a N puntos",
  "a lo largo de la dimensión dim"
 ],
 "ifft": [
  "transformada inversa de Fourier (por columna); resultado complejo",
  "con N puntos",
  "a lo largo de la dimensión dim"
 ],
 "fftshift": [
  "mueve la componente de frecuencia cero al centro",
  "solo a lo largo de la dimensión dim"
 ],
 "ifftshift": [
  "inversa de fftshift",
  "solo a lo largo de la dimensión dim"
 ],
 "filter": [
  "filtro digital (forma directa II transpuesta) con estado inicial nulo",
  "usa el estado inicial zi y devuelve el estado final",
  "a lo largo de la dimensión dim"
 ],
 "butter": [
  "pasa-bajas digital de Butterworth de orden 2; Wn en (0, 1), normalizado por la frecuencia de Nyquist",
  "pasa-altas",
  "pasa-banda (orden 2·n = 4)",
  "rechaza-banda",
  "filtro analógico: Wn en rad/s, b y a en potencias de s"
 ],
 "filtfilt": [
  "filtrado de fase cero (hacia adelante y hacia atrás), con reflexión impar en los bordes; matriz: por columna"
 ],
 "unwrap": [
  "elimina saltos de fase mayores que π (suma múltiplos de 2π)",
  "con otro umbral de salto",
  "a lo largo de la dimensión dim"
 ],
 "hamming": [
  "ventana de Hamming de N puntos (columna, forma simétrica)",
  "forma periódica"
 ],
 "hann": [
  "ventana de Hann de N puntos (columna, forma simétrica)",
  "forma periódica"
 ],
 "blackman": [
  "ventana de Blackman de N puntos (columna, forma simétrica)",
  "forma periódica"
 ],
 "std": [
  "desviación estándar por columna (normalización N-1)",
  "normalización N (0 = N-1, 1 = N)",
  "desviación estándar a lo largo de la dimensión dim",
  "desviación estándar y media"
 ],
 "var": [
  "varianza por columna (normalización N-1)",
  "normalización N (0 = N-1, 1 = N)",
  "varianza a lo largo de la dimensión dim",
  "varianza y media"
 ],
 "median": [
  "mediana por columna (NaN se propaga)",
  "mediana a lo largo de la dimensión dim"
 ],
 "mode": [
  "valor más frecuente (el menor en caso de empate)",
  "valor más frecuente y su frecuencia",
  "valor más frecuente a lo largo de la dimensión dim"
 ],
 "trapz": [
  "integral por el método de los trapecios (espaciado 1)",
  "integral de u en función de t",
  "a lo largo de la dimensión dim"
 ],
 "cumtrapz": [
  "integral acumulada por trapecios (empieza en 0)",
  "integral acumulada de u en función de t",
  "a lo largo de la dimensión dim"
 ],
 "diff": [
  "diferencias entre elementos adyacentes",
  "diferencia de orden n",
  "a lo largo de la dimensión dim"
 ],
 "interp1": [
  "interpolación lineal (por defecto); fuera del rango da NaN",
  "otros métodos: 'nearest', 'previous', 'next' o 'spline'",
  "extrapola fuera del rango",
  "un valor fijo fuera del rango"
 ],
 "logspace": [
  "50 puntos espaciados logarítmicamente de 10^a hasta 10^b",
  "n puntos de 10^a hasta 10^b"
 ],
 "xcorr": [
  "autocorrelación de un vector, con retardos de -(N-1) a N-1",
  "correlación cruzada r(m) = suma de x(n+m)·conj(y(n)) y los retardos (fila)",
  "solo los retardos de -2 a 2 (un segundo argumento escalar es maxlag)",
  "correlación cruzada con maxlag = 2",
  "escala al final: 'none' (por defecto), 'biased', 'unbiased' o 'coeff' (r(0) = 1)"
 ],
 "freqz": [
  "respuesta H(e^{jw}) = B/A de un filtro digital en 8 puntos de [0, π); columnas, h complejo",
  "512 puntos por defecto",
  "filtro FIR: denominador 1",
  "en frecuencias dadas (rad/muestra, al menos 2)",
  "sin salida, dibuja módulo (dB) y fase (grados) en el panel Figuras"
 ],
 "meshgrid": [
  "X repite x en las filas e Y repite y en las columnas",
  "malla cuadrada, con y = x"
 ],
 "quantile": [
  "cuantil por columna (método de MATLAB/Octave: interpolación lineal entre los puntos medios de las posiciones); NaN se ignora",
  "varios cuantiles a la vez: el resultado tiene una posición por probabilidad",
  "cuantiles a lo largo de la dimensión dim"
 ],
 "prctile": [
  "percentil (p de 0 a 100) por columna; NaN se ignora",
  "varios percentiles a la vez",
  "percentiles a lo largo de la dimensión dim"
 ],
 "iqr": [
  "rango intercuartílico (cuantil 0,75 menos cuantil 0,25) por columna",
  "a lo largo de la dimensión dim"
 ],
 "range": [
  "máximo menos mínimo por columna (NaN se ignora)",
  "a lo largo de la dimensión dim"
 ],
 "bounds": [
  "menor y mayor valor por columna (NaN se ignora)",
  "menor y mayor valor a lo largo de la dimensión dim"
 ],
 "skewness": [
  "asimetría por columna (momentos muestrales sin corrección de sesgo); NaN se propaga; un dato constante da NaN",
  "con corrección de sesgo (exige más de 2 muestras)",
  "asimetría a lo largo de la dimensión dim"
 ],
 "kurtosis": [
  "curtosis por columna (la normal tiene 3), sin corrección de sesgo; NaN se propaga; un dato constante da NaN",
  "con corrección de sesgo (exige más de 3 muestras)",
  "curtosis a lo largo de la dimensión dim"
 ],
 "mad": [
  "desviación absoluta media, mean(abs(x - mean(x))), por columna",
  "desviación absoluta mediana, median(abs(x - median(x)))",
  "a lo largo de la dimensión dim"
 ],
 "zscore": [
  "(x - media)/desviación por columna (desviación con N-1); una desviación nula divide por 1",
  "también la media y la desviación usadas",
  "normaliza con N (flag 1) a lo largo de la dimensión dim"
 ],
 "cummax": [
  "máximo acumulado por columna (NaN se ignora)",
  "máximo acumulado a lo largo de la dimensión dim, con el índice donde se alcanzó el máximo"
 ],
 "cummin": [
  "mínimo acumulado por columna (NaN se ignora)",
  "mínimo acumulado a lo largo de la dimensión dim, con el índice donde se alcanzó el mínimo"
 ],
 "movmean": [
  "media móvil centrada de ventana 3 (ventanas pares: una muestra más antes); en los extremos la ventana se trunca",
  "ventana con 2 muestras antes y 0 después (solo el pasado)",
  "a lo largo de la dimensión dim"
 ],
 "cov": [
  "varianza de un vector (N-1); para una matriz, la matriz de covarianza de las columnas",
  "matriz 2×2 de covarianza de x(:) e y(:)",
  "normalización N (0 = N-1, 1 = N)",
  "x e y con normalización N"
 ],
 "corrcoef": [
  "matriz 2×2 de correlación de Pearson entre x(:) e y(:)",
  "matriz de correlación de las columnas"
 ],
 "histcounts": [
  "conteos en 4 clases iguales entre el mínimo y el máximo; e son los bordes; NaN se ignora",
  "conteos en las clases dadas por bordes crecientes ([e_k, e_k+1), la última cerrada)"
 ],
 "hist": [
  "conteos y centros de 4 clases igualmente espaciadas (con salida no dibuja)",
  "sin salida, dibuja el histograma en barras",
  "10 clases por defecto",
  "conteos por centros dados (las clases se separan en los puntos medios)"
 ],
 "erf": [
  "función error elemento a elemento (reales)"
 ],
 "erfc": [
  "función error complementaria, 1 - erf(x), sin pérdida de dígitos para x grande"
 ],
 "erfinv": [
  "inversa de erf, para y en [-1, 1] (±1 da ±Inf; fuera del intervalo, NaN)"
 ],
 "erfcinv": [
  "inversa de erfc, para y en [0, 2] (0 da Inf; 2 da -Inf; fuera del intervalo, NaN)"
 ],
 "normpdf": [
  "densidad de la normal estándar (media 0, desviación 1)",
  "densidad con media mu y desviación sigma (sigma <= 0 da NaN); x, mu y sigma con broadcasting"
 ],
 "normcdf": [
  "distribución acumulada de la normal estándar",
  "con media mu y desviación sigma (sigma <= 0 da NaN)"
 ],
 "norminv": [
  "inversa de la normal estándar (cuantil de probabilidad 0,975)",
  "inversa con media mu y desviación sigma; p fuera de [0, 1] da NaN"
 ],
 "gamma": [
  "función gamma; gamma(n + 1) = n! (exacto hasta 170!); los polos 0, -1, -2... dan Inf; x > 171,6 da Inf"
 ],
 "gammaln": [
  "logaritmo de gamma(x) para x >= 0, sin desbordamiento para x grande"
 ],
 "beta": [
  "función beta gamma(z)gamma(w)/gamma(z + w), z y w >= 0, con broadcasting"
 ],
 "betaln": [
  "logaritmo de la función beta, z y w >= 0"
 ],
 "factorial": [
  "factorial de enteros no negativos, elemento a elemento; por encima de 170 da Inf"
 ],
 "nchoosek": [
  "coeficiente binomial C(n, k), exacto (redondeado una sola vez)",
  "todas las combinaciones de 2 elementos del vector, una por fila, en orden lexicográfico"
 ],
 "tf": [
  "función de transferencia continua; coeficientes en orden decreciente",
  "función de transferencia discreta con período Ts",
  "variable s para construir G con operadores",
  "variable z (sistema discreto con período Ts)",
  "convierte un sistema zpk o ss en tf",
  "con retardo de entrada de 0,5 s (en tiempo discreto, el retardo es un número entero de muestras)",
  "el mismo retardo escrito como exp(-T*s)"
 ],
 "zpk": [
  "ceros, polos y ganancia (continuo)",
  "ceros, polos y ganancia, discreto con período Ts",
  "variable s para construir sistemas con operadores",
  "variable z (sistema discreto con período Ts)",
  "convierte un sistema tf o ss en zpk"
 ],
 "ss": [
  "espacio de estados continuo (acepta MIMO)",
  "espacio de estados discreto con período Ts",
  "ganancia estática",
  "convierte un sistema tf o zpk propio en ss",
  "con retardo de entrada (solo SISO)"
 ],
 "tfdata": [
  "numerador y denominador",
  "coeficientes como vectores fila",
  "también el período de muestreo"
 ],
 "zpkdata": [
  "ceros, polos y ganancia",
  "ceros y polos como columnas",
  "también el período de muestreo"
 ],
 "ssdata": [
  "matrices del espacio de estados (convierte tf y zpk propios)",
  "también el período de muestreo"
 ],
 "series": [
  "conexión en serie: la salida de G alimenta Gc (igual que Gc*G)"
 ],
 "parallel": [
  "conexión en paralelo (igual que G + Gc)"
 ],
 "feedback": [
  "realimentación negativa unitaria",
  "realimentación negativa con Gc en el camino de retorno",
  "realimentación positiva (el signo por defecto es -1)"
 ],
 "minreal": [
  "cancela polos y ceros coincidentes (SISO)",
  "con tolerancia tol"
 ],
 "pole": [
  "polos del sistema, en columna compleja"
 ],
 "zero": [
  "ceros del sistema SISO, en columna compleja (vacía sin ceros)"
 ],
 "damp": [
  "frecuencia natural (rad/s), amortiguamiento y polos"
 ],
 "dcgain": [
  "ganancia en régimen permanente: G(0) (continuo) o G(1) (discreto)"
 ],
 "isstable": [
  "verdadero si todos los polos están en el semiplano izquierdo (continuo) o en el círculo unitario (discreto)"
 ],
 "order": [
  "orden del sistema (grado del denominador, polos o estados)"
 ],
 "isct": [
  "verdadero si el sistema es de tiempo continuo"
 ],
 "isdt": [
  "verdadero si el sistema es de tiempo discreto"
 ],
 "evalfr": [
  "valor de G en el punto s (o z, en discreto)"
 ],
 "freqresp": [
  "respuesta en frecuencia en las frecuencias w (rad/s); columna compleja"
 ],
 "bode": [
  "módulo absoluto, fase en grados y frecuencias (con salidas, no dibuja)",
  "sin salida, dibuja módulo (dB) y fase en dos subplots, con frecuencia logarítmica",
  "en las frecuencias w (rad/s)",
  "varios sistemas en el mismo gráfico (un color por sistema; la leyenda usa los nombres de las variables, o G1, G2... si el argumento no es una variable)",
  "con especificación de línea (color, estilo) por sistema y las frecuencias w (rad/s) de todos"
 ],
 "nyquist": [
  "parte real e imaginaria de G(jw) para w > 0 (columnas)",
  "sin salida, dibuja la curva (con la rama w < 0 reflejada) y el punto -1",
  "en las frecuencias w (rad/s)",
  "varios sistemas en el mismo gráfico (una curva y una entrada de leyenda por sistema)"
 ],
 "nichols": [
  "módulo absoluto y fase en grados (los datos de bode)",
  "sin salida, dibuja el gráfico de Nichols (ganancia en dB × fase)",
  "en las frecuencias w (rad/s)",
  "varios sistemas en el mismo gráfico"
 ],
 "pzmap": [
  "polos y ceros de un sistema SISO (columnas complejas)",
  "sin salida, dibuja el mapa de polos (x) y ceros (o)",
  "solo los polos",
  "varios sistemas en el mismo mapa (un color por sistema)"
 ],
 "rlocus": [
  "polos de lazo cerrado 1 + K·G = 0: rr(:, j) para la ganancia kk(j), una rama por fila; malla de ganancias automática",
  "sin salida, dibuja las ramas del lugar de las raíces, con polos y ceros",
  "en las ganancias dadas (cualquier vector real finito)"
 ],
 "margin": [
  "margen de ganancia (absoluto), de fase (grados) y frecuencias de cruce (rad/s)",
  "sin salida, dibuja el diagrama de Bode con los márgenes en el título"
 ],
 "step": [
  "respuesta al escalón unitario (con salidas, no dibuja)",
  "sin salida, dibuja la respuesta al escalón",
  "hasta el instante final 5 s",
  "en los instantes de un vector t",
  "también la trayectoria de los estados",
  "varios sistemas en el mismo gráfico (leyenda automática con los nombres); sistema discreto: escalones, horizonte según la dinámica (5τ)",
  "instante final 5 s (o un vector t) para todos"
 ],
 "impulse": [
  "respuesta al impulso unitario (con salidas, no dibuja)",
  "sin salida, dibuja la respuesta al impulso",
  "hasta el instante final 5 s",
  "en los instantes de un vector t",
  "varios sistemas en el mismo gráfico (leyenda automática con los nombres)"
 ],
 "lsim": [
  "simulación con entrada arbitraria u en los instantes t (uniformes)",
  "con estado inicial x0 (sistema ss)",
  "sin salida, dibuja la respuesta"
 ],
 "initial": [
  "respuesta libre a la condición inicial x0 (sistema ss)",
  "en los instantes de t",
  "sin salida, dibuja la respuesta"
 ],
 "stepinfo": [
  "fila [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]",
  "cada métrica en una salida (aquí: tiempo de subida, de establecimiento y sobreimpulso)",
  "a partir de una respuesta al escalón ya calculada"
 ],
 "c2dm": [
  "mismo cálculo de c2d, devolviendo numerador y denominador en fila",
  "retención de orden cero (zoh) por defecto",
  "matrices de espacio de estados, con cuatro salidas",
  "Tustin con predistorsión en la frecuencia Wc en rad/s",
  "predistorsión en espacio de estados; Wc por debajo de Nyquist",
  "invariancia al impulso; requiere un sistema estrictamente propio",
  "mapeo de polos y ceros SISO, con ajuste de ganancia en DC",
  "Euler directo: sustituye s por (z-1)/Ts, para uso didáctico",
  "bilinear es un alias de tustin; una salida devuelve solo el numerador"
 ],
 "pade": [
  "numerador y denominador de la aproximación de Padé de orden 3 de exp(-0,5 s)",
  "sustituye el retardo del sistema por la aproximación de orden 4 (necesario en feedback)"
 ],
 "c2d": [
  "discretiza con retención de orden cero (zoh)",
  "discretiza por el método de Tustin",
  "alias de tustin, conservando la representación del sistema",
  "predistorsión en la frecuencia Wc en rad/s, por debajo de Nyquist",
  "invariancia al impulso; requiere un sistema estrictamente propio",
  "mapeo de polos y ceros, solo SISO",
  "Euler directo: s = (z-1)/Ts; puede perder estabilidad con Ts grande"
 ],
 "d2c": [
  "convierte a continuo con zoh",
  "convierte por el método de Tustin",
  "alias de tustin",
  "Tustin inverso con la frecuencia adicional Wc en rad/s",
  "inversa SISO por logaritmo principal; elimina ceros en -1",
  "inversa algebraica de Euler directo"
 ],
 "ctrb": [
  "matriz de controlabilidad [B AB ... A^(n-1)B]",
  "a partir de un sistema ss"
 ],
 "obsv": [
  "matriz de observabilidad [C; CA; ...; CA^(n-1)]",
  "a partir de un sistema ss"
 ],
 "place": [
  "asignación de polos (SISO): A - B*K con los polos dados"
 ],
 "acker": [
  "asignación de polos por la fórmula de Ackermann (SISO)"
 ],
 "lyap": [
  "ecuación de Lyapunov continua: A*X + X*A' + Q = 0 (n ≤ 12)"
 ],
 "dlyap": [
  "ecuación de Lyapunov discreta: A*X*A' - X + Q = 0 (n ≤ 12)"
 ],
 "care": [
  "ecuación de Riccati continua (R = I)",
  "con matriz de peso R"
 ],
 "dare": [
  "ecuación de Riccati discreta (R = I)",
  "con matriz de peso R"
 ],
 "lqr": [
  "regulador lineal cuadrático continuo, u = -K*x",
  "con término cruzado N (aquí, Nc)",
  "a partir de un sistema ss"
 ],
 "dlqr": [
  "regulador lineal cuadrático discreto",
  "con término cruzado N (aquí, Nc)",
  "a partir de un sistema ss"
 ],
 "lqe": [
  "estimador de Kalman continuo"
 ],
 "dlqe": [
  "estimador de Kalman discreto (predictor)"
 ],
 "disp": [
  "muestra el valor sin el nombre de la variable",
  "varios argumentos: escalares y textos en la misma línea"
 ],
 "print": [
  "como disp (en MATLAB, print exporta figuras)",
  "escalares y textos en la misma línea"
 ],
 "clc": [
  "limpia la consola"
 ],
 "clear": [
  "borra todas las variables del espacio de trabajo",
  "borra solo las variables nombradas"
 ],
 "format": [
  "visualización con más dígitos; también \"short\", \"shortEng\" y \"longEng\"",
  "vuelve al formato short"
 ],
 "who": [
  "lista los nombres de las variables del espacio de trabajo"
 ],
 "exist": [
  "1 si la variable existe en el espacio de trabajo (también las creadas con ;), 0 si no"
 ],
 "class": [
  "clase del valor, como texto: \"double\", \"logical\", \"char\", \"function_handle\" o \"tf\"/\"zpk\"/\"ss\""
 ],
 "π": [
  "igual que pi; no se puede reasignar",
  "matriz m×n de π"
 ],
 "ode45": [
  "resuelve y' = f(t, y) (Dormand–Prince 5(4), paso adaptativo)",
  "sistema de ecuaciones: estado en columna",
  "opciones en pares: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\""
 ],
 "ode23": [
  "resuelve y' = f(t, y) (Bogacki–Shampine 3(2), paso adaptativo)",
  "sistema de ecuaciones: estado en columna",
  "opciones en pares: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\""
 ],
 "fzero": [
  "raíz de f(x) = 0 a partir de un punto inicial",
  "raíz en un intervalo [a b] con cambio de signo",
  "también devuelve f(x) y el indicador de salida",
  "opciones en pares: \"TolX\", \"MaxIter\", \"MaxFunEvals\""
 ],
 "fsolve": [
  "resuelve f(x) = 0 para una incógnita a partir de x0",
  "resuelve un sistema no lineal cuadrado F(x) = 0; x conserva la forma de x0",
  "también devuelve F(x) final y el indicador de salida",
  "opciones en pares: \"TolFun\", \"TolX\", \"MaxIter\", \"DiffType\", \"LineSearch\", \"Jacobian\""
 ],
 "integral": [
  "integral definida (Simpson adaptativo)",
  "también devuelve una estimación del error",
  "límites infinitos, si la función decae",
  "opciones en pares: \"AbsTol\", \"RelTol\""
 ],
 "fminsearch": [
  "mínimo local sin derivadas (Nelder–Mead), a partir de x0",
  "también devuelve el valor mínimo y el indicador de salida",
  "opciones en pares: \"TolX\", \"TolFun\", \"MaxIter\", \"MaxFunEvals\""
 ],
 "fminbnd": [
  "mínimo local en un intervalo [x1, x2] (Brent: sección áurea y parábola); nunca evalúa en los extremos",
  "también devuelve el valor mínimo y el indicador de salida (1 convergió, 0 límite)",
  "opciones en pares: \"TolX\" (por defecto 1e-4), \"MaxIter\", \"MaxFunEvals\""
 ],
 "figure": [
  "crea una nueva figura (siguiente número libre) y la hace actual",
  "hace que la figura 2 sea la actual (la crea si no existe)",
  "devuelve el número de la figura",
  "Estilos disponibles: default, science, ieee (ieee-single), ieee-double, nature, notebook, thesis, presentation, bright, high-contrast, muted, vibrant, grid y monochrome. IEEE: 83,82 mm (una columna) o 183 mm (dos columnas), fuente Times/serif de 8 pt; Height en mm (10–1000).",
  "dos columnas; desactiva la notación automática en esta figura",
  "ejemplo completo de respuesta RC con dos formatos científicos y etiquetas LaTeX"
 ],
 "gcf": [
  "número de la figura actual (crea una si no hay)"
 ],
 "groot": ["referencia a la raíz gráfica"],
 "set": ["estilo predeterminado de nuevas figuras","estilo de una figura existente"],
 "get": ["consulta el estilo predeterminado","consulta el estilo de la figura actual"],
 "exportgraphics": ["exporta la figura actual en SVG","exporta PNG a 300 DPI"],
 "clf": [
  "limpia la figura actual"
 ],
 "cla": [
  "limpia los ejes actuales"
 ],
 "close": [
  "cierra la figura actual",
  "cierra la figura 2",
  "cierra todas las figuras"
 ],
 "hold": [
  "los siguientes gráficos se suman a los ejes actuales (equivale a la sintaxis de comando \"hold on\")",
  "el siguiente plot reemplaza el contenido de los ejes",
  "alterna",
  "los gráficos automáticos (bode, step, nyquist...) también se suman, como plot"
 ],
 "subplot": [
  "cuadrícula 2×1: hace actual el primer eje (posiciones contadas por filas)",
  "forma de tres dígitos mnp",
  "eje que ocupa las posiciones 3 y 4"
 ],
 "plot": [
  "y contra el índice 1, 2, 3...; matriz: una línea por columna; complejo: parte real × imaginaria",
  "u contra t",
  "con especificación de línea: color (r g b c m y k w), línea (- -- : -.) y marcador (o + * . x s d ^ v > < p h)",
  "varios pares (y especificaciones) en la misma llamada",
  "pares nombre-valor: LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor"
 ],
 "semilogx": [
  "como plot, con el eje x logarítmico"
 ],
 "semilogy": [
  "como plot, con el eje y logarítmico"
 ],
 "loglog": [
  "como plot, con los dos ejes logarítmicos"
 ],
 "stem": [
  "tallo y marcador por muestra, contra el índice",
  "muestras u en los instantes t",
  "marcadores rellenos"
 ],
 "stairs": [
  "escalones: el valor se mantiene hasta la siguiente muestra"
 ],
 "bar": [
  "barras en 1, 2, 3...; matriz: grupos por fila, una serie por columna",
  "barras en las posiciones x",
  "con ancho relativo",
  "barras apiladas"
 ],
 "scatter": [
  "puntos de dispersión",
  "con área 50, color rojo y marcadores rellenos",
  "con color por valor: el cuarto argumento (un valor por punto) elige el color en un mapa de colores (aproxima parula), de su mínimo a su máximo",
  "con un color RGB por punto: matriz n×3 (o [r g b] para todos), valores de 0 a 1"
 ],
 "area": [
  "curva con el área hasta el eje x rellena"
 ],
 "histogram": [
  "histograma de los datos (número de clases por la regla de Scott, no por el \"auto\" de MATLAB)",
  "con 5 clases",
  "con los bordes de clase dados",
  "normalización: 'count' (por defecto), 'probability', 'pdf', 'countdensity', 'cumcount' o 'cdf'",
  "clases de ancho 2, a partir del mínimo de los datos"
 ],
 "errorbar": [
  "y contra el índice, con barras de error simétricas",
  "barras simétricas del mismo tamaño (escalar) en cada punto",
  "barras simétricas por punto",
  "barras distintas hacia abajo y hacia arriba",
  "con especificación de línea y pares nombre-valor (como plot)"
 ],
 "polarplot": [
  "curva en coordenadas polares (theta en radianes, rho)",
  "con especificación de línea",
  "solo rho: ángulos igualmente espaciados de 0 a 2π"
 ],
 "polar": [
  "nombre heredado de polarplot (aceptado por compatibilidad)"
 ],
 "yyaxis": [
  "eje y derecho para la segunda curva",
  "cada lado tiene su propia etiqueta (ylabel, ylim y escala actúan en el lado activo)",
  "vuelve al lado izquierdo"
 ],
 "fill": [
  "polígono relleno con el color dado",
  "banda alrededor de una curva, translúcida y sin contorno"
 ],
 "contour": [
  "curvas de nivel de Z sobre la grilla X, Y",
  "solo Z: x e y son los índices de columna y fila",
  "con 8 niveles equidistantes",
  "con los niveles dados"
 ],
 "contourf": [
  "regiones entre niveles rellenas",
  "con 6 bandas (niveles equidistantes)"
 ],
 "title": [
  "título de los ejes actuales"
 ],
 "xlabel": [
  "etiqueta del eje x (si se omite, usa el nombre de la variable x dada a plot)"
 ],
 "ylabel": [
  "etiqueta del eje y (si se omite y hay una sola serie, usa el nombre de la variable y)"
 ],
 "sgtitle": [
  "título general de la figura, sobre los subplots"
 ],
 "legend": [
  "nombres de las series, en el orden en que se dibujaron",
  "muestra la leyenda (usa DisplayName o data1, data2...)",
  "oculta la leyenda (sin legend, más de una serie con nombre de variable o DisplayName recibe leyenda automática)",
  "posición: best, north, south, east, west, northeast, northwest, southeast, southwest"
 ],
 "grid": [
  "activa la cuadrícula (ya viene activada en ejes nuevos; en MATLAB empieza desactivada)",
  "desactiva la cuadrícula",
  "activa la cuadrícula, con la secundaria",
  "alterna"
 ],
 "axis": [
  "límites [xmin xmax ymin ymax]",
  "misma escala en x e y",
  "ajusta a los datos",
  "vuelve a los límites automáticos"
 ],
 "xlim": [
  "límites del eje x",
  "límites automáticos"
 ],
 "ylim": [
  "límites del eje y",
  "límites automáticos"
 ],
 "text": [
  "texto en las coordenadas de los datos"
 ],
 "drawnow": [
  "sin efecto; existe por compatibilidad con MATLAB"
 ],
 "readmatrix": [
  "lee los números de un archivo de texto de la carpeta abierta; el delimitador y el encabezado se detectan; un campo vacío o de texto se convierte en NaN",
  "delimitador explícito: ',' ';' '|' o 'comma' 'semi' 'tab' 'space' 'bar'",
  "archivo de Excel brasileño: punto y coma y coma decimal (se detectan solos si omite la opción)",
  "salta las primeras líneas (por defecto, solo las iniciales sin números)",
  "empieza en una celda ('A2') o en un bloque ('A2:B3', [r1 c1 r2 c2]); filas y columnas contadas en el archivo",
  "valor para los campos vacíos (los de texto siguen siendo NaN)"
 ],
 "csvread": [
  "lee un archivo CSV; un campo vacío o de texto se convierte en 0 (como en Octave)",
  "empieza en la fila 1 y la columna 0 (desplazamientos en base 0); úselo para saltar el encabezado"
 ],
 "dlmread": [
  "lee con el delimitador detectado; un campo vacío o de texto se convierte en 0",
  "con delimitador explícito",
  "empieza en la fila 1 y la columna 0 (base 0)",
  "valor de los campos vacíos (por defecto 0)"
 ],
 "writematrix": [
  "escribe la matriz en un archivo de texto (coma, hasta 15 cifras significativas); el archivo va a la carpeta abierta o se descarga",
  "delimitador ',' ';' '|' tabulador o espacio (nombres 'comma' 'semi' 'bar' 'tab' 'space')",
  "extensión: coma decimal, para abrir directamente en Excel brasileño",
  "agrega al final del archivo en lugar de reemplazarlo"
 ],
 "csvwrite": [
  "escribe CSV con solo 5 cifras significativas (como Octave; para más precisión use writematrix)",
  "deja 1 fila y 2 columnas vacías al inicio"
 ],
 "dlmwrite": [
  "escribe con el delimitador dado, con 5 cifras significativas",
  "opciones 'delimiter', 'precision' (entero o '%.10g'), 'newline', 'roffset', 'coffset'",
  "'-append' agrega al final del archivo"
 ],
 "plot3": ["línea 3-D: x, y y z del mismo largo (hélice)", "con especificación de línea y pares nombre-valor (como plot)", "solo marcadores"],
 "scatter3": ["puntos de dispersión en 3-D", "área 40 pt², color por valor (colormap) y marcadores rellenos"],
 "surf": ["superficie sobre la malla X, Y, coloreada por Z (colormap parula aproximado)", "solo Z: x e y son los índices de columna y fila", "translúcida y sin bordes (pares FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth)", "con C: el color viene de otra matriz"],
 "mesh": ["malla: solo aristas coloreadas por Z (caras del color de fondo, líneas ocultas)", "solo Z: x e y son los índices de columna y fila"],
 "shading": ["sin bordes en las caras ('interp' se trata como 'flat')", "bordes negros (el valor por defecto de surf)"],
 "zlabel": ["etiqueta del eje z (si se omite y todas las series tienen el mismo nombre simple, usa el nombre de la variable z)"],
 "zlim": ["límites del eje z", "vuelve al automático"],
 "view": ["acimut 45° y elevación 30° (por defecto de MATLAB: -37.5 y 30)", "vista desde arriba (az 0, el 90)", "vista 3-D por defecto"],
 "colorbar": ["barra de colores con la escala de Z", "quita la barra"],
 "colormap": ["mapa de colores: 'parula' (por defecto, aproximado), 'jet', 'gray' o 'viridis'"],
 "fftplot": ["dibuja el espectro de amplitud de un lado de u(t); el paso no uniforme se remuestrea, con aviso", "señal ya uniforme, con tasa de muestreo fs = 10 Hz", "ventana de Hann y rango hasta 5 Hz (también 'rect', 'hamming', 'blackman')", "eje de frecuencia en escala logarítmica (por defecto 'linear'); la amplitud es siempre lineal", "espectro en dB: la amplitud de fftplot es siempre lineal, así que conviértala con mag2db", "solo la ventana de tiempo elegida (por ejemplo, el régimen permanente)", "solo calcula: frecuencias (Hz), amplitudes y componente DC (media)"],
 "thd": ["dibuja las amplitudes de los armónicos 1 a 5 de f1 = 1 Hz y escribe la tabla con la THD", "p = THD en % (difiere del thd de MATLAB, que da dB); A = amplitudes; dc = media", "solo el último período entero"],
 "mag2db": ["20*log10(m), elemento a elemento; m >= 0 (mag2db(0) = -Inf)", "espectro en dB"],
 "db2mag": ["10^(d/20), elemento a elemento; inversa de mag2db"],
 "rms": ["valor eficaz sqrt(mean(abs(x).^2)) de un vector, o por columna de una matriz"],
 "winstats": ["RMS, media, pico a pico, máximo, mínimo y valor final, integrando en el tiempo", "desde un instante (régimen permanente)", "períodos enteros de una señal de 1 Hz, terminando en tend", "solo el último período"],
 "sigfreq": ["frecuencia por los cruces ascendentes por la media", "frecuencia y período", "por el pico del espectro (ventana de Hann)"],
 "pq": ["potencia activa en la última ventana de 200 ms (12 ciclos en 60 Hz; 10 ciclos en 50 Hz)", "FP = P/S (totales) y cosphi = P1/S1 (fundamental) son salidas distintas; Q = Q1 (IEEE 1459)", "descomposición de la IEEE 1459 (N = sqrt(S^2 - P^2))", "Q de Budeanu (también 'fryze', que da N, o 'ieee1459', el valor por defecto)", "6 ciclos que terminan en 0,3 s, con como máximo hmax armónicos (por defecto 50)", "corriente continua: P = media de v.*i, Q = 0"]
};
