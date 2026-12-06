// Tutoriais da ajuda do Script Studio (pt-BR; en e es em help-content/i18n, tradução automática não revisada). Dados puros, fora do HTML.
// Mesmos blocos de language.js. Todo bloco `code` é executado pelos testes (modo de depuração e rápido) e a saída
// mostrada vem de help-content/outputs.json (gerada pelo runtime real; ver scripts/build-help-outputs.mjs).
// `mode: 'debug'` marca exemplos cuja saída depende da exibição implícita (atribuição sem `;`), que só o Run faz.

export const TUTORIALS = {
  id: 'sec-tutorials',
  title: 'Tutoriais',
  topics: [
    {
      id: 'tut-start',
      title: 'Primeiros passos',
      blocks: [
        { k: 'p', t: 'Escreva o script no editor e use **Run** (Ctrl+Enter ou F5) para executar. **Run Section** (Ctrl+Shift+Enter) executa só a seção do cursor e **Run Selection** (F9) só o texto selecionado; a depuração (breakpoints, passos) está em *Depuração e seções*. Uma atribuição sem `;` mostra o valor no console e publica a variável no painel Workspace; com `;` o valor é calculado em silêncio. A linha `>>` da Command Window executa um comando de cada vez na mesma sessão.' },
        { k: 'code', id: 'tut-start-1', mode: 'debug', code: 'tensao = 12\ncorrente = tensao / 4;\npotencia = tensao * corrente\ndisp(corrente)' },
        { k: 'p', t: 'Uma expressão sem atribuição guarda o resultado em `ans`. O formato de exibição muda com `format("long")` ou com a lista Formato da Command Window.' },
        { k: 'code', id: 'tut-start-2', mode: 'debug', code: "2 + 3\nans * 10\nformat(\"long\")\npi\nformat()\npi" },
        { k: 'p', t: '**Fast Run** roda o mesmo script sem exibição implícita e com o workspace vazio; use `disp`, `print` ou `fprintf` para escrever o que importa.' },
        { k: 'code', id: 'tut-start-3', code: "R = 4.7e3; C = 100e-9;\ntau = R * C;\nfprintf('tau = %g s\\n', tau);\nfprintf('fc = %.1f Hz\\n', 1/(2*pi*tau));" },
      ],
    },
    {
      id: 'tut-matrices',
      title: 'Vetores, matrizes e indexação',
      blocks: [
        { k: 'p', t: 'Espaço ou vírgula separa colunas; `;` separa linhas. A indexação começa em 1, aceita `end`, `:` e índices lógicos. `a:passo:b` cria uma sequência.' },
        { k: 'code', id: 'tut-matrices-1', mode: 'debug', code: 'A = [1 2 3; 4 5 6; 7 8 9];\nA(2, 3)\nA(end, :)\nA(:, 1)\'\nv = 1:2:9\nv(v > 4)' },
        { k: 'p', t: 'Atribuir fora do tamanho cresce a matriz (variável sem declaração); `[]` remove linhas ou colunas. Funções como `size`, `numel`, `zeros`, `ones`, `eye` e `linspace` criam e descrevem matrizes.' },
        { k: 'code', id: 'tut-matrices-2', mode: 'debug', code: 'M = eye(2);\nM(3, 3) = 9\nN = [1 2 3; 4 5 6];\nN(:, 2) = []\nsize(N)\nlinspace(0, 1, 5)' },
      ],
    },
    {
      id: 'tut-operators',
      title: 'Operadores e elemento a elemento',
      blocks: [
        { k: 'p', t: '`*`, `/` e `^` são operações de matriz; com ponto (`.*`, `./`, `.^`) atuam elemento a elemento. Dimensões compatíveis são expandidas automaticamente (broadcasting), como no MATLAB R2016b e no Octave. `\\` resolve sistemas lineares e `\'` transpõe.' },
        { k: 'code', id: 'tut-operators-1', mode: 'debug', code: 'x = [1 2 3];\ny = x .* [4 5 6]\nz = x * [4 5 6]\'\nw = x + [10; 20]\nA = [2 1; 1 3];\nsol = A \\ [3; 5]' },
        { k: 'p', t: 'Comparações e operadores lógicos (`==`, `~=`, `<`, `&`, `|`, `~`, `&&`, `||`) devolvem valores lógicos, que servem de índice.' },
        { k: 'code', id: 'tut-operators-2', mode: 'debug', code: 't = 0:0.25:1;\nv = t.^2\nacima = v > 0.1\nv(acima)' },
      ],
    },
    {
      id: 'tut-flow',
      title: 'Controle de fluxo',
      blocks: [
        { k: 'p', t: 'Estão disponíveis `if`/`elseif`/`else`, `for`, `while`, `switch`, `break`, `continue` e `return`. `try`/`catch` não é suportado nesta versão. O `parfor` experimental aceita chamadas a funções locais numéricas com laços sequenciais e condicionais, e somente iterações numéricas independentes, com saídas pré-alocadas y(i), Y(:,i), Y(i,:) e atribuições múltiplas e sem reduções, gráficos ou arquivos no corpo. Usa dois Workers por padrão; `parfor (i=1:n, workers=4)` escolhe a quantidade por laço (inteiro de 1 a 32). A forma `parfor (i=1:n, 4)` também é aceita.' },
        { k: 'code', id: 'tut-flow-1', code: "soma = 0;\nfor k = 1:5\n  if mod(k, 2) == 0\n    continue\n  end\n  soma = soma + k;\nend\nfprintf('soma dos ímpares: %d\\n', soma);\nn = 0;\nwhile n < 3\n  n = n + 1;\nend\nfprintf('n = %d\\n', n);" },
        { k: 'code', id: 'tut-flow-2', code: "tipo = 'c';\nswitch tipo\n  case 'a'\n    disp('A')\n  case {'b', 'c'}\n    disp('B ou C')\n  otherwise\n    disp('outro')\nend" },
      ],
    },
    {
      id: 'tut-functions',
      title: 'Funções, handles e funções anônimas',
      blocks: [
        { k: 'p', t: 'Funções do usuário ficam no fim do script, depois de todo o código, com `end`. Há `nargin` e `nargout`, vários retornos e escopo próprio (sem `global`). Funções anônimas capturam as variáveis por valor, no momento da criação; `@nome` cria um handle.' },
        { k: 'code', id: 'tut-functions-1', mode: 'debug', code: "areaDisco = disco(2)\n[s, p] = somaprod(3, 4)\nf = @(x) x.^2 + 1;\nf(3)\ng = @sin;\ng(pi/2)\na = 2;\nh = @(x) a*x;\na = 10;\nh(3)\n\nfunction r = disco(raio)\n  r = pi * raio^2;\nend\n\nfunction [s, p] = somaprod(a, b)\n  s = a + b;\n  if nargout > 1\n    p = a * b;\n  end\nend" },
        { k: 'p', t: 'Funções que recebem outra função (`ode45`, `fzero`, `fsolve`, `integral`, `fminsearch`, `fminbnd`) aceitam handles e funções anônimas.' },
      ],
    },
    {
      id: 'tut-debug',
      title: 'Depuração e seções',
      blocks: [
        { k: 'p', t: 'Clique na margem esquerda do editor (ou use **F12** na linha do cursor) para pôr um *breakpoint*. Com **Run**, a execução para antes da linha marcada e abre o painel Depuração: a **pilha de chamadas** (clique num quadro para ver as variáveis e a linha da chamada) e as **variáveis do quadro**. Um breakpoint numa linha sem instrução vale na próxima linha executável, e depois da última instrução fica sem efeito (marcador apagado). Os breakpoints acompanham as edições e podem ser acrescentados durante a pausa. O **Fast Run** ignora breakpoints.' },
        { k: 'p', t: 'Com a execução parada: **F5** continua, **F10** (Step Over) executa a próxima instrução sem entrar nas funções, **F11** (Step Into) entra na função chamada e **Shift+F11** (Step Out) sai dela; **Pausar** interrompe uma execução em andamento e **Stop** (Shift+F5) a encerra. Cada instrução é um passo: `a = 1; b = 2` na mesma linha tem dois.' },
        { k: 'p', t: 'Uma linha que começa com `%%` abre uma **seção** (o título vem depois). O editor traça uma divisória e destaca de leve a seção do cursor. **Run Section** executa só ela, no workspace atual, com as funções do arquivo disponíveis; **Run Selection** faz o mesmo com o texto selecionado. Experimente pôr um breakpoint na linha `fprintf` da segunda seção, executar com Run e depois rodar só a primeira seção.' },
        { k: 'code', id: 'tut-debug-1', code: "%% Constante de tempo\nR = 1e3; C = 1e-6;\ntau = R*C;\nfprintf('tau = %g s\\n', tau);\n\n%% Tensão após 3 constantes de tempo\nv = carga(5, 3*tau, tau);\nfprintf('v = %.3f V\\n', v);\n\nfunction y = carga(V0, t, tau)\n  y = V0*(1 - exp(-t/tau));\nend" },
        { k: 'p', t: 'Quando um erro acontece dentro de funções, o console mostra a **pilha**: cada quadro é um link que leva à linha correspondente. No celular a depuração fica na aba Depuração, que aparece ao parar.' },
      ],
    },
    {
      id: 'tut-complex',
      title: 'Números complexos',
      blocks: [
        { k: 'p', t: 'Use `3 + 4i` (ou `j`). Funções como `abs`, `angle`, `real`, `imag` e `conj` trabalham com complexos; `sqrt` de real negativo é erro, e o complexo é pedido pelo nome (`complexsqrt`) ou pela entrada complexa.' },
        { k: 'code', id: 'tut-complex-1', mode: 'debug', code: 'z = 3 + 4i\nabs(z)\nangle(z)\nconj(z)\nroots([1 2 5])\ncomplexsqrt(-4)\nsqrt(complex(-4))' },
      ],
    },
    {
      id: 'tut-control',
      title: 'Sistemas de controle',
      blocks: [
        { k: 'p', t: 'Crie sistemas com `tf`, `zpk` e `ss`, combine-os com `*`, `+`, `series`, `parallel` e `feedback`, e analise com `pole`, `zero`, `damp`, `step`, `bode`, `margin` e `stepinfo`. Com saídas (`[y, t] = step(G)`) elas devolvem os vetores; sem saídas (`step(G)`, `bode(G)`) desenham no painel Figuras.' },
        { k: 'code', id: 'tut-control-1', mode: 'debug', code: 'G = tf(10, [1 2 10])\npole(G)\n[wn, zeta, p] = damp(G);\nfprintf(\'wn = %.4f rad/s, zeta = %.4f\\n\', wn(1), zeta(1));' },
        { k: 'code', id: 'tut-control-2', code: "G = tf(10, [1 2 10]);\n[y, t] = step(G);\nfprintf('valor final: %.4f\\n', y(end));\nS = stepinfo(G);\nfprintf('sobressinal: %.1f %%\\n', S(5));" },
        { k: 'code', id: 'tut-control-3', mode: 'debug', code: 's = tf(\'s\');\nL = 5/(s^3 + 3*s^2 + 3*s + 1);\n[Gm, Pm, Wcg, Wcp] = margin(L)\nT = feedback(L, 1);\nisstable(T)' },
        { k: 'code', id: 'tut-control-4', code: "[mag, fase, w] = bode(tf(1, [1 1]), [0.1 1 10]);\ndisp([w mag fase])" },
      ],
    },
    {
      id: 'tut-graphics',
      title: 'Gráficos',
      blocks: [
        { k: 'p', t: 'Os gráficos aparecem no painel Figuras, uma aba por figura, com barra de ferramentas (zoom, pan, ajuste de escala, exportar PNG) e *datatips*: passe o mouse para ver os valores e clique num ponto para fixar o valor (clique de novo ou Esc remove). O Script Studio não tem sintaxe de comando: escreva `hold(\'on\')`, `grid(\'on\')` e `close(\'all\')`, nunca `hold on`. Nada é impresso no console, o código abaixo só calcula e desenha.' },
        { k: 'code', id: 'tut-graphics-1', code: "t = 0:0.01:1;\nsubplot(2, 1, 1);\nplot(t, sin(2*pi*5*t), '-b', 'LineWidth', 1.5);\nhold('on');\nplot(t, 0.5*sin(2*pi*10*t), '--r');\ntitle('Duas senoides'); ylabel('v (V)'); grid('on');\nlegend('5 Hz', '10 Hz');\nsubplot(2, 1, 2);\nstem(0:7, [1 3 2 5 4 6 5 7]);\nxlabel('n');\nfprintf('%d figura(s)\\n', gcf());" },
        { k: 'code', id: 'tut-graphics-2', code: "G = tf(10, [1 2 10]);\nfigure(2);\nbode(G);\nfigure(3);\nstep(G);\nfigure(4);\nnyquist(G);\nclose('all');\nfprintf('feito\\n');" },
        { k: 'p', t: 'Também há `histogram` (com `Normalization` e `BinWidth`), `errorbar`, `polarplot`, `yyaxis` (eixo y direito), `fill` e `contour`/`contourf`. Não há gráficos 3-D (`surf`, `mesh`, `plot3`): o Plotly 3-D exige WebGL, incompatível com a política de segurança da página.' },
        { k: 'code', id: 'tut-graphics-3', code: "x = [4.9 5.1 5.0 5.3 4.7 5.2 5.0 4.8 5.1 5.0 5.4 4.6];\nsubplot(1, 2, 1);\nhistogram(x, 5, 'Normalization', 'pdf');\ntitle('Medidas'); xlabel('R (kΩ)');\nsubplot(1, 2, 2);\nf = [1 2 5 10 20];\nerrorbar(f, [0.9 1.8 4.4 8.1 12.0], [0.1 0.2 0.3 0.5 0.8], 'o-');\nxlabel('f (kHz)'); ylabel('v (V)');\nfprintf('%d medidas\\n', numel(x));" },
      ],
    },
    {
      id: 'tut-ode',
      title: 'EDOs, raízes e integrais',
      blocks: [
        { k: 'p', t: '`ode45` e `ode23` resolvem y\' = f(t, y) com passo adaptativo; `y` tem uma linha por instante. `fzero` acha raízes escalares, `fsolve` resolve sistemas não lineares, `integral` calcula integrais definidas, `fminsearch` minimiza sem derivadas e `fminbnd` acha o mínimo num intervalo.' },
        { k: 'code', id: 'tut-ode-1', code: "[t, y] = ode45(@(t, y) -2*y, [0 1], 1);\nfprintf('%d pontos; y(1) = %.4f (exato: %.4f)\\n', numel(t), y(end), exp(-2));" },
        { k: 'code', id: 'tut-ode-2', code: "x = fzero(@(x) cos(x) - x, 0.5);\nq = integral(@(x) x.^2, 0, 1);\nfprintf('raiz: %.4f; integral: %.4f\\n', x, q);" },
      ],
    },
    {
      id: 'tut-text',
      title: 'Texto e saída formatada',
      blocks: [
        { k: 'p', t: '`sprintf` devolve texto formatado e `fprintf` o escreve no console; o formato é reciclado sobre os elementos dos vetores. `num2str` e `mat2str` convertem números; `strcat`, `upper`, `strrep` e outras manipulam texto. `"..."` e `\'...\'` são equivalentes.' },
        { k: 'code', id: 'tut-text-1', mode: 'debug', code: "s = sprintf('R = %5.2f ohm', 4.7)\nfprintf('%d, ', [1 2 3]);\nfprintf('\\n');\nnum2str(pi, 6)\nstrcat('V', 'out')\nstrrep('a-b-c', '-', '+')" },
      ],
    },
  ],
};
