# Linguagem `.evlm`: referência para escrever modelos

Estado: **sintaxe congelada como candidata à versão 1.0** (19/12/2026). Segue a [padronização](PROPOSTA-PADRONIZACAO.md). O FastSim
abre e salva `.evlm` 1.0 ([FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md)); a simulação ainda não cobre tudo o que a linguagem escreve.
Página de demonstração com cores: `experiments/evlm-demo/index.html`. Exemplos completos: [examples/pll_lab.evlm](examples/pll_lab.evlm) e
[examples/buck_isr.evlm](examples/buck_isr.evlm).

O `.evlm` tem especificação própria, independente do FastSim: o mesmo arquivo pode alimentar outros motores de simulação. A ordem
de execução entre taxas de amostragem e a transição entre elas são regras de cada motor, não da linguagem.

Este texto também é o guia para IAs que escrevem modelos: as regras abaixo bastam para produzir um arquivo válido. O plano de
implementação está em [PLANO.md](PLANO.md); a gramática formal, em [GRAMATICA.md](GRAMATICA.md); os componentes, com
pinos e parâmetros, em [catalog.json](catalog.json) (gerado do editor, nunca editado à mão); o modelo expandido, independente do
simulador, em [IR.md](IR.md).

## 1. Regras de ouro (para quem escreve, pessoa ou IA)

1. **Toda linha é `nome = tipo(argumentos)`.** Portas, parâmetros, componentes, fios, desenhos e símbolo seguem a mesma forma. Primeiro
   os argumentos posicionais que o tipo aceita, depois os nomeados (`chave=valor`), como no Python. Dentro de `()`, `[]` e `{}` a linha
   pode quebrar à vontade, com vírgula final opcional e comentários entre os argumentos, sem `...`.
2. **Cada informação num lugar só.** As portas ficam só em `ports` (o cabeçalho é só `model nome`); o número de entradas e saídas sai
   das listas `inputs` e `outputs`; ganhos e períodos usados no código vêm de `parameters` e do `Ts` efetivo, **nunca escritos como
   números dentro do C ou do script**. Passe cada parâmetro com o seu nome (`args=[Kp, Ki, Ts]` e `Kp*vq` no script), não um vetor
   indexado (`P(1)`), para não trocar a ordem.
3. **Escreva só o que define a simulação:** `ports`, `parameters`, scripts, `netlist`, `simulation`, `checks` e, se precisar,
   `requirements` e `analysis`.
   **Sempre escreva `checks`:** é a prova de que o modelo faz o que promete.
   **Não escreva `layout`, `wires` nem `drawings`**: o desenho é opcional; a página posiciona e roteia sozinha, e a pessoa ajeita e salva.
4. **Use pinos nomeados** na netlist: `R1 = resistor(p=a, n=gnd, R=1e3)`, nunca posicionais.
5. **Referências sem aspas, texto com aspas.** Nomes de redes, sinais, parâmetros e funções vão sem aspas (`fn=srf_pll`, `args=[P, Ts]`,
   `out=vo`); só texto livre e nomes de arquivo vão entre aspas simples (`label='Ganho'`, `file='limit.c'`). Assim o validador confere
   cada nome.
6. **Valores são expressões do EEVL Scripts:** `1e3`, `[1 2; 3 4]` (matriz de números), `sqrt(2)`, `Rs*2`, `true`. **Toda lista usa
   colchetes:** de números (`[1 2; 3 4]`), de nomes (`[P, Ts]`) ou de textos (`['srf', 'dsogi']`). Chaves só nas associações dos
   blocos programáveis (`{vo: adc}`). Números em notação científica (`10e3`, não `10k`).
   **Colchetes dependem do lugar:** num argumento de bloco, `args=[P, Ts]` é uma lista de dois itens separados, mesmo que `P` seja
   uma matriz; dentro de uma cerca `evls`, `A = [P, Ts]` é a concatenação de matrizes do EEVL Scripts.
7. **Palavras no lugar de números mágicos:** `inherit` (herdar o período), `continuous`, `auto` (passo automático), `none`, `inf`, e as
   opções fixas da linguagem (`hold`, `reset`, `rising`, `falling`, `both`, `left`, `right`, `top`, `bottom`). `gnd` e `0` são a
   referência elétrica.
8. **Todo código vai entre cercas** (`` ```evls init `` … `` ``` ``, `` ```c PI1 `` … `` ``` ``). Dentro da cerca o texto é literal:
   `end`, `%` e aspas pertencem ao código, não ao `.evlm`.
9. **Base64 e hashes (`sha256=`) são calculados pela página:** não os invente; tokens nunca vão no arquivo. Escreva o código-fonte C; a página compila.
10. **Nomes de rede** (`a`, `vo`, `n1`) ligam pinos: o mesmo nome = o mesmo nó.
11. **Comentários** começam com `%` e vão até o fim da linha (fora das cercas e das aspas). Blocos fecham com `end`; o recuo é livre.
12. **Valide antes de simular:** o validador aponta cada erro com código, linha, coluna e a correção sugerida (seção 4).

### Os sinais da linguagem

| Sinal | Uso |
|---|---|
| `()` | Chamadas e agrupamento |
| `[]` | Listas, vetores e matrizes |
| `{}` | Associações com nome (`{vo: adc}`) |
| `=` | Atribuição e argumento nomeado |
| `==` | Comparação |
| `:` | Associação entre nomes, dentro de `{}` |
| `%` | Comentário até o fim da linha |
| `end` | Fim de seção ou bloco |

## 2. Estrutura do arquivo

```
evlm 1   % EEVL 1.1.183                       ← versão do formato; o comentário depois é livre
model nome                                    ← o modelo principal; as portas do bloco são as de `ports`
  title = text(pt_BR='...', en='...')         ← título e descrição por idioma
  description = text(pt_BR='...')
  authors = [person('Nome', institution='...', orcid='...'), 'Outra Pessoa']   ← quem fez o modelo ou o trabalho; opcional, só informação
  version = '1.0.0'                            ← versão do modelo, texto livre; opcional
  license = 'CC-BY-4.0'                        ← licença do modelo, não a do EEVL; opcional
  publication = paper(authors='Nome; Nome', title='...', year=2027, venue='...', volume='...', number='...', pages='...', doi='...', url='...', repository='...')   ← o trabalho que o modelo acompanha; opcional
  references = works('AUTOR. Título. Ano. DOI: ...')   ← os trabalhos a citar por quem usa o modelo; opcional, só informação
  provenance = source(library='...', ...)       ← de que biblioteca o modelo foi copiado (docs/EVLIB.md); só informação
  tested = eevl(version='1.0.0', date='2026-12-23')   ← com que versão do EEVL o autor simulou o modelo, e quando; opcional, só informação
  lib = library('caminho.evlib')              ← biblioteca de componentes .evlib usada por referência (arquivo ou link)
  files ... end                               ← .h, .c e .wasm por link
  ports ... end                               ← tipo de cada porta
  requirements ... end                        ← condições dos parâmetros, conferidas antes de simular
  constants ... end                           ← valores fixos, fora da janela do bloco
  parameters ... end                          ← valores e campos da janela do bloco
  states ... end                              ← estados iniciais dos blocos script
  scenarios ... end                           ← conjuntos de valores dos parâmetros, só no modelo principal
  probes ... end                              ← pontas de prova
  ```evls init ... ```                        ← script de inicialização
  ```evls functions ... ```                   ← funções usadas pelos blocos script/nlss
  ```evls post ... ```                        ← script depois da simulação
  netlist ... end                             ← instâncias
  variants parâmetro case ... end             ← implementações alternativas
  simulation = transient(...)                 ← simulação no tempo
  analysis = ac(...)                          ← análise padrão, se não for a simulação no tempo
  checks ... end                              ← resultados esperados, conferidos depois de simular
  external ... end                            ← símbolo do bloco
  layout ... end                              ← opcional: posição dos componentes
  wires ... end                               ← opcional: fios, junções, rótulos
  drawings ... end                            ← opcional: desenhos e notas
  model sub ... end                           ← submodelos (portas no `ports` dele)
  ```c BLOCO``` / ```c file=x.c``` / ```base64 file=x.wasm sha256=...```   ← código C e binários
end
```

A ordem é livre; cada seção aparece no máximo uma vez por modelo (exceto `model`, `library` e cercas).

## 3. Seções

### Versão
Primeira linha: `evlm 1`. O leitor recusa uma versão maior que a sua, com mensagem clara. O comentário depois dela é livre (quem salvou).

### `ports`
```
ports
  vin = electrical()                 % nó elétrico (tensão e corrente já vêm da porta)
  vout = electrical(net=n1)          % liga a porta à rede n1, em vez da rede de mesmo nome
  abc = electrical(size=3)           % três terminais elétricos (a linha trifásica)
  dc = electrical(size=2, conductors='PN')   % porta agrupada CC (PR, PN ou PMN): dc.P e dc.N; nunca liga numa porta CA
  shaft = mechanical()               % eixo (velocidade e torque)
  case = thermal()                   % nó térmico
  pcc = phasor(V_base=13.8e3)        % barra fasorial (reservado: veja abaixo)
  ref = input(label='Referência')    % sinal de entrada (o bloco lê)
  abc = input(size=3)                % vetor de 3
  y = output(unit='V')               % sinal de saída (o bloco escreve)
  d = output(initial=0.25)           % valor antes da primeira execução do bloco
  lk = output(when=showLock)         % porta que só existe quando a condição vale
  en = enable(outputs=hold, states=hold)    % roda enquanto en > 0,5
  sync = trigger(edge=rising, runAtStart=true)   % roda em t = 0 e a cada borda
end
```

**Porta com `when=`:** a instância só mostra a porta quando a condição vale com os valores dela, e as outras não saem do lugar. Ao trocar o tipo no editor, o fio da porta que some
sai com ela, num só passo de desfazer, e o argumento sai da linha. Uma ligação escrita para uma porta que a instância não tem dá o aviso **W213** e não conecta nada,
nem na simulação nem na conferência da rede. A condição lê os parâmetros e as constantes do submodelo, com os valores da instância (`on = param(a)` segue o `a` que ela dá); 0 e `false` são falso, e qualquer outro valor conhecido é verdadeiro. Se depende de um valor que só o
`init` conhece, a porta existe.
- Uma porta por linha; a ordem aqui é a ordem dos pinos do bloco. A porta é a rede de mesmo nome, a menos que `net=` diga outra.
- `unit=` e `label=` são opcionais e só documentam: não mudam a simulação.
- O editor recusa misturar porta elétrica com sinal ou domínios físicos diferentes; uma rede de sinal tem uma só saída.
- `size=N` numa porta física são N terminais do mesmo domínio. Portas ligadas na mesma rede precisam do mesmo `size` (E118); um pino do
  catálogo é um terminal só.
- **enable**: desligado, o subsistema não roda e não avança os estados. As saídas mantêm o último valor (`outputs=hold`) ou valem 0 (`reset`); os estados
  ficam (`states=hold`) ou voltam à condição inicial (`reset`). Ao religar, retoma sem integrar o período suspenso, e os instantes de amostragem continuam na
  grade do relógio (os perdidos não são recuperados). O pino é opcional: sem ligação o subsistema fica sempre habilitado. Uma só porta `enable` por
  modelo; subsistemas aninhados rodam só quando todos os `enable` acima estão ligados. A primeira entrega é para blocos de sinais e controle:
  componente físico (elétrico, mecânico, térmico), `timer`, `pwm`, `carrier`, `acgen`, `gatedelay`, `deadtime`, `c_function`, `blackbox`, `simple_c`,
  `sim_dsp`, integração de vários estágios (`heun`, `rk4`, `rosenbrock`) e `nlss` são recusados ao simular, com o nome do bloco. `states=reset` não vale
  para `script`.
- **trigger** (primeira entrega, C8b): cada borda aceita (`edge=rising|falling|both`, padrão `rising`) executa o subsistema **uma vez**, no mesmo passo, e as
  saídas ficam retidas entre disparos (0 antes do primeiro). A borda é vista na grade do passo `dt` (duas bordas dentro de um passo contam uma só vez; a simulação
  avisa); `runAtStart=true` roda uma vez no primeiro passo, e um nível alto inicial sem `runAtStart` não é borda. Com `enable` também, o disparo que chega com o
  subsistema desligado é descartado, sem fila, e a borda continua sendo observada. Pino de disparo sem ligação é recusado. Por enquanto só entram lógica algébrica e de eventos
  (ganhos, somas, comparações, seletores, `counter`, `latch`, `sample_hold`, `edge_detect`, `fsm`, `relay`, `lut`...); blocos que dependem do passo de tempo
  ou têm período próprio (`integrator`, `tf`, `pid`, filtros, blocos discretos com `Ts`) são recusados com o nome do bloco, até o contrato de `Ts` do disparo
  (ver abaixo). O texto abaixo descreve o plano completo: só blocos discretos dentro. Ideal para imitar a interrupção de um microcontrolador.
  `runAtStart=true` roda uma vez em t = 0, sem esperar a primeira borda; antes de cada saída ser calculada, ela vale `initial=` (0 se
  omitido). O `Ts` efetivo dentro do subsistema é o período da origem do disparo, quando ela o declara (o `tick` de uma portadora com
  `f=fsw` dá `1/fsw`), inclusive na primeira execução; se a origem não tem período, o bloco precisa de `Ts` numérico (erro E111).
- **Sincronismo pela portadora:** `carrier(y=c, sync=tick, f=fsw)` gera o evento `tick` no início de cada período, como o periférico
  PWM de um microcontrolador. Dispare a ISR por `tick`, não pelo pulso do PWM: com razão cíclica de 0 % ou 100 % o pulso não tem bordas
  e a ISR pararia.

### `constants` e `parameters`
```
constants
  k = const(sqrt(2), unit='-', label='Fator de pico')        % protegida: não aparece na janela do bloco
end
parameters
  method = param('srf', choices=['srf', 'dsogi'], label='Método')
  f1 = param(60, unit='Hz', min=1, max=1000, group='Rede', label='Frequência nominal')
  Kp = param(177.7, unit='rad/s', min=0, when=method == 'srf', group='PI', label='Ganho')
  showLock = param(true, label='Mostrar locked')
  Ts = param(inherit, unit='s', label='Período')            % ou continuous, ou um número
end
```
**Todo parâmetro é `param(valor, ...)`.** O primeiro argumento é o valor padrão; os demais são sempre nomeados. A janela do bloco
escolhe o controle pelo valor:

| Valor padrão | Controle na janela |
|---|---|
| número, matriz ou expressão (`60`, `[1 0]`, `2*pi*f1`) | campo numérico, com `min` e `max` |
| `true` ou `false` | caixa de marcar |
| texto com `choices=['a', 'b']` | lista de opções; o valor padrão tem de ser uma delas |
| `inherit` ou `continuous` (um período) | seletor Contínuo \| Discreto com Herdar; também aceita um número |
| `const(valor, ...)`, em `constants` | não aparece (protegida); só `unit` e `label` |

Argumentos nomeados de `param`: `unit`, `label`, `min`, `max`, `choices`, `labels`, `role`, `group`, `when`, `structural`, `open` e, no parâmetro de modelo, `interface`.

**Parâmetro liberado** (`open=true`): num modelo aberto protegido no FastSim, o leitor pode mudar o valor. Não muda a simulação. `simulation = transient(..., open=true)`
libera do mesmo modo o tempo, o passo e o método. Vale só no modelo principal ([Modo protegido](../FAST-SIM.md#modo-protegido)). Um EEVL anterior a esta versão recusa o argumento.

**Cenários** (`scenarios`, só no modelo principal): conjuntos de valores dos parâmetros para o mesmo circuito. O modelo simula com os valores de `parameters`; abrir um cenário no
FastSim troca esses valores ([FAST-SIM.md](../FAST-SIM.md#cenários)). Não muda o circuito nem a simulação de quem lê o arquivo sem abrir um cenário.

```
  scenarios
    sol    = scenario(label='Sol pleno', values={G: 1000, controle: 'pi'})
    sombra = scenario(label='Sombra', values={G: 50, controle: 'mrac'}, tStop=0.2, save=true)
    semR3  = scenario(label='Sem R3', values={G: 1000, controle: 'pi'}, disabled=['R3', 'Filtro'])   % componentes e grupos fora da simulação
  end
```

- `values`: número, texto, `true`, `false` ou matriz, sem depender de outros parâmetros (**E123**). Um nome que não é parâmetro é ignorado, com aviso (**W212**).
- `disabled`: componentes e grupos de componentes fora da simulação nesse cenário; nos que não os citam, estão na simulação. Um nome que não existe é ignorado, com aviso (**W212**).
- Um valor que um cenário não diz e outro diz é o que está em `parameters` (ou em `simulation`, para `tStop`, `dt` e `decimation`). O FastSim completa os cenários com esses valores ao abrir o arquivo.
- `tStop`, `dt` e `decimation`: tempo total, passo e decimação desse cenário, para um ensaio longo ter outro passo. `save=true`: grava os resultados num CSV ao simular. `label`: o nome mostrado.
- `commands`: comandos dos widgets gravados numa simulação ao vivo, `commands=[0.5, 'S1', 3; 0.7, 'B1', 1; 0.75, 'B1', 0]`: instante em segundos, componente e valor, em ordem de instante
  (**E123**). Num botão, 1 é apertar e 0 é soltar. Só são repetidos quando o cenário é escolhido: no FastSim, em `simulate(arquivo, 'scenario', nome)` no EEVL Scripts, ou em `evlm.simulate` com `parameters: {scenario: nome}` na Conexão com IA.

**Parâmetro estrutural** (`structural=true`): muda a topologia, como o número de fases `N` de um `for`. Mudar o valor monta a
netlist de novo; os outros parâmetros só mudam valores e não reconstroem o modelo. Um `for` só pode usar parâmetros estruturais.

- `labels` dá nome às opções de `choices` na janela: `labels={two: 'Dois níveis', npc: text(pt_BR='Três níveis', en='Three levels')}`. O valor gravado continua o de `choices`; uma opção sem nome aparece como está.
- `role` diz como a janela mostra as opções de `choices` de um submodelo: `role='topology'` e `role='symbol'` desenham cada opção como o símbolo que a instância teria com ela (as portas seguem a escolha), com o nome embaixo; `role='level'` põe as opções numa barra de botões. Sem `role`, uma lista. Até oito opções, nas miniaturas e na barra; mais que isso, a lista. Um parâmetro com `role='symbol'` só pode mudar o desenho: lido pela netlist ou pelas portas (`when=`, `size=`; direto ou por uma constante), escolhendo um `variants` ou com `structural=true`, é erro E124, e o certo é `role='topology'`. `role` sem `choices`, ou com outra palavra, também é E124.
- `group` é a aba ou o grupo da janela; `when` é uma condição sobre outros parâmetros (`when=method=='dsogi'`) e o campo só aparece
  quando ela vale.
- **Valor de uma instância:** o validador avalia o valor que cada instância dá a um parâmetro do submodelo onde ele está escrito (com os
  parâmetros do modelo de cima, os valores pedidos para a simulação e o índice de um `for`) e o confere com `min`, `max` e `choices` do
  `param`: fora deles é erro E117 ou E106 na linha da instância, igual na página, na linha de comando e na AI Connection. Com
  `Kbase = 200` e `max=1000`, `X1 = estagio(..., Kp=Kbase*10)` dá "X1.Kp = 2000 is outside its limits", e o texto continua `Kp=Kbase*10`.
- **Na janela de uma instância** (o inspetor de `X1 = meu_bloco(...)` no FastSim, `assets/js/fastsim/param-window.js`): cada `param` do
  submodelo vira um campo com o `label` (ou o nome), a unidade e o controle da tabela acima; os parâmetros sem `group` vêm primeiro e cada
  grupo ganha um título; `when` é avaliado com os valores da janela enquanto se edita (uma condição que não dá para avaliar, como uma
  expressão de outro parâmetro, mostra o campo); `min` e `max` são conferidos na hora quando o campo tem um número. Um texto fica entre aspas no modelo (`method='dsogi'`) e chega ao `init` e ao submodelo como texto; `inherit` e
  `continuous` chegam como a própria palavra.
- **Cada instância monta o submodelo com os valores dela:** `X1 = inversor(..., topologia='npc')` e `X2 = banco(..., N=3)` escolhem o `case` de `variants` e a
  contagem do `for` só daquela instância, e uma constante calculada de um parâmetro (`Rd = const(V^2/P)`) é refeita. O valor que muda a montagem precisa ser conhecido antes de
  simular: um número, um texto ou uma conta com parâmetros. Se depender de uma variável do `init`, a instância usa o padrão e o validador avisa (W209).
- `const` só existe em `constants`; `param` só em `parameters`. O leitor recusa a linha no lugar errado
  com uma mensagem clara (ex.: "`const` não pode ficar em `parameters`: mova para `constants`").
- Cada instância roda o `init` num workspace próprio, com os parâmetros dela.

**Parâmetro de modelo (modelo substituível):** `param(component(...))` escolhe qual componente ou submodelo ocupa um lugar do circuito, e
as instâncias chamam o parâmetro no lugar do tipo. Quem simula (a janela, a linha de comando, a AI Connection, o `simulate` do EEVL
Scripts) troca o modelo sem editar a netlist.
```
parameters
  Rl = param(10, unit='ohm')
  Load = param(component('resistor', R=Rl), label='Carga', choices=[component('resistor'), component(rl)])
end
netlist
  Z1 = Load(p=c, n=gnd)
end
```
- **A origem vem da forma do primeiro argumento,** sem ordem de busca: `'resistor'` é do catálogo, `rl` ou `'#rl'` é um submodelo deste
  arquivo, `'pasta/x.evlm'` e `'x.evlm#sub'` são arquivos (ainda não lidos: erro E119 até a etapa C). Um nome que não existe é erro, com o
  mais parecido.
- **Precedência dos parâmetros internos:** o padrão do modelo escolhido < o que o pai escreve na instância (`Z1 = Load(..., R=3)`) < o que
  o descritor traz (`component(rl, R=7)` ou o valor dado de fora).
- `pins={p: a, n: b}` liga as portas da instância (`p`, `n`) às portas do modelo escolhido (`a`, `b`); `interface=nome` aponta um
  submodelo deste arquivo que só declara portas, o contrato que todo modelo escolhido cumpre.
- **`choices` com descritores** compara a implementação (origem e referência), não os parâmetros: com `choices=[component('mosfet',
  pins={p: d, n: s}), component('igbt', pins={p: c, n: e})]`, o valor `component('igbt', Vce0=1.2)` é aceito e herda `pins={p: c, n: e}`
  do candidato. Dois candidatos da mesma implementação, ou um `pins=` diferente do candidato, são erro E119; o mapeamento é um para um.
- `pins` só é reservado dentro de `component(...)`. Um submodelo pode ter um parâmetro chamado `pins`; ele recebe valor na instância
  (`Z1 = Load(p=c, n=gnd, pins=2)`) ou no campo `params` do valor dado de fora (`{source: 'local', ref: 'banco', params: {pins: 2}}`).
- O valor dado de fora é `{source: 'catalog' | 'local' | 'file', ref, params?, pins?}` (`{Load: {source: 'local', ref: 'rl',
  params: {R: 2}}}`). Em `params`, cada valor é um número finito, `true`/`false`, um texto, um vetor ou uma matriz retangular de números
  finitos, ou `{expr: 'Rl*2'}`, uma expressão do .evlm (lida, nunca executada como código); qualquer outra coisa é E119 com o lugar
  (`params.R`). `evlm.validate` devolve o descritor escolhido nessa mesma forma, pronto para voltar como entrada.
- O mapeamento efetivo é um para um: as portas que `pins=` não cita vão pelo mesmo nome, então `pins={p: n}` num modelo com `p` e `n`
  é erro (as portas `p` e `n` da interface chegariam ao mesmo `n`); `pins={p: n, n: p}` é uma permutação válida.
- **Contrato de portas:** cada porta da interface (a de `interface=` ou, sem ela, a do modelo padrão) chega a uma porta do modelo
  escolhido com o mesmo domínio e direção, o mesmo `size`, o mesmo `type` e a mesma `representation`; uma porta obrigatória do modelo
  que a interface não liga é erro, e uma saída ou porta com `when=` a mais é aceita. O padrão e cada candidato de `choices` são
  conferidos mesmo sem ser escolhidos (um candidato que não existe, um parâmetro interno que ele não tem ou um `pins=` inválido também
  são erros). O `size=` é calculado na elaboração com os parâmetros efetivos (padrão do modelo < o que o pai escreve na instância < o
  descritor) e com contas (`size=2*M-1`, `N=k+2`): `Z1 = Load(..., N=3)` é conferida na linha da instância. Só o que depende da
  simulação (o índice de um `for`, uma variável do `init`) fica sem conferir; se for o padrão, o validador pede `interface=`.
- **Interface abstrata:** o submodelo de `interface=` só declara portas (entradas, saídas e portas físicas), sem netlist. É um
  contrato: as declarações são conferidas, mas não a conectividade interna (uma saída `u = output()` não precisa de quem a escreva). Ele
  não serve como implementação, nem escolhido nem instanciado direto. Uma saída da interface tem de existir no modelo escolhido (por
  fora ela pode ficar sem ligar); só uma porta com `when=` pode faltar.
- **Arquivos:** `component('cargas/rl.evlm')` usa o modelo principal de um arquivo da pasta aberta e `component('controles.evlm#pi')`
  um submodelo dele; o caminho é relativo ao arquivo que o escreve, e nada fora da pasta é lido. Cada arquivo é lido uma vez, entra com
  nomes próprios (um `rl` do arquivo não se confunde com um `rl` do texto principal) e sem o que só vale no principal (`simulation`,
  `analysis`, `system`, `checks`). Um erro dentro do arquivo sai na linha do `component(...)` como `cargas/rl.evlm:12: ...`. O IR traz
  `dependencies` com o SHA-256 de cada arquivo. Quem lê os arquivos é quem chama: o EEVL Scripts (subpastas incluídas) e a linha de
  comando passam `files` ao compilador; a página do FastSim os junta ao abrir o modelo (abaixo), e uma referência escrita depois, no texto, dá E119. Passar de 32
  arquivos, de 8 níveis de arquivos que pedem arquivos ou de 2 milhões de caracteres num arquivo é um erro próprio, diferente de
  arquivo ausente.
- **Um arquivo só:** ao abrir um modelo que usa arquivos, por link ou da pasta, o FastSim os junta a ele (`assets/js/evlm/pack.js`). Cada arquivo vira um submodelo com nome próprio, com um comentário que diz
  de onde veio e o `sha256`, e a referência passa a `component('#nome')`. O resto do texto não muda. Do arquivo juntado, `simulation`, `analysis`, `system` e `checks` ficam comentados, porque só valem num modelo principal.
- **Exemplos:** [cargas_substituiveis.evlm](examples/cargas_substituiveis.evlm) (resistor, RL ou RC na mesma fonte) e
  [controladores_substituiveis.evlm](examples/controladores_substituiveis.evlm) (P ou PI na mesma malha, com o check que só o PI
  cumpre), cada um com a comparação pelo EEVL Scripts no comentário do começo. [buck_perdas.evlm](examples/buck_perdas.evlm) escolhe MOSFET ou IGBT e a frequência de um buck e grava perdas e temperatura de junção (validação em `tests/script-table-buck.test.mjs`).
- **Ciclos:** um submodelo que contém a si mesmo, direto ou por um parâmetro de modelo, é erro E120 com a cadeia (`a1 > M: a1`). Erros do parâmetro de modelo têm o código E119. Proposta e etapas: [PROPOSTA-MODELOS-SUBSTITUIVEIS.md](PROPOSTA-MODELOS-SUBSTITUIVEIS.md).

### `states` e `probes`
```
states
  S1 = state([0 0])                      % estado inicial de um bloco script
end
probes
  vo = probe(net=n3, vars=['v', 'i'])    % ponta de prova com nome
end
```

### Scripts em cercas
````
```evls init
Ts = 1/fsw;
Kpi = [Kp Ki Ts];
```
````
- Linguagens: `evls` (EEVL Scripts) para `init`, `functions` e `post`; `c` para código C.
- A cerca fecha numa linha só com crases, no mínimo tantas quantas abriram. Se o código tiver ```` ``` ````, abra com quatro.

### `netlist`
```
netlist
  V1 = vdc(p=vin, n=0, V=Vdc)
  X1 = conv.buck_stage(vin=vin, g=gate, vout=vo, gnd=0)   % instância de modelo da biblioteca conv
  CTL = script(fn=pictl, inputs=[e], outputs=[d], args=[P, Ts], Ts=Ts)
  PI1 = simple_c(
    inputs={vo: vmeas, vref: ref},     % nome no código C: rede do modelo
    outputs={d: duty},
    parameters={Kp: Kp, Ki: Ki},
    Ts=inherit,
  )
  RX = resistor(p=vo, n=gnd, R=1e3, disabled=true)        % fora da simulação
  FILT = gain(u=x, y=xf, K=0.5, bypass=true)              % entrada vai direto para a saída
end
```
- `ID = tipo(pino=rede, ..., parâmetro=valor, ...)`. Parâmetros numéricos são expressões (`R=Rs*2`); de texto, entre aspas.
- **Blocos programáveis** (`script`, `simple_c`, `c_function`, `blackbox`): `inputs` e `outputs` dão as redes, em lista (`[e]`, na
  ordem dos argumentos da função) ou com nomes (`{vo: vmeas}`, nome usado dentro do código). O número de entradas e saídas sai daí.
  `parameters={Kp: Kp}` leva parâmetros para dentro do código C; `args=[P, Ts]` para a função do script. **`Ts` dentro do código, e
  `Ts` sozinho em `args` ou `parameters`, é sempre o período efetivo** (já resolvido o `inherit`; num subsistema disparado, o tempo entre bordas).
- Tipos: os da biblioteca do FastSim ([FAST-SIM.md](../FAST-SIM.md) seção 4), o nome de um submodelo, ou `lib.<modelo>` de uma biblioteca.
- **Escopo dos submodelos:** um `model` vale no modelo que o contém e nos que estão dentro dele; o mais interno ganha. Dois modelos podem ter,
  cada um, uma peça `celula` diferente. No FastSim, que tem uma lista só, a que se repete aparece com o nome do modelo que a contém
  (`boost_celula`); o texto não muda. Dois submodelos de mesmo nome no mesmo modelo são erro.
- **group='MRAC'**: grupo de componentes, que se habilitam e desabilitam juntos na tela e nos cenários; não muda a simulação. Se um submodelo tem um parâmetro `group`, vale o parâmetro.
- **disabled=true**: o componente sai da simulação; pino que fica solto gera aviso. **bypass=true**: a saída do bloco é a
  entrada, como se um fio ligasse as duas; só blocos de sinal (e submodelos) com uma entrada e uma saída (**E125** nos outros). Com os dois, vale `disabled`.
  Os dois nomes são reservados em todos os componentes.

### Arrays de componentes: `for` estrutural
```
parameters
  N = param(4, min=1, structural=true, label='Número de fases')
end
netlist
  for k = 1:N
    S(k) = switch(p=vin, n=sw(k), g=g(k))
    IND(k) = inductor(p=sw(k), n=vo, L=L)
  end
end
```
- `for variável = início:fim` (ou `início:passo:fim`) dentro de uma seção, com `end`; pode ter outro `for` dentro.
- `S(k)` é uma instância de um array e `sw(k)` uma rede indexada. O `for` é expandido **antes de simular**: com `N = 4` viram
  `S(1)` a `S(4)` e `sw(1)` a `sw(4)`.
- Os limites só podem usar parâmetros estruturais e números. Exemplo completo: [buck_interleaved.evlm](examples/buck_interleaved.evlm).

### Reservado na 1.0: barramentos e tipos nas portas
O leitor já aceita estas formas, para que modelos escritos hoje continuem válidos; a simulação vem depois.
```
M = bus(vabc=vabc, iabc=iabc, theta=th, temperature=Tj)       % agrupa sinais com nome (na netlist)
DQ = abc2dq(abc=M.iabc, theta=M.theta, dq=idq)                % cada campo pelo nome; pode haver barramento dentro de barramento
measurements = input(type=bus)                                % tipo da porta
adc = input(type=uint16)                                      % também float32, bool, fixed(16, 12)
```
Exemplo: [inverter_bus.evlm](examples/inverter_bus.evlm).

### Reservado na 1.0: domínio fasorial
Para fluxo de carga e estabilidade eletromecânica (geração distribuída, proteção de frequência, estatismo, PLL), a linguagem já tem o
domínio fasorial; o solucionador vem depois. Convenções completas em [FASORIAL.md](FASORIAL.md).
```
system = power_system(f_nom=60, S_base=10e6, frame=synchronous, angle_ref=sub)   % só no modelo principal

ports
  abc = electrical(size=3)                            % instantâneo: três terminais
  grid = phasor()                                     % um fasor de sequência positiva (padrão)
  buses = phasor(size=4)                              % quatro terminais de sequência positiva, não um sistema trifásico
  grid_abc = phasor(size=3, representation='abc')     % três fases
  grid_seq = phasor(size=3, representation='012')     % sequências zero, positiva e negativa
  hv = phasor(V_base=69e3)                            % tensão-base desta barra
end
```
- `size` e `representation` são independentes: `phasor(size=3)` são três terminais de sequência positiva. `abc` e `012` pedem `size=3`.
- Porta fasorial não liga em porta elétrica instantânea (E108): a interface entre os dois domínios será um bloco próprio. Portas fasoriais
  ligadas precisam da mesma representação (E118); com `V_base` diferente na mesma barra, aviso W207.
- A potência-base `S_base` é do sistema; a tensão-base é de cada barra (`V_base` na porta), porque os transformadores mudam o nível.
- Exemplo: [geracao_distribuida.evlm](examples/geracao_distribuida.evlm).

### Ordem de execução e taxas de amostragem (regra do motor)
A linguagem diz o que cada bloco calcula e com que período (`Ts`, `inherit`, `trigger`); a ordem em que blocos de taxas diferentes
rodam quando seus instantes coincidem, e o que um bloco lê de outro de taxa diferente, são regras do motor. Cada motor as declara, e o
mesmo modelo dá sempre o mesmo resultado no mesmo motor. No FastSim ([FAST-SIM.md](../FAST-SIM.md), "Tempo discreto e múltiplas
taxas"), em cada instante:

1. Saídas de todos os blocos em ordem topológica: um bloco discreto com passagem direta vê a amostra do mesmo instante de quem o alimenta.
2. Registro dos sinais.
3. Atualização dos estados dos blocos que amostram nesse instante.
4. Redes físicas (elétrica, mecânica, térmica).

Um bloco com `Ts=inherit` alimentado por origens discretas de períodos diferentes herda o **menor** período, em qualquer motor. O validador
avisa: W205 quando os períodos são múltiplos inteiros entre si (100 µs e 200 µs) e W206 quando não são (100 µs e 150 µs), porque então as
amostras das entradas não coincidem com as do bloco. Para outra escolha, dê ao bloco um `Ts` numérico.

Entre taxas, quem recebe lê o valor mais recente da entrada. Atraso de cálculo não é implícito: para imitar um microcontrolador que só
aplica a nova razão cíclica no período seguinte do PWM, escreva o atraso no modelo, com um `delay` de um período ou com a ISR disparada
por `tick` e a saída com `initial=`.

### Seções reservadas para o futuro
`equations` (equações físicas definidas pelo usuário, com `der()`), `events` (eventos e `reinit`), `initial` (inicialização por
equações ou regime periódico), `statemachine` (máquinas de estados) e `domain` (domínios físicos novos). O leitor as reconhece, guarda o
texto e responde **E114: seção reservada, ainda não simulada**. O resto do modelo é lido normalmente. Esboço:
[supervisor_futuro.evlm](examples/supervisor_futuro.evlm).

### `variants`
```
variants method
  case 'srf'
    netlist ... end
    ```evls functions ... ```
  case 'dsogi'
    netlist ... end
end
```
Um `case` para cada opção em `choices` do parâmetro; faltar uma é erro. Portas, parâmetros e símbolo são comuns; cada caso tem a sua
netlist, os seus scripts e, se quiser, os seus `checks`.

### Bibliotecas e arquivos por link
```
conv = library('lib/conversores.evlib')                                  % caminho relativo a este arquivo
ctl = library('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/controle.evlib')
files
  limit_h = remote('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/c/limit.h', name='limit.h')
  obs = remote('github:lucasbellinaso/eevl-privado@v1.0/observer.wasm', name='observer.wasm', auth='github')
end
```
- `library(...)` aponta para uma biblioteca `.evlib` ([EVLIB.md](../EVLIB.md)), nunca para outro `.evlm`: o `.evlm` é o modelo que se abre e simula, e não é
  biblioteca. Instâncias `conv.<componente>` usam um componente da biblioteca. Ao abrir no FastSim (da pasta ou por link), a biblioteca aparece na paleta e
  o modelo recebe uma cópia de cada componente usado, igual à da paleta (`buck`, com `provenance`), e as chamadas passam a usar a cópia; a linha do
  `library(...)` fica, com o arquivo ou o link de origem ([BIBLIOTECAS-COMPONENTES.md](../BIBLIOTECAS-COMPONENTES.md), Decisão 24). Uma linha de
  `library` que nenhuma instância usa não é lida. Ao abrir de novo, uma cópia cujo componente mudou na biblioteca (por exemplo, um commit novo num `@main`)
  aparece numa janela com Atualizar, Manter e Ver mudanças (etapa 16); nada muda antes de Atualizar. No EEVL Scripts, com a pasta, a biblioteca é lida direto e cada componente usado vira um submodelo com nome
  próprio (`conv_buck`); `component(conv.buck)` também vale num parâmetro de modelo. Sem a pasta, as instâncias ficam como referência e o FastSim não as roda
  (E116). Só os componentes do primeiro nível são alcançáveis; uma peça auxiliar de dentro de um componente, não. Erros (**E119**): `library` que
  aponta para um `.evlm`, biblioteca que não está na pasta ou fica fora dela, arquivo que não começa como biblioteca, componente que a biblioteca não tem
  (com o nome mais parecido). O resultado registra o *hash* da biblioteca usada. Por link é a etapa 15 do [PLANO.md](PLANO.md). As decisões provisórias
  (versão, conflito de nomes, relação com a paleta) estão em [BIBLIOTECAS-COMPONENTES.md](../BIBLIOTECAS-COMPONENTES.md), Questões 23 a 29.
- **Biblioteca por link** (etapa 15, a parte já feita): `library('https://raw.githubusercontent.com/.../x.evlib', sha256='...')` ou `library('github:dono/repo@v1.0/x.evlib')`.
  O FastSim baixa ao abrir o modelo, das mesmas três origens de Abrir de link (GitHub Raw, Gist e jsDelivr), mostra a biblioteca na paleta e copia no modelo
  os componentes usados: a cópia fica no arquivo aberto, para usar sem internet, e o link fica na linha do `library`. `sha256=` fixa o conteúdo: outro arquivo no mesmo endereço é recusado (**E119**) e não entra no pacote. Sem o
  download (sem rede, ou no EEVL Scripts, que só lê a pasta), as instâncias ficam como referência (E116). O resultado registra o link e o *hash*.
- **Arquivos por link** (`files` com `remote(...)`, etapa 15): um mecanismo à parte dos blocos. Ao abrir o modelo, o FastSim baixa cada arquivo de texto (`.c`, `.h`,
  `.csv`) de um link público das mesmas três origens e o põe como cerca (`` ```c file=limit.h ``) no modelo que o declara; a linha do `remote` fica com o link (Decisão 24), e um arquivo que já tem cerca não é baixado de novo.
  Um `.wasm` nunca vai para o modelo: fica só na pasta do projeto (decisão de 27/12/2026); quem o usa o baixa e confere com `checkRemote` (`evlm/pack.js`). O
  `sha256=` é opcional; escrito, um arquivo que não bate com ele, ou de repositório privado (`auth='github'`, etapa 18), fica como link. Os blocos que usam esses
  arquivos (C Code Block e BlackBox Controller) são outra pilha de PRs. Ainda não feito: Google Drive, o registro do commit e o aviso de versão nova (etapa 16).
- `files` traz `.h`, `.c` e `.wasm` de fora; `#include "limit.h"` e `blackbox(file='observer.wasm')` os acham pelo `name=`. Um nome
  se resolve primeiro numa cerca do próprio modelo, depois em `files`.
- **Tabela no próprio modelo:** uma cerca ` ```csv file=sol.csv ` do modelo principal guarda um arquivo de sinais. `from_file(y=u, file='sol.csv')` lê esse arquivo; com
  `file=entrada`, lê o que o parâmetro de texto `entrada` diz (`entrada = param('sol.csv', choices=['sol.csv', 'sombra.csv'])`), que um cenário pode trocar. Arquivo que
  não existe é **E106**; tabela que não é numérica, **E123**.
- Links: `https://...`, `github:dono/repo@versão/caminho` (público, ou privado com `auth='github'`) e link público do Google Drive.
  `raw.githubusercontent.com` funciona direto no navegador, sem GitHub Pages.
- `@main` acompanha a última versão; `@v1.2` ou um commit congela, e aí `sha256=` trava o arquivo testado. A página escreve
  `commit=` e `sha256=` ao salvar e registra no resultado o commit exato usado.
- **Versão nova:** quando o `@main` tem commit mais novo que o gravado, uma faixa mostra o que mudou, com **Atualizar**, **Manter a
  versão atual**, **Ver mudanças** (compare do GitHub) e **Comparar versões** (simula as duas e abre na aba Comparar, com os checks). Antes de baixar de um site
  novo, a página pergunta. "Salvar como pacote único" troca os links por cercas com o conteúdo, para provas offline.
- Detalhes, Google Drive incluído, em [PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md).

**Abrir por link:** FastSim > Abrir > Abrir de link, ou `experiments/fast-sim/?model=<link>` para mandar um modelo direto a uma turma.
O arquivo de origem não muda: Salvar grava um arquivo local.

#### Repositório privado do GitHub
O `.evlm` só diz `auth='github'`; **o token nunca vai no arquivo**. Ao abrir, um bloco privado ainda não baixado aparece com um cadeado.
Ao simular (botão Simular ou `simulate()`), se falta o token daquele repositório, a página abre uma janela com este texto e um campo
para colar:

> Este modelo usa arquivos de um repositório privado do GitHub: {dono}/{repo}. Para simular, cole um token de acesso só de leitura.
> Ele fica guardado apenas neste navegador e nunca vai para o arquivo .evlm.

Como criar o token:
1. No GitHub: **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. Dê um nome (ex.: "EEVL leitura") e uma validade (ex.: 90 dias).
3. Em **Resource owner**, o dono do repositório; em **Repository access**, **Only select repositories** e marque o repositório.
4. Em **Permissions > Repository permissions**, **Contents: Read-only**.
5. **Generate token**, copie e cole na janela.

O token fica só naquele navegador, um por repositório; **Configurações > Tokens do GitHub** mostra e apaga. Sem permissão, a página diz
que o token não lê aquele repositório e sugere o pacote único.

### `simulation` e `analysis`
```
simulation = transient(tStop=0.02, dt=1e-5, decimation=5)
analysis = ac(input=REF.y, amp=0.1, out=vo, fstart=10, fstop=10e3, points=40)
```
`analysis` é o padrão do modelo (só no modelo principal, só quando não é a simulação no tempo); só essa análise fica no arquivo.
Quem simula pelo EEVL Scripts pode sobrescrevê-la. Tipos: `op()`, `dc(...)`, `ac(...)`, `transient()`.

### `requirements`
```
requirements
  r1 = require(Vdc > 0, message='A tensão de entrada deve ser positiva')
  r2 = require(Vref < Vdc, message='O buck só abaixa: Vref tem de ser menor que Vdc')
end
```
Conferidos **antes** de simular, com os valores da janela: se um falha, a simulação não começa e a mensagem aparece na linha. Úteis em
varreduras de parâmetros e para uma IA saber o que o modelo aceita. `require` vem antes da simulação; `checks` (abaixo), depois.

### `checks`
```
checks
  c1 = steady(vo, min=11.8, max=12.2, after=5e-3, label='Saída regulada')
  c2 = settle(vo, within=0.02, before=4e-3)
  c3 = peak(iL, max=8)
  c4 = rms(iL, target=2.4, tol=0.05, after=5e-3)
  c5 = expect(max(abs(vo(t > 5e-3) - Vref)) < 0.3, label='Erro pequeno')
end
```
A página confere cada linha depois de simular. Um modelo escrito por IA deve trazer pelo menos um check do resultado principal.

| Tipo | Passa quando | Argumentos nomeados |
|---|---|---|
| `steady(sinal, ...)` | o sinal fica entre `min` e `max` na janela | `min`, `max`, `after`, `before` |
| `settle(sinal, ...)` | entra na faixa ±`within` (relativa) do valor final, ou de `target`, e fica nela até o fim, antes de `before` | `within`, `target`, `before` |
| `peak(sinal, ...)` | máximo ≤ `max` e mínimo ≥ `min` | `min`, `max`, `after`, `before` |
| `rms(sinal, ...)`, `mean(sinal, ...)` | valor eficaz ou médio igual a `target` com `tol` relativa, ou entre `min` e `max` | `target`, `tol`, `min`, `max`, `after`, `before` |
| `overshoot(sinal, ...)` | sobressinal relativo ≤ `max` | `max`, `after` |
| `match(sinal, reference='dados.csv', ...)` | a maior diferença entre o sinal e a referência é ≤ `abs` + `rel`·(maior módulo da referência) | `reference`, `column`, `abs`, `rel`, `after`, `before` |
| `expect(expressão, ...)` | a expressão do EEVL Scripts dá verdadeiro; os sinais são vetores e `t` é o tempo | `after`, `before` |

- O sinal é o nome de uma rede ou de uma ponta de prova, sem aspas. Todos aceitam `label=` e `scenario='nome'` (ou uma lista): o check só vale quando a simulação é desse cenário. `after` e `before` em segundos.
- **Como cada um mede** (um só avaliador, `assets/js/evlm/checks.js`, para a página, o EEVL Scripts e a linha de comando), sobre as amostras
  gravadas na janela `after ≤ t ≤ before` (a simulação toda quando faltam):
  - `steady` e `peak`: a menor e a maior amostra; um limite que falta fica aberto. Um sinal vetorial é lido em todos os elementos.
  - `settle`: o primeiro instante a partir do qual o sinal não sai mais da faixa ±`within`·|referência| (padrão 0,02). A referência é
    `target` quando dado; sem ele, a última amostra. Com `target`, um sinal que termina fora da faixa não assenta e o check falha. Com
    referência 0 (`target=0`, ou sem `target` e a última amostra 0), `within` é absoluto, na unidade do sinal: `settle(i, target=0,
    within=0.05)` é a faixa ±0,05 A, e a linha do check diz "faixa ±0.05 absoluta em torno de 0". Com referência negativa, a faixa é
    `within`·|referência| em volta dela. O resultado traz a referência e a meia-largura da faixa usadas.
  - `rms` e `mean`: integral no tempo sobre a janela (trapézios; degraus para um sinal discreto, que segura cada amostra). Com `target`,
    `tol` é relativa e vale 0,01 quando falta; com `target=0` ela não deixa margem, então use `min` e `max` para um valor perto de zero.
  - `overshoot`: a maior excursão além do valor final dividida por |valor final − primeiro valor|, a partir de `after` (0,1 = 10 %).
  - `match`: compara com uma tabela do modelo (cerca `csv file=nome`, o tempo na primeira coluna). `column` conta depois da coluna do tempo e vale 1 quando falta. A comparação é nos instantes da
    referência, com o sinal interpolado entre as amostras (ou segurado, se discreto). Sem `abs` nem `rel`, vale `rel=0.01`. A tolerância relativa usa o maior módulo da referência na janela, e não
    o de cada ponto, para não ficar sem margem perto de zero. Por isso, um erro num trecho pequeno ao lado de um valor muito maior pode passar: confira esse trecho
    com outro `match`, com `after` e `before`, ou use `abs`. Numa referência só de zeros, `rel` não dá margem nenhuma. Num degrau, ponha um ponto de cada lado, e não dois no mesmo instante. Uma simulação que não cobre a referência na janela falha. No FastSim, cada `match` desenha uma figura **R1**, **R2**… com o sinal e os pontos da referência.
  - `expect`: verdadeiro em todos os elementos. Os sinais gravados chegam como vetores nos instantes `t` da simulação (um discreto, segurado
    entre suas amostras), com os parâmetros e constantes do workspace; `t` e os sinais são cortados à janela `after`–`before` antes de a
    expressão ser avaliada, então um transitório fora dela não é lido. Uma janela sem instantes faz o check falhar.
- Um limite pode ser uma expressão dos parâmetros (`max=1.02*Vref`): é avaliado a cada simulação, com os valores da janela. Um argumento
  que não pode ser avaliado faz o check falhar com o erro original; um que não é número (um vetor, NaN) também falha, nunca vira limite
  aberto. `inf` vale como limite ou janela aberta, mas não em `within`, `target` ou `tol`.
- **Decimação:** os checks leem as amostras gravadas, depois da decimação (`decimation`, a cada quantos passos uma amostra é gravada).
  Um pico mais curto que o intervalo de gravação pode não aparecer em `peak` ou `overshoot`, e `settle` tem a resolução desse
  intervalo. Para conferir extremos rápidos, grave com `decimation=1` ou um passo menor.
- Uma rede ou um pino (`R1.n`) que nenhuma ponta de prova grava ganha uma sonda oculta, que não aparece entre os sinais. Um sinal que não
  foi gravado, uma janela sem amostras ou um valor que não é número fazem o check falhar, com o motivo.
- Valem os checks do modelo principal; os de um submodelo ainda não são lidos.
- **Se falha:** a simulação termina normalmente; o editor marca a linha com ✗, o valor medido e o limite, e o painel lista todos os
  checks. Pelo EEVL Scripts, `r = simulate('modelo.evlm')` devolve `r.checks` (um elemento por check, com `name`, `passed`, `measured`,
  `limit` e `text`) e `r.passed`.
- Pode ficar dentro de um `case` de `variants`, para verificar só aquela implementação.

### `external` (símbolo do bloco)
```
external
  symbol = box(width=120, height=80, label='PLL')
  abc = pin(side=left, order=1)                            % lado e ordem de cada porta
  f = pin(side=right, y=50)                                % ou o lugar, na grade de 10 px
  L1 = line(points=[0 0; 30 -20; 60 0], x=30, y=50)        % desenho no símbolo
  L2 = line(points=[10 70; 110 70], color='muted')         % cor por papel, que segue o tema
  N1 = note(text='MRAC', x=40, y=60, when=ctrl == 'mrac')  % só nas instâncias com ctrl='mrac'
  S = glyph('igbt', x=30, y=10)                            % símbolo de um componente do catálogo
  N2 = note(text='$f_s$ = {fsw}', x=30, y=60)             % o valor de fsw de cada instância
  icon = box(width=40, height=40)                          % moldura do ícone da paleta (opcional)
  I1 = glyph('igbt', x=5, y=5, view='icon')                % desenho só do ícone
  single = box(width=40, height=40, label='PLL')           % moldura unifilar (opcional)
  T1 = line(points=[0 40; 40 0], view='single')            % desenho só da moldura unifilar
end
```
Sem `external`, o símbolo é gerado das portas: entradas à esquerda, saídas à direita. No FastSim, ele também é desenhado no Canvas: abra o submodelo e escolha **Símbolo**
([FAST-SIM.md](../FAST-SIM.md), «Símbolo no Canvas»).

- **Tamanho:** `width` e `height` em px do diagrama (20 a 1000), arredondados para cima em 20 px e nunca menores que as portas pedem. A porta de ordem *k* fica a 20·*k* px do canto.
- **Lugar de uma porta:** `y=` numa porta à esquerda ou à direita, `x=` no alto ou embaixo, em px do canto, múltiplo de 10 e a partir de 10. O bloco cresce até ela, e as outras portas do lado
  ocupam pela ordem os lugares de 20 em 20 px que não esbarram nela. Fora da grade, ou a menos de 20 px de uma porta escrita antes no mesmo lado, a porta volta à ordem, com o aviso W211. Arrastada no modo Símbolo, a porta passa a ir pela ordem.
- **Desenhos:** `line`, `pen`, `highlight`, `arrow`, `circle`, `image` (só raster, em `data:`) e `note` (texto e LaTeX), com os argumentos da seção `drawings`, até 200. A origem é o canto
  superior esquerdo do bloco. Sem `color` ou `strokeWidth`, o desenho usa a tinta e o traço do símbolo, no tema claro e no escuro; uma cor `#rrggbb` vale nos dois.
- **Cores por papel:** `color='ink'` (a tinta, o mesmo que não escrever), `'muted'` (secundária) e `'accent'` (destaque) seguem o tema, e a exportação em SVG usa as do tema claro.
  `fill='fill'` preenche de leve com a cor da linha (a do papel ou a `#rrggbb` dela). No modo Símbolo o papel fica com o desenho enquanto nenhuma outra cor for escolhida para ele.
- **Desenho de um tipo só:** `when=` com uma expressão dos parâmetros (`when=topologia == 'npc'`) mostra o desenho só nas instâncias em que ela vale, como as portas com `when=`;
  as miniaturas do Inspetor mostram cada opção com os seus desenhos. Um nome que não é parâmetro é erro E106. O modo Símbolo mostra todos os desenhos, e a condição fica com cada um.
- **Componente do catálogo no símbolo:** `glyph('igbt', x=, y=, rot=, mirror=, color=, when=)` desenha o símbolo de um componente do catálogo como o Canvas o desenha, com os valores padrão
  e sem os pinos dele (os pinos são os do bloco). `rot` é 0, 90, 180 ou 270; `color` aceita os papéis e `#rrggbb`. Tipo que não existe, que não é símbolo (`note`, `sep_region`, `label`)
  ou com o canto (`x`, `y`) fora do bloco (o tamanho escrito em `box`): W211. O desenho tem o tamanho do componente e pode passar da borda. O modo Símbolo mostra
  todos os glyphs (também os condicionais) embaixo dos desenhos, sem editá-los, e eles ficam como foram escritos; a moldura não diminui a ponto de deixar o canto
  de um glyph de fora, e os glyphs contam no limite de 200 desenhos.
- **Valor de um parâmetro no texto:** numa `note`, `{nome}` mostra o valor que a instância dá ao parâmetro `nome` (um texto, sem as aspas). Dentro de `$...$` as chaves são da
  fórmula e não mudam; um nome que não é parâmetro fica como está. O parâmetro citado assim conta como usado (sem W201).
- **Ícone da paleta:** sem nada escrito, o ícone é o próprio símbolo reduzido. Quando ele fica ilegível, `icon = box(width=, height=)` dá uma moldura própria ao ícone, e
  os desenhos com `view='icon'` são dele: a paleta mostra a moldura e esses desenhos, sem pinos nem título (um desenho com `when=` fica de fora, porque o ícone é um só), e o
  Canvas não os desenha. O modo Símbolo os guarda como foram escritos e os conta no limite de 200. Outra palavra em `view=` (que não seja `'icon'` nem `'single'`, ou
  vazia), também num glyph, ou uma moldura `icon` fora de 20 a 1000 px: W211. O canto de um glyph do ícone é conferido na moldura `icon`, o de um glyph de `view='single'`
  na moldura `single`, e o dos outros na do símbolo.
- **Moldura unifilar (D13):** `single = box(width=, height=, label=)` é o símbolo da instância no perfil unifilar, e os desenhos com `view='single'` são dela. A instância
  ganha então o perfil oculto `view` (`conv` ou `uni`), como um componente nativo: inserida numa região unifilar, ou levada para ela, fica `uni`, e o texto escreve
  `X = conv(..., view=uni)` (o `conv` não se escreve; outro valor é E106). Com `view=uni` a instância desenha a moldura `single`, com o título dela e os mesmos pinos, nos
  mesmos lados e ordem, nas bordas da moldura; o circuito não muda. Sem `single`, toda instância desenha o símbolo e não tem `view`. Um desenho de `view='single'` sem a
  moldura, ou uma moldura `single` fora de 20 a 1000 px: W211. O modo Símbolo edita só o símbolo e guarda a moldura `single` e os desenhos dela como foram escritos.
- **No EEVL Spice:** o componente de biblioteca com a cerca ```spice usa a mesma seção `external`, com menos recursos (tamanho, título, linhas, setas,
  círculos, traços e textos simples): ver [EVLIB.md](../EVLIB.md), seção 4.
- **Tamanho da moldura com glyphs:** a largura e a altura do símbolo, arrastadas no modo Símbolo ou digitadas no painel, nunca deixam o canto de um glyph de fora; apagar o
  valor com um glyph além do tamanho automático deixa o que ele pede.
- **Título:** um símbolo com desenhos só mostra título se `label` for escrito, e no alto. Ao girar, os textos ficam de pé; ao alargar a instância, o desenho acompanha.
- O que não dá para desenhar é listado no aviso W211 e fica fora. O símbolo nunca muda a simulação, e vai junto quando o componente é copiado para uma biblioteca.

### Código C e binários
````
```c PI1                     ← corpo do bloco simple_c PI1: usa os nomes de inputs, outputs e parameters, e Ts
static float xi = 0.0f;
float e = vref - vo;
xi += Ki * Ts * e;
d = Kp * e + xi;
```
```c file=limit.c            ← arquivo .c/.h do projeto, usado por c_function(fn=limit, file='limit.c')
#include "limit.h"
float limit(float x) { return clamp(x, DMIN, DMAX); }
```
```base64 file=observer.wasm sha256=...   ← binário de uma caixa-preta blackbox(file='observer.wasm'); a página gera
AGFzbQEAAAA=
```
````

### Desenho (opcional): `layout`, `wires`, `drawings`
Escritos pela página ao salvar; uma IA não precisa escrevê-los.
```
layout
  V1 = place(x=60, y=160, rot=90)
end
wires
  W1 = wire(V1.p, X1.vin, via=[60 120])            % pontas: Comp.pino, junção ou ponto [x y]; via: um vértice por linha
  W2 = wire(S(2).n, IND(2).p)                       % pino de uma instância de array
  S(2) = place(x=300, y=80)                         % (em layout) posição de uma instância de array
  J1 = junction(x=480, y=110)
  NL1 = net_label('Vbus', x=320, y=120, mirror=true)
  SX = demux(n=3, as=bundle, conductors='ABC', x=700, y=300)   % Separar (Agrupar: mux), só no desenho
  BB = busbar(length=100, x=300, y=60)        % barramento, só no desenho
  SA = demux(n=1, as=bundle, conductors='A', x=800, y=220)     % Separar de um ramal monofásico
end
drawings
  TXT1 = note(text=['linha 1', 'linha 2'], size=14, x=200, y=380)
  DRW1 = box(width=300, height=140, strokeStyle=dashed, x=180, y=260)
end
```
No perfil unifilar, a netlist já diz a ligação (`S=bus`, `p=bus.A`), e os blocos que só existem no desenho (Agrupar e Separar com feixe, e o
barramento) são linhas de `wires`, com os fios até os pinos deles (`wire(SX.y1, VMa.p)`). Num texto sem essas linhas, o FastSim desenha um
Separar em cada barramento que tem pinos ligados a um condutor.

Posição, rotação e espelho são sempre `x=`, `y=`, `rot=` e `mirror=`. Tipos de desenho: `pen`, `highlight`, `line`, `arrow`, `box`,
`circle`, `image`, `note` e `sep_region`.

**Região SEP (`sep_region`, Etapa A da [proposta](PROPOSTA-REGIAO-SEP.md)).** Uma linha de `drawings`, só gráfica: não altera a netlist nem os motores.
```
drawings
  SEP1 = sep_region(label='Rede A', width=500, height=300, mode=steady, f_nom=50, S_base=50e6, members=['R1', 'V1'], x=40, y=60)
end
```
`x`, `y`, `width`, `height` (grade, mínimo 120×80) são o retângulo; `label`, `mode` (`emt`, `steady`, `rms`), `representation`, `analysis`,
`f_nom`, `S_base`, `V_base`, `unit_power`, `unit_voltage`, `unit_impedance`, `init`, `show_flow`, `show_flow_buses`, `show_flow_branches`,
`collapsed` e `extra` (JSON dos dados de outros modos) têm os padrões de [SEP-REGION-CANVAS.md](../SEP-REGION-CANVAS.md) e são omitidos quando iguais a eles. `representation` e `analysis` omitidos seguem o `mode`: `steady` usa `positive` e `power-flow`, `emt` usa `single` e `transient`, `rms` usa `positive` e `rms-dynamics`.
`members` lista os componentes da região **pelo nome**; a associação nunca é inferida pela posição. O `system = power_system(...)` global dos
arquivos existentes continua valendo e não é alterado. Erros: E121 (configuração,
membro em duas regiões, aninhamento) e E106 (membro que não é componente).

**Bases e zonas (Etapa B2).** Quatro argumentos opcionais declaram as bases de uma região; omitidos, o arquivo é idêntico ao anterior e nada é verificado:
```
SEP1 = sep_region(V_base=230e3, S_base=100e6, phases=three, anchor='G.p', bases=['R3.p=13.8e3'], base_decisions=['L2.p=69e3'], members=[...], x=0, y=0)
```
- `phases`: `three` (padrão; `Ib = Sb/(√3·Vb)`) ou `single` (`Ib = Sb/Vb`); `Zb = Vb²/Sb` nos dois.
- `anchor`: pino `Componente.pino` da barra inicial; sua base é o `V_base` da região (tensão de **linha**, em V).
- `bases`: lista de textos `'Componente.pino=tensão'` com bases manuais; `base_decisions`: o mesmo formato, para decidir uma zona em conflito. Uma barra é nomeada pelo pino, que é estável entre o texto e o editor.
- A razão nominal de um `transformer3ph` vem de `n1..n3` e `conn1..conn3` (a tensão de linha é proporcional a `n·√3` para `Y` e a `n` para `D`); uma ligação ou espira inválida deixa as zonas do transformador separadas (W208).
- Diagnósticos: **E122** (pino inexistente ou na referência, `anchor` sem `V_base`, bases incompatíveis na zona, laço de razões inconsistente, zona sem base) e **W208** (relação residual entre a base manual e a nominal; razão do transformador indeterminada). Valores ou pinos mal formados são E121. O W207 das portas fasoriais legadas continua como está.
- `conversions=['R1.R=0.05pu@100e6/13800']`: origem de parâmetros de membros dados em pu ou % (ver [SEP-BASES.md](../SEP-BASES.md), Etapa B4); só documenta e confere, o parâmetro do componente segue em SI.
- `R='0.05pu'`, `L='8%'`, `C='2pu'` (membros de uma região com base): valor em pu ou % escrito direto no campo do resistor, indutor e capacitor; a conversão para SI usa a base da zona e acontece só na rede que o motor recebe (ver [SEP-BASES.md](../SEP-BASES.md), Etapa B5). Entre aspas, como toda expressão.

### Texto e editor
O arquivo `.evlm` é o documento; o editor gráfico é uma vista dele.
- **Fonte:** a árvore sintática do texto escrito. Cada nó guarda `span`, os caracteres exatos que ocupa no arquivo, inclusive numa
  declaração de várias linhas com comentários dentro. A representação intermediária ([IR.md](IR.md)) serve para desenhar e simular, e cada
  item dela aponta para a declaração de onde veio (`source`), com o índice do `for` e o `case` de `variants`. O arquivo nunca é reescrito a
  partir da IR, que perde o `for`, as variantes, as expressões e os comentários.
- **Edição:** o editor troca só os caracteres do que mudou (um argumento, uma linha de `layout`, um fio) e mantém todos os outros, com
  comentários e linhas em branco. Abrir e salvar sem editar devolve o arquivo byte a byte.
- **Expressões:** um parâmetro escrito como `L=Lnom/N` continua expressão; a janela mostra o valor calculado ao lado.
- **Arrays:** um parâmetro de `S(2)` é o do modelo do `for`: editá-lo muda as N instâncias, com aviso permanente na janela, que mostra a
  expressão e o valor da instância. Para valores por instância, indexe um vetor (`Ron=Ron_v(k)`). Posição, rotação e fios são de cada
  instância. Sobrescrever um parâmetro de uma instância só fica reservado.
- **Variantes:** o desenho mostra o `case` da opção ativa; editar um componente dele muda a linha desse `case`.
- **Erros em três níveis:** um erro de sintaxe (E113) mantém o último diagrama válido, para que uma linha digitada pela metade não apague
  o desenho; um erro de significado (E101 a E118) não impede abrir, desenhar e editar, e fica na lista de problemas; o que o motor ainda não
  roda (E116: bibliotecas, `bus`, `c_function`, `blackbox`, uma segunda porta `enable` ou `trigger`, portas fasoriais ou com `size` > 1, `system`, `analysis`)
  aparece como uma caixa com os pinos e só bloqueia Simular.

A vista do editor do FastSim é `evlmView(texto, {previous})` em `assets/js/evlm/fastsim-view.js`: o modelo desenhado, a origem de cada
item no texto (`sources`), os nomes do texto de cada id do editor (`ids`: a instância `S(2)` é desenhada como `S_2`), os problemas nos três
níveis e `canSimulate`. Cada texto é uma revisão (`revision`); a árvore, a IR, o diagrama e os caracteres de `sources` são da última
revisão que pôde ser lida (`drawnRevision`). A vista expandida tem a sua própria contagem (`viewRevision`), que também anda quando só os
valores mudam (`N = 4` para `N = 6`, outra variante): com o mesmo texto, a topologia pode ser outra. Uma edição no diagrama leva a revisão
da vista em que foi feita e é recusada se o texto ou os valores já mudaram (`checkRevision`), e com erro de sintaxe o diagrama aceita zoom, navegação e seleção, mas não edição (`editable: false`). A expansão do editor é tolerante (`expandEvlm(texto, {tolerant: true})`): dá a IR mesmo com erros de significado.

As edições do diagrama estão em `assets/js/evlm/edit.js`: `createEvlmDocument(texto)` dá o documento, com `view`, `setText` (edição no
texto), `setValues(valores)` (outra vista do mesmo texto; o documento guarda a sua própria cópia, com vetores e matrizes, então mudar o
objeto de quem chamou não muda a vista até `setValues` de novo), `edit(operação, argumentos, viewRevision)` (`move`, `setParam`, `setPin`, `add`, `remove`, `addWire`, `setWire`, `removeWire`),
`transaction([[operação, argumentos], ...], viewRevision)` (uma edição composta, como pôr um componente e ligá-lo: todos os passos ou
nenhum, e um só passo de desfazer), `inspect(id)` (cada argumento como está escrito e o valor desta instância; num array, o modelo do `for` e quantas instâncias a edição
muda; com erro de sintaxe, lê o texto da revisão desenhada, `drawnText`, e marca `stale`) e `undo`/`redo`, uma só história para as duas formas de editar, que devolve o texto byte a byte. Uma edição que o texto não comporta
é recusada com o motivo (`EvlmEditError`): religar ou apagar uma instância de array, uma expressão que não se lê, um nome repetido.
Um parâmetro vetor indexado pela variável do `for` (`Ron=Ron_v(k)`) dá um valor por instância.

A compilação para o FastSim é uma só, em `assets/js/evlm/compile-fastsim.js`: `compileEvlm(texto, {values, engine})` dá o modelo do
FastSim sem desenho, os problemas nos três níveis e `canSimulate`. O editor desenha a partir dela (a vista só acrescenta `layout`, fios e
desenhos), e a simulação e as ferramentas de IA rodam o que ela dá. O módulo não depende da página nem do desenho: o que ele precisa saber
do FastSim (descritores dos componentes, regras de portas, literais) entra como `engine`, de `assets/js/evlm/fastsim-engine.js`. O que o
FastSim ainda não roda é uma lista só, `ENGINE_LIMITS` (E116 com a linha). `classifyChange(irAntes, irDepois)` diz se uma mudança é só
gráfica (posições, fios, desenhos, comentários), numérica (com a lista do que mudou, para atualizar valores sem compilar de novo) ou
estrutural. Os metadados gráficos saem pelo lugar deles na IR (`layout`, `wires` e `drawings` de cada modelo, e a posição no texto de
componentes, portas, parâmetros e constantes), nunca pelo nome da chave: o `source` de um arquivo externo é o endereço dele, e um nome
escolhido por alguém (`source`, `line`, `layout`) é modelo. Numérica é só o número que muda no lugar: parâmetro ou constante não
estrutural, com o mesmo tamanho, escrito como literal ou com a mesma expressão; argumento numérico de componente do mesmo jeito; `tStop`.
Uma contagem estrutural, um vetor ou matriz que muda de tamanho, um argumento inteiro, de escolha ou de texto (portas, tamanhos, modos),
outros ajustes da simulação, expressões, código e arquivos são estruturais; na dúvida, compila de novo.

Na página do FastSim, `assets/js/evlm/fastsim-sync.js` escreve no texto as mudanças do diagrama (`applyDiagram`, uma transação, ou a
recusa com os motivos) e `assets/js/evlm/fastsim-print.js` imprime um documento novo para um modelo que ainda não tem texto (um `.json`, um
modelo novo); ver [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md).

Funções em `assets/js/evlm/source.js`: `sourceText`, `lineRange` (as linhas inteiras de uma declaração), `applyEdits` (trocas por
caracteres, sem sobreposição), `argumentOf`, `indentAt` e `lineBreakOf`.

## 4. Validação e erros comuns

O validador lê o modelo sem simular e aponta cada problema com código, linha, coluna, o nome mais parecido e o que o componente
aceita. Exemplo, para `R1 = resistor(p=vo, n=gnd, r=10)`:
```
E104 · linha 23, coluna 31: Propriedade desconhecida r em resistor. Você quis dizer R? Disponíveis: p, n, R, symbolStyle, measure.
```
A lista completa de códigos está em [PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md). O validador é a função
`validateEvlm(texto)` de `assets/js/evlm/validate.js`; a página de demonstração o roda no botão Conferir modelo. Ele também
confere os `requirements` com os valores padrão: um que não vale dá E115 com a mensagem do `require`. Com valores dados para uma
simulação (`expandEvlm(texto, {values: {N: 6}})`, varreduras e otimização), tudo é conferido de novo com esses valores: o nome do
parâmetro (E106), o tipo e os limites `min`/`max` (E117), as opções de `choices` (E106), o `N` inteiro de um `for` (E102) e os `requirements`
(E115). Os nomes de componentes, pinos e parâmetros
vêm de um catálogo único, gerado das definições do editor, que também alimenta a janela de propriedades, o autocompletar e a ajuda.


| Erro | Certo |
|---|---|
| Pinos posicionais `resistor(a, b, 10)` | `resistor(p=a, n=b, R=10)` |
| Script sem cerca contendo `end` de `if`/`function` | Script dentro de `` ```evls functions `` … `` ``` `` |
| Cerca não fechada ou fechada com menos crases | Linha só com ```` ``` ```` (ou mais crases, se abriu com mais) |
| Referência entre aspas `fn='pictl'`, `out='vo'` | Sem aspas: `fn=pictl`, `out=vo`; aspas só em texto e arquivos |
| Vetor indexado nos argumentos `args=[P]` e `P(2)*vq` no script | Um argumento por parâmetro: `args=[Kp, Ki, Ts]` e `Ki*vq` |
| ISR disparada pelo pulso do PWM `sync=gate` | `carrier(..., sync=tick)` e a ISR por `tick`: funciona com 0 % e 100 % |
| Check que não mede o que diz: `expect(mean(d) > 0.2)` para "perto de Vref/Vdc" | `mean(d, target=Vref/Vdc, tol=0.1)` |
| Ganho ou período escrito no código `d = 0.05f*e` | `parameters={Kp: Kp}` no bloco e `d = Kp*e` no código; `Ts` do bloco |
| Portas no cabeçalho `model m(a, b)` | `model m` e as portas em `ports` |
| `nin=2`, `nout=1`, `Ts=-1` | Inferidos de `inputs`/`outputs`; `Ts=inherit` |
| Dois blocos escrevendo a mesma rede de sinal | Uma saída por rede; use outro nome de rede |
| Misturar porta elétrica e sinal na mesma rede | Use um sensor (`voltmeter`, `ammeter`) ou uma fonte controlada |
| Inventar base64, hash (`sha256=`) ou coordenadas de fios | Deixe para a página; escreva só o código, a netlist e o link |
| Unidade e descrição no comentário `Kp = 2 % [V] Ganho` | `Kp = param(2, unit='V', label='Ganho')` |
| `const(...)` em `parameters` ou `param(...)` em `constants` | Cada tipo na sua seção |
| Argumento posicional depois de um nomeado `param(unit='V', 2)` | Posicionais primeiro: `param(2, unit='V')` |
| Várias portas numa linha `input a, b` | Uma por linha: `a = input()` e `b = input()` |
| `True` ou `#`, hábitos do Python (o leitor recusa) | `true` e `%` |
| Sufixo do SPICE `10k`, `4u7`, `1meg` (o leitor recusa) | Notação científica: `10e3`, `4.7e-6`, `1e6` |
| Constante que a pessoa precisa ajustar | Ponha em `parameters`; `constants` ficam fora da janela |
| Modelo sem `checks`, ou `assert(...)` fora de script | `checks` com `steady`, `peak` ou `expect(...)` |
| `variants` sem um `case` para cada opção | Um `case` por opção em `choices` |
| `for k = 1:N` com `N` sem `structural=true` | `N = param(4, structural=true)` |
| Repetir a mesma linha para cada fase (`S1 =`, `S2 =`, ...) | `for k = 1:N` com `S(k) =` |
| `check(true)`, `choice('a', 'b')`, `sample(-1)` | `param(true)`, `param('a', choices=['a', 'b'])`, `param(inherit)` |
| `bypass=true` em bloco com duas entradas | Só blocos de sinal com uma entrada e uma saída |
| Bloco contínuo dentro de modelo com `trigger` | Só blocos discretos num subsistema disparado |

### Catálogo de componentes

[catalog.json](catalog.json) lista cada componente que o `netlist` aceita, com o que o validador confere:

- **`ports`:** os pinos (`id`) e o tipo de cada um: `e` elétrico, `m` mecânico, `th` térmico, `in` e `out` sinais; `vector: true` marca o
  pino que leva um vetor (por exemplo `abc` do `abc2dq`).
- **`portsFrom`:** os parâmetros que mudam os pinos (`signs` do `sum`, `n` do `pwm`); com eles, os pinos vêm do simulador.
- **`params`:** cada parâmetro com `kind` (`number`, `integer`, `bool`, `choice` ou `text`), `default`, `unit`, `min`, `max`, `choices`
  (palavras sem aspas) e `when` (quando ele vale).
- **`name` e `label`:** os nomes mostrados no FastSim, em português, inglês e espanhol.

Ele é gerado das definições do editor (`node scripts/build-evlm-catalog.mjs`); um teste falha se ficar diferente do gerado.

### Pela IA e pela linha de comando

As mesmas funções da página (compilador, FastSim e avaliador dos `checks`; o núcleo comum é `assets/js/evlm/run.js`) respondem a uma IA,
ao terminal e ao EEVL Scripts:

- **AI Connection** ([tools.json](../../experiments/ai-connection/tools.json)): `evlm.catalog` (componentes, ou um com pinos e argumentos),
  `evlm.validate` (os problemas com linha e coluna, sem simular) e `evlm.simulate` (simula no Worker do FastSim, com `parameters`,
  `signals` e `maxPoints`, e devolve os checks com a linha de cada um). `parameters` (número, matriz, texto ou `true`/`false`) vai ao
  compilador: validação, `requirements`, limites, `for`, variantes e simulação usam os mesmos valores, e um valor que viola um deles
  devolve o problema sem simular. `passed` é `null` quando o modelo não tem checks.
- **Terminal**, na raiz do repositório, só com modelos de confiança (o código EEVL Scripts e o C deles rodam na máquina):
  ```
  node scripts/evlm.mjs validate modelo.evlm
  node scripts/evlm.mjs check modelo.evlm outro.evlm --param Vin=12 --lang pt-BR
  node scripts/evlm.mjs simulate modelo.evlm --points 100 --signals vout,iL
  ```
  `check` lista cada check com ✓ ou ✗ e sai com 1 quando um falha (2 quando um arquivo não pode ser simulado), base para conferir os
  modelos a cada PR; `--json` dá uma linha JSON por arquivo. `--param` aceita número, `[1 2; 3 4]`, `true`/`false` e texto (`mode=srf`
  ou `mode='srf'`), com o mesmo efeito de `parameters`: `--param N=6` monta seis fases.
- **EEVL Scripts:** `r = simulate('modelo.evlm', 'N', 6)` (ou `simulate('modelo.evlm', p)`, com `p` uma estrutura) devolve uma
  estrutura com `t`, `signals`, `time`, `checks`, `passed`, `params` (os valores efetivos) e `info`, com **todas** as amostras gravadas
  (sem os 200 pontos nem o teto de 5000 da AI Connection, que reduz o mesmo resultado só depois). `[ok, problemas] = validate(...)`
  confere sem simular. O arquivo vem da pasta aberta, como em `readmatrix`; ver
  [SCRIPT-RUNTIME.md](../SCRIPT-RUNTIME.md#modelos-evlm-simulate-e-validate-fn-evlmjs).

## 5. Exemplo mínimo completo

````
evlm 1
model rc_pi
  parameters
    R = param(1e3, unit='ohm', min=0, label='Resistência')
    C = param(1e-6, unit='F', min=0, label='Capacitância')
    Kp = param(0.5, group='PI', label='Ganho proporcional')
    Ki = param(100, unit='1/s', group='PI', label='Ganho integral')
    Ts = param(1e-4, unit='s', label='Período do controle')
  end
  ```evls functions
  function u = pi1(e, t, Kp, Ki, Ts)
    persistent xi = 0
    xi = xi + Ki*Ts*e;
    u = Kp*e + xi;
  end
  ```
  netlist
    V1 = vcontrolled(p=a, n=gnd, u=u)
    R1 = resistor(p=a, n=vc, R=R)
    C1 = capacitor(p=vc, n=gnd, C=C)
    VM = voltmeter(p=vc, n=gnd, v=y)
    REF = constant(y=r, value=1)
    ERR = sum(u1=r, u2=y, y=e, signs='+-')
    CTL = script(fn=pi1, inputs=[e], outputs=[u], args=[Kp, Ki, Ts], Ts=Ts)
    P1 = probe(u=y, name='vc')
  end
  simulation = transient(tStop=0.02, dt=1e-5)
  checks
    c1 = steady(y, min=0.98, max=1.02, after=0.015, label='Segue a referência')
  end
end
````
