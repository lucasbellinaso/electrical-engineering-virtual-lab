# Simulador rápido de sistemas chaveados (tipo PSIM/Simulink) — contrato de trabalho

A barra superior segue o EEVL Scripts: **Exemplos** e **Apps** centralizados;
**Ajuda**, modo do apresentador, offline e configurações à direita.
Em Configurações, o tamanho da fonte (12, 13, 16 ou 20 px, padrão 13) é
persistido no navegador por aplicativo. Afeta scripts, texto .evlm, código C,
Workspace e console (com a escala relativa dos cabeçalhos preservada), sem
alterar o Canvas, a simulação ou o estilo das figuras científicas.

Estado: **Beta no catálogo principal (`experiments/fast-sim/`), nível de validação experimental**; o motor e o front-end textual foram integrados pela PR #190. A prontidão e os limites da publicação estão em [FASTSIM-RELEASE-READINESS.md](FASTSIM-RELEASE-READINESS.md). Este documento é o contrato
entre o motor (`assets/js/fastsim/`), a ponte de scripts (`assets/js/script/exec/function-module.js`),
o domínio do editor (`assets/js/editor/domains/fastsim*.js`) e o aplicativo (`experiments/fast-sim/`).
Não substitui o EEVL Spice (`experiments/circuit-editor/`), que usa MNA completa e modelos de
dispositivos; aqui os modelos são simplificados para velocidade, conforme o item 8 de
[ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md) ("não impor MNA a diagramas causais").

## 1. Ideia numérica

- **Rede linear por partes (PWL).** Elementos físicos (elétricos, mecânicos rotacionais e térmicos)
  são lineares; chaves e diodos são resistências `Ron`/`Roff` (mais fonte `Vf` em série quando
  conduzem). Para cada combinação de estados das chaves (topologia) a rede é um sistema LTI
  `dx/dt = A x + B u`, `y = C x + D u`, com `x = [i_L; v_C]` (ou análogos mecânico/térmico).
- **Construção de A,B,C,D por topologia.** Indutores viram fontes de corrente de valor `x_k`,
  capacitores viram fontes de tensão de valor `x_k`; resolve-se a rede resistiva por MNA densa
  (`msolve` de `assets/js/core/matrix.js`) para cada coluna unitária de `[x; u]`, obtendo `v_L`
  (→ `di/dt = L^{-1} v_L`, com matriz de indutâncias acopladas) e `i_C` (→ `dv/dt = C^{-1} i_C`),
  além das saídas medidas (tensões entre nós, correntes de ramos, corrente em cada chave).
- **Discretização exata (ZOH) em cache.** `Ad = e^{A h}`, `Bd = ∫ e^{A τ} dτ B` via `c2d` de
  `assets/js/core/control.js`. O par `(Ad, Bd, C, D)` é guardado em um `Map` com chave igual à
  string de estados das chaves. Em regime, um passo é só `x ← Ad x + Bd u` (explícito, estável
  mesmo com `Roff` grande). Limite de cache configurável (padrão 4096 topologias, LRU).
- **Diodos/comutação natural.** Após escolher a topologia pelos comandos, verifica-se a
  consistência dos diodos **no início e no fim de cada passo** (corrente direta negativa em diodo conduzindo ou tensão direta positiva
  acima de `Vf` em diodo bloqueado). Inconsistência → troca de estado e repetição do passo
  quando a própria condição inicial do trecho exige outra topologia. Se a troca surge no fim,
  resolve-se a nova topologia mantendo fixo o estado já integrado. Com eventos habilitados,
  a localização do cruzamento pode subdividir o trecho antes dessa verificação.
  Cada verificação aceita a última iteração consistente (limite padrão de 8).
  **Recuperação local.** Em uma rede com estado dinâmico e pelo menos duas iterações permitidas,
  a falha de convergência ao final do trecho restaura a topologia inicial e reduz pela metade o
  número de divisões de tempo tentadas. Após o sucesso, a próxima tentativa pode dobrar de tamanho,
  limitada ao próximo evento. O motor permite até oito cortes por intervalo entre eventos,
  até o limite de uma divisão de tempo. A entrada permanece retida. O controle digital mantém
  seu relógio e somente trechos aceitos contribuem para perdas. A estatística `recoverySplits`
  informa quantos cortes foram necessários. Uma inconsistência já presente no início do trecho
  ou uma rede sem dinâmica não se beneficia desse recurso. Sem recuperação, ao esgotar
  `maxSwitchIter` com inconsistência, a execução falha com `FASTSIM_CONVERGENCE`, dispositivo,
  motivo e deslocamento em segundos. O motor acrescenta o tempo absoluto e o índice do passo
  à mensagem recebida pelo Worker. Descartar amostras parciais de uma execução interrompida.
- **Separação de dinâmicas (multitaxa).** Cada domínio físico forma uma rede separada (domínios
  não se conectam diretamente no editor). Rede elétrica a cada `dt`; rede mecânica a cada
  `mechDecimation·dt`; rede térmica a cada `thermalDecimation·dt`, com potência injetada média no
  intervalo. Acoplamentos entre domínios (torque do motor, fonte de força contraeletromotriz,
  perdas → fluxo térmico, temperatura → parâmetro; este último só nos passos térmicos, ver "Dependência da temperatura" na seção 8) são entradas `u` mantidas constantes no passo
  da rede que as recebe (atraso de um passo do domínio mais lento; documentado como limitação).
- **Blocos de sinal (causais).** Ordenação topológica; blocos com estado (integrador, FT contínua)
  quebram laços algébricos; laço algébrico sem estado → erro explícito. FTs contínuas são
  discretizadas exatamente com `dt` (ZOH na entrada); FTs discretas rodam no seu `Ts`.
- **Comutação PWM.** Por padrão (`simulation.switchingEvents: false`) os instantes de comutação ficam quantizados em `dt` (o passo deve
  ser ≪ período de chaveamento, p. ex. `dt = 1/(100·fsw)` ou menor). Com `switchingEvents: true` os blocos `pwm`/`compare` calculam o
  instante exato do cruzamento dentro do passo e a rede divide o passo nesses instantes (seção 9, "Eventos de comutação"); o passo pode
  então ser bem maior (ver desempenho e precisão na seção 10). Com `switchingEvents` e localização ativa os diodos e tiristores também têm o cruzamento por zero localizado e o passo dividido nele (seção 9).

**Paleta do editor (fontes, transformador e sinais).** As fontes elétricas ficam em "Elétrico": tensão CC (`vdc`, desenho de fonte ou
bateria), tensão CA (`vsine`, ou `vsine3p`: três fontes independentes, com pinos `a an b bn c cn`), corrente CC (`idc`) e corrente CA
(`isine`, `Ipk`, ou `isine3p`). O transformador de 2 a 6 enrolamentos e os indutores acoplados são um item só; a fonte de sinal
(constante, degrau, seno, rampa, portadora) também, na categoria "Entradas e saídas de sinais", junto do scope (`probe`) e da Sonda (item de paleta, ver seção 13: a Sonda mede uma rede; o scope `probe` grava o sinal de um bloco e não abre janela). O tipo se
escolhe nas propriedades. As fontes CA têm também a variante bifásica (`vsine2p`, `isine2p`, `vsine2pc`, `isine2pc`: pinos `a an b bn`; a segunda fase
atrasa `shift` graus: 90 (alfa-beta), 120 ou 180). As fontes CA têm ainda a variante de controle externo (`vsinec`,
`isinec`, `vsine3pc`, `isine3pc`): entradas de sinal para amplitude, frequência (Hz) e fase (graus; comum às três fases). O ângulo
integra a frequência, então a onda fica contínua quando ela muda; pino solto usa o valor da propriedade. Como toda fonte
controlada por sinal, a saída responde um passo depois. `vgnd` e `vsine3` saíram da paleta e continuam abrindo e simulando em arquivos salvos.

## 2. Unidades e analogias

| Domínio | "Tensão" (esforço) | "Corrente" (fluxo) | R | C | L |
|---|---|---|---|---|---|
| elétrico | V | A | Ω | F | H |
| mecânico rotacional | velocidade angular ω (rad/s) | torque (N·m) | 1/B (atrito viscoso B em N·m·s/rad) | inércia J (kg·m²) | 1/k (mola) |
| térmico | temperatura (°C) | potência (W) | Rth (K/W) | Cth (J/K) | — |

O nó de referência mecânico é a carcaça parada (ω = 0); o térmico é o nó de 0 °C, e a temperatura
ambiente entra por fonte de "tensão" `Tamb`.

A coluna L do mecânico (mola, 1/k) é só a analogia: ainda não há componente de mola, de atrito de Coulomb nem rendimento na engrenagem
(`gearbox` é ideal, com atrito viscoso `B` opcional). `B = 0` no `bearing`/`friction` vale como sem atrito (eixo livre).

## 3. Formato do modelo (`eevl-fastsim-model`, versão 1)

```js
{
  format: 'eevl-fastsim-model', version: 1,
  name: 'inversor-motor', title: {en, 'pt-BR', es}, description: {...},
  constants:  { fsw: 10000 },                 // de compilação: só números (ou matrizes number[][])
  parameters: { Vdc: { value: 600, unit: 'V', description: '...' } },  // por simulação, editáveis
  states:     { S0: 'zeros(1,8)' },           // valores iniciais de estados de scripts (expressões)
  scripts: {
    init: '...',        // EEVL Scripts: roda antes da simulação; vê constants e parameters
    functions: '...',   // funções chamadas pelos blocos de script durante a simulação
    post: '...'         // roda após; vê workspace do init + sinais registrados (vetores coluna) + t
  },
  simulation: { tStop: 0.5, dt: 1e-6, mechDecimation: 10, thermalDecimation: 1000,
                decimation: 10, recordInterval: 0, maxSwitchIter: 8, cacheLimit: 4096,
                switchingEvents: false, eventQuant: 1/64, eventCacheLimit: 8192,   // eventos: ver seção 9
                physicalCoupling: 'explicit', autoEventQuant: false, steadyStart: false,   // steadyStart: ver SEP-EMT-START.md
               
                autoDecimation: false },                                            // multitaxa automática: ver seção 9
  diagram: <documento eevl-editor-document v4 do editor> ,   // layout interno + componentes + fios (mesmos tipos da seção 4; contagens de portas são parâmetros)
  netlist: { components: [ {id, type, params, ports:{porta: 'nome-da-rede'}} ] },  // alternativa a `diagram` (ver abaixo)
  external: { ports: [ {id, kind, domain, side, offset} ], symbol: {...} },  // layout externo
  submodels: { <tipo>: <modelo eevl-fastsim-model> }          // netlist generalizada hierárquica
}
```

**Valores que não são número na tabela de parâmetros.** Um parâmetro do modelo principal também pode ser um texto entre aspas simples (`'srf'`), `true` ou `false`, ou as palavras de período `inherit` e `continuous`. Com `choices` no `.evlm`, a aba Modelo mostra uma lista; `true` e `false` são uma caixa de marcar. Quando o parâmetro escolhe o `case` de `variants`, simular ou salvar redesenha o diagrama do caso escolhido. A varredura CC oferece só os parâmetros de um número. Teste: `tests/fastsim-text-parameter.test.mjs`.

**Origem do valor de um parâmetro escrito por nome.** No inspetor, um campo que contém nomes (`Vdc`, `Rl/2`) mostra abaixo de si, para cada nome definido, `Vdc → 48 V (parâmetro do modelo)` e o botão ↗ que leva à definição: a linha da tabela de parâmetros ou constantes (aba Modelo) ou a atribuição no script `init` (aba Scripts). O valor de uma variável do `init` só aparece depois de simular e some quando o modelo é editado (antes, o inspetor mostra só o lugar da definição). O mesmo mecanismo vale para o EEVL Spice (variáveis do script inicial). Infraestrutura compartilhada em `assets/js/editor/param-origin.js`; cada aplicativo fornece a função `paramOrigin(componente, parâmetro, texto)` ao editor.

- **Parâmetros de componentes** podem ser número ou **expressão** (string) no idioma do Script
  EEVL Scripts, avaliada no workspace após o `init` (ex.: `'Vdc/2'`, `'Kp_id'`, `'[1 2; 3 4]'`). A ponte
  acrescenta ao final do `init` atribuições geradas `fsp__<k> = <expr>;` e lê os valores do
  workspace; nunca usa `eval`/`Function`.
- **Submodelos (modelos dentro de modelos).** Um modelo completo tem: *constantes* (compilação), *parâmetros* (a cada simulação), script `init`,
  *states*, netlist generalizada (`diagram`/`netlist` com instâncias de outros modelos), scripts `functions` (durante) e `post` (depois), layout
  interno (`diagram`) e externo (`external`). Todo submodelo em `submodels: {<chave>: <modelo>}` tem esse mesmo formato.
  - **Instância.** No `diagram`, o tipo é `sub.<chave>` (não `sub:<chave>`: o registro do editor só aceita `[A-Za-z0-9_.-]` em nomes de tipo);
    num `netlist`, vale `type: '<chave>'` (ou `sub.<chave>`). `assets/js/fastsim/submodel.js` deriva o descritor do tipo e o registra dinamicamente no
    pacote `fastsim-sub` (`createFastSimRegistry(submodels)`; `interface: true`, para conviver com o domínio `fastsim`): **portas** = componentes
    `port` do diagrama interno (nome = `name`, tipo = `portKind`; `in` vira entrada `signal-in` da instância, `out` saída
    `signal-out`); **lado** por `external.ports: [{id, side:'l'|'r'|'t'|'b', order}]`, senão entradas à esquerda, saídas à direita e portas físicas
    alternando esquerda/direita; **tamanho** `H = max(40, 20·n+20)` (n = portas da maior lateral) e `W = max(80, 20·n_topo/base+20)`; título
    `external.symbol.label` (senão `name`, senão a chave); **parâmetros** da instância = `parameters` do submodelo (texto, padrão = valor).
  - **Achatamento** (`flattenModel`, recursivo, ciclos são erro): ids `<instância>/<filho>`; nomes de `probe` e sinais de sensores ganham o prefixo `<instância>/`
    (no `post` pontos/barras viram `_`: `X1/vo` → `X1_vo`); `states` do filho viram `<instância>__<nome>`. Como o EEVL Scripts não tem estruturas nem
    renomeação segura de variáveis, **cada instância tem um escopo de init próprio** (`flat.scopes`): o `init` do filho roda num workspace separado com suas
    constantes e parâmetros injetados; parâmetro da instância que difere do padrão do submodelo é avaliado no workspace do **pai** (pode ser expressão em
    constantes/parâmetros/variáveis do pai), e o padrão no do **filho**; expressões de parâmetros dos componentes do filho e de seus `states` são avaliadas no workspace do filho.
    Filho não enxerga variáveis do pai que não tenham sido passadas por parâmetro. `functions` do filho entram uma vez por submodelo no texto final **com os nomes das
    suas funções prefixados pela chave** (`ctrl` em `buck` vira `buck__ctrl`; a mesma chave em escopos distintos ganha `<chave>_<n>__`): o prefixo é aplicado no código-fonte
    com o lexer do EEVL Scripts, que troca só tokens de identificador (definições, chamadas, `@nome`), nunca strings, comentários, números nem campos (`s.ctrl`), e o parâmetro
    `fn` dos blocos `script` (e dos elementos não lineares `mode: 'fn'`) do submodelo é reescrito junto; assim dois submodelos podem definir `ctrl` sem conflito (o do modelo raiz
    não é renomeado; colisão com um nome já prefixado ainda é erro). Funções do pai não são vistas por nome dentro do filho se este define uma de mesmo nome (a do filho vence);
    uma função do pai que o filho **não** redefine continua acessível (o módulo é um só). Limitação: nomes de função escritos em strings (`feval('ctrl', …)`) não são reescritos.
    **Bibliotecas aninhadas:** `submodels` dentro de um submodelo valem para as instâncias dele e de seus descendentes; o tipo de uma instância é buscado primeiro na biblioteca do próprio
    submodelo que contém a instância, depois na do pai, e assim até a do modelo raiz (o primeiro que define o nome vence; o mesmo nome pode existir em escopos distintos). Ciclos
    (direto, indireto ou via biblioteca aninhada) são erro com o caminho (`submodelos em ciclo: a > b > a`; a detecção é por definição, não por nome). O `post` de cada instância roda após o do pai, no workspace dela, vendo só os sinais
    `<instância>/…` (sem o prefixo) e `t`; ids de figura iguais entre `post`s se sobrescrevem. Limitações: a edição gráfica de submodelos aninhados (abrir/criar a partir da seleção dentro de um submodelo que
    tem `submodels`) ainda usa só a biblioteca do modelo raiz no editor (a simulação e `reconcileModel` respeitam o escopo); o padrão de um parâmetro só se propaga para instâncias existentes se a instância não o tiver sobrescrito (instâncias de
    diagrama guardam o texto do padrão e, enquanto igual a ele, valem como "não sobrescrito").
  - **GUI** (aba Modelo › Submodelos): criar vazio, criar a partir da seleção (move os componentes, cria um `port_*` por rede que cruza a fronteira e liga a
    instância refazendo os fios em L; constantes/parâmetros do pai usados nas expressões viram parâmetros do submodelo repassados pela instância; a
    conectividade achatada antes/depois é comparada e a operação é cancelada se mudar — `extractSubmodel` + `sameConnectivity`), abrir (duplo clique na instância),
    renomear, excluir (só se sem uso). Dentro de um submodelo há trilha (Modelo › Sub), tabelas, scripts e o editor de layout externo (lado/ordem das portas e
    título); voltar salva e reconcilia as instâncias (`reconcileModel`). A trilha fica oculta no modelo raiz. Simular só no modelo raiz.
  - **Símbolo no Canvas:** ao lado da trilha, **Circuito | Símbolo** troca o que o mesmo Canvas mostra. Em Símbolo aparecem a moldura, os pinos e o título do bloco, e
    valem as ferramentas de desenho e texto de sempre (linha, seta, caixa, círculo, caneta, imagem, LaTeX no texto). Os quadrados mudam o tamanho (passo de 20 px, nunca
    menor que os pinos pedem) e arrastar um pino muda o lado e a ordem; os mesmos valores estão em «Layout externo», para quem usa o teclado. Tudo é desfeito e refeito
    como um desenho. Um traço novo tem a cor do tema e a espessura dos símbolos, e nada disso é escrito no texto; a amostra «do tema» volta a ela. Só entram desenhos e
    textos, até 200: o que passa disso, ou um componente colado, é recusado inteiro, com o motivo. O que fica atrás é desenhado primeiro. No modelo protegido, o símbolo aparece e não muda.
    O símbolo não muda a netlist. Um bloco que cresce pode cobrir os vizinhos no modelo: os fios acompanham os pinos, mas os componentes ficam onde estavam.
    Os dados são os de `external` ([evlm/README.md](evlm/README.md)); o documento do Canvas guarda moldura e pinos em `meta.symbol` enquanto a vista está aberta
    (`assets/js/evlm/symbol-edit.js`, `experiments/fast-sim/symbol-mode.js`). Testes: `tests/evlm-symbol-edit.test.mjs` e `scripts/check-fastsim-symbol-edit-browser.mjs`.
- **Sinais:** valores `Float64Array` com largura (`width`) ≥ 1; tipo `dtype` ∈
  `real | bool | int | complex`. bool/int são números (0/1; inteiros) guardados em `Float64Array`; **complexo é intercalado `[re, im]`**
  e `width` conta elementos complexos (o vetor tem comprimento `2·width`). O `dtype` é inferido na compilação junto com a largura
  (`BLOCKS[t].types(params, inT)`; padrão `real`): `compare`, `not`, `pwm` → bool; `quantizer` com `dtype: 'int'` → int; `sum`/`product`
  só de int/bool → int; `real2complex` → complex; `gain`/`sum`/`product`/`divide`/`mux`/`demux`/`zoh`/`delay`/`script`/`tf`/`dtf`/`integrator`/`saturation` propagam complexo (semântica em "Blocos complexos", seção 9); `datatype`
  converte. Conversões implícitas real ↔ bool/int são livres (bool é 0/1). **Erros de compilação:** sinal complexo em bloco que não o aceita
  (p. ex. `compare`, `deadzone`, `relay`, fontes/chaves físicas) e sinal bool em entrada que exige número (`complex2real`, `abs_angle`);
  real/int em porta complexa converte (im = 0). **Registro:** sinal complexo vira duas séries `nome.re` e `nome.im` (no `post`:
  `nome_re`, `nome_im`); bool/int/real viram uma série `nome`. Nenhum campo novo é obrigatório no modelo (compatível com arquivos antigos).

- **Forma textual.** O mesmo modelo pode ser escrito/lido como texto (`model … end`, front-end sem mudanças no motor): ver [FAST-SIM-TEXT.md](FAST-SIM-TEXT.md) (`assets/js/fastsim/text-model.js`, aba Texto da página).

## 4. Biblioteca de componentes (tipos do domínio `fastsim`)

Portas: `e` = elétrica (`kind:'electrical', domain:'electrical'`), `m` = mecânica
(`kind:'electrical', domain:'mechanical'`), `th` = térmica (`kind:'electrical', domain:'thermal'`),
`in`/`out` = sinal (`signal-in`/`signal-out`, `domain:'signal'`).

**Contagens de portas são parâmetros.** (Também `logic`/`minmax` com `n`, `selector` com `mode` e `mathfn` com `fn`: ver a tabela abaixo.) `sum` (`signs`: uma entrada por sinal), `product`, `mux` e `demux` (`n`) `script` e `expression` (`nin`, `nout`) têm uma única entrada
na paleta; o descritor do editor declara `ports` como função dos parâmetros (mecanismo genérico do editor, ver `docs/VISUAL-EDITOR.md`, "Portas dependentes de
parâmetros"), de modo que mudar o parâmetro no inspetor acrescenta ou remove portas (ids `u1..un`, `y1..ym`; o bloco cresce com as portas, no máximo 16 de cada lado)
e os fios nas portas removidas são apagados no mesmo passo de desfazer. Os tipos antigos de cada contagem (`sum3`, `sum4`, `mux3`, `mux4`, `mux6`, `demux3`, `demux4`,
`demux6`, `script1`, `script3`, `script4`, `script6`) continuam abrindo: são *aliases* ocultos do pacote (`FASTSIM_ALIASES`) que `fromJSON` migra para o tipo base com
`n` / `nin` / `nout` (os ids de porta não mudam, então os fios valem). Arquivos salvos antes de existirem esses parâmetros recebem o padrão (`n = 2`, `nin = nout = 2`, que
era o que `mux`, `demux` e `script` desenhavam). A conexão de submodelo é um só tipo do editor, `port` ("Conexão de submodelo"), com o parâmetro `portKind` (`e` elétrica, `m` mecânica rotacional, `th` térmica, `in` sinal de entrada, `out` sinal de saída), que define o pino (`p`, `y` para `in`, `u` para `out`). Os tipos antigos `port_e`, `port_m`, `port_th`, `port_in` e `port_out` abrem como `port` + `portKind` (aliases do pacote). Na paleta, `label` aparece como "Ligação remota".

**Início das senoides.** Em `sine`, `vsine` e `vsine3`, **Instante de início** (`startTime`) é um tempo finito e não negativo em segundos.
O padrão de 0 s inicia a senoide na primeira amostra. Os diagramas salvos devem conter os dois campos de inicialização. A partir desse instante, inclusive, a saída é
`offset + A·sin(2πf·(t − startTime) + φ)`, com `f` em Hz e `φ` convertido de graus para radianos.
**Valor antes do início** (`beforeStart`) escolhe entre **Valor inicial da senoide** (`initial`, padrão),
que mantém `offset + A·sin(φ)`, e **Offset** (`offset`), que mantém apenas a componente constante e pode causar um salto.
Em `vsine3`, o offset é zero, a amplitude é `Vll·√(2/3)` e as fases são `φ`, `φ − 120°` e `φ − 240°`.
Com eventos ativos, a rede avança com o valor no ponto médio de cada trecho. Sem eventos, alinhe `startTime` à grade de `dt` para evitar que um salto fique dentro do passo.

| Tipo | Portas | Parâmetros |
|---|---|---|
| `ground` | e: `p` | — |
| `resistor` | e: `p`,`n`; in: `u` (só com `extR`) | `R`; `extR` (controle externo: o valor é o sinal em `u`, ver "Valor por controle externo" na seção 8) |
| `inductor` | e: `p`,`n`; in: `u` (só com `extL`) | `L`, `extL` (controle externo, seção 8), `i0`, `measure` (`v`, `i`, `vi`, e `l`/`il` para a corrente interna `iL` do ramo indutivo, sinal `<id>.iL`; `i` é a corrente nos terminais, `I_<id>`, e as duas diferem por `vL/rpar` quando `rpar` > 0; ver [validação](validation/fastsim-corrente-terminal-indutor.md)), `rser` (resistência série, DCR; valor único, sem variação com a temperatura; 0 = nenhuma; finito e ≥ 0, senão a simulação é recusada), `rpar` (resistência em paralelo; 0 = nenhuma; necessária para indutores em série/corte de indutores) |
| `capacitor` | e: `p`,`n`; in: `u` (só com `extC`) | `C`, `extC` (controle externo, seção 8), `v0`, `rser` (resistência série, ESR; valor único, sem variação com a temperatura; 0 = nenhuma; finito e ≥ 0, senão a simulação é recusada, sem correção silenciosa; ver [validação](validation/fastsim-resistencias-parasitas.md)) |
| `vdc` | e: `p`,`n` | `V` |
| `vsine` | e: `p`,`n` | `Vpk`, `f`, `phase` (graus), `offset`, `startTime`, `beforeStart` |
| `vsine3` | e: `a`,`b`,`c`,`n` | `Vll` (rms linha), `f`, `phase`, `startTime`, `beforeStart` |
| `idc` | e: `p`,`n` | `I` |
| `vcontrolled` | e: `p`,`n`; in: `u` | `gain`; `symbolStyle` (`pin` \| `name`), `signal` — com `name` não há pino `u`: o sinal é o rótulo ou medidor nomeado escrito acima do losango, depois do ganho quando não é 1 (desenho compartilhado com o EEVL Spice) |
| `icontrolled` | e: `p`,`n`; in: `u` | `gain` (corrente `gain·u` de `p` para `n` por dentro); `symbolStyle`, `signal` como em `vcontrolled` |
| `switch` | e: `p`,`n`; in: `g` (não existe com `symbolStyle = timed`) | `Ron`, `Roff`; comando próprio (`symbolStyle = timed`, também na `switch_nc`): `contact0` (`closed`, `open`), `tFlip`, `tBack` (s; negativo = nunca) |
| `switch_nc` | e: `p`,`n`; in: `g` (fechada com o comando em 0) | `Ron`, `Roff` |
| `switch_spdt` | e: `p` (comum), `n` (NA), `q` (NF); in: `g` | `Ron`, `Roff` |
| `diode` | e: `a`,`k` | `level` (`basic` = nível 2, padrão; `ideal` = nível 1: sem queda, sem resistência de condução e sem perdas; esconde os demais), `Ron`, `Roff`, `Vf`, `symbolStyle` (só o desenho, ícones como no diodo do EEVL Spice: `standard-diode` padrão, `schottky`, `zener`, `tvs`; não muda o modelo) |
| `opamp` | e: `p` (+), `n` (−), `o` (saída) | `level` (`ideal` = nível 1, padrão: ganho 1e6 sem polo nem Rout; `basic` = nível 2: `gain` (Aol), `gbw`, `rout`; polo único em GBW/Aol). Sem saturação nas alimentações |
| `igbt` | e: `c`,`e`; in: `g`; th: `j` (opcional) | `level` (`basic`, padrão, ou `ideal`: sem `Vce0`, `Vf`, `rce`, `rf` nem energias de comutação; como o `diode`), `Ron`, `Roff`, `Vce0`, `rce`, `Vf`, `rf`, `Eon`, `Eoff`, `Err`, `Vref`, `Iref`, `Rth_jc`, `Cth_j` (0 = sem capacitância de junção), `Tj0`; opcionais (padrão 0 = sem efeito): `alphaR` (1/K), `kVce0`, `kVf` (V/K), `alphaE` (1/K), `Tref` (°C, 25) — dependência da temperatura de junção, seção 8 |
| `vgnd` | e: `p` | `V` (fonte CC entre `p` e o terra) |
| `cinductor` | e: `a1`,`b1`,`a2`,`b2` | `L1`, `L2`, `k` (\|k\| < 1), `i1`, `i2`, `rpar` (indutores acoplados; mútua `M = k√(L1 L2)`; difere do SPICE, que liga dois indutores por `partner`) |
| `transformer` | e: `p1`,`p2`,`s1`,`s2` | `level` (`ideal`\|`equivalent`\|`coupled`), `n1`,`n2`, `lm`, `rpar`, `r1`,`r2`, `ll1`,`ll2`, `L1`,`L2`,`k`,`mut` (seção 8) |
| `transformer3`…`transformer6` | e: `w1a`,`w1b`…`w6a`,`w6b` | `level` (`ideal` ou `equivalent`), `lm`, `rpar`, `n1..nN`, `r1..rN`, `ll1..llN` |
| `nl_resistor` | e: `p`,`n` | `mode` (`table`\|`fn`), `v`, `i` (tabela (v, i)), `fn`, `range`, `n` (função amostrada), `gmin` (S) — ver "Elementos não lineares" na seção 8 |
| `diode_curve` | e: `a`,`k` | `Is`, `n`, `Vt`, `range`, `segments`, `gmin` (Shockley amostrado em PWL) |
| `sat_inductor` | e: `p`,`n` | `mode` (`simple`\|`table`\|`fn`), `Lunsat`, `Lsat`, `Isat`; `i`, `lambda` (tabela (i, λ)); `fn`, `range`, `n`; `i0`, `rpar`, `measure` (como o `inductor`; `l`/`il` gravam a corrente interna `<id>.iL`; a energia `½ L iL²` do indutor linear não vale para a característica não linear) |
| `nl_capacitor` | e: `p`,`n` | `mode` (`table`\|`fn`), `v`, `q` (tabela (v, q)), `fn`, `range`, `n`, `v0`, `rser` |
| `voltmeter` | e: `p`,`n`; out: `v` (com `grounded=1`: e: `p`; out: `v`) | `grounded` (0: V(p)−V(n); 1: V(p), sem a porta `n`); desenho: `name`, `symbolStyle`, `signHeight`, `signGap`, `output`, ignorados pelo motor |

No editor é o mesmo componente, `voltmeter`, com `symbolStyle` (círculo em relação à terra, círculo diferencial, amplificador, nome, sinais)
(ver [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#voltímetro-compartilhado-implementado)): `normalizeComponent` o entrega ao
motor como `voltmeter` com `grounded=1` (em relação à terra: `circle`, `name`) ou sem ele (diferencial: `differential`, `amplifier`, `signs`).
A saída `v` do `circle` e do `differential` é opcional (`output`, padrão desligado; o `amplifier` tem sempre saída) e é um **sinal** (no EEVL Spice a
saída é uma tensão de nó); sem saída a leitura continua registrada como `<id>`. Os tipos `name` e `signs` não têm pino de sinal: agem
como rótulo remoto. A leitura é registrada com o `name` e publicada sob ele: todo rótulo (`label`) com esse nome recebe o sinal
(`toNetlist` dá à rede desses rótulos o nome do medidor; `attachNamedMeters` em `model.js`). No texto a rede tem o próprio nome
(`VM1 = voltmeter(p=n2, v=vmid, grounded=1, name='vmid', symbolStyle='name')`, `u=vmid` no consumidor; numa netlist o `v=` pode ser omitido) e o
diagrama gerado do texto põe nos consumidores rótulos com esse nome. São erro, comparando nomes sem distinguir maiúsculas/minúsculas
(como o Inspetor): dois voltímetros com o mesmo nome; nome igual ao id de um componente; rótulo ou rede cujo nome difere do sinal só em
maiúsculas; o nome num rótulo de rede física ou de rede que já tem produtor de sinal; `v` de um medidor com nome ligado a outra rede.
No texto, um `circle` com saída ligada e nada em `v` grava `output=1`, para que a ida e volta texto → diagrama preserve o pino. Não há
tipo `vprobe` (nem no editor, nem no motor, nem no texto).
| `ammeter` | e: `p`,`n`; out: `i` (opcional: livre = sem saída) | apresentação: `symbolStyle` (`circle`, `arrow`, `hall`), `name` (`arrow`, `hall`), `output=1` (círculo com saída e nada em `i`). Amperímetro compartilhado com o EEVL Spice ([SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#amperímetro-compartilhado-implementado)): `i` é um sinal (a corrente de `p` para `n`, em A); `arrow` publica o sinal sob o nome (rótulo automático, sem pino); `hall` tem sempre o pino e, com nome, a rede do pino recebe o nome. No editor, o círculo só tem o pino `i` com `output` ligado. |
| `mosfet` | e: `d`,`s`; in: `g`; th: `j` (opcional) | `level` (`basic`, padrão, ou `ideal`; como o `igbt`), `Ron`, `Roff`, `Vf`, `rf`, `Eon`, `Eoff`, `Err`, `Vref`, `Iref`, `Rth_jc`, `Cth_j`, `Tj0` (como o `igbt`, com `Vce0 = 0` e `rce = Ron`; mesmos `alphaR`, `kVce0`, `kVf`, `alphaE`, `Tref`) |
| `thyristor` | e: `a`,`k`; in: `g` | `Ron`, `Roff`, `Vf`, `Ih` (corrente de manutenção), `initialState` (`off` bloqueado, padrão; `on` conduzindo) |
| `dc_machine` | e: `a`,`b`; m: `shaft` | `Ra`, `La`, `k` (V·s/rad = N·m/A), `J`, `B`, `w0` |
| `pv_generator` / `pv_generatorc` | e: `p`,`n`; in (só `pv_generatorc`): `G`, `T` | `pvModel` (`desoto`, padrão, ou `iec`), `Voc`, `Isc`, `Vmp`, `Imp`, `alpha`, `beta` (%/°C), `cells`, `Ns`, `Np`, `Rd` (só `iec`); `pv_generator` também `G` (W/m²) e `T` (°C); família «G e T nos parâmetros / Entradas G e T», categoria Geradores e máquinas |
| `cpl_dc` | e: `p`,`n`; in (só com `extP`): `P` | `pdir` (`load`, padrão, ou `gen`), `extP`, `P` (W, ≥ 0), `Imax`, `Vmax`, `Vmin`, `vneg` (`block` ou `cc`), `startup` (`cc` ou `soft`); categoria «Cargas e Geradores» |
| `cpl_ac1` | e: `a`,`an`; in: `theta` (sempre), `amp` (`ampsrc = ext`), `f` (`extF`, só com `ampsrc = internal`) e `P`, `Q`, `FP` conforme as caixas «Controle externo» e `pqmode` | `pqmode`, `pdir`, `qdir`, `extP`, `extQ`, `extFP`, `P`, `Q`, `FP`, `Imax` (pico), `Slim` (vazio = sem limite), `Vmin`, `priority`, `ampsrc` (`internal`, `ext`, `nominal`), `Vnom`, `extF`, `f`; categoria «Cargas e Geradores» |
| `cpl_ac3` | e: `a`,`b`,`c` (e `n` com `conn = Y`); in: `theta` (com `angle = ext`) e, sem carga por fase, `P`, `Q`, `FP` conforme as caixas «Controle externo» e `pqmode` | `angle` (`ext`, `int` = mede o próprio ângulo, sem `theta`), `Vn` (linha, eficaz; com `int`), `pqmode` (`pq`, `pf`, `ponly`, `qonly`), `pdir`, `qdir`, `extP`, `extQ`, `extFP`, `P`, `Q`, `FP`, `Imax` (pico por fase), `Slim` (vazio = sem limite), `Vmin`, `priority` (`auto`, `P`, `Q`, `FP`), `pqform` (`aligned`, `exact`), `f`, `conn` (`delta`, `Y`), `perphase` com `Pa`..`Qc` (em `delta`, cargas ab, bc e ca), ZIP (`loadModel`, `V0`, `zp`, `ip`, `zq`, `iq`); categoria «Cargas e Geradores» |
| `pmsm` | e: `a`,`b`,`c`; m: `shaft`; out: `theta` (opcional) | `Rs`, `Ls`, `lambda` (Wb), `p`, `theta0` (°), `J`, `B`, `w0`; opcionais (padrão 0): `Ld`, `Lq` (H; 0 = `Ls`, saliência quando diferem), `Rc` (Ω, perdas no ferro; sinal `<id>.Pfe`) |
| `induction_motor` | e: `a`,`b`,`c`; m: `shaft` | `Rs`, `Rr`, `Ls` (dispersão), `Lr` (dispersão), `Lm`, `p` (pares de polos), `J`, `B`; opcional `Rc` (Ω, perdas no ferro, 0 = nenhuma; sinal `<id>.Pfe`; aceito pelo simulador e pelo netlist/texto, ainda fora do inspetor do editor) |
| `mech_ground` | m: `p` | — |
| `inertia` | m: `p` | `J`, `w0` |
| `bearing` | m: `p`,`n` (mesmo eixo) | `B` |
| `friction` | m: `p`,`n` | `B` |
| `torque_source` | m: `p`,`n`; in: `u` | `gain` |
| `speed_sensor` | m: `p`; out: `w` | — |
| `torque_sensor` | m: `p`,`n`; out: `T` | — |
| `thermal_ground` | th: `p` | — |
| `ambient` | th: `p` | `T` (°C) |
| `thermal_resistor` | th: `p`,`n` | `R` |
| `thermal_capacitor` | th: `p` | `C`, `T0` |
| `heat_source` | th: `p`,`n`; in: `u` | `gain` (W; injeta P = gain·u em `p`, retorno por `n`) |
| `heatsink` | th: `p` | `Rth`, `Cth`, `Tamb` |
| `temp_sensor` ("Medidor de temperatura") | th: `p`; out: `T` | — |
| `heat_meter` ("Medidor de potência térmica") | th: `p`,`n`; out: `q` | — (em série como um amperímetro térmico: `q` = fluxo de calor, W, de `p` a `n`) |
| `constant` | out: `y` | `value` (escalar/vetor) |
| `step` | out: `y` | `t0`, `before`, `after` |
| `sine` | out: `y` | `amp`, `f`, `phase`, `offset`, `startTime`, `beforeStart` |
| `ramp` | out: `y` | `slope`, `t0` |
| `carrier` | out: `y`, `sync` (só com `tickOut`; no texto basta escrever `sync=tick` nos pinos) | `f`, `min`, `max`, `phase` (triangular), `duty`, `tickOut` (liga o pino `sync`: pulso de um passo no início de cada período; ver "O pino `sync` da portadora") (fração do período em subida: 0,5 simétrica, 1 dente de serra subindo, 0 descendo). Na paleta é o bloco "Sinal de portadora" de "Lógica e PWM" (também é um dos tipos do bloco de fonte); o inspetor escolhe triangular ou dente de serra por ícones |
| `pulse` | out: `y` | `timing`: `freq` (`v1`, `v2`, `td`, `f`, `duty`: sinal PWM) ou `times` (`v1`, `v2`, `td`, `tr`, `tf`, `pw`, `per`, como o `PULSE` do SPICE; `tr`/`tf` 0 = borda ideal) |
| `points` | out: `y` | `t`, `y` (pontos), `interp` (`linear` = PWL, `steps`); antes do primeiro e depois do último o valor se mantém |
| `random` | out: `y` | `dist` (`gaussian`: `mean`, `sigma`; `uniform`: `min`, `max`), `period`, `seed` (mesma semente, mesmo sinal) |
| `gain` | in: `u`; out: `y` | `K` (escalar ou matriz) |
| `sum` | in: `u1..un`; out: `y` | `signs` (ex. `'+-'`; uma entrada por sinal, 1 a 16) |
| `product` | in: `u1..un`; out: `y` | `n` (entradas, 2 a 16, padrão 2): `y = u1·u2·…·un`, por elemento, complexos multiplicam como complexos |
| `divide` | in: `n`, `d`; out: `y` | `zero` (`error`\|`clamp`\|`zero`, padrão `error`), `eps` (padrão `1e-9`; só usado com `clamp`): `y = n/d` por elemento, broadcast escalar, complexo como complexo; política de denominador nulo na subseção "Divisão e tabela 1-D" |
| `lut` (tabela de consulta) | in: `u` (`dimension=1`); `u` (X), `v` (Y) (`dimension=2`); out: `y` | `dimension` (`1` padrão/legado \| `2`), `xtab` (abscissas/eixo X, estritamente crescentes, ≥ 2), `ytab` (1-D: valores, mesmo comprimento; 2-D: eixo Y, ≥ 2), `ztab` (só 2-D: ny linhas × nx colunas, `ztab[j][i] = f(xtab[i], ytab[j])`), `method` (`linear`\|`nearest`\|`previous`, padrão `linear`; `previous` só 1-D), `extrapolation` (`clamp`\|`linear`\|`error`, padrão `clamp`), `domain` (`continuous` padrão \| `discrete`), no discreto `Ts` (ou -1 para herdar de `u` e `v`) e `offset`: tabela `y = f(u)` ou `y = f(u, v)` por elemento; ver "Divisão e tabela 1-D" |
| `tf` | in: `u`; out: `y` | `num`, `den` |
| `zpk`, `rpk` | in: `u`; out: `y` | layouts série e paralelo da `tf` (`z`, `p`, `k` / `r`, `p`, `d`, mais `zc`, `pc`, `rc` em linhas `[re im]`, `Ts`, `offset`, `dmethod`, `wc`); ver "Função de transferência: layouts" |
| `dtf` | in: `u`; out: `y` | `num`, `den`, `Ts`, `offset` (padrão 0; ver "Tempo discreto e múltiplas taxas"); `dmethod` opcional (+ `wc` no `prewarp`): `num`/`den` são então os da FT **contínua**, discretizados por `Ts` |
| `ss` | in: `u` (largura m); out: `y` (largura p) | `A` (n×n), `B` (n×m), `C` (p×n), `D` (p×m), `x0` (n) — expressões do EEVL Scripts, ex. `[0 1; -100 -2]`. Contínuo `x' = Ax+Bu`, `y = Cx+Du`, ZOH exato com o `dt` da simulação (`c2d`); feedthrough se `D ≠ 0`; saída extrapolada para `pwm`/`compare` como `tf`. Complexo: matrizes reais ⇒ `re` e `im` independentes. |
| `dss` | in: `u`; out: `y` | mesmos de `ss` + `Ts` (e `dmethod`/`wc` opcionais, como em `dtf`): `x[k+1] = Ax[k]+Bu[k]`, `y[k] = Cx[k]+Du[k]` nos instantes `offset + n·Ts` (`offset` opcional, padrão 0); sinal discreto (seção 9, "Tempo discreto e múltiplas taxas"). |
| `integrator` | in: `u` (+ `r` reset, `h` pausa conforme `layout`); out: `y` | `x0`, `lower`, `upper` (complexo: `lower`/`upper` limitam o módulo), regra de integração definida pela simulação (`simulation.integration`: `tustin` padrão, `predictive`, `euler`, `heun`, `rk4`, `rosenbrock`; não é parâmetro do bloco, ver seção 14); `layout`: `normal` (padrão) \| `reset` (entradas `u`, `r`) \| `reset-pause` (entradas `u`, `r`, `h`) \| `ext-limits` (entradas `u`, `lo`, `hi`: limites por sinal) \| `wrap-pause` (entradas `u`, `h`: só a pausa; o estado **volta** dentro de `[lower, upper)` em vez de saturar, como um módulo; sem limites finitos vale `[0, 2π)`; só real): integra uma velocidade angular em um ângulo de uma volta (PLL); ver "Integrador: reset e pausa" |
| `dintegrator` | in: `u` (+ `r`, `h`); out: `y` | integrador de tempo discreto (só real): `Ts`, `offset`, `x0`, `lower`, `upper`, `layout` e a regra: `dmethod` (método de discretização de `1/s`, domínio *discretizado*) ou `imethod` = `forward` \| `backward` \| `trapezoidal` (domínio *discreto*); ver "Domínio contínuo, discretizado e discreto" |
| `filter` | in: `u` (+ `h` pausa externa, só no `lpf` com `hold=true`); out: `y` | Filtros (LPF, HPF, BPF, BSF), contínuo: `kind` (`lpf` padrão, `hpf`, `bpf`, `bsf`), `order` (1 ou 2; lpf e hpf), `fc` (Hz), `zeta`; `pole` (`real`, `complex` padrão, `notch` só no bsf; bpf e bsf), `f0` (Hz), `zetaB`, `f1` < `f2` (Hz), `zetaP`, `zetaZ`; `hold` (lógico, só no lpf: mostra a entrada `h`), `lower`, `upper` (escalares; exige `lower < upper`). Seção "Filtros" abaixo |
| `dfilter` | in: `u` (+ `h`); out: `y` | o `filter` amostrado (só real): os mesmos parâmetros mais `Ts`, `offset` e `dmethod` (vazio = domínio *discreto*, projetado com prewarp na frequência característica) |
| `pid` | in: `e` (ou `r` e `m` com `derivOn=measurement`), `aw` (com `awin=true`), `h` (com `hold=true`); out: `y` | Controlador PI / PID, em forma paralela com filtro só no derivativo, saturador e anti-windup embutidos: `kind` (`pi` padrão, `pid`), `entry` (`gains` padrão, `tf`), `Kp`, `Ki`, `Kd`, `Tf` (vazio = `Kd/(10·Kp)`; contínuo e discretizado), `pf` (polo do filtro, só no discreto), `num`, `den`, `derivOn` (`error` padrão, `measurement`), `awmode` (`none`, `clamp`, `backcalc` padrão, `conditional`), `lower`, `upper`, `ilower`, `iupper`, `Kb` (vazio = `1/Tt`), `x0`, `awin`, `hold`; `Ts` > 0 amostra (`dmethod` `tustin` ou `prewarp` com `wc`: discretizado; sem `dmethod`: discreto, com ganhos por amostra). Seção "Controlador PI / PID" abaixo |
| `saturation` | in: `u`; out: `y` | `lower`, `upper` (escalares ou vetores da largura do sinal; exige `lower < upper`, erro ao iniciar a simulação; entrada complexa: limita o módulo e preserva o ângulo) |
| `dynamic_saturation` | in: `u`, `up`, `lo`; out: `y` | — (`y = min(max(u, lo), up)`; larguras por broadcast; se `lo > up` vale `up`) |
| `rate_limiter` | in: `u`; out: `y` | `rising`, `falling` (unid./s; `falling` negativo como no Simulink, positivo vale como −\|falling\|), `y0` — `y_k = y_{k-1} + clamp(u_k − y_{k-1}, falling·dt, rising·dt)`, `y_0 = y0`; por elemento. `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts`, `offset`: no domínio discreto o limite é `taxa·Ts`, calculado só nos instantes de Ts, com a saída mantida entre eles (a 1ª amostra dá `y0`); `auto` (padrão ao inserir no editor) = discreto com o Ts/offset da entrada quando ela é discreta, contínuo nos demais casos; `Ts = -1` herda |
| `deadzone` | in: `u`; out: `y` | `start`, `end` — `y = 0` em [start, end], `u − end` acima, `u − start` abaixo (`start <= end`) |
| `relay` | in: `u`; out: `y` | `on`, `off`, `yon`, `yoff`, `y0` — histerese: liga em `u >= on`, desliga em `u <= off`, mantém entre os limiares (`off <= on`; `y0` escolhe o estado inicial). `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts`, `offset`: discreto avalia só nos instantes de Ts e mantém a saída entre eles; `auto` (padrão ao inserir no editor) como no `rate_limiter` |
| `unwrap` | in: `u`; out: `y` | "Enrolar / desenrolar ângulo" (Matemática). `mode`: `unwrap` (padrão) \| `wrap`, escolhido por ícones; `period` (padrão `2*pi`; `360` para graus). **Desenrolar**: `y_k = y_{k-1} + (u_k − u_{k-1})` trazido para `[−período/2, período/2)`; a 1ª amostra passa sem mudança (como o `unwrap` do EEVL Scripts, em tempo de simulação; guarda a fase anterior e as voltas). **Enrolar**: leva um ângulo contínuo a `[−período/2, período/2)` (−π a π), sem estado. `domain`/`Ts`/`offset` (só no modo `unwrap`; `wrap` ignora): discreto desenrola só nos instantes de Ts (diferença entre amostras sucessivas) e mantém a saída entre eles; `auto` (padrão ao inserir no editor) e `Ts = -1` como no Sample and Hold |
| `backlash` | in: `u`; out: `y` | `width`, `y0` — folga: `y = u − w/2` se `u > y + w/2`, `y = u + w/2` se `u < y − w/2`, senão mantém. `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts`, `offset`: discreto avalia só nos instantes de Ts e mantém a saída entre eles; `auto` (padrão ao inserir no editor) como no `rate_limiter` |
| `circbuf` (buffer circular) | in: `u` (escalar); out: `y` (vetor de `size` elementos) | `Ts`, `size` (inteiro ≥ 1), `x0` (enchimento inicial, 0), `offset` — a cada `Ts` a amostra atual entra numa fila circular de `size` posições e a saída é o vetor **mais recente primeiro**: `y[0] = u[n]`, `y[1] = u[n−1]`, …, `y[size−1] = u[n−size+1]` (os elementos ainda sem amostra valem `x0`); tem passagem direta (a saída inclui a amostra do mesmo instante) e segura o vetor entre amostras. Mesmas regras de período dos demais blocos discretos (Ts múltiplo inteiro de `dt` e do Ts de uma entrada discreta; saída discreta, aviso de D/A ausente se entrar na parte contínua sem `zoh`). O período e a frequência base (fs, ωs) aparecem só no inspetor, abaixo de `Ts`. Sinal real escalar na entrada |
| `rms_mean` (valor eficaz / média) | in: `u` (escalar); out: `rms`, `mean` (só os escolhidos em `outputs`) | `outputs` (`both` padrão, `rms`, `mean`: quais saídas têm pino; arquivos e textos antigos, sem o parâmetro, têm as duas; trocar `rms` por `mean` nas propriedades leva o fio ao pino que fica, e passar a `both` não perde nada; o símbolo escreve RMS e x̄ (média, avg) ao lado dos pinos), `method` (`window` padrão, `fullcycle`, `halfcycle`, `lowpass`), `f1` (Hz, padrão 60; não vale no `lowpass`), `window` (s; 0 = automático: 10 ciclos de f1, ou 12 a 60 Hz, como `measurementWindow` de `core/spectrum.js`; dá 200 ms só a 50 e 60 Hz), `tau` (s) e `order` (1 ou 2) do `lowpass`. Fica na categoria **Medidas elétricas** da paleta (só no FastSim; o Spice não ganha componente), junto com o voltímetro, o amperímetro e o Clarke/Park; a Sonda não entra. `window`: sem sobreposição, a leitura é atualizada ao fim de cada janela e mantida entre elas; na primeira janela mostra o valor parcial, com o transitório, e uma simulação mais curta que a janela só gera aviso. `fullcycle` e `halfcycle`: média móvel sobre 1/f1 e 1/(2·f1) num buffer circular, atualizada a cada passo (`Ts` = 0, padrão) ou amostrada a cada `Ts` (s, com `offset`), como um medidor digital: N = round(T/Ts) amostras, `mean = Σu/N`, `rms = √(Σu²/N)` (soma retangular, exata para senoides com N ≥ 3 amostras por ciclo inteiro), saída segura entre amostras e aviso se T/Ts não for inteiro; em `window` e `lowpass`, `Ts` > 0 faz as mesmas contas sobre as amostras tiradas a cada `Ts`, e `Ts = -1` herda o período (ver "Período de amostragem dos blocos de medidas" e "Ts herdado"); o meio ciclo só vale sem DC e com simetria de meia onda (com DC ou harmônicos pares a leitura sai errada, sem erro; a média de meio ciclo de uma senoide não é zero). `lowpass`: `rms = √LP(u²)`, `mean = LP(u)`, sem precisar de f1; τ pequeno é rápido e ondulado, τ grande é lento e limpo. Integrais trapezoidais, passo variável aceito; a saída reflete as amostras até o passo anterior (sem passagem direta). Uso didático: não é um instrumento classe A ou S da IEC 61000-4-30. O voltímetro e o amperímetro mantêm a análise por período (20 µs). Testes: `tests/fastsim-rms-mean.test.mjs`, `tests/fastsim-measures-palette.test.mjs` |
| `power_meter` (medidor de potência, WM) | `input` = `electrical` (padrão): pinos elétricos `ip`→`in` (corrente em série) e `vp`→`vn` (tensão em paralelo); `input` = `signals`: entradas `v` e `i`; saídas (um pino por saída ligada em `show_<saída>`): CA `P`, `Q`, `S`, `FP`, `cosphi`, `E` (padrão) e `Ep`, `Em`, `Vrms`, `Irms`; CC `P`, `E` (padrão) e `Ep`, `Em`, `Vmean`, `Imean` | `mode` (`ac` padrão, `dc`), `f1` (Hz, padrão 60), `cycles` (inteiro; 0 = usar `window`), `window` (s; 0 = automático: 10 ciclos de f1, ou 12 a 60 Hz (200 ms só a 50 e 60 Hz); em CC, 0,2 s), `method` (Q: `ieee1459` padrão, `budeanu`, `fryze`), `hmax` (padrão 50), `unit` (`Wh` padrão, `J`, `kWh`), `E0`, `econt` (energia contínua; padrão amostrada no fim de cada janela), `show_P`, `show_Q`, ... Categoria **Medidas elétricas** (só no FastSim; o Spice não ganha componente). **Convenção de carga:** P > 0 quando a corrente entra pelo terminal positivo da tensão (`ip`→`in` com a tensão `vp`−`vn`); φ1 = ângulo de V1 menos o de I1 (corrente atrasada: Q1 > 0). **Janela:** sem sobreposição, a leitura é atualizada ao fim de cada janela e mantida entre elas; **antes da primeira janela completa as saídas valem 0** (uma simulação mais curta que a janela só gera aviso, sem erro); uma janela em segundos sem número inteiro de ciclos de f1 gera aviso e é arredondada para o inteiro mais próximo. CA usa `powerMeasures` de `core/power-measure.js` (P = média de v·i, exata em ciclos inteiros; S = Vrms·Irms; **FP = P/S** (todas as componentes) e **cos φ = P1/S1** (só a fundamental) são duas saídas distintas; Q = Q1 da IEEE 1459 por padrão, Q de Budeanu ou N = √(S²−P²) de Fryze). CC: P = média de v·i, `Vmean`, `Imean`; **não existem** Q, S, FP, cos φ nem harmônicas. **Energia:** E = E0 + E+ − E−, com E+ = ∫p⁺dt (consumida) e E− = ∫p⁻dt (devolvida, em módulo), integrada passo a passo (v e i lineares entre as amostras, exata), independente da janela. A saída reflete as amostras até o passo anterior (sem passagem direta). **Registro:** toda saída (com ou sem pino) é gravada como sinal `<medidor>_<saída>` (`WM1_P`, `WM1_cosphi`...). A versão elétrica é expandida antes de compilar (`fastsim/meter-expand.js`) em um amperímetro em série e um voltímetro, sem mudar o solver; pino elétrico sem ligação é erro de validação. Texto do modelo: `WM1 = power_meter(ip=a, in=b, vp=b, vn=0, P=p, f1=60)` ou `power_meter(input=signals, v=v, i=i, ...)`. O **atraso de uma janela (200 ms)** torna o medidor inadequado como realimentação rápida de controle (use `rms_mean` com `fullcycle`/`lowpass`). Uso didático: não é um instrumento classe A ou S da IEC 61000-4-30 (a IEEE 1459 e a IEC são referências). Testes: `tests/fastsim-power-meter.test.mjs`, `tests/fastsim-measures-palette.test.mjs` |
| `power_split` (separador de potências, PS) | mesmos pinos do `power_meter` (`input` = `electrical` padrão: `ip`→`in`, `vp`→`vn`; ou `signals`: `v`, `i`); saídas por `show_<saída>` conforme a teoria: `ieee1459` (padrão) `P1`, `Q1`, `S1`, `PH`, `SN`, `DI`, `DV`, `DH`, `FP`, `cosphi` (e `P`, `S`, `N`); `fryze` `P`, `N`, `FP` (e `S`, `Ia`, `Iq`); `budeanu` `P`, `Q`, `D`, `FP` (e `S`) | `method` (`ieee1459` padrão, `fryze`, `budeanu`), `f1` (Hz, padrão 60), `cycles`, `window` (como o `power_meter`), `hmax` (padrão 50). Só CA. Categoria **Medidas elétricas** (só no FastSim). Mesma janela e mesmo núcleo (`powerMeasures`, `core/power-measure.js`) do `power_meter`: uma leitura por janela (200 ms: 10 ciclos a 50 Hz, 12 a 60 Hz), 0 antes da primeira; simulação mais curta só gera aviso. **IEEE 1459-2010:** fundamental P1 = V1·I1·cos φ1, Q1 = V1·I1·sen φ1, S1 = V1·I1; não fundamental DI = V1·IH, DV = VH·I1, SH = VH·IH, PH = P − P1, DH = √(SH² − PH²), SN² = S² − S1²; **S² = P1² + Q1² + PH² + DH² + DI² + DV²** (a forma com P² no lugar de P1² + PH² só vale se P1·PH = 0). VH e IH saem de Vrms² − V1² (incluem DC, harmônicos e o que passar de `hmax`); por isso DV e DI têm ruído numérico da ordem de 1e-4 da potência aparente quando valem 0. FP = P/S e cos φ = P1/S1 são saídas distintas. **Fryze:** i = i_a + i_q com i_a = (P/Vrms²)·v, Ia = P/Vrms, N = Vrms·Iq. **Budeanu:** P = Σ Vh·Ih·cos φh, Q = Σ Vh·Ih·sen φh, D = √(S² − P² − Q²) (teoria histórica, com problemas de interpretação conhecidos). Uso didático (referências, sem declaração de conformidade). Testes: `tests/fastsim-power-split.test.mjs` |
| `harmonic_meter` (medidor de harmônicas e THD, HM) | in: `u` (`input` = `signal`, padrão) ou pinos elétricos `p`, `n` (`input` = `voltage`: voltímetro; `current`: amperímetro em série), e `f1` (opcional, `f1pin`: frequência de uma PLL); out por `show_<saída>`: `mag` e `fase` (**vetores** de largura hmax + 1, índice 0 = CC, índice h = harmônico h) e `thd` (padrão), mais `tdd`, `rms`, `rms1`, `dc` e `f1out` | `f1` (Hz, padrão 60; nominal se houver `f1pin`; no texto do modelo, com `f1pin`, o nominal se escreve `f1nom=`, porque `f1=` é o pino), `cycles`, `window` (como o `power_meter`: 10 ciclos de f1, ou 12 a 60 Hz; a 50 e 60 Hz, 200 ms e resolução de 5 Hz), `hmaxList` (`25`, `33`, `40`, `50` padrão, `custom`) e `hmax` (1 a 200, só em `custom`), `scale` (`rms` padrão ou `peak`, módulo de `mag`), `thdmethod` (`thdf` padrão ou `total`), `IL` (A, eficaz). Categoria **Medidas elétricas** (só no FastSim). **FFT coerente** na janela (`harmonicSpectrum`, `core/spectrum.js`): uma leitura por janela, 0 antes da primeira; simulação mais curta só gera aviso. Com `f1pin` a janela dura N/f1 (N ciclos da frequência nominal, f1 lido no início de cada janela). **`fase`**: graus, relativa à fundamental (φh − h·φ1; índice 0 e 1 valem 0), logo independe do início da janela. **THD-F** = √(Σ Xh², h = 2…hmax) / X1 (base: a fundamental); **THD total** = √(Xrms² − X1²) / X1, com Xrms o eficaz total da janela (inclui inter-harmônicas e tudo que a amostragem enxerga; pode passar de 100 % e é sempre ≥ THD-F); o THD-R de base RMS total não existe. **TDD** (IEEE 519) = √(Σ Ih², h = 2…hmax) / IL em %, `IL` é a corrente máxima de demanda (sem `IL` > 0 a saída fica em 0, com aviso). O THD até `hmax` não inclui o chaveamento acima dessa ordem (use `hmax` maior ou o THD total). Aviso se o passo da simulação for maior que 1/(2·hmax·f1). Todas as saídas são gravadas (vetor: um sinal por índice) como `<medidor>_<saída>`. Uso didático: não é um instrumento classe A ou S da IEC 61000-4-7/-30. Testes: `tests/fastsim-harmonic-meter.test.mjs` |
| `pll` (PLL, sincronismo com a rede) | in: `abc` (`fases` = 3, vetor de tensões de fase) ou `u` (`fases` = 1, sinal); out por `show_<saída>`: `theta` (rad, em [−π, π)) e `f` (Hz) por padrão, mais `w` (rad/s), `vd`, `vq`, `amp` (amplitude da sequência positiva) e `locked` (0/1) | `method` (`srf` padrão ou `dsogi`; com `fases` = 1 o DSOGI é um SOGI-PLL), `quadratura` (`sogi` padrão ou `delay`, só monofásica com SRF), `f1` (Hz, padrão 60; alimentação direta), `pi` = `fnzeta` (padrão: `fnat` em Hz, padrão 20, e `zeta`, padrão 0,707) ou `kpti` (`Kp` em rad/s e `Ti` em s), `k` (ganho do SOGI, padrão √2), `range` (± % de f1, padrão 20), `theta0` (rad), `f0` (Hz, 0 = f1), `scaling` (`amplitude` padrão ou `power`; só trifásica), `lockvq` (%, padrão 2), `lockdf` (Hz, padrão 0,5), `locktime` (s, padrão 0,1). Categoria **Medidas elétricas** (só no FastSim). Estado passo a passo, sem janela. **SRF-PLL:** Clarke (amplitude invariante) e Park com o ângulo estimado θ; o erro de fase é e = vq/\|v⁺\| = sen(φ − θ) (normalizado, então o ajuste independe da amplitude); ω = 2π·f1 + Kp·e + ∫Ki·e, com Kp = 2ζωn e Ki = ωn² (ωn = 2π·fnat) ou Ki = Kp/Ti, limitado a ±`range` com anti-enrolamento; θ̇ = ω, enrolado. Não separa sequências: com desequilíbrio, vq tem ondulação de 2·f1. **DSOGI-PLL:** um SOGI em α e outro em β (integrados por Heun, com a frequência estimada), sequência positiva v⁺α = ½(vα' − qvβ'), v⁺β = ½(vβ' + qvα') e o mesmo detector; o SOGI com k = √2 atenua a 5ª harmônica só a ~0,28, então o DSOGI reduz mas não elimina a ondulação por harmônicas. **Monofásica:** o eixo β vem de um SOGI (v', qv' atrasado de 90°) ou do sinal atrasado de T/4 = (π/2)/ω com interpolação (só vale sem harmônicas e sem CC). **Convenção:** θ é o ângulo do vetor de sequência positiva a partir do eixo α: va = V·cos(ωt) dá θ = ωt; va = V·sen(ωt) dá θ = ωt − π/2. `vd`, `vq` e `amp` usam o Park do `abc2dq` (com `scaling` = power multiplicam por √(3/2)) e saem do passo anterior (sem passagem direta). **Travada:** |vq|/amp < `lockvq` e \|f − f filtrada\| < `lockdf` (filtro de 1ª ordem de constante `locktime`) durante `locktime`. A saída `f` liga no pino `f1` do medidor de harmônicas (`f1pin`). Ainda não há a PLL de Cardoso (filtro de Kalman). Referências: Chung 2000 (SRF-PLL), Rodríguez et al. 2006 (DSOGI) — citadas do plano, trabalhos não lidos. Testes: `tests/fastsim-pll.test.mjs` |
| `quantizer` | in: `u`; out: `y` | `Ts`, `bits`, `levels`, `inMin`, `inMax`, `outMin`, `outMax` (e `q` legado); `dtype: 'int'` (só netlist) emite o índice do nível em vez do valor. Ver "Quantizador" abaixo |
| `zoh` | in: `u`; out: `y` | `Ts`, `offset` — amostra a entrada e segura: a saída é um sinal contínuo em escada (o D/A explícito) |
| `delay` | in: `u`; out: `y` | `Ts`, `x0`, `offset` (atraso unitário discreto) |
| `delayn` | in: `u`; out: `y` | `Ts`, `N` (inteiro ≥ 1), `x0`, `offset` — atraso de N amostras, z⁻ᴺ: `y[n] = u[n−N]`, as N primeiras saídas valem `x0` (fila circular de N posições); com N = 1 coincide com `delay`; o símbolo mostra z⁻ᴺ |
| `tdelay` (atraso e^(−sτd), em Matemático) | in: `u`; out: `y` | `tau` (s), `x0` — y(t) = u(t − τd), em um buffer circular amostrado no passo da simulação; τd fora dos múltiplos do passo é interpolado linearmente; τd menor que um passo vale um passo (com aviso); sem passagem direta (fecha malhas); antes de t = τd a saída é `x0`; vetores e complexos como no `delay` |
| `sampler` (amostrador) | in: `u`; out: `y` | `Ts` (s; número ou expressão, como `1/fs` ou `Ts0/10`), `offset`: transforma o sinal em discreto (amostras em `offset + n·Ts`); `fs = 1/Ts` e `ωs = 2π/Ts` não são parâmetros: o inspetor os mostra, pequenos, logo abaixo do campo Ts (não no canvas) (seção 9, "Tempo discreto e múltiplas taxas") |
| `compare` | in: `a`,`b`; out: `y` (bool) | `op` (`>`,`<`,`>=`,`<=`). Desenho: triângulo comparador do EEVL Spice; + marca a entrada que precisa ser a maior (`a` em `>`/`>=`, `b` em `<`/`<=`) |
| `not` | in: `u`; out: `y` | — (y = 1 se u = 0 ou NaN; NaN é falso em todos os blocos lógicos) |
| `timer` | in: `u` escalar; out: `y` (bool) | TON (retardo na ligação), TOF (retardo no desligamento), TP (pulso). `mode`, `domain`, `T` (s), `y0`; no discreto `Ts` (ou -1 para herdar) e `offset`. Relógio discreto independente; com eventos de comutação ativos, o contínuo corta o passo em degraus e vencimentos rastreáveis (incluindo álgebra estática e cascatas de timers). Pulsos ideais e PWM/comparadores escalares também têm cortes localizados quando as entradas são comandos constantes por trechos ou fontes temporais diretas (rampa, portadora e até uma senoide por comparação); tempo morto/sobreposição do PWM é preservado. A localização mantém o sinal de diferenças não nulas, mesmo muito pequenas; só agrupa cruzamentos localizados segundo a resolução temporal da agenda. Sensores, scripts, modulação não rastreável e combinações temporais arbitrárias usam instantes aceitos com aviso; não há localização universal por rollback da rede. |
| `sample_hold` (Triggered Sample and Hold) | in: `u` (real, int, bool ou complexo; escalar ou vetor), `trigger` (comando lógico escalar); out: `y` (mesma largura e tipo de `u`) | `edge` (`rising` padrão \| `falling`), `domain` (`continuous` \| `discrete` \| `auto`), `x0` (escalar ou vetor da largura de `u`; mantido até a primeira captura), no discreto `Ts` (ou -1 para herdar) e `offset`. Captura `u` na borda de `trigger` e mantém até a próxima; nível constante não recaptura e o nível inicial não gera borda. O `u` capturado é o do mesmo passo (ou tick) em que a borda é vista. Contínuo: com eventos ligados (`switchingEvents`) e `trigger` de origem rastreável (álgebra de constantes, `step`, `pulse` ideal, `compare`/`pwm` de fontes temporais e de valores mantidos), o passo é cortado na borda e `u` é capturado no instante exato, sem custo extra nos modelos discretos; sem origem rastreável ou sem eventos, a borda é vista na grade do motor (aviso de compilação indica o motivo). Discreto: `trigger` e `u` só nos ticks de Ts; pulso inteiramente entre ticks não é visto. Se `u` depende da saída de outro S/H (realimentação, cadeia, anel, troca mútua, mesmo por blocos sem estado), o bloco lê o `u` do passo anterior (pré-borda, como um registrador; sem laço algébrico, sem corrida, sem depender da ordem de declaração); qualquer outro `u` é lido no instante da borda. A regra vale para a entrada inteira: `u = y + degrau externo` (combinação de saída de registrador com fonte externa) é lida toda do passo anterior; para ler a fonte externa no instante da borda, ligue-a diretamente à entrada do bloco (coberto por teste, com `dt` variado). `trigger` real, int ou bool (complexo recusado); no discreto `Ts` finito e > 0 após a herança. Etapa C2a (grade); a localização por eventos das bordas rastreáveis é a C2b. Não altera `zoh` nem `sampler` `domain = auto` (padrão dos blocos inseridos no editor; modelos salvos mantêm o domínio que têm): discreto, com o Ts e o offset das entradas, se todas as entradas não constantes são discretas e têm uma mesma taxa; contínuo, sem erro, se alguma for contínua, se as taxas diferirem (não escolhe a mais rápida) ou se só houver constantes. Blocos automáticos que leem uns aos outros (anéis de registradores) são resolvidos juntos por ponto fixo, então o resultado não depende da ordem de declaração; `Ts` e `offset` guardados são ignorados em `auto`. |
| `edge_detect` (Detector de bordas / passagem por zero) | in: `u` (escalar real, int ou bool; complexo é recusado); out: `y` (bool, ou int com `dtype=int`) | `kind` (`logic` padrão \| `zero`), `edge` (`rising` padrão \| `falling` \| `both`), `dtype` (`bool` padrão: pulso 0/1 \| `int`: direção +1 subida, −1 descida, 0 sem evento), `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts` (s, ou `-1` para herdar), `offset`. **Lógico**: evento quando o nível muda entre duas observações (NaN e 0 são falsos). **Zero**: evento quando o sinal muda entre duas observações com sinal definido; zeros exatos e NaN mantêm a referência (−, 0, + conta UMA subida; +, 0, + e tangência não contam). A 1ª observação só registra a referência (nunca há evento em t = 0, nem com sinal inicial zero). Contínuo: o evento vale no passo aceito em que é visto e some no seguinte; com eventos ligados e origem rastreável (como no `sample_hold`) o passo é cortado na borda; a borda localizada termina o pulso no corte seguinte (duas bordas do mesmo tipo num mesmo dt são dois eventos para um consumidor por borda; com `edge=both`, eventos consecutivos mantêm a saída bool em alto e um consumidor por borda os vê como um só; a saída int (+1/−1) alterna (o flip-flop, nível a partir de 0,5, vê cada evento, o contador, não nulo é verdadeiro, vê nível constante): para contar os dois tipos use detectores de subida e de descida separados ou ligue o sinal direto ao contador; a grade gravada só mostra o que cai nela), e rampa/senoide direta no tipo `zero` não é localizada (só na grade, com aviso do compilador). Discreto/`auto`: só nos ticks de Ts, saída mantida entre eles, pulso entre ticks não é visto. Estado O(1); `output` não altera estado |
| `counter` (Contador de eventos) | in: `reset` (nível, prevalece; pode vir da própria saída: lê o passo anterior), `clk` (modos `up`/`down`) ou `up` e `down` (modo `updown`); out: `y` (int em [`min`, `max`]) | `mode` (`up` padrão \| `down` \| `updown`), `edge` (`rising` padrão \| `falling`), `step` (inteiro ≥ 1, padrão 1), `min` (0), `max` (255), `y0` (0, em [min, max]), `limit` (`saturate` padrão \| `wrap`: módulo exato para qualquer passo), `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts` (s, ou `-1` para herdar), `offset`. Cada borda do tipo escolhido conta uma vez; nível mantido não recontam; a 1ª observação só registra o nível (nunca há contagem em t = 0). No `updown`, eventos simultâneos em `up` e `down` se cancelam. Reset por nível prevalece sobre os eventos e mantém `y0`. Contínuo: com eventos ligados e clock rastreável o passo é cortado na borda (como no `sample_hold`); discreto/`auto`: só nos ticks de Ts, saída mantida. Estado O(1) |
| `fsm` (Sequenciador / máquina de estados) | in: `reset` (nível, prevalece), `c1…cN` (níveis das condições, `nin` 1–8); out: `st` (int: índice do estado), `y1…yM` (`nout` 0–8: valor de Moore do estado) | `nin`, `nout`, `stateNames` (nomes separados por vírgula; o índice, de 0, é o id), `stateInit`, `stateTrans` (`origem>destino: guarda after T`, separadas por `;` ou linha; guarda = `c1`/`!c2` ligados por `&`, `1` = sempre, `after T` = tempo mínimo de permanência em s, sozinho é timeout; **a ordem da lista é a prioridade**), `stateOut` (uma linha por estado, `;`, valores por vírgula), `domain` (`continuous` padrão \| `discrete` \| `auto`), `Ts` (s, ou `-1` para herdar), `offset`. Semântica de Moore, texto nunca executado como código; no máximo UMA mudança de estado por instante lógico (o destino não é reavaliado no mesmo instante: um ciclo imediato alterna um estado por passo/tick). Transição com origem = destino é permitida e não reinicia a permanência (só a entrada em outro estado ou o reset). Guardas são níveis (NaN é falso); entrada que depende de registrador (inclusive a saída do próprio bloco) lê o passo anterior. Contínuo: avaliado no passo aceito, o `after` vence no primeiro passo aceito ≥ T (o passo não é cortado no vencimento; aviso do compilador). Discreto/`auto`: só nos ticks de Ts, saídas mantidas entre eles, tempo efetivo = primeiro tick ≥ T. **Diagrama de estados** no painel de propriedades do bloco: as mesmas tabelas desenhadas (estados em elipses com índice e saídas de Moore, transições em setas com `prioridade. condição`, estado inicial com borda grossa e seta de entrada); só leitura, a edição continua nas tabelas, e uma tabela inválida mostra o motivo no lugar do desenho. Estado O(1) |
| `latch` (latch / flip-flop) | in: `s`,`r` (`mode=latch`, padrão); `s`,`r`,`clk` (`srff`); `d`,`clk` (`dff`); `j`,`k`,`clk` (`jkff`); out: `q`,`qn` (bool) | `mode` (`latch` \| `srff` \| `dff` \| `jkff`; sem `mode` o modelo é o latch SR de sempre), `priority` (`reset` padrão \| `set`, quando S = R = 1; `latch` e `srff`), `edge` (`rising` padrão \| `falling`; modos com clock), `q0` (`0` \| `1`), `domain` (`continuous` \| `discrete` \| `auto`), no discreto `Ts` (ou -1 para herdar) e `offset`. `qn` = não `q`. Latch SR contínuo: com `switchingEvents` comuta no instante exato de S e R. Modos com clock: q muda só na borda (o nível inicial de clk é apenas observado); JK: 00 mantém, 01 zera, 10 seta, 11 inverte; entradas de dados de fonte externa ou lógica combinacional valem no instante da borda; as que dependem por passagem direta da saída de outro registrador (flip-flop ou S/H) leem o passo anterior (sem corrida; `D = qn`, cadeias e anéis não são laço algébrico; só `clk` tem passagem direta). Localização subpasso por eventos (clock de pwm/compare): etapa C3b e q sai no mesmo passo (tick) da borda. Contínuo: bordas vistas na instante exato da borda quando os eventos estão ligados e a origem de `clk` é rastreável (o passo é cortado nela); senão, grade do motor (aviso de compilação indica o motivo); discreto: `clk` e entradas só nos ticks de Ts `domain = auto` (padrão dos blocos inseridos no editor; modelos salvos mantêm o domínio que têm): discreto, com o Ts e o offset das entradas, se todas as entradas não constantes são discretas e têm uma mesma taxa; contínuo, sem erro, se alguma for contínua, se as taxas diferirem (não escolhe a mais rápida) ou se só houver constantes. Blocos automáticos que leem uns aos outros (anéis de registradores) são resolvidos juntos por ponto fixo, então o resultado não depende da ordem de declaração; `Ts` e `offset` guardados são ignorados em `auto`. |
| `deadtime` | in: `u` (comando escalar ou vetorial), out: `g`, `gn` (bool) | `timingMode` (`dead` padrão ou `overlap`), `deadTime` (s, não negativo). Um par de comandos por elemento. |
| `pwm` | in: `m` (`m2`, `m3`), `c` (só com portadora externa; marcada no desenho por uma pequena onda triangular ao lado do pino); out: `g`, `gn` (`g2`, `g2n`, `g3`, `g3n`) | `n` (1 a 3 entradas, um par de saídas por entrada, mesma portadora); `carrier` (`external` padrão \| `triangle` \| `sawtooth`); com portadora interna `f` (Hz), `min`, `max`, `phase` (graus); `g = m > c` antes dos atrasos. Cada par usa `timingMode` e `deadTime` como no bloco `deadtime` |
| `datatype` | in: `u`; out: `y` | `to` (`bool`: ≠ 0 é 1 e NaN é 0; `int`, `real`, `complex`), `round` (`round` padrão \|`floor`\|`ceil`\|`trunc`, só para `int`; no editor aparece quando `to` = `int`) |
| `real2complex` | in: `re`, `im`; out: `z` | — (`z = re + j·im`, broadcast de larguras) |
| `complex2real` | in: `z`; out: `re`, `im` | — |
| `abs_angle` | in: `z`; out: `abs`, `ang` | — (`|z|` e `atan2(im, re)` em rad) |
| `absval` | in: `u`; out: `y` | — (`|z|`; entrada complexa somente; os quatro formam o item único "Funções complexas", escolhidos por ícone) |
| `mux` | in: `u1..un`; out: `y` | `n` (1 a 16, padrão 2) |
| `demux` | in: `u`; out: `y1..yn` | `n` (1 a 16, padrão 2) |
| `selector` | in: `u` (e `idx` se `mode: 'port'`); out: `y` | `indices` (base 1 como no MATLAB; vetor ou expressão: `[1 3]`, `2:4`), `mode` (`fixed` \| `port`) — `y = u(indices)`, qualquer dtype (complexo incluso). `fixed`: índice não inteiro ou fora de 1..largura(u) = erro de compilação. `port`: `idx` dá os índices em tempo de execução (largura de `y` = largura de `idx`); arredonda, limita a [1, largura(u)] e emite um único aviso (`aviso:` no log) |
| `logic` | in: `u1..un`; out: `y` (bool) | `n` (1 a 16, padrão 2), `op` (`and` \| `or` \| `xor` (paridade ímpar) \| `nand` \| `nor`) — elemento a elemento, broadcast escalar; entrada ≠ 0 é verdadeira e NaN é falso (como no `not`, no `sigswitch` com `~=0` e no `datatype` para `bool`); complexo = erro. Desenho: porta IEEE do EEVL Spice conforme `op`, escolhida por ícones nas propriedades |
| `minmax` | in: `u1..un`; out: `y` | `n` (1 a 16, padrão 2), `op` (`min` \| `max`) — `n ≥ 2`: elemento a elemento com broadcast; `n = 1`: reduz os elementos do vetor a um escalar; só real/int/bool (complexo = erro de compilação); dtype = tipo comum |
| `mathfn` | in: `u` (e `v` se `fn` = `atan2`/`mod`); out: `y` | `fn`: `abs sqrt exp log sin cos tan atan sign floor ceil round square reciprocal conj atan2 mod` (`round` = meio para longe de zero; `mod` com o sinal de `v`, `mod(u,0) = u`; `sqrt`/`log` de real negativo dão NaN). Complexo: `abs` → real; `conj exp log sqrt` (ramo principal) `square reciprocal` → complexo; as demais = erro de compilação. `floor ceil round sign abs square conj` de int/bool → int |
| `expression` | in: `u1…uN` (nas equações: `x1…xN`); out: `y1…yM` | `nin`, `nout`; `expr` (= `y1`), `expr2`…`exprM`: uma expressão de uma linha por saída, na sintaxe dos scripts. Vale `t`, constantes do modelo, variáveis do `init`, parâmetros do submodelo e funções da biblioteca e de `scripts.functions`; com vetores, operação elemento a elemento usa `.*`, `./`, `.^`. Opcionais `Ts`/`offset`. Uma saída não usa outra. Compilada como um bloco `script` (sem `eval`) |
| `sigswitch` | in: `u1`, `ctrl`, `u3` (limiar) ou `u1…un`, `ctrl` (`criterion` = `index`); out: `y` | `criterion` (`>=` \| `>` \| `~=0` \| `index`; com `ctrl` NaN os três primeiros escolhem `u3`), `threshold`; só com `index`: `n` (2 a 16, padrão 2), `base` (`0` padrão \| `1`); `symbolStyle` (`blade` padrão \| `box`; `blade-lb` e `blade-tlb` só de arquivos antigos). Limiar: `y = u1` se `criterion(ctrl)` senão `u3`. **Índice (chave de n posições):** o comando inteiro `k` (arredondado; 0, 1, 2, … com `base` 0, ou 1, 2, … com `base` 1) leva `u(k + 1 − base)` à saída — note que, ao contrário do limiar, o comando 0 escolhe `u1`. Comando real é arredondado para o inteiro mais próximo; fora da faixa vale a primeira ou a última entrada (limitado, sem erro nem aviso; NaN = primeira). Larguras por broadcast escalar; dtype = tipo comum das entradas de dados (complexo aceito nelas, não em `ctrl`). **Desenho** (não muda a simulação; pinos seguem o ícone, fios por id): `blade` (padrão) é a chave desenhada, com 2 ou 3 entradas, todas à esquerda, e `ctrl` embaixo; `box` é o retângulo (até 16 entradas; `ctrl` também embaixo, nos dois critérios) e é o único ícone com mais de 3 entradas (ao passar de 3 o editor escolhe `box`). Os valores `blade-lb` e `blade-tlb` (entradas em 3 lados, primeiras versões) continuam aceitos em arquivos salvos e são desenhados como `blade`. Todos os desenhos escrevem cada entrada (modo índice: o valor do comando que a escolhe, 0, 1, 2… ou 1…n com `base` 1; modo limiar: `1` na entrada `u1`, escolhida quando a condição é verdadeira, e `0` em `u3`) e a sigla `ctrl` no pino de comando (a mesma nos três idiomas, como `rst` e `hold` do integrador). Na chavezinha o eixo da lâmina fica na saída `y`, a lâmina encosta na primeira entrada (contatos fixos) e o comando sai de uma linha pontilhada que cruza a lâmina. Arquivos antigos abrem sem erro e os fios continuam ligados pelos mesmos ids de pino; sem `symbolStyle` (antes das chaves desenhadas) o desenho é o padrão `blade`, com os pinos na posição nova. |
| `abc2ab` / `ab2abc` | in: `abc` (ou `ab`); out: `ab` (ou `abc`) | `scaling` (`amplitude` padrão, `power`), `zeroseq` (`no`/`yes`: leva a componente γ) — Clarke |
| `abc2dq` / `dq2abc` | in: `abc` (ou `dq`), `theta`; out: `dq` (ou `abc`) | `scaling`, `zeroseq`, `refaxis` (eixo na fase a com θ=0: `d` padrão, `q`), `qaxis` (`lead` padrão, `lag`) |
| `ab2dq` / `dq2ab` | in: `ab` (ou `dq`), `theta`; out: `dq` (ou `ab`) | `zeroseq`, `refaxis`, `qaxis` — Park; as seis formam o item único Clarke/Park, escolhidas por ícone |
| `script` | in: `u1..un`; out: `y1..ym` | `fn` (nome), `nin`, `nout` (1 a 16; padrão 2 e 2 no editor), `Ts` (0 = cada passo), `offset` (com `Ts > 0`), `state` (nome em `states`; opcional), `args` (expressões separadas por vírgula; opcional), `withTime` (padrão 1) |
| `probe` | in: `u` | `name` (registra o sinal para o `post` e gráficos) |
| `label` (rótulo único; `net_label`, `netlabel`, `th_label`, `goto` e `from` antigos abrem como `label`, com a porta `u`/`y` virando `p`) | `any` (curinga) | `name` — rótulo de rede do editor (`netLabel`): mesmo nome = mesma rede, sem fio, para qualquer tipo de porta (elétrica, mecânica, térmica, sinal). O pino `any` assume o tipo da rede e não conta nas regras de tipo, domínio e driver. O editor recusa o fio ou o nome que ligaria tipos diferentes ou dois drivers de sinal (X vermelho com o motivo ao arrastar o fio). Só nomeiam redes: são removidos do netlist de simulação. |
| `port` | e/m/th/in/out conforme `portKind` | `name`, `portKind` (porta externa de submodelo) |

**Quantizador (`quantizer`).** Campos do editor: `Ts`, número de bits (`bits`), número de níveis (`levels`), entrada mínima/máxima (`inMin`, `inMax`) e saída mínima/máxima (`outMin`, `outMax`).
`bits` e `levels` são o mesmo ajuste, com `levels = 2^bits`: no editor, preencher um preenche o outro (10 bits ↔ 1024 níveis) quando o valor digitado é uma constante (com variáveis o outro campo não muda);
`bits` pode ser fracionário (1,5 bit = 2^1,5 ≈ 2,83 níveis). O motor lê `levels` (num netlist só com `bits`, `levels = 2^bits`). Com M = levels − 1, o nível é
`i = limite(round((u − inMin)/(inMax − inMin)·M), 0, ⌊M⌋)` e a saída `y = outMin + i·(outMax − outMin)/M`; entradas fora de [inMin, inMax] saturam no primeiro ou no último nível
(com `levels` fracionário o último nível fica abaixo de `outMax`). `levels` ≤ 1 ou `inMax ≤ inMin` dão erro. Padrões de um bloco novo: 8 bits, entrada e saída em [−1, 1].
`Ts = 0` (padrão): bloco puro, sem taxa própria (herda a do sinal de entrada, como antes). `Ts > 0`: o bloco amostra a cada `Ts`, quantiza e segura (conversor A/D; tipo `quantizer_s` no motor, que o editor escolhe sozinho);
a saída é discreta e segue as regras de transição de taxa descritas adiante.
*Compatibilidade:* modelos salvos com o passo `q` (`q` > 0) seguem como antes (`y = q·round(u/q)`; o editor mostra `q` como campo legado); `q = 0`, o padrão dos blocos novos, escolhe a forma por bits, níveis e faixa
(um bloco antigo com `q = 0`, que deixava o sinal passar, passa a quantizar com os padrões acima).
Testes: `tests/fastsim-quantizer.test.mjs`, `tests/fastsim-dtypes.test.mjs`.

**Simple C Function:** bloco discreto programável em C. Nas propriedades, escolha `Ts > 0`, a quantidade de entradas e saídas escalares (1 a 16), escreva o corpo da função e selecione **Compilar**. No código, `x1`, `x2`, … são aliases de `in[0]`, `in[1]`, …; `y1`, `y2`, … são aliases de `out[0]`, `out[1]`, …. O código é editado com o CodeMirror (realce e indentação de C); **Ampliar editor** abre uma janela maior e redimensionável. Em **Nomes das entradas** e **Nomes das saídas** (listas separadas por vírgula, na ordem dos pinos; entrada vazia mantém `x1`/`y1`…) é possível trocar os aliases por nomes próprios (ex.: `erro, ref`), que também aparecem ao lado dos pinos; o nome substitui o alias padrão daquele pino, não pode repetir outro nem ser palavra do C, e mudar nomes exige compilar de novo. Os sinais são convertidos para `float` (32 bits) na entrada e os resultados retornam ao FastSim. Exemplo:

```c
static float acumulador = 0.0f;
acumulador += x1;
y1 = acumulador;
```

O corpo é chamado uma vez em cada amostragem e as saídas são retidas entre amostragens. Cada instância mantém sua própria memória `static`, reinicializada em cada simulação. No código, `Ts` é o período efetivo do bloco (com `Ts = -1`, o herdado). **Nomes dos parâmetros** e **Valores dos parâmetros** (listas na mesma ordem, ex.: `Kp, Ki` e `Kp, 2*Ki`; no `.evlm`, `parameters={Kp: Kp, Ki: 2*Ki}`) entregam ao código valores do workspace do `init`, escritos uma vez no começo de cada simulação; mudar só os valores não exige compilar. Alterar o código, o número de portas ou os nomes exige compilar novamente; ao simular, um bloco com o código mudado é compilado antes (no `.evlm`, que guarda só o código, sempre é assim). Erros de compilação são mostrados em uma janela e no console, com linhas referentes ao código escrito no bloco. Com eventos habilitados, os instantes de amostragem podem não coincidir com a grade de integração; no modo de passo fixo, `Ts` deve ser múltiplo de `dt`. A biblioteca C do WCC é reduzida e não contém algumas funções matemáticas `float`; ver [C-COMPILER.md](C-COMPILER.md).

**Bloco de script:** chama a função `fn` do `scripts.functions` como
`[y1, ..., ym] = fn(u1, ..., un, t, args...)`. Cada instância de bloco tem seu **próprio contexto de execução** do EEVL Scripts: variáveis
`persistent`/`static` (SCRIPT-STUDIO.md 6.1) guardam o estado **por bloco** (dois blocos com a mesma função não compartilham), e cada simulação começa do zero.
`args` é uma lista de expressões (vírgulas de nível superior) avaliadas no workspace do `init` (do escopo do bloco) e passadas **depois** dos sinais e de `t`
(ex.: `args='K, 3'` -> `fn(u1, u2, t, K, 3)`); serve para entregar ganhos, já que a função não enxerga o workspace. Um argumento escrito só `Ts` é o período efetivo do bloco (também o herdado). `t` é opcional: entra se o número de
entradas declarado pela função o comporta (`nin_declarado - n - |args| >= 1`); com `varargin` vale `withTime` (padrão 1; `0` omite `t`); declarar menos entradas que o necessário é erro.
**Compatibilidade:** com `state` preenchido vale a forma antiga `[y1..ym, S] = fn(u1..un, t, S, args...)` (`t` e `S` sempre passados; `S` é vetor real do bloco, iniciado por `states[state]`).
Os argumentos são vetores coluna reais (`width` da porta); **argumento complexo** chega como valor complexo do runtime (escalar ou vetor
coluna complexo, via `toRuntime({re, im})`) e **saída complexa** (detectada na chamada de sondagem) volta como `{re, im}` e vira sinal
`complex` (uma função que devolve real onde se esperava complexo é aceita com im = 0; o contrário é erro).

### Equivalentes dos blocos dinâmicos do EEVL Spice

`math_integrator` (1/s) corresponde a `integrator`, com a saída inicial `y0` do Spice equivalente a `x0` (y(0) = x0); `math_derivative` (s/(1+s/ωf), ωf = 2π·ff) e
`math_transfer_function` (`num`/`den`) correspondem a `tf` com os mesmos coeficientes (derivador: `num = [1 0]`,
`den = [1/ωf 1]`). A correspondência é de conceito: o FastSim discretiza com passo fixo e o Spice integra a rede de
estados com regra trapezoidal. `tests/editor-laplace-blocks.test.mjs` aplica a rampa u = t aos dois e compara com a
resposta analítica (ff = 1 kHz, dt = 1 µs): derivador, y = 1 − e^(−ωf·t), erro < 5e-3 no Fast
Sim (`tf` discretizado por ZOH, erro ≈ ωf·dt/2) e < 1e-5 no Spice; integrador, t²/2, erro < 1e-8 nos dois. Com seno de
1 kHz e y0 = x0 = 0,3 V, os dois seguem y0 + (1 − cos ωt)/ω com erro < 1e-6 (mesmo teste). A correspondência de parâmetros é
documental (não há conversão automática entre os dois aplicativos).

O bloco **Delay** do Spice (`math_delay`, aproximação racional de e^{-sT}: `lag1` = 1/(1 + sT/ln 2), `pade1`, `pade2`)
corresponde a `tf` com o `num`/`den` de `blockTransfer` (`tests/editor-delay-block.test.mjs`: degrau, erro ≤ 2,9e-13
contra a solução fechada, porque o ZOH é exato para degraus). **Não** corresponde ao `delay` do FastSim, que é um atraso
discreto de uma amostra `Ts`.

### Um bloco para os dois domínios (`tf`, `ss`)

No editor há **um** bloco de função de transferência e **um** de espaço de estados; o parâmetro `domain` (`continuous` padrão | `discretized` | `discrete`; ver "Domínio contínuo, discretizado e discreto") escolhe a forma. Com `domain=discrete` aparecem `Ts` e `offset` (os mesmos de `dtf`/`dss`) e o desenho passa a usar `z`. No motor, no modelo de texto e na netlist os tipos continuam `tf`, `ss` (contínuos) e `dtf`, `dss` (discretos): `normalizeComponent` (`assets/js/editor/domains/fastsim.js`) converte `tf`/`ss` com `domain=discrete` em `dtf`/`dss` e tira `domain`; um `tf`/`ss` sem `domain` (arquivos antigos, texto) é contínuo. Ao abrir, `dtf`/`dss` são aliases do pacote: `fromJSON` os migra para `tf`/`ss` com `domain=discrete`, mantendo `num`/`den`/`A`…/`Ts`/`offset`; um modelo de texto com `dtf`/`dss` abre no editor do mesmo jeito (`toEditorComponent`). Trocar o domínio de um bloco já posto **não** converte os coeficientes (os padrões dos dois domínios são diferentes): reescreva `den`, `A`… para o novo domínio.

### Caixas redimensionáveis (`tf`, `ss`)

Função de transferência e espaço de estados possuem os parâmetros inteiros `cols` e `rows`: a caixa mede `20×cols` por `20×rows` px, com limites de 4 a 20 colunas e de 2 a 12 linhas. O padrão de `tf` é 4×2 e o de `ss` é 8×3, para acomodar as equações com margens e letras de mesmo tamanho. Os parâmetros são gráficos e não alteram o modelo. Arquivos antigos de espaço de estados são migrados para o novo tamanho com ajuste dos fios; se o movimento separar uma conexão implícita, a migração é recusada para não alterar a rede silenciosamente.

O campo **Texto no símbolo** aceita texto em múltiplas linhas e trechos LaTeX delimitados por `$`, por exemplo `$G(s)$`. Em `tf`, `ss`, `nlss`, constantes, funções matemáticas, scripts, C, expressões, ganho e submodelos, o texto substitui a inscrição principal interna; os nomes das portas são preservados. O editor mede o texto antes de aplicar a alteração. As caixas `tf`, `ss`, script, C e expressão, o ganho retangular e os submodelos podem crescer em passos da grade, preservando a rede e os fios. A alteração de um submodelo é por instância. O ganho triangular mantém sua geometria: textos que não caibam são recusados com aviso. Também são recusadas alterações de tamanho que excedam os limites ou modifiquem a conectividade.


### Latch e Flip-flop (proposta)

**Pendente.** Os blocos **Latch** (`logic_latch`: SR, D) e **Flip-flop** (`logic_flipflop`: D, JK, T; borda de subida ou
descida; PRE/CLR assíncronos ativos em nível baixo) existem só no EEVL Spice, como aproximação analógica (portas
suavizadas e Delay `lag1` num `.subckt` gerado; [SHARED-COMPONENTS.md 3.3](SHARED-COMPONENTS.md#latch-e-flip-flop-eevl-spice)).
`tests/fastsim-components.test.mjs` os lista como pendentes. Nenhum bloco atual do FastSim os cobre: `relay` tem
histerese sobre um sinal contínuo, `delay` atrasa uma amostra e `logic`/`not`/`compare` não guardam estado.

Proposta (não implementada): dois tipos do domínio `fastsim`, `latch` e `flipflop`, com os mesmos parâmetros de forma do
Spice (`kind`, `edge`, `preset`, `clear`, `q0`, `qn`) e as mesmas portas e ids (`s r | d en`, `d clk | j clk k | t clk`,
`pre`, `clr`, `q`, `qn`), para que o descritor e o símbolo (`sequentialSymbol` de `block-symbols.js`) sejam
compartilhados; `high`/`low`/`vth`/`vs`/`tpd` não se aplicam (saídas booleanas; entrada ≠ 0 é verdadeira, como em
`logic`).

- Estado discreto por bloco (`q`), inicializado por `q0`, atualizado uma vez por passo depois das entradas, como os
  blocos discretos atuais; a saída do passo k é o estado no fim do passo k − 1 (sem laço algébrico em realimentações,
  como `delay`/`zoh`).
- Latch: SR, `q = s ? 1 : r ? 0 : q`, com S = R = 1 → `q = qn = 0` (o mesmo caso proibido do NOR do Spice; documentar);
  D, `q = en ? d : q`.
- Flip-flop: detecção de borda comparando `clk` com o valor do passo anterior (subida: 0 → 1; descida: 1 → 0); na borda,
  `q⁺ = d`, `j·q̄ + k̄·q` ou `t ⊕ q`. PRE/CLR assíncronos avaliados antes da borda: PRE = 0 → 1, CLR = 0 → 0,
  PRE = CLR = 0 → `q = qn = 1` (convenção 74x74, sem precedência).
- Sem tpd: a transição aparece no passo seguinte ao evento (atraso de um `dt`); setup/hold e metaestabilidade não são
  modelados. Vetores elemento a elemento como em `logic`; complexo é erro.
- Testes a criar: tabelas de transição de cada tipo, bordas nas duas polaridades, prioridade de PRE/CLR e comparação de
  sequência de estados (não de instantes analógicos) com os exemplos do Spice.

### Divisão e tabela 1-D (`divide`, `lut`)

**`divide`** (`BLOCKS.divide` em `assets/js/fastsim/blocks.js`): `y = n / d`, elemento a elemento, com broadcast escalar (largura 1 contra largura k, como `product`).
- *Complexo:* `(a+jb)/(c+jd) = ((ac+bd) + j(bc−ad)) / (c²+d²)`; reais misturados entram com parte imaginária nula. Saída complexa se alguma entrada for complexa.
- *Inteiros e booleanos:* a saída é **real** (divisão real, sem truncamento: `7/2 = 3,5`). Para divisão inteira, use `quantizer` ou `datatype` depois.
- *Política de denominador nulo (`zero`), explícita e validada:*
  - `error` (padrão): denominador exatamente zero lança erro de simulação com o id do bloco, o elemento e o instante. No passo seco de inicialização não lança (usa 0); o erro aparece no primeiro passo real em que o denominador for nulo.
  - `clamp`: denominadores com `|d| < eps` são trocados por `d' = +eps` se `d ≥ 0` e `−eps` se `d < 0` (o zero vira `+eps`). `eps` deve ser finito e > 0 (erro de construção caso contrário). Complexo: `d' = d·eps/|d|` se `0 < |d| < eps` (preserva a fase) e `d' = eps + 0j` se `d = 0`; exige `eps² > 0`.
  - `zero`: `y = 0` onde `d = 0` (complexo: `|d| = 0`). Denominadores pequenos e não nulos são divididos normalmente.
- *Hipótese:* a política é do bloco, não do símbolo (SHARED-COMPONENTS.md, 3.2). O símbolo mostra `N`, `D` e `÷`.
- *Limite:* `clamp` e `zero` não tratam `NaN` no denominador (propaga `NaN`).

**`lut`** (`BLOCKS.lut`): `y = f(u)` por elemento, `f` definida pela tabela `(xtab, ytab)`. Os nomes dos parâmetros não são `x`/`y` porque a forma textual (`text-model.js`) rejeita um parâmetro e uma porta com o mesmo nome (a porta de saída é `y`, como em todos os blocos de sinal).
- *Validação na construção:* `xtab` e `ytab` são vetores (linha ou coluna; matriz com mais de uma linha e uma coluna é erro), com ≥ 2 pontos, mesmo comprimento e `xtab` estritamente crescente e finito. A validação reutiliza `interp1` de `assets/js/core/numeric.js`, chamado uma vez na construção (`interp1` valida o vetor inteiro a cada chamada e não tem os métodos e a extrapolação abaixo; por isso o avaliador por amostra é próprio do bloco).
- *Método (`method`)* para `u` em `[x₁, xₙ]`, com `x_k ≤ u ≤ x_{k+1}` localizado por busca binária (O(log n) por amostra):
  - `linear`: `y = y_k + (u − x_k)(y_{k+1} − y_k)/(x_{k+1} − x_k)`; nos nós, o valor do nó.
  - `nearest`: `y_k` se `u − x_k < x_{k+1} − u`, senão `y_{k+1}` (empate → ponto superior).
  - `previous` (degrau à esquerda): `y_k` (em `u = x_n`, `y_n`).
- *Extrapolação (`extrapolation`)* para `u < x₁` ou `u > xₙ`:
  - `clamp`: valor do extremo (`y₁` ou `yₙ`);
  - `linear`: prolonga o primeiro (`u < x₁`) ou o último segmento por interpolação linear, qualquer que seja `method`;
  - `error`: erro de simulação com o id do bloco e o valor de `u` (no passo seco não lança).
- *Entrada:* `NaN` produz `NaN`. Entrada complexa é erro de compilação (use `complex2real` ou `abs_angle`); a saída é sempre real e tem a largura da entrada.
- *Limites:* 1-D apenas (tabela 2-D fica para depois); tabelas dependentes de outro sinal ou de tempo não são suportadas; sem interpolação cúbica ou por spline; a tabela é fixa durante a simulação (os parâmetros são avaliados antes do passo 0).

**Tabela 2-D e domínio discreto (`lut`, plano C4).** Com `dimension = 2`, `u` é X, `v` é Y e `y` é Z em malha retangular (`prepareGrid2` e `interp2Grid` de `core/numeric.js`, que compartilham a busca de célula e a fórmula bilinear com `interp2`). Eixos finitos e estritamente crescentes (≥ 2 pontos), `ztab` com ny linhas e nx colunas, sem transposição em malha não quadrada. Editor (C4b): `Importar CSV…` preenche `xtab`/`ytab`/`ztab` (1ª linha: célula de canto e X; 1ª coluna: Y; interior: Z; delimitador `;` ou tabulação com vírgula ou ponto decimal, ou `,` só com ponto; CSV inválido é recusado sem alterar a tabela), `Exportar CSV` grava o mesmo formato e uma prévia 3D local (SVG, sem custo na simulação) mostra tabelas literais, reduzida a no máximo 48 × 48 pontos (a exportação e a simulação usam a tabela inteira); literal inválido (eixos não crescentes, valores não finitos, forma errada) é apontado e bloqueia prévia/exportação; o arquivo é recusado antes de ser lido se passar de 8 MB (o mesmo limite vale na exportação, então todo CSV gravado pelo editor pode ser reimportado; tabelas maiores não são exportáveis em CSV); um único delimitador por arquivo, definido pela linha de cabeçalho (`;` ou tabulação, com vírgula decimal aceita, ou `,`); misturar delimitadores é recusado; módulo puro `assets/js/fastsim/lut-table.js`. A malha é limitada a 4·10⁶ células (recusada antes de alocar). Discreto: a tabela só muda nos ticks de Ts, inclusive com `switchingEvents` (não entra na agenda de comutação). `linear` é bilinear, `nearest` toma o nó mais próximo em cada eixo (empate: coordenada maior), `previous` é recusado. Fora da malha cada coordenada é tratada em separado: `clamp` a limita ao eixo, `linear` prolonga bilinearmente a célula extrema (inclusive nos cantos), `error` para com id, coordenadas, elemento e instante. A tabela é validada e achatada uma vez (O(log nx + log ny) por consulta, sem alocação); a tabela fica fixa na execução. Escalar em `u` ou `v` é replicado; a saída é real; entrada complexa é erro de compilação; NaN dá NaN. No domínio discreto (`domain = discrete`, `Ts` ou -1 para herdar; vale para 1-D e 2-D) a tabela é avaliada uma única vez por tick, a saída é retida entre ticks, sem atraso de uma amostra, e uma excursão fora da tabela entre ticks não é consulta. Sem `dimension` e `domain` o modelo é a tabela 1-D contínua de sempre. Importação CSV e prévia da superfície não fazem parte desta etapa.

## 5. APIs dos módulos

`assets/js/fastsim/network.js`
- `createNetwork({domain, nodes:[name], elements:[...]})` — elemento:
  `{id, kind:'R'|'L'|'C'|'V'|'I'|'SW'|'D', a, b, value, ...}`; `SW`: `{ron, roff}`; `D`: `{ron, roff, vf}`;
  `L`: `{value, i0}` (indutâncias mútuas: `{kind:'M', l1, l2, value}`); `C`: `{value, v0}`;
  `V`/`I`: `{input: k}` (índice em `u`). Medições: `addProbe({id, type:'v', a, b})`,
  `addProbe({id, type:'i', element})`.
  Para um indutor `L`, `type:'i'` lê a corrente da indutância ideal `iL` (o estado), que pode diferir da corrente nos terminais quando há `rpar`; a corrente
  nos terminais, de `a` para `b`, é a saída automática `<id>.iTerminal = iL + vL/rpar` (igual a `iL` sem `rpar`). A medida «i» do componente continua sendo a corrente
  nos terminais, lida por um amperímetro em série (ver [validação](validation/fastsim-corrente-terminal-indutor.md)).
- Retorna `{nx, nu, ny, x0(), switchIds, diodeIds, stateNames, inputNames, outputNames,
  stepper(dt, {cacheLimit, maxSwitchIter, tauQuant, eventCacheLimit})}`.
- `stepper.step(x, u, switchStates:Uint8Array, out?:Float64Array)` → atualiza `x` in place,
  ajusta diodos (em `stepper.diodeStates`), escreve `y` (saídas no fim do passo) em `out`; retorna
  `{iterations, topologyKey}`. `stepper.output(x, u, out)`; `stepper.stats()` →
  `{topologies, cacheHits, cacheMisses, buildMs, subSteps, tauCacheSize, tauHits, tauMisses, diodeSplits, ...}`. Opções extras do `stepper`: `locateDiodes` (localiza o cruzamento por zero de
  diodos/tiristores e divide o passo, seção 9) e `binWidth` (largura relativa do bin de `Ron`/`Vf`, padrão 0,01). `stepper.setDeviceBins(id, rBin, vBin)` fixa os bins de um elemento `D`/`IGBTD`/`THY` com `tvar: true`
  (`ron = ron0·(1 + w·rBin)`, `vf = vf0·(1 + w·vBin)`); os bins entram na chave de topologia (seção 8, "Dependência da temperatura").
- `stepper.stepEvents(x, u, switchStates, events, out?, sample?, duration = dt)` — `events = [{tau, switchIndex, newState}]` (tau em s dentro de [0, duration], qualquer
  ordem; `switchStates` = estados no início do passo). Com duração `dt`, sem eventos nem `sample`, equivale a `step`. As bordas das chaves são tratadas nos instantes (arredondados a múltiplos de
  `dt·tauQuant`, padrão 1e-6; o motor usa `eventQuant` = 1/64); cada trecho de duração `h` usa `Ad(h), Bd(h)` por `c2d` em um LRU próprio
  (chave = topologia + duração em unidades de `dt·tauQuant`, limite `eventCacheLimit`; `C, D` são os da topologia); eventos que não mudam o
  estado são descartados; diodos verificados no início e no fim de cada trecho. `stepper.setSubStepHook((h, yInício, yFim, chaves) => ...)`
  é chamado após cada trecho aceito e serve às perdas por subintervalo.
  Eventos `{tau, source:true}` separam trechos no instante informado, sem arredondamento à grade PWM.
  O callback opcional `sample(tau, left)` escreve em `u` os valores no instante relativo `tau` em segundos.
  Usa o limite esquerdo se `left` e o direito nos demais casos. Pode ser chamado várias vezes em uma tentativa.
  `resolveInputs(x, u, out, offset)` resolve a topologia no limite direito com estado fixo e tempo relativo `offset`, sem contabilizar perdas ou avançar o estado.

`assets/js/fastsim/devices.js` — modelos auxiliares sem rede: perdas do IGBT
(`igbtConductionLoss`, `switchingEnergy`), `inductionMotor(params)` → `{electricalElements,
derivatives(state, iabc, w_m) → ..., torque(state, iabc), emf(state, w_m)}` (modelo "tensão atrás
da indutância transitória": por fase `R = Rs + (Lm/Lr_total)²·Rr`, `L = σ·Ls_total`,
fonte `e = (Lm/Lr)(−Rr/Lr + jω)ψr`).

`assets/js/fastsim/blocks.js` — `BLOCKS[type] = {init(params, ctx), output(state, inputs, t, ctx),
update(state, inputs, t, ctx), feedthrough:boolean, sampleTime(params)}`.

`assets/js/fastsim/model.js` — `validateModel`, `flattenModel(model, library)`,
`compileModel(flatModel, paramValues)` → plano executável (redes por domínio, ordem dos blocos,
mapeamentos de sinais).

`assets/js/fastsim/engine.js` — `simulate(plan, {scriptHost, onProgress, signal})` →
`{t:Float64Array, signals:{name: Float64Array|Float64Array[]}, stats}`; `scriptHost.call(fn, args,
nout)` síncrono (devolve arrays de números).

`assets/js/fastsim/sim-worker.js` — Worker de módulo: recebe `{type:'run', model, params}`, roda
`init` (EEVL Scripts, modo fast), compila funções, simula, roda `post`, devolve figuras/sinais.

`assets/js/script/exec/function-module.js` — infraestrutura compartilhada do EEVL Scripts para
compilar uma vez e chamar funções do usuário repetidamente dentro de um Worker (ver seção 6).

## 6. Segurança dos scripts

O código do usuário é traduzido **somente** pelo tradutor do EEVL Scripts (`translate()`), validado
(`validateGenerated`) e carregado por Blob URL dentro do Worker, exatamente como no EEVL Scripts
(seção 3 de [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)). O aplicativo não gera nem executa outro
JavaScript. A CSP da página permite `blob:` apenas em `script-src`/`worker-src`.

## 7. Exemplo de referência

Arquivo `experiments/fast-sim/examples/inverter-motor.json`, gerado por `node scripts/build-fastsim-examples.mjs`
(posiciona os componentes numa grade, roteia os fios ortogonalmente e **verifica com `computeNets`** que a conectividade
desenhada é exatamente a pretendida; `tests/fastsim-example.test.mjs` garante que o JSON está em dia com o gerador).
Inversor trifásico de dois níveis (6 IGBTs com diodo antiparalelo, Vdc = 600 V, fonte única com o polo negativo no terra) → filtro L
(1 mH + 10 mΩ por fase) → motor de indução 4 kW / 380 V / 50 Hz / 4 polos (Rs 1,405 Ω, Rr 1,395 Ω, Lls = Llr = 5,839 mH, Lm 172,2 mH,
J 0,0131, B 0,003; valores de catálogo genéricos) → carga por `torque_source` comandada por degrau (15 N·m em 0,6 s). Perdas e
parâmetros térmicos dos IGBTs são **ilustrativos** (Vce0 1 V, rce 10 mΩ, Vf 1 V, rf 8 mΩ, Eon/Eoff/Err 3/2,5/1,5 mJ a 600 V/50 A,
Rth_jc 0,3 K/W, Cth_j 0,05 J/K), os seis `j` ligam-se a um único dissipador (0,1 K/W, 500 J/K, 40 °C; constante de tempo de ~50 s,
logo quase estático em 1 s). Simulação: 1 s, `dt` = 1 µs, `decimation` 49 (≈ 20 mil pontos; **não** múltiplo do semiperíodo da
portadora, senão a amostragem cairia sempre nos instantes de vetor nulo e a corrente CC mediria 0).

**Modulação.** Portadora triangular ±1 de fase 180° (pico em t = 0); `g = m > c`, `gn` complementar com 1 µs de tempo morto. O bloco
`foc` (Ts = 1/fsw) é chamado nos picos da portadora, quando a corrente de fase é igual à sua média de período, e a tensão fica
aplicada no período seguinte (ângulo avançado de ωs·Ts/2).

**Controle (FOC indireto, referencial dq do fluxo rotórico, Park invariante em amplitude).**
`id = 2/3 Σ i_k cos(θ−φ_k)`, `iq = −2/3 Σ i_k sin(θ−φ_k)`; fluxo estimado `dψ/dt = (Lm id − ψ)/τr`; escorregamento
`ωsl = (Lm/τr) iq*/ψ`; `θ̇ = p ω_m + ωsl`. PI de velocidade → `iq*` com limite `√(Imax² − id*²)` e anti-windup por recálculo
(ganho Ki/Kp); `id* = ψ*/Lm + kf(ψ* − ψ)` limitado a [0, 12 A] (forçamento de fluxo na partida). PIs dq com desacoplamento e
compensação da fcem do modelo da seção 8: `vd = PI − ωs Leq iq − kr/τr ψ`, `vq = PI + ωs Leq id + kr p ω_m ψ`. Limite
`|v| ≤ Vdc/√3` (escala do vetor, anti-windup por recálculo), Park inversa, injeção de sequência zero min-max
(`−(max+min)/2`, equivalente ao SVPWM) e normalização `m = v/(Vdc/2)` saturada em ±1.

**Projeto no `init`** (`Req = Rs + kr² Rr + Rf`, `Leq = σ Lss + Lf`, `kr = Lm/Lrr`): banda de corrente `ωci = 2π fsw/20` com cancelamento
polo-zero (`Kp = Leq ωci`, `Ki = Req ωci`); banda de velocidade `ωcw = ωci/10`, `Kp = J ωcw/KT`, `Ki = Kp ωcw/4`, `KT = 1,5 p kr ψ*`,
`ψ* = Lm·id_nom`. Ganhos e parâmetros chegam à função `foc` pelo vetor de estado `S0foc` (a função não vê o workspace do `init`).
O `post` plota velocidade, torque, correntes (e zoom), dq, tensão de linha, temperaturas, perdas e fluxo, e imprime rendimentos.
Limitações: `igbt` sem saturação de corrente nem cauda; sem atraso de cálculo (ZOH ideal); a referência de velocidade é uma rampa
saturada; motor linear e, neste exemplo, sem perdas no ferro (`Rc` omitido; rendimento do conjunto ≈ 88 % a 1,6 kW é só cobre + atrito + inversor).

### Configuração pelo relógio · acoplamento entre sistemas físicos e eventos

Em uma execução finita, o relógio mostra o tempo efetivo `round(tStop/dt) · dt` e o último instante da grade de gravação comum. Uma duração menor que meio passo resulta apenas na amostra inicial. Sinais discretos usam seus próprios relógios. O orçamento de gravação é conferido antes da alocação e inclui os eixos compartilhados e as duas partes de cada valor complexo. Quando o orçamento é excedido, aumente o passo de salvamento ou reduza a duração ou o conjunto de sinais gravados.

**Análise por período e comutações (por medidor).** Não há opção global: a análise é pedida **nas propriedades de cada voltímetro ou amperímetro**, com as caixas *Média por período*, *RMS por período*, *Integral por período* e *Integral do quadrado por período* (`analysisMean`, `analysisRms`, `analysisIntegral`, `analysisIntegral2`; no texto/JSON, `1`/`0`) e o campo *Período de análise* (`analysisPeriod`, em segundos; padrão 20 µs). Só o medidor que pedir grava as séries; medidores com o mesmo período compartilham o cálculo. Exige **Eventos de fontes, PWM e relógios** ativados (senão a simulação para com erro que nomeia o medidor), rede elétrica e não está disponível no modo contínuo (Scope). As varreduras DC/AC e o ponto de operação ignoram as análises pedidas.

Para cada medidor que pediu, o Workspace e o script final principal recebem as séries pedidas entre `analysis_<medidor>_mean`, `_rms`, `_integral` e `_integral2` (`<medidor>` é o nome do sinal: o nome dado ao medidor ou o seu `id`), com eixo próprio `<nome>_t` nos fins de períodos completos a partir de t=0. Os nomes são ajustados em caso de colisão. A última janela parcial é descartada. As integrais são de x e x² em segundos; média e RMS mantêm a unidade do medidor. Os extremos de cada trecho aceito são interpolados linearmente, sem interpolar entre lados de uma descontinuidade: as integrais são exatas para essa aproximação, não necessariamente para uma trajetória elétrica exponencial. Refine o passo e compare a convergência. A opção e o passo de salvamento não mudam a integração da planta.

Cada chave (`switch`, `igbt`, `mosfet`) tem a opção *Registrar o comando da chave* (`analysisSwitch`, desligada por padrão): com ela, `analysis_<chave>_switch` registra o comando efetivamente aplicado (0/1), com instantes em `<nome>_t`, incluindo o valor inicial. É a mesma exigência de eventos. São os instantes usados pela rede após a quantização configurada, não necessariamente o cruzamento analítico nem eventos internos de diodo. Comandos simultâneos são observados após o lote. Os dados aparecem como amostras no Workspace; entre eventos o comando é mantido. Os resultados se limitam a 10.000 períodos completos, 500.000 pares medidor/período e 1.000.000 registros de chave; ultrapassar o limite interrompe a análise com erro, sem omissão silenciosa. A análise aumenta o custo e memória proporcionalmente aos resultados. (As séries `V_<id>`/`I_<id>` da opção `measure` dos componentes não têm análise por período: use um voltímetro ou amperímetro.)

**Passo de salvamento (µs).** Em branco, mantém a decimação da saída para os sinais contínuos e registra todas as amostras discretas.
No modelo JSON ou textual, `recordInterval` é dado em segundos e zero seleciona esse modo automático. Um valor positivo substitui
a decimação da saída. Cada série grava a primeira amostra e, a partir dela, uma a cada
`max(1, ceil(recordInterval / período))` amostras da sua grade. O período da grade comum é `dt` e o dos discretos é `Ts`.
Com `dt = 13 µs`, `Ts = 50 µs` e passo de salvamento de 200 µs, os intervalos efetivos são 208 e 200 µs, respectivamente.
A seleção é feita antes de gravar, também no scope ao vivo. Os gráficos, as exportações e os scripts de pós-processamento recebem os pontos registrados.
Os blocos continuam executando nos seus relógios originais. O registro reduzido pode omitir picos entre pontos salvos.


Os exemplos RL com PI e Buck com submodelo apresentam milissegundos nos gráficos. Os dados de tempo no Workspace permanecem em segundos. Temporários da avaliação de parâmetros, argumentos e estados são removidos pela origem. Nomes definidos no script inicial, como `fsa_0_0`, continuam disponíveis.

Ensaios reproduzíveis de [PWM com Xcos](../scripts/validation/fastsim-xcos/README.md), da [planta de indução com OpenModelica](../scripts/validation/fastsim-omc/README.md) e do [controle vetorial em malha fechada com Scilab](../scripts/validation/fastsim-foc/README.md) incluem as hipóteses e diferenças observadas.

A opção `simulation.physicalCoupling` é independente de `integration`, que continua restrita aos blocos integradores. O formato JSON e a linha `simulation` do EVLM aceitam os mesmos nomes.

- **Explícito** (`explicit`, padrão inclusive ao abrir um arquivo antigo) mantém a ordem original de cálculo. Com eventos ativos, entradas de torque e calor que dependem por caminho de sinais de um Timer ou relógio fora da grade usam a média ponderada das durações na janela lenta (mesmo sem cortes efetivos). Entradas independentes conservam a amostragem de grade: torque usa a última amostra da janela mecânica, calor usa a média das amostras de grade, e sensores físicos diretamente ligados são lidos após a atualização da respectiva rede na ordem original. Assim a regra de amostragem não muda pela simples presença de um Timer independente. Preservam-se o impulso de torque e a energia térmica de comandos retidos, mas as redes lentas ainda avançam nos seus próprios relógios: isso não garante a trajetória exata dentro da janela lenta.
- **Trapezoidal preditivo** (`predictive`, experimental) escolhe o tratamento conforme a entrada de cada rede física. O leitor aceita também o nome anterior do rascunho, `motorCoupling`.

| Entrada ou troca | Tratamento preditivo |
|---|---|
| Fonte senoidal da rede | Valor no ponto médio para avançar a rede. Os sensores elétricos usam a senoide no instante de registro, inclusive em t = 0. |
| Fontes controladas de corrente, tensão, torque e calor | Média dos valores inicial e previsto no fim do passo elétrico. Seno e rampa são avaliados no fim. Blocos contínuos com suporte a extrapolação usam duas amostras e mantêm a primeira na partida. Ganho, soma, produto, saturação, mux e demux propagam a previsão. |
| Entradas constantes, amostradas, degraus, scripts e caminhos sem previsão | Retenção do valor atual. O controle digital conserva seus instantes de execução. Chaves usam os estados de porta em cada trecho delimitado por eventos. |
| Fontes de torque e calor | Média de todos os passos elétricos desde a atualização anterior de cada rede, inclusive para entradas retidas. Um pulso amostrado mais curto que o intervalo térmico contribui pela sua duração. |
| Mediões das redes mecânica e térmica usadas por fontes físicas | Extrapolação linear causal a partir das duas últimas atualizações da rede de origem, limitada a um intervalo dessa rede; na primeira atualização, mantém o valor inicial. Caminhos contínuos suportados propagam a previsão. Os sinais registrados e os blocos de controle continuam usando a medição efetiva retida. |
| Máquinas CC, síncronas de ímãs permanentes e de indução | Torque médio dos extremos de cada passo para o eixo. O sinal Te registra o valor final. A velocidade usada na força contraeletromotriz e no avanço do rotor é extrapolada no ponto médio do passo elétrico. |
| Semicondutores e rede térmica | Integral trapezoidal das perdas de condução por trecho, acrescida das energias de comutação. A potência média alimenta a rede térmica. Os parâmetros dependentes da temperatura usam a temperatura extrapolada no ponto médio do passo elétrico; a rede elétrica mantém a quantização dos parâmetros em bins. |

Na indução, o dispositivo prevê ψ₁ = ψ₀ + h·dψ₀/dt e fornece a média das forças contraeletromotrizes inicial e prevista. A solução exponencial do fluxo usa (i₀ + i₁)/2. A máquina síncrona mantém o ângulo no ponto médio para a força contraeletromotriz e avança o rotor uma vez por passo.

Nos dois modos, as fontes senoidais nativas usam o ponto médio na integração e o instante registrado para observar tensão e corrente. A observação conserva a topologia do trecho. Com eventos ativos, as fontes controladas por caminhos temporais reconhecidos também são avaliadas em cada trecho nos dois modos (seção 9).

**Entradas conhecidas no tempo dentro do passo.** As fontes senoidais nativas, de tensão e de corrente, e os caminhos temporais puros que alimentam fontes controladas (`sine`, `ramp`, `step`, `gain`, `sum` e semelhantes, os mesmos reconhecidos na seção 9) não são uma escada: a rede usa a parábola pelos valores no início, no meio e no fim do passo, `u = um + b·s' + k·s'²` com `s' ∈ [−1/2, 1/2]`, `b = u(h) − u(0)` e `k = 2(u(0) + u(h)) − 4um`. A resposta é `x(h) = Ad·x0 + Bd·um + Bs·b + Bq·k`, com `Bs` e `Bq` de `c2dSlope` (`assets/js/core/control.js`, calculadas uma vez por topologia, sob demanda). Sem isso, quando `dt ≫ L/R` (ou `RC`) o nó de uma fonte de corrente sobre um indutor dava `R·Δi/2` (955 V em vez de 377 V com `L` = 10 mH, `R` = 1 kΩ, `dt` = 50 µs, 100 A, 60 Hz) ou tensão nula com a fonte controlada; com fontes de tensão o erro, `O(ω·dt/2)`, aparece em barras só com indutâncias e em capacitores com resistência pequena. A forma vale também em cada subpasso (eventos, localização de diodos, `refineCrossing`). Fica de fora, como antes (escada no valor do meio ou do início): sinais amostrados, com estado ou descontínuos (PWM, `zoh`, scripts), uma fonte cuja forma se afasta da reta (`|k| > 0,25·|b| + 2·10⁻³·|u|`, por exemplo um degrau dentro do passo sem eventos) e, sem eventos, o acoplamento `predictive`. A inclinação não vale em `predict`/`coupledModes` (seguem em escada).

**Fonte comandada por controle (PLL, malha fechada, bloco com estado ou amostrado) não é função conhecida do tempo**: continua em escada, e num nó sem capacitância nem tensão imposta (só indutâncias, resistências e chaves) a tensão registrada no fim do passo sai perto de zero em vez de `L·di/dt` quando `τmin < dt`. Não há correção segura (extrapolar a inclinação anterior erra nos saltos, e interpolar com o valor anterior acrescenta um passo de atraso à malha de controle); o simulador avisa (`aviso: fonte de corrente comandada por sinal …`, com a saída: capacitor no nó ou passo menor). Medido no inversor do exemplo `inverter-pll-pq` (PR 809): com 20 µF na barra a tensão sobe +0,0040 pu no degrau de Q, como na RMS; sem o capacitor, 0. Em `predict`/`coupledModes` a entrada segue em escada.

A rede mantém a discretização ZOH por topologia. O método aproxima as entradas contínuas uma vez por trecho, sem iteração implícita entre redes ou transformação bilinear da matriz inteira. A extrapolação não conhece mudanças futuras nem garante precisão perto de descontinuidades; pode prolongar a inclinação anterior até a próxima atualização da rede lenta. Não prevê comandos discretos, degraus ou scripts. Pulsos ausentes na grade elétrica podem escapar da média se a transição não for rastreável. Verificar convergência ao reduzir o passo e as decimações em sistemas fortemente acoplados.

Com `switchingEvents=true`, escolher dt/64, dt/128, dt/256 ou uma fração personalizada `eventQuant` em (0, 1]. O motor arredonda o inverso para obter um número inteiro de divisões. O modo automático (`autoEventQuant=true`, padrão false) escolhe no início da execução a menor das três divisões predefinidas que comporte 16 intervalos no menor intervalo positivo de tempo morto ou vivo dos blocos `pwm` e `deadtime`. Sem intervalo positivo usa 64. Se nem 256 bastarem, usa 256. É uma heurística de resolução temporal, sem garantia de erro. A tabela de estatísticas informa a divisão utilizada. A resolução de saída continua dependendo da decimação.

Exemplo de ajuste para o acionamento da seção 7 em um modelo textual:

```text
simulation dt=1e-5 tStop=1 physicalCoupling=predictive switchingEvents=true autoEventQuant=true
```

O teste de regressão compara as correntes das três fases durante a partida com uma execução de passo menor. A validação externa da malha fechada permanece pendente.

## 8. Modelos de dispositivos (implementados)

Implementação em `assets/js/fastsim/devices.js` e `assets/js/fastsim/network.js`.

**Rede (`network.js`).** Elementos `R, L, M, C, V, I, SW, D, IGBTD, THY, E, G, F, H, XF` (transformador ideal, ver "Transformadores"). Cada topologia gera `dx/dt = A x + B [u;1]`,
`y = C x + D [u;1]`; a coluna extra constante (valor 1) carrega as quedas `Vf` dos diodos (Norton: `1/ron` com fonte
`vf/ron`). Entradas `V`/`I` usam `input` (+ `gain`). `IGBTD` (a = coletor, b = emissor): porta ligada → `Ron`
bidirecional; porta desligada → diodo antiparalelo (e→c) com `ron/roff/vf`. Saídas internas por chave/diodo:
`<id>.i` (a→b; IGBTD: c→e, negativa = diodo) e `<id>.v` (va−vb), seguidas das sondas. Opções de regularização:
`rpar` (L) e `rser` (C). Rede singular → `Error.code = 'FASTSIM_SINGULAR'`. Diodos: na verificação de topologia, diodo conduzindo com
`i < 0` desliga; bloqueado com `v > vf` liga; a inconsistência persistente até `maxSwitchIter` interrompe a simulação. Os mesmos elementos servem
aos domínios mecânico e térmico (seção 2).

**Perdas do IGBT.** Condução: `i ≥ 0`: `p = i(Vce0 + rce·i)`; `i < 0`: `p = |i|(Vf + rf|i|)` (diodo).
Comutação: `E = E_{on|off|rr} (|v|/Vref)(|i|/Iref)`.

**Dependência da temperatura de junção (IGBT/MOSFET com a porta `j` ligada).** Com `ΔT = Tj − Tref` (`Tref` padrão 25 °C), coeficientes lineares opcionais (padrão 0 ⇒ comportamento idêntico ao anterior):
`Ron(Tj) = Ron (1 + αR ΔT)` (a mesma razão vale para `rce` e `rf`), `Vce0(Tj) = Vce0 + kVce0 ΔT`, `Vf(Tj) = Vf + kVf ΔT`, `E(Tj) = E (1 + αE ΔT)` para `Eon`, `Eoff`, `Err`
(parâmetros `alphaR`, `kVce0`, `kVf`, `alphaE`, `Tref`; fatores limitados a `Ron ≥ 10 %` do nominal, `Vce0, Vf ≥ 0`, `E ≥ 0`). Método: `Ron` e `Vf` mudam as matrizes `A, B, C, D` da rede

**Nível 2 com duas temperaturas** (`igbt` e `mosfet`; substitui os coeficientes acima na interface, que continuam valendo em arquivos salvos): os parâmetros de condução e de comutação (`Vce0`, `rce` ou `Ron`, `Vf`, `rf`, `Eon`, `Eoff`, `Err`) são os valores em `T1` (padrão 25 °C); `T2` (texto; **vazio = sem variação com a temperatura**) e os valores `<nome>_2` (`Vce0_2`, `rce_2`/`Ron_2`, `Vf_2`, `rf_2`, `Eon_2`, `Eoff_2`, `Err_2`) são os de `T2`. O valor na temperatura de junção `Tj` é a interpolação linear, extrapolada fora de `T1`–`T2`, com piso em zero (resistência ≥ 10 % do valor em `T1`). O compilador converte para os coeficientes do motor (`Tref = T1`; `rf` e cada energia têm coeficiente próprio). `bOn`, `bOff`, `bRr` (padrão 1): `E = Eref (|v|/Vref)(|i|/Iref)^b`. A térmica só atua com o pino `j` ligado. O diodo solto também tem o nível 2 (`Vf`, `Ron` e `Err` em `T1` e `T2`) e a térmica pelo pino `j` (`thermal`).

**Térmica como escolha de desenho** (`igbt` e `mosfet`, qualquer nível): `thermal` = `pin` (padrão; o pino `j` no símbolo, como antes), `label` (sem pino; a rede térmica é o nome em `thermalNet`, igual a um rótulo) ou `none` (sem dinâmica térmica; `j` é ignorado). Com `none` somem `Rth_jc`, `Cth_j`, `Tj0` e os valores em duas temperaturas.

**Gravar perdas e temperatura de junção** (`igbt`, `mosfet` e `diode` com térmica): `measureP` ("Medir perdas", grava `<id>.Ploss`) e `measureTj` ("Medir temperatura de junção", grava `<id>.Tj`) são opções, **desligadas por padrão**, e só aparecem com `thermal` = `pin` | `label`. Sem elas o cálculo térmico é o mesmo, mas a série não é guardada na memória da simulação nem aparece na Workspace (use também o *Medidor de temperatura* e o *Medidor de potência térmica* da categoria Térmico para medir em qualquer ponto da rede). Um script que usa `Q1_Ploss` ou `Q1_Tj` precisa da opção marcada na chave.

**Diodo do IGBT** (`symbolStyle`, escolhido pelos ícones do inspetor; no catálogo os blocos são só "IGBT" e "MOSFET"): `with-diode` (padrão: o diodo antiparalelo conduz e dissipa como antes) | `no-diode` (sem diodo: o símbolo não o desenha, o pino térmico fica junto do corpo e a corrente emissor → coletor é bloqueada por um diodo ideal em série). No nível 2, sem diodo somem do inspetor os campos do diodo (`Vf`, `rf`, `Err`, `Vf_2`, `rf_2`, `Err_2`, `bRr`, `kVf`) e, do painel de equações e do gráfico de energia, a linha `Vd` e a energia de recuperação `Err`. O `mosfet` tem sempre o diodo do corpo, sem opção. Os símbolos não têm círculo, como o estilo `transistor-no-circle` do SPICE.

**Diodo com térmica** (`diode`, nível 2): `thermal` = `none` (padrão: sem pino nem perdas, como antes) | `pin` (pino `j` embaixo) | `label` (`thermalNet`). Com térmica o diodo ganha `Err`, `Vref`, `Iref`, `Rth_jc`, `Cth_j`, `Tj0`, `T1`/`T2` com `Vf_2`, `Ron_2`, `Err_2` e o expoente `bRr`, e, se as opções `measureP` / `measureTj` estiverem marcadas, publica `<id>.Ploss` e `<id>.Tj`. Perda de condução `Vf·i + Ron·i²` e energia `Err` na recuperação reversa, como no diodo antiparalelo do IGBT (o compilador monta o diodo com a mesma rotina do IGBT, com a porta sempre desligada). O painel mostra as equações de `Vf`, `Ron` e `Err` e o gráfico de `Err`.
(o canal e o diodo antiparalelo do `IGBTD`), por isso **só são atualizados nos passos térmicos** (a cada `thermalDecimation·dt`, com a `Tj` lida do sensor da rede térmica; também no instante
inicial, com `Tj0`/ambiente) e **quantizados em bins relativos de 1 %**: `rBin = round(αR ΔT / 0,01)`, `Ron_q = Ron (1 + 0,01 rBin)`, `vBin = round((Vf(Tj)/Vf − 1)/0,01)`. O par `(rBin, vBin)` de cada
dispositivo entra na chave de topologia (`"<chaves>|<diodos>|T<bins>"`; o sufixo só existe com dispositivos `tvar`), então cada combinação de bins monta e discretiza a rede uma vez (cache LRU, `cacheLimit`).
As perdas usam os mesmos fatores quantizados (`rce`, `rf`, `Vf`; consistência com a dissipação da rede; no MOSFET `rce = Ron`) e valores exatos para `Vce0` e `E`.
`Vce0` e `E` não alteram a rede, só as perdas, e não geram bins. Compromisso: o erro de `Ron` fica ≤ 0,5 % (relativo ao nominal) e a dissipação segue `Ron_q`; um bin menor reduziria o erro
mas multiplicaria as topologias (uma por degrau de `Tj` e por dispositivo: durante uma rampa de 25 a 125 °C com `αR = 0,4 %/K` há ~40 degraus por dispositivo; com 6 dispositivos as combinações
de bins visitadas ao longo do tempo reaproveitam o cache só enquanto a temperatura se repete) e o custo é um passo de montagem (`buildMs`) por topologia nova. A realimentação tem o atraso de um passo
térmico (a `Tj` do fim do passo vale até o fim do próximo). Regime permanente com corrente constante `I`: `Tj = Ta + Rth I² Ron (1 + αR (Tj − Tref))`, isto é
`Tj = (Ta + K (1 − αR Tref)) / (1 − K αR)` com `K = Rth I² Ron` (válido para `K αR < 1`; caso contrário há fuga térmica, que a simulação reproduz). Sem a porta `j` não há `Tj`
e os coeficientes não têm efeito; o `diode` isolado não tem porta térmica nem perdas (só o diodo antiparalelo do IGBT/MOSFET depende de `Tj`, por `kVf`, `αR` (`rf`/`Ron`) e `αE` (`Err`)).

**Fontes controladas (`E`, `G`, `F`, `H`).** Estampas MNA na rede resistiva (a corrente de ramo `z` de uma fonte de tensão entra em KCL do
nó `a`, saindo por `b`): `E`: linha extra `v_a − v_b − g (v_cp − v_cn) = 0`; `G`: `i = gm (v_cp − v_cn)` sai do nó `a` e entra em `b`;
`F`: `i = gain·z_c` onde `z_c` é a corrente do ramo `V` de controle (o modelo cria uma fonte interna de 0 V `<id>_ctl` entre `cp` e `cn`);
`H`: linha extra `v_a − v_b − r z_c = 0`. São algébricas (sem estado) e entram em `A,B,C,D` como qualquer elemento, preservando o cache por
topologia. Elemento de rede: `{kind:'E'|'G', a, b, cp, cn, gain}`, `{kind:'F'|'H', a, b, ctrl:<id de um V>, gain}`. Limitação: o controle de `F`/`H` deve
ser um ramo `V` (ou `ammeter`); laços de fontes controladas sem resistência/dinâmica fornecem rede singular (`FASTSIM_SINGULAR`).

**Valor por controle externo (`extR`, `extL`, `extC` em `resistor`, `inductor` e `capacitor`).** Caixa «Controle externo de R» (de L, de C) no inspetor, desligada por padrão (arquivos salvos antes da opção abrem desligados e simulam como antes). Ligada, o campo do valor some e o símbolo ganha a seta diagonal cheia de elemento variável atravessando o desenho, com o pino de sinal `u` no pé da seta (face de baixo, x = 10). No texto: `R1 = resistor(p=a, n=b, extR=true, u=rc)`. O pino `u` aceita qualquer sinal escalar (controle deslizante, botão giratório, entrada numérica, degrau, saída de um bloco ou de um controlador).
- **Leitura do valor.** O sinal em ohms, henrys ou farads é lido no início de cada passo, como a curva do gerador fotovoltaico com entradas, e fica constante dentro do passo. Com **Eventos de fontes, PWM e relógios** ligados, um relógio fora da grade corta o passo e o novo valor vale desde o instante do relógio; uma fonte que muda entre dois pontos da grade (um degrau com `t0` fora dela) é lida no início do passo seguinte, com ou sem eventos. O sinal precisa ser real e escalar: complexo ou vetor é recusado na compilação (inteiros e níveis lógicos valem como números reais), e um sinal discreto sem `zoh` recebe o mesmo aviso de ZOH implícito das outras entradas físicas. Um valor que não é finito ou não é maior que zero para a simulação com erro (`FASTSIM_CONTROL_VALUE`) que diz o componente, o valor e o instante; não há limite nem correção silenciosa. O valor escrito no campo escondido não entra nos resultados (só serve de valor provisório às verificações antes do primeiro passo).
- **Amostra no instante da troca.** A amostra gravada no instante em que o valor muda é o valor à esquerda: tensões e correntes calculadas com o valor anterior. O novo valor age a partir desse instante, e a amostra seguinte já o segue. Ao comparar com um controlador que muda o valor em `t0`, a resposta começa em `t0⁺`; o sinal de comando gravado em `t0` já tem o valor novo.
- **Formulação de L e C.** Adotada a forma fisicamente consistente `v = d(L·i)/dt` e `i = d(C·v)/dt`, com o valor constante por trechos: dentro de um passo vale `v = L·di/dt` (`i = C·dv/dt`); numa troca de valor o fluxo `λ = L·i` e a carga `q = C·v` se conservam, e a corrente do ramo indutivo (a tensão do capacitor ideal, sem a ESR) salta na razão inversa: `i⁺ = i⁻·L⁻/L⁺`, `v⁺ = v⁻·C⁻/C⁺` (`network.setControlledValue`). Uma troca tão grande que a corrente ou a tensão conservada deixaria de ser representável (infinita, ou zero a partir de um valor não nulo) é recusada com o mesmo erro, sem mexer no estado; a reescala calcula primeiro o fluxo ou a carga e só usa a razão dos valores quando o produto estouraria. Motivo: com tensão e corrente finitas na rede, λ e q são as grandezas que não podem saltar; a alternativa `v = L·di/dt` com `i` contínua cria ou destrói fluxo sem tensão que o explique. A energia armazenada muda pelo trabalho de quem muda o valor. Com o valor variando o tempo todo, a aproximação por degraus converge em primeira ordem para a equação exata. `i0` e `v0` são a corrente e a tensão com o primeiro valor do sinal (o primeiro valor não reescala o estado). `rser`, `rpar` e a ESR continuam fixos.
- **Custo.** O valor em uso faz parte da chave de topologia (o número exato: o mesmo valor volta à mesma discretização guardada). Um valor que muda poucas vezes (degrau, controle deslizante parado) custa uma montagem por valor; um sinal que muda a cada passo monta e discretiza a rede (`c2d`) a cada passo e enche o cache LRU. Para uma variação suave e barata, passe o sinal por um quantizador ou por um segurador de ordem zero com `Ts` maior.
- **Limites.** Com o sinal constante o resultado é idêntico, amostra por amostra, ao do valor fixo. A partida em regime permanente não é aplicada a circuitos com esse controle (a razão aparece no registro). Um indutor com valor controlado não pode ter acoplamento mútuo (nem capacitor com capacitância mútua); os tipos que criam acoplamentos usam seus próprios indutores. Validação: [fastsim-rlc-controle-externo.md](validation/fastsim-rlc-controle-externo.md).

**Elementos não lineares (tabelas PWL; `nl_resistor`, `diode_curve`, `sat_inductor`, `nl_capacitor`).** No editor são o **nível do modelo** de R, D, L e C (não têm item próprio na paleta; a lista "Nível do modelo" do inspetor converte o tipo e mantém as ligações). Elementos de rede `NR`, `NL`, `NC` com tabela de pontos
`(x_j, y_j)`, `x` estritamente crescente, `j = 0..N-1`; o segmento `k` (`x_k ≤ x ≤ x_{k+1}`) tem inclinação `s_k = (y_{k+1} − y_k)/(x_{k+1} − x_k)` e
deslocamento `c_k = y_k − s_k x_k`; os segmentos extremos se estendem linearmente ao infinito.
- **`NR`** (`i = f(v)`, `i` de `a` para `b`): no segmento `k` é um Norton, `i = G_k v + I_k` com `G_k = s_k`, `I_k = c_k` (condutância na MNA, fonte de corrente na
  coluna constante "1", como o `Vf` dos diodos). Exige `s_k ≥ 0` (monótono não decrescente); `gmin` soma `gmin·v` à tabela (`diode_curve` usa 1e-12 S por padrão para
  que um diodo bloqueado não deixe nó flutuante). O segmento ativo é decidido pela tensão `v_ab` **no fim do passo**: se `v` saiu do segmento, troca-se de segmento e
  o passo é refeito (até `maxSwitchIter`), como nos diodos; o segmento inicial é o de `v = 0`.
- **`NL`** (indutor saturável, tabela `(i, λ)`): estado = corrente `i`; no segmento `k`, `λ = L_k i + c_k` e `v = dλ/dt = L_k di/dt` (o deslocamento `c_k` não
  aparece na derivada), com `L_k = s_k > 0` a indutância incremental. Como a tabela é contínua, `λ` é contínuo na troca de segmento, sem conversão de estado.
  `Linv` (indutâncias acopladas, `di/dt = 𝓛⁻¹ v_L`) é recalculada por combinação de segmentos. Modelo `simple`: `λ = L_unsat i` até `±I_sat` e inclinação
  `L_sat` além (pontos em ±100·I_sat). Fluxo esperado sob `v(t)`: `λ(t) = λ(0) + ∫v dt`, `i = λ⁻¹(λ)`.
- **`NC`** (capacitor, tabela `(v, q)`): estado = tensão; `C_k = dq/dv = s_k > 0` por segmento, `i = C_k dv/dt` (mesma observação sobre continuidade de `q`).
- **Tabelas.** `mode: 'table'`: `v`/`i` (etc.) são números ou **expressões do `init`** (`linspace(-2,3,501)`, `(linspace(-2,3,501)).^3`, matrizes linha/coluna são achatadas).
  `mode: 'fn'`: a função `fn` de `scripts.functions` (`y = f(x)`, escalar) é chamada na **compilação** (`scriptHost`, sem contar nas estatísticas) em `n` segmentos uniformes
  de `range = [min max]` — alternativa ao Newton local: curvas suaves viram PWL fina. `diode_curve` amostra `i = Is (e^{v/(n Vt)} − 1)` do mesmo modo (`segments`).
- **Chave de topologia e cache.** Os índices dos segmentos ativos entram na chave (`"<chaves>|<diodos>|<seg1,seg2,…>"`, o sufixo só existe com elementos
  não lineares) e valem o mesmo limite `cacheLimit` (LRU); `stepper.stats()` informa `segmentSwitches` (trocas de NR), `segmentSplits` (passos divididos) e `segments`.
  Sem NR/NL/NC o caminho quente e a chave são idênticos aos anteriores.
- **Cruzamento de segmento de `NL`/`NC`** (variável de estado): se o estado cruza uma fronteira dentro do passo, o instante é estimado por interpolação linear entre o
  estado inicial e o final provisório, quantizado em `dt·max(tauQuant, 1/64)`; o passo é dividido (trecho no segmento antigo até a fronteira, o restante no vizinho, que
  fica forçado por um início de trecho). Usa o mesmo caminho de `stepEvents` (cache `Ad(h)` próprio). Várias fronteiras no mesmo passo geram vários trechos.
- **Hipóteses e limitações.** (i) Exatidão ∝ tamanho do segmento: o erro da curva por tabela uniforme cai como `O(h²)` (diodo de Shockley: erro relativo do ponto de
  operação 2,5e-1, 2,7e-2, 3,1e-4 com 8, 32, 128 segmentos em [−1; 0,9] V); concentre pontos onde a curvatura é grande. (ii) `NR` é avaliado pela tensão do fim do passo
  e mantém um só segmento no passo: erro `O(dt)` quando `v` cruza fronteiras (use `dt` pequeno ou mais segmentos); `NL`/`NC` dividem o passo e só têm o erro da
  quantização do instante. (iii) **Vibração (chattering)** em fronteiras de segmento: (a) histerese — o segmento corrente só é abandonado se a variável sai dele por
  mais de `10⁻⁹·(x_N − x_0)`; (b) a inconsistência de segmento NR ao esgotar `maxSwitchIter` gera erro; (c) tabela contínua: a corrente/fluxo não saltam na troca, só a inclinação. Para `NR`
  não monótonas ou com `s_k < 0` o método não é garantido (recusadas). (iv) Só no domínio elétrico (mecânico/térmico não têm versões não lineares); sem histerese
  magnética (λ é função unívoca de i) e sem dependência da temperatura.

**Indutores acoplados e transformadores.** O transformador tem três níveis explícitos no Inspector (padrão: `equivalent`).

| Nível (`level`) | Parâmetros ativos | Modelo |
|---|---|---|
| `ideal` | `n1..nN` | Somente relação de espiras, sem estados nem perdas; campos de outros níveis são ignorados. |
| `equivalent` | `n1..nN`, `lm`, `rpar`, `r1..rN`, `ll1..llN` | Transformador ideal com resistências e dispersões série e ramo `lm ∥ rpar` referido ao enrolamento 1, após sua impedância série. |
| `coupled` (dois enrolamentos) | `L1`, `L2`, `k`, `mut`, `r1`, `r2` | Indutâncias próprias, mútua e resistências série; `M = k√(L1 L2)`. |

`n_k > 0`, `lm, ll_k, r_k, rpar ≥ 0`; `lm = 0` desativa a magnetização e `rpar = 0` desativa as perdas no núcleo.
**`rpar` é uma resistência paralela, nunca a resistência do fio**. Padrão: **100 MΩ**, inclusive no banco trifásico.
Valores positivos abaixo de 1 kΩ geram aviso; valores escritos nos arquivos são preservados, nunca corrigidos silenciosamente.
Cada dispersão série positiva recebe uma resistência numérica paralela de **1 GΩ** (era 1 TΩ, que o solver tratava como singular quando o neutro de um Y fica aberto e os diodos têm condutância baixa), para regularizar cortes de indutores no motor de estados independentes.
Essa fuga é uma aproximação explícita; não se acrescenta dispersão artificial quando `ll_k = 0`.

No nível 3, `L1,L2 > 0` e `0 ≤ k ≤ 1`. O Inspector recalcula `mut` ao editar `L1`, `L2` ou `k`, e recalcula `k` ao editar `mut`, quando os campos são constantes.
Expressões com variáveis não são recalculadas no Inspector: o motor usa `k` como entrada e calcula `M`.
Para `k < 1`, usa `𝓛 = [[L1,M],[M,L2]]` e `di/dt = 𝓛⁻¹v`.
Para `k = 1`, evita a matriz singular com um transformador ideal de relação `√(L1/L2)` e magnetização `L1` no primário (equivalência exata). No nível `coupled` o campo `lm` de outros níveis não é lido: a magnetização é sempre `L1` (ver [validação](validation/fastsim-transformador-k1.md)).
As correntes são positivas entrando nos terminais com ponto. Os desenhos reutilizam a geometria de quatro arcos do EEVL Spice, preservando as posições dos terminais FastSim e os fios existentes.
O nível 3 é selecionado no mesmo componente; o antigo `cinductor` permanece disponível para arquivos que já o utilizam.
Nos transformadores de 3–6 enrolamentos e no banco trifásico, estão disponíveis os níveis 1 e 2.

O elemento de rede `XF {a,b,sa,sb,ratio}` impõe `v(a,b) = ratio·v(sa,sb)` e `i_sa = −ratio·i_a` (conservação instantânea de potência).
O primário liga-se a cada enrolamento `k ≥ 2` por um `XF` com `ratio = n1/nk`. Sem saturação, histerese nem dependência das perdas no núcleo com frequência.
A antiga seleção `ideal=auto/true/false` e a aproximação de dispersão mínima não são mais usadas; `ideal=true/false` é recusado com orientação para escolher `level`.

**Referências elétricas.** Antes de criar a rede numérica, `reference.js` verifica cada região galvanicamente isolada da rede expandida.
Contatos geométricos, fios, ligações remotas e submodelos já estão resolvidos nesse ponto. Acoplamentos magnéticos, comandos e medidores de tensão não fornecem referência.
Uma fonte de corrente ideal também não fixa uma diferença de potencial. Ausência de referência gera `FASTSIM_MISSING_REFERENCE`, com `regions: [{nodes,elements}]`.
O Worker transmite o diagnóstico tanto em transiente quanto em varreduras; a interface interrompe a execução, seleciona os componentes disponíveis e abre um diálogo em PT/EN/ES.
O diálogo orienta a conectar GND ou uma resistência elevada (por exemplo, 100 MΩ) ao terra, explicitando a pequena fuga. Nada é inserido automaticamente.
Essa verificação estrutural não substitui a análise de singularidade: laços de fontes ideais, cortes e condicionamento ainda podem gerar `FASTSIM_SINGULAR`.

**MOSFET.** Mesmo elemento `IGBTD` da rede: canal `Ron` bidirecional com a porta ligada; desligado, diodo do corpo (`Vf`, resistência `Ron`).
Perdas do MOSFET: porta ligada e `i < 0`: `i² Ron` (canal bidirecional); `i ≥ 0`: `i² Ron`; porta desligada com `i < 0`: `|i|(Vf + rf|i|)`. **IGBT convencional** (elemento `IGBTD` com `reverseBlock`, como o modelo o emite): o canal conduz só de coletor para emissor e só com a porta ligada (elemento interno unidirecional `<id>_ch`, de resistência `Ron`, cuja corrente é a do canal), e o diodo antiparalelo (`Vf`, `Ron`) conduz `i < 0` nos **dois** estados da porta; a corrente de `<id>.i` é a soma. Perdas: `i ≥ 0`: `i (Vce0 + rce i)` no canal; `i < 0`: `|i|(Vf + rf|i|)` no diodo, qualquer que seja a porta (`igbtConductionLoss`, campo `mos` de `p`). Com dependência da temperatura (`tvar`), `setDeviceBins` aplica o mesmo bin de `Ron` ao diodo e ao canal `<id>_ch`; o `Vf` térmico só afeta o diodo (o do canal é 0). Os parâmetros `Vce0` e `rce` entram só nas perdas e na temperatura (a rede elétrica usa `Ron` no canal e `Vf`/`Ron` no diodo). Ver [validação](validation/fastsim-igbt-reverso.md) e o [fechamento da auditoria #543](validation/fastsim-auditoria-543.md). Energias de comutação `Eon/Eoff/Err` escaladas como no IGBT; porta térmica `j` idêntica à do IGBT (`<id>.Ploss` e `<id>.Tj` só com `measureP` / `measureTj`). Sem capacitâncias nem Miller (comutação ideal).

**Tiristor (SCR).** Elemento de rede `THY` (diodo com `Ron/Roff/Vf` e trava): bloqueado, liga quando `v_ak > Vf` **e** `g > 0,5`. Com o gate ativo, permanece ligado até a corrente direta se tornar negativa, inclusive enquanto ela cresce abaixo de `Ih`. Sem gate, permanece ligado enquanto a corrente não cair abaixo de `Ih`. Na ausência de um parâmetro separado, a corrente de travamento é aproximada por `Ih`. A escolha `initialState` inicia bloqueado (`off`, padrão) ou conduzindo (`on`); a consistência com o circuito e o gate é verificada no início, podendo mudar o estado imediatamente. Para um início energizado, configure também as condições iniciais de indutores e capacitores. Abrir um ramo indutivo com corrente não zera seu estado; a tensão e a dissipação dependem dos caminhos de descarga e das resistências finitas.

Quando conduz, a corrente do SCR é uma incógnita explícita da MNA, com `v_ak − Ron·i = Vf`; isso evita subtrair tensões quase iguais e dividir por Ron para decidir a comutação. Bloqueado, usa a condutância `1/Roff`. O gate não entra na chave de topologia (só o estado do diodo), e a verificação segue o esquema dos diodos (início e fim de passo, até `maxSwitchIter`). O ângulo de disparo é quantizado em `dt` (ou no instante do evento, com `switchingEvents`). Sem `di/dt`/`dv/dt` críticos, sem tempo de recuperação `trr` nem de desligamento `tq`.

**Máquina CC (`dc_machine`).** Armadura `v = Ra i + La di/dt + e`, `e = k ω`, `Te = k i`; eixo (`J`, `B`, `w0` inicial) na rede mecânica como no motor de
indução. Excitação constante (ímã permanente ou campo independente), sem escovas/comutação, sem reação de armadura, sem saturação.

**Arranjo fotovoltaico (`pv_generator`, `pv_generatorc`; «Photovoltaic Array»).** Módulo ou arranjo de `Ns` módulos em série e `Np` ramos em paralelo, com os mesmos dados de catálogo e os mesmos dois modelos do aplicativo de painel fotovoltaico ([PHOTOVOLTAIC.md](PHOTOVOLTAIC.md)): um diodo com ajuste De Soto ou as equações IEC 62891 fornecidas. A matemática é a do núcleo compartilhado `assets/js/core/photovoltaic.js` (o aplicativo a reexporta). Modelo no motor: um resistor não linear `NR` entre `p` e `n` com corrente absorvida `−Np·i(v/Ns)`; o painel gera corrente saindo por `p`. A tabela tem 480 pontos uniformes de 0 a `1,25 Voc` (o maior `Voc` possível, em 1400 W/m² e −40 °C) e quatro pontos negativos; é a mesma para toda condição, de modo que trocar de curva não move os pontos de quebra. Acima de 3 vezes a corrente de curto-circuito máxima a exponencial do diodo é substituída por uma reta com a inclinação do último trecho (uma cauda horizontal faz a solução por partes oscilar), e soma-se `gmin = 1e-9 S`. A curva vale para qualquer tensão (reversa e acima de `Voc`), nos dois modelos.
- **`pv_generator`:** `G` e `T` são parâmetros (número ou expressão, avaliada depois do `init`); a curva é calculada uma vez, exata.
- **`pv_generatorc`:** `G` e `T` são entradas de sinal obrigatórias. A rede aceita trocar a curva de um `NR` com `bank` (`stepper.setNrCurve(id, bin, curva)`); o identificador da curva entra na chave de topologia, como os bins de Ron/Vf do IGBT, então cada curva monta as matrizes uma vez e o passo com acerto de cache continua custando o mesmo. O motor escolhe a curva no início de cada passo (valor retido), por faixas **relativas** em G (0,5 %: `G = 10·(exp(k·0,005) − 1)`, ou seja 0,05 W/m² perto de zero e 3 W/m² em 600 W/m²) e de 0,2 °C em T. A curva de cada faixa é calculada exata, sem interpolação, na primeira vez que aparece e fica num LRU de 512 curvas (3,9 kB cada, cerca de 2 MB no máximo; regerar custa ~0,1 ms no De Soto e ~0,04 ms no IEC). O arredondamento ao centro da faixa dá erro de `Pmp` abaixo de 0,35 % de 12 a 1400 W/m² (faixas uniformes de 5 W/m² davam 21 % abaixo de 50 W/m² e 4,6 % entre 50 e 200). Valores fora de 0–1400 W/m² e −40–100 °C são limitados.
- **Por que não interpolar entre curvas, nem só os extremos do segmento ativo.** Estudo numérico (De Soto e IEC, 220 condições, nós de G a cada 50 W/m² e de T a cada 10 °C): a interpolação direta errou de 0,01 a 3 A no joelho (`Voc` se desloca com G e T); normalizada em `V/Voc` e `I/Isc` o erro caiu a 1,5e-3 A (De Soto, limitado pela queda em `Rs`) e 1,7e-8 A (IEC), mas a forma fechada é exata e custa igual ou menos: De Soto por Lambert W (~0,1 µs por ponto, antes ~2,5 µs por bisseção) e IEC em forma fechada (~0,02 µs); a bicúbica normalizada custa 2,4 µs por par de extremos no De Soto e 0,33 µs no IEC, e pede bancos de 5 a 7 MB. Interpolar os extremos mantém o solver por partes, mas não o cache: a inclinação e o deslocamento do segmento entram nas matrizes guardadas por topologia, então G contínuo troca de topologia a cada passo (27 µs por falha com 3 estados e 175 µs com 13, contra 5 a 10 µs do passo com acerto: 8 a 24 vezes mais lento num buck alimentado por FV com rampa de G). A irradiância por faixas finas só reconstrói matrizes ao cruzar uma faixa (cerca de 100 vezes por segundo numa rampa de 100 W/m²/s em 500 W/m², 2 a 4 % de tempo a mais).
- **Convenção de sinais e quadrantes.** A corrente positiva sai do terminal `p` (+). O terminal é um elemento não linear de dois terminais, sem limitar a corrente a zero acima de `Voc` nem a tensão a zero acima de `Isc`: `V>0, I>0` gera; `V>0, I<0` é corrente reversa (V > Voc: o módulo absorve potência, como o diodo da junção); `V<0, I>0` é tensão reversa (absorve potência); `V=0` é o curto (`I = Isc`); `I=0` é o circuito aberto (`V = Voc`). A potência entregue é `V·I`; negativa quando o módulo absorve.
- **De Soto fora do quadrante de geração.** Um diodo com `Rs` e `Rsh` vale em todo o plano, em forma fechada por Lambert W: `I = f(V)` é estritamente decrescente e finita, vai a `−∞` só quando `V→∞` (limitada por `1/Rs`), é contínua em `G → 0` e, com `G = 0`, é o diodo intrínseco com a corrente fotogerada nula (conduz no escuro). Em tensão reversa a corrente cresce como `Isc + |V|/Rsh`. **A ruptura por avalanche não é modelada** (e não deve ser assumida): um módulo forçado acima da sua `Isc` por uma série chega a centenas de volts negativos; use o `diode` de bypass.
- **IEC 62891 fora do quadrante de geração (extensão do EEVL, não faz parte da norma).** Dentro de `0 ≤ V ≤ Voc` valem as equações da norma (`Isc`, `Voc`, `Imp`, `Vmp`, `Pmp` preservados). Para `V<0` vale a extensão de `Rd` já existente, `I = Isc − V/Rd`. Para `V>Voc` a equação da norma, `Isc + Io − Io·exp(V/(s·c))`, é inutilizável: a escala `s ∝ ln(1 + G/cg)` colapsa quando `G → 0` (1,5 V a 1 W/m², 1e-4 V a 1e-6 W/m²) e a exponencial explode — com os dados padrão, `T = 25 °C`, `V = 41,5 V`, saía −2,74 A (10 W/m²), −193,55 A (1 W/m²), −1580,44 A (0,05 W/m²) e `Infinity` em 1e-6 W/m². Agora `I(V) = D(Voc) − D(V)`, com `D` o diodo no escuro (`Rs` finita, parâmetros de referência de G = 0 a partir do ajuste De Soto dos mesmos dados; se o ajuste não existir, a forma fechada equivalente da própria curva IEC a 1000 W/m²): `I(Voc) = 0`, a condutância diferencial fica limitada por `1/Rs`, `I` é monótona decrescente em V. Em G, `I = D(Voc) − D(V)` só é monótona onde `Voc(G)` é: no De Soto sempre; **no IEC não**: com os dados padrão a 25 °C o `Voc` do modelo da norma sobe até ~790 W/m² (49,59 V) e depois decresce (49,46 V a 1000, 49,16 V a 1200 e 48,74 V a 1400 W/m²), de modo que a corrente a tensão fixa acima de `Voc` (50 V: −1,32 A a 600, −0,99 A a 790, −1,28 A a 1000, −1,93 A a 1200 e −2,78 A a 1400 W/m²) deixa de ser monótona em G acima de ~790 W/m². É propriedade da expressão de `Voc` da norma, e não da extensão (`D` não depende de G); a equação IEC foi mantida e sua validade física nessa faixa não foi avaliada (`tests/fastsim-pv-integration.test.mjs` registra o comportamento) e tende continuamente à curva do escuro `I = −D(V)` quando `G → 0`. Não há parâmetros novos. Em `V = 41,5 V` a corrente absorvida é agora −0,28 A (10 W/m²), −0,17 A (1 W/m²), −0,16 A (0,05 W/m² e escuro) e nenhum valor não finito em 1e-6 W/m². A quina em `Voc` (a derivada muda do exponencial IEC para a do diodo) custa até 75 mV de erro de `Voc` na tabela de 480 pontos (0,15 %); uma versão C¹ foi descartada porque tornava `I` não monótona em G. A tabela passa a recusar curvas não finitas com o erro `a curva I–V não é finita ou monótona…`, e a cauda além do teto de corrente (`TABLE_CAP_ISC = 12·Np·Isc`) continua por uma reta com a inclinação do último trecho finito (nunca da inclinação de um trecho com Infinity/NaN).
- **Diodos de bypass e de bloqueio.** Não fazem parte do modelo: use o componente `diode` existente. Bypass: ânodo no terminal `n`, cátodo no `p` do módulo (antiparalelo); bloqueio: em série com a fileira. Funcionam com e sem eles, com qualquer nível de modelo do diodo, com o `maxSwitchIter` padrão (8).
- **Resolução conjunta de diodos e `NR` (modo cuidadoso do motor).** A iteração por partes troca todos os diodos e segmentos inconsistentes de uma vez, o que pode ciclar: com o modelo IEC (parte plana de ~1e-9 S até `Voc`, salto de inclinação em `V = 0`) e diodos de bypass, um módulo ligeiramente mais fraco numa série tem solução num **vértice** da curva (tensão exatamente numa fronteira de segmento, ou diodo no joelho), inconsistente para os dois segmentos vizinhos, e o laço alternava entre eles. A partir da 5ª iteração de um mesmo ponto (`CAREFUL_FROM`) o motor passa a: (1) trocar **um** elemento por iteração, numa ordem fixa (diodos, depois segmentos de `NR`), a regra de menor índice do pivoteamento principal, movendo um `NR` só ao segmento vizinho, com limite de 1500 iterações (`CAREFUL_MAX`); (2) detectar **ciclos da configuração inteira** (estados de todos os diodos e segmentos de todos os `NR`, não o vai-e-vem de um elemento: outros componentes podem tornar legítimo o retorno ao segmento anterior); (3) ao repetir uma configuração, restaurar a de menor violação do ciclo e **só aceitá-la se TODAS as verificações aplicáveis (diodos no início do trecho, `NR` no fim) tiverem sido avaliadas nela** (um resíduo ainda não medido é desconhecido, não zero) **e a violação estiver dentro de `cycleTol`** (opção do `stepper`, padrão 1e-6), medida em duas partes: o resíduo da equação constitutiva de cada `NR` (diferença entre a reta do segmento ativo e a curva na tensão calculada, relativa à maior corrente da tabela) **e** a distância da tensão ao vértice que teria de cruzar (relativa ao vão da tabela, com peso 0,01), mais a violação das condições de cada diodo; o resíduo sozinho não vê o erro de tensão nos patamares da curva IEC, e a distância sozinha não vê os saltos de inclinação; (4) se nenhuma configuração do ciclo satisfaz a tolerância, o motor levanta um **erro de convergência** (sem devolver uma solução errada); quando o início do trecho é consistente e a contradição vem do fim, o erro leva o instante final do trecho e o mecanismo de recuperação (`recoverySplits`) **divide o trecho ao meio** e tenta de novo, em vez de aceitar uma configuração aproximada que integraria os estados com a topologia errada. (5) Em redes com diodos (opção `localizeNR`, padrão ligado só nesse caso), um `NR` algébrico (cuja tensão não é estado, por exemplo atrás de uma resistência série) que muda de segmento dentro de um trecho divide o trecho no instante em que a tensão chega ao vértice (interpolação linear entre as tensões de início e de fim, como já era feito para `NL`/`NC` de estado), em vez de usar o segmento do fim em todo o trecho (que antecipava a comutação em até um passo). Fora desse modo, um segmento só deixa de ser trocado se a reta ativa reproduz a curva em 1e-12 (segmentos colineares). A descarga de um capacitor com resistência série sobre um diodo e um `NR` de dois segmentos é comparada à solução analítica por trechos (exponencial em cada segmento, com o instante de troca no vértice) em `tests/fastsim-nr-diode-discharge.test.mjs`: erro ≤ 1,5e-4 V com dt = 10 µs e ≤ 5e-6 V com dt = 1 µs (antes, 0,6357 V contra 0,28488 V com o diodo conduzindo corrente reversa de 78 mA), balanço de energia fechando em 2 % e nenhuma geração de energia nos passivos. O resultado de `output()`, `step()` e `stepEvents()` para o mesmo estado, entradas e topologia é o mesmo (`tests/fastsim-nr-association.test.mjs`: caso mínimo de dois `NR` em série com patamares, que a versão anterior resolvia com 92,8 A em vez de 100,198 A, e associações série/paralelo aleatórias de `NR` monótonos contra bisseção independente). Iterações que convergem nas primeiras 4 passadas não mudam em nada, e a curva física do módulo não é alterada. 5 de 64 circuitos de teste (2 fileiras × 3 módulos, 4 combinações de diodos, 8 irradiâncias, dois modelos) paravam com «não convergiu», mesmo com `maxSwitchIter` = 1000; agora nenhum. Vale para qualquer `NR` (`nl_resistor`, `diode_curve`) com diodos.
- **Limitações.** Módulos idênticos por componente (arranjos desiguais: componentes independentes ligados por fios), sem perdas de conversão. O IEC conduz em reverso com `Rd` (1 Ω por padrão): um módulo sombreado sem bypass absorve corrente a poucos volts negativos e a curva P-V sem bypass pode ter dois máximos locais; o De Soto (`Rsh`) não. Cargas de potência constante não existem como componente (sem teste). Com `measure = i` a corrente medida vai de `p` a `n` e sai negativa quando o módulo gera.
- **Evidências.** `tests/fastsim-pv-generator.test.mjs` (24 testes: curto-circuito, circuito aberto, tensão reversa e acima de `Voc`, séries e paralelos por `Ns`/`Np` e por fios, bypass e bloqueio, capacitor, degraus de G e T, erros, forma fechada contra bisseção) e `tests/fastsim-pv-integration.test.mjs` (quadrantes; fonte de corrente acima e abaixo de `Isc`; escuro e `G → 0`; monotonia em V para G × T; casos a), c), e), g), h), i) de corrente/tensão reversa; Ns×Np contra módulos explícitos; dados e condições diferentes; fileiras de tamanhos diferentes; cargas R de 1e-4 Ω a 1e8 Ω, RL, RC, RLC; circuito de referência 2 fileiras × 3 módulos (bypass, bloqueio, barramento com capacitor, sequência 1000→400→100→10→1→0→1000 W/m² e rampa); curva I-V/P-V com máximos locais; varredura de G (20 valores) × T (7) × Ns/Np para os dois modelos; LRU; balanço de energia e sensibilidade ao passo; boost com PWM e capacitor de entrada). As referências são a curva exata do núcleo e bisseção, não a tabela do motor.

**Carga/gerador de potência constante em CC (`cpl_dc`).** Implementação da fase CC do Item 3 de [FASTSIM-PLANO-MELHORIAS.md](FASTSIM-PLANO-MELHORIAS.md) (equações, estabilidade e decisões estão lá e na ajuda do componente). É um `NR` de tabela linear por partes (`assets/js/fastsim/cpl.js`, `cplDcCurve`) cuja inclinação pode ser **negativa** (`signed`, só para este componente): a rede o trata como os demais `NR`, com o segmento decidido pela tensão do fim do passo e o cruzamento de vértices localizado (`localizeNR` ligado quando há um `NR` `signed`), sem o atraso de um passo de uma fonte controlada.
- **Carga** (`pdir = load`): característica ímpar `i = clip(P v / max(v², Vz²), ±Imax)`, `Vz = min(Vmin, P/Imax)`. **Gerador** (`gen`): unilateral — corrente constante `Imax` até `Vtrans = P/Imax`, potência constante até `Vmax`, depois modo CV (parede de inclinação `1/Rcv`, `Rcv = 10⁻³·Vmax/Imax`; a tensão fica até 0,1 % acima de `Vmax`); com `v < 0` bloqueia (`vneg = block`) ou conduz `−Imax` (`cc`); `startup = soft` usa a característica ímpar da carga.
- **`extP`:** o pino `P` (W, qualquer sinal; o sinal inverte o sentido configurado) escolhe uma tabela de um banco (`cplDcBank`, `NR` com `bank`): a potência é quantizada em intervalos relativos de 0,1 % (erro ≤ 0,05 %) e cada intervalo usa exatamente a tabela `cplDcCurve` da potência quantizada (vértices ±Vz, Vtrans, rampa de bloqueio em ±eps e parede do CV), de modo que o controle externo reproduz a característica do modelo constante, simétrica na carga; a rede troca a tabela inteira (`setNrCurve(id, bin, {x, y})`) e relocaliza o segmento ativo pela tensão atual. Cada intervalo visitado cria uma topologia (≈ 0,7 ms); o cache de curvas é limitado a 256. **Zona morta:** referências com |P| < P_min = 1e-6·Imax·Vmax (2,4 mW para 50 A e 48 V) são zeradas, exceção ao erro de quantização de 0,05 %.
- Limites desta fase: só CC, sem modo `sink`, sem o modo de bloqueio de carga por subtensão; o CA monofásico e o trifásico virão em PRs seguintes. Testes: `tests/fastsim-cpl-dc.test.mjs` (partida analítica, modo CV, autovalores da Jacobiana contra a simulação, inversão por `P` externo).
**Carga/gerador de potência constante em CA trifásico (`cpl_ac3`).** Fase CA trifásica do Item 3 (equações, saturação e decisões em [FASTSIM-PLANO-MELHORIAS.md](FASTSIM-PLANO-MELHORIAS.md) §3.7 e §3.9). O componente é **expandido antes de compilar** (`expandCplAc`, `assets/js/fastsim/cpl-ac.js`, como os medidores de potência): dois voltímetros de linha, o bloco interno `cpl_ac3_core` e três fontes de corrente controladas (`icontrolled`) em triângulo, que produzem correntes de linha equilibradas de soma zero (três fios). O núcleo usa `clarke`, `parkAxes` e a rotação de Park de `transforms.js`. Com `angle = int` não há pino `theta`: o núcleo mede o fasor fundamental em um ciclo e um resistor por ramo (`dampingConductance`) amortece a carga fora da fundamental; a corrente desse resistor na fundamental é descontada das fontes. As tensões medidas saem nos resultados como `<id>.vab` e `<id>.vbc` (`<id>.va`, `.vb`, `.vc` em Y; `<id>.v` no monofásico).
- A corrente **responde um passo depois** da tensão, como toda fonte controlada: erro de fase ω·dt (Q com erro ≈ P·ω·dt). O ângulo `theta` é externo e obrigatório; não há PLL interna.
- Saturação **no domínio das potências** (prioridade P, Q ou FP, `Slim` e `Imax` independentes); formulação alinhada (`aligned`, padrão) ou exata (`exact`). **Limites físicos sempre valem** (qualquer erro angular, qualquer formulação): `|I| ≤ Ilim = min(Imax, 2·Slim/(3·V̂))` com V̂ = √(vd²+vq²) a magnitude real da tensão (`limitCurrent`, direção preservada); na alinhada vd ≤ 0 dá corrente nula e abaixo de `Vmin` a corrente cresce linearmente com vd. Limites desta fase: sem modo de tensão constante no CA, sem saída `mode`; Testes: `tests/fastsim-cpl-ac3.test.mjs` e a varredura angular de −180° a +180° em `tests/fastsim-cpl-ac-sweep.test.mjs`.


**Carga/gerador de potência constante em CA monofásico (`cpl_ac1`).** Mesma expansão (`expandCplAc`): um voltímetro entre `a` e `an`, o bloco interno `cpl_ac1_core` e uma fonte de corrente controlada. Com `v(t) = V̂·cosθ` e a convenção de Park do FastSim (eixo d em θ, q adiantado de 90°), o componente mantém a potência ativa **média** P e a reativa Q pelas componentes `Id* = 2P/V̂` e `Iq* = −2Q/V̂`, constantes em regime (amplitude constante, ângulo sincronizado): `i = Id*·cosθ − Iq*·senθ`. A implementação escreve `i = Ip·cosθ + Iq·senθ` com `Ip = Id*` e `Iq = −Iq*` (o multiplicador do seno tem sinal oposto ao Iq de Park; as duas escritas são equivalentes). Não há transformada de Park artificial nem fase fictícia. `θ` é externo e obrigatório.
- **Potência instantânea × média.** `p(t) = v·i = P + P·cos2θ + Q·sen2θ`: oscilação natural de 2f (120 Hz em 60 Hz, 100 Hz em 50 Hz) em torno da média P, de amplitude `S = √(P²+Q²)`, com `p_max = P + S` e `p_min = P − S`. Existe mesmo com FP unitário (p oscila entre 0 e 2P) e, com Q ≠ 0, p fica negativa em parte do ciclo mesmo com P > 0. **Não é eliminada**: o que se controla é a potência média e a reativa. No trifásico equilibrado de sequência positiva as oscilações das três fases se cancelam na soma (a potência trifásica é constante). Com erro de sincronismo δ: `P_real = P·cosδ − Q·senδ`, `Q_real = Q·cosδ + P·senδ`.
- **Subtensão (regularização contínua, comum ao trifásico: `regulatedPowers`).** `V̂ef = max(V̂, Vmin)`; as potências pedidas caem com `(V̂/V̂ef)²`, o que dá `Ip = 2P·V̂/V̂ef²`: linear abaixo de `Vmin`, **nula com V̂ = 0**, contínua em `Vmin` e sem 0/0 com `Vmin = 0` (aí a corrente satura em `Imax` para qualquer V̂ > 0). Só a amplitude nula zera a corrente; a passagem instantânea da senoide por zero não a desliga. A saturação usa a MESMA amplitude que gera a corrente (`Smax = min(Slim, V̂·Imax/2)`; trifásico `1,5·V·Imax`) e, no fim, `limitCurrent` impõe `|I| ≤ min(Imax, 2·Slim/(n·V̂))`.
- **Potências pedidas, limitadas e realizadas.** `Preq/Qreq` (referências), `P/Q` (depois da regularização e da saturação) e as realizadas em regime: `cplAc1Realized` (com erro angular e amplitude real) e `Pr/Qr` do trifásico (das correntes finais e da tensão medida). Sem erro angular as realizadas coincidem com as limitadas.
- **Amplitude V̂** (`ampsrc`): `internal` (padrão) = `V̂ = (2/W)·√((∫v·cosθ dt)² + (∫v·senθ dt)²)` na janela `W = 1/(2f)` de meio ciclo (classe `AmpWindow`), insensível ao erro angular. **A duração física da janela independe de `dt`**: guarda-se a integral acumulada em instantes de fronteira espaçados de W/64 (memória fixa de 512 pontos, nunca proporcional a 1/dt; custo O(1) por amostra, também com f variando; a versão anterior guardava N = W/dt amostras com teto de 2²⁰ e errava com dt < 8 ns); se `dt > W/4` o componente acusa erro explícito, e a mesma condição (`dt ≤ 1/(8·f_efetiva)`) é verificada dinamicamente para a frequência do pino `f`: se o passo não a resolve, a janela mantém a nominal e há aviso (uma vez); após mudança abrupta de f que deixe a janela maior que o histórico guardado, também há aviso (amplitude provisória). **A corrente é zero até a janela encher** (≈ 8,3 ms a 60 Hz). `ext` = pino `amp` (saída `amp` da PLL); `nominal` = `Vnom` (deixa de ser potência constante).
- **Frequência:** `f` nominal (60 Hz) dimensiona a janela; com `extF` o pino `f` dá a frequência efetiva, usada se estiver entre 0,2 e 5 vezes a nominal (senão vale a nominal). `θ` continua obrigatório e independente.
- Sem modo de tensão constante no CA, sem saídas `mode`/`lim`. Testes: `tests/fastsim-cpl-ac1.test.mjs` (núcleo analítico da potência instantânea em 50 e 60 Hz, subtensão, estimador, simulação completa) e `tests/fastsim-cpl-ac-sweep.test.mjs`.

**PMSM (`pmsm`).** Coordenadas de fase, fluxo dos ímãs `λ` senoidal, `φ = [0, 2π/3, −2π/3]`, `ωe = p ω_m`, Park invariante em amplitude como `abc2dq` (eixo d no fluxo do ímã):
`id = (2/3) Σ i_k cos(θe − φ_k)`, `iq = −(2/3) Σ i_k sen(θe − φ_k)`. `θe` é **estado**: integrado a cada passo elétrico com a velocidade mecânica vigente
(`θe ← θe + p ω_m dt`, em [0, 2π)), inicial `theta0` (graus); a saída de sinal opcional `theta` (e o registro `<id>.theta`) entrega `θe` em rad. Registra também
`<id>.w` e `<id>.Te`.
- **Polos lisos (`Ld = Lq = Ls`).** `v_k = Rs i_k + Ls di_k/dt + e_k`, `e_k = −λ ωe sen(θe − φ_k)`, `Te = 1,5 p λ iq`: a indutância de fase é constante, sem transformação para a rede.
- **Saliência (`Ld ≠ Lq`, parâmetros `Ld`, `Lq`; 0/omitido = `Ls`).** Equações dq: `ψd = Ld id + λ`, `ψq = Lq iq`, `vd = Rs id + dψd/dt − ωe ψq`, `vq = Rs iq + dψq/dt + ωe ψd`,
  `Te = 1,5 p [λ iq + (Ld − Lq) id iq]` (torque de relutância). Em αβ (`ψ = ψα + jψβ`): `ψ = L0 i + ΔL e^{j2θe} i* + λ e^{jθe}`, `L0 = (Ld + Lq)/2`, `ΔL = (Ld − Lq)/2`. **Método
  ("tensão atrás da indutância média"):** a rede usa `L0` por fase (matriz de indutâncias constante, cache de topologias inalterado) e o termo de saliência entra como **fonte de tensão**
  `e_sal = dψ_sal/dt = ΔL e^{j2θe} [ j 2ωe i* + di*/dt ]`. O motor acha a fem média do passo pela lei de Faraday, `h ē = ψ_res(θ₁, i₁) − ψ_res(θ₀, i₀)`, com `ψ_res` = a parte do fluxo que a rede
  não representa, `i₁` = corrente do **fim** do passo (afim em `ē`, resolvida junto) e `θ₁ = θe + ωe h`; o torque usa o `θe` do fim do passo. É o mesmo método da máquina de campo externo, abaixo. Alternativa descartada: recalcular a matriz 3×3 por faixa de ângulo (a chave de topologia ganharia o ângulo: topologias demais).
  **Estabilidade.** Não há limite de passo ligado a `Rs` e `ωe`. Até 2026-12 a fem vinha das derivadas do passo anterior, com o limite `h < Rs/(2 L0 ωe² r²)`, `r = ΔL/L0`, e divergência com capacitância nos
  terminais (linha π, cabo); `tests/fastsim-phase2.test.mjs` confere a solução em 5× aquele limite. Resta uma faixa: a fem é constante no passo, e uma ressonância da rede com cerca de meio ciclo por passo
  (`ω h ≈ π`, largura proporcional a `r`) troca de sinal junto com ela e cresce. No início o motor calcula os modos de um passo com o rotor parado em 12 ângulos e as
  chaves na posição inicial (redes com até 150 estados). Avisa, pedindo outro `dt`, se um modo que alterna de sinal tem módulo acima de 1, ou se fica a menos de `2 ωe h` do meio ciclo por passo, pois o giro do
  rotor alarga a faixa em cerca de `ωe h`. Numa margem estreita em volta da faixa há aviso sem divergência. Vale também para a máquina de campo externo. Precisão em regime (fonte trifásica,
  velocidade fixa, `ωe dt` até 0,06): torque `Te` e correntes `id`, `iq` dentro de 0,1 % da solução dq algébrica, para `Ld < Lq` e `Ld > Lq`. Hipóteses: indutâncias constantes (sem saturação nem
  saturação cruzada), sem harmônicas de espaço, sem amortecimento.
- **Máquina síncrona de campo externo (`wfsm`; a "Máquina síncrona" tem duas excitações no seletor por ícone: ímãs permanentes `pmsm` e campo externo `wfsm`).** Mesmo estator e as
  mesmas convenções (motor, eixo d no fluxo do campo, `θe` de estado), mais um enrolamento de campo no eixo d, com pinos `f`/`fn` (acessíveis por cima), resistência `Rf`, indutância `Lf` e
  indutância mútua `Maf` (pico por fase). Os cinco primeiros pinos são os do `pmsm` (a conversão mantém os fios). Fluxos: `λ_ef = λ + Maf if` (`λ` = ímãs, opcional, 0 = nenhum),
  `ψf = Lf if + 1,5 Maf id`; fem do estator `e_k = −λ_ef ωe sen(θe − φ_k) + Maf (dif/dt) cos(θe − φ_k)`; tensão induzida no campo `ef = 1,5 Maf did/dt` (somada a `Rf if + Lf dif/dt`);
  torque `Te = 1,5 p [(λ + Maf if) iq + (Ld − Lq) id iq]`. **Condição
  das indutâncias:** `κ² = 1,5 Maf²/(Ld Lf) < 1` (validado na criação; `Lf` precisa exceder o campo refletido no estator). Padrões: `Ls = 5 mH`, `Lf = 3 H`, `Rf = 20 Ω`, `Maf = 80 mH` (κ² = 0,64; com `if = 1,25 A`, ou seja `Vf = 25 V`, `Maf·if = 0,1 Wb`, o `λ` padrão do `pmsm`). As fem da máquina com campo externo saem da lei de Faraday com as correntes do fim do passo (`linkage`, `coupledEmf`), sem derivada atrasada: não há limite de passo em polos salientes (`Lq < 1,5 Maf²/Lf`) nem com cabo ou linha π nos terminais. O padrão anterior, `Maf = 0,2 H`, dava κ² = 4 e a máquina com os valores padrão não simulava. Hipóteses: sem enrolamentos amortecedores, sem
  saturação nem saturação cruzada, `Ld`, `Lq` constantes. Validação (`tests/fastsim-wfsm.test.mjs`): fem em vazio `Maf if ωe` e 60 Hz,
  balanço `Te ωm` = potência no estator, equivalência com o `pmsm` de `λ = Maf if`, degrau de campo com o estator em carga contra uma integração RK4 independente das equações dq (erro de `if`
  < 3 %, de `id` < 5 %), e recusa de `κ² ≥ 1`.
- **Perdas no ferro (`Rc` > 0, opcional).** Resistência `Rc` por fase em paralelo com o ramo (`L0` + fem), isto é, entre o nó após `Rs` e a estrela ("tensão do entreferro" `e = v − Rs i_s`);
  `i_s = i_m + e/Rc`; fluxo, torque e `e_sal` usam a corrente `i_m` do ramo da máquina, os sinais de corrente do terminal usam `i_s` (a de `Rs`). Registra `<id>.Pfe = Σ_fases v_G²/Rc` (W, instantânea;
  em regime dq `Pfe = 1,5 (ed² + eq²)/Rc`). Balanço: `P_terminal = Rs Σ i_s² + Pfe + Te ω_m + dW/dt`. `Rc` constante (sem dependência da frequência ou do fluxo).
Estrela isolada com `rpar`; sem saturação, harmônicas de fem nem amortecimento. A fem usa a velocidade da rede mecânica (atualizada a cada `mechDecimation`), com o atraso de um passo do item 1.
O ângulo do ponto médio da fem do ímã e o torque com `θe` do fim do passo são refinamentos da fase 2 (com `Ld = Lq` e `Rc = 0` as equações são as mesmas; o erro de fase de ~`ωe dt/2` do modelo anterior desaparece).

**Motor de indução (αβ, Clarke invariante em amplitude).** `Lss = Ls+Lm`, `Lrr = Lr+Lm`, `σ = 1 − Lm²/(Lss Lrr)`.
Por fase: `v = R_eq i + L_eq di/dt + e`, `R_eq = Rs + (Lm/Lrr)² Rr`, `L_eq = σ Lss`,
`e = (Lm/Lrr)(−Rr/Lrr + j we) ψr`, `we = p ω_m`; `dψr/dt = −(Rr/Lrr) ψr + j we ψr + (Lm Rr/Lrr) i_s`
(integrado exatamente por passo com `i_s`, `we` constantes); `Te = 1,5 p (Lm/Lrr)(ψα iβ − ψβ iα)`.
Estrela isolada: os indutores levam `rpar` (padrão 1e6 Ω) para fixar a soma das correntes; sequência zero ignorada.
Linear, sem saturação; `e` e `ψr` com atraso de um passo em relação à rede.
**Perdas no ferro (`Rc` > 0, opcional).** Forma "L" padrão do circuito equivalente: `Rc` em paralelo com o ramo de magnetização, isto é, com a tensão do entreferro `e_g` (a que alimenta `Lm` e o
rotor). Por fase, na rede: terminal → `Rs` → `Ls` (dispersão do estator) → nó G; de G à estrela, `Rc` em paralelo com o ramo da máquina "pura" (`Rs = 0`, `Ls = 0`), de equivalente
`R' = (Lm/Lrr)² Rr`, `L' = Lm Lr/Lrr` (`σ Lss` com `Ls = 0`) e a mesma fonte `e`. A corrente do ramo `i_m` (não a do terminal) alimenta `ψr` e o torque (as equações do fluxo não mudam de forma); os sinais `<id>.ia…` são a
corrente do terminal (através de `Ls`). `Pfe = Σ_fases v_G²/Rc` (`<id>.Pfe`, W). Em regime senoidal o circuito é exatamente `Z = Rs + jXls + [Rc ∥ jXm ∥ (Rr/s + jXlr)]`; verificado em `tests/fastsim-phase2.test.mjs`
contra a solução fasorial (corrente de pico, `Pfe` e torque `Te = p·3 I2² Rr/(s ωs)`) dentro de 2 % (observado: < 0,3 %), e o balanço `P_ent − Rs Σ i² − Pfe = Te ωs/p` dentro de 1 %. Com `Rc = 0` ou omitido a rede e os
resultados são idênticos aos anteriores. Hipótese: `Rc` constante (sem dependência da frequência/fluxo, que exigiria um modelo de perdas por histerese e correntes parasitas); sem saturação. Nota de interface:
`Rc` ainda não aparece no inspetor do editor para o `induction_motor` (acrescentá-lo ao descritor muda o JSON gerado do exemplo `inverter-motor`, que deve ser regenerado junto).


## 9. Motor, plano, engine e runner (implementados)

**Eventos de fontes, PWM e relógios (`simulation.switchingEvents`, padrão `false`).** A opção no relógio funciona mesmo sem chave.
`vsine` e `vsine3` informam `startTime`. Para entradas controladas, o motor rastreia `step`, `sine` e `ramp`
por `gain`, `sum`, `product`, `saturation`, `mux` e `demux`. As outras entradas desses caminhos mantêm o valor da grade.
Em cada trecho elétrico de duração h, o estado avança com a entrada no ponto médio e a topologia e as perdas usam
o limite direito do início e o esquerdo do fim. O sensor registra o limite direito. Os cortes de fonte coincidentes
contam uma vez em `stats.sourceEvents`. `stats.events` inclui esses cortes e os eventos de comando.
No acoplamento preditivo, entradas mecânicas e térmicas rastreáveis recebem a soma dos valores nos pontos médios
ponderada por h/dt, acumulada até o relógio de cada rede. As amostras de controle, scripts e registros mantêm seus instantes.
Uma borda de degrau ligada à chave usa a grade de comutação. Comparadores e PWM recebem ambos os lados de um salto
para evitar interpolá-lo como uma rampa.

**Comutação.** Blocos com `events(state, samples, c, emit)` (`pwm`, `compare`)
calculam, em cada passo, os instantes de cruzamento por interpolação linear de `m − c` entre amostras: a do início do passo (valores reais) e
as de **avaliação antecipada** em `t+τ` dos blocos marcados `pure` (sem estado: `constant, step, sine, ramp, carrier, gain, sum, product,
saturation, quantizer, mux, demux, not, compare, datatype...`) que alimentam esses blocos; entradas vindas de blocos com estado e dinâmica contínua (`integrator`, `tf`) são **extrapoladas linearmente** no passo (ver abaixo); as de blocos amostrados
(scripts, `dtf`, `zoh`), `rate_limiter`/`relay`/`backlash` e sensores são **mantidas constantes** (ZOH: a saída é de fato constante entre amostras, ou não tem derivada confiável). A portadora triangular informa suas quebras de inclinação
(`breaks`), de modo que o cruzamento é exato também no passo que contém um pico/vale.

**Tempo morto e tempo vivo.** Em Lógica e PWM, use o bloco `deadtime` após o comando do braço ou configure o próprio `pwm`. Os dois usam a mesma lista. A escolha depende da fonte de entrada do braço.

| Modo | Ação na troca de comando | Durante o intervalo |
|---|---|---|
| Tempo morto — Fonte de tensão (`dead`, padrão) | Desliga imediatamente e atrasa a ligação | `g = gn = 0` |
| Tempo vivo — Fonte de corrente (`overlap`) | Liga imediatamente e atrasa o desligamento | `g = gn = 1` |

O campo **Tempo** aceita um escalar ou expressão em segundos, finito e não negativo. Zero gera comandos complementares ideais. A inicialização assume o comando presente já estabelecido. Uma inversão antes do vencimento cancela a borda pendente e reinicia a contagem. Em caso de empate, a nova borda tem prioridade. A forma de onda no símbolo de `deadtime` mostra a separação ou sobreposição dos pulsos. O modo não verifica a topologia do circuito.

Com eventos habilitados, o intervalo começa no cruzamento localizado e pode terminar em outro passo. A rede aplica a resolução de eventos configurada. Sem eventos, as saídas mudam na grade da simulação. O motor segue o sinal de porta de cada chave até o `pwm`/`compare` que o produz
(através de `not`, `logic`, `latch`, `deadtime`, `mux`, `demux`, `datatype`); num `logic`, os eventos das entradas são aplicados em ordem e só as mudanças da saída comutam a chave, e uma entrada sem origem rastreável vale o que tinha no início do passo. O atraso `tdOn`/`tdOff` da chave continua contado em passos. No salto do dente de serra (`duty` 0 ou 1) a portadora é amostrada dos dois lados. Chaves sem origem rastreável comutam na grade. Em seguida chama `stepEvents`. **Perdas** (modo
de eventos): a condução do IGBT/diodo é integrada por sub-intervalo (regra do trapézio entre início e fim do trecho, em vez do valor de fim
de passo × dt do modo normal) e as energias `Eon/Eoff/Err` são contadas **uma vez** na transição de porta, com a tensão/corrente dos
trechos vizinhos. Estatísticas extras: `stats.switchingEvents`, `stats.events`, `stats.diodeSplits`.

**Modulante vinda de blocos com estado (extrapolação linear).** Para cada sinal `x` produzido por um bloco com `extrap` (`integrator`, `tf`) que alimenta a cadeia de `pwm`/`compare`, o motor guarda a amostra
anterior `x_{k−1}` e avalia a cadeia em `t_k + τ` com `x(t_k + τ) ≈ x_k + (x_k − x_{k−1}) τ/dt` (o cruzamento é então por interpolação linear entre essas amostras antecipadas, exato para modulante em rampa:
um integrador de entrada constante). Sem ela (ZOH) o instante de cruzamento sofria um atraso médio de `ẋ·dt/2` em duty, por exemplo `K dt/2` para `x = K t`. Limitações: o erro é `O(ẍ dt²)` para modulantes curvas; o primeiro passo
não extrapola; saturações/limites do integrador dentro do passo não são previstos; sinais de blocos amostrados não são extrapolados (a extrapolação projetaria o salto da amostra anterior).

**Localização de eventos de diodos.** Ative *Eventos de fontes, PWM e relógios* para usar o seletor. O modelo JSON e o texto EVLM guardam `simulation.diodeLocalization`. Com `switchingEvents=false`, a escolha fica salva e o modo efetivo é `off`. Consulte `stats.diodeLocalization` para ver o modo efetivo.

| Opção | Valor | Comportamento |
|---|---|---|
| Desativada | `off` | Verifica consistência nas fronteiras dos trechos, inclusive cortes de fontes, PWM e relógios. |
| Rápida | `fast` | Padrão também para modelos antigos. Interpola uma vez. Sem amostrador usa múltiplos de `max(1,floor(nq/64))` unidades de dt/nq. Com amostrador usa o próximo múltiplo de dt/nq. |
| Precisa (experimental) | `precise` | Refina o primeiro cruzamento detectado com secante e bisseção, sem arredondá-lo à grade do PWM. Pode elevar o custo de simulação. |

O modo preciso procura a corrente direta cruzando a corrente de manutenção (zero para diodos) ou a tensão direta superando Vf, respeitando o comando do tiristor. Mantém a topologia anterior e reavalia o estado desde o início do trecho. Usa ZOH no ponto médio para fontes amostradas e solução analítica com expm1 nos trechos fracionários de um estado. A cada quatro tentativas usa bisseção. Exige intervalo de até 1e-13 s e resíduo do lado de saída de até 1e-12 A ou 1e-9 V. Esses limites locais não garantem o erro global da trajetória ou da tensão após a troca. O limite de 80 tentativas por busca continua gerando erro quando esgotado. Eventos com intervalos sobrepostos no primeiro instante são aplicados juntos antes de resolver a consistência algébrica. O stepper usa `locateDiodes` e, para refinar, `preciseDiodes`.

Se o intervalo já satisfaz a tolerância temporal, mas não há outro ponto representável entre os extremos e o resíduo de saída ainda excede o limite, o modo preciso pode refazer a propagação em trechos menores. O simulador restaura os estados discretos e contadores da tentativa rejeitada. Seja a o tempo até o extremo de entrada do intervalo, medido desde o início do trecho. O novo trecho de tentativa dura `max(a/2, a − tolerância temporal)`. Assim a busca recomeça perto do cruzamento mesmo quando a duração é menor que a unidade da grade PWM. Todos os detectores continuam ativos. O corte não força a comutação.

Essa recuperação exige dinâmica, subdivisão habilitada e avanço representável tanto do tempo local quanto do restante do intervalo. Compartilha o limite de oito cortes por intervalo entre comandos com a recuperação de convergência. O contador `recoverySplits` inclui esses cortes. Sem espaço ou orçamento para subdividir, a falha permanece explícita. Apenas trechos aceitos entram na integração de perdas. Quando a duração positiva é tão pequena que somá-la ao tempo absoluto não muda sua representação, a análise por período integra os momentos com a duração local, sem deslocar a fronteira da janela. Consulte o [ensaio do DAB e as regressões do FOC](../scripts/validation/fastsim-dab-recovery/README.md).

Os dois modos de localização dependem da condição nos extremos. Dois cruzamentos internos que retornam ao mesmo lado podem escapar. Confira a convergência reduzindo dt. O refinamento não muda as fugas nem a resolução configurada para o PWM. Veja o [estudo V2](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/40bff8d894e52c4227a024c2e9e99c4e0edc46b4/scripts/validation/fastsim-diode-refinement/V2.md).

**Sugestão e escolha automática de decimação multitaxa (`simulation.autoDecimation`, padrão `false`).** Ao iniciar a simulação o motor calcula, para cada rede
(`network.timeConstants(sw)`, que usa `eigvals` de `assets/js/core/eigen.js` sobre `A` da topologia inicial; mecânica e térmica têm topologia única; a elétrica usa os
estados iniciais das chaves e diodos desligados), `τmin = 1/max|λ|` (dinâmica mais rápida, inclui oscilações) e `τmax = 1/min|Re λ|` (autovalores não nulos, `|Re λ| > 1e-9 max|λ|`),
e registra via `onLog`, por exemplo, `mechanical: τmin=0.1 s, τmax=0.1 s, suggested decimation ≤ 50 (current 10)` (idem `thermal:`; `electrical:` informa `τmin`, `τmax` e `dt/τmin`).
A decimação sugerida é o maior inteiro `N` com `dt·N ≤ τmin/20` (mínimo 1, teto 10000; sem estados: 10000). Com `autoDecimation: true`, `mechDecimation` e `thermalDecimation`
passam a ser esses valores (os campos do modelo são ignorados), e `stats.mechDecimation`/`stats.thermalDecimation` informam o valor efetivamente usado. Limitações:
só a topologia inicial é analisada (conversores com mudança grande de dinâmica entre estados podem exigir outro `N`); o critério `τmin/20` controla o erro da
discretização do acoplamento por um passo de atraso (item 1), não a precisão de transitórios mais rápidos que `τmin` da própria rede (que é exata, ZOH).

**`netlist` (alternativa a `diagram`).** `{components:[{id:'R1', type:'resistor', params:{R:'1e3'}, ports:{p:'n1', n:'0'}}]}`. Tipos canônicos da
seção 4 (`sum` com `signs`, `product`/`mux`/`demux` com `n`, `script` com `nin`/`nout`, `port` com `portKind: 'e'|'m'|'th'|'in'|'out'`); os nomes antigos do editor
(`sum3`, `mux4`, `script6`...) ainda valem em netlists e arquivos antigos (são *aliases* do pacote: viram o tipo base com `n`/`nin`/`nout`). Portas de mesma rede compartilham o nome; redes `'0'`/`'gnd'` são a referência de qualquer domínio (além de
`ground`/`mech_ground`/`thermal_ground`). Redes de sinal têm exatamente uma saída (porta `out`) e qualquer número de entradas. Parâmetros são
número ou texto (literal/expressão). O `diagram` do editor é enviado **sem normalizar** (o ModelCore calcula as redes com `computeNets`; `fromJSON` já migra os nomes antigos).
Submodelos: `submodels:{tipo: modelo}`; o pai usa `type: '<tipo>'` (netlist) ou `sub.<tipo>` (diagrama), liga as portas pelo `name` dos `port` do filho e sobrescreve `parameters` do filho em `params`.
Filhos viram `pai/filho`; cada instância tem escopo de init próprio e `states` `pai__nome` (seção 3).

**Blocos** (`blocks.js`): `BLOCKS[tipo] = {feedthrough(params), widths(params, inW, ctx), init(params, ctx), output(state, ins, outs, c), update(state, ins, c), sampleTime(params)}`
com `c = {t, k, dt, dry}`. `output` roda uma vez por passo; `update` depois de todas as saídas e antes do passo das redes. Sensores devolvem o valor do
fim do passo anterior da sua rede. Blocos amostrados (`dtf`, `zoh`, `delay`, `script` com `Ts>0`) agem em `offset + n·Ts` e seguram a saída. `dq` tem largura 2.
`scriptHost.call(fn, args, nout, {caller})`: `args = [u1..un, (t), (S), ...extra]` (escalar como número, vetor como `Float64Array`), `nout` = saídas (+1 com `state`: o último é o novo `S`); `caller = scriptHost.bind()` é o contexto próprio do bloco (sem ele, um contexto compartilhado; `scriptHost.arity(fn)` = aridade declarada);
a largura das saídas é descoberta por uma chamada inicial com entradas nulas.

**Dimensões de `ss`/`dss`.** `n` = linhas de `A` (quadrada); `B` n×m com `m` = largura da entrada; `C` p×n com `p` = largura da saída. Escalar é sempre 1×1 (não há expansão de `A`, `B`, `C`: ambígua); `D` escalar `0` ou vazio vale zeros(p×m), `D` escalar não nulo só com p = m = 1; `x0` escalar é replicado nos n estados (padrão: zeros). Incompatibilidades são erros de compilação.

**Blocos complexos (`tf`, `dtf`, `integrator`, `saturation`).** `tf`/`dtf`: coeficientes reais ⇒ `H(a + jb) = H(a) + jH(b)`; `re` e `im` são dois canais reais independentes do mesmo filtro (largura `2w`, mesma matriz `Ad`),
logo o resultado é idêntico a dois filtros reais em paralelo (a resposta em regime a `e^{jωt}` é `H(jω)e^{jωt}` para `H` de coeficientes reais). `integrator`: `x_{k+1} = x_k + dt u_k` em `re` e `im`; `x0` real vale como parte real. `saturation` e os limites do
`integrator` atuam sobre o **módulo**: `|y| = min(max(|u|, lower), upper)` com o ângulo preservado, `y = u·(upper/|u|)` se `|u| > upper`, `y = u·(lower/|u|)` se `0 < |u| < lower` (e `lower + 0j` se `u = 0` com `lower > 0`); `lower ≤ 0` não limita
por baixo (o limite real `lower < upper` continua exigido). `x0` complexo e coeficientes complexos de `tf`/`dtf` não são suportados (parâmetros reais).

**Sinais e nomes.** Sensores (`voltmeter`, `ammeter`, `speed_sensor`, `torque_sensor`, `temp_sensor`) são registrados sob **um só nome**: o `name` dado ao medidor (voltímetro `name`/`signs`, amperímetro `arrow`/`hall` com nome) ou, sem nome, o `<id>` (`VM1`). Não existe mais o apelido `<id>.<porta>` (`VM1.v`);
motor/`dc_machine`/`pmsm`: `<id>.w` e `<id>.Te` (`pmsm`: também `<id>.theta`); IGBT/MOSFET/diodo com térmica: `<id>.Ploss` e `<id>.Tj` só com as opções `measureP` / `measureTj`; blocos `probe`: o `name`. No `post`, pontos e símbolos viram `_`
(`Q1.Tj` -> `Q1_Tj`), vetores de largura w viram matriz n×w, e `t` é o vetor de tempos. Um sinal discreto `x` chega só com as amostras e `x_t` traz os seus instantes (ver "Tempo discreto e múltiplas taxas"). `runModel` devolve `figures` como mensagens `{type:'fig', ops, current}` da página.
Convenções: `ammeter` p->n é fonte de tensão nula (corrente positiva de p a n); `torque_source`/`idc` injetam no nó `n`; fontes de tempo são avaliadas em `t+dt/2`.

**IGBT e térmico.** Condução (`igbtConductionLoss`) com a corrente do fim do passo; comutação: `Eon` quando a porta liga e `i>0` (tensão = bloqueada antes), `Eoff` quando desliga com `i>0`
antes (tensão após), `Err` quando o diodo (i<0) deixa de conduzir; escala `E·(|v|/Vref)(|i|/Iref)`. A energia é acumulada e injetada na rede térmica como potência média
sobre `thermalDecimation·dt` (fonte de corrente no nó de junção). A porta `j` é a base/caixa: se ligada, cria-se o nó de junção com `Rth_jc` até `j` (e `Cth_j` opcional, padrão ausente = só resistor; `Tj0` inicial) e o sinal `Tj`;
sem `j`, as perdas são calculadas mas não há `Tj`. Cada domínio precisa de referência (nó `0`); sem ela, `compileModel` falha.

**APIs.** `flattenModel(model, library?)`, `validateModel(model)` -> `{ok, errors, warnings, flat}`, `compileModel(flat, {params:{id:{param:valor}}, states:{nome:valor}}, {scriptHost})` -> plano,
`simulate(plano, {scriptHost, onProgress, signal, onLog})` -> `{t, signals, times, rates, stats:{mechDecimation, thermalDecimation, steps, wallMs, topologies, cacheHits, cacheMisses, scriptCalls}}`,
`runModel(model, params, {loader, onProgress, onLog, signal})` (async; init -> funções -> simulação -> post -> `checks`). Com `model.checks` (a seção `checks` de um `.evlm`, docs/evlm/README.md), o resultado traz `checks`: `[{name, type, passed, measured, limit, reason?}]`, do avaliador `assets/js/evlm/checks.js`; não rodam no modo contínuo nem nas varreduras. Limitações: complexo só nos blocos listados na seção 3 (sensores e redes físicas não têm complexo); `functions` não enxerga o workspace do `init`
(passe ganhos pelo vetor de estado `states`); acoplamento entre domínios com atraso de um passo.

### Domínio contínuo, discretizado e discreto (`tf`, `ss`, `integrator`)

No editor, `tf`, `ss` e `integrator` são **um bloco cada**, na categoria **Sistemas Lineares** (junto com `gain`, `sum` e `filter`), e o parâmetro `domain` tem três valores: `continuous` (padrão), `discretized` (contínuo discretizado) e `discrete`. Arquivos antigos, que só conhecem `continuous` e `discrete`, abrem sem mudança.

| `domain` | o que se digita | tipo no motor |
|---|---|---|
| `continuous` | o modelo em `s` | `tf`, `ss`, `integrator` (exatos com o `dt` da simulação) |
| `discretized` | o modelo **contínuo** + `Ts` (+ `offset`) + método `dmethod` | `dtf`, `dss`, `dintegrator` com `dmethod` |
| `discrete` | o modelo já em `z` + `Ts` (+ `offset`) | `dtf`, `dss`, `dintegrator` sem `dmethod` |

`Ts` é número ou expressão (`1/fs`, `Ts0/10`), como nos demais blocos discretos; `fs` e `ωs` aparecem só no inspetor. **Métodos de discretização de TF e SS** (`dmethod`; padrão `tustin`): são os oferecidos no editor e usam os do EEVL Scripts, executados por `c2dModel` de `assets/js/core/discretization.js` (nenhum código novo de conversão): `tustin` (alias `bilinear`, não listado), `zoh` (exato com retentor de ordem zero), `euler` (progressivo, didático), `prewarp` (Tustin com compensação na frequência `wc`, rad/s, 0 < `wc` < π/`Ts`; campo `wc` só aparece com `prewarp`) e `matched` (zeros e polos casados; SISO e próprio). A conversão é feita ao compilar o modelo; erros do `c2dModel` (sistema impróprio, `I − A·Ts/2` singular, `wc` fora da faixa) viram erro de modelo. Em `ss` discretizado a realização discreta é a do `c2dModel`; `x0` é o estado **dessa** realização (igual ao contínuo em `zoh`/`euler`; em Tustin/prewarp o estado difere por uma transformação linear). Trocar o domínio de um bloco já posto **não** converte os campos.

O integrador em todos os domínios tem ganho integral escalar `ki` (padrão 1). No contínuo, `G(s) = ki/s` e `x' = ki·u`; no contínuo discretizado, `ki` multiplica os coeficientes da conversão. No discreto, `ki` multiplica os incrementos do acumulador, sem fator `Ts`. O inspetor apresenta `Ti = 1/ki` em segundos nos domínios contínuo e discretizado (`ki = 0`: infinito), e a função de transferência simbólica para o domínio e a regra escolhidos, válida sem limites/comandos ativos e com estado inicial nulo.

**Integrador discretizado/discreto (`dintegrator`).** Forma geral `H(z) = (b0·z + b1)/(z − 1)`, isto é `y[k] = w[k] + b0·u[k]`, `w[k+1] = y[k] + b1·u[k]`, nos instantes `offset + n·Ts`, com `w[0] = x0` (portanto `y[0] = x0 + b0·u[0]`; só com `b0 = 0` a saída inicial é `x0`). Discretizado: o editor oferece três métodos, com coeficientes de `c2dModel` aplicado a `1/s`: `impulse` usa a amostra atual `u[k]` (`b0 = Ts`, `b1 = 0`); `tustin` usa as amostras atual `u[k]` e passada `u[k−1]` (`b0 = b1 = Ts/2`); `zoh` usa a amostra passada `u[k−1]` (`b0 = 0`, `b1 = Ts`). Discreto (`imethod`): `forward` (acumula amostra passada, `1/(z − 1)`, `b0 = 0`, `b1 = 1`, padrão), `backward` (amostra atual, `1/(1 − z⁻¹)`, `b0 = 1`, `b1 = 0`) e `trapezoidal` (média de atual e passada, `b0 = b1 = 1/2`). Estas regras acumulam sem fator `Ts`; o período controla apenas os instantes de atualização. Os limites `lower`/`upper` saturam `y` e o estado parte da saída saturada (`w⁺ = y_sat + b1·u`), o anti-windup por saturação. Sem sinais complexos. Só tem passagem direta (`b0 ≠ 0`) pela entrada `u`.

### Função de transferência: layouts polinomial, série (zpk) e paralela

O bloco `tf` tem o parâmetro `form`: `polynomial` (padrão; `num`, `den`), `zpk` (série: `z`, `p`, `k`) e `parallel` (`r`, `p`, `d`). Vale nos três domínios (contínuo, discretizado, discreto). Arquivos antigos, sem `form`, são polinomiais.

- **Sem polinômios.** `zpk` e `parallel` **não** são convertidos para `num`/`den` (expandir `∏(s − pᵢ)` perde precisão com o grau e com polos agrupados). O motor monta **seções de 1ª e 2ª ordem** (`assets/js/core/tf-sections.js`), cada uma com realização controlável de coeficientes bem condicionados, e as combina num único espaço de estados: **cascata** no zpk (cada zero vai para a seção do polo mais próximo; ganho `k` na saída) e **soma** na paralela (mais o termo direto `d`). Esse espaço de estados passa pelo mesmo caminho de `ss`/`dss` (ZOH exato com o `dt`, ou `Ts` com `dmethod`); por isso o discretizado não gera polinômios (exceto `matched`, que é recusado nesses layouts por exigir polinômios).
- **Raízes e resíduos complexos, como saem do Scripts.** `z`, `p` e `r` aceitam vetores reais ou complexos na sintaxe do Scripts, por exemplo `[-5 -1+2j -1-2j]`, `roots([1 2 5])` ou o vetor colado de `roots`, `residue`, `tf2zpk`. Os complexos têm de vir **em pares conjugados** (qualquer ordem); cada par vira uma seção de 2ª ordem. Tolerância relativa de 1e-8: o par é aceito em silêncio (uma parte imaginária ≤ 1e-8 vira raiz real). Entre 1e-8 e 1e-3 (dados colados com poucos dígitos) o par é aceito, **simetrizado, com aviso** no registro da simulação. Acima disso, ou raiz sem conjugada, polo real com resíduo complexo, ou resíduos de um par que não são conjugados, o sistema não é real e dá **erro** com mensagem clara. Na paralela `r` tem um resíduo por polo, na mesma ordem de `p`. Em `z`, `p`, `r` escreva cada elemento complexo sem espaços (`-1+2j`). O formato antigo, linhas `[re im]` (im > 0) em `zc`, `pc`, `rc`, continua aceito pelo motor (tipos `zpk`/`rpk`), mas o editor não o mostra mais.
- **Paralela.** Contínuo: `H(s) = Σ rᵢ/(s − pᵢ) + Σ pares + d` (como `residue`). Discreto: `H(z) = Σ rᵢ/(1 − pᵢ z⁻¹) + … + d` (como `residuez`). Discretizado: o modelo contínuo acima, discretizado por seção. **Polos repetidos não são suportados na paralela** (use zpk); no discreto, polo em `z = 0` também não.
- **Erros** (viram erro de modelo): mais zeros que polos (imprópria); parte imaginária não positiva em `zc`/`pc`; `r` e `p` com tamanhos diferentes; zpk sem polo; `matched`.
- **Símbolo.** zpk: `k(s − z₁)…` sobre `(s − p₁)…` com os valores digitados; paralela: `r₁/(s − p₁) + … + d`; discreto usa `z` (`r/(1 − p z⁻¹)` na paralela). O campo `dmethod` aparece pequeno no canto no discretizado.
- **Trocar o layout.** No editor, a troca converte os dados digitados **só quando é seguro**: polinomial → zpk (por `roots`; grau ≤ 10 e as raízes têm de reproduzir os coeficientes) e zpk → paralela (polos distintos e separados, resíduos de módulo ≤ 1e8); as raízes e os resíduos complexos saem na sintaxe do Scripts (`-1+2j`). Nos demais casos (para polinomial, paralela → zpk, grau alto, polos próximos, expressão não constante) **nada é convertido**: os campos do novo layout ficam como estavam. **Nada do layout antigo é apagado** (os campos ficam guardados e voltam ao reaparecer; `formSeen` guarda o layout em que os campos estavam).
- **No motor e no texto** os tipos são `zpk` e `rpk` (portas `u`, `y`; `Ts` > 0 os torna amostrados; `dmethod` = discretizado). Testes: `tests/core-tf-sections.test.mjs`, `tests/fastsim-tf-layouts.test.mjs` (inclui seis ressonadores próximos com ζ = 0,003: o zpk fica limitado, o polinômio digitado com 8 dígitos diverge).
- Limitações: SISO e real (sem sinal complexo); polos repetidos só no zpk.

### Integrador: reset e pausa

`layout` (`integrator` e `dintegrator`): `normal` (só `u`), `reset` (comando de reset `r`) e `reset-pause` (reset `r` e pausa `h`). Todos os comandos entram **embaixo** da caixa, que fica 20 px mais alta quando há comando (`u` e `y` continuam em y = 20); o tipo é escolhido por **ícones**, no alto do inspetor. Servem para anti-windup e para zerar o integrador por evento. Semântica exata:

- **Comando por nível, não por borda**: ativo = valor escalar ≠ 0 (bool, int ou real; NaN conta como inativo). Para reagir só a uma borda, passe o comando por um detector de borda (pulso de um passo).
- **Reset**: o estado volta ao valor inicial `x0` e **fica nele enquanto o comando estiver ativo** (a entrada `u` é ignorada); ao soltar, integra a partir de `x0`. **Pausa**: a saída fica **segurada** no valor atual (a entrada é tratada como zero); ao soltar, retoma de onde parou. **Reset vence a pausa.**
- **Sem passagem direta**: os comandos agem pelo estado, então o valor lido no passo `k` vale a partir do passo `k+1` (um `dt` de atraso no contínuo; no discreto o comando é lido nos instantes de amostragem e vale a partir da amostra seguinte). Assim o comando pode vir da própria saída do integrador (saturação, comparador) sem laço algébrico. No Tustin do contínuo, o passo seguinte ao comando tem saída = estado (sem a parcela `dt/2·u`).
- **Contínuo**: vale para `euler`, `tustin`, `predictive` e para `heun`/`rk4`/`rosenbrock` (a derivada é zerada durante reset e pausa e o reset recoloca `x0` ao fim do passo). Sinal complexo: reset e pausa valem para os dois canais; o comando é lido como o primeiro elemento (real).
- Os comandos são escalares: o mesmo comando atua em todos os elementos de um integrador vetorial.
- **Comando sem ligação vale 0**: os pinos `r` e `h` (e `s`/`r` do `latch`) podem ficar sem fio; a simulação roda e o bloco simplesmente não recebe esse comando (o motor liga uma constante 0 ao pino). A entrada de sinal `u` continua obrigatória. Teste: `tests/fastsim-comando-aberto.test.mjs`.
- **`wrap-pause` (ângulo a partir da velocidade)**: só a pausa `h` (embaixo); sem `r`. O limite deixa de saturar e passa a **dar a volta**: ao cruzar `upper` o estado volta a `lower` mantendo o excesso (e o contrário abaixo de `lower`), logo `y ∈ [lower, upper)`. Ao escolher o tipo, `lower`/`upper` passam a `-pi` e `pi` (se ainda estavam em `-inf`/`inf`), ou seja `[−π, π)`; troque por `0` e `2*pi` para `[0, 2π)`. Sem `lower`/`upper` finitos o motor também usa `[−π, π)`. Vale em todos os métodos contínuos e no domínio discreto; não vale para sinal complexo (erro). Para o ângulo contínuo de volta, ligue a saída ao bloco `unwrap` (Matemática). Testes: `tests/fastsim-unwrap-wrap.test.mjs`.
- **`ext-limits` (limites definidos por sinal)**: entradas `u`, `lo` (limite inferior, **embaixo** da caixa) e `hi` (limite superior, **em cima**); sem `r` nem `h`, e `lower`/`upper` deixam de valer. Os limites são lidos a cada passo (escalar ou um por elemento) e saturam saída e estado como `lower`/`upper` (anti-windup com limites variáveis). `lo` e `hi` são obrigatórios (sem fio é erro), reais, e escalares ou com exatamente a largura da saída (outra largura ou sinal complexo é erro ao iniciar). Se `lo > hi`, o superior vence (`y = min(hi, max(lo, v))`); NaN não limita aquele lado. No discreto (`dintegrator`), `lo`/`hi` sempre têm passagem direta (e `u` quando `b0 ≠ 0`): um limite calculado por bloco listado depois vale no mesmo instante de amostragem e um laço algébrico só por `lo`/`hi` é detectado como tal. No Tustin do contínuo, `lo`/`hi` têm passagem direta. Na regra `predictive` (explícita ou o Tustin rebaixado dentro de laço de realimentação), sem passagem direta, os limites são **sempre os lidos no passo anterior** (cópia guardada no `update`; sem limite no primeiro passo), de modo que o resultado não depende da ordem dos blocos. Complexo: limitam o módulo. Vale também no discreto e nos métodos `heun`/`rk4`/`rosenbrock`. Teste: `tests/fastsim-integrador-limites-externos.test.mjs`.
- Exemplo: `experiments/fast-sim/examples/anti-windup.evlm` (integração condicional: a pausa liga enquanto o atuador satura). Testes: `tests/fastsim-linear-systems.test.mjs`.

### Filtros (`filter`, `dfilter`)

Um bloco só, na categoria **Sistemas Lineares**, com o tipo escolhido por **ícones** no alto do inspetor (passa-baixas LPF, passa-altas HPF, passa-faixa BPF, rejeita-faixa BSF) e o mesmo parâmetro `domain` de `tf`, `ss` e `integrator`: `continuous` (padrão), `discretized` e `discrete`. A matemática está em `assets/js/core/filters.js` (módulo puro, com testes próprios); o motor (`BLOCKS.filter`, `BLOCKS.dfilter`) só a executa. Frequências em **Hz** (`ω = 2πf` aparece como dica no inspetor). Ganho **1** na banda passante e sem campo de ganho (ponha um `gain` em série); estado inicial nulo; sinal real, vetor = um filtro por elemento.

| Tipo | Opções | H(s) |
|---|---|---|
| LPF | `order` 1: `fc` | `ωc/(s + ωc)` |
| | `order` 2: `fc`, `zeta` (0,707 = Butterworth) | `ωc²/(s² + 2ζωc s + ωc²)` |
| HPF | `order` 1: `fc` | `s/(s + ωc)` |
| | `order` 2: `fc`, `zeta` | `s²/(s² + 2ζωc s + ωc²)` |
| BPF | `pole` = `complex`: `f0`, `zetaB` (`Q = 1/2ζ`) | `2ζω0 s/(s² + 2ζω0 s + ω0²)`, ganho 1 em `f0` |
| | `pole` = `real`: `f1` < `f2` | `(ω1+ω2)s/((s+ω1)(s+ω2))`, ganho 1 no pico, `f0 = √(f1 f2)` |
| BSF | `pole` = `complex`: `f0`, `zetaB` | `(s² + ω0²)/(s² + 2ζω0 s + ω0²)` |
| | `pole` = `real`: `f1` < `f2` | `(s² + ω1ω2)/((s+ω1)(s+ω2))` |
| | `pole` = `notch`: `f0`, `zetaP` (largura), `zetaZ` (profundidade) | `(s² + 2ζz ω0 s + ω0²)/(s² + 2ζp ω0 s + ω0²)`; atenuação em `f0` = `ζz/ζp`; `ζz = 0` é zero exato |

O BPF não oferece `notch` (o inspetor filtra a opção, `optionsFor` do descritor; trocar um BSF notch para outro tipo leva `pole` a `complex`). Realização: seções de 1ª e 2ª ordem na forma controlável de `core/tf-sections.js`, com a **saída igual a um estado no LPF** (`y = x1`).

- **Domínios.** `continuous`: discretizado exatamente (ZOH) com o `dt` da simulação, como o `ss`. `discretized`: o mesmo filtro contínuo roda com período `Ts` convertido por `dmethod` (`tustin` padrão, `zoh`, `euler`, `prewarp`; `matched` não é oferecido), pelas rotinas de `core/discretization.js`. `discrete`: filtro digital de período `Ts` **projetado com prewarp na frequência característica** (`fc` ou `f0`; `√(f1 f2)` nos polos reais), então essa frequência sai exata; no motor é o `dfilter` sem `dmethod`. A frequência característica precisa ficar abaixo de Nyquist (erro de modelo). O `dfilter` roda na forma transposta II com os coeficientes `b`, `a` de `filterCoefficients`, saída segurada entre amostras; aceita `Ts = -1` (herdado). Trocar o domínio não converte campos.
- **Mínimo e máximo** (`lower`, `upper`; padrão `-inf`, `inf`). A saída é sempre limitada. No **LPF** o estado também fica preso (anti-windup por saturação, como no integrador): no contínuo o estado `x1` é limitado e, no 2º grau, `x2` é zerado ao encostar no limite se empurrar para fora; no discreto a saída saturada realimenta a recursão. Nos outros tipos só a saída é limitada e o estado segue livre.
- **Pausa do LPF** (`hold`, caixa de seleção, desmarcada por padrão; marcada, aparece a entrada `h` embaixo da caixa; nível, ≠ 0 pausa; sem fio vale 0). Congela o estado e segura a saída; ao soltar, retoma de onde parou. Age pelo estado, sem passagem direta (vale a partir do passo ou da amostra seguinte), então `h` pode vir da própria saída.
- **Ver Bode.** Botão no inspetor: figura de ganho (dB) e fase (graus) por `freqresp`/`acBodeSpec`, de `fc/100` a `100·fc` (amostrado: até Nyquist). Resposta **linear** do filtro como digitado, sem limites nem pausa. No `discretized` sobrepõe o protótipo contínuo e o filtro discreto. Os campos precisam ser números ou expressões constantes (`assets/js/fastsim/filter-bode.js`). Nos domínios amostrados o inspetor também mostra os coeficientes `b` e `a` em `z`, para levar a um código C.
- **Texto.** `F1 = filter(u=u, y=y, kind=lpf, order=2, fc=50, zeta=0.707, lower=-10, upper=10)`, `G1 = dfilter(u=y, y=z, kind=bsf, pole=notch, f0=60, zetaP=0.5, Ts=1e-3)`.
- Limitações: SISO por elemento e real; sem `x0`; um notch de zero exato discretizado por `euler`/`zoh` deixa de ser exato (use `tustin` ou `discrete`); no BPF de polos reais a banda fica larga e suave (os polos são reais), então a seletividade é limitada: para faixas estreitas use polos complexos.
- Exemplo: `experiments/fast-sim/examples/filtros-medicao.evlm` (notch de 60 Hz, LPF de Butterworth e pausa). Testes: `tests/core-filters.test.mjs`, `tests/fastsim-filters.test.mjs`, `tests/fastsim-filter-bode.test.mjs`.

### Controlador PI / PID (`pid`)

Um bloco só, na categoria **Sistemas Lineares**, com **PI** e **PID** escolhidos por ícones e o parâmetro `domain` de `tf`, `ss` e `integrator` (`continuous`, `discretized`, `discrete`). A matemática (conversões num/den, coeficientes de Tustin, padrões de `Kb`, `Tf` e `ωc`) está em `assets/js/core/pid.js` (módulo puro, com testes); o motor (`BLOCKS.pid`) a executa. No motor é um tipo só, `pid`: `Ts` > 0 = amostrado.

- **Forma.** `C(s) = Kp + Ki/s + Kd·s/(Tf·s + 1)` (paralela; o filtro de 1ª ordem age só no derivativo; PI: `Kd = 0`, sem `Tf`). Ganhos em unidades de sinal por sinal: `Ki` em 1/s, `Kd` em s, `Tf` em s. `Tf` vazio vale `Kd/(10·Kp)`; `Tf` ≤ 0 com `Kd ≠ 0` é erro (derivativo puro não é realizável).
- **Realização.** `u = kp·e + dd·ed + I + v`, `I = s + i0·e`, `s⁺ = s + i1·e + wT·c`, `v⁺ = p·v + r2·ed`, `y = sat(u)`; `c` reúne as correções de anti-windup. Contínuo (passo `dt` do simulador): integrador de Euler (`i0 = 0`, `i1 = Ki·dt`) e filtro por ZOH exato (`p = e^(−dt/Tf)`); use `dt` pequeno frente a `Ti`. Discretizado, por **Tustin**: `s = k·(z−1)/(z+1)`, `k = 2/Ts`; com `dmethod=prewarp`, `k = ωc/tan(ωc·Ts/2)` (casa a resposta em `s = jωc`; `wc` vazio = `√(Ki/(Kd + Kp·Tf))`, a frequência natural dos zeros do PID quando são complexos, senão Tustin simples com aviso). Os outros métodos (Euler, ZOH) não são oferecidos; um `dmethod` desconhecido é erro. **Discreto** (sem `dmethod`): não há `Ts` nem Tustin nas contas, os ganhos são **por amostra**: `I(z) = Ki/(1 − z⁻¹)` (acumula e soma na mesma amostra), `D(z) = Kd·(1 − z⁻¹)/(1 − pf·z⁻¹)` com `pf` o polo do filtro (−1 < `pf` < 1, o usual é 0 ≤ `pf` < 1; é o papel do `Tf`), e `Kb` e `aw` também por amostra (o back-calculation soma `Kb·(y − u)` por amostra). `Ts` só dá o período de amostragem.
- **Entrada por `num`/`den`** (`entry=tf`). O bloco acha os ganhos por frações parciais e depois roda igual: em `s` (contínuo e discretizado) `Kp, Ki, Kd, Tf` saem de `den = d1·s` (PI) ou `d2·s² + d1·s` (PID: `Tf = d2/d1`, `Ki = n0/d1`, `Kp = n1/d1 − Ki·Tf`, `Kd = n2/d1 − Kp·Tf`); em `z` (discreto), `C(z) = d + A/(z−1) + B/(z−p)` com `den = a·(z−1)(z−p)`, `p ∈ (−1, 1)` (um polo negativo é estável e aparece, por exemplo, no Tustin com `Tf < Ts/2`). A decomposição reproduz a realização paralela do domínio discreto (`i0 = A`, `dd = B/(p−1)`, `kp` = o resto da constante), então o clamp e os demais anti-windup agem como nos ganhos quando a FT é a do próprio domínio discreto, e um `num`/`den` estritamente próprio não tem passagem direta enquanto a realização é linear nesse aspecto (a soma `kp + i0 + dd` é a constante `d`); com `awmode=clamp` e limite finito do integrador a parcela `i0·e` passa pelo limite e deixa de cancelar, então cada parcela conta como passagem direta (o compilador ordena e detecta laço algébrico de acordo). A raiz em `z = 1` é testada com tolerância relativa à soma dos módulos dos coeficientes (invariante à escala de `num` e `den`). Os ganhos equivalentes (`Kp, Ki, Kd, p`) são calculados para o `Kb` padrão. Condições: um integrador exato em `den` (raiz em `s = 0` ou `z = 1`), ordem 1 (PI) ou 2 (PID) igual ao `kind`, num de grau não maior que den, segundo polo real (estável). Se falhar, a simulação não inicia, com a condição que faltou.
- **Derivativo** (`derivOn`). `error`: pino `e`, derivativo sobre o erro. `measurement`: pinos `r` e `m`, `e = r − m` e o derivativo age sobre `−m` (sem o pico quando a referência muda). Só com `entry=gains`.
- **Saturador** (`lower`, `upper`; exige `lower < upper`): a saída `y = sat(u)` é sempre limitada.
- **Anti-windup** (`awmode`; as correções agem pelo estado do integrador, sem passagem direta, então não criam laço algébrico). `none`: nenhum. `clamp`: o estado do integrador (e a saída `I`) fica em [`ilower`, `iupper`], que valem os limites da saída quando os dois estão em ±inf. `backcalc`: soma `Kb·(y − u)` na entrada do integrador; `Kb` vazio = `1/Tt`, com `Tt = Ti = Kp/Ki` no PI e `Tt = √(Ti·Td)` no PID (`Kb = Ki/Kp` e `√(Ki/Kd)`); editável. `conditional`: o integrador pausa quando `sign(u − y) = sign(Ki·e)` (o erro empurra mais para dentro da saturação).
- **`aw`** (`awin`, desmarcada por padrão; marcada, aparece o pino `aw` embaixo da caixa): sinal subtraído na entrada do integrador (`I' = Ki·e − aw`, no discreto acumulado por `wT`), para back-calculation externo, de outra malha ou de um saturador em outro ponto. Sem fio vale 0.
- **`hold`** (caixa, desmarcada por padrão; marcada, aparece o pino `h`; nível, ≠ 0 congela). Congela os estados do integrador e do filtro e segura a saída; ao soltar, retoma. Age pelo estado, valendo a partir do passo (ou da amostra) seguinte. Sem fio vale 0. É só hold, sem modo que mantenha o proporcional.
- **Estado inicial.** O integrador começa em `x0` (na saída) e o filtro do derivativo em repouso. Sinal real; vetor = um controlador por elemento; aceita `Ts = -1` (herdado). Trocar o `kind` leva `num`/`den` padrão ao do outro tipo.
- **Texto.** `C1 = pid(e=e, y=y, kind=pi, Kp=2, Ki=5, lower=-10, upper=10, awmode=backcalc)`, `C2 = pid(hold=true, e=e, h=h, y=y, kind=pid, Kp=2, Ki=5, Kd=0.1, Ts=0.001, dmethod=tustin)` (os parâmetros que criam pinos vêm antes dos pinos na linha).
- Limitações: o integrador contínuo é de Euler (não usa `simulation.integration`); sem sinais complexos; `num`/`den` só com derivativo sobre o erro. Testes: `tests/pid-core.test.mjs`, `tests/fastsim-pid.test.mjs`.

### Tempo discreto e múltiplas taxas

No editor, o campo `offset` ("Instante da 1ª amostra") aparece só no `zoh` e no `sampler`, que definem quando a amostragem acontece. Os outros blocos amostrados aceitam `offset` no arquivo do modelo (modelos salvos simulam igual), sem campo na tela.

Implementação: `sampleRate`, `schedule` e `hit` em `assets/js/fastsim/blocks.js`, `assignRates` em `model.js`, registro em `engine.js`; testes em
`tests/fastsim-discrete-rates.test.mjs`.

- **Sinal discreto = sequência de amostras.** Uma sequência não existe fora dos instantes de amostragem. Por isso um sinal discreto é gravado só nos
  instantes `offset + n·Ts`, com vetor de tempo próprio, com retenção de todos os pontos quando `recordInterval = 0`, e os gráficos do workspace o desenham como pontos:
  `stem` até `MAX_STEM_SAMPLES` (400) amostras, só marcadores acima disso, nunca unidos por linhas (`tranWaveformSpec` com `nodeTimes`). O resultado de
  `simulate`/`runModel` traz `times[nome]` (instantes) e `rates[nome] = {Ts, offset}`. No `post`, `x` tem só as amostras e `x_t` os instantes
  (ex.: `stem(x_t, x)`; para recortar uma janela, `find(x_t >= ...)`). Na análise AC um sinal discreto usa os seus instantes.
- **Taxa de cada sinal (compilação).** Blocos com `Ts > 0` (`dtf`, `dss`, `delay`, `delayn`, `script`) definem a taxa `{Ts, offset}` da saída. Blocos puros com
  entradas (ganho, soma, produto, comparação, mux, lógica…) herdam a taxa comum das entradas não constantes; com taxas diferentes ou alguma entrada
  contínua a saída é contínua; com só constantes, constante. Fontes no tempo, `tf`, `ss`, `integrator`, `pwm`, scripts com `Ts = 0` e sensores são
  contínuos. **`zoh` é a exceção:** amostra e segura, e sua saída é o sinal contínuo em escada, o D/A explícito.
- **Valor entre amostras.** Por dentro, cada bloco amostrado segura a saída entre amostras. Isso é o D/A implícito que a parte contínua vê (`tf`, redes,
  fontes controladas, `pwm`, eventos de comutação); só o registro e os gráficos mudam. Uma escada ZOH só aparece onde há um bloco `zoh` ou onde um sinal
  contínuo é derivado de um discreto.
- **Amostrador (`sampler`).** Elemento de desenho da interface contínuo→discreto ou entre taxas (símbolo de chave com seta e `Tₛ` acima): a saída é
  discreta (pontos), ao contrário do `zoh`. O único campo de taxa, em todos os blocos discretos (`sampler`, `zoh`, `delay`, `delayn`, `circbuf`, `tf`/`ss` com
  `domain = discrete`, `script` com `Ts > 0`), é o período `Ts`, número ou expressão com as variáveis do `init` (`1/fs`, `Ts0/10`). `fs = 1/Ts` (Hz) e
  `ωs = 2π/Ts` (rad/s) aparecem pequenos no inspetor, logo abaixo do campo `Ts` (não no canvas), só como resultado: o inspetor os calcula quando `Ts` é uma expressão constante (variáveis do
  modelo só são conhecidas ao simular; então nada é mostrado). Modelos antigos do amostrador com `fs`, `ws` e `show` abrem normalmente: esses campos
  são ignorados e a simulação usa `Ts`. A regra de razão inteira vale com eventos desligados.
- **D/A implícito (aviso).** Um sinal discreto que entra na parte contínua sem `zoh` continua segurado entre amostras (ZOH implícito), mas a
  compilação avisa, com o bloco e o sinal: em blocos contínuos com estado (`tf`, `ss`, `integrator`, `script` com `Ts = 0`…), em blocos puros que o
  misturam com um sinal contínuo e nas entradas físicas (fontes controladas, chaves, torque, calor). O `pwm` não avisa: o periférico PWM é o D/A
  do controle digital. Blocos amostrados e `probe` também não.
- **Agenda.** Ative **Eventos de fontes, PWM e relógios** no relógio da simulação para permitir `Ts` e `offset` fora da grade.
  O instante é `offset + n·Ts`, com `0 ≤ offset < Ts` e índice inteiro desde zero. Até lá vale a saída inicial.
  Por exemplo, com `dt = 13 µs`, os relógios de 50 µs e 1 ms coincidem em 1 ms. O motor divide o intervalo de 988 a 1001 µs
  uma única vez nesse instante. Períodos menores que `dt` também podem provocar vários cortes no mesmo passo.
  `stats.clockCuts` conta os cortes digitais internos. A resolução do PWM não arredonda os relógios digitais.
  O registro contínuo e as redes mecânica e térmica conservam suas grades. As médias físicas ponderam a duração dos trechos.
  Scripts com `Ts = 0` acompanham a integração. Para executar um controlador em período fixo, defina `Ts > 0`.
  Sem eventos, `Ts` e `offset` devem ser múltiplos inteiros de `dt`.
- **Ordem em instantes coincidentes.** Em cada passo: (1) saídas de todos os blocos em ordem topológica, de modo que um bloco discreto com feedthrough
  vê as amostras do mesmo instante de quem o alimenta, qualquer que seja a taxa; (2) registro; (3) atualização dos estados (`update`) dos blocos que
  amostram nesse passo; (4) redes físicas. A ordem é determinística (mesmo modelo, mesmos resultados).
- **Transições de taxa.** Com eventos, o receptor lê o valor mais recente da entrada, inclusive quando tem período menor
  ou a razão entre períodos é fracionária. Sem eventos, o período do receptor deve ser múltiplo inteiro do período da entrada discreta.
- **Modo ao vivo e scope.** Os pedaços (`onChunk`, mensagem `chunk` do Worker) trazem de cada sinal discreto só as amostras novas, com os instantes
  em `times[nome]`; no scope os buffers de `bufferRows` linhas voltam ao início a cada envio, também os dos discretos. O buffer ao vivo
  (`live-buffer.js`) guarda os discretos à parte, com os seus instantes, recortados pela janela do scope, e o gráfico os desenha como pontos.

### Ts herdado (Ts = -1)

Todo bloco que pode ser discreto, menos o amostrador (`sampler`) e o arquivo de sinais (`from_file`), aceita `Ts = -1`: o período de amostragem vem do
bloco anterior, como o `-1` do Simulink. No inspetor é a caixa **Herdar**, à direita do campo `Ts`: marcada, ela grava `-1`, e o campo mostra, só para
leitura, o `Ts` herdado e, logo abaixo, `fₛ`, `ωₛ` e o bloco de onde o período veio. Diferente do Simulink, o valor herdado aparece no editor antes de simular.
O `-1` nunca aparece na tela: o campo mostra o valor herdado (ou o motivo de não haver um), o desenho do bloco não escreve o `Ts` herdado e as mensagens não citam o `-1`. Ele existe só no arquivo: o texto do modelo (`.evlm`) e o JSON guardam `Ts=-1`, então quem escreve o modelo à mão (ou uma IA) usa `Ts=-1` sem campo extra.

Blocos que herdam: `zoh`, `delay`, `delayn`, `circbuf`, `quantizer`, `tf`/`ss`/`integrator` com `domain` = `discrete` ou `discretized` (e `zpk`, `rpk`,
`dtf`, `dss`, `dintegrator` no motor), `script`, `simple_c`, `expression`, `nlss` com `domain = discrete` e os blocos de medidas `rms_mean`, `power_meter`,
`power_split`, `harmonic_meter` e `pll`.

Regras (`assets/js/fastsim/inherit-ts.js`, resolvidas por `inheritSampleTimes` em `model.js` antes da ordenação topológica, porque a passagem direta de
alguns blocos depende de `Ts`):

- O bloco toma `{Ts, offset}` do sinal que entra nele. A taxa de um sinal vem do bloco que o produz: bloco amostrado (`Ts > 0`, inclusive o `zoh`, cuja saída
  só muda nos seus instantes) dá a sua; `constant` não conta; bloco puro ou algébrico sem estado (ganho, soma, mux…, e as transformadas de Clarke e Park `abc2ab`, `ab2abc`, `abc2dq`, `dq2abc`, `ab2dq`, `dq2ab`, marcadas `algebraic` no código) passa adiante a taxa das entradas; outro bloco que herda passa
  adiante o `Ts` que herdou. O `offset` herdado substitui o do bloco.
- Com várias entradas discretas de períodos diferentes, vale o **menor** `Ts` (o mais rápido).
- Num laço de realimentação (um atraso que herda, cuja entrada depende da própria saída), a entrada que volta pelo laço é ignorada e valem as demais.
- **Erros:** entrada de tempo contínuo (fonte no tempo, `tf` contínua, sensor das redes, pinos elétricos de um medidor), entradas só constantes, laço sem
  nenhum bloco com `Ts` definido, e `Ts = -1` no amostrador. A mensagem diz o bloco, a entrada e de onde ela vem.
- O editor estima o `Ts` herdado com números, `pi` e as constantes e parâmetros numéricos do modelo (`assets/js/fastsim/inherit-ts-estimate.js`, como a
  estimativa do menor `Ts`); quando depende de scripts mostra "definido ao simular". Num submodelo aberto sozinho, as entradas vindas das portas também
  ficam "definido ao simular".

Testes: `tests/fastsim-inherit-ts.test.mjs`.

### Seletor de domínio no inspetor

O `domain` de `tf`, `ss`, `integrator`, `nlss` e dos blocos de medidas aparece no inspetor como uma barra de botões colados (**Contínuo | Discreto**, e
**Discretizado** no `tf`, `ss` e `integrator`): o escolhido fica preenchido com a cor de destaque, o outro só com o contorno; um clique ou as setas trocam e a
escolha vale na hora. Com Discreto (ou Discretizado), o campo `Ts` e a caixa Herdar aparecem embaixo; com Contínuo, somem. Os valores gravados são
`continuous`, `discretized` e `discrete`. Implementação: parâmetro `enum` com `segmented: true` (`editor/document.js`) desenhado por
`editor/view/inspector.js`; o domínio vem primeiro na lista de propriedades.

### Período de amostragem dos blocos de medidas

`rms_mean`, `power_meter`, `power_split`, `harmonic_meter` e `pll` têm, como `tf`, `ss`, `integrator` e `nlss`, o seletor de domínio `domain`
(`continuous`, padrão, ou `discrete`), mais `Ts` (s, padrão 1e-4, só no discreto) e `offset` (oculto). O `domain` não chega ao motor (`normalizeComponent`):
só `domain = discrete` mantém o `Ts`; no contínuo (ou sem `domain`) o bloco lê a entrada a cada passo da simulação. Netlist e texto escrevem o domínio
também: `rms_mean(u=x, rms=r, domain='discrete', Ts=1e-4)`. No discreto leem só nos instantes `offset + n·Ts`, como o cálculo num processador digital, e seguram a
leitura entre eles: as mesmas contas sobre as amostras (integrais trapezoidais entre amostras, janelas pelos mesmos instantes, PLL integrada com passo `Ts`),
e as saídas são sinais discretos (gravados como pontos). Os avisos de passo grande e os tamanhos de buffer passam a usar `Ts`. `Ts = -1` herda o período.
O voltímetro e o amperímetro continuam medidas contínuas, sem `Ts`: para amostrá-los, um `sampler` depois deles. Implementação: `sampledMeasure` em
`assets/js/fastsim/blocks.js`.

## 10. Desempenho e precisão

Medido por `node scripts/bench-fastsim.mjs --tStop 0.3` (exemplo `inverter-motor.json`, `tStop` = 0,3 s, FOC com `Ts` = 100 µs; todos os casos
registram na mesma grade de 20 µs, `mechDecimation` e `thermalDecimation` ajustados para manter 20 µs e 1 ms; `post` desligado; tempo = só o
laço de simulação). Estado da máquina: Node v22.23.5, CPU `Intel(R) Xeon(R) Processor @ 2.10GHz` (VM compartilhada; os tempos oscilam
cerca de ±15 % entre execuções). Erros relativos à referência `dt` = 1 µs sem eventos, em janela dos últimos 0,1 s (I_rms = média das três
fases; T = torque eletromagnético médio; P = soma da perda média dos 6 IGBTs).

| caso | tempo (s) | passos/s | aceleração | I_rms (A) | erro | T médio (N·m) | erro | w final (rad/s) | erro | P perdas IGBT (W) | erro |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ref 1 µs | 0,79 | 378 k | 1,0x | 4,109 | 0 | 3,737 | 0 | 104,736 | 0 | 22,32 | 0 |
| 5 µs | 0,32 | 187 k | 2,5x | 4,110 | 0,01 % | 3,731 | -0,15 % | 104,694 | -0,04 % | 23,14 | 3,66 % |
| 5 µs + eventos | 0,74 | 81 k | 1,1x | 4,109 | -0,02 % | 3,730 | -0,18 % | 104,728 | -0,01 % | 22,28 | -0,19 % |
| 10 µs | 0,33 | 92 k | 2,4x | 4,100 | -0,22 % | 3,736 | 0,00 % | 104,781 | 0,04 % | 23,87 | 6,97 % |
| 10 µs + eventos | 0,55 | 55 k | 1,4x | 4,108 | -0,04 % | 3,727 | -0,25 % | 104,728 | -0,01 % | 22,27 | -0,22 % |
| 20 µs | 0,24 | 62 k | 3,3x | 4,191 | 1,98 % | 3,717 | -0,54 % | 105,047 | 0,30 % | 20,43 | -8,45 % |
| 20 µs + eventos | 0,47 | 32 k | 1,7x | 4,107 | -0,07 % | 3,728 | -0,24 % | 104,729 | -0,01 % | 22,26 | -0,25 % |

**Leitura honesta.**
- Os eventos **não aceleram por passo**: cada passo com comutação divide-se em 2 a 3 sub-passos (neste exemplo há ≈ 1,2 evento por passo de
  10 µs), com `evalOut` e verificação de diodos em cada um, e o cache de `Ad(h)` só amortiza depois de preencher (≈ 64 valores de `h` por topologia).
  Em passos/s o modo de eventos é ~2x mais lento que o modo normal com o mesmo `dt`.
- O ganho está na **precisão por passo**: com eventos, `dt` = 20 µs (5 passos por período de 100 µs) mantém todos os erros ≤ 0,3 %
  (perdas 0,25 %), contra 8,5 % de erro de perdas e 2 % de corrente sem eventos; é 1,7x mais rápido que a referência. Para tolerância de ≈ 1–2 %
  em corrente/torque/velocidade, o modo normal com `dt` = 5–10 µs é mais rápido (2,4–2,5x) e suficiente; as **perdas de comutação/condução**
  são o que mais degrada com o passo grosso no modo normal (+3,7 % em 5 µs, +7,0 % em 10 µs, −8,5 % em 20 µs).
- A localização do cruzamento dos diodos, a extrapolação da modulante e a realimentação térmica (padrão desligada) não alteraram estes números além do ruído (erros iguais a ±0,05 ponto percentual; tempos dentro da variação de ±15 % da VM): a verificação extra roda só em passos com troca de diodo.
- Corte de erro de temporização do conversor (caso de teste do buck, `dt` = 40 µs, período 100 µs): média de saída com eventos concorda com
  `D·Vin` (corrigido pelas Ron) em < 0,2 %; sem eventos, o erro passa de 2 %.
- Limitações do modo de eventos. O instante de recuperação reversa depende da resolução do cruzamento.
  A interpolação dos sinais de controle tem as restrições da seção 9. Passos menores podem ser necessários para entradas
  de alta frequência. Uma grade PWM mais fina aumenta o custo do cache. O motor e o fluxo continuam no passo elétrico,
  e as redes mecânica e térmica mantêm suas decimações. O tratamento das fontes não cria uma solução implícita conjunta.

## 11. Exemplo hierárquico: buck com estágio de potência em submodelo

`experiments/fast-sim/examples/buck-submodel.json` (gerado por `scripts/build-fastsim-examples.mjs`, verificado por `tests/fastsim-submodel.test.mjs`): fonte de


**Exemplo `pv-boost-mrac.evlm` (modelo que acompanha um artigo).** Dois conversores boost fotovoltaicos iguais, com 2 µF na entrada, um com o controle adaptativo (MRAC) do artigo e outro com um PI de
ganhos fixos: A. C. Lima, C. Schardong, L. V. Bellinaso, R. V. Tambara e L. Michels, *IEEE Open Journal of Industry Applications*, vol. 7, pp. 547-562, 2026, [10.1109/OJIA.2026.3687471](https://doi.org/10.1109/OJIA.2026.3687471)
(CC BY 4.0). O título, os autores, a citação e o resumo estão no Canvas, e a citação vai no botão **Citar** (`references`). O circuito é desenhado; o controlador é um bloco Simple C dentro do submodelo `dsp`, com a malha de
corrente a 40 kHz e a de tensão a 10 kHz no mesmo código. O parâmetro `test` escolhe o ensaio.

**Um [cenário](#cenários) para cada simulação que aparece numa figura do artigo**, 7 ao todo:

| Cenário | Figura do artigo | Conversor |
|---|---|---|
| `fig6` | referência 67 → 90 V: Fig. 6 (PI) e Fig. 9(a) (MRAC) | chaveado |
| `fig7a`, `fig7b` | degraus de irradiância: Fig. 7 e as mesmas condições das Figs. 9(c) e 9(d) | chaveado |
| `fig9b` | referência 67 → 85 V a 50 W/m² | chaveado |
| `fig10`, `fig12` | irradiância triangular de 100 a 1000 W/m², a 100 W/m²/s, com referência fixa e com MPPT | médio |
| `fig11` | varredura da referência, de condução contínua (CCM) para descontínua (DCM) | médio |

Os ensaios que só estão nas tabelas (Tabela 5, casos 3 a 8, e Tabela 8) e a energia em 100 ms no ponto de máxima potência continuam no parâmetro `test`, sem cenário. Para as rampas da Tabela 8, abra o cenário `fig12`
e troque `test` e o tempo total: elas usam o conversor médio.

Os ensaios de segundos usam um **conversor médio** (`simple_c` mais fonte controlada), com CCM e DCM, no lugar do MOSFET e do diodo. São dois [grupos de componentes](#grupos-de-componentes): cada cenário desliga
o que não usa e tem o próprio passo (`dt`). As taxas são as do artigo, sem acelerar o tempo; a irradiância muda a cada 50 ms, como no emulador do artigo. `fig10` e `fig12` levam cerca de 40 s cada um.
O MPPT é o do artigo (perturba e observa, 500 Hz, 0,25 V).

Do artigo: Tabelas 2, 4 e 6 e equações (11) a (17). **Não estão no artigo e foram escolhidos aqui:** ganhos do PI de tensão (critério do artigo: cruzamento em 400 Hz a 1000 W/m²), amplitude, frequência e tempo da perturbação,
ganhos adaptativos iniciais, tempo da variação de irradiância nos degraus, irradiância da Fig. 11 (250 W/m², que dá a corrente da figura), o instante em que o MPPT mede a potência (fim de cada período) e a pausa da adaptação com a referência de corrente saturada. As equações (14) e (15) usam aqui o sinal negativo do ganho da planta dentro de γ, como o apêndice do artigo prevê.

| MRAC | Artigo, simulação (Tabela 5) | Esta simulação |
|---|---|---|
| 50 → 1000 W/m² | 6,55 ms; 24 % | 6,9 ms; 26 % |
| 1000 → 50 W/m² | 7 ms; −29,8 % | 10,3 ms; −60 % |
| 500 → 1000 W/m² | 5,4 ms; 5,97 % | 5,3 ms; 9 % |
| 1000 → 500 W/m² | 6,7 ms; −22,33 % | 5,3 ms; −28 % |
| 67 → 87 V | 6,9 ms; 0 % | 6,9 ms; 0 % |
| 87 → 67 V | 7 ms; 0 % | 6,1 ms; 1,3 % |
| 67 → 73,5 V | 7 ms; 0 % | 3,4 ms; 0 % |
| 73,5 → 67 V | 6,5 ms; 0 % | 2,6 ms; 1,3 % |

| MRAC, tempo de acomodação | Artigo, experimento (Fig. 9) | Esta simulação |
|---|---|---|
| (a) 67 → 90 V, 1000 W/m² | 7 ms | 7,5 ms |
| (b) 67 → 85 V, 50 W/m² | 2,3 ms | 2,4 ms |
| (c) 50 → 1000 W/m² | 6,94 ms | 6,9 ms |
| (d) 1000 → 50 W/m² | 5,71 ms | 10,3 ms |

| Rampa (Tabela 8) | Energia, artigo | Energia, aqui | MRAC, artigo | MRAC, aqui | PI, artigo | PI, aqui |
|---|---|---|---|---|---|---|
| 875–1000 W/m², 15 W/m²/s | 0,1428 Wh | 1,106 Wh | 99,7 % | 99,1 % | 98,4 % | 100,0 % |
| 625–875 W/m², 100 W/m²/s | 0,4597 Wh | 0,275 Wh | 99,3 % | 100,0 % | 99,15 % | 100,0 % |
| 400–625 W/m², 65 W/m²/s | 0,34 Wh | 0,273 Wh | 99,1 % | 100,1 % | 89,4 % | 100,1 % |
| 100–250 W/m², 25 W/m²/s | 0,339 Wh | 0,167 Wh | 98,3 % | 100,1 % | 67,46 % | 100,1 % |

As porcentagens têm incerteza de cerca de 0,1. O conversor médio não tem a ondulação do chaveamento, que tira cerca de 0,3 ponto: a rampa de 625 a 875 W/m² inteira, com o conversor chaveado, dá 99,7 % (MRAC) e 99,8 % (PI). A **energia disponível não é a do artigo**: aqui é a de uma rampa só de subida, na taxa informada, e o artigo não diz a duração nem se há descida. O PI daqui não perde energia nas
rampas porque os ganhos não são os do artigo.

Tempo de acomodação em 5 % (o artigo não informa a faixa) e maior desvio, sobre a média de quatro períodos de chaveamento. A 50 W/m² o PI oscila sem parar e o MRAC não, como na Fig. 7 do artigo. A maior diferença é o afundamento
em 1000 → 50 W/m², que depende da variação de irradiância e de valores não informados. O PI deste modelo é mais rápido que o do artigo nos outros ensaios, porque os ganhos não são os mesmos: a comparação entre os dois controladores **não reproduz
os números do PI da Tabela 5**. Testes: `tests/fastsim-example-pv-boost.test.mjs`, com limites largos; eles conferem esta simulação e não validam o artigo.

**Exemplo `distribution-feeder.evlm` (Região SEP).** Rede de 13,8 kV, tronco trifásico, ramal da fase A com transformador de poste e ramal B–C, todos com a mesma matriz de impedâncias por km. Simular resolve o fluxo por fase; em Transitório, o mesmo desenho roda no tempo. Teste: `tests/fastsim-distribution-feeder.test.mjs`.

**Exemplo `ieee33-contingencias.evlm` (Região SEP).** Alimentador radial de 33 barras, caso base e 32 aberturas de linha independentes. Relatório em lote via Node, resultados e limites em [SEP-IEEE33.md](SEP-IEEE33.md).

**Exemplo `ieee30-gd-faltas.evlm` (Região SEP).** IEEE 30 barras (dados MATPOWER, BSD-3) adaptado do artigo ETASR 17081 (CC BY 4.0), com GD nas barras 12 e 18 e faltas por cenário. Validação e decisões em `docs/SEP-IEEE30.md`.
**Exemplo `swer-line.evlm` (Região SEP).** Rede monofilar com retorno por terra (MRT) de 19,9 kV: transformador de isolamento entre as fases A e B, 22 km de linha calculada pelo condutor e pelo solo (`input` = geometry), dois consumidores e as resistências de aterramento. Ver [SEP-MRT.md](SEP-MRT.md). Teste: `tests/sep-mrt.test.mjs`.

**Exemplo `voltage-regulator.evlm` (Região SEP).** Alimentador desequilibrado de 13,8 kV com um regulador de tensão por degraus no meio: um relé por fase, com banda morta e compensação de queda. As posições saem no fluxo de potência e, no Transitório, operação por operação. Ver [SEP-VOLTAGE-REGULATOR.md](SEP-VOLTAGE-REGULATOR.md).

**Exemplo `synchronous-generators.evlm` (três geradores síncronos em paralelo; categoria "Cargas e Geradores").** Três máquinas `wfsm` de 15 kVA, 220 V de linha, 60 Hz, `p = 2`
(`Ld = Lq = 8,56 mH` = 1 pu, `Rs = 0,1 Ω`, `Maf = 95,3 mH`, `Rf = 4 Ω`, `Lf = 3 H`, `J = 2,5 kg·m²`, H = 3 s) no barramento, cada uma no submodelo `gen_unit`. **Máquina primária: fonte de torque**
(`shaft_torque`) alimentada pela saída de uma turbina de primeira ordem (`Tt = 0,4 s`, limite 0–1,1 pu) somada a um **distúrbio de torque** em degrau (unidade 2: −20 N·m em 14 s; unidade 3: +15 N·m em 18 s).
**Regulador de velocidade** com estatismo de 5 % (`pu = Δω/(R ω0)`), inspirado no DRGV do ANATEM (modelo simplificado, sem servomotor). **AVR** proporcional por máquina
(`Ka = 1,5 V/V`, redução transitória de ganho `(1 + s Tc)/(1 + s Tb)`, excitatriz `1/(1 + s Te)`, teto 3 pu) sobre uma fonte de tensão controlada no campo, inspirado no DRGT. Controle central:
**CAG** integral (`Kcag`) sobre o desvio da velocidade média, aplicado igualmente às referências das turbinas, e **CCT** integral que ajusta a referência de tensão comum (tensão de linha média,
`rms_mean`). Cargas ligadas por chaves: resistiva desbalanceada em Y sem neutro (2,2/2,8/3,5 Ω por fase, em 3 s) e motor de indução (`Rs = 0,6`, `Rr = 0,5`, `Lm = 80 mH`, `J = 0,1`) com torque
de carga constante de 12 N·m (em 9 s). Potência por unidade: dois wattímetros e `rms_mean`. Resultados (`tests/fastsim-synchronous-generators.test.mjs`): regime final 220,0 V e 60,004 Hz; potência
gerada (dois wattímetros por unidade) maior que a da carga resistiva (Σ R I²) mais a mecânica do motor e menor que 1,5× esse valor (perdas); a partida do motor derruba a tensão a ~175 V e a frequência a ~58,9 Hz,
recuperadas pelo AVR/CAG/CCT; o distúrbio de torque desloca a divisão de carga conforme o torque (`ΔP` entre 3,3 e 4,2 kW para −20 N·m), sem que o regulador de estatismo a corrija (o CAG só restitui a frequência);
mesmos resultados a menos de 0,3 V / 0,3 rad/s com `dt` = 1e-4 e 2e-4 (2,5e-5 concorda a 0,1 %). Simulação de 26 s: ~1,8 s de CPU. Limites: sem amortecedores nem saturação. **Desenho armazenado:** o arquivo traz as seções `layout` e `wires` (diagrama organizado à mão: medição e CCT acima; unidades `G1..G3`
empilhadas no centro, com os pinos de entrada (`a`, `b`, `c`, `vrefc`, `vtf`, `pc`) à esquerda e `w`/`Pg` à direita, via `external` do submodelo; CAG à direita das unidades; cargas à direita; barramento e
sinais de difusão por rótulos de rede, sem fio atravessando corpo de bloco, sem retorno em U e sem cruzamento; em `gen_unit` a cadeia mecânica máquina → medidor de velocidade → fonte de torque é
uma reta, sem rótulos nos eixos). `tests/editor-wire-quality.test.mjs` verifica o desenho armazenado (zero defeitos, restaurado sem reroteamento); os tetos desse teste para o exemplo continuam os do
auto-layout da netlist pura (o teste ignora `layout`/`wires`), que ainda tem cruzamentos e fios sobre blocos nessa escala. Os sinais `<id>.Te` e `<id>.w` das máquinas são registrados, mas no texto só os pinos
(nós) podem ser sondados; por isso a potência é medida nos terminais.

**Exemplo `rectifier-12-pulse.json` (retificador de 12 pulsos).** Transformador trifásico de três enrolamentos (primário em Δ, secundário em Y, terciário em Δ) alimentando duas pontes de diodos em série e um capacitor com carga resistiva. O Y usa `n2 = 1/√3` para igualar a tensão de linha do Δ (`n1 = n3 = 1`); as duas pontes ficam em quadratura de 30° e o ripple da saída é pequeno. Cada enrolamento tem dispersão `ll = 1e-4 H`, que dá a indutância de comutação das pontes, e a simulação usa `maxSwitchIter = 30`: com 12 diodos, 8 iterações não bastam. Esperado: tensão média ≈ 2 · 3 · V<sub>linha,pico</sub> / π menos as quedas dos diodos (≈ 1018 V com 311 V de pico de fase). Diagrama desenhado à mão (não é gerado por `build-fastsim-examples.mjs`); testado em `tests/fastsim-transformer3ph.test.mjs`.

**Exemplo `rectifier-12-pulse-scr.json` (12 pulsos com PI digital).** Mantém o transformador Δ/Y/Δ, a ligação C, B, A da fonte de 60 Hz e a carga de 10 Ω do exemplo a diodos. Duas pontes de seis tiristores em série alimentam um filtro de 10 mH (10 mΩ) e 100 µF, inicialmente descarregado. O indutor limita a corrente de carga e o capacitor menor reduz a duração do transitório. Para este ensaio, cada SCR usa 10 mΩ em condução, queda de 1 V, 1 GΩ em bloqueio e corrente de manutenção de 10 mA. A fuga é finita.

- Em `Vref`, edite os pontos da rampa ou ajuste os parâmetros `Vmin` e `Vmax` na faixa ensaiada de 400 a 800 V. A referência sobe entre 50 e 150 ms e desce entre 200 e 250 ms. O gráfico compara a medição VM1 com a referência e mostra o ângulo α em graus.
- O bloco C simplificado `PI` amostra a cada 100 µs. As variáveis `static float` retêm a tensão filtrada (coeficiente 1/16), o integrador e o ângulo anterior. Para erro de tensão positivo, diminui α. Um ajuste quadrático baseado em três pontos da relação tensão–ângulo antecipa o comando. O PI corrige o desvio com ganho proporcional de 0,009 °/V e integral de 5 °/(V·s). A integração é condicional nos limites. O comando começa em 80°, fica entre 10° e 80° e pode cair até 0,12° por amostra. Ao alterar Ts, ajuste também os coeficientes no código e recompile.
- `Phase` compartilha a frequência da fonte ideal e parte de 0°. A cada 5 µs, `Fire` aplica janelas de 120° a partir do ângulo natural de cada SCR mais α, com defasagem de 30° entre pontes. A sincronização supõe a sequência, frequência e fase da fonte do exemplo. Não há PLL. As janelas de 120° garantem sobreposição dos disparos entre as pontes na partida; com 90° e a defasagem de 30°, as pontes podem não ter caminhos de condução simultâneos quando a fuga é pequena. Os dois blocos C já estão compilados. O passo elétrico é de 1 µs.
- Em condução contínua, desprezando quedas e sobreposição, a tensão média é aproximadamente 2 · 3 · V<sub>linha,pico</sub> · cos(α) / π. A comparação com passo de 0,5 µs avalia convergência numérica, sem constituir validação experimental.
48 V, instância `X1` do submodelo `buck_stage` (chave, diodo de roda livre, L = 100 µH, C = 100 µF, carga 5 Ω; portas `vin`, `gnd`, `vout`, `g`, `iL`), portadora
triangular de 20 kHz, `pwm` e um PI de tensão num bloco de script (`pictl`, amostrado em 1/fsw, saturação de 0,02 a 0,95 e anti-windup por integração condicional).
Referência 12 V (D ≈ 0,25). O `init` do submodelo roda por instância e imprime a frequência de ressonância do filtro. Parâmetros ilustrativos (ganhos não otimizados).


### Subsistema habilitado (`enable`, C8a)

Um submodelo pode ter uma porta `enable` (`en = enable(outputs=hold, states=hold)` no texto; `control = enable`, `outputs` e `states` na porta de entrada do submodelo; ver "Pinos de controle no Canvas"). Enquanto o
sinal ligado ao pino da instância vale ≤ 0,5, cada bloco do subsistema **não roda e não avança o estado**: as saídas mantêm o último valor (`outputs=hold`) ou valem 0
(`reset`), e o estado fica (`states=hold`) ou volta à condição inicial (`reset`, no fim do passo desligado). Ao religar o bloco retoma a partir do estado
que tinha, sem integrar o período suspenso, e os blocos amostrados continuam na grade do seu relógio, sem recuperar os instantes perdidos. Pino sem ligação:
sempre habilitado. Subsistemas aninhados rodam quando todos os `enable` acima estão ligados. O sinal de habilitação é lido antes do bloco (entra na ordenação:
um laço entre o sinal e um bloco do próprio subsistema é laço algébrico). Implementação: `flattenModel` guarda `scopes[].enable`, `compileModel` (`applyEnableGates`)
põe `gate` nos blocos do escopo e o motor embrulha o bloco (`enable-gate.js`); as saídas do bloco que não tem `enable` não mudam. A primeira entrega é para blocos
de sinais e controle; a simulação recusa, com o nome do bloco, componente físico, `timer`, `pwm`, `carrier`, `acgen`, `gatedelay`, `deadtime`, blocos de código
externo, integração de vários estágios e `nlss`; `states=reset` não vale para `script`. Uma saída do subsistema precisa ser produzida por um bloco dentro dele (saída ligada direto a uma entrada, ou a uma rede de fora, é recusada: não há o que reter). Um bloco condicionado não leva adiante a taxa discreta das entradas (nem `constant`, nem os blocos puros), e um bloco com relógio próprio mantém o `Ts` dele mas, com `outputs=reset`, a saída deixa de ser marcada como discreta (o gate pode zerá-la entre os ticks), e quem lê essa saída a jusante a vê como sinal contínuo também na resolução do `Ts` herdado ou automático (um bloco com `Ts=-1` depois dela é recusado; com `outputs=hold` a herança continua valendo): a saída fica na grade contínua e o registro mostra os instantes reais da execução (`assignRates`, `inheritSampleTimes` e o estimador do editor). O valor retido é o do passo aceito (`update`), nunca o de uma avaliação provisória, e o bloco embrulhado deixa de ser `pure` para que a previsão e a localização não o avaliem à frente. Testes: `tests/fastsim-enable.test.mjs`.

### Subsistema disparado (`trigger`, C8b, primeira entrega)

Um submodelo pode ter uma porta `trigger` (`sync = trigger(edge=rising, runAtStart=false)`; `control = trigger`, `edge` e `runAtStart` na porta de entrada do submodelo). A cada borda aceita do sinal ligado ao pino
os blocos do subsistema rodam **uma vez**, no mesmo passo (saídas e estados), e entre disparos retêm as saídas (0 antes do primeiro disparo). O disparo é decidido a partir do nível
confirmado no passo anterior da grade e do nível atual (`commitTriggers`, `enable-gate.js`). Só os passos que **começam na grade nominal** `dt` observam e confirmam o disparo (`c.onGrid`); os cortes do passo por relógios desalinhados ou por temporizadores não executam o subsistema nem confirmam o nível, e duas bordas dentro do mesmo `dt` contam uma só vez; o compilador avisa a aproximação. Um bloco que fica com período próprio por herança (`Ts` herdado, `domain=auto`) também é recusado, depois da resolução da herança, **exceto** os da lista do C8c abaixo (`CLOCKED_TRIGGER_TYPES`), que herdam o período da origem do disparo quando ele se demonstra. Com `enable` (mesmo
subsistema ou acima) o disparo com o subsistema desligado é descartado, sem fila. Só entram blocos de lógica algébrica e de eventos (`TRIGGER_TYPES` em `model.js`) e
os que só registram; os outros que dependem do passo de tempo ou têm período próprio são recusados com o nome do bloco. Testes: `tests/fastsim-trigger.test.mjs`.

#### O disparo como relógio dos blocos discretos (C8c)

Dentro do subsistema disparado entram também `delay`, `delayn`, `dintegrator`, `dtf`, `dss`, `dfilter`, `pid`, `zoh` e `sampler` (`CLOCKED_TRIGGER_TYPES`). O **relógio** deles é o disparo: amostram **uma vez por borda aceita** (o motor entrega ao bloco um relógio `{due}` que o disparo liga, `enable-gate.js`), sem criar relógio no agendador nem cortes de passo. O `Ts` que o bloco leva é o período que as equações dele usam (ganho integral, atrasos, discretização):

- **`Ts` vem da origem do disparo, quando a periodicidade se demonstra.** Com `Ts = -1` (herdar) ou `domain = auto`, o bloco usa o período 1/f da origem só se houver **um** disparo acima dele, em **uma** borda (`rising` ou `falling`), vindo de um `pulse` por frequência (`timing=freq`) com `duty` estritamente entre 0 e 1 e níveis dos dois lados do limiar 0,5 (uma borda aceita por período). Duas bordas (`both`: duas execuções por ciclo), `duty` 0 ou 100% (sem bordas), disparos aninhados e origens sem período (comparador, lógica, entrada) **recusam** o `Ts = -1`, com o nome do bloco, e pedem um `Ts` numérico. O valor herdado é um número nas equações, não um relógio.
- **`Ts` numérico** vale como escrito e é independente do disparo; se diferir do período de uma origem demonstrável há um aviso (as execuções continuam nas bordas, as equações usam o `Ts` escrito). O bloco precisa de `Ts` positivo: um `pid` contínuo (`Ts = 0`) ou sem `Ts` efetivo é recusado, em vez de integrar com `dt`.
- **Saída e gravação.** A saída retém o valor entre execuções e muda no passo da borda aceita; o sinal **não tem taxa periódica** (não se assume uma amostragem fictícia nem se aplica a regra de múltiplos de taxa com o `Ts` das equações): é gravado na grade contínua do passo, retido, e quem lê essa saída a vê como sinal contínuo (um `Ts = -1` depois dele é recusado). Com `enable` acima, o disparo que chega com o subsistema desligado é descartado, como antes.
- O **editor** (painel de `Ts` herdado, `inherit-ts-estimate.js`) usa a mesma regra do compilador (`triggerPeriod`, `fastsim/sub-controls.js`): mostra o período da origem quando ele se demonstra e "definido ao simular" quando não; nunca o período da entrada de dados nem um erro falso.
- Um PI discreto disparado por um pulso de período T dá, a cada borda, o mesmo valor que o mesmo PI com relógio próprio de período T (teste `tests/fastsim-trigger-clock.test.mjs`).

Limites desta entrega: o disparo continua visto **só na grade nominal** `dt` (uma fase do pulso menor que `dt` pode não ser vista, e o compilador avisa quando é o caso); a localização do instante da borda fica para uma entrega futura.

#### O pino `sync` da portadora (C8c)

O bloco `carrier` pode ter uma segunda saída, `sync` (parâmetro `tickOut`; no texto, `CAR = carrier(y=c, sync=tick, f=fsw, min=0, max=1)` liga o parâmetro sozinho e o texto impresso não o repete). Ela vale 1 durante **um passo** no início de cada período da portadora (o vale da triangular), também com `duty` 0 ou 1, e 0 no resto; nunca dispara no limite à esquerda do intervalo simulado. O pulso é um retentor de ordem zero da **grade nominal de passos** (instantes de outro relógio entre dois passos veem o mesmo nível, com as duas bordas), e cai no primeiro passo que alcança o início do período, qualquer que seja a fase: com `phase` não alinhada à grade ou período que não é múltiplo de `dt`, o pulso sai uma vez por período, mas quantizado ao passo (os intervalos alternam entre ⌊T/dt⌋ e ⌈T/dt⌉ passos, e o compilador avisa); o `Ts` herdado continua sendo o período nominal 1/f. A localização subpasso fica para uma entrega futura. Ligada à porta `trigger` de um subsistema, faz ele rodar uma vez por período da portadora, como a interrupção de um DSP no tick da PWM.

**Ts vem da origem do disparo:** com o `sync` como origem, os blocos discretos de dentro com `Ts = -1` herdam o período `1/f` da portadora (uma só borda por período, independente do `duty`). Se o período for menor que 2 passos de `dt`, o pulso não tem borda e o compilador avisa. Origens sem período demonstrável continuam exigindo um `Ts` numérico.

O exemplo **Buck com PI digital disparado pelo tick da PWM** (`experiments/fast-sim/examples/buck-pi-sync.evlm`) mostra o conjunto: o `sync` dispara o subsistema `isr`, que amostra a tensão de saída (`zoh`, o ADC) e roda o PI discreto (`pid` com `dmethod='tustin'`, ganhos contínuos); a razão cíclica nova vale no período seguinte da PWM. A saída se estabiliza em 12 V. A resolução da razão cíclica é a do passo (`1/(meio período em passos)`), o que limita o ripple de regulação: por isso a portadora é de 20 kHz com `dt` = 0,2 µs.

### Pinos de controle no Canvas (Enable e Trigger)

No Canvas, um submodelo condicionado mostra os pinos de controle na **face inferior** do símbolo, lado a lado (Enable primeiro, depois Trigger); as entradas de dados ficam à esquerda e as saídas à direita. O Enable é um **quadrado** com o rótulo `EN` e o Trigger um **triângulo** com o rótulo `TRIG`, para não passarem por entradas de dados. Escala, rotação, espelhamento, seleção e fios seguem as regras dos outros pinos; um lado escrito em `external` (`pin(...)`) ainda vale para o pino de controle.

A configuração está na **porta de conexão** de dentro do submodelo (componente `port` com `portKind = in`): o parâmetro `control` (`Enable` ou `Trigger`) e, conforme o controle, `outputs` e `states` (Enable) ou `edge` e `runAtStart` (Trigger); o inspetor mostra só os que valem (`when`). Trocar `control` não muda o nome nem a identificação da porta, então os fios dos outros pinos ficam como estão. Só pode haver uma porta de cada controle por submodelo. Enable sem fio segue sempre ativo e Trigger sem fio é recusado pelo motor com diagnóstico, como antes. O texto `en = enable(...)` / `sync = trigger(...)` e o Canvas escrevem a mesma coisa (`fastsim/sub-controls.js`), e a **porta é o único lugar onde o controle é escrito**: os campos `enable` / `trigger` do JSON do submodelo deixaram de existir e o motor recusa um deles pelo nome, apontando a porta. Duas portas com o mesmo controle **não são escolhidas em silêncio**: o submodelo mostra o problema e o motor recusa, com os nomes das portas. Testes: `tests/fastsim-control-pins.test.mjs`.

**Comandos do menu de contexto (dentro do submodelo aberto).** Com o submodelo aberto (fora do modo protegido e fora da vista do símbolo), o botão direito no Canvas vazio oferece **Adicionar porta Enable** e **Adicionar porta Trigger** (cada um some quando o submodelo já tem a porta): cria uma porta de entrada com `control` já ajustado, no ponto clicado (na grade de 10) e com um nome que não repete (`en`, `trig`, `en2`…). Com **uma porta de entrada selecionada**, o menu mostra o tipo dela, marcável: **Porta de dados**, **Porta Enable** e **Porta Trigger** (um tipo que outra porta já tem fica desligado: só uma de cada por submodelo), e **Remover a porta de controle** quando ela é de controle. Cada comando é uma entrada do histórico (desfazer e refazer). A interface das instâncias é refeita ao fechar o submodelo (`reconcileModel`): o pino de controle vai para a face inferior e o fio que estava nele é refeito em L; se a porta é removida, o pino some e leva o fio. Código em `assets/js/editor/control-port-commands.js`; teste direcionado em `tests/fastsim-control-port-commands.test.mjs` e, no navegador, `scripts/check-fastsim-control-port-browser.mjs` (menu, desfazer/refazer, face inferior, rotação e espelhamento da instância).

## DAB com controle digital de corrente da bateria

Abra [DAB com controle digital de corrente da bateria](../experiments/fast-sim/examples/dab-battery.json) no menu de exemplos. A referência cresce de 0 a 15 A em 2 ms e se mantém até 4 ms. Corrente positiva em AM3 carrega a bateria. Ajuste `Icmd` (A) e `Tramp` (s) para mudar a rampa. O ponto nominal foi verificado com os demais parâmetros abaixo.

- V1 fornece 400 V. A bateria é a fonte V2 de 380 V em série com R1 de 100 mΩ. C9 de 470 µF começa carregado a 380 V. Os barramentos negativos usam a referência de potencial do simulador.
- TR1 usa o modelo equivalente 1:1. Cada enrolamento tem 20 mΩ e 10 µH de dispersão interna. A indutância de transferência referida ao primário é 20 µH. O ramo magnetizante tem 2 mH em paralelo com **100 kΩ fixos**.
- MQ1 a MQ8 têm diodo de corpo e resistência de canal de 20 mΩ. Cada capacitor externo C1 a C8 de 1 nF (`Coss`) está diretamente em paralelo com o respectivo MOSFET. A resistência série de 50 mΩ de cada capacitor regulariza as malhas de capacitâncias e fontes. As tensões iniciais correspondem às diagonais comandadas na partida. As capacitâncias são lineares.
- AM1 mede a corrente entrando no primário e AM2 a corrente saindo do secundário. VM1 e VM2 medem as tensões dos enrolamentos nos terminais externos.

**Controle.** O filtro de medição TF1 tem constante de tempo de 20 µs. A cada período de 20 µs, PI1 calcula o erro entre a referência e a corrente filtrada. Com ganhos de 0,01 rad/A e 150 rad/(A·s), soma a ação PI a uma antecipação linear de 15° por 15 A, com ajuste de −0,025 rad para carga leve. A defasagem fica em ±45°. O integrador para quando o incremento agravaria a saturação. ZH1 mantém a saída entre amostras.

**Modulação SPS.** SRC1 fornece uma única portadora dente de serra de 0 a 1 a 50 kHz. CMP1 compara a portadora com o vetor `[0.25 0.75]` de K1. CMP2 usa o mesmo vetor somado ao deslocamento `φ/(2π)` mantido por ZH1. Por exemplo, +15° atrasa ambas as bordas em 0,833 µs. Os limites de ±45° mantêm os dois limiares dentro do período. SP1 e SP2 separam as comparações para Set e Reset. Quando ambas são verdadeiras, Reset vence. No retorno da rampa a zero, ambas se desativam e o latch mantém Q baixo. Assim cada ponte tem ciclo ativo ideal de 50%. DT1 e DT2 aplicam 200 ns de tempo morto (`td`) aos comandos das diagonais de cada ponte. O passo elétrico é 50 ns e os eventos usam dt/256. O localizador selecionado é `fast`.

**Leitura dos gráficos.** A primeira figura mostra corrente de carga, referência e fase. A segunda mostra tensões e correntes no último período. A terceira amplia a comutação de MQ1 e MQ5. Compare a queda de VDS com a subida dos comandos. As tensões `V_C1` a `V_C8` são medidas nos terminais dos capacitores, incluindo a resistência série. Para ver os comandos aplicados, marque *Registrar o comando da chave* nos MOSFETs (série `analysis_MQ1_switch` a `analysis_MQ8_switch`). A janela de ampliação pressupõe término em um múltiplo do período.

**Comparação com a modulação anterior.** No ponto nominal, a troca da combinação de seno e cosseno pela portadora dente de serra manteve as 200 médias de corrente por período em cada ensaio. Com passos de 50 ns e 25 ns, a maior diferença entre os 3.200 instantes registrados por ensaio nas oito chaves foi inferior a 5 × 10⁻¹⁹ s. Os dois modelos usaram a mesma versão do motor e a mesma resolução de eventos. Essa comparação verifica a equivalência das modulações nas condições ensaiadas.

**Verificação de ZVS.** Execute `node scripts/validation/fastsim-dab/check.mjs` na raiz. O [observador](../scripts/validation/fastsim-dab/check.mjs) lê a tensão e a corrente no último instante aceito antes de cada ligação. Nos últimos 20 períodos, os 160 acionamentos apresentaram o diodo em condução, com VDS de −1,065 a −1,055 V e corrente de dreno de −13,25 a −12,75 A. A queda direta explica a pequena tensão negativa. A média de AM3 nos últimos dez períodos foi 15,0035 A com passos de 50 ns e 25 ns. O erro máximo da média por período em relação à referência no meio da janela foi 0,555 A ou menos. O ensaio não garante ZVS na partida, em toda a rampa ou em outras cargas. Os parâmetros de perda são ilustrativos.

**Limitação reproduzível do localizador experimental.** Na base `ece12dcf`, mudar somente `diodeLocalization` para `precise` resultou em intervalo inválido da análise por período. Sem análise por período, houve falha na localização de MQ6 em 0,000505257180533 s. O intervalo final foi de 1,4928327514594497 × 10⁻¹⁰ a 1,49283275145945 × 10⁻¹⁰ s, com resíduo positivo de 1,694 pA. A comparação preserva os parâmetros do circuito e as tolerâncias do simulador.


## 12. Validações e limites (revisão)

- **Entradas físicas escalares:** porta de `switch`/`igbt`/`mosfet`/`thyristor`, `vcontrolled`, `icontrolled` e `torque_source` exigem sinal de largura 1; vetor → erro de compilação (use `demux`).
- **Larguras:** `sum`, `product`, `compare`, `pwm` e `real2complex` inferem a largura das entradas já conhecidas (escalar faz broadcast), então laços vetoriais (`sum → integrator → sum`) resolvem; o padrão 1 só se aplica se nada decidir.
- **`carrier`:** `f` deve ser finito e > 0. **`dtf`:** zeros à esquerda do denominador são removidos também em `feedthrough`.
- **Submodelos:** o prefixo de estados usa codificação injetiva do caminho (`a_b` → `a_x5fb__`, `a/b` → `a_x2fb__`). `STRING_PARAMS` é único (`submodel.js`, reexportado por `model.js`).
- **Simulação:** `validateModel` exige `dt, tStop` finitos > 0, `tStop/dt ≤ 1e9`, `decimation`, `mechDecimation`, `thermalDecimation`, `cacheLimit`, `eventCacheLimit` inteiros ≥ 1 e `eventQuant ∈ (0, 1]`.
- **Memória:** amostras gravadas × largura total > `MAX_RECORDED` (5e7 números) → erro sugerindo `decimation` maior. O worker devolve os buffers por transferência (sem cópia).
- **Blocos `script`:** a sondagem de larguras (entradas zero, `{probe:true}`, não conta em `scriptCalls`) que falhar assume saídas escalares e registra `plan.warnings` (logado como `aviso:`).
- **EEVL Scripts:** `__userFunctions` aceita no máximo uma tabela e rejeita chaves `__proto__`, `constructor`, `prototype`; `exportFunctions` com esses nomes → erro `invalidExportFunction` (pt/en/es).

## 13. Interface gráfica (layout)

Disposição como a do EEVL Scripts (`experiments/fast-sim/`), sobre a infraestrutura compartilhada:

- **Coluna esquerda** (recolhível para uma faixa; largura e divisórias persistidas): seção **Pasta** (`assets/js/ui/folder-panel.js`:
  modelos da sessão no navegador via `project-sessions.js` e, opcionalmente, uma pasta do computador via File System Access com o handle em
  `project-directory-store.js`; abre/salva `.json` e `.evlm`), **Componentes** em categorias recolhíveis (estado em `localStorage`
  `eevl-fast-sim-categories`; a busca filtra todas as categorias e as abre sem alterar o estado salvo), **Modelo e scripts**
  (abas Modelo / Scripts / Simulação / Texto).
- **Centro**: barra de ferramentas e diagrama, sobre o qual flutua o **inspetor** (Parâmetros) do componente selecionado (em telefones, uma folha inferior); abaixo, o **painel inferior**, minimizado por padrão (só a barra de abas), com duas abas: **Avisos** (diagnósticos, avisos e erros; um contador na aba sinaliza novidades sem abrir o painel; abaixo das mensagens ficam os **Atalhos e gestos**, recolhidos numa linha enquanto há mensagens e abertos quando a lista está vazia, inclusive no celular) e **Saída** (log da execução, prints do init, tabela de estatísticas e recomendações multitaxa). O botão da direita amplia ou restaura o painel para cima e a borda superior pode ser arrastada; Copiar e Limpar valem para a aba ativa,
  recolhível, com divisória. Duplo clique num bloco `script` (ou bloco não linear em modo `fn`) abre Scripts › functions rolado até `function ... fn(` e seleciona o nome.
- **Direita** (toda recolhível): **Workspace** em cima (tabela estilo MATLAB, igual à do EEVL Scripts e do EEVL Spice: **Nome | Tipo | Valor | Tamanho | Classe**; valor escalar, até 6 elementos como `[a b; c d]`, senão `min … max`; `assets/js/fastsim/workspace-summary.js`, `experiments/fast-sim/workspace-panel.js`; o **Tipo** é Parâmetro, Constante, Script inicial, Script final, Medidas ou Automáticos (os sinais que o simulador grava por conta própria, sem ninguém pedir: `<id>.w`, `.Te`, `.theta` e `.Pfe` das máquinas; **começam escondidos**, a caixa Automáticos os mostra e a escolha fica guardada), com um filtro por caixas de seleção no topo que só esconde linhas e é comum ao EEVL Spice, `assets/js/ui/workspace-filter.js`; parâmetros e constantes do modelo raiz aparecem com o nome simples e os de cada instância de submodelo como `instancia/nome` (aninhado: `a/b/nome`), com o valor já avaliado (o que o modelo pai passou ou o padrão do submodelo); as demais variáveis das instâncias não são listadas; o Spice mostra Script inicial, Script final e Medidas, incluindo os valores de `.meas`) e **Figuras** embaixo (`assets/js/ui/figures/figures.js`). Clique num sinal o plota na figura do workspace
  (substitui); Ctrl/Cmd/Shift+clique sobrepõe vários; "Nova figura" abre a seleção em outra figura. **Botão direito** (tecla de menu, toque longo) numa variável: *Plotar*, *Plotar em nova figura* (só sinais) e *Escrever o plot no script final* (acrescenta `figure; plot(t, <sinal>); title(...); grid on;` ao `post` e abre Scripts › post); menu em `assets/js/ui/context-menu.js`, compartilhado com o Spice.
- **Coluna esquerda em abas de ícone** (uma por vez, só ícone com dica e `aria-label`): **Pasta | Componentes | Scripts | Modelo e texto**. Em Scripts, init / functions / post são um seletor pequeno de três botões sobre o editor (`assets/js/ui/code-editor.js`, compartilhado com o Spice). Modelo e texto juntam as tabelas do modelo e o texto `.evlm`. Componentes tem **categorias recolhíveis** (estado em `eevl-fast-sim-categories`; a busca abre as com resultado). Os recolhimentos antigos de Pasta/Componentes/Modelo não existem mais (só `left`, `right` e `console`).
- **Variantes gráficas de `gain` e `sum` (pendente):** no EEVL Spice, Gain (triângulo/quadrado) e Sum (bloco com Σ/junção circular sem Σ, até 3 entradas) têm `symbolStyle` desenhado pelo módulo compartilhado `assets/js/editor/block-symbols.js` ([VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-math-functions-e-logic-eevl-spice)). O FastSim ainda desenha `gain` e `sum` com seus próprios símbolos (`assets/js/editor/domains/fastsim-view.js`) e não oferece essas variantes; adotá-las exige passar esses dois blocos para `block-symbols.js` (portas `u1..uN`/`y` do FastSim) sem mudar o modelo.
- Tamanhos e recolhimentos: `initDockShell` (`assets/js/ui/editor-shell.js`, `parsePanelState`/`serializePanelState`, chave `eevl-fast-sim-layout-v3`). O painel inferior é o módulo compartilhado `assets/js/ui/console-panel.js` (`mountConsolePanel`, usado também pelo EEVL Spice; estilos em `assets/css/editor-shell.css`).
- No celular, as abas Componentes e Modelo abrem a aba correspondente da coluna esquerda e exibem seu conteúdo mesmo se a coluna estiver recolhida na configuração de computador. A preferência de recolhimento é preservada para quando a tela voltar ao tamanho de computador.
- **Telefone** (<= 900 px): abas inferiores Diagrama / Componentes (Pasta + Componentes) / Modelo / Workspace (Workspace + Figuras) / Console (`initMobile` com `views`).
- **Tutorial «Comece por aqui»:** faixa de convite na primeira visita, item no menu ⋯, `?tour=1`, `#tour` e `#tour=<passo>`. 21 passos numa aba própria «Tutorial», com o circuito RC e botões «Fazer por mim»; desktop e celular, pt-BR, en e es. Código em `experiments/fast-sim/tour/`, motor em `assets/js/ui/guided-tour*.js`; detalhes em [GUIDED-TOUR.md](GUIDED-TOUR.md).
- **Sondas de fio** (menu de contexto do fio *Sondar esta rede*, ou o item **Sonda** da paleta, categoria "Entradas e saídas de sinais": ele arma a ferramenta de seleção `pick` do editor, que cria ou remove a mesma entrada de `model.probes` ao clicar num fio, junção ou pino, e fica armada até Esc): a ação marca a rede com uma bandeira colorida com o nome; clicar na bandeira remove. Ficam em `model.probes: [{net, name}]` (JSON; seção `probes` do texto, `nome = Componente.porta`; `net` também pode ser o nome de uma rede da netlist) e **não** adicionam componentes ao diagrama: `withProbes(flat)` (`model.js`, chamada por `compileModel`) acrescenta sensores sintéticos ao modelo achatado conforme o domínio da rede: elétrica `voltmeter` com `grounded=1` (tensão em relação à rede 0; grava `nome` e `nome.v`), mecânica `speed_sensor` (velocidade), térmica `temp_sensor` (temperatura), sinal bloco `probe`. Sonda inválida, de nome repetido ou de rede inexistente vira aviso. Aparecem no Workspace como os demais sinais. A referência `Componente.porta` não depende dos ids de rede (`N1...`) e sobrevive a edições que mantêm a conectividade. Só no modelo raiz (desligado dentro de submodelo).
  - **Pino de submodelo e rede do texto.** O pino de uma instância (`X.p`) vale como o de um componente, também para a corrente, que soma os ramos de dentro ligados a ele. Se o pino se liga por dentro à terra ou a outro pino da mesma rede, a corrente não é um ramo só: a sonda não a grava e o motivo aparece em Avisos. Uma rede citada pelo nome no `.evlm` (`probe(net=vo)`) é gravada também no diagrama, por um pino dela que a compilação guarda em `at`. Teste: `tests/fastsim-probe-pins.test.mjs`.
  - **Todas as variáveis da porta (`vars`, opcional).** A Sonda colocada num **pino** (ou escrita `nome = Componente.porta:v,i` no texto) registra as variáveis daquela porta, cada uma como `<nome>_<var>`: elétrica `v` (tensão do pino em relação à rede 0) e `i` (corrente que entra no componente pelo pino); mecânica `w` (velocidade), `T` (torque que entra pelo pino) e `theta` (posição relativa: integral de `w` a partir de 0); térmica `T` (temperatura) e `q` (fluxo de calor que entra no componente pelo pino, negativo se sai). Tensão, velocidade e temperatura são lidas na rede do pino; corrente, torque e fluxo de calor por um sensor em série (`ammeter`, `torque_meter`, `heat_meter`) inserido entre a rede e o pino, sem alterar o diagrama. **Exceção:** a corrente num pino de `inductor` ou `sat_inductor` é a corrente nos terminais que o motor já calcula (`<id>.iTerminal`, com DCR e `rpar`), sem sensor: o circuito resolvido é o mesmo com e sem a sonda (`tests/fastsim-probe-inductor.test.mjs`). Sem `vars` a sonda é a de antes (só o potencial, sob `nome`); arquivos antigos seguem válidos e `FORMAT_VERSION` não muda. Variável inexistente no domínio, ou de fluxo numa referência que não seja `Componente.porta`, vira aviso. Os gráficos usam os sinais `<nome>_<var>`. O tipo `heat_meter` (série, saída `q` em W, p→n) é interno: não aparece na paleta. Código: `assets/js/fastsim/probe-vars.js` e `withProbes` (`model.js`).
  - **Seta do sentido da corrente.** Quando `vars` contém `i`, a Sonda desenha, no fio junto ao pino, uma seta na cor da Sonda apontando **para dentro do componente**: é o sentido positivo de `<nome>_i`. Se a corrente real sair do componente, o valor gravado é negativo. A seta só aparece quando o pino tem um fio com trecho de pelo menos 10 px (`probe-layer.js`, `currentArrowGeometry`); pinos ligados sem fio não a mostram.
- **Modo ao vivo** (botão *Ao vivo* ao lado de Executar; lembrado em `eevl-fast-sim-live`): `simulate(plano, {onChunk, chunkSignals, chunkMs = 100})` chama `onChunk({t, signals, final})` com as amostras gravadas novas dos sinais pedidos a cada ~`chunkMs` ms de relógio (a verificação do relógio é um teste de bits a cada 256 passos, sem custo no modo normal; a concatenação das fatias é igual ao resultado final). O Worker (`{type:'run', live:{names, chunkMs}}`) responde `{type:'live', names}` e `{type:'chunk', t, signals, final}`; sem nomes válidos usa as sondas e, na falta delas, os 4 primeiros sinais gravados. A página escolhe os sinais (selecionados no Workspace, senão as sondas), acumula as fatias em `live-buffer.js` (redução min/máx para ≤ 2000 pontos por série na exibição) e redesenha a figura no máximo uma vez por `requestAnimationFrame`; o Workspace e a figura final (resolução total, ou as figuras do `post`) vêm ao fim.


## Exemplo: pêndulo invertido (planta não linear contínua + servo/observador discretos)

`experiments/fast-sim/examples/pendulum-observer.evlm`. A planta é uma **função de espaço de estados não linear contínuo, no estilo MATLAB Function do Simulink**: o script `plant(x, F, par)` só devolve a derivada `xd = f(x, F)`; um bloco `integrator` (vetorial, `x0` do `init`) fecha a realimentação e um `demux` separa `y, v, th, w`. O controlador servo (LQR discreto com integral do erro de posição) e o **observador de estados** formam **outro script em tempo discreto** (`ctrl`, `Ts=0,01`). O **projeto e a linearização ficam no script de inicialização**: linearização numérica (diferenças centrais) de `pend_f` em torno do ponto vertical, `c2dm`, `dlqr` (servo) e `dlqr` dual (ganho do observador). Para isso o `init` da raiz enxerga as funções do script `functions` (acrescentadas ao fim do `init`, mantendo as linhas de erro do `init`). Os `args` de blocos script conservam a forma de matriz (`number[][]` com mais de uma linha ou coluna chega como matriz). A simulação usa `integration=predictive` (Tustin com a entrada atual estimada, pois o integrador está num laço de realimentação), com `dt = 1 ms`. Teste: `tests/fastsim-text-model.test.mjs`.

**Regra do integrador contínuo (`integrator`).** O padrão é **Tustin** (trapezoidal): `y_k = y_{k-1} + dt/2 (u_{k-1} + u_k)`, com `y_0 = x0`; exato para entradas lineares no tempo (uma rampa `2t` integra a `t²` sem defasagem) e com alimentação direta de `dt/2`. Dentro de um **laço de realimentação** a alimentação direta cria um laço algébrico; nesse caso o compilador usa o **Tustin preditivo** (`integration=predictive`): a entrada atual é estimada pela sua variação, `u_k ≈ 2u_{k-1} − u_{k-2}` (no 1º passo, `u_k ≈ u_{k-1}`), de modo que `y_k = y_{k-1} + dt/2 (u_{k-1} + 2u_{k-1} − u_{k-2})` não tem alimentação direta e continua de 2ª ordem. Um aviso é registrado; defina `simulation.integration` como `predictive` (ou `euler`) para silenciar. `integration=euler` é o Euler explícito (`x_{k+1} = x_k + dt u_k`, 1ª ordem). Sinais complexos sempre usam Euler. Os limites `lower`/`upper` atuam na saída `y`. Cuidado de estabilidade: o preditivo é explícito (limite `|λ dt| < 1` no eixo real; Euler: 2), então em laços rápidos escolha `dt` menor ou `integration=euler`. Teste: `tests/fastsim-integrator-method.test.mjs`.

**Cores dos fios.** Preto: elétrico; vermelho: térmico; azul: sinal (real, inteiro ou complexo); verde: comando (liga a porta `g` de
chave, IGBT, MOSFET ou tiristor, sai de um PWM, é o nome lido por uma chave no estilo `name`, ou é booleano na última execução);
cinza: mecânico. Vetores e feixes são mais grossos. No tema escuro o preto vira a cor clara do texto. O fio selecionado mantém a cor e
ganha um realce azul (`experiments/fast-sim/wire-style.js`).

**Transformador trifásico** (`transformer3ph`, item próprio da categoria Elétricos da paleta; exclusivo do FastSim): banco de três transformadores de dois
enrolamentos (sem acoplamento de sequência zero entre as pernas). Pinos `A B C N` e `a b c n`; `conn1` / `conn2`: `Y` (enrolamento da fase ao neutro;
neutro solto = nó flutuante) ou `D` (enrolamento da fase k à fase k+1). `n1:n2` é a relação de um enrolamento; `r`, `ll`, `lm` e `ideal` como no monofásico. Desenho próprio: uma perna por fase (bobina primária, duas barras de núcleo, bobina secundária, no estilo das bobinas do Spice, com ponto de polaridade no terminal da fase); o lado em estrela (`Y`) amarra os fins das bobinas a um barramento que sai no pino `N` / `n` e mostra uma estrela embaixo; o lado em triângulo (`D`) liga o fim da bobina de cada fase ao terminal da fase seguinte (a última volta à primeira), não tem pino de neutro (`N` / `n` somem do símbolo; um fio ligado a ele é removido ao trocar a ligação, e o desfazer o devolve) e mostra um triângulo. Onde um fio só cruza outro ele faz uma volta; um ponto marca a conexão.

**Desenho do trifásico (`symbolStyle`, `connIcon`).** `symbolStyle`: `legs` (padrão; uma perna por fase, 80 × 160) ou `circles` (dois círculos sobrepostos, primário à esquerda e secundário à direita, 120 × 100; pinos `A B C` e `a b c` nas bordas, `N` / `n` embaixo de cada círculo em estrela; os terminais das fases externas saem em cotovelo reto). Os dois desenhos têm posições de pino próprias; trocar o desenho move os pinos e os fios acompanham. No desenho em círculos o núcleo compartilhado (`lm0`) não tem marca. `connIcon` escolhe o ícone da ligação de cada lado: `drawn` (estrela e Δ desenhados, com o vértice para cima) ou `off` (sem ícone); o ícone sempre segue `conn1` / `conn2`, não os muda.

**Três enrolamentos por fase (`windings = 3`).** Acrescenta o terciário T ao primário P e ao secundário S: pinos `t1 t2 t3` (e `tn`, só com `conn3 = Y`), `conn3`, `n3`, `r3` e `ll3`. Cada perna passa a ser um transformador de três enrolamentos (`transformer3`) e valem as mesmas regras de ligação, `lm`, `lm0` e `ideal`. O desenho é sempre o de três círculos sobrepostos (P à esquerda, S em cima e T embaixo, à direita; 130 × 130); `symbolStyle` só vale com dois enrolamentos. **Limitações do modelo ideal:** (1) dois lados ou mais em triângulo, com `ll = 0` e todos os `r = 0`, dão corrente de circulação indeterminada e são recusados com mensagem; (2) um lado em triângulo com o neutro de outro lado em Y ligado ao terra (por exemplo Y aterrado–Δ) também deixa a circulação de sequência zero indeterminada: o motor responde "rede singular". Deixe esse neutro solto, use `r` ou dispersão (`ll > 0` com `level=equivalent`), ou aterre por uma impedância.

**Núcleo compartilhado (`lm0`).** Com `lm0 = 0` (padrão) as três pernas são independentes, como um banco de três unidades monofásicas ou um núcleo envolvente: o fluxo de sequência zero circula livremente. Com `lm0 > 0` (H, referida ao enrolamento 1, como `lm`) as três pernas dividem um núcleo, por exemplo de três colunas, em que o fluxo de sequência zero precisa fechar pelo ar ou pelo tanque e a magnetização de sequência zero é menor que a de sequência positiva. A matriz de magnetização 3×3 é simétrica, com autoindutância `a = (lm0 + 2·lm)/3` e mútua entre fases `b = (lm0 − lm)/3`; assim a sequência positiva vale `a − b = lm` e a de sequência zero `a + 2b = lm0`. `lm0 = lm` reproduz as pernas independentes (`b = 0`); `lm0 < lm` dá `b < 0`. No nível ideal (`level=ideal`, dispersão zero) os três `Lm` em paralelo ao enrolamento 1 ficam acoplados por elementos `M` de valor `b`; na forma com dispersão, a mútua entre o enrolamento j de uma fase e o k de outra é `b·n_j·n_k/n_1²`. Exige `lm > 0` e `lm0 > 0`. Só afeta a sequência zero (cargas desequilibradas, neutro, triângulos): em regime equilibrado o resultado não muda. Limitação: o modelo é simétrico (as três colunas iguais); núcleos de cinco colunas com caminhos diferentes por perna não são representados. O desenho mostra as barras do núcleo contínuas quando `lm0 > 0`. **Δ‑Δ ideal:** com os dois lados em triângulo, enrolamentos ideais (`ll = 0`) e `r1 = r2 = 0`, a corrente que circula nos triângulos é indeterminada (nenhuma impedância a define) e a simulação recusa o modelo com uma mensagem; use `r1` ou `r2 > 0`, ou dispersão com `level=equivalent`.

**Transformadores de 2 a 6 enrolamentos** (`transformer`, `transformer3` … `transformer6`): mesmo símbolo e mesma posição dos pinos do EEVL Spice (módulo compartilhado `assets/js/editor/transformer-symbol.js`: primários à esquerda, 60 px por linha de enrolamento, pinos a 40 px). Documentos no formato 4 são migrados ao abrir (formato 5): os pinos mudam de lugar e os fios seguem.
**Linha trifásica (`line`) e acoplamentos `MR` e `MC`.** `lineElements` (`model.js`) monta `sections` células π iguais com as matrizes 3×3 de `assets/js/editor/line-parameters.js`. Na rede (`network.js`), `M` acopla indutâncias, `MR {l1, l2, value}` acrescenta a queda `R·i(l2)` no ramo do indutor `l1` (e vice-versa; `l1 = l2` é a resistência própria) e `MC {c1, c2, value}` é um termo fora da diagonal da matriz de capacitâncias: `dI/dt = L⁻¹(v − R·I)` e `dV/dt = C⁻¹·i`, com as matrizes completas e sem nós nem estados extras. O parâmetro `tau` (padrão 10 ns) põe `rpar = L/tau` nos indutores e `rser = tau/C` nos capacitores, com erro relativo de cerca de `2πf·tau` em regime; sem ele, uma barra só com indutâncias ou com capacitâncias em paralelo é singular. O modelo é concentrado: não há tempo de propagação. A tensão numa barra só com indutâncias é algébrica e tem erro de primeira ordem no passo (medido em `tests/sep-line.test.mjs`: cai à metade com metade do `dt`).

**Barra (`busbar`; `bus(...)` é reservado na EVLM).** Só existe no desenho: todos os pinos são um nó por condutor. O descritor tem `tie: true`, `computeNets` (`document.js`) une os pinos em uma rede e `toNetlist` retira o componente; não há elemento, nó nem estado a mais. Como nos programas de sistemas de potência, o fio chega **direto à barra**, em qualquer ponto da grade de 10 px ao longo dela: não há pinos nem hastes desenhados e não se configura número de conexões. Para isso cada ponto da grade tem dois pinos ocultos no eixo da barra (`U<n>t`, que sai para cima, e `U<n>b`, para baixo; descritor `hidden` e `manual`), e quem clica na metade de cima ou de baixo da barra escolhe o lado. Um pino oculto só aparece como um anel enquanto é o alvo de um fio, não é escolhido sozinho no modo de seleção (arrastar a barra a move) e só entra na rede da barra quando há fio nele; o layout automático e o texto usam, de cada ponto da grade, só um dos dois (o `t` nos pontos pares, o `b` nos ímpares). O comprimento é o parâmetro `length` (px, múltiplo de 10, de 40 a 3000); a barra inserida pela paleta nasce com 120 px. Só existe esta forma: não há `taps`, `pitch` nem pinos `T1..Tn`, e os arquivos `.evlm` antigos não são mais lidos (os exemplos do repositório foram convertidos sem mudar a simulação, pois todos os pinos são o mesmo nó).
**Ramais (`phases` e `phase_tap`).** O parâmetro `phases` (`ABC` por padrão) diz quais fases existem em linha, chave de 3 ou 4 polos, bancos, `cpl_ac3`, falta e transformador; `phase_tap` começa um ramal numa rede trifásica. O núcleo comum ao editor, ao EMT e ao fluxo é `assets/js/editor/phase-sets.js`. Modelo e limites: [SEP-LATERALS.md](SEP-LATERALS.md).

**Arquivos de sinais** (categoria "Entradas e saídas de sinais"; `assets/js/fastsim/signal-file.js`).
- `from_file` (leitura): o botão nas propriedades lê um CSV, TSV ou texto em colunas (cabeçalho é ignorado; com `;` ou tabulação, a vírgula é decimal) e guarda a tabela no modelo (`fileData`, até cerca de 2 MB). `timeColumn` `yes`: a primeira coluna é o tempo, crescente; `no`: todas as colunas são sinais amostrados a cada `Ts`. `interp` `pwl` (linear) ou `steps` (degraus). Antes do primeiro instante vale a primeira amostra; depois do último, a última. A saída `y` é vetorial quando há mais de um sinal.
- **Vários arquivos para um bloco:** **Usar vários arquivos**, nas propriedades, passa a tabela para os arquivos do modelo (`model.files`) e cria um parâmetro com o nome do arquivo lido. **Adicionar arquivos…** põe mais opções. Como é um parâmetro, cada [cenário](#cenários) pode usar o seu arquivo. No `.evlm`, cada arquivo é uma cerca ` ```csv file=nome.csv ` e o bloco diz `file=<parâmetro>`, ou `file='nome.csv'` para ler sempre o mesmo. Um arquivo que um cenário usa não pode ser removido. Copiar o bloco para outro projeto não leva os arquivos. Dentro de um submodelo, `file` só aceita o nome de um arquivo do modelo principal. Teste: `tests/fastsim-csv-files.test.mjs`.
- `to_file` (gravação): a entrada `u` (vetorial com mais de um sinal) é registrada como um sinal; o CSV (`t` e uma coluna por sinal) é baixado ao terminar cada simulação (`save` = `on-run`) ou pelo botão (`button`). Só os blocos do diagrama principal baixam sozinhos.
**Desenhos RL e RC.** Indutor e capacitor têm o estilo de símbolo `series-rl` / `series-rc`: o elemento com um pequeno zigue-zague, que
representa a resistência série (parâmetro `rser`; o desenho não muda o circuito).

**Mecânica rotacional.** O fio mecânico é desenhado como um eixo (cinza grosso com alma escura) e não faz curva: a ligação exige pinos alinhados (mover um
componente de modo que o eixo entorte é desfeito, com o motivo; o eixo torto de um arquivo antigo fica vermelho tracejado, sem mudar a simulação); para virar, usa-se o `gearbox`. **Eixos no leiaute automático** (`assets/js/editor/auto-layout.js`, também nos submodelos): uma rede mecânica nunca recebe rótulos de rede (só se a pessoa a nomeou, como `namedNets`) e é sempre um fio reto: depois de posicionar e orientar, cada rede mecânica de dois pinos entre componentes colocados pelo leiaute tem o componente vizinho girado/espelhado (quando `orient` está ligado) e deslocado ao longo do eixo até os dois pinos ficarem alinhados e de frente, sem corpo no caminho; correntes de eixos e o `gearbox` de 90° seguem elo a elo. Se não couber (pinos de componentes fixos pelo `layout` ou pelo diagrama anterior, rede mecânica com três ou mais pinos) e a rede não chegar a um `gearbox`, o desenho é recusado com o erro `shaft-impossible` e o modelo fica em modo netlist, que simula; só os eixos ligados a um `gearbox` podem ter curvas ([VISUAL-EDITOR.md](VISUAL-EDITOR.md), *Regras por domínio nas edições*). Três componentes num eixo usam o segundo pino do componente do meio (`p2`). Alinhar eixos pode alongar ou cruzar fios das outras redes (a pontuação do leiaute penaliza eixo aberto, aviso e pino sobre fio de outra rede); na reconstrução do exemplo das três máquinas síncronas (netlist pura, símbolo da unidade com os pinos elétricos à direita) nenhum pino fica sobre fio; os tetos estão em `tests/editor-wire-*.test.mjs`. Teste: `tests/fastsim-shaft-layout.test.mjs`. Componentes: `shaft_torque` (torque
externo com a carcaça aterrada embaixo, a 90° do eixo; o eixo atravessa (`p` e `p2`, um deles pode ficar solto); `u` positivo acelera o eixo), `inertia` (roda no eixo; `p2` é o outro lado do mesmo eixo e pode ficar solto), `speed_meter` (no eixo,
aterrado do outro lado; `p2` como na inércia; saída `w` para cima), `torque_meter` (flange no meio do eixo, saída `T` para cima; mesmo sinal do `torque_sensor`), `gearbox` (ideal; a topologia é `angle`: `180`/`90` com ω(p) = N·ω(n); `split`, divisor de 3 eixos, também ω(p) = N₂·ω(q); `planetary`, planetário/diferencial com `p` = solar, `n` = braço, `q` = anelar e ω(p) + ρ·ω(q) = (1+ρ)·ω(n). Nos pares:
T(n) = N·T(p); entre `180` e `90` muda só o desenho; `invert` troca o sentido; `B` = atrito viscoso das engrenagens, referido ao eixo `p`, 0 = sem atrito), atrito viscoso em duas topologias: `bearing` (mancal, o padrão: o eixo atravessa `p`–`n`, carcaça aterrada; um dos lados pode ficar solto) e `friction` (amortecedor entre dois eixos, `n` solto = aterrado; arquivos antigos continuam iguais). Ao trocar o nível de modelagem de R, L ou C o valor é levado para o modelo não linear (curva reta de mesmo R ou C; `Lunsat` = `Lsat` = L) e de volta enquanto a curva não for editada. `torque_source`, `speed_sensor` e `torque_sensor` saíram da
paleta e continuam abrindo em modelos salvos.

## 14. Integração dos blocos `integrator` (ajuste `simulation.integration`)

Escolha em Simulação › Integração (texto: `simulation ... integration=rk4`); vale para todos os integradores (o método é configuração da simulação, não parâmetro do bloco): `tustin`, `euler`, `predictive`, `heun`, `rk4`, `rosenbrock`. Critérios (λ = autovalor mais rápido do laço de sinais, `dt` = passo):

| Método | Erro | Estabilidade | Tempo (avaliações do laço por passo) |
|---|---|---|---|
| `tustin` (padrão) | 2ª ordem; exato para entrada linear | `\|λ·dt\| < 2`; em laço de realimentação usa `predictive` (< 1) | 1 |
| `euler` | 1ª ordem | `\|λ·dt\| < 2` | 1 (o mais rápido) |
| `predictive` | 2ª ordem (`u_k ≈ 2u_{k-1} − u_{k-2}`) | `\|λ·dt\| < 1` | 1 |
| `heun` | 2ª ordem (preditor-corretor) | `\|λ·dt\| < 2` | 2 |
| `rk4` | 4ª ordem | `\|λ·dt\| < 2,78` | 4 |
| `rosenbrock` | 2ª ordem (ROS2, linearmente implícito) | L-estável: qualquer passo em laços lineares estáveis | n + 2 e um sistema linear n×n (n = estados dos integradores) |

`heun`, `rk4` e `rosenbrock` (`assets/js/fastsim/multistage.js`) avançam **juntos** todos os integradores que os usam: a derivada `F(t, x)` é a entrada desses integradores, avaliada reexecutando só os blocos do **laço de sinais** (caminho de uma saída de integrador até uma entrada de integrador) nos estados de cada estágio. Blocos amostrados (`Ts > 0`), redes elétrica/mecânica/térmica, sensores e blocos com saída não pura (`pwm`, `compare`, `relay`, `backlash`, `rate_limiter`, `dynamic_saturation`, `zoh`, `delay`, `dtf`, `dss`) mantêm o valor do passo (retenção de ordem zero). Um `script` com `Ts = 0` no laço é chamado a cada avaliação e não deve ter estado `persistent`. Sinais complexos usam Euler. Testes: `tests/fastsim-integrator-method.test.mjs` (ordem de precisão, limites de estabilidade, configuração, exemplo do pêndulo).

## 15. Medidas nos componentes e somador vetorial

- **`measure`** (como as sondas V/I das propriedades do editor SPICE): componente elétrico de dois terminais: `v` (V_<id> = tensão do 1º ao 2º terminal), `i` (I_<id> = corrente do 1º ao 2º terminal, por amperímetro inserido em série no 1º terminal) ou `vi`; **indutor e indutor saturável**: `l` (`<id>.iL`, corrente interna do ramo indutivo, a usada na energia magnética) e `il` (as duas); mecânico: `w` (W_<id>, velocidade do 1º terminal); térmico: `T` (T_<id>). Implementado em `withMeasures` (`model.js`) com sensores sintéticos que não aparecem no diagrama nem no Workspace (`__m*`). Com `i` ou `vi`, uma seta ao lado do corpo, do 1º para o 2º terminal, mostra o sentido positivo da corrente (`measureArrowGeometry` em `fastsim-view.js`; gira com o componente).
- **Cores dos fios**: por domínio (elétrico, mecânico, térmico) e, após executar, por dtype do sinal (real, bool, int, complex); vetores (largura > 1) ficam mais grossos. O runner devolve `sigInfo` (largura e dtype por sinal).
- **Rótulos**: um só tipo (`label`) liga redes do mesmo nome. Nome usado em redes de tipos diferentes (elétrica × sinal, domínios elétricos distintos) ou com dois drivers de sinal é erro, apontando o rótulo. `mux`/`demux` aparecem na paleta como **Agrupar** e **Separar**. Só sinais, com `as` = `vector` (padrão): juntam sinais escalares em um vetor numérico / extraem seus elementos. Com qualquer linha física (ou `as` = `bundle`) carregam um **feixe**, em que cada linha tem o seu tipo (elétrica `e`, mecânica `m`, térmica `t` ou sinal `s`), em ordem, guardado no parâmetro oculto `lines`. O tipo de cada linha é detectado (hook `adaptToConnection` do pacote) ao ligar o fio naquele pino; pino já ligado não muda e outro tipo é recusado (X vermelho). O feixe é desenhado com fio grosso (ex.: linha trifásica) e é só visual: `toNetlist` junta a linha *i* de todos os blocos de uma rede de feixe, e o simulador nunca vê o feixe. A porta de feixe tem domínio `b.<códigos das linhas>`: só feixes com as mesmas linhas, na mesma ordem, se ligam (X vermelho com o motivo nas demais ligações); rótulos podem nomear feixes. Os ids automáticos são `JN` (Agrupar) e `SP` (Separar). Os dois têm 30 px de largura (barra de 10 px e um passo de grade de fio de cada lado). Janelas flutuantes (inspetor e configurações da simulação) são arrastadas pelo título e redimensionadas.
- **`sum`**: `over=ports` (padrão, elemento a elemento entre as entradas) ou `over=elements` (uma entrada vetorial, a saída é o sinal vezes a soma dos elementos).

## 16. Configurações da simulação, pausa e modo contínuo

- A aba Simulação foi substituída por uma **janela de configurações** aberta pelo botão do relógio na barra (botão direito ou esquerdo), como no EEVL Spice: tempo final, passo, regra de integração (`simulation.integration`; o método **não** é parâmetro do bloco `integrator`), opções avançadas e o grupo **Execução** (Ao vivo, Simulação contínua, janela do osciloscópio, tempo real). Os botões da barra são relógio, executar, **pausar/retomar** e parar.
- **Pausa:** o motor roda como gerador (`simulateSteps` em `engine.js`, `simulate` o esgota) e cede o controle a cada ~30 ms (`onYield` do `runModel`); o Worker (`sim-worker.js`) atende `{type:'pause'}` / `{type:'resume'}` nessas folgas.
- **Simulação contínua** (`continuous: true`): sem tempo final; só saem fatias ao vivo (`onChunk`), nada fica gravado nem é plotado ao final (nem `post`); a figura mostra a janela das últimas `windowSec` (`createLiveBuffer({windowSec})`). *Tempo real* limita a velocidade ao relógio. Pare com o botão Parar.
- **Exemplos com comandos** (`run: liveRun(janela)` em `examples.js`): abrem já em Simulação contínua, Tempo real e modo Interagir, e basta ▶. Vale só para a aba do exemplo (`setTabRun`, em `app.js`): o que se muda nela não vira a escolha da pessoa, e as outras abas seguem como ela deixou.
- Rótulos LaTeX (`fastsim-tex.js`): `renderLatexSvg` devolve o SVG serializado; os glifos são pintados por `.fs-tex` em `fast-sim.css` (a CSP da página bloqueia estilos em linha).

## 17. Tipos de simulação (mesmos do EEVL Spice)

Na barra, o **ícone do tipo** escolhido abre a janela de configuração. Quatro botões com ícones (`sim-op`, `sim-dc`, `sim-ac`, `sim-tran`) escolhem o tipo; os campos de cada análise permanecem ao alternar. O rodapé oferece Fechar, e a execução fica no botão da barra. Os quatro tipos são:

- **Simulação no tempo**: a simulação no tempo, com as opções de execução (ao vivo, contínua).
- **Ponto de operação**: roda até o tempo final e lista no console o último valor de cada sinal escalar (regime permanente, se o tempo bastar).
- **Parameter Sweep (varredura de parâmetro)** (`runDcSweep`, `analysis.js`): um parâmetro do modelo vai de *início* a *fim* em *pontos* passos; cada ponto roda até o tempo final e grava o último valor das saídas (nomes de sinais gravados ou, vazio, as sondas); sai uma figura saída × parâmetro.
- **AC Sweep (varredura em frequência)** (`runAcSweep`): em cada frequência (escala logarítmica) soma-se uma senoide de amplitude `amp` ao sinal de uma saída de bloco (`Componente.porta`, `injectSine` em `model.js`) e mede-se o fasor das saídas (transformada de Fourier em períodos inteiros, depois de *períodos de assentamento*); sai o diagrama de Bode (ganho em dB e fase desenrolada). É a resposta do sistema simulado, com os blocos não lineares e amostrados incluídos; pontos com menos de 8 amostras por período ou mais de 3·10⁶ passos são pulados com aviso.

As configurações de DC e AC e o tipo ficam no navegador (`eevl-fast-sim-analysis`), não no modelo. O Worker atende `{type:'sweep', kind, spec, model}` e responde `{type:'sweepResult'}`. Teste: `tests/fastsim-labels-siginfo.test.mjs` (lag de 1ª ordem: −3 dB e −45° em 1/(2π) Hz).

### Switch: atraso de ligar e de desligar

**Topologias da chave** (escolhidas por ícone nas propriedades): NA (`switch`), NF (`switch_nc`) e comutadora (`switch_spdt`), todas bidirecionais e com um único comando; uma saída da comutadora pode ficar solta. NA e NF têm de 1 a 4 **polos** (`poles`; até três fases e neutro): `p`/`n`, `p2`/`n2`, `p3`/`n3`, `p4`/`n4`, todos com o mesmo comando ou, com `poleControl` = `vector`, cada um com o seu elemento do vetor em `g`; um polo sem uso pode ficar solto. `opening` = `zero` faz cada polo abrir no primeiro zero da sua corrente depois do comando (chave que passa a corrente a um par de SCRs em antiparalelo, o mesmo caminho da falta; `switchBank`/`arcPaths` em `model.js`, expandidos antes do grafo de sinais); com `common` e `immediate` (padrões) o elemento é o de sempre. Com três ou quatro polos há o perfil unifilar: portas `P` e `Q` e, com quatro, o neutro em `Pn`/`Qn`. `tdOn` é o atraso para **fechar** um contato e `tdOff` para **abrir**, valendo por contato: na comutadora, `tdOn > tdOff` cria tempo morto (as duas abertas) nas duas transições; o contrário sobrepõe os contatos.

O Switch tem os parâmetros `tdOn` e `tdOff` (s, padrão 0 = sem atraso). O comando é `g > 0,5`, a mesma regra da chave sem atraso (até a versão anterior o atraso usava `g >= 0,5`, e um comando de exatamente 0,5 ligava a chave só quando havia atraso); uma mudança dele chega à chave depois de `tdOn` (0 → 1) ou `tdOff` (1 → 0), contados em passos (`ceil(td/dt)`); uma mudança desfeita antes do fim do atraso é ignorada. O compilador coloca um bloco interno `gatedelay` entre o comando e a chave, só quando algum atraso é maior que zero (arquivos antigos e o padrão compilam como antes). O primeiro passo não tem atraso.

- **Nomes dos pinos do bloco `script`:** o bloco escreve, dentro do retângulo e ao lado de cada pino, os nomes dos parâmetros/saídas da assinatura da função (`function [y1, y2] = fn(u1, u2, t, ...)`): as primeiras `nin` entradas e as primeiras `nout` saídas; `varargin`/`varargout` interrompem a lista; sem assinatura legível, o bloco mostra `f(u)`. Sinais vetoriais (largura > 1 na última simulação, `sigInfo`) aparecem em **negrito**. Código: `assets/js/editor/domains/fastsim-script-pins.js` (`parseSignature`, `scriptPinLabels`); o app informa o texto das funções e as larguras com `setScriptPinInfo`. A atualização ocorre ao editar `functions` e ao terminar uma simulação.

## Modelos de componente na pasta do projeto (Buscar na pasta)

O FastSim **não** roda modelos Spice. Um arquivo `.json` com `"format": "eevl-fastsim-component"` (versão 1) dá a um diodo, IGBT ou MOSFET os valores do modelo de nível 2 ("basic"), com as duas temperaturas e **sem** consulta de tensão de porta:

```json
{"format": "eevl-fastsim-component", "version": 1, "kind": "igbt", "name": "FF300R12", "description": "opcional",
 "params": {"Vce0": 0.9, "rce": "4e-3", "Vf": 0.9, "rf": "3e-3", "Eon": 3.5e-3, "Eoff": 2.2e-3, "Err": 1.6e-3, "T2": 125, "Vce0_2": 1.0}}
```

`level`, `thermal` e `thermalNet` são reservados (identidade/ligação do bloco) e chaves desconhecidas são ignoradas. O botão "Buscar na pasta" (paleta e inspetor do bloco) lista os modelos do tipo certo; aplicar é uma única entrada de desfazer (nível `basic` + parâmetros). Código: `assets/js/fastsim/component-models.js`. Não confundir com `eevl-fastsim-model` (diagrama completo).

## 18. Espaço de estados não linear (`nlss`, estilo S-Function)

Bloco **"Non-linear state space"** (PT "Espaço de estados não linear", ES "Espacio de estados no lineal"), categoria **Scripts** da paleta, ao lado do bloco `script`. Tipo no motor e no texto: `nlss`. No espírito da S-Function do Simulink e do `NonlinearIOSystem` do python-control: o **solver integra os estados**; o usuário escreve só as duas funções, em EEVL Scripts (mesma linguagem e mesmo caminho seguro do bloco `script`: AST validada, Worker, sem `eval`).

| `domain` | equações | quando `f` e `g` rodam |
|---|---|---|
| `continuous` (padrão) | `ẋ = f(x, u, t, args…)`, `y = g(x, u, t, args…)` | `g` a cada passo `dt`; `f` a cada avaliação do solver (RK4: 4 por passo) |
| `discrete` | `x[k+1] = f(x, u, k, args…)`, `y = g(x, u, k, args…)` | nos instantes `offset + k·Ts` (`k = 0, 1, …`); a saída é segurada entre amostras, como em `dss` |

A face do bloco mostra só a equação padrão (`\dot{x}=f(x,u,t)`, `y=g(x,u,t)`; no discreto `x[k+1]=f(x,u,k)`, `y=g(x,u,k)`); `f` e `g` ficam no script `functions` do modelo (duplo clique no bloco abre `f`).

**Parâmetros.** `domain`; `nin` e `nout` (1–16: nº de portas `u1…` e `y1…`); `x0` (estado inicial, expressão; **seu comprimento é o nº de estados** `n`; vazio/`[]` não vale: use `0` para um estado); `fn` (função de estado, padrão `f`); `gn` (função de saída, padrão `g`; **vazia ⇒ `y = x`**, exige `nout = n`); `args` (lista de expressões do `init`, como no `script`, passadas depois de `t`: parâmetros editáveis do sistema); `feedthrough` (`no`|`yes`); só contínuo: `method` (`rk4` padrão, `heun`, `rosenbrock`, `euler`); só discreto: `Ts`, `offset`.

**Assinatura das funções.** `dx = f(x, u, t, a1, a2, …)` e `y = g(x, u, t, a1, a2, …)`: **as duas recebem os mesmos `args`** (declare-os em ambas, mesmo que `g` não os use). `x` e `u` chegam como número (largura 1) ou vetor coluna; `u` é a **concatenação das `nin` entradas** (cada porta pode ser escalar ou vetor); `f` devolve `n` elementos e `g` devolve `nout` elementos (cada saída é escalar). Valor não finito ou tamanho errado é erro com o nome da função e `t`. No discreto, o terceiro argumento é o **índice da amostra `k`** (não o tempo).

**Ir até a função.** Ao lado dos campos `fn` ("Função de estado f") e `gn` ("Função de saída g") do inspetor há um botão `</>` (só ícone) que abre Modelo › Scripts › *functions* com o cursor no nome da função e o editor focado; se a função ainda não existe, acrescenta um esqueleto com a assinatura certa (`dx = f(x, u, t[, args])`, `xn = f(x, u, k[, args])` no discreto, `y = g(...)`). O botão confirma os campos antes (como OK). Em tela de celular o inspetor fecha para mostrar o editor. O duplo clique no bloco continua abrindo `f`. As caixas de seleção ao lado dos campos são o "Mostrar na tela" comum a todos os blocos (escreve o valor do parâmetro junto ao símbolo). Código: `experiments/fast-sim/script-functions.js`.

**Feedthrough.** Por padrão (`no`) a saída só depende de `x`: `g` recebe `u = 0` e o bloco **não** entra na ordenação por passagem direta, de modo que `nlss` quebra laços algébricos como `integrator`/`tf`. Com `yes`, `g` vê `u` do passo e um laço fechado só por blocos com passagem direta é o erro habitual de laço algébrico. No contínuo com `yes`, dentro dos estágios do solver a saída `g` usa a entrada retida do passo (o bloco não é reavaliado no laço de estágios): prefira `no` quando a precisão da malha importa.

**Integração (contínuo).** `multistage.js` integra o `nlss` **junto** com os `integrator` multi-estágio: o laço de sinais é reavaliado nos estados de cada estágio (`F(t, x)`: saídas de `g`, blocos do laço, depois `f`), ZOH nas demais entradas, nas redes e nos blocos amostrados. O método é o do primeiro integrador multi-estágio do modelo (`simulation.integration`); sem integradores, é o `method` do primeiro `nlss`. Com `euler`, `xn = x + dt·f` (1ª ordem). `rosenbrock` estima o Jacobiano por diferenças finitas (`n + 2` avaliações de `f` e uma solução `n × n`), indicado para sistemas rígidos. Descontinuidades (atrito de Coulomb ideal, relé) dentro de `f` só são resolvidas ao nível de `dt`; prefira regularizar (`tanh(w/wc)`) ou usar `dt` pequeno. Funções com `persistent` não devem ser usadas em `f` no contínuo (chamada várias vezes por passo).

**Limites.** O bloco roda **só em JavaScript**: as funções são scripts do usuário, que não vão para os kernels Rust/WASM ([WASM-KERNELS.md](WASM-KERNELS.md) só cobre kernels numéricos fixos). Sinais de entrada complexos não são aceitos (as funções devolvem reais). Eventos de comutação (`switchingEvents`) tratam o `nlss` como bloco contínuo com extrapolação linear (como `tf`/`integrator`).

**Exemplos** (`experiments/fast-sim/examples/`): `nlss-pendulum.evlm` (pêndulo com atrito e degrau de torque), `nlss-van-der-pol.evlm` (ciclo limite, `gn` vazio) e `nlss-dc-motor-coulomb.evlm` (motor CC com atrito de Coulomb regularizado, aderência abaixo de `Tc·R/Ke`). **Testes:** `tests/fastsim-nlss.test.mjs` compara cada um com RK4 independente de passo fino (erro < 1e-8 nos casos de `dt` = 1 ms), o decaimento exato `e^{-t}` com `rk4`/`heun`/`rosenbrock`, a recursão discreta, o laço sem passagem direta, erros de entrada, texto `model … end` e a equação desenhada na face.

## Abrir por link

**⋯ → Abrir de link…** ou `experiments/fast-sim/?model=<link>` abre um `.evlm` de `raw.githubusercontent.com`, `gist.githubusercontent.com` ou
`cdn.jsdelivr.net`. O endereço da página do arquivo no GitHub também serve. Limite de 2 MiB, sem credenciais.

- **Codificar o link** (`encodeURIComponent`): `?model=https%3A%2F%2Fraw.githubusercontent.com%2Fautor%2Frepo%2Fmain%2Fresearch.evlm`.
- **Fixar o conteúdo:** o link com o *commit* no lugar do ramo e, no fim, `#sha256=<resumo>` (`%23sha256%3D…` depois de codificar). Outro conteúdo é
  recusado. Um resumo que ficou fora do link, por falta de codificação, também: o arquivo abriria sem ser conferido.
- **O que abre:** uma aba própria; o projeto aberto continua na dele. Nada do arquivo roda antes de Simular. Salvar grava uma cópia, e o arquivo de origem não muda.
- **⋯ → Compartilhar modelo…** monta esse link. Cole o endereço público do arquivo; a janela o lê e diz se ele abre e simula, se é o mesmo modelo que está aberto e se o endereço
  é fixo (tem o *commit*) ou acompanha um ramo ou uma tag. Só o endereço fixo oferece o `sha256`: num ramo, a próxima mudança quebraria o link. No GitHub, a tecla `Y` na
  página do arquivo troca o ramo pelo *commit*. Copia o link, um texto em Markdown para README e uma frase para artigo. Nada é enviado, e o documento aberto não muda.
- **Arquivos ao lado do modelo:** um modelo que usa outros (`component('cargas/rl.evlm')`) abre inteiro, igual por link e pela pasta aberta. Por link, eles vêm do mesmo repositório e da mesma revisão; num Gist, do próprio Gist.
  Ao abrir, entram no modelo como submodelos, num arquivo só ([evlm/README.md](evlm/README.md), «Um arquivo só»). Pela pasta, o que abre é uma cópia, `nome_completo.evlm`: Salvar não escreve sobre os arquivos da pasta.
  O que não foi encontrado é dito e continua como estava. Limites: 32 arquivos, 8 níveis, 2 MB cada. O `sha256` do link confere o arquivo principal; os outros são fixados pelo *commit*. Num Gist, ou com um ramo no link, os outros podem mudar: a página diz isso ao abrir, e **Compartilhar** não apresenta a versão como fixa.
- **Dados do trabalho…** (menu ⋯) grava no modelo aberto, ou no submodelo aberto, os autores (nome, instituição e ORCID), a versão, a licença e a publicação: linhas `authors`,
  `version`, `license` e `publication` do `.evlm` ([evlm/README.md](evlm/README.md), seção 2). Tudo é opcional, nada muda na simulação, e um campo vazio não é escrito. A janela confere só a
  forma do ORCID, do DOI, do ano e dos endereços; o EEVL não confere nem completa a autoria. Num modelo protegido, a janela não abre: a barra mostra os autores, e o botão Citar mostra tudo.
- **Citar** tem três partes quando o modelo traz esses dados: **o artigo** (`publication`), **o modelo** (`authors`, com a versão, a licença e o endereço de quem o abriu por link ou pelos
  exemplos) e **o simulador** (EEVL, com o DOI dele). Depois vêm os componentes com trabalho próprio. Uma citação completa em `references` com o mesmo DOI de `publication` é usada como a do artigo, como o
  autor a escreveu, e não se repete. O BibTeX, e a citação quando
  não há essa referência, são montados com os campos de `publication`, com os autores dela (`authors='Nome; Nome'`): quem fez o modelo pode não ser quem escreveu o artigo, e sem esse campo a citação sai sem autores. Sem esses dados, a janela é a de sempre.
- **Versões antigas:** um EEVL anterior a estas linhas recusa o arquivo que as tem (E102).
- **Registrar versão testada** (menu ⋯) grava no modelo `tested = eevl(version=…, date=…)` e todos os ajustes da simulação, também os iguais ao padrão. Só funciona depois de simular o
  modelo como ele está. A versão é a publicada no GitHub, com DOI no Zenodo (`assets/js/eevl-version.js`); como a página muda entre duas versões, a data completa a informação. Compartilhar
  avisa quando falta esse registro ou algum ajuste e leva a versão para o texto do artigo; a barra do modelo protegido a mostra, e diz quando a página é de outra versão. O registro não muda
  sozinho se o modelo for editado depois: simule e registre de novo.
- **Valores padrão dos componentes** não vão para o arquivo. Para que um modelo publicado não mude sem aviso, `tests/fastsim-defaults.test.mjs` falha quando um padrão existente muda ou some.
- **Ainda não há:** a forma curta `github:dono/repo@versão/caminho`, arquivos ao lado do modelo e outras origens
  ([plano](evlm/PLANO.md), etapas 14, 15 e 17).

Módulos: `assets/js/remote-file.js` (link e download, comum às bibliotecas `.evlib`), `assets/js/ui/open-link-dialog.js` e `assets/js/ui/share-link-dialog.js`. Testes:
`tests/remote-file.test.mjs` e `scripts/check-fastsim-link-browser.mjs`, com respostas simuladas.

## Modo protegido

Um modelo aberto por link, um exemplo do FastSim ou um projeto que o dono travou não muda por engano. O arquivo `.evlm` continua sendo um arquivo comum, que qualquer
pessoa pode editar fora daqui: a proteção não é segredo nem controle de licença.

| No modelo protegido | |
|---|---|
| Simular, navegar, abrir submodelos, ler scripts e texto, copiar, exportar | sim |
| Pôr e tirar as próprias sondas | sim; as do autor ficam. Tensão, velocidade, temperatura, sinais e a **corrente de indutor**, também em cada pino do indutor trifásico, lida dentro do motor. As outras correntes, torque e fluxo de calor pedem um sensor em série, que muda o circuito resolvido |
| Mudar um parâmetro com `open=true`, dentro de `min` e `max` | sim |
| Mudar tempo, passo e método | só com `open=true` em `transient(...)` |
| Circuito, desenho, outros parâmetros, scripts, texto, submodelos, desfazer | não; a página diz o motivo |

- **Estado**, na barra do cadeado: **Original publicado**; **+ medições** e **+ análise**, que não mudam o resultado do autor; **Parâmetros modificados**, em que o resultado pode não ser o publicado. Uma aba guardada por uma versão anterior da página mostra **Estado desconhecido** até **Restaurar**. Um cenário do autor é o original.
- **Outra versão do EEVL:** se o autor testou o modelo com outra versão, a barra diz qual é a desta página e dá o endereço da versão pedida (`EEVL_RELEASES`, em `assets/js/eevl-version.js`): onde ela ainda abre, quando está
  publicada, ou o arquivo dela no Zenodo. Se for mais nova que a página, pede para recarregar. O modelo nunca é simulado em outra versão sem aviso.
- **Criar cópia** abre outra aba, livre, com os valores e as sondas de quem lê. A cópia de um link leva no texto a origem e o `sha256`. O original segue protegido na aba dele.
- **Restaurar** volta ao modelo como foi aberto.
- **Minha análise** (aba Scripts) é o script de quem lê. Roda depois dos scripts do autor, a cada simulação e no ▶, a partir das variáveis que eles deixam e dos mesmos sinais. Tem figuras próprias (**A1**, **A2**…):
  `close all`, `clf` e `clear` só alcançam o que é dela. No Workspace, o que ela cria tem o tipo **Minha análise**, e uma variável do autor com outro valor aparece à parte, com o valor original na linha dela.
  Um erro nela não tira nada do resultado. Os arquivos que ela escreve só são baixados pelo ▶. Fica na aba do projeto e vai com **Criar cópia**; não entra no `.evlm`. Para isso, os scripts do autor rodam outra vez, sem mostrar nem salvar nada; se sorteiam números ou leem o relógio, valem os valores do resultado que está na tela.
- **Travar modelo** (menu ⋯) protege o projeto aberto, até **Destravar modelo**. Isso vale na aba e não vai para o arquivo.
- Os exemplos liberam todos os parâmetros do modelo principal; o circuito, os scripts e os ajustes da simulação ficam travados. Teste: `tests/fastsim-examples-open.test.mjs`.
- **O que o leitor pode mudar** (aba Modelo) marca os parâmetros e os ajustes da simulação, e grava `open=true` no texto.
- Salvar grava em arquivo do computador de quem lê, e nunca na origem.

Implementação: `experiments/fast-sim/protection.js`; `setGuard` em `assets/js/editor/commands.js` recusa todo comando do diagrama, de qualquer origem; o que não passa por comandos (tabelas,
scripts, texto, submodelos, ajustes) confere o cadeado na página. O EEVL Spice não usa a guarda. A análise do leitor é `runReaderScript`, em `assets/js/fastsim/runner.js`. Testes: `tests/fastsim-reader-script.test.mjs`, `scripts/check-fastsim-reader-browser.mjs`, `tests/fastsim-protected.test.mjs` e `scripts/check-fastsim-protected-browser.mjs`, que
compara o modelo antes e depois de cada tentativa.

## Cenários

Aba **Cenários**, à esquerda: conjuntos de valores dos parâmetros do modelo principal, e do tempo total, do passo e da decimação, para o mesmo circuito. Ficam no `.evlm` (`scenarios`, [linguagem](evlm/README.md)).

- **Salvar como novo cenário** guarda os valores atuais da aba Modelo. **Abrir** um cenário põe os valores dele no modelo. **Atualizar** grava os valores atuais no cenário aberto.
- **Um cenário guarda só o que varia.** Quando um parâmetro muda entre dois cenários, os anteriores passam a dizer o valor que tinham. Os outros parâmetros valem para todos; a aba avisa
  quando um deles mudou. **×** em «Valores que mudam» devolve um parâmetro ao modelo.
- **Componentes dentro e fora da simulação** também variam: desabilite um grupo de componentes ou um componente e salve o cenário. No `.evlm`, `disabled=['MRAC', 'R3']` diz os nomes; o
  que algum cenário lista está na simulação nos cenários que não o listam. Um grupo inteiro é escrito pelo nome dele. Abrir um cenário é um passo de desfazer para os componentes.
- Se os valores atuais não estão em nenhum cenário, abrir outro pede confirmação.
- **Simular:** no alto da aba, **Simular selecionados** roda os cenários marcados ao mesmo tempo, um Worker para cada, até o número de núcleos do computador (sem teto fixo; menos quando o navegador informa pouca
  memória). O ▶ de um cenário simula só ele. Cada um tem o seu circuito, scripts e figuras, e dá os mesmos resultados de quando roda sozinho. Um que falha não para os outros; o motivo aparece em Saída. Pausar e
  Parar valem para todos. Só na análise no tempo, sem o modo contínuo; a simulação RMS de uma região SEP ainda não entra em **Simular selecionados**.
- **Cada cenário guarda o resultado dele.** Abrir um cenário simulado traz o circuito, os sinais no Workspace, as figuras, as estatísticas e as verificações dele, sem simular de novo. A marca verde diz **simulado**;
  **resultado desatualizado**, que o modelo ou os valores mudaram depois (mover um componente não conta, e voltar ao valor anterior recupera a marca). Um cenário sem resultado limpa a tela do resultado do outro.
  Os resultados ficam na memória da aba do projeto, até 500 MB (menos com pouca memória); além disso, os mais antigos saem, com aviso. Um resultado que sozinho passa do limite não é guardado: fica só na tela, com aviso. Não vão para o `.evlm`, e fechar a página os perde.
- **Comparar** só acontece quando a pessoa pede: o botão (ou o menu) sobrepõe na aba Comparar os marcados já simulados.
- **Botão direito num cenário** (no celular, toque longo; ou **⋯**): simular, ver o resultado, comparar, salvar os sinais (CSV), as figuras (PNG) ou tudo numa pasta. **Salvar resultados** faz o mesmo com os marcados. Numa pasta,
  cada cenário ganha uma subpasta nova com `sinais.csv`, `figura-N.png`, `figura-N.svg` e os arquivos do script de saída; nada que já estava lá é alterado. Sem acesso a pastas no navegador, e no celular, sai um `.zip`.
  Na pasta e no `.zip` vai também `origem.txt`: modelo, autores, licença, trabalho, link e `sha256`, estado em relação ao original, versão do EEVL, cenário e valores, como estavam quando a simulação começou; se algo mudou depois, o arquivo diz. Um arquivo salvo sozinho sai sem ele.
- **Ligação com o artigo:** `shows=['Fig. 6', 'Tabela 5']` no cenário diz o que ele reproduz, e o cartão mostra. Um check com `scenario='nome'` só vale nele; com `match`, compara a curva simulada com os dados da
  figura guardados no modelo ([linguagem](evlm/README.md), `checks`). O cartão mostra quantas verificações passaram. `shows` e `checks` são escritos no texto do modelo.
- **Salvar resultados (CSV) ao simular** baixa `<modelo>-<cenário>.csv` com as sondas (ou, sem sondas, os sinais registrados).
- **No script de saída**, `scenario` é o nome do cenário (texto vazio quando os valores não são de nenhum): `writematrix([t v], [scenario '.csv'])`. Os arquivos que o script escreve
  (`writematrix`, `writetable`, `csvwrite`, `dlmwrite`) são baixados ao fim da simulação. O navegador pode pedir permissão para baixar vários.
- **Modelo protegido:** o leitor abre e simula os cenários do autor, também quando os parâmetros não têm `open=true`, e não os altera.
- **Arquivo de entrada por cenário:** o parâmetro que escolhe o arquivo de um `from_file` varia como os outros («Arquivos de sinais», «Vários arquivos para um bloco»).
- **Comandos gravados:** depois de uma simulação ao vivo com widgets de comando, a opção «Guardar os comandos da última simulação ao vivo», junto de **Salvar como novo cenário**, põe no cenário cada comando
  com o instante em que valeu (`commands`, até 2000; uma gravação que passa disso avisa e não é oferecida). Com «Salvar resultados (CSV)», o arquivo com o nome do cenário só sai de uma simulação que repetiu os comandos dele. Um modo contínuo parado à mão também serve: o tempo total do cenário passa a ser o instante da parada. Os comandos são repetidos quando a pessoa escolhe o
  cenário pelo nome (abrir, ▶ ou **Simular selecionados**), nunca só porque os valores coincidem ou o arquivo foi aberto. Na reprodução os widgets mostram os comandos e não aceitam outros; desmarque «Reproduzir
  os comandos gravados» para comandar ao vivo. Com o mesmo passo e o mesmo modelo, o resultado é o da simulação gravada; com outro passo, cada comando vale no primeiro passo a partir do instante dele. Os valores
  iniciais do Inspetor não mudam.
- **Fora da página:** `simulate('modelo.evlm', 'scenario', 'sombra')` no EEVL Scripts abre um cenário, com os comandos gravados ([SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md)).

**Quantos Workers ao mesmo tempo.** Ao lado de «Simular selecionados» há o campo «Threads»: o padrão é o número de threads do aparelho menos um (um fica com o sistema operacional), sem teto fixo (um computador de 22 threads começa em 21) e menos só quando o navegador informa pouca memória (até 4 GB); a pessoa pode baixar até 1 ou subir até threads − 1. O número mostrado é o que roda (`threadsToUse`, `scenario-runs.js`): os cenários além dele esperam e começam, em série, quando outro termina. Em lote de fluxo de potência os Workers são reaproveitados (partir um custa muito mais que o cálculo) e um cenário que não responde em 120 s falha sem parar os outros.

Código: `assets/js/fastsim/scenarios.js` (regras, sem DOM) e `experiments/fast-sim/scenario-panel.js`. `scenario-runs.js` cuida dos Workers; `scenario-results.js`, dos resultados e dos arquivos (`assets/js/zip-store.js`). Testes: `tests/fastsim-scenarios.test.mjs`, `tests/fastsim-scenario-runs.test.mjs`, `tests/fastsim-scenario-results.test.mjs` e `scripts/check-fastsim-scenarios-browser.mjs`.

## Grupos de componentes

Componentes que entram e saem juntos da simulação, como o controlador PI e o MRAC de um mesmo conversor. Um componente está em no máximo um grupo.

- **Criar:** selecione os componentes, botão direito, **Grupo de componentes › Novo grupo…**, e digite o nome. O mesmo menu põe a seleção num grupo que já existe, tira do grupo ou seleciona
  o grupo todo.
- **Ligar e desligar:** a lista fica no fim da aba Cenários, com uma caixa para cada grupo. Desligar o grupo desabilita os componentes dele
  ([Desabilitar um componente](VISUAL-EDITOR.md)); a caixa fica no meio-termo quando só parte está na simulação.
- O grupo é só um nome no componente (`group='MRAC'` no `.evlm`); não muda o circuito nem as ligações. Terra, desenho, texto e porta de submodelo não entram em grupo.
- Os cenários acompanham o novo nome de um grupo ou de um componente. Desfeito o grupo, passam a citar os componentes um a um. Um nome que não existe mais é avisado e ignorado.
- Num `for`, o grupo vale para todas as instâncias, na linha do `for`. Um submodelo tem os seus próprios grupos, que os cenários do modelo principal não controlam.
- Só no FastSim. Testes: `tests/component-groups.test.mjs` e `scripts/check-component-groups-browser.mjs`.

## Exemplos de referência

Os exemplos oficiais são a referência do simulador. `data/reference-examples.json` guarda, para cada um, o `sha256` do arquivo, a versão, a tolerância e de cada sinal, mínimo, máximo, média,
valor eficaz, último valor e a média em oito trechos iguais do tempo, que mostra quando as coisas acontecem. Cada um é simulado como ele abre. `tests/reference-examples.test.mjs` simula de novo e compara: reprova quando o arquivo muda e quando o resultado muda.

- **Um exemplo de referência não é alterado para esconder uma regressão.** Se o teste reprova depois de uma mudança no motor, a primeira hipótese é o motor.
- **Mudança de propósito:** `node scripts/reference-examples.mjs --update <id> --reason "por que mudou"`. Cria uma versão nova e registra a data, o motivo e o `sha256`; a anterior fica no `history`, e o arquivo dela, no histórico do Git.
- **Tolerância**, relativa ao maior valor do sinal: 1e-6, e 1e-3 nos exemplos com chaveamento, máquinas ou controle que comuta, em que uma diferença mínima muda o instante de uma comutação. Não vale como erro do modelo em relação à realidade.

## Execuções salvas e aba Compare

O botão **Salvar execução** guarda, só na memória da aba do projeto, uma cópia decimada (≤ 20 000 pontos por curva, envelope mín/máx preservado) dos sinais, do workspace e dos parâmetros escalares da execução (`assets/js/ui/saved-runs.js`). As salvas marcadas na lista aparecem tracejadas nas figuras. A estrela ★ marca a **referência**.

A lista **Execuções salvas** (renomear, ★, remover, limpar, contagem e tamanho) fica só na aba Comparar; o Workspace tem apenas o botão **Salvar execução**, na mesma linha das abas. A aba **Comparar** (ao lado de Workspace) mostra, por padrão, as **figuras** do painel Figuras (subplots, eixos e rótulos LaTeX) com as execuções marcadas sobrepostas: a atual em traço cheio e as salvas tracejadas, com a legenda `curva [execução]` (`Atual`, `Run 1`, `Run 2`…). Só se repetem curvas cujo nome é o de um sinal gravado (`compareFigureSpecs` em `compare-core.js`), menos nas execuções de cenários, que guardam as próprias figuras e repetem todas; as demais, como um gráfico x–y do script, aparecem só da execução atual. Abaixo vêm a referência (★ ou escolhida na lista), os parâmetros que diferem e as variáveis escalares do workspace (diferença e %, maiores mudanças primeiro). As **métricas de erro** não aparecem por padrão: o botão **Adicionar métrica** mostra um sinal à escolha, com a referência tracejada, a atual cheia e o erro `atual − referência` embaixo; **Remover métrica** as oculta de novo. A **métrica** vem de uma lista suspensa: erro máximo (com sinal), erro RMS ponderado no tempo e diferença do valor final. A referência é interpolada linearmente nos instantes da atual (retenção para sinais discretos), só para o cálculo, e a comparação vale na janela de tempo comum. O cálculo é puro e testável (`assets/js/ui/compare-core.js`, `tests/compare-core.test.mjs`); a tela está em `compare-panel.js`. Como as curvas salvas são decimadas, as métricas usam as curvas reduzidas. Overshoot e tempo de acomodação virão como novos itens da mesma lista; o Spice fica para depois.

**Execuções de outras abas.** As execuções continuam por aba, mas a aba **Comparar** também lista, só para leitura, as execuções salvas das outras abas abertas (rótulo `Execução (nome da aba)`; nomes de aba longos são cortados e nomes repetidos ganham um contador). A execução de outra aba aparece nas figuras como as demais, tracejada, nas curvas de mesmo nome; fechar a aba de origem a tira da lista. As execuções de uma região em modo RMS também podem ser salvas (`assets/js/fastsim/sep-rms-result.js`), com a variação do ângulo do rotor `X.d_delta`. Exemplo: `maquina-rede-falta-emt` e `maquina-rede-falta-rms` (docs/SEP-EMT-VS-RMS.md).

## Lista "Análises" do script de saída

No script `post` (FastSim) e no script final do EEVL Spice há o botão **Análises ▾**. Depois de uma simulação no tempo, ele oferece FFT, harmônicos e THD, medidas na janela (RMS, média, ondulação) e frequência do sinal. Cada item abre um formulário curto (sinal, janela de tempo, opções; a escala da frequência é linear ou log, e a amplitude é sempre linear) e **insere código pronto** no script, na posição do cursor se o editor estava com o foco, senão no fim. O código chama `fftplot`, `thd`, `winstats` e `sigfreq` ([SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md)); o cálculo está em `assets/js/core/spectrum.js`, o gerador de código em `assets/js/ui/analysis-snippets.js` e a interface em `assets/js/ui/analysis-menu.js` (compartilhada pelos dois aplicativos). Planejamento: itens de resposta ao degrau, potência, passa-baixa, Clarke/Park e espectrograma ficam para as próximas levas.

