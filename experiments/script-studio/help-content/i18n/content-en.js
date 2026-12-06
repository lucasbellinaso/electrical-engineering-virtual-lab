// Tradução automática (inglês), NÃO revisada por pessoa, de "A linguagem" e dos tutoriais da ajuda. Mapas por id de
// seção e de tópico; cada tópico traz o título e uma lista alinhada aos blocos do original (language.js, tutorials.js):
// `p` → texto, `ul` → lista de textos, `table` → {head, rows}, `code` → null (o código dos exemplos não muda).
// Os trechos entre crases (`código`) são idênticos aos do original; o teste tests/script-help-i18n.test.mjs confere.

export const LANGUAGE_EN = {
  title: 'The language',
  topics: {
    'lang-overview': {
      title: 'Overview',
      blocks: [
        'The Script Studio language starts from MATLAB/Octave, but makes deliberate changes so that a script can be translated to JavaScript and run with good performance in the browser. Where there is a conflict, the principles below apply, in this order.',
        [
          '**Identical results in both modes.** `Run` (debugging) and `Fast Run` give the same values; only the display, the debugging, the speed and the moment an error appears change.',
          '**Types known before execution.** The result type of a function depends only on the types of the arguments, never on the values.',
          '**Defaults for the most common use.** Real numbers, `double`, 2-D matrices.',
          '**The exception is explicit.** The less common case is requested by name: `complexsqrt`, `complexlog`, `complexpower`, `varsize`, the `complex` declaration.',
          '**Declarations are optional.** A script without declarations works.',
          '**An error instead of a silent result.** When an operation cannot produce the expected type, the result is an error with the line and the suggested fix, not a `NaN`.',
          '**MATLAB compatibility is a preference, not an obligation.** Each divergence is documented and the error message points to the correct form.',
          '**No syntactic ambiguity.** Command syntax (`hold on`) follows the MATLAB rule and only applies to a name that is not yet a variable.',
        ],
        'The section "Differences from Octave and MATLAB" gathers what changes in practice; each example in it is run by the project tests.',
      ],
    },
    'lang-modes': {
      title: 'Run, Fast Run, Command Window and workspace',
      blocks: [
        [
          '**Run** executes statement by statement, shows the current line and displays the value of every assignment without `;`. The workspace is kept between runs.',
          '**Fast Run** executes the whole script without instrumentation, in a new Worker: the workspace starts empty on every run and there is no implicit display. Only `disp`, `print`, `fprintf` and errors write to the console.',
          '**Command Window** executes one line at a time in the Run session, with the same workspace as the last Run.',
          '**Workspace:** the panel shows only the variables that were displayed (assignment without `;`) or passed as a plain argument of `disp`/`print`. The others still exist in the session (the command line and `who` see them); `;` also keeps the panel from filling up with helper variables.',
          '**`ans`:** an expression without assignment stores its result in `ans`. A variable on its own (`x`) is displayed with its own name and does not change `ans`.',
        ],
        'Environment commands can be written as in MATLAB (command syntax: `format long`, `clear x y`, `clc`, `close all`, `hold on`) or as functions (`format("long")`, `clear("x")`, `clc()`, `who()`). See the rule in "Differences from Octave and MATLAB".',
        null,
        '`help name` (and `help` alone) is an exception that only exists in the Command Window of the page (handled before the translator). Inside a script `help` does not exist: `help sin` (read as command syntax, `help(\'sin\')`) and `help("sin")` give an undefined function; use this page.',
      ],
    },
    'lang-project-files': {"title":"Project files","blocks":["Open a folder. Scripts and functions with extension `.m`, `.evls` or `.evlm` are searched in that folder and all its subfolders, even when collapsed. Run a script by its name without the extension in the Command Window or another script. It uses the caller workspace; functions have their own scope.","The main function name must match the filename. Helper functions in a file are private. The `return` command in an external script returns to its caller.","Do not use existing function names for variables or executable files. Duplicate or reserved filenames are highlighted in yellow with an explanation and cannot be opened or executed. Rename them to resolve the conflict. Data files are unaffected.","Debugging identifies the source file and line. Breakpoints belong to individual files. `parfor` accepts external numerical functions within its supported subset; external scripts with linked control flow inside parallel functions are not supported."]},
    'lang-diff': {
      title: 'Differences from Octave and MATLAB',
      blocks: [
        'The table summarizes the documented, implemented differences. When the behavior changes in an example, the text shows the real error that Script Studio produces.',
        {
          head: ['Subject', 'Script Studio', 'MATLAB / Octave'],
          rows: [
            ['`sqrt`, `log`, `log10`, `log2`, `asin`, `acos`, `acosh`, `atanh` of a real outside the domain', 'Domain error, with the suggested complex function (`complexsqrt`, `complexlog`...)', 'Complex result'],
            ['`^` with a negative real base and a non-integer exponent', 'Error; use `complexpower`', 'Complex result'],
            ['Complex with zero imaginary part', 'Stays complex (the display omits `+0i`); use `real(...)`', 'May go back to real'],
            ['`roots`, `eig`, `pole`, `zero`', 'Always complex', 'Real when possible'],
            ['Command syntax (`hold on`, `format long`, `clear a b`)', 'Accepted, as in MATLAB: a name followed by a space and text, when the name is not a variable at that point. Arguments are text (`disp hello`); `a - 1` is an expression, `a -1` (with `a` unknown) is a command and warns', 'Accepted'],
            ['Octave-only syntax (`#`, `!=`, `!`, `+=`, `x++`, `endif`, `printf`)', 'Error with the correct form; the rest of the script is still analyzed', 'Accepted in Octave'],
            ['`"texto"` and `\'texto\'`', 'Both are `char` (there is no `string` type)', 'In MATLAB, `"..."` is `string`'],
            ['Variable names', 'Accept Greek letters (`ω`, `Δt`, `θ_1`); `π` is a predefined constant and cannot be reassigned', 'ASCII only'],
            ['Dimensions', '2-D only', 'N-D'],
            ['Cells, structs, `try`/`catch`, `global`', 'Outside v1 (`try`/`catch` is planned for v2)', 'Supported'],
            ['`persistent x = 0, y` (synonym: `static`)', 'Functions only; the initializer runs on the first call; without it the variable is `[]`; state lives in the execution (reset by a new run or `clear`); not combinable with a type keyword', 'Supported'],
            ['Types `int8`...`uint64`, `single`', 'Do not exist; `int` is a `double` with an integer value (declaration)', 'Supported'],
            ['Declarations `int`, `real`, `complex`, `bool`, `char`, `sys` and `varsize`', 'Optional; violating the declaration is always an error', 'Do not exist'],
            ['`print`', 'Writes to the console, like `disp`', 'Exports figures'],
            ['`disp` with several arguments', 'Extension: scalars and texts on the same line', 'One argument'],
            ['`rand`, `randn`, `randi`', 'Own generator (does not match MATLAB\'s); each Run and Fast Run restarts at seed 0', 'Another generator'],
            ['Graphics', '`plot`, `subplot`, `hold`, `legend`... draw in the Figures panel (Plotly). `hold on` and `hold(\'on\')` both work; no handles (`h = plot(...)` is an error)', 'Supported, with handles and commands'],
          ],
        },
        null, null, null, null, null, null, null, null, null, null, null,
      ],
    },
    'lang-types': {
      title: 'Types and declarations',
      blocks: [
        'Every variable is real by default. The type comes from three components: class (`double`, `logical`, `char`, `sys`, function), complexity (real or complex) and shape (scalar, vector, matrix). Complex only appears when something introduces it: an imaginary literal (`3i`), the `complex` declaration or a function that returns complex.',
        'Declarations are optional and apply at the start of the statement, before the first use: `int`, `real`, `complex`, `bool`, `char` and `sys`. A declared variable has a fixed size (that of the initialization); `varsize` lets the size change. Violating the declaration (class or size) is an error, with the line.',
        null, null, null,
        '`int` is a restriction on a `double`, not a class: `class(x)` of an `int` variable is still `\'double\'` (as in MATLAB and Octave, which have no `int` type). The variable accepts only integer values with magnitude up to 2^53 - 1 (9007199254740991); NaN, Inf, fractions and larger values raise an error, in both modes. 2^53 is also rejected: at 2^53, 2^53 + 1 equals 2^53, and a counter would stall without warning. `int` variables are displayed as integers (no scientific notation) in `x`, in `disp(x)`/`print(x)` and in the Workspace, which shows `int` in the type column. To divide integers, use `idivide(a, b, opt)`.',
        'The words `int`, `real`, `complex`, `bool`, `char` and `sys` are only declarations when followed by a name; `real(z)` and `char(65)` are still function calls.',
      ],
    },
    'lang-files': {
      title: 'Files and extensions',
      blocks: [
        'Project decision: scripts in `.evls` and models in `.evlm` (from Engineering Virtual Laboratory); `.m` files are also opened and run, and saving as `.m` is an export. The current experimental page still has only a simple editor, with no opening or saving of files.',
        'Comments start with `%`; blocks use `%{ ... %}` and sections `%%`. Line continuation is `...` at the end of the line. User functions go at the end of the script, after all the code, each one terminated by `end`.',
      ],
    },
  },
};

export const TUTORIALS_EN = {
  title: 'Tutorials',
  topics: {
    'tut-start': {
      title: 'First steps',
      blocks: [
        'Write the script in the editor and use **Run** (Ctrl+Enter or F5) to execute it. **Run Section** (Ctrl+Shift+Enter) executes only the section at the cursor and **Run Selection** (F9) only the selected text; debugging (breakpoints, steps) is in *Debugging and sections*. An assignment without `;` shows the value in the console and publishes the variable in the Workspace panel; with `;` the value is computed silently. The `>>` line of the Command Window executes one command at a time in the same session.',
        null,
        'An expression without assignment stores its result in `ans`. The display format changes with `format("long")` or with the Format list of the Command Window.',
        null,
        '**Fast Run** runs the same script without implicit display and with an empty workspace; use `disp`, `print` or `fprintf` to write what matters.',
        null,
      ],
    },
    'tut-matrices': {
      title: 'Vectors, matrices and indexing',
      blocks: [
        'A space or comma separates columns; `;` separates rows. Indexing starts at 1 and accepts `end`, `:` and logical indices. `a:step:b` creates a sequence.',
        null,
        'Assigning outside the size grows the matrix (variable without a declaration); `[]` removes rows or columns. Functions such as `size`, `numel`, `zeros`, `ones`, `eye` and `linspace` create and describe matrices.',
        null,
      ],
    },
    'tut-operators': {
      title: 'Operators and element-wise operations',
      blocks: [
        '`*`, `/` and `^` are matrix operations; with a dot (`.*`, `./`, `.^`) they act element by element. Compatible dimensions are expanded automatically (broadcasting), as in MATLAB R2016b and Octave. `\\` solves linear systems and `\'` transposes.',
        null,
        'Comparisons and logical operators (`==`, `~=`, `<`, `&`, `|`, `~`, `&&`, `||`) return logical values, which can be used as indices.',
        null,
      ],
    },
    'tut-flow': {
      title: 'Flow control',
      blocks: [
        '`if`/`elseif`/`else`, `for`, `while`, `switch`, `break`, `continue` and `return` are available. `try`/`catch` is not supported in this version. Experimental `parfor` supports numerical local functions with sequential loops and conditionals, and accepts only independent numerical iterations, with preallocated scalar/row/column slices y(i), Y(:,i), Y(i,:) and multiple assignments and no reductions, figures or files inside the body. It uses two Workers by default; `parfor (i=1:n, workers=4)` selects the count per loop (integer from 1 to 32). The form `parfor (i=1:n, 4)` is also accepted.',
        null,
        null,
      ],
    },
    'tut-functions': {
      title: 'Functions, handles and anonymous functions',
      blocks: [
        'User functions go at the end of the script, after all the code, with `end`. There are `nargin` and `nargout`, several return values and their own scope (no `global`). Anonymous functions capture variables by value, at the moment of creation; `@name` creates a handle.',
        null,
        'Functions that receive another function (`ode45`, `fzero`, `fsolve`, `integral`, `fminsearch`, `fminbnd`) accept handles and anonymous functions.',
      ],
    },
    'tut-debug': {
      title: 'Debugging and sections',
      blocks: [
        'Click the left margin of the editor (or use **F12** on the cursor line) to set a *breakpoint*. With **Run**, execution stops before the marked line and opens the Debug panel: the **call stack** (click a frame to see the variables and the line of the call) and the **frame variables**. A breakpoint on a line without a statement applies to the next executable line, and after the last statement it has no effect (faded marker). Breakpoints follow edits and can be added during the pause. **Fast Run** ignores breakpoints.',
        'With execution stopped: **F5** continues, **F10** (Step Over) executes the next statement without entering functions, **F11** (Step Into) enters the called function and **Shift+F11** (Step Out) leaves it; **Pause** interrupts a running execution and **Stop** (Shift+F5) ends it. Each statement is one step: `a = 1; b = 2` on the same line has two.',
        'A line that starts with `%%` opens a **section** (the title comes after it). The editor draws a divider and lightly highlights the section at the cursor. **Run Section** executes only it, in the current workspace, with the functions of the file available; **Run Selection** does the same with the selected text. Try setting a breakpoint on the `fprintf` line of the second section, running with Run and then running only the first section.',
        null,
        'When an error happens inside functions, the console shows the **stack**: each frame is a link that goes to the corresponding line. On a phone, debugging is in the Debug tab, which appears when execution stops.',
      ],
    },
    'tut-complex': {
      title: 'Complex numbers',
      blocks: [
        'Use `3 + 4i` (or `j`). Functions such as `abs`, `angle`, `real`, `imag` and `conj` work with complex numbers; `sqrt` of a negative real is an error, and the complex result is requested by name (`complexsqrt`) or through a complex input.',
        null,
      ],
    },
    'tut-control': {
      title: 'Control systems',
      blocks: [
        'Create systems with `tf`, `zpk` and `ss`, combine them with `*`, `+`, `series`, `parallel` and `feedback`, and analyze them with `pole`, `zero`, `damp`, `step`, `bode`, `margin` and `stepinfo`. With outputs (`[y, t] = step(G)`) they return the vectors; without outputs (`step(G)`, `bode(G)`) they draw in the Figures panel.',
        null, null, null, null,
      ],
    },
    'tut-graphics': {
      title: 'Plots',
      blocks: [
        'Plots appear in the Figures panel, one tab per figure, with a toolbar (zoom, pan, fit scale, export PNG) and *datatips*: hover to see the values and click a point to pin the value (click again or Esc removes it). Script Studio has no command syntax: write `hold(\'on\')`, `grid(\'on\')` and `close(\'all\')`, never `hold on`. Nothing is printed to the console; the code below only computes and draws.',
        null,
        null,
        "There are also `histogram` (with `Normalization` and `BinWidth`), `errorbar`, `polarplot`, `yyaxis` (right y axis), `fill` and `contour`/`contourf`. There are no 3-D plots (`surf`, `mesh`, `plot3`): 3-D Plotly needs WebGL, which is incompatible with the page's security policy.",
        null,
      ],
    },
    'tut-ode': {
      title: 'ODEs, roots and integrals',
      blocks: [
        '`ode45` and `ode23` solve y\' = f(t, y) with an adaptive step; `y` has one row per instant. `fzero` finds scalar roots, `fsolve` solves nonlinear systems, `integral` computes definite integrals, `fminsearch` minimizes without derivatives and `fminbnd` finds the minimum on an interval.',
        null,
        null,
      ],
    },
    'tut-text': {
      title: 'Text and formatted output',
      blocks: [
        '`sprintf` returns formatted text and `fprintf` writes it to the console; the format is recycled over the elements of vectors. `num2str` and `mat2str` convert numbers; `strcat`, `upper`, `strrep` and others handle text. `"..."` and `\'...\'` are equivalent.',
        null,
      ],
    },
  },
};
