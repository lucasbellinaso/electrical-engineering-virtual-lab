// Conteúdo da seção "A linguagem" da ajuda do Script Studio (pt-BR; en e es em help-content/i18n, tradução automática não revisada).
// Dados puros, fora do HTML. Fontes: docs/SCRIPT-STUDIO.md (1, 1.1, 6.1, 8, 9, 12), SCRIPT-GRAMMAR.md, SCRIPT-EXECUTION.md.
// Blocos: {k:'p', t}, {k:'ul', items}, {k:'table', head, rows}, {k:'code', id, code, error?}.
//  - `t` e as células aceitam `código` entre crases (vira <code>).
//  - Todo bloco `code` é executado por tests/script-help-content.test.mjs; a saída mostrada na página vem de
//    help-content/outputs.json, gerada por scripts/build-help-outputs.mjs com o tradutor e o runtime reais
//    (modo de depuração, como no botão Run). `error: 'código'` marca um exemplo que PARA com esse erro.

export const LANGUAGE = {
  id: 'sec-language',
  title: 'A linguagem',
  topics: [
    {
      id: 'lang-overview',
      title: 'Visão geral',
      blocks: [
        { k: 'p', t: 'A linguagem do Script Studio parte do MATLAB/Octave, mas faz modificações deliberadas para que o script possa ser traduzido para JavaScript e executado com bom desempenho no navegador. Onde há conflito, valem os princípios abaixo, nesta ordem.' },
        { k: 'ul', items: [
          '**Resultados idênticos nos dois modos.** `Run` (depuração) e `Fast Run` dão os mesmos valores; só mudam a exibição, a depuração, a velocidade e o momento em que um erro aparece.',
          '**Tipos conhecidos antes da execução.** O tipo do resultado de uma função depende só dos tipos dos argumentos, nunca dos valores.',
          '**Padrões pelo uso mais comum.** Números reais, `double`, matrizes 2-D.',
          '**A exceção é explícita.** O caso menos comum é pedido pelo nome: `complexsqrt`, `complexlog`, `complexpower`, `varsize`, a declaração `complex`.',
          '**Declarações são opcionais.** Um script sem declarações funciona.',
          '**Erro em vez de resultado silencioso.** Quando uma operação não pode produzir o tipo esperado, o resultado é um erro com a linha e a correção sugerida, não um `NaN`.',
          '**Compatibilidade com o MATLAB é preferência, não obrigação.** Cada divergência fica documentada e a mensagem de erro indica a forma correta.',
          '**Sem ambiguidade sintática.** A sintaxe de comando (`hold on`) segue a regra do MATLAB e só vale para um nome que ainda não é variável.',
        ] },
        { k: 'p', t: 'A seção "Diferenças em relação ao Octave e ao MATLAB" reúne o que muda na prática; cada exemplo dela é executado nos testes do projeto.' },
      ],
    },
    {
      id: 'lang-modes',
      title: 'Run, Fast Run, Command Window e workspace',
      blocks: [
        { k: 'ul', items: [
          '**Run** executa instrução por instrução, mostra a linha atual e exibe o valor de toda atribuição sem `;`. O workspace é mantido entre execuções.',
          '**Fast Run** executa o script inteiro sem instrumentação, num Worker novo: o workspace começa vazio a cada execução e não há exibição implícita. Só `disp`, `print`, `fprintf` e erros escrevem no console.',
          '**Command Window** executa uma linha por vez na sessão do Run, com o mesmo workspace do último Run.',
          '**Workspace:** o painel mostra só as variáveis exibidas (atribuição sem `;`) ou passadas como argumento puro de `disp`/`print`. As demais continuam existindo na sessão (a linha de comando e `who` as enxergam); o `;` serve também para não encher o painel com variáveis auxiliares.',
          '**`ans`:** uma expressão sem atribuição guarda o resultado em `ans`. Uma variável sozinha (`x`) é exibida com o próprio nome e não altera `ans`.',
        ] },
        { k: 'p', t: 'Os comandos de ambiente podem ser escritos como no MATLAB (sintaxe de comando: `format long`, `clear x y`, `clc`, `close all`, `hold on`) ou como função (`format("long")`, `clear("x")`, `clc()`, `who()`). Veja a regra em "Diferenças em relação ao Octave e ao MATLAB".' },
        { k: 'code', id: 'lang-modes-1', mode: 'debug', code: "x = 5\ny = x * 2;\ny\nx + y\nans" },
        { k: 'p', t: '`help nome` (e `help` sozinho) é uma exceção que só existe na Command Window da página (tratada antes do tradutor). Dentro de um script `help` não existe: `help sin` (lido como sintaxe de comando, `help(\'sin\')`) e `help("sin")` dão função não definida; use esta página.' },
      ],
    },
    {id:'lang-project-files',title:"Arquivos do projeto",blocks:[{"k":"p","t":"Abra uma pasta. Scripts e funções com extensão `.m`, `.evls` ou `.evlm` são procurados nessa pasta e em todas as subpastas, mesmo recolhidas. Execute um script pelo nome sem extensão na Command Window ou dentro de outro script. Ele usa o workspace do chamador; funções têm escopo próprio."},{"k":"p","t":"O nome da função principal deve coincidir com o nome do arquivo. Funções auxiliares de um arquivo são privadas. O comando `return` de um script externo retorna ao chamador."},{"k":"p","t":"Não use nomes de funções existentes para variáveis ou arquivos executáveis. Arquivos com nomes duplicados ou reservados aparecem em amarelo, com explicação, e não podem ser abertos nem executados. Renomeie-os para resolver o conflito. Arquivos de dados não são afetados."},{"k":"p","t":"A depuração indica arquivo e linha de origem. Os breakpoints pertencem a cada arquivo. O `parfor` aceita funções externas numéricas dentro do subconjunto permitido; scripts externos com controle de fluxo vinculado dentro de funções paralelas não são suportados."}]},
    {
      id: 'lang-diff',
      title: 'Diferenças em relação ao Octave e ao MATLAB',
      blocks: [
        { k: 'p', t: 'A tabela resume as diferenças documentadas e implementadas. Quando o comportamento muda de um exemplo, o texto mostra o erro real que o Script Studio produz.' },
        { k: 'table', head: ['Assunto', 'Script Studio', 'MATLAB / Octave'], rows: [
          ['`sqrt`, `log`, `log10`, `log2`, `asin`, `acos`, `acosh`, `atanh` de real fora do domínio', 'Erro de domínio, com a função complexa sugerida (`complexsqrt`, `complexlog`...)', 'Resultado complexo'],
          ['`^` com base real negativa e expoente não inteiro', 'Erro; use `complexpower`', 'Resultado complexo'],
          ['Complexo com parte imaginária nula', 'Continua complexo (a exibição omite `+0i`); use `real(...)`', 'Pode voltar a real'],
          ['`roots`, `eig`, `pole`, `zero`', 'Sempre complexos', 'Reais quando possível'],
          ['Sintaxe de comando (`hold on`, `format long`, `clear a b`)', 'Aceita, como no MATLAB: nome seguido de espaço e texto, quando o nome não é variável naquele ponto. Argumentos são texto (`disp hello`); `a - 1` é expressão, `a -1` (com `a` desconhecido) é comando e avisa', 'Aceita'],
          ['Sintaxe só do Octave (`#`, `!=`, `!`, `+=`, `x++`, `endif`, `printf`)', 'Erro com a forma correta; o resto do script continua sendo analisado', 'Aceita no Octave'],
          ['`"texto"` e `\'texto\'`', 'Os dois são `char` (não existe o tipo `string`)', 'No MATLAB, `"..."` é `string`'],
          ['Nomes de variáveis', 'Aceitam letras gregas (`ω`, `Δt`, `θ_1`); `π` é constante pré-definida e não pode ser reatribuída', 'Só ASCII'],
          ['Dimensões', 'Só 2-D', 'N-D'],
          ['Células, structs, `try`/`catch`, `global`', 'Fora da v1 (`try`/`catch` está previsto para a v2)', 'Suportados'],
          ['`persistent x = 0, y` (sinônimo: `static`)', 'Só em funções; o inicializador roda na primeira chamada; sem ele a variável é `[]`; o estado vive na execução (nova execução ou `clear` zera); não combina com palavra-chave de tipo', 'Suportado'],
          ['Tipos `int8`...`uint64`, `single`', 'Não existem; `int` é um `double` de valor inteiro (declaração)', 'Suportados'],
          ['Declarações `int`, `real`, `complex`, `bool`, `char`, `sys` e `varsize`', 'Opcionais; violar a declaração é sempre erro', 'Não existem'],
          ['`print`', 'Escreve no console, como `disp`', 'Exporta figuras'],
          ['`disp` com vários argumentos', 'Extensão: escalares e textos na mesma linha', 'Um argumento'],
          ['`rand`, `randn`, `randi`', 'Gerador próprio (não coincide com o do MATLAB); cada Run e Fast Run recomeça na semente 0', 'Outro gerador'],
          ['Gráficos', '`plot`, `subplot`, `hold`, `legend`... desenham no painel Figuras (Plotly). `hold on` e `hold(\'on\')` valem; sem handles (`h = plot(...)` é erro)', 'Suportados, com handles e comandos'],
        ] },
        { k: 'code', id: 'lang-diff-sqrt', code: 'x = -4;\nb = complexsqrt(x)\nc = sqrt(complex(x))\na = sqrt(x)', error: 'domainError' },
        { k: 'code', id: 'lang-diff-power', code: 'e = complexpower(-8, 1/3)\nd = (-8)^(1/3)', error: 'domainError' },
        { k: 'code', id: 'lang-diff-command', mode: 'debug', code: 'format long\nx = pi\nformat short\nx\ndisp hello world' },
        { k: 'code', id: 'lang-diff-command-amb', code: 'a -1', error: 'undefinedFunction' },
        { k: 'code', id: 'lang-diff-octave', code: 'x = 1;\nx += 1', error: 'octaveCompoundAssign' },
        { k: 'code', id: 'lang-diff-try', code: 'try\n  x = 1;\ncatch\nend', error: 'unsupportedKeyword' },
        { k: 'code', id: 'lang-diff-text', mode: 'debug', code: "a = 'RLC';\nb = \"RLC\";\nisequal(a, b)\nclass(b)" },
        { k: 'code', id: 'lang-diff-greek', mode: 'debug', code: 'ω = 2*pi*60\nΔt = 1e-3\nθ_1 = pi/6\n2*π' },
        { k: 'code', id: 'lang-diff-pi', code: 'π = 3', error: 'constantAssignment' },
        { k: 'code', id: 'lang-diff-dims', code: 'A = zeros(2, 2, 2)', error: 'tooManyDims' },
        { k: 'code', id: 'lang-diff-plot', code: 'h = plot(1:3)', error: 'noOutput' },
      ],
    },
    {
      id: 'lang-types',
      title: 'Tipos e declarações',
      blocks: [
        { k: 'p', t: 'Toda variável é real por padrão. O tipo vem de três componentes: classe (`double`, `logical`, `char`, `sys`, função), complexidade (real ou complexo) e forma (escalar, vetor, matriz). Complexo só aparece quando algo o introduz: um literal imaginário (`3i`), a declaração `complex` ou uma função que devolve complexo.' },
        { k: 'p', t: 'As declarações são opcionais e valem no início da instrução, antes do primeiro uso: `int`, `real`, `complex`, `bool`, `char` e `sys`. Uma variável declarada tem tamanho fixo (o da inicialização); `varsize` permite que o tamanho mude. Violar a declaração (classe ou tamanho) é erro, com a linha.' },
        { k: 'code', id: 'lang-types-1', mode: 'debug', code: 'real x = [1 2 3]\nbool ok = true\nchar nome = \'RLC\'\ncomplex z = 3 + 4i\nvarsize real v = [1 2 3];\nv = [v 4 5]' },
        { k: 'code', id: 'lang-types-2', code: 'real x = [1 2 3];\nx = [1 2 3 4]', error: 'declSize' },
        { k: 'code', id: 'lang-types-3', code: 'int n = 3;\nn = 2.5', error: 'declClass' },
        { k: 'p', t: '`int` é uma restrição sobre um `double`, não uma classe: `class(x)` de uma variável `int` continua `\'double\'` (como no MATLAB e no Octave, onde não existe tipo `int`). A variável aceita só valores inteiros com módulo até 2^53 - 1 (9007199254740991); NaN, Inf, frações e valores maiores dão erro, nos dois modos. 2^53 também é rejeitado: nele 2^53 + 1 é igual a 2^53, e um contador pararia sem aviso. Variáveis `int` aparecem como inteiros (sem notação científica) em `x`, em `disp(x)`/`print(x)` e no Workspace, que mostra `int` na coluna de tipo. Para dividir inteiros, use `idivide(a, b, opt)`.' },
        { k: 'p', t: 'As palavras `int`, `real`, `complex`, `bool`, `char` e `sys` só são declaração quando seguidas de um nome; `real(z)` e `char(65)` continuam sendo chamadas de função.' },
      ],
    },
    {
      id: 'lang-files',
      title: 'Arquivos e extensões',
      blocks: [
        { k: 'p', t: 'Decisão do projeto: scripts em `.evls` e modelos em `.evlm` (de Engineering Virtual Laboratory); arquivos `.m` também são abertos e executados, e salvar como `.m` é exportação. A página experimental atual ainda tem só um editor simples, sem abrir nem salvar arquivos.' },
        { k: 'p', t: 'Comentários começam em `%`; blocos usam `%{ ... %}` e seções `%%`. A continuação de linha é `...` no fim da linha. Funções do usuário ficam no fim do script, depois de todo o código, cada uma terminada por `end`.' },
      ],
    },
  ],
};
