// Tradução automática (espanhol), NÃO revisada por pessoa, de "A linguagem" e dos tutoriais da ajuda. Mesma estrutura de
// content-en.js: mapas por id de tópico, listas alinhadas aos blocos do original, `null` nos blocos de código (o código dos
// exemplos não muda). Nomes da interface (Run, Fast Run, Command Window, Workspace) seguem os rótulos de locales.json.

export const LANGUAGE_ES = {
  title: 'El lenguaje',
  topics: {
    'lang-overview': {
      title: 'Visión general',
      blocks: [
        'El lenguaje de Script Studio parte de MATLAB/Octave, pero hace modificaciones deliberadas para que el script pueda traducirse a JavaScript y ejecutarse con buen rendimiento en el navegador. Cuando hay conflicto, valen los principios siguientes, en este orden.',
        [
          '**Resultados idénticos en los dos modos.** `Run` (depuración) y `Fast Run` dan los mismos valores; solo cambian la visualización, la depuración, la velocidad y el momento en que aparece un error.',
          '**Tipos conocidos antes de la ejecución.** El tipo del resultado de una función depende solo de los tipos de los argumentos, nunca de los valores.',
          '**Valores por defecto según el uso más común.** Números reales, `double`, matrices 2-D.',
          '**La excepción es explícita.** El caso menos común se pide por su nombre: `complexsqrt`, `complexlog`, `complexpower`, `varsize`, la declaración `complex`.',
          '**Las declaraciones son opcionales.** Un script sin declaraciones funciona.',
          '**Error en lugar de resultado silencioso.** Cuando una operación no puede producir el tipo esperado, el resultado es un error con la línea y la corrección sugerida, no un `NaN`.',
          '**La compatibilidad con MATLAB es una preferencia, no una obligación.** Cada divergencia queda documentada y el mensaje de error indica la forma correcta.',
          '**Sin ambigüedad sintáctica.** La sintaxis de comando (`hold on`) sigue la regla de MATLAB y solo vale para un nombre que aún no es una variable.',
        ],
        'La sección "Diferencias con Octave y MATLAB" reúne lo que cambia en la práctica; cada ejemplo de ella se ejecuta en las pruebas del proyecto.',
      ],
    },
    'lang-modes': {
      title: 'Run, Fast Run, Command Window y workspace',
      blocks: [
        [
          '**Run** ejecuta instrucción por instrucción, muestra la línea actual y muestra el valor de toda asignación sin `;`. El espacio de trabajo (workspace) se mantiene entre ejecuciones.',
          '**Fast Run** ejecuta el script completo sin instrumentación, en un Worker nuevo: el workspace empieza vacío en cada ejecución y no hay visualización implícita. Solo `disp`, `print`, `fprintf` y los errores escriben en la consola.',
          '**Command Window** (ventana de comandos) ejecuta una línea cada vez en la sesión del Run, con el mismo workspace de la última ejecución con Run.',
          '**Workspace:** el panel muestra solo las variables mostradas (asignación sin `;`) o pasadas como argumento simple de `disp`/`print`. Las demás siguen existiendo en la sesión (la línea de comandos y `who` las ven); el `;` sirve también para no llenar el panel con variables auxiliares.',
          '**`ans`:** una expresión sin asignación guarda el resultado en `ans`. Una variable sola (`x`) se muestra con su propio nombre y no altera `ans`.',
        ],
        'Los comandos de entorno pueden escribirse como en MATLAB (sintaxis de comando: `format long`, `clear x y`, `clc`, `close all`, `hold on`) o como función (`format("long")`, `clear("x")`, `clc()`, `who()`). Vea la regla en "Diferencias con Octave y MATLAB".',
        null,
        '`help nombre` (y `help` solo) es una excepción que existe únicamente en la Command Window de la página (tratada antes del traductor). Dentro de un script `help` no existe: `help sin` (leído como sintaxis de comando, `help(\'sin\')`) y `help("sin")` dan función no definida; use esta página.',
      ],
    },
    'lang-project-files': {"title":"Archivos del proyecto","blocks":["Abra una carpeta. Los scripts y funciones con extensión `.m`, `.evls` o `.evlm` se buscan en esa carpeta y todas sus subcarpetas, incluso cerradas. Ejecute un script por su nombre sin extensión en la Command Window o dentro de otro script. Usa el espacio de trabajo del llamador; las funciones tienen su propio ámbito.","El nombre de la función principal debe coincidir con el archivo. Las funciones auxiliares de un archivo son privadas. El comando `return` de un script externo vuelve al llamador.","No utilice nombres de funciones existentes para variables o archivos ejecutables. Los nombres duplicados o reservados se resaltan en amarillo con una explicación y no se pueden abrir ni ejecutar. Cambie sus nombres para resolver el conflicto. Los archivos de datos no se ven afectados.","La depuración identifica el archivo y la línea de origen. Los puntos de interrupción pertenecen a cada archivo. `parfor` acepta funciones numéricas externas dentro del subconjunto permitido; no admite scripts externos con flujo de control vinculado dentro de funciones paralelas."]},
    'lang-diff': {
      title: 'Diferencias con Octave y MATLAB',
      blocks: [
        'La tabla resume las diferencias documentadas e implementadas. Cuando el comportamiento cambia respecto de un ejemplo, el texto muestra el error real que produce Script Studio.',
        {
          head: ['Tema', 'Script Studio', 'MATLAB / Octave'],
          rows: [
            ['`sqrt`, `log`, `log10`, `log2`, `asin`, `acos`, `acosh`, `atanh` de un real fuera del dominio', 'Error de dominio, con la función compleja sugerida (`complexsqrt`, `complexlog`...)', 'Resultado complejo'],
            ['`^` con base real negativa y exponente no entero', 'Error; use `complexpower`', 'Resultado complejo'],
            ['Complejo con parte imaginaria nula', 'Sigue siendo complejo (la visualización omite `+0i`); use `real(...)`', 'Puede volver a real'],
            ['`roots`, `eig`, `pole`, `zero`', 'Siempre complejos', 'Reales cuando es posible'],
            ['Sintaxis de comando (`hold on`, `format long`, `clear a b`)', 'Aceptada, como en MATLAB: un nombre seguido de espacio y texto, cuando el nombre no es una variable en ese punto. Los argumentos son texto (`disp hello`); `a - 1` es una expresión, `a -1` (con `a` desconocida) es un comando y avisa', 'Aceptada'],
            ['Sintaxis solo de Octave (`#`, `!=`, `!`, `+=`, `x++`, `endif`, `printf`)', 'Error con la forma correcta; el resto del script se sigue analizando', 'Aceptada en Octave'],
            ['`"texto"` y `\'texto\'`', 'Los dos son `char` (no existe el tipo `string`)', 'En MATLAB, `"..."` es `string`'],
            ['Nombres de variables', 'Aceptan letras griegas (`ω`, `Δt`, `θ_1`); `π` es una constante predefinida y no se puede reasignar', 'Solo ASCII'],
            ['Dimensiones', 'Solo 2-D', 'N-D'],
            ['Celdas, structs, `try`/`catch`, `global`', 'Fuera de la v1 (`try`/`catch` está previsto para la v2)', 'Compatibles'],
            ['`persistent x = 0, y` (sinónimo: `static`)', 'Solo en funciones; el inicializador se ejecuta en la primera llamada; sin él la variable es `[]`; el estado vive en la ejecución (se reinicia con una nueva ejecución o `clear`); no se combina con un tipo', 'Compatible'],
            ['Tipos `int8`...`uint64`, `single`', 'No existen; `int` es un `double` de valor entero (declaración)', 'Compatibles'],
            ['Declaraciones `int`, `real`, `complex`, `bool`, `char`, `sys` y `varsize`', 'Opcionales; violar la declaración es siempre un error', 'No existen'],
            ['`print`', 'Escribe en la consola, como `disp`', 'Exporta figuras'],
            ['`disp` con varios argumentos', 'Extensión: escalares y textos en la misma línea', 'Un argumento'],
            ['`rand`, `randn`, `randi`', 'Generador propio (no coincide con el de MATLAB); cada Run y Fast Run reinicia en la semilla 0', 'Otro generador'],
            ['Gráficos', '`plot`, `subplot`, `hold`, `legend`... dibujan en el panel Figuras (Plotly). `hold on` y `hold(\'on\')` valen; sin handles (`h = plot(...)` es un error)', 'Compatibles, con handles y comandos'],
          ],
        },
        null, null, null, null, null, null, null, null, null, null, null,
      ],
    },
    'lang-types': {
      title: 'Tipos y declaraciones',
      blocks: [
        'Toda variable es real por defecto. El tipo viene de tres componentes: clase (`double`, `logical`, `char`, `sys`, función), complejidad (real o complejo) y forma (escalar, vector, matriz). Lo complejo solo aparece cuando algo lo introduce: un literal imaginario (`3i`), la declaración `complex` o una función que devuelve complejo.',
        'Las declaraciones son opcionales y valen al inicio de la instrucción, antes del primer uso: `int`, `real`, `complex`, `bool`, `char` y `sys`. Una variable declarada tiene tamaño fijo (el de la inicialización); `varsize` permite que el tamaño cambie. Violar la declaración (clase o tamaño) es un error, con la línea.',
        null, null, null,
        '`int` es una restricción sobre un `double`, no una clase: `class(x)` de una variable `int` sigue siendo `\'double\'` (como en MATLAB y Octave, que no tienen un tipo `int`). La variable acepta solo valores enteros con módulo hasta 2^53 - 1 (9007199254740991); NaN, Inf, fracciones y valores mayores dan error, en los dos modos. 2^53 también se rechaza: en él 2^53 + 1 es igual a 2^53, y un contador se detendría sin aviso. Las variables `int` se muestran como enteros (sin notación científica) en `x`, en `disp(x)`/`print(x)` y en el Workspace, que muestra `int` en la columna de tipo. Para dividir enteros, use `idivide(a, b, opt)`.',
        'Las palabras `int`, `real`, `complex`, `bool`, `char` y `sys` solo son declaración cuando van seguidas de un nombre; `real(z)` y `char(65)` siguen siendo llamadas de función.',
      ],
    },
    'lang-files': {
      title: 'Archivos y extensiones',
      blocks: [
        'Decisión del proyecto: scripts en `.evls` y modelos en `.evlm` (de Engineering Virtual Laboratory); los archivos `.m` también se abren y se ejecutan, y guardar como `.m` es una exportación. La página experimental actual todavía tiene solo un editor simple, sin abrir ni guardar archivos.',
        'Los comentarios empiezan con `%`; los bloques usan `%{ ... %}` y las secciones `%%`. La continuación de línea es `...` al final de la línea. Las funciones del usuario van al final del script, después de todo el código, cada una terminada con `end`.',
      ],
    },
  },
};

export const TUTORIALS_ES = {
  title: 'Tutoriales',
  topics: {
    'tut-start': {
      title: 'Primeros pasos',
      blocks: [
        'Escriba el script en el editor y use **Run** (Ctrl+Enter o F5) para ejecutarlo. **Run Section** (Ctrl+Shift+Enter) ejecuta solo la sección del cursor y **Run Selection** (F9) solo el texto seleccionado; la depuración (puntos de interrupción, pasos) está en *Depuración y secciones*. Una asignación sin `;` muestra el valor en la consola y publica la variable en el panel Workspace; con `;` el valor se calcula en silencio. La línea `>>` de la Command Window ejecuta un comando cada vez en la misma sesión.',
        null,
        'Una expresión sin asignación guarda el resultado en `ans`. El formato de visualización cambia con `format("long")` o con la lista Formato de la Command Window.',
        null,
        '**Fast Run** ejecuta el mismo script sin visualización implícita y con el workspace vacío; use `disp`, `print` o `fprintf` para escribir lo que importa.',
        null,
      ],
    },
    'tut-matrices': {
      title: 'Vectores, matrices e indexación',
      blocks: [
        'El espacio o la coma separa columnas; `;` separa filas. La indexación empieza en 1 y acepta `end`, `:` e índices lógicos. `a:paso:b` crea una secuencia.',
        null,
        'Asignar fuera del tamaño hace crecer la matriz (variable sin declaración); `[]` elimina filas o columnas. Funciones como `size`, `numel`, `zeros`, `ones`, `eye` y `linspace` crean y describen matrices.',
        null,
      ],
    },
    'tut-operators': {
      title: 'Operadores y elemento a elemento',
      blocks: [
        '`*`, `/` y `^` son operaciones de matriz; con punto (`.*`, `./`, `.^`) actúan elemento a elemento. Las dimensiones compatibles se expanden automáticamente (broadcasting), como en MATLAB R2016b y en Octave. `\\` resuelve sistemas lineales y `\'` transpone.',
        null,
        'Las comparaciones y los operadores lógicos (`==`, `~=`, `<`, `&`, `|`, `~`, `&&`, `||`) devuelven valores lógicos, que sirven de índice.',
        null,
      ],
    },
    'tut-flow': {
      title: 'Control de flujo',
      blocks: [
        'Están disponibles `if`/`elseif`/`else`, `for`, `while`, `switch`, `break`, `continue` y `return`. `try`/`catch` no es compatible en esta versión. El `parfor` experimental admite funciones locales numéricas con bucles secuenciales y condicionales, y solo acepta iteraciones numéricas independientes, con salidas preasignadas y(i), Y(:,i), Y(i,:) y asignaciones múltiples y sin reducciones, figuras ni archivos dentro del cuerpo. Usa dos Workers por defecto; `parfor (i=1:n, workers=4)` elige la cantidad por bucle (entero de 1 a 32). También se acepta `parfor (i=1:n, 4)`.',
        null,
        null,
      ],
    },
    'tut-functions': {
      title: 'Funciones, handles y funciones anónimas',
      blocks: [
        'Las funciones del usuario van al final del script, después de todo el código, con `end`. Hay `nargin` y `nargout`, varios retornos y ámbito propio (sin `global`). Las funciones anónimas capturan las variables por valor, en el momento de la creación; `@nombre` crea un handle.',
        null,
        'Las funciones que reciben otra función (`ode45`, `fzero`, `fsolve`, `integral`, `fminsearch`, `fminbnd`) aceptan handles y funciones anónimas.',
      ],
    },
    'tut-debug': {
      title: 'Depuración y secciones',
      blocks: [
        'Haga clic en el margen izquierdo del editor (o use **F12** en la línea del cursor) para poner un *punto de interrupción* (breakpoint). Con **Run**, la ejecución se detiene antes de la línea marcada y abre el panel Depuración: la **pila de llamadas** (haga clic en un marco para ver las variables y la línea de la llamada) y las **variables del marco**. Un punto de interrupción en una línea sin instrucción vale en la siguiente línea ejecutable, y después de la última instrucción queda sin efecto (marcador apagado). Los puntos de interrupción acompañan las ediciones y pueden añadirse durante la pausa. **Fast Run** ignora los puntos de interrupción.',
        'Con la ejecución detenida: **F5** continúa, **F10** (Step Over) ejecuta la siguiente instrucción sin entrar en las funciones, **F11** (Step Into) entra en la función llamada y **Shift+F11** (Step Out) sale de ella; **Pausar** interrumpe una ejecución en curso y **Stop** (Shift+F5) la termina. Cada instrucción es un paso: `a = 1; b = 2` en la misma línea tiene dos.',
        'Una línea que empieza con `%%` abre una **sección** (el título viene después). El editor traza una divisoria y resalta levemente la sección del cursor. **Run Section** ejecuta solo ella, en el workspace actual, con las funciones del archivo disponibles; **Run Selection** hace lo mismo con el texto seleccionado. Pruebe poner un punto de interrupción en la línea `fprintf` de la segunda sección, ejecutar con Run y luego ejecutar solo la primera sección.',
        null,
        'Cuando ocurre un error dentro de funciones, la consola muestra la **pila**: cada marco es un enlace que lleva a la línea correspondiente. En el celular la depuración queda en la pestaña Depuración, que aparece al detenerse.',
      ],
    },
    'tut-complex': {
      title: 'Números complejos',
      blocks: [
        'Use `3 + 4i` (o `j`). Funciones como `abs`, `angle`, `real`, `imag` y `conj` trabajan con complejos; `sqrt` de un real negativo es un error, y el complejo se pide por su nombre (`complexsqrt`) o mediante una entrada compleja.',
        null,
      ],
    },
    'tut-control': {
      title: 'Sistemas de control',
      blocks: [
        'Cree sistemas con `tf`, `zpk` y `ss`, combínelos con `*`, `+`, `series`, `parallel` y `feedback`, y analícelos con `pole`, `zero`, `damp`, `step`, `bode`, `margin` y `stepinfo`. Con salidas (`[y, t] = step(G)`) devuelven los vectores; sin salidas (`step(G)`, `bode(G)`) dibujan en el panel Figuras.',
        null, null, null, null,
      ],
    },
    'tut-graphics': {
      title: 'Gráficos',
      blocks: [
        'Los gráficos aparecen en el panel Figuras, una pestaña por figura, con barra de herramientas (zoom, desplazamiento, ajuste de escala, exportar PNG) y *datatips*: pase el mouse para ver los valores y haga clic en un punto para fijar el valor (otro clic o Esc lo quita). Script Studio no tiene sintaxis de comando: escriba `hold(\'on\')`, `grid(\'on\')` y `close(\'all\')`, nunca `hold on`. No se imprime nada en la consola; el código siguiente solo calcula y dibuja.',
        null,
        null,
        'También hay `histogram` (con `Normalization` y `BinWidth`), `errorbar`, `polarplot`, `yyaxis` (eje y derecho), `fill` y `contour`/`contourf`. No hay gráficos 3-D (`surf`, `mesh`, `plot3`): el Plotly 3-D exige WebGL, incompatible con la política de seguridad de la página.',
        null,
      ],
    },
    'tut-ode': {
      title: 'EDO, raíces e integrales',
      blocks: [
        '`ode45` y `ode23` resuelven y\' = f(t, y) con paso adaptativo; `y` tiene una fila por instante. `fzero` encuentra raíces escalares, `fsolve` resuelve sistemas no lineales, `integral` calcula integrales definidas, `fminsearch` minimiza sin derivadas y `fminbnd` encuentra el mínimo en un intervalo.',
        null,
        null,
      ],
    },
    'tut-text': {
      title: 'Texto y salida con formato',
      blocks: [
        '`sprintf` devuelve texto con formato y `fprintf` lo escribe en la consola; el formato se recicla sobre los elementos de los vectores. `num2str` y `mat2str` convierten números; `strcat`, `upper`, `strrep` y otras manipulan texto. `"..."` y `\'...\'` son equivalentes.',
        null,
      ],
    },
  },
};
