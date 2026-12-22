# FastSim e arquivos `.evlm`

O FastSim salva e abre modelos em `.evlm`, a linguagem descrita em [evlm/README.md](evlm/README.md) (versão 1.0, arquivos que começam com
`evlm 1`). Este documento diz como o editor do FastSim lê e escreve esses arquivos. A linguagem em si, os erros do validador e a
representação intermediária estão em [evlm/README.md](evlm/README.md) e nos documentos ao lado dele.

- **Abrir** aceita `.evlm` 1.0 e `.json` (`eevl-fastsim-model`, [FAST-SIM.md](FAST-SIM.md) seção 3).
- Um modelo aberto de um `.evlm` **é o próprio texto**. Ao salvar, as mudanças feitas no diagrama vão para as linhas delas, nos caracteres
  exatos de cada declaração, e o resto do texto (comentários, expressões, formatação) fica como está. Abrir e salvar sem editar devolve o
  arquivo byte a byte. O texto nunca é refeito a partir do modelo.
- Um modelo sem texto ainda (aberto de um `.json`, ou novo) vira um **documento gerado** na primeira vez que é salvo ou que a aba Texto é
  aberta, com posições, fios, rótulos, junções e desenhos. Enquanto ninguém escreve nele, cada salvar o imprime de novo a partir do diagrama.
  Depois que o texto é aplicado ou salvo pela aba Texto, ele passa a ser um documento escrito, e as mudanças do diagrama vão para as linhas
  delas.
- Texto editado na aba Texto e **não aplicado** é o que se salva (Ctrl+S, Salvar, Salvar como, Baixar, pasta), como foi digitado, mesmo com
  erro de sintaxe; o diagrama anterior não o sobrescreve.
- **Simular** roda o documento em memória, sem precisar salvar o arquivo (`assets/js/evlm/fastsim-run.js`): as mudanças do diagrama que
  ainda não estão no texto vão para ele primeiro (sem mudança pendente, o texto, as revisões e o histórico de desfazer ficam como estão), e o
  que roda é o modelo que o texto compila (o mesmo caminho do editor e da IA). Texto da aba Texto não aplicado, uma mudança do diagrama que
  o texto não guarda, um erro de significado, uma linha que o FastSim ainda não roda ou uma seção reservada bloqueiam, com o motivo e a
  linha; uma versão anterior do modelo nunca roda no lugar. Entre duas simulações, se só números mudaram (o valor de um parâmetro, um
  argumento numérico, o tempo final), o modelo da anterior é reaproveitado com os valores novos, em vez de montado de novo; o console diz
  quais. Uma aba de `.json` sem documento roda o modelo do editor.
- A forma de texto anterior (`model … end` com `name`, `title en '…'`, `x = 5 % [V]`, `W1 from … to …`) não é mais lida: o FastSim está em
  desenvolvimento e não mantém compatibilidade com ela. Os exemplos que a usavam foram convertidos.
- Os exemplos embutidos continuam em JSON ou `.evlm`, como estão em `experiments/fast-sim/examples/`.

## 1. API

| Função | Descrição |
|---|---|
| `createEvlmDocument(text, {lang, values})` (`assets/js/evlm/edit.js`) | O documento: o texto, a vista que o editor desenha (`evlmView`), edições por operação, transações, revisões e uma só história de desfazer para texto e diagrama ([evlm/README.md](evlm/README.md), "Texto e editor"). |
| `applyDiagram(doc, model, viewRevision)` (`assets/js/evlm/fastsim-sync.js`) | Escreve no texto as mudanças do modelo do editor desde a vista, como uma transação; recusa tudo, com os motivos, quando alguma não cabe fielmente no texto (seção 4). `diagramSteps(view, model)` dá as operações sem aplicar. |
| `printEvlmModel(model)` (`assets/js/evlm/fastsim-print.js`) | Modelo do FastSim (forma `diagram` ou `netlist`) → `{text, notes}`, só para um modelo que ainda não tem texto. O texto sai pelo formatador (`formatEvlm`); `notes` lista nomes trocados para caberem na linguagem (um id `R-1` vira `R_1`). |
| `parseEvlmModel(text, {lang, values})` (`assets/js/evlm/fastsim-view.js`) | `.evlm` → `{ok, model, errors, warnings}`: o modelo do FastSim em forma `netlist`, com `layout`, `wiring` e `drawings`, para quem só lê ou simula um texto (testes, exemplos). O que o FastSim ainda não roda é erro aqui. |
| `mergeTextIntoModel(model, parsed, {router})` (`assets/js/fastsim/text-model.js`) | Desenha o diagrama de um modelo em forma `netlist`, sem alterar os argumentos. |
| `sameTopology(netlistA, netlistB)` (`assets/js/fastsim/text-model.js`) | Mesmas instâncias, tipos e conectividade (nomes de rede livres; redes de referência fundidas). |

Nada é executado ao ler: os scripts (`` ```evls init|functions|post ``) são texto do EEVL Scripts e o código C fica nos blocos; a execução
continua no runner (Worker, sem `eval`).
O FastSim ainda não simula tudo o que a linguagem 1.0 escreve: bibliotecas (`library`), barramentos (`bus`), `c_function`, `blackbox`,
`enable`, `trigger`, portas fasoriais, portas físicas com `size` maior que 1, `system` e `analysis`. No editor essas linhas são desenhadas
como uma caixa com os pinos e só bloqueiam **Simular** (E116, com a linha); o modelo abre, é desenhado e editado.

## 2. Do editor para o `.evlm`

| Editor (JSON) | `.evlm` |
|---|---|
| `name`, `title`, `description` | `model nome`, `title = text(pt_BR=…, en=…, es=…)`, `description = text(…)` |
| `parameters.x = {value, unit?, description?}` | `x = param(valor, unit='…', label='…')` |
| `constants`, `states` | `const(…)`, `state(…)` |
| `scripts.init/functions/post` | cercas `` ```evls init ``, `` ```evls functions ``, `` ```evls post `` |
| componentes e conectividade do `diagram` | `netlist`: um componente por linha, só os parâmetros diferentes do padrão, na ordem em que o tipo os declara |
| componente `port` | seção `ports` (`electrical`, `mechanical`, `thermal`, `input`, `output`), na ordem do diagrama |
| `simple_c` | o código C numa cerca `` ```c ID `` |
| `Ts = -1` | `Ts=inherit` |
| `simulation` | `simulation = transient(…)` |
| posição, rotação e espelhamento | `layout`: `ID = place(x=…, y=…, rot=…, mirror=true)`; as portas depois dos componentes, pelo nome da porta |
| fios, junções e rótulos de rede | `wires`: `wire(A.p, B.q, via=[x y; …])`, `junction(x=…, y=…)`, `net_label('nome', x=…, y=…)`; a ponta numa porta é o nome da porta, num ponto livre `[x y]` |
| desenhos e notas | `drawings` |
| `external` | `external` com `symbol = box(label=…)` e `pin(side=…, order=…)` |
| `submodels` | `model … end` dentro do modelo |

Nomes das redes: a de um símbolo de terra é `gnd` (uma porta chamada `gnd` é um pino como outro, e a rede dela ganha outro nome, como
`gnd_2`); depois os nomes das portas, dos rótulos de rede e dos medidores com nome; o resto `n1`, `n2`… na ordem de aparição.

## 3. Do `.evlm` para o editor

O modelo compilado vem em forma `netlist`. `mergeTextIntoModel(null, parsed)` desenha o diagrama: com `layout` e `wires` completos, o
desenho guardado é usado como está (nada é re-roteado) e os componentes ficam na ordem do texto; sem eles, o auto-layout compartilhado
(`assets/js/editor/auto-layout.js`, adaptador `assets/js/fastsim/netlist-diagram.js`) posiciona e roteia.

**Perfil unifilar.** Os componentes com `view=uni` são desenhados com as portas de grupo, e os blocos só do desenho (Agrupar, Separar e o
barramento, `assets/js/fastsim/visual-blocks.js`) voltam das suas linhas de `wires`. Onde o texto liga um pino a um condutor (`p=bus.A`) e
nenhum bloco o tira do barramento, é usado um pino livre de um Separar que já está nele, ou um Separar novo. As ligações do desenho, com os
feixes desfeitos, são conferidas com as do texto; se não fecharem, o mesmo circuito é desenhado com os pinos convencionais, com um aviso.

O FastSim ainda não simula tudo o que a linguagem 1.0 escreve. O que ele não lê dá erro E116 com a linha, e o arquivo não abre pela
metade: bibliotecas (`library`), barramentos (`bus`), `c_function`, `blackbox`, `enable`, `trigger` e portas físicas com `size` maior que 1
(e as portas do domínio fasorial, quando ele entrar na linguagem). `analysis` dá aviso E116: o resto do modelo abre.

## 4. Do editor para o texto

Num documento escrito, ao salvar, ao **Gerar do diagrama** e ao abrir a aba Texto, o modelo do editor é comparado com a vista do texto
(`applyDiagram`), nível por nível (o modelo raiz e cada submodelo escrito no texto). Tudo vira uma transação, um só passo de desfazer do texto:

- mover, girar ou espelhar um componente escreve a linha dele em `layout` (uma instância de array, `S(2)`, tem a sua). Num nível que o texto
  não posiciona, o primeiro movimento ou componente novo fixa todos os componentes dele onde o editor os mostra, para que o texto reaberto
  desenhe o mesmo;
- um parâmetro mudado no inspetor vai para a linha do componente como expressão, e num array para a linha do `for`;
- um componente novo ganha a sua linha em `netlist`, com as redes do texto: cada pino ligado a um pino que o texto já tem leva o nome daquela
  rede (`gnd` onde há um símbolo de terra), e um pino solto ou ligado só a componentes novos ganha uma rede nova (`n1`, `n2`…);
- um componente removido leva a sua linha, a de `layout` e os fios dele;
- um componente renomeado troca o nome em tudo o que o associa a ele: a linha dele, a de `layout`, as pontas dos fios, cada `Nome.pino`
  numa expressão (análise, checks, estados) e a cerca de código C do bloco (```` ```c Nome ````). Se um script ou o código de outro bloco
  cita o nome, ou ele aparece sozinho onde não se sabe se é o componente, a renomeação é recusada, para nenhuma associação se perder;
- um componente de outro tipo tem a linha escrita de novo, com as redes dele e os argumentos que o editor manteve; o comentário da linha fica;
- duas redes do texto juntadas por um fio: fica o nome que o texto usa fora dos pinos (`gnd`, a rede de uma porta ou de uma ponta de prova),
  ou o da rede com mais pinos, e os pinos da outra passam a ele;
- uma rede do texto partida em duas no diagrama: a parte com a porta ou a terra, ou a maior, fica com o nome, e os pinos da outra ganham uma
  rede nova na linha deles;
- desenhos e notas: a linha inteira de cada um, acrescentada, trocada ou removida;
- um fio, uma junção ou um rótulo de rede guardado no texto (seção `wires`) movido, acrescentado ou removido escreve a linha dele. Sem seção
  `wires`, os fios são roteados de novo pelo posicionamento automático, e a posição de um símbolo que ele desenha (terra, rótulo) não fica no
  texto (aviso no console);
- um Agrupar, um Separar ou um barramento segue a mesma regra dos rótulos: a linha dele em `wires`. Um pino ligado a um condutor leva o nome
  `bus.A`, e um componente que troca de perfil (`view`) tem a linha escrita de novo, com os pinos do perfil novo. Dois barramentos ligados por
  um condutor só (Separar ligado a Separar) são recusados, porque o texto não tem nome para essa rede;
- um submodelo criado na página (novo ou a partir da seleção) ganha o seu bloco `model`; um renomeado troca o nome na linha `model` e em
  cada instância, e o resto do bloco fica como foi escrito; um apagado leva o bloco;
- fora do diagrama: a tabela de parâmetros (valor, unidade, descrição, linhas novas e apagadas), constantes, estados, pontas de prova, os
  scripts (cada cerca `evls`), a simulação, título e descrição, e o símbolo externo de um submodelo (rótulo, lado e ordem dos pinos), cada
  mudança no seu argumento ou na sua linha. Um parâmetro estrutural (o número de fases, digamos) redesenha o diagrama a partir do texto;
  por isso não se mistura, no mesmo salvar, com mudanças do diagrama.

Depois de escrever, o texto é lido de novo e tem de ter as ligações do diagrama; senão nada fica escrito, e o documento, as revisões e o
histórico de desfazer e refazer ficam como estavam. O que o texto não guarda fielmente é
recusado com o motivo, e nada é salvo: juntar duas redes que o texto usa pelo nome (terra, porta, ponta de prova), religar ou mudar o tipo
de uma instância de array (vêm da linha do `for`), e o código e as listas de pinos de um bloco programável.

## 5. Aba Texto

- **Gerar do diagrama** mostra o texto com as mudanças do diagrama (seção 4). **Aplicar texto** faz do texto a nova revisão do documento e
  redesenha o diagrama a partir dele.
- Com erro de sintaxe, o diagrama fica o da última versão válida, para ver e selecionar; não é redesenhado nem recebe edições.
- Os problemas aparecem em três níveis: sintaxe, significado (o modelo é desenhado e editado mesmo assim) e o que o FastSim ainda não roda
  (só bloqueia **Simular**).

## 6. Ida e volta

- `tests/evlm-fastsim-examples.test.mjs`: todo exemplo `.evlm` abre e salva byte a byte; todo exemplo do FastSim (JSON e `.evlm`) vira um
  documento novo que reabre com o mesmo desenho (posição, rotação, espelhamento, fios e junções), a mesma conectividade, os mesmos
  parâmetros, a mesma simulação e os mesmos scripts; a impressão é estável; os exemplos `.evlm` estão guardados na forma impressa.
- `tests/evlm-fastsim-sync.test.mjs`: em todos os exemplos da linguagem e do FastSim, em todos os níveis (hierarquia, variantes, arrays,
  código C, parâmetros calculados e portas fasoriais), mover um componente muda só linhas de `layout`, e o texto reaberto significa o mesmo,
  desenha o mesmo e salva byte a byte; parâmetros, fios guardados, desfazer e as recusas.

Os testes de simulação dos exemplos `.evlm` (`fastsim-nlss`, `fastsim-synchronous-generators`, `fastsim-linear-systems`, `fastsim-text-model`
e outros) leem os arquivos com `parseEvlmModel`, por `tests/helpers/fastsim-examples.mjs`.
