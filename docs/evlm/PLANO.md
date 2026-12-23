# Plano de implementação da linguagem `.evlm`

Estado: **linguagem aprovada como candidata à versão 1.0** em 19/12/2026 ([README.md](README.md),
[PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md)); a implementação segue a ordem abaixo, uma PR de cada vez.

Em estudo, ainda sem aprovação: publicação e reprodução de pesquisas ([PESQUISA-REPRODUZIVEL.md](PESQUISA-REPRODUZIVEL.md)), que detalha as etapas 14, 15 e 17.

Cada PR é pequena, entra sozinha e deixa o FastSim funcionando. Todas rodam `npm test`; as que mexem na página também o teste no
Chromium. Nenhuma faz merge sozinha.

| # | PR | Escopo | Testes |
|---|---|---|---|
| 0 | Salvar e abrir `.evlm` (PR #483, já pronta) | Forma atual, com fios, desenhos e análise. Entra como está e é convertida na PR 6. | Já na PR. |
| 1 | Gramática formal | EBNF da linguagem 1.0 em `docs/evlm/GRAMATICA.md`: arquivo, seções, linhas `nome = tipo(argumentos)`, valores, listas, associações, cercas, `variants`/`case`, e a regra dos colchetes pelo contexto. | Os dois exemplos e todos os trechos de código do README são reconhecidos pela gramática (teste que extrai cada trecho). |
| 2 | Leitor e árvore sintática | `assets/js/evlm/parser.js`: texto → árvore com posição (linha e coluna) de cada nó; chamadas em várias linhas, vírgula final, comentários entre argumentos; erros de sintaxe com código E113 e mensagem que diz o que escrever (`#` → use %, `True` → use true, `10k` → use 10e3). Só lê; nada muda na página. | Gramática linha a linha; chamadas em várias linhas; cada mensagem de erro; os exemplos lidos sem erro. |
| 2b | Extensões reservadas da gramática | `for` estrutural com `S(k) =` e redes `sw(k)`; `structural=true`; `bus(...)` e `type=` aceitos; seções `equations`, `events`, `initial`, `statemachine`, `domain` lidas como texto com E114. | Exemplos novos (buck interleaved, barramento, supervisor) lidos; E114 com a linha certa; o resto do modelo lido normalmente. |
| 3 | Formatador automático | Árvore → texto na forma recomendada: recuo, uma porta por linha, quebra das chamadas longas, ordem das seções, comentários preservados. Mesma entrada, mesma saída. | Formatar duas vezes dá o mesmo texto; formatar não muda a árvore; os exemplos já estão formatados. |
| 4 | Catálogo único de componentes | [`catalog.json`](catalog.json) gerado das definições do editor por `scripts/build-evlm-catalog.mjs`: pinos com tipo, parâmetros com tipo, unidade e limites, opções fixas, condição `when`, nomes nas três línguas e quais parâmetros mudam os pinos (`portsFrom`); consultas e o nome mais parecido em `assets/js/evlm/catalog.js`. A janela de parâmetros passa a lê-lo na PR 7; a ajuda, quando for revista. | Todo componente da paleta está no catálogo; catálogo igual ao gerado (sem edição à mão); pinos iguais aos do simulador. |
| 5 | Validador semântico | Com o catálogo: E101 a E112 e W201 a W204 (E113 e E114 vêm do leitor), com o nome mais parecido; `requirements` avaliados com os valores padrão (E115). Função `validateEvlm(texto)` em `assets/js/evlm/validate.js` para a página (botão Conferir modelo na demonstração), o EEVL Scripts e as IAs. | Um modelo com cada erro da tabela dá código, linha e sugestão certos; os exemplos não dão erro. |
| 6 | Expansão estrutural e representação intermediária | `assets/js/evlm/expand.js`: modelo validado → representação plana em JSON, independente do simulador ([IR.md](IR.md)): `for` expandido com os parâmetros estruturais, só o `case` do valor escolhido em `variants`, parâmetros avaliados, cada pino numa rede, o período de cada bloco resolvido (contínuo, discreto, herdado da origem, disparado) e bibliotecas como referência. | Todos os exemplos expandem; `for` com `N` padrão e outro; cada variante; redes e períodos; modelo com erro não expande. |
| 6a | Domínio fasorial (reservado) | Portas `phasor(size=, representation=, V_base=)` e `electrical(size=)`; `system = power_system(f_nom=, S_base=, frame=synchronous, angle_ref=)`; o domínio na representação intermediária; E108 entre porta fasorial e elétrica instantânea, E118 para `size` e `representation` diferentes, W207 para `V_base` diferente na mesma barra. Convenções em [FASORIAL.md](FASORIAL.md); o solucionador vem depois. | Cada erro com código e linha; exemplo de geração distribuída sem erro e expandido. |
| 6b.1 | Texto como documento: caracteres de cada nó e origem na IR | Cada nó da árvore com `span` (caracteres exatos no arquivo, também em declarações de várias linhas com comentários e com `\r\n`); `assets/js/evlm/source.js` para trocar só os caracteres editados; a IR aponta para a declaração de origem com o índice do `for` e o `case`. Estratégia aprovada: o arquivo é o documento e nunca é reescrito a partir da IR ([README.md](README.md), "Texto e editor"). | Cada nó de cada exemplo relido dos seus caracteres dá o mesmo nó; argumento trocado numa declaração de várias linhas mantém os comentários; origem das instâncias de `for` e de `variants`. |
| 6b.2 | Texto → diagrama | O diagrama desenhado da IR, com posições e fios das seções `layout` e `wires`; erro de sintaxe mantém o último diagrama válido; erros de validação não impedem abrir e editar; o que o motor não roda só bloqueia Simular. | Exemplos abrem com o desenho guardado; texto inválido não apaga o diagrama. |
| 6b.3 | Diagrama → texto | Mover, girar, religar, editar parâmetros (a expressão, com o valor ao lado), criar e apagar, por trocas de caracteres; arrays (parâmetros no modelo do `for`, com aviso; geometria por instância) e variantes (a linha do `case` ativo); desfazer e refazer coerentes entre texto e diagrama. | Cada edição muda só os caracteres dela; desfazer devolve o texto byte a byte. |
| 6b.4 | Salvar e abrir na página | Salvar grava o `.evlm`; abrir lê `.evlm` e `.json`; a forma de texto antiga deixa de ser lida e os exemplos que a usavam são convertidos; `FAST-SIM-TEXT.md` reescrito. Abrir e salvar sem editar devolve o arquivo byte a byte. | Ida e volta de todos os exemplos, com hierarquia, variantes, arrays, código C, parâmetros calculados e portas fasoriais. |
| 6c | Compilação para o FastSim | Representação intermediária → modelo do FastSim (netlist, parâmetros, scripts, código C, submodelos); a simulação de um `.evlm` sai daqui. | Mesmos resultados do modelo JSON equivalente nos exemplos. |
| 7 | FastSim: janela de parâmetros e blocos programáveis | Janela do bloco a partir de `param` (controle pelo valor, `when`, `group`); `script`/`simple_c` com `inputs`/`outputs`/`parameters`/`args` e `Ts` efetivo. | Cada tipo de valor dá o controle certo; mudar `Kp` ou `fsw` muda o resultado. |
| 8 | FastSim: `checks` e simulação pelo EEVL Scripts | Checks conferidos depois de simular, com ✗ na linha; `r = simulate('modelo.evlm')`, `r.checks`, `strict=true`, `validate(...)`. | Cada tipo de check passando e falhando; resultado igual ao do FastSim. |
| 9 | Conexão com IAs | Ferramentas `evlm.catalog`, `evlm.validate` e `evlm.simulate`, e um script de linha de comando que valida, simula e roda os checks (base de uma Action a cada PR). | As ferramentas devolvem o mesmo que a página; o script falha com um check quebrado. |
| 10 | Desabilitar e passar direto | `disabled=true` (**feito**, menu do botão direito: [VISUAL-EDITOR.md](../VISUAL-EDITOR.md), «Desabilitar um componente») e `bypass=true` (falta), com botões no menu do componente. | Netlist sem o componente; bypass recusado em bloco 2×1; ida e volta. |
| 11 | Símbolo do bloco (**feito**, menos as portas com `when=`) | `external` com `symbol = box(...)`, `pin(side=left, ...)` e desenhos no símbolo; portas com `when=`. | Desenho do símbolo; ordem e lado dos pinos; porta some quando a condição é falsa. |
| 12 | Variantes (**feito** no modelo principal e por instância) | `variants parâmetro` com um `case` por opção; E112 se faltar uma. | Troca de variante muda a simulação; opção sem `case` dá erro. |
| 13 | Subsistemas condicionados e evento da portadora | `enable(outputs=, states=)`, `trigger(edge=, runAtStart=)`, `output(initial=)`, `carrier(..., sync=tick)`; `Ts` efetivo pela origem do disparo. | `hold` e `reset`; uma execução por borda e em t = 0; ISR roda com 0 % e 100 %. |
| 14 | Bibliotecas locais e pacote único | `library('caminho.evlm')`; "Salvar como pacote único" embute tudo com hash. | Mudança na biblioteca vale para todas as instâncias; pacote abre sem a pasta. |
| 15 | Arquivos por link | `library(...)` e `files` com `remote(...)`; `https://`, `github:` e Google Drive (confirmar a leitura por outro site); cópia offline; `sha256=`; commit registrado; pergunta antes de site novo. | Downloads simulados: hash igual e diferente, site novo, offline, link do Drive convertido. |
| 16 | Aviso de versão nova | Commit novo num `@main`: Atualizar, Manter, Ver mudanças, Comparar versões (duas simulações na aba Comparar, com os checks). | Commit novo e mesmo commit; limite da API; Comparar gera duas execuções rotuladas. |
| 17 | Abrir por link (**feito**, sem a forma `github:`; [FAST-SIM.md](../FAST-SIM.md), «Abrir por link») | FastSim > Abrir > Abrir de link e `?model=<link>`; Salvar grava um arquivo local. | Abertura pelo parâmetro; Salvar não toca a origem. |
| 18 | Repositório privado do GitHub | `auth='github'`: cadeado ao abrir, janela do token ao simular, token só no navegador; Configurações > Tokens do GitHub. | Sem token, token válido, 401/404, apagar; o token nunca vai para o `.evlm`. |
| 19 | Código C e caixa-preta | `c_function(fn=, file=)` com `.c`/`.h` (locais ou por link), `blackbox(file='x.wasm')`. | Compilação e simulação; `#include` resolvido por cerca e por `files`. |

Ordem aprovada em 19/12/2026 para as etapas 7 a 9: blocos `script` e `simple_c` (parte da 7), avaliador compartilhado de `checks`
(parte da 8), AI Connection e linha de comando (9), `simulate()` no EEVL Scripts (resto da 8) e janela automática de parâmetros (resto
da 7). Cada item é uma PR independente para a main.

O avaliador dos `checks` (`assets/js/evlm/checks.js`) é puro: recebe os checks com os argumentos já em números e os sinais gravados, e
devolve, para cada um, passou ou não, o valor medido e o limite. O runner do FastSim grava as redes e os pinos que os checks leem (sondas
ocultas), avalia em EEVL Scripts os limites escritos como expressão e as expressões de `expect`, e devolve `r.checks`; a página lista os
resultados sob a aba Texto, com a linha de cada um, e no console. A linha de comando, as ferramentas da IA e `simulate()` usam o mesmo
resultado.

As ferramentas da IA (`evlm.catalog`, `evlm.validate`, `evlm.simulate`) e a linha de comando (`node scripts/evlm.mjs validate|simulate|check`)
chamam o mesmo `assets/js/evlm/tools.js`, que usa o compilador, o runner e o avaliador da página; a Action que roda `check` a cada PR fica
para quando for pedida.

Janela de parâmetros (resto da etapa 7): o inspetor de uma instância de submodelo é montado dos `param` dele
(`assets/js/fastsim/param-window.js` e `param-when.js`): caixa para `true`/`false`, lista para texto com `choices`, campo de texto com
unidade e faixa para o resto; rótulo, grupos com título e `when` avaliado ao editar. O seletor Contínuo | Discreto para um parâmetro de
período (`param(inherit)`) e as abas por grupo ficam para depois; hoje o período é um campo de texto e os grupos são títulos.

Evolução registrada dos `checks` (revisão da #532, sem data): extremos (`peak`, `overshoot`, `steady`) medidos antes da decimação, no
próprio motor, para não perder picos mais curtos que o intervalo de gravação. O `target` opcional de `settle`, da mesma revisão, já existe.
Revisão da #533: uma tolerância absoluta `atol` somada à relativa, `abs(y - target) <= atol + within*abs(target)` em `settle` (e com `tol`
em `mean` e `rms`), para referências nulas ou pequenas sem o caso especial de hoje (`within` absoluto quando a referência é 0).

## Estruturas e `simulate()` no EEVL Scripts: plano incremental

Escolha do autor (revisão da #536): estruturas de uso geral no EEVL Scripts, também para organizar parâmetros, otimização e ensaios
SIL, e `r = simulate('modelo.evlm', 'Kp', 10)` devolvendo uma estrutura. `simulate` não cria variáveis no workspace. As etapas vão
em três PRs para a main, com testes nos modos rápido e de depuração: **estruturas** (etapas 1 e 2), **`simulate()` completo** (etapas 3
a 5) e **otimização e `parfor`** (etapas 6 a 8). A etapa 9 fica para depois.

**Ponto de partida.** O parser já aceita `a.b` como valor e como destino; o resolvedor recusa a atribuição (`structAssignNotSupported`), e
`rt.getField` só atende propriedades de `sys`. `s.(nome)` é recusado no parser. No modo de depuração o código é gerador e o Conductor já
espera uma promessa entregue por `yield` (é assim que o `parfor` funciona); no modo rápido só `main` vira `async`, e só quando há
`parfor`. O Worker do EEVL Scripts desliga `Worker` e `WebAssembly`; o `parfor` já pede ao host (a página) que rode Workers de cálculo.
`runModel` é assíncrono e pode precisar de WebAssembly (kernels e `simple_c`).

1. **Estruturas escalares.** Tipo novo no runtime (`{type: 'struct', fields}` num `Map`, cópia por valor como as matrizes); leitura e
   atribuição por ponto, inclusive encadeadas e com índice (`r.a.b(3) = 5`), criação de campo na atribuição, estruturas aninhadas;
   `struct('a', 1, 'b', 'x')`, `struct()`, `isstruct`, `isfield(s, 'nome')`, `isequal`; exibição no console no formato do MATLAB e
   no painel do workspace (`1x1 struct`, com os campos abertos em árvore); snapshot e restauração depois de Stop; erro claro em
   operação numérica com estrutura. O `parfor` continua só com números.
2. **Arrays de estruturas 1xN.** `s(k).campo`, `s(end+1) = ...`, `numel`, `isempty`, exibição. Entra antes do `simulate` porque checks
   e problemas de validação são listas, e sem células esta é a forma natural de devolvê-las.
3. **`validate()`.** `[ok, problemas] = validate('modelo.evlm', 'Kp', 2000)`, síncrono, sem simulador: o mesmo `compileEvlm` com
   `values` da página, do terminal e da AI Connection, e as mesmas mensagens (E117 etc.). `problemas` é um array de estruturas com
   `code`, `line`, `severity` e `message`. O `.evlm` vem da pasta aberta, como em `readmatrix` (o tradutor passa a listar o arquivo).
4. **Núcleo de execução separado da AI Connection.** Uma função de núcleo (`runEvlm`) compila com `values`, roda, avalia os checks e
   devolve tudo o que o simulador gravou; a AI Connection e o terminal passam a chamá-la e só depois fazem a redução própria deles
   (200 pontos por padrão, máximo 5000, JSON sem NaN). Nada muda para quem usa a AI Connection: os testes atuais e um teste de
   igualdade entre o núcleo e as ferramentas garantem isso.
5. **Chamadas assíncronas no tradutor e `simulate()`.** O tradutor marca como assíncrona uma função que chama `simulate` ou outra
   função marcada (fechamento pelo grafo de chamadas). Depuração: a chamada vira `yield` da promessa, como no `parfor`. Modo rápido:
   só as funções marcadas viram `async`, com `await` nas chamadas; as demais continuam síncronas e com a mesma velocidade. A execução
   roda num Worker de simulação do host, com o compilador C da página; Stop encerra esse Worker; Pausa vale assim que a simulação
   devolve. Resultado:
   - `r.t` (coluna) e `r.signals.<nome>`, com **todas** as amostras gravadas (sem o limite de 5000 nem os 200 pontos);
   - `r.time.<nome>` para cada sinal com base de tempo própria (discreto ou decimado);
   - `r.checks` (array de estruturas: `name`, `label`, `passed`, `measured`, `limit`, `text`) e `r.passed` (`[]` sem checks);
   - `r.params` com os valores efetivos dos parâmetros do modelo principal (texto como texto, lógico como lógico);
   - `r.info` com arquivo, motor, passos, pontos gravados, tempo de execução e a saída de `init`/`post`.

   Parâmetros por pares nome-valor ou por uma estrutura (`simulate('m.evlm', p)`); opções de execução, quando existirem, numa estrutura
   no fim, para nunca colidir com o nome de um parâmetro. Um modelo inválido para o script com o mesmo erro de `validate`; como o EEVL Scripts
   não tem `try/catch`, quem quer seguir adiante confere antes com `validate`. Um nome de sinal que não é identificador vira campo com `_` no lugar dos caracteres inválidos, e `r.info` guarda o
   original. Um sinal maior que o limite de uma matriz (10⁷ elementos) dá erro que diz quantos pontos foram gravados.
6. **Pré-carga e isolamento.** Feito (PR C): cada execução começa do estado inicial (`persistent` dos blocos `script` e `static` dos
   `simple_c`), com o teste A, B, A (`tests/evlm-run-isolation.test.mjs`). O Worker do FastSim é reaproveitado entre as chamadas e o C
   de cada `simple_c` é compilado uma vez por código. A compilação do `.evlm` foi medida em 1 a 3 ms, contra 8 a 200 ms de simulação nos
   exemplos: guardar o modelo compilado e usar a atualização numérica (`classifyChange`) fica para quando um modelo mostrar ganho. A forma
   explícita (`m = loadmodel('modelo.evlm')`) também fica para depois.
7. **Otimização.** Feito (PR C): `fminsearch`, `fminbnd` e `fzero` rodam como gerador (`steps` no registro; `fzeroSteps` e
   `fminbndSteps` no core) e esperam a função objetivo que simula, nos dois modos, avaliando os mesmos pontos que o caminho síncrono. No
   Fast Run a tradução reconhece a função passada direto (anônima, `@f` ou variável do mesmo escopo) e a que chega como parâmetro de
   outra função (versão `ufw_` gerada só quando usada; a síncrona não muda). `ode45`, `integral` e afins continuam sem esperar
   (`asyncInSyncCall`, recusado antes de qualquer simulação: o pedido à página só sai quando alguém o espera).
8. **`parfor` com `simulate`.** Feito: a iteração roda o núcleo da etapa 4 no próprio Worker de cálculo, sem criar outro, com os
   `.evlm` citados no corpo lidos pela sessão e enviados com o pedido, o núcleo carregado uma vez por Worker e cada simulação isolada.
   Descritores de `component()` entram como entrada; as saídas continuam números (`J(i) = custo(K(i))`). Igual ao `for` bit a bit
   (`tests/script-parfor-simulate.test.mjs`). Contrato: docs/SCRIPT-PARFOR.md, "Simulações .evlm".
9. **Avaliados à parte.** Células e `fieldnames` (que devolve uma célula, por isso vem junto), `s.(nome)` com nome validado,
   `getfield`/`setfield`, e estruturas no `parfor`. Nenhum é pré-requisito das etapas 1 a 8.

Fora deste plano: o seletor de período de amostragem e as abas por grupo da janela de parâmetros.

## Contrato dos blocos programáveis

Quatro modalidades rodam código próprio dentro de uma simulação: `script` (função do EEVL Scripts), `simple_c` (corpo de uma função C),
`c_function` (C completo, futuro) e `blackbox` (módulo `.wasm` compilado fora, futuro). O simulador conhece só o contrato abaixo; cada
modalidade é um jeito de produzir algo que o cumpra, para que as duas futuras entrem sem reformular o motor.

- **Declaração.** Entradas e saídas nomeadas (`inputs={vo: vmeas}`; a ordem dá os pinos `u1…`, `y1…`), parâmetros nomeados
  (`parameters={Kp: Kp}` em C, `args=[...]` no script; valores do workspace do `init`) e o período efetivo `Ts` (com `inherit`, já
  resolvido antes de instanciar; `Ts` sozinho num valor entregue ao código é esse período).
- **Ciclo de vida.** A cada execução, cada bloco ganha uma instância nova; parâmetros e `Ts` são escritos uma vez, antes do primeiro
  passo; `step` roda a cada instante de amostragem e as saídas ficam retidas entre eles. Mudar só valores não recompila (o módulo
  compilado vem de um cache pelo carimbo: código, portas e nomes).
- **Isolamento.** Nada é compartilhado entre instâncias, nem quando usam o mesmo código ou a mesma biblioteca: o script tem o contexto
  próprio do bloco (`persistent`), e o código compilado, uma `WebAssembly.Instance` por bloco e por execução (`static`).
- **Determinismo.** Mesmas entradas, mesmas saídas: o módulo não tem importações (sem relógio, sorteio ou E/S) nem seção de início.
  O C de hoje roda em `float` (32 bits), como num controlador embarcado; precisão dupla seria uma opção futura do bloco.
- **Limites.** O código roda dentro do Worker da simulação, que Parar encerra; um laço que não termina não trava a página. Limite de
  memória e de instruções por passo ficam para o carregador de `blackbox`.
- **Workers e simulações paralelas.** O módulo compilado (bytes) é um dado imutável, que pode ir a vários Workers; cada Worker cria as
  suas instâncias. Nenhum estado global.
- **Interface em WebAssembly** (a que o `simple_c` gera e o `blackbox` vai documentar): `memory`, `__eevl_inputs()` e `__eevl_outputs()`
  (endereços de `float[n]`), `__eevl_step()` obrigatórios; `__eevl_period()` (endereço do `float Ts`) e `__eevl_param(i)` (endereço do
  parâmetro `i`) opcionais, desde a etapa 7b. Módulos antigos, sem os opcionais, continuam válidos quando não têm parâmetros.
- **Vetores e matrizes.** O script já recebe e devolve vetores (sinais planos); matrizes, por enquanto, só nos `args`. O C é escalar
  hoje; a interface reserva larguras por porta (`__eevl_widths`, tamanhos declarados em `inputs`) para vetores e matrizes.
- **`c_function` (futuro).** C completo: vários `.c` e `.h` (cercas `file=` ou a pasta autorizada do projeto), funções auxiliares,
  estruturas e bibliotecas; o mesmo compilador e um envoltório que gera a mesma interface. Não entra antes do compilador completo.
- **`blackbox` (futuro).** Carrega um `.wasm` sem o código-fonte; confere a interface (`inspectBlackBoxModule`, já existente) e
  documenta entradas, saídas, parâmetros e estados. Não entra antes do carregador.

## DSPs e microcontroladores (futuro)

O algoritmo de controle roda nos mesmos blocos programáveis (`simple_c`, `c_function` ou `blackbox`); os periféricos ficam à parte, em
blocos que o cercam, sem um segundo mecanismo de execução de C. Primeiro, ADC e DAC como amostragem, retenção, saturação, escala e
quantização, com os blocos que já existem. Depois: resolução do PWM, disparo do ADC sincronizado com a portadora, tempo de conversão,
atraso computacional, interrupções (o subsistema disparado da etapa 13) e atualização sincronizada das saídas. O código poderá receber
valores físicos ou códigos inteiros quantizados, como no controlador real. Nada disso amplia a etapa 7.

Em paralelo, sem depender das PRs acima: melhorar o posicionamento e o roteamento automáticos, porque o desenho é opcional e um modelo
escrito por IA chega sem `layout` e sem `wires`.

A ordem segue a segunda revisão: gramática, leitor, formatador, catálogo e validador primeiro, porque são o que mais ajuda uma IA a
acertar. A terceira revisão pôs a expansão estrutural numa representação independente do simulador antes da conversão com o editor e
da compilação para o FastSim (6, 6b, 6c); depois vêm a integração com o FastSim e com as IAs.
