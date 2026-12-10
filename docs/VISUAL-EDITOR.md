# Editor visual genérico — arquitetura

Os transistores NPN e PNP têm o campo **Modelo do transistor**, usando o mesmo
seletor nativo do inspetor usado para escolher o tipo de fonte de tensão.
**Ebers–Moll** é o padrão; **Gummel–Poon** habilita os parâmetros `VAF`, `VAR`,
`IKF`, `IKR` e os campos transitórios de junção (`CJE`, `CJC`, `TF`, `TR`) para
ponto de operação, varredura DC e transiente. O inspetor mostra os campos do modelo selecionado e conserva
os valores inativos ao alternar, salvar e reabrir o circuito. A seleção também
é preservada quando todos os efeitos adicionais estão desabilitados.
Equações, domínio e limites estão em [GUMMEL-POON.md](GUMMEL-POON.md).

> **Proposta, parcialmente implementada.** Existem o modelo de documento, a pilha de comandos, o pacote analógico e a vista SVG com página experimental (seção 7); sincronização netlist↔grafo (modelo, sem interface; seção 4), análises além do ponto de operação e validação descritos aqui ainda não existem. Referências: [arquitetura](../ARCHITECTURE.md), [plano analógico](ANALOG-SPICE-PLAN.md), [diagramas](SCHEMATIC.md), [EEVL Scripts](SCRIPT-STUDIO.md) e [linguagem](LANGUAGE.md).

## 1. Objetivo

Um único editor visual genérico, em vez de um editor por aplicativo. O primeiro consumidor será a eletrônica analógica (etapas 5 e 7 do plano analógico); depois, eletrônica de potência, sistemas de potência e diagramas de blocos.

- Visual e shell semelhantes ao EEVL Scripts: mesma identidade, arquivos/pastas, diagnósticos, figuras, idiomas e apresentador.
- Possibilidade de scripts sobre o diagrama, na linguagem do EEVL Scripts, executados em Worker. Nunca `eval` nem `Function`; vale a política de [execução segura](SCRIPT-STUDIO.md).
- Hospedagem estática, caminhos relativos, UTF-8, sem backend nem compilação em execução.
- Não promete DAE universal nem compatibilidade SPICE integral.

## 2. Camadas

Segue a regra de [ARCHITECTURE.md](../ARCHITECTURE.md): o genérico fica em infraestrutura compartilhada; o que depende de um domínio fica em seu pacote.

### 2.1 Núcleo de edição agnóstico

Sem conhecimento de elétrica. Responsabilidades:

- documento = grafo de componentes com portas tipadas e conexões;
- seleção, marquee, mover, rotacionar, espelhar, inserir, excluir;
- grade e snap, hit-testing, zoom/pan por `viewBox` SVG;
- pilha de comandos com undo/redo, menu de contexto;
- inspetor de parâmetros gerado a partir de esquema declarativo.

### 2.2 Pacotes de domínio

Cada domínio fornece biblioteca de símbolos, esquema de parâmetros (unidades e limites), regras de conexão, serializador/analisador texto↔grafo e adaptador de solver. O primeiro é o pacote analógico; os demais entram por contrato, sem alterar o núcleo.

A identidade e a apresentação dos componentes reutilizados entre EEVL Spice e Fast Sim
seguem [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md). O núcleo continua sem conhecer a
semântica elétrica ou de sinais; os adaptadores de domínio definem portas, validação e solver.

### 2.3 Motores

- **MNA** para domínios elétricos acausais, reutilizando `assets/js/circuits/*`.
- **Motor causal** futuro para blocos, sem impor MNA (item 8 do plano analógico): ordenação de dependências, laços algébricos locais, tarefas discretas.
- O editor só conhece o adaptador; trocar de motor não muda o documento.

### 2.4 Shell estilo EEVL Scripts

CodeMirror, arquivos/pastas, diagnósticos, figuras, execução em Worker com cancelamento, i18n pt-BR/en/es e modo apresentador. Reutilizar os componentes existentes; extrair o que for genérico somente com regressão do EEVL Scripts e do SISO.

## 3. Contratos propostos

Esboços em estilo JSDoc para discussão; não são código a entregar.

```js
/** @typedef {{id:string, kind:'electrical'|'signal-in'|'signal-out'|'mechanical'|string,
 *             domain:string, label?:string, side?:'l'|'r'|'t'|'b', offset?:{x:number,y:number}}} PortDescriptor */

/** @typedef {{id:string, type:string, params:Record<string,string|number>,
 *             pos:{x:number,y:number}, rot:0|90|180|270, mirror:boolean,
 *             comment?:string}} ComponentInstance */

/** @typedef {{id:string, name?:string, ends:Array<{component:string, port:string}>,
 *             route?:Array<{x:number,y:number}>}} Connection  // Connection = net */

/** @typedef {{version:number, domain:string, components:ComponentInstance[],
 *             connections:Connection[], meta?:object}} Document */

/** @typedef {{id:string,
 *   symbols:Record<string,{ports:PortDescriptor[], draw:string /* recurso de imagem/SVG sanitizado */}>,
 *   parameterSchema:Record<string,Record<string,{unit?:string,min?:number,max?:number,default?:any}>>,
 *   connectionRules:(a:PortDescriptor,b:PortDescriptor)=>{ok:boolean,reason?:string},
 *   serialize:(doc:Document)=>string,
 *   parse:(text:string, prev?:Document)=>{doc:Document, diagnostics:Diagnostic[]},
 *   solverAdapter?:{build:(doc:Document)=>object, run:(model:object, opts:object)=>Promise<object>}}} DomainPackage */

/** @typedef {{label:string, do:(doc:Document)=>Document, undo:(doc:Document)=>Document,
 *             mergeKey?:string}} Command */
```

Princípios: comandos são a única via de mutação; o documento é serializável e versionado; a geometria de roteamento é opcional (recalculável).

## 4. Sincronização netlist↔diagrama

- O **modelo de grafo é a fonte única**. Texto e desenho são duas vistas dele.
- **Texto → grafo:** análise incremental, com diagnósticos por linha. Texto inválido nunca destrói o diagrama: o último grafo válido permanece e os erros são exibidos; o desenho volta a refletir o texto quando este voltar a ser válido.
- **Grafo → texto:** geração canônica que preserva comentários e a ordem das linhas existentes; novos elementos entram ao final do bloco correspondente.
- **Posições** em comentários estruturados, por exemplo `* @pos R1 120 80 r90`. A netlist continua válida para qualquer SPICE e para validação externa com ngspice (executada fora do aplicativo, como referência).
- **Conflitos:** edição simultânea em texto e desenho é serializada por comandos; ao divergir, vale a última ação confirmada e a anterior fica no undo. Posições de componentes removidos no texto são descartadas; componentes sem `@pos` recebem layout automático.
- Separar netlist e layout, preservando conectividade nas edições (item 5 do plano analógico).
- **Estado (modelo pronto, sem UI):** `buildNetlist(doc,{layout:true})`, `analogDomain.parse` e `applyNetlistText` implementam esta política: comentários `@pos/@label/@ground/@display/@params/@junction/@wire`, diagnósticos por linha, texto inválido não altera o documento, diff-apply numa única entrada de undo, reconstrução de conectividade (fios curtos, rótulos de rede acima de 200 px, terras por pino). Contrato e decisões em [API.md](API.md). O painel editável do texto existe em `experiments/circuit-editor/` (ver [API.md](API.md#painel-de-netlist-editável-experimental-experimentscircuit-editor)): edição com aplicação após pausa, diagnósticos por linha, aviso quando o diagrama muda com texto não aplicado e `keepNodeNames` para `in`/`out`.

## 5. Reuso

| Fonte | Uso proposto |
|---|---|
| `assets/js/schematic/{geometry,layout,routing,connectivity,render}.js` | base de geometria, roteamento MST/A*, índice de redes e SVG; hoje só elétrico e de duas portas |
| `assets/vendor/spice-ts/schematic` (types, layout, symbols, symbol-styles) | somente por adaptador: assumem CircuitIR de SPICE com pinos por rede |
| símbolos tscircuit | como recursos de imagem; nunca markup inline não sanitizado |
| `assets/js/circuits/*` | solvers e Worker de [LINEAR-SPICE.md](LINEAR-SPICE.md) |

Auditoria do spice-ts `packages/ui` (commit 21159f75): nada novo a incorporar para o editor. Não há edição, roteamento, undo, menu de contexto nem sincronização com netlist. Renderizadores react/*, Canvas e d3 ficam de fora.

Pendências: auditoria do pipeline de roteamento do tscircuit e de símbolos adicionais (em andamento); benchmark gráfico conforme o protocolo do [plano analógico](ANALOG-SPICE-PLAN.md). Nenhuma substituição de código antes dessas evidências.

## 6. Domínios mistos

- Portas tipadas desde o início (`kind`, `domain`) permitem, no futuro, co-simulação de conversor e controle: sinais saem do circuito (sensores) e entram nele (comando PWM).
- Regras de compatibilidade: `electrical`↔`electrical` do mesmo domínio; `signal-out`→`signal-in` (um driver por entrada, fan-out permitido); conexões elétrica↔sinal só por componentes de interface explícitos (sensor, fonte controlada, modulador).
- Um ponto de interface define a taxa e a causalidade da fronteira; o editor apenas valida tipos e mostra o motivo da recusa.

## 7. Entregas incrementais

PRs pequenas, sem merge automático, sem anunciar o que não foi validado:

1. Este documento.
2. Núcleo do editor e pacote analógico mínimo (R, C, L, V, I, D, terra), sem solver.
   *Em andamento:* modelo de documento e pilha de comandos prontos e testados em `assets/js/editor/` (experimental, sem consumidor; ver [API.md](API.md)). Pacote analógico pronto (`domains/analog.js`).
   *Vista SVG (experimental, pronta):* `assets/js/editor/view/` (seleção, marquee, mover com snap, girar/espelhar/excluir, undo/redo, inserção por paleta, fios porta a porta com roteamento A*, zoom/pan/pinça, menu de contexto, inspetor de parâmetros) e página `experiments/circuit-editor/index.html` (não listada no catálogo; paleta, canvas, inspetor, netlist somente leitura, ponto de operação na thread principal). Contrato e lacunas em [API.md](API.md#vista-svg-do-editor-experimental-assetsjseditorview); teste em navegador real com `scripts/check-circuit-editor-browser.mjs`.
3. Sincronização netlist↔diagrama com `solveLinearDC` e `solveNonlinearDC`. *Modelo pronto e testado (`domains/analog-sync.js`, `tests/editor-netlist-sync.test.mjs`); painel de texto editável na vista pronto (experimental).*
4. Inspetor, menu de contexto e undo/redo completos.
5. Aplicativo experimental (editor, parâmetros, sondas, análises) conforme o item 7 do plano analógico.
6. Depois: eletrônica de potência, sistemas de potência e blocos.

Cada etapa inclui testes determinísticos, ensaio de teclado/toque e i18n.

## 8. Riscos e questões abertas

- **Terra:** nó `0` do SPICE versus símbolo `gnd`; múltiplos símbolos de terra devem mapear para o mesmo nó.
- **Nomes reservados:** prefixo `R__` e similares usados internamente não podem colidir com nomes de usuário.
- **Subcircuitos e hierarquia:** símbolos com portas arbitrárias, escopo de nomes, navegação entre níveis e `.SUBCKT` (etapa 6 do plano).
- **Desempenho:** roteamento A* em diagramas grandes; recalcular incrementalmente e fora da thread principal.
- **Acessibilidade:** operação completa por teclado, toque (alvos, gestos de pan/zoom), foco visível e alternativa textual do diagrama.
- **Contraste e temas:** símbolos e fios legíveis em todos os temas.
- **Persistência:** versão do formato e migrações antes de compartilhar arquivos.
- **Scripts sobre o diagrama:** contrato de API mínima e limites de recursos a definir.
- **Roteamento manual versus automático:** decidido no modelo (formato v2): a geometria do fio é do usuário e autoritativa; não há reroteamento global. Mover componentes ajusta só os segmentos das extremidades (fio elástico ortogonal); `routeOrthogonal` serve apenas à pré-visualização/criação e `orthogonalizeTrace` converte traço livre em polilinha ortogonal. Ligar a qualquer ponto de um fio divide-o e cria junção (ponto visível com 3+ extremidades); cruzamento sem junção não conecta. *Modelo pronto e testado; falta a interação de ponteiro na vista (arrastar segmentos, traço livre, ocultar pinos ligados com `doc.connectedPorts()`).*

## Status: modelo v3 e vista (branch feat/editor-labels-flip)

Modelo: giro/espelho horizontal/espelho vertical pelo centro (`pivot`), rótulos de rede, `setDisplay`, regras de renomeação com códigos, direção de porta (`dir`), terminais mais longos em R/V/I/terra com migração v2→v3 (ver docs/API.md).
Vista: espelho vertical (botão, Shift+M, menu), fantasma de colocação que gira/espelha pelo centro (`placementAfter` + `positionForPivot`), ícone de giro com duas setas num círculo (`rotate-arrows`) e `flip-vertical`, rótulo de rede como caixa pentagonal estilo PSIM/KiCad (pino no meio do lado reto, nome dentro, texto sempre legível), inspetor com Nome (renomear), "Mostrar nome/valor" e mensagens traduzidas num único undo, diagnósticos de rótulos no painel da netlist, e roteamento ortogonal livre (como todo símbolo já tem um terminal de comprimento mínimo, a vista não força mais o fio a sair/entrar pelo eixo do pino; `routeOrthogonal({startDir, endDir})` continua disponível na biblioteca).

## Ligação automática e toque (branch feat/nonlinear-ac-tran-simulation)

- **Pino sobre fio:** `stack.joinPortsToWires(ids)` divide o fio no pino quando um pino de `ids` cai no interior de um fio (a junção coincide com o pino e o liga, sem fio extra). Ignora pinos já ligados, pontas de fio e fios do próprio componente (sem curto-circuito). A inserção usa uma transação (um desfazer) e o fim de um arraste junta-se à mesma entrada do movimento.
- **Toque:** com uma peça armada, o fantasma acompanha o dedo 64 px acima dele (o dedo não cobre o símbolo), arrasta-se para posicionar e solta-se para colocar; o raio de captura dos pinos no toque é 20 px; com um componente selecionado aparece o bloco de ajuste fino (quatro setas, alvos de 44 px, uma casa da grade por toque, `view.nudge(dx, dy)`).

## Borracha, texto, simulação na barra e janelas (branch feat/nonlinear-ac-tran-simulation)

- **Um componente por vez no celular:** tocar numa peça da paleta arma a inserção só para uma colocação (`setTool('insert', {keep:false})`); no computador a inserção continua repetindo até Esc. No celular não há lixeira: a **borracha** (`setTool('erase')`, tecla E, mesmo ícone `eraser` do modo apresentação) apaga o componente ou o fio tocado, também ao arrastar por cima de vários; cada item é uma entrada de undo e a ferramenta continua ativa.
- **Texto (ferramenta T):** o toque abre um campo no próprio desenho (Enter conclui, Shift+Enter quebra a linha, Esc cancela; ao concluir o texto vira o componente `note`). Tocar num texto existente com a ferramenta, ou dar duplo clique no modo Selecionar, edita no lugar; texto vazio remove a nota. O tamanho (8–96, padrão 16) e a posição seguem os parâmetros do componente (menu *Editar parâmetros*). `note` é uma *anotação* (`descriptor.annotation`): sem pinos, sem modelo, fora da paleta e da netlist (`buildNetlist` a ignora e não gera diagnóstico), movida, girada, copiada e desfeita como qualquer componente. Na netlist com layout vira `* @note <id> <x> <y> r<rot> <tamanho> <texto>`, com o texto em um só token (percent-encoding, espaço como `_`, `_` literal como `%5F`; `encodeNoteText`/`decodeNoteText`). Editar o texto da netlist preserva as notas; apagar a linha `@note` apaga a nota; uma netlist sem comentários de layout mantém as notas do diagrama.
- **Simulação na barra superior:** `#sim-config` mostra o ícone da análise selecionada e abre *Configurar simulação*. Na janela, quatro botões com ícones escolhem ponto de operação, varredura DC, AC ou transitório; os campos de cada tipo conservam seus valores ao alternar. A janela tem apenas Fechar no rodapé. Executar (`#run-op`) e Parar (`#stop-sim`, durante a execução) ficam na barra; os campos válidos são guardados no circuito como cartões de análise.
- **Região de figuras = a do EEVL Scripts:** o painel *Resultados* (dock direito, aba *Op* no celular) contém a tabela do ponto de operação e o painel de figuras do EEVL Scripts (`createFigurePanel` de `experiments/scripts/figures.js`) com abas, grade, datatips, PNG/SVG, ampliar (`#fig-expand`), janela separada e menu de contexto. Cada simulação AC/transitória abre uma nova aba (até 8; a mais antiga fecha); editar o circuito limpa o estado, mas as figuras ficam.
- **Propriedades em janela:** o inspetor deixou o dock: é uma janela flutuante não modal (`dialog.ce-insp-win`) com barra de título arrastável (`R1 · Resistor`), botão fechar, campos em linhas (rótulo à esquerda, valor à direita) e Aplicar/Fechar no rodapé. Abre sobre a borda direita do esquema, lembra o lugar onde a pessoa a deixou, fecha com Esc e devolve o foco ao desenho; no celular vira uma folha sobre a barra de abas. A janela tem 540 px de largura (redimensionável pela borda inferior direita, mínimo 360 px) e a coluna de rótulos tem 236 px, para que nomes como "Resistência do enrolamento 1" fiquem em uma linha; a unidade é acrescentada automaticamente ao rótulo, então os textos não a repetem. Os checkboxes (mostrar sinal de polaridade, inverter polaridade) ocupam a largura toda. No transformador, `Lm` é sempre referida ao enrolamento 1 (ver a seção do transformador).
- **Colocação confirmada no celular:** ao tocar numa peça da paleta o fantasma aparece no alto e centralizado da vista (30% da altura), em destaque (moldura tracejada azul, brilho e traço mais grosso), e espera. Arrastar o dedo o reposiciona (64 px acima do dedo) sem colocar; a barra de colocação (`#placebar`) traz Girar, Espelhar, ✓ Colocar e ✕ Cancelar, e o bloco de setas move o fantasma uma célula. API da vista: `setTool('insert', {type, keep:false, confirm:true})`, `isConfirming()`, `confirmInsert()`, `cancelInsert()`; `rotate()`, `mirror()` e `nudge()` valem para o fantasma enquanto ele espera. No computador nada muda (clique coloca, inserção repete até Esc).
- **Fonte de tensão aterrada e medidores:** `vgnd` (fonte de tensão aterrada, 1 pino; figura `style` = `tee` padrão ou `circle`, a última escolhida vale para os próximos), `voltmeter` (diferencial, + em vermelho), `vprobe` (em relação à terra) e `ammeter`. No netlist são cartões SPICE comuns: `V<n> N 0 DC 12`, `RVM.. a b 1t` (1 TΩ), `RVP.. N 0 1t` e `VAM.. a b DC 0` (corrente positiva entrando no +). O tipo vai no layout: `* @kind <id> vgnd|voltmeter|vprobe|ammeter [style=circle]`; sem esse comentário, ou se o cartão não combina com o tipo (aviso `bad-layout`), o cartão volta a ser um componente comum. A leitura aparece ao lado do símbolo no ponto de operação e, em AC/transiente, as figuras trazem só os sinais dos medidores (tensões e correntes em figuras separadas); sem medidores, todas as tensões de nó. Funções puras em `assets/js/circuits/meter-signals.js`. Padrões novos: fonte de tensão 12 V, capacitor 10 µF (R 1 kΩ, L 1 mH).
- **Varredura DC (`.dc`):** quarto tipo na janela de simulação (ícone da curva). Cartão `.dc <fonte> <início> <fim> <passo>` guardado em `meta.analysis.dc` (aparece no texto do netlist e volta dele); a lista de fontes vem das fontes V/I do circuito (inclui a fonte de tensão aterrada). Motor: `assets/js/circuits/dc-sweep.js` (`solveDCSweep`, `dcSweepValues`), rodando no Worker como `kind: 'dc'`; cada ponto é o ponto de operação com a fonte reescrita como `DC <valor>`; pontos que não convergem são repetidos com gmin/source stepping e, se ainda falharem, ficam em branco no gráfico (aviso). Passo nulo ou de sinal errado e mais de 10001 pontos são recusados. A figura mostra as tensões dos nós (ou o que os medidores leem) contra o valor da fonte varrida.

## Arquivos: abrir, salvar e exportar

A barra de ferramentas tem três botões antes de "Exemplo":

- **Salvar netlist** baixa o texto do painel Netlist (com os comentários `* @…` de layout) como `.cir`; abrir o arquivo depois restaura o desenho.
- **Abrir netlist** lê um `.cir/.sp/.spice/.net/.txt` (até 512 KB) e o aplica como **uma única** alteração desfazível; com erro de sintaxe o circuito não muda e a linha do erro aparece na barra de estado. Netlists sem comentários de layout abrem com posicionamento automático.
- **Exportar figura** baixa o esquema como SVG autônomo (cores claras, fundo branco, sem grade, pinos nem seleção).

Nada é enviado a servidor: são downloads e seletor de arquivo do navegador.

## Portas dependentes de parâmetros (`ports` como função, `aliases`)

Alguns blocos têm um número variável de portas (soma com N entradas, mux, script com N entradas e M saídas). Em vez de um tipo por contagem, o descritor pode declarar
`ports` como **função pura dos parâmetros**: `ports: (params) => [{id, kind, domain, offset, …}]`. O descritor normalizado mantém `ports` = lista para os parâmetros
*padrão* (paleta, miniaturas, consumidores antigos), marca `dynamicPorts: true` e expõe `portsFor(params)`; `descriptorPorts(d, params)` e `componentPorts(registry, c)` dão as
portas de um componente (com cache por objeto `params`, que é imutável). Descritores com `ports` em array não mudam: nada no domínio analógico foi alterado.

- **Contrato.** A função recebe os parâmetros já validados e pode lançar `Error` para valores sem portas válidas (o texto de `signs`, por exemplo): vira `invalid-param`
  em `setParam` e em `validateState`/`fromJSON`. Ids de porta devem ser estáveis entre contagens (`u1..un`): uma porta que existe nas duas listas mantém os fios.
- **Núcleo.** `portsOf`, `computeNets`, `normalizeEndpoint` (`unknown-port` para a 4ª entrada de um `n = 3`), `checkConnection`, `endpointPosition`, `joinPortsToWires` e a
  validação do estado usam as portas do componente. A vista usa `doc.ports(id)` (a posição já vem da lista dinâmica) e o desenhista de símbolos recebe o componente, então o
  bloco cresce com as portas (`getSpec(type, params)` no domínio `fastsim`).
- **Comando.** `setParam` de um parâmetro que muda as portas, num único passo de desfazer: os fios ligados às portas que **somem** são removidos (junções tidied, como em
  `convertComponentType`), os demais acompanham as portas que se moveram (rubber band). Desfazer devolve o estado exato anterior. O inspetor não precisa de código
  próprio: aplicar o campo (`n`, `signs`, `nin`, `nout`) chama `setParam` e a vista é redesenhada.
- **Aliases de pacote.** `pkg.aliases = {nomeAntigo: {type, params?}}` registra nomes de tipos que deixaram de existir como tal (ocultos: `hasType` é falso, não entram em
  `typeNames` nem na paleta; `registry.resolveAlias(nome)` os resolve). `fromJSON` (`migrateAliases`) troca o tipo pelo tipo base e sobrepõe `params` aos salvos; os ids de
  porta devem ser iguais, de modo que os fios não são reescritos. Parâmetros novos de um tipo existente devem usar `since: true` para que arquivos antigos recebam o padrão.
- Usado por `fastsim` (`sum`, `product`, `mux`, `demux`, `script`; `docs/FAST-SIM.md`, seção 4). Testes: `tests/editor-dynamic-ports.test.mjs`, `tests/fastsim-count-params.test.mjs`.

## Fontes dependentes (E e G)

Dois componentes em forma de losango, com quatro pinos (saída o+/o-, controle c+/c-):

- **Fonte de tensão controlada por tensão** (`E<nome> o+ o- c+ c- ganho`): `V(o+,o-) = ganho · V(c+,c-)`.
- **Fonte de corrente controlada por tensão** (`G<nome> o+ o- c+ c- gm`): a corrente `gm · V(c+,c-)` flui de o+ para o- dentro da fonte.

**Formas de onda das fontes V e I.** O modo da fonte escolhe o desenho dentro do círculo (CC mantém o símbolo de sempre): senoide, **CA (varredura)** (só a senoide), quadrada, triangular, dente de serra, pulso, degrau, escada e PWL (o desenho do PWL acompanha os pontos reais); degrau e dente de serra que descem aparecem espelhados. A tensão ganha um `+` ao lado do terminal positivo e a corrente leva uma seta de duas casas da grade ao lado do círculo. O desenho interno fica sempre em pé, mesmo com o componente girado ou espelhado (como o A e o V dos medidores). A **fonte de tensão aterrada** tem os mesmos modos: em CC mantém o círculo pequeno (padrão) ou o T; nos outros, um círculo do tamanho da fonte comum, com o mesmo desenho. Quadrada, triangular e dente de serra têm parâmetros próprios (offset, amplitude, frequência, atraso; quadrada também ciclo de trabalho) e viram um cartão `PULSE`; **Degraus** tem nível inicial, pares (instante em que a transição começa, novo nível) e *tempo de transição* e vira um `PWL`. **Ruído aleatório** tem média, desvio padrão σ, passo da amostra `ts`, duração `dur` e semente `seed` (mesma semente, mesmo ruído; no máximo 2000 amostras): vira um `PWL` gaussiano com linhas de continuação `+`, e depois de `dur` a fonte segura o último valor. Não há cartão SPICE novo: o layout guarda `* @wave <id> steps trans=<t>` ou `* @wave <id> square duty=<d>|triangle|sawtooth`, ou `* @wave <id> noise vo=.. sigma=.. ts=.. dur=.. seed=..`, e o modo só volta se o cartão ainda tem exatamente aquela forma (editou o `PWL`/`PULSE` à mão, vira PWL/PULSE comum, sem erro). Funções puras em `analog.js` (`waveShape`, `stepsToPoints`, `periodicToPulse` e inversas). Arquivos salvos antes desses parâmetros abrem normalmente (`since` no esquema: o padrão preenche o que falta).

**O que aparece nos gráficos (medição).** Nos gráficos de tempo, AC e varredura DC entra só o que foi marcado; o ponto de operação continua mostrando todas as tensões. Nas propriedades de **R, C e L** há três caixas, todas desmarcadas: *Medir tensão* (gráfico `V(R1)`), *Medir corrente* (`I(R1)`) e *Mostrar polaridade*; diodo e fontes têm as duas primeiras. O 1º terminal é o positivo de `V(R1)` e por ele entra a corrente de `I(R1)`; o ponto de polaridade (pequeno círculo ao lado desse terminal) aparece ao passar o mouse, quando o componente está selecionado ou sempre, com *Mostrar polaridade*. Um **nó** é medido pelo seu rótulo de rede: botão direito num fio → *Nome e medição do nó…* cria o rótulo (N1, N2…) ou abre o que já existe; ali se muda o nome e se marca *Medir tensão* (`V(N1)`). Os medidores do circuito continuam entrando. Sem nada marcado, a simulação não roda e o editor explica como marcar. No netlist simulado a corrente é lida numa fonte de 0 V em série (`VIP_<id> a ip_<id> DC 0`), só na simulação: o texto do netlist não muda. Os flags ficam no layout (`* @probe <id> v i p`; não é um cartão SPICE) e arquivos antigos abrem com tudo desligado. `meters` e `buildNetlist(doc, {probes:true})` entregam a lista; `meter-signals.js` aceita `source` (ramo cuja corrente é lida).

Um cartão `E` de quatro nós distintos é lido como fonte controlada; o amp-op ideal continua sendo `E out 0 inp inn ganho`. Quando a fonte controlada tem o- no terra, o layout guarda `* @kind <id> vcvs` para não confundi-la com o amp-op. 
Fontes controladas por **corrente** (estilo PSIM): losango com **4 pinos**, saída `o+`/`o-` e ramo sensor `c+`/`c-` (a corrente controladora entra por `c+` e sai por `c-`; ligue o ramo em série no fio cuja corrente quer medir). **CCCS** = `F<nome>` (ganho) e **CCVS** = `H<nome>` (r). Não há parâmetro de controle: o netlist ganha uma fonte interna de 0 V, `VS_<nome> c+ c- DC 0`, e o cartão `F<nome> o+ o- VS_<nome> ganho`. Ao ler texto, uma fonte V de 0 V (`DC 0`) usada só por um F/H vira o ramo sensor do símbolo; um F/H controlado por outra fonte (por exemplo uma fonte real, ou uma fonte de 0 V compartilhada por dois F/H) não é editável: o editor avisa com `unsupported-control` (`unknown-control` se o nome não existir).

**Rótulos ao redor do componente.** Nome, valor e os parâmetros marcados para exibição formam um bloco de linhas. Componente **vertical**: uma informação por linha, empilhadas ao lado (à direita, depois à esquerda). Componente **horizontal**: as informações dividem a linha enquanto ela não passar da largura do componente mais uma casa da grade de cada lado; a seguinte vai para uma nova linha, abaixo (depois acima, à direita, à esquerda). Os checkboxes de *mostrar nome* e *mostrar valor* ficam ao lado do campo Nome e do parâmetro principal (valor de R/C/L, nível CC das fontes, gm, ganho…); o campo **Posição dos rótulos** (`auto`, `right`, `left`, `top`, `bottom`) fixa o lado, e vira `* @display <id> pos=right` no layout. Arrastar o rótulo ainda não existe. Funções puras: `layoutLabelLines` e `chooseLabelPlacement` em `view/interaction.js`.

**Nomes dos indutores acoplados** (padrão de todo o editor): indutâncias próprias `L1`, `L2`…; indutância mútua `M` (= k·√(L1·L2)), mostrada junto das indutâncias próprias e de k na forma «indutâncias e acoplamento» (editar M recalcula k, e editar k, L1 ou L2 recalcula M); a magnetizante `Lm` fica na forma «dispersão e magnetização»; dispersão `Ld1`, `Ld2`…; magnetizante `Lm`. Os identificadores internos (`ll1`, `lm`…) não mudaram, só os rótulos do inspetor, do desenho e das mensagens.

**Transformador (K).** De **2 a 6 enrolamentos**, escolhidos no menu de tipos do inspetor: cada contagem é um tipo irmão (`transformer`, `transformer3` … `transformer6`; só o de 2 aparece na paleta) e a lista converte o componente mantendo id, posição, giro, os parâmetros em comum e os fios das portas que continuam existindo (a porta de mesmo índice; fios de portas que somem são removidos; uma única entrada de desfazer). Divisão primário/secundário: 2 e 3 enrolamentos têm 1 primário (esquerda); 4 e 5 têm 2; 6 tem 3; os demais ficam à direita. Portas: `p1 p2 s1 s2` com 2 enrolamentos e `w<j>a w<j>b` nos outros; as bolinhas marcam o primeiro terminal (`a`) de cada enrolamento. Duas formas de configurar (lista *Modo*): **Indutâncias e acoplamento** (`l1…lN` e um único `k` para todos os pares) e **Dispersão e magnetização**, como no PSIM: `r<j>` (resistência), `ll<j>` (dispersão) e `n<j>` (espiras, que só dão a relação de transformação) por enrolamento, mais `lm` referida ao enrolamento 1. O motor só vê indutores acoplados: `L_j = ll_j + lm·(n_j/n_1)²` e `M_ij = lm·n_i·n_j/n_1²` (um cartão `K` por par, `k_ij = M_ij/√(L_i·L_j)`), com `r_j` em série. As bolinhas de polaridade aparecem por padrão e o checkbox **Mostrar sinal de polaridade (pontos)** do inspetor as oculta (`dots=0` na linha `@xfmr`). Com 2 enrolamentos há o checkbox **Inverter polaridade** (o secundário é ligado ao contrário, a bolinha vai para o outro terminal; no netlist são os terminais do `L2_<id>` trocados). Netlist: `K<id> L1_<id> L2_<id> k` (pares seguintes `K<id>_13`, `K<id>_23` …), `L<j>_<id> a b l` e, se `r_j > 0`, `R<j>_<id>` em série com nó interno `<id>_i<j>`. O que os cartões não dizem vai numa linha de layout `* @xfmr <id> windings=N [mode=leakage r1=.. ll1=.. n1=.. .. lm=..] [invert=1] [dots=0]`: só é lida de volta enquanto os cartões ainda têm exatamente aquele formato (com 2 enrolamentos, uma edição à mão faz o transformador voltar ao modo acoplado com aviso; com mais, é recusada com `unsupported-coupling`, porque o símbolo não representaria o circuito). Sem a linha `@xfmr`, dois indutores usados só por um K viram o símbolo de 2 enrolamentos (casos não editáveis: `unsupported-coupling`). Funções puras: `transformerNetwork` e `transformerLayout` em `analog.js`; comando `convertComponentType`. **Campos ligados:** na forma *indutâncias próprias e acoplamento* o campo **M** (indutância magnetizante vista do enrolamento 1, `M = k·L1`, com `0 < M ≤ L1`) e o acoplamento `k` se atualizam um ao outro enquanto se digita (o descritor expõe `derive(params, alterado)`, chamado ao vivo pelo inspetor e por `setParam`, no mesmo passo de desfazer; `M > L1` é recusado). Ao trocar de forma, os campos da outra forma já vêm preenchidos pela equivalência (`M = k·L1`, `Ll_j = (1−k)·L_j`, `n_j = √(L_j/L_1)` e o caminho inverso `L_j = Ll_j + M·n_j²`; com mais de 2 enrolamentos a volta usa a média dos `k` dos pares). **Rótulos por lugar:** com a posição *automática* o rótulo do transformador não é um bloco único: a informação de cada enrolamento (L, R, Ll, n1) fica ao lado do seu enrolamento, `k`, `M` e as relações `n_j/n1` ficam em cima, na altura das barras, e o nome embaixo (`labelSlots` do renderizador; seguem rotação e espelhamento); escolher uma posição explícita volta ao bloco único. **Choke de modo comum:** o transformador de 2 enrolamentos tem o parâmetro *Símbolo do núcleo* (`core`): *duas barras* (padrão) ou **Z**. Girado 90° (tecla R) os enrolamentos ficam horizontais, com os pontos à direita, e o Z é desenhado com a rotação inversa da colocação, de modo que fica sempre em pé, como nos esquemas de filtro de EMI; o comentário de layout é `* @xfmr K1 windings=2 core=z`. **Indutores acoplados separados (`cinductor`):** um enrolamento vertical com a barra do núcleo colada nas espiras e o ponto de polaridade logo acima da barra; cada um é um componente independente (posição, giro e espelhamento próprios). O campo *Acoplado com* recebe o nome do outro e `k` o coeficiente; o par sai como dois cartões `L` e um `K<a>_<b> <a> <b> k`, mais `* @kind <id> cinductor` no layout (é isso que impede o editor de fundir os dois no símbolo de transformador). Se os dois declaram o par, vale uma vez só; cada indutor guarda um parceiro (três indutores com acoplamento mútuo entre todos não cabem). A linha tracejada entre as barras, com o `k`, é desenhada pela vista (descritor `link`) e uma caixa do inspetor (*Mostrar a linha de acoplamento*) a esconde. O campo *Acoplado com* aceita **vários nomes** (separados por espaço): o `k` do indutor vale para todos os seus parceiros, e cada par sai uma vez só. No menu de tipos há também **2, 3 e 4 indutores acoplados**: `splitIntoSeparate(id, n)` troca o transformador por *n* indutores acoplados lado a lado, com as indutâncias do transformador (forma por dispersão é convertida), o mesmo `k` entre todos os pares e os fios de cada enrolamento levados aos pinos do indutor correspondente (enrolamentos sem correspondente perdem o fio); um passo de desfazer. Os indutores criados assim nascem só com as linhas entre vizinhos (sem os arcos que cruzam); a caixa *Mostrar também os arcos para os demais indutores* (`showFar`) traz os arcos de volta, e *Mostrar a linha de acoplamento* (`showLink`) esconde todas as linhas daquele indutor. **Choke com espiras separadas:** a linha *Choke de modo comum (Z)* do mesmo menu troca o transformador por dois indutores acoplados deitados (girados 90°, o segundo espelhado), com o parâmetro *Desenho do acoplamento* (`linkStyle`) em **Z**: o Z fica em pé entre as barras de núcleo, o traço de cima sobre uma barra e o de baixo sobre a outra, e acompanha a espira que você mover. Uma espira do choke movida sozinha só desliza no sentido perpendicular ao seu eixo (continua paralela à outra); movidas juntas, ou com o desenho em linha, ficam livres. Os campos de exibição (`showDots`, `showLink`, `showFar`, `linkStyle`) vão no layout em `* @params`. **Menu único de tipos.** O inspetor do transformador e o de qualquer indutor de um grupo acoplado mostram o mesmo menu suspenso, com miniatura e nome em cada linha: *Transformador* (2 a 6 enrolamentos), *Indutores acoplados (separados)* (2, 3 e 4) e *Filtro EMI* (choke de modo comum, Z). Escolher uma linha converte tudo de uma vez, em um passo de desfazer, e o inspetor acompanha o resultado: de transformador para indutores é `splitIntoSeparate`; de indutores para transformador é `joinSeparate(id)` (o grupo ligado por *Acoplado com*, `linkedGroup`, vira um único componente do tipo `link.group.typeFor(n)`, na posição do primeiro indutor; os dois pinos do indutor *j* vão para as portas 2j−1 e 2j, os fios acompanham e as indutâncias, o `k` e a forma vêm junto; um choke volta com o núcleo Z). **Campos do grupo.** Com indutores acoplados o inspetor mostra os mesmos campos do transformador de mesmo número de enrolamentos, com as duas formas e a conversão automática ao vivo (*Modo*: indutâncias e acoplamento, ou dispersão e magnetização): `L_j` e o `k` único são o que fica guardado em cada indutor (a forma escolhida em `form`, que vai no layout em `* @params`); `M`, `Ll_j` e `n_j` são calculados a partir deles pelas mesmas fórmulas do transformador (`link.group.toVirtual` / `fromVirtual`), sem as resistências em série (indutores separados não têm `r_j`). Ao trocar de forma sem digitar nada, o `L` e o `k` guardados não mudam; só o que você digita é reconvertido. Abaixo dos campos há uma linha por indutor (*Indutor 1, 2…*) com **giro** (0°, 90°, 180°, 270°) e **espelhar**, aplicados no mesmo passo de desfazer.

**Chave controlada por tensão (S).** Símbolo de 4 pinos (`n+ n-` nos traços, `c+ c-` do controle à esquerda). Cartão `S<n> n+ n- c+ c- <n>_m` e `.model <n>_m SW(VT= VH= RON= ROFF=)` (padrão 0 V, 0, 1 Ω, 1 MΩ). A condutância vai de 1/ROFF a 1/RON por interpolação logarítmica suave, `s = (1+tanh((vc−VT)/w))/2`, com `w = VH` (mínimo 1 mV): o modelo não tem memória, então VH é lido como meia-largura da transição, não como histerese SPICE. É diferenciável, por isso entra nos três solvers não lineares (ponto de operação, transitório com Newton, AC pequeno-sinal; módulo `assets/js/circuits/switch-model.js`). Limitação: um nó flutuante só com chave aberta e diodo sem capacitância pode oscilar sem amortecimento no transitório; dê CJO ao diodo (o exemplo do conversor buck usa 50 pF).

**`.model` de fabricante e `.subckt`.** Parâmetros desconhecidos de `.model` (RS, VAF, XTI…) são ignorados com aviso `ignored-model-param` (não são reescritos), e `LEVEL` diferente de 1 gera `model-level-approximated`. `.subckt nome pinos… [PARAMS:] p=v… / .ends` e instâncias `X<n> nós… nome [p=v…]` são expandidos antes da leitura (nós internos e elementos recebem o sufixo/prefixo da instância); o diagrama mostra o circuito já achatado. O pré-processador é compartilhado com o motor (`assets/js/circuits/netlist-expand.js`) e aceita: parâmetros com valor padrão (os padrões enxergam as sobrescritas da instância), `.param` global ou dentro do subcircuito, expressões `{…}` ou `'…'` (sufixos SPICE, `+ - * / ^ **`, `pi`, `abs sqrt exp ln log log10 sin cos tan asin acos atan atan2 sinh cosh tanh min max pow floor ceil int sgn`; sem `eval`), definições aninhadas (visíveis só dentro da externa), `.global`, `.include "arq"` e `.lib "arq" seção` / `.lib seção … .endl`. Os arquivos de biblioteca vêm de um mapa `{nome: texto}` (`files`, procurado pelo nome-base; sem sistema de arquivos nem rede); sem o arquivo, o erro é explícito (`include-unavailable`/`include-not-found`/`lib-section-not-found`). Não suportado (sempre relatado): fontes B, `.func`, `.if`, `.control`, expressões condicionais, parâmetro de subcircuito sem padrão. `runCircuitAnalysis({kind, netlist, files})` aplica a mesma expansão antes de qualquer análise.

**Coluna de pastas (aba Pasta, à esquerda).** Ao lado de Componentes há a aba Pasta, com o mesmo fluxo do EEVL Scripts (File System Access, só Chromium): Abrir pasta, handle guardado no IndexedDB e "Reabrir <nome>" após recarregar (o `requestPermission` precisa de um clique), atualização ao voltar o foco e botão Atualizar. Todos os arquivos de netlist/biblioteca da pasta (`.cir .sp .spice .net .ckt .txt` e `.lib .inc .mod .sub .subckt .lb`, até 6 níveis, 400 arquivos, 256 KB cada e 8 MB no total) são lidos para um mapa `{caminho: texto}` que vira o `files` de `.include`/`.lib`, tanto ao digitar na netlist quanto ao abrir um arquivo. Clique num circuito abre no editor (um passo de desfazer); clique numa biblioteca lista os subcircuitos que ela define (os aninhados não, pois só existem dentro do pai); clique num subcircuito insere `.include "<arquivo>"` (uma vez) e `X<n> X<n>_<pino>… <nome>` antes do `.end`, tudo num único passo de desfazer, e o diagrama passa a mostrar o subcircuito achatado com os pinos nomeados `X<n>_<pino>` para ligar. Nomes-base repetidos em pastas diferentes são avisados (vale o primeiro). Sem pasta aberta, um `.include` é erro explícito, nunca ignorado. Com a pasta aberta, **Salvar na pasta** grava a netlist (com os comentários de layout, igual ao Salvar da barra) sobre o arquivo aberto a partir da pasta ou, se não houver, pede um nome (pode citar subpasta, ex.: `filtros/emi.cir`; sem extensão vira `.cir`); **Salvar na pasta como…** sempre pede o nome. Um nome que já existe pede confirmação para substituir e nomes inválidos são recusados. Nada sai do navegador.

**`.step`, `.meas`, `.ic` e `.nodeset`.** Cartões de execução (`assets/js/circuits/netlist-directives.js` e `measure.js`), digitados na netlist, guardados como escritos em `meta.analysis.directives` (voltam na netlist, na ordem, e fazem ida e volta) e entregues a toda análise. `runCircuitAnalysis` os trata antes dos solvers: `.step [lin|dec|oct] [param] <nome> <ini> <fim> <passo|pontos>` ou `.step <nome> list v1 v2…` varre um `.param` (reexpandindo a netlist a cada valor, e `.param` dependentes acompanham) ou o valor de um elemento R/C/L/V/I (`.step R2 1k 3k 1k`; em V/I vale o DC; fonte só de forma de onda é erro). O diagrama do editor guarda números, então lá se varre o elemento; `.step param` exige `.param` na netlist e dá erro claro se não houver. Um só `.step`, até 200 valores. A resposta traz `steps` (`runs: [{value, result, measures}]`), e o editor desenha uma curva por valor (`<sinal> [<nome>=<valor>]`), mostra uma coluna por valor no ponto de operação e uma tabela de medidas lado a lado. `.meas <tran|dc|ac> <nome> <MAX|MIN|PP|AVG|RMS|INTEG> <sinal> [FROM=][TO=]`, `FIND <sinal> AT=<x>`, `WHEN <sinal>=<valor> [RISE|FALL|CROSS=n]` e `TRIG … TARG …` (atraso); sinais `v(n)`, `v(a,b)`, `i(fonte)` em tran/dc e `vdb(n)`, `vm(n)`, `vp(n)` em ac; AVG/RMS/INTEG exatos para sinais lineares por partes; sem aritmética entre sinais. Uma medida que falha mostra o motivo, sem inventar valor. `.ic v(nó)=V` segura o nó em V no ponto de operação de t = 0 do transitório (uma fonte ideal só nesse ponto; com `UIC` ou `IC=` de capacitor no mesmo nó há conflito, dito com clareza: use um ou outro). `.nodeset v(nó)=V` só dá o palpite inicial do Newton do ponto de operação e da varredura DC (nunca é restrição; nó desconhecido é ignorado). Código: `experiments/circuit-editor/folder-panel.js` (DOM) e `folder-core.js` (puro, testado em `tests/circuit-editor-folder.test.mjs`).

**Mostrar na tela.** Cada parâmetro tem uma caixa ao lado do campo (como a coluna *Display* do PSIM): marcada, o rótulo do símbolo mostra `parâmetro=valor`. Fica em `display.params` no documento e em `* @display <id> show=<param>,<param>` no texto. As caixas *Mostrar nome/valor* continuam valendo para as fontes; o nome do modo (SIN, PULSE...) não é mais impresso, pois o símbolo já mostra a forma de onda.

## Biblioteca de exemplos

O seletor **Exemplos…** da barra de ferramentas (oculto em telas estreitas, onde fica só o botão de exemplo simples) abre circuitos prontos: filtro RC (AC), divisor com medidores, retificador de meia onda, RLC com degrau, TBJ com polarização fixa, amplificador inversor com amp-op, fontes dependentes e quatro amplificadores baseados nos presets dos laboratórios TBJ/FET (TBJ NPN e PNP, MOSFET de enriquecimento e depleção). Os exemplos de laboratório preservam topologias, valores e modelos de transistor representativos dos presets indicados; foram adaptados como netlists SPICE independentes para o simulador. São abertos com posicionamento automático como **uma** alteração desfazível; o tipo de análise do exemplo já fica selecionado. `tests/editor-examples.test.mjs` confere que todos leem sem erro, rodam e batem com o cálculo à mão nos casos de referência.

## Barra de edição compartilhada

EEVL Spice e Fast Sim compartilham os controles de edição e seus atalhos. Desfazer e refazer ficam no menu de opções em todas as larguras. Os controles de giro e espelhamento na barra aparecem durante o posicionamento de um componente; as ações para objetos selecionados permanecem no menu de contexto. A lixeira não aparece na barra. No computador, o menu de contexto da área vazia reúne afastar, aproximar e ajustar à janela; no celular, o zoom usa a pinça e ajustar à janela também tem um botão na barra.

No computador, o resumo junto ao botão de simulação mostra o tempo final em transitório, as frequências inicial e final em AC ou o parâmetro/fonte e os limites da varredura DC. O Spice inclui a unidade da fonte quando é conhecida; o FastSim não atribui unidades aos parâmetros genéricos. Número e unidade ficam separados, com o prefixo junto da unidade (por exemplo, `10 ms` e `1 MHz`). No modo contínuo, o resumo do tempo indica duração ilimitada. O texto é atualizado ao editar as configurações e não ocupa espaço na barra do celular.

Nos campos numéricos do Spice, `M` significa mega, `m` significa mili e `u` significa micro, apresentado como `μ`. A netlist mantém a convenção SPICE: `Meg`/`meg` significa mega e tanto `M` quanto `m` significam mili. Ao salvar valores numéricos da interface na netlist, o serializador usa `meg` para mega e `m` para mili; netlists abertas continuam interpretadas conforme SPICE.

O Canvas informa quais ações estão disponíveis. Girar e espelhar atuam sobre componentes selecionados ou sobre o componente em processo de inserção. Excluir também atua sobre fios selecionados. O histórico é atualizado após concluir uma operação composta, como colar ou conectar uma porta a um fio. As regras de conexão continuam no adaptador de cada domínio.

## Desenho no Canvas

### Workspace compartilhado

Os dois aplicativos consomem `assets/js/ui/canvas-workspace.js`, `assets/js/ui/doc-tabs.js` e os controles em `assets/js/editor/view/`. Na barra do Canvas, **…** e Salvar antecedem Selecionar; o menu textual mostra o nome da aba e reúne Novo, Abrir, Salvar, Salvar como, Renomear, Duplicar, **Exportar figura** e Fechar aba. A exportação de seleção fica desabilitada quando não há seleção. Duplicar cria uma aba independente sem vínculo com o arquivo de origem; Renomear altera o nome da aba e desvincula o arquivo anterior, sem renomeá-lo no disco. Salvar e Salvar como usam o seletor de arquivos quando disponível; caso contrário, iniciam um download, com escolha de nome em Salvar como. Edições feitas enquanto um salvamento está em andamento continuam marcadas como não salvas. Idioma e tema ficam no menu de configurações do cabeçalho, junto ao seletor de exemplos. Cada aba guarda o documento, o histórico, a seleção e a vista do Canvas. Ao fechar uma aba modificada, o diálogo oferece Salvar, Descartar e Cancelar.

O menu de contexto de cada aba usa o componente compartilhado também usado no Scripts: botão direito, Shift+F10, tecla de menu ou toque longo abrem as ações de mover, salvar, salvar como, renomear, duplicar, fechar e fechar outras. As abas podem ser reordenadas por arrasto com mouse ou Ctrl+Shift+setas; o botão do meio fecha a aba. Fechar outras verifica cada aba modificada e interrompe a operação se o usuário cancelar ou o salvamento não for concluído.

O botão de nova aba fica logo após a última aba enquanto elas cabem na faixa. Quando não cabem, a faixa rola horizontalmente sem exibir uma barra de rolagem, o botão de nova aba permanece acessível e o botão de lista mostra todas as abas, com a aba ativa e as modificadas identificadas. Escolher uma aba pela lista a coloca à vista; a lista desaparece quando todas voltam a caber.

No menu de contexto do fundo do Canvas, **Mostrar régua** alterna réguas em milímetros e limites cinza pontilhados; **Adicionar área de desenho** oferece IEEE de uma coluna (88,9 × 216 mm), IEEE de duas colunas (182 × 216 mm) ou tamanho personalizado (de 1 a 2000 mm), configurado em janela móvel. Cada área é criada na posição escolhida e pode ser movida pela alça ou pelas setas do teclado, e excluída pelo menu de contexto da alça ou pela tecla Delete quando ela tem foco. Excluir uma área não altera os componentes. Sua origem se alinha à grade, preservando as medidas exatas; a origem das réguas acompanha a área selecionada. A escala visual é de 96 unidades do Canvas por polegada (25,4 mm); não depende do tamanho físico do monitor. Cada aba mantém suas próprias guias enquanto está aberta; elas não são gravadas no arquivo do projeto e não aparecem na exportação. O limite de altura é uma referência configurável; as regras do periódico e o espaço para a legenda devem ser considerados. O menu de contexto dos objetos selecionados também oferece exportação da seleção em SVG ou PNG.

O menu de contexto da alça exporta a área em SVG ou PNG. O conteúdo é limitado ao retângulo e o espaço transparente externo é aparado nos dois eixos; os componentes originais não são alterados. O SVG mantém conteúdo vetorial e registra as dimensões finais em milímetros. No PNG, a janela móvel permite 300, 600 ou 1200 DPI, calculando os pixels a partir das dimensões físicas e registrando a resolução no arquivo; imagens acima de 8192 pixels por eixo ou 32 milhões de pixels são recusadas. Para calcular o recorte, uma renderização transparente é amostrada em até 2 pixels por unidade, limitada a 4096 pixels por eixo e 12 milhões no total; portanto as bordas do recorte têm precisão de um pixel dessa amostragem. Uma área sem conteúdo visível não gera arquivo. Fontes usadas em textos dependem das fontes disponíveis no programa que abrir o SVG.

Após a exportação, uma mensagem informa quando a amostragem detecta conteúdo visível atravessando os limites da área.

O menu de desenho inclui Texto e Imagem. Abaixo das ferramentas, controles visuais alteram o objeto selecionado ou os padrões da ferramenta ativa. Cores usam a paleta básica do Apresentador. Fonte é apresentada na própria família, tamanho usa lista com botões +/− e estilos de linha mostram amostras. As escolhas de cada ferramenta persistem localmente quando o navegador permite. O menu de contexto de uma nota também abre o seletor de fonte.

Cor do traço, preenchimento, estilo e espessura têm submenus visuais recolhidos, abertos por clique; cada linha mostra uma amostra da escolha atual. Após desenhar, alterar uma propriedade também atualiza o objeto selecionado da ferramenta ativa e conserva o padrão para o próximo desenho desse tipo.

Caixas e círculos têm um submenu de opacidade com amostras de 25%, 50%, 75% e 100% (padrão). A opacidade afeta o objeto inteiro, incluindo traço e preenchimento.
O submenu **Contorno** de caixas e círculos também permite ocultar a linha; o preenchimento permanece independente.

A lista começa por Texto, Linha, Seta, Caixa e Círculo; Caneta, Marca-texto e Imagem aparecem depois. Clicar novamente no botão de desenho fecha o menu. Setas têm estilos independentes no início e no fim: sem ponta, aberta, fechada ou bolinha preenchida. Pontas fechadas e bolinhas usam a cor do traço. Nos desenhos, Ctrl ativa o encaixe à grade ao desenhar, mover ou redimensionar; sem Ctrl o ajuste é livre em unidades do Canvas. Shift trava linhas e setas em múltiplos de 45° e mantém caixas quadradas, durante criação ou redimensionamento. Caixas possuem arredondamento configurável, com raio padrão de 8 unidades do Canvas, limitado à metade do lado menor.

Ao escolher uma ferramenta de desenho que usa esses modificadores, uma dica traduzida mostra os atalhos aplicáveis por três segundos.

Objetos selecionados mostram alças de redimensionamento. Linhas e setas têm alças nas extremidades, notas têm alças de largura e imagens preservam a proporção por padrão. Shift permite ajustar os eixos da imagem independentemente. Um arraste corresponde a uma entrada de histórico; Esc cancela. Notas preservam a fonte e o tamanho durante o ajuste da largura.

Imagens PNG, JPEG, WebP e GIF locais são incorporadas ao projeto como dados, com limite de 10 MB por imagem. A exportação incorpora esses dados e os símbolos locais. O PNG usa o mesmo enquadramento do SVG, limitado a 8192 pixels por eixo e 32 milhões de pixels para controlar memória.

Com o canvas focado, Ctrl+V cola uma imagem raster da área de transferência no centro da vista, selecionada e com uma entrada de desfazer. Se não houver imagem, cola os componentes copiados no próprio editor; campos de texto conservam sua colagem normal. Se outra aba estiver ativa ao término da leitura, a inserção é cancelada.

No EEVL Spice e no Fast Sim, **Texto** insere uma nota na posição escolhida. O menu **Ferramentas de desenho** tem **Caneta**, **Marca-texto**, **Linha**, **Seta**, **Caixa** e **Círculo**. Pressione e arraste para desenhar com mouse ou toque. Use o Ponteiro para selecionar, mover ou excluir. Cada desenho entra no histórico de edição e acompanha o projeto ao salvar e reabrir. Caixas podem demarcar regiões atrás do circuito ou diagrama.

Para caixas e círculos, o menu apresenta contorno, espessura, cor do traço, cantos (somente caixas), preenchimento e transparência nessa ordem. As escolhas de espessura são 1, 2, 4 e 6; a espessura inicial de novos traços é 2 e a do marca-texto é 6, respeitando preferências já salvas. Os quatro ícones de transparência aplicam opacidades de 13%, 25%, 50% e 100%. As pontas inicial e final são propriedades de setas. Valores diferentes salvos em desenhos anteriores permanecem intactos.

Um duplo clique com o botão esquerdo em uma área livre do Canvas também abre a edição de texto. No menu de desenho, quando Texto está ativo ou uma nota está selecionada, botões com ícones configuram negrito, itálico, sublinhado e alinhamento à esquerda, centralizado, à direita ou justificado. A justificação distribui os espaços em linhas intermediárias quebradas pela largura da caixa; a última linha de cada parágrafo conserva o alinhamento à esquerda. A cor aparece como **Cor do texto**.

Selecione dois ou mais objetos gráficos e use **Agrupar desenhos** no menu de contexto. Selecionar um membro seleciona o grupo inteiro para mover, copiar ou excluir. **Desagrupar desenhos** e as opções de levar para frente ou para trás também ficam no menu de contexto e têm ícones. O grupo pode incluir texto e imagens; componentes do modelo não são agrupados. Agrupar, desagrupar e mudar a ordem podem ser desfeitos e são preservados no projeto.

Notas aceitam texto e trechos LaTeX delimitados por `$`. Por exemplo, `Divisor: $\\frac{1}{2}$` mostra a palavra e a fração na mesma nota. Ao editar, a caixa se expande para mostrar o texto fonte, sem modificar a largura da nota; conteúdo maior que a área disponível pode ser percorrido. Uma fórmula inválida continua legível como código. A exportação SVG do EEVL Spice inclui os desenhos e as fórmulas vetoriais.

## Copiar, colar, duplicar e recortar

Com os componentes selecionados: **Ctrl+C** copia, **Ctrl+V** cola, **Ctrl+D** duplica e **Ctrl+X** recorta (também no menu de contexto: Copiar, Duplicar e, no fundo da folha, Colar). A área de transferência é interna ao editor: leva os componentes (tipo, posição, giro, espelho, parâmetros) e os fios que ligam dois deles; as cópias ganham nomes novos, entram deslocadas duas casas da grade a mais a cada colagem e ficam selecionadas. Cada colagem é **uma** entrada de desfazer. Rótulos de rede mantêm o nome, então um rótulo colado continua ligado à rede de mesmo nome.

## Diodo Zener (ruptura reversa)

O diodo ganhou os parâmetros de modelo **BV** (tensão de ruptura, V; 0 = sem ruptura) e **IBV** (corrente na ruptura, padrão 1 mA), escritos no cartão `.model D(IS= N= BV= IBV=)`. Com BV > 0 o símbolo ganha o traço dobrado do Zener e o valor mostra `BV …V`. O motor soma à corrente do diodo o termo `-IBV·exp(-(v+BV)/(n·Vt))` (contínuo, com a mesma continuação linear do expoente direto e limitação de passo de Newton espelhada), de modo que a corrente reversa em `v = -BV` é cerca de `-IBV`, como no SPICE. Vale em ponto de operação, varredura DC, AC (condutância no ponto de operação) e transitório; a capacitância de junção não inclui a ruptura. A conferência é contra a solução por bisseção da equação do circuito (`tests/zener-breakdown.test.mjs`); não houve comparação com ngspice. Como o Newton para com `reltol` 1e-3 na tensão, em grampeamentos muito íngremes (dezenas de mA) o erro é de décimos de milivolt.

O exemplo *Regulador Zener em derivação* está na biblioteca de exemplos. A correção de posicionamento automático que o exemplo revelou (um terra colocado sobre o pino de outro componente unia redes) vale para qualquer netlist aberto.

Atalhos dos arquivos: **Ctrl+S** salva o netlist, **Ctrl+O** abre um arquivo e **Ctrl+Shift+E** exporta o SVG (substituem os diálogos próprios do navegador).

**Importar LTspice `.asc`.** O seletor de arquivos também aceita os esquemas ASCII gerados pelos laboratórios de amplificadores TBJ e FET. O conversor preserva fios, cruzamentos, pinos, rótulos e modelos BJT/MOSFET no subconjunto implementado. Ele rejeita símbolos e diretivas fora desse formato e ignora `.temp`/`.options` com aviso. Para JFET nível 1 `B=1`, o canal quadrático usa o MOS1 existente (`KP=2·BETA`), enquanto duas junções de diodo representam fuga e capacitâncias de depleção porta-fonte/porta-dreno em CC, CA e transitório. Isso expande o componente gráfico em três elementos de netlist, com mudança do identificador `J` para `M`. `B≠1`, impacto de ionização, condições térmicas não padrão e outros efeitos fora do mapeamento são rejeitados ou avisados, conforme o parâmetro. Veja o contrato e limites em [API.md](API.md#importação-dos-esquemas-ltspice-dos-laboratórios).


**Padrões e celular.** A simulação padrão é no tempo (transitório); o ícone do ponto de operação é uma parábola com o ponto destacado. No celular, tocar num componente (ou rótulo de rede) mostra embaixo o botão *Propriedades*, que abre o inspetor sem pressão longa. O ponto de polaridade de R, C e L é pequeno e sólido.

## Auto-layout (`assets/js/editor/auto-layout.js`)

Módulo compartilhado e independente de domínio: `autoLayout({registry, netlist, previous, positions, options}) -> {document, stats, warnings}` gera (ou atualiza
incrementalmente) um `eevl-editor-document` a partir de uma netlist (`{components:[{id,type,params,ports:{porta:rede}}]}`) e de um registro com descritores. O
resultado é conferido com `computeNets`: a partição dos pinos tem de ser a da netlist (senão `Error`). Também exporta `GridRouter`, `layoutMetrics`
(fios, junções, comprimento, curvas, cruzamentos) e `bodyOverlaps`. O adaptador do Fast Sim é `assets/js/fastsim/netlist-diagram.js`
([FAST-SIM-TEXT.md](FAST-SIM-TEXT.md) seção 7).

**Método.** Colocação: camadas da esquerda para a direita; arestas = redes de sinal (driver → consumidores) e, em cada grupo físico, a árvore de busca em largura a
partir de uma fonte; ciclos (realimentação) são quebrados por DFS e a rede de volta recebe rótulos; colunas = caminho mais longo, linhas ordenadas e alinhadas pelos
pinos dos vizinhos, tudo na grade de 10. Terra: um símbolo por pino. Rótulos (tipos com `netLabel`, achados no registro; no Fast Sim um só, `label`, com porta curinga `any`): redes de sinal para trás,
mais longas que 420, ou que cruzariam mais de 2 fios; domínio sem rótulo (mecânico) sempre roteia. Incremental: componentes que existem em `previous` mantêm
posição (`positions`, a seção `layout` do texto, vence), redes cujos pinos, posições e ligações não mudaram mantêm fios/junções/rótulos, só as demais são
removidas e re-roteadas; componentes novos vão para o anel livre mais próximo dos vizinhos.

**Reuso (inventário e decisão).** `schematic/layout.js` (`layoutElectrical`, vendor `layoutSchematic`): só R/L/C/V/I/D de dois terminais, lança nos demais tipos;
não serve a blocos de sinal nem multiportas. `schematic/routing.js` (`routePair`/`routeNets`): A* em grade de visibilidade, par a par, sem cruzar nenhum outro fio,
`null` na falha, sem junções. `view/wire-route.js` (`routeOrthogonal`): candidatos reto/L/Z com A* de reserva, cruza outros fios, par a par. O roteador do gerador de
exemplos (`scripts/build-fastsim-examples.mjs`: A* em células de 10 px, penalidades de curva/cruzamento/proximidade, uma árvore por rede, junções nas ramificações,
cruzamentos só perpendiculares em fio simples) é o único que lida com redes multipino e produz junções; foi **movido** para `GridRouter` (o gerador o importa e os
JSON dos exemplos ficam byte a byte idênticos, `--check`). Padrão `router:'grid'`; `router:'pair'` liga os pinos de cada rede par a par com `routeOrthogonal` (reuso do
roteador do editor). Métricas (`tests/fastsim-autolayout.test.mjs`, exemplos reconstruídos só da netlist, sem layout):

| caso | roteador | comp. total | curvas | cruzamentos | tempo |
|---|---|---|---|---|---|
| inverter-motor (97 comp.) | grid | 6730 | 49 | 1 | 254 ms |
| inverter-motor | pair | 6820 | 43 | 5 | 190 ms |
| buck-submodel (20) | grid | 2020 | 17 | 1 | 47 ms |
| buck-submodel | pair | 1942 | 18 | 3 | 28 ms |
| 25 netlists aleatórias | grid | 26200 | 223 | 1 | |
| 25 netlists aleatórias | pair | 25998 | 254 | 12 | |

Ambos preservam a conectividade e não sobrepõem corpos; `grid` cruza muito menos (o `pair` admite cruzamentos) e gera junções, `pair` é um pouco mais rápido e
curto. Limitações: sem otimização global de cruzamentos de colocação (heurística de baricentro); redes mecânicas longas não têm rótulo; pinos fora da grade de 10
(`thyristor.g`) são ligados por um trecho extra ao longo da borda.

### Shared application shell and figures

The editor shell, mobile controller and stylesheet live in `assets/js/ui/editor-shell.js`, `assets/js/ui/editor-mobile.js` and `assets/css/editor-shell.css`. Circuit Editor and Fast Sim use them directly; the Fast Sim supplies its own storage key and panel dimensions. The figure panel and its rendering dependencies live in `assets/js/ui/figures/`, with separate figure-window channels for the two editors. Legacy entry points re-export shared implementations for compatibility. The Fast Sim numerical engine is unchanged.
# Representação do resistor no editor de circuitos

O resistor oferece as representações em zigue-zague e retangular. Ambas usam
os mesmos terminais e o mesmo modelo linear ideal, descrito por `v = R i`,
com `R` em ohms. O valor deve estar entre 1e-6 e 1e12 ohms. A representação
é registrada no documento e, ao exportar uma netlist com layout, no comentário
`@params`; sem comentários de layout a netlist SPICE conserva o comportamento
elétrico, mas não conserva a representação. Circuitos antigos usam zigue-zague.

Os transistores BJT e MOSFET podem ser desenhados com ou sem círculo. O amp-op
pode ser desenhado com ou sem os sinais de entrada; ocultar esses sinais não
inverte nem troca os terminais. Essas escolhas também são salvas como layout e
não modificam as equações, conexões ou valores dos componentes.

Capacitores admitem placas paralelas ou marca de polaridade; indutores admitem
desenho com núcleo de ar ou magnético. Esses símbolos não acrescentam polaridade,
perdas, saturação nem histerese: usam os modelos ideais `i = C dv/dt` e
`v = L di/dt`, com C em farads e L em henrys. O capacitor pode receber tensão
inicial em volts e o indutor corrente inicial em amperes.

O diodo pode mostrar símbolo comum, Schottky, Zener ou TVS, independentemente
dos parâmetros do modelo SPICE. A escolha visual não ajusta corrente de
saturação, fator de idealidade ou tensão de ruptura; em particular, o desenho
Zener ou TVS não habilita ruptura por si só. O modelo possui uma única junção,
portanto o símbolo TVS não implementa um dispositivo bidirecional. No modo
automático de circuitos antigos, BV positivo mostra o símbolo Zener. O modelo
e seus limites são descritos em [NONLINEAR-DC.md](NONLINEAR-DC.md).

O nível **Modelo SPICE da pasta** para diodos usa a pasta aberta no editor.
O inspetor lista definições globais `.model ... D` que o simulador consegue
interpretar no circuito atual; nomes ambíguos, modelos dentro de subcircuitos
ou seções `.lib` e arquivos com nome incompatível não são oferecidos. Após
aplicar, a netlist usa `.include` e o nome do modelo externo. Os parâmetros
locais ficam desabilitados e são conservados para retornar ao nível
parametrizado. A netlist com layout conserva a referência e os valores locais;
uma netlist sem layout conserva a referência elétrica, mas não os valores locais
inativos; se for convertida de volta ao diagrama, a referência da pasta também
é perdida e o editor usa os parâmetros que conseguiu importar. É necessário reabrir a mesma pasta para resolver o arquivo, inclusive
offline; nenhuma biblioteca pessoal é incorporada automaticamente ao projeto.
O seletor de modelos SPICE da pasta para amp-ops ainda não está disponível.

### Integração pretendida com os laboratórios de transistores

Os links do inspetor abrem os laboratórios, mas ainda não transferem parâmetros.
O laboratório FET usa, no sentido direto e em mA, `I_D = k(2 Vov VDS - VDS²)`
na região linear e `I_D = k Vov²` na saturação. Com k convertido de mA/V² para
A/V², a lei MOSFET nível 1 coincide nesse domínio quando `lambda = 0` e
`KP W/L = 2 k`. O laboratório limita a corrente a zero para `VDS <= 0`; o
motor atual troca dreno e fonte nessa situação. Portanto essa equivalência não
deve ser anunciada como identidade para todas as polarizações. O editor oferece
o modelo do laboratório para ponto de operação, varredura CC, AC e transiente. O limiar e k
(em A/V²) são ajustáveis; W, L e parâmetros do modelo nível 1 não influenciam
esse modelo. AC usa a derivada no ponto de operação e o transiente não inclui
capacitâncias parasitas nem armazenamento de carga. A netlist usa a
extensão EEVL não padrão `.model NMOS/PMOS(EEVLLAB=1 LABVT=... LABK=...)`;
outros simuladores podem recusá-la.

O laboratório BJT calcula a corrente de saturação e a tensão térmica em função
da temperatura e inclui os termos próprios de efeito Early e fuga da junção
coletor-base. Eles não são idênticos aos modelos Ebers–Moll ou Gummel–Poon do
motor. O seletor oferece esse modelo para ponto de operação, varredura CC, AC
e transiente. AC usa a derivada no ponto de operação; o transiente não inclui
capacitâncias parasitas nem armazenamento de carga. IS, BF, BR, temperatura, tensão Early e ICBO
são editáveis; os valores originais do laboratório são 5 fA, 100, 1, 25 °C,
80 V e 5 nA, respectivamente. A netlist usa a extensão não padrão EEVL
`EEVLLAB=1 LABTEMP=... LABVA=... LABICBO=...` no cartão `.model NPN/PNP`;
outros simuladores podem recusá-la. A transferência de parâmetros entre o
editor e o laboratório ainda não existe.

## Diodo simplificado

O nível **diodo ideal com queda e resistência** usa a tensão anodo–catodo `v` em volts, `VF` em volts e `RON` em ohms. A corrente em amperes é `i = max(0, (v - VF)/RON) + gmin*v`, com `VF >= 0`, `RON > 0` e a condutância numérica `gmin` em siemens. No ponto de mudança a derivada é tomada pelo ramo desligado; a análise AC lineariza no ponto de operação. Não há capacitância de junção, recuperação reversa ou ruptura. A topologia escolhida altera apenas o desenho: `VF` e `RON` são definidos pelo usuário.

A netlist registra `.model nome D(EEVLSIMPLE=1 VF=... RON=...)`, uma extensão do EEVL que não é um modelo SPICE padrão e pode não ser aceita por outros simuladores. Os parâmetros do modelo SPICE parametrizado anterior ficam nos comentários de layout para permitir a troca de volta. Para `AREA` diferente de 1, `RON` é dividido por `AREA`.

## Amp-op com ganho e banda

O modelo de um polo representa o ganho de tensão em malha aberta por `A(s) = A0 / (1 + s A0/(2π GBW))`, com `A0 >= 1` adimensional, `GBW > 0` em hertz e polo em `GBW/A0` hertz. O produto ganho-banda é assintótico; para ganho finito, o cruzamento exato de ganho unitário não é igual a GBW. Os terminais de alimentação, saturação, slew rate, ruído, correntes de polarização e polos adicionais não são modelados. O botão de Bode usa os valores exibidos no formulário e abre o painel compartilhado de figuras.

Na netlist, `Ename out 0 in+ in- A0 GBW=frequência` é uma extensão EEVL, não um cartão SPICE padrão. O simulador a expande internamente como uma fonte controlada de corrente, resistor e capacitor de um polo, seguidos por um buffer ideal. A inicialização transitória com UIC não é suportada para esse modelo; use o ponto de operação inicial. O cartão original e os comentários de layout preservam a escolha e o símbolo ao reabrir o circuito.
