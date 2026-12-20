# Proposta: modelos e componentes substituíveis no .evlm e no EEVL Scripts

Estado: **aprovada** (decisões na seção 12); implementação nas PRs da seção 11, empilhadas. **A feita:** `component(...)` com catálogo e
submodelos locais (`assets/js/evlm/resolve-models.js`, código E119, `tests/evlm-replaceable.test.mjs`). **B feita:** contrato de
portas e ciclos (E120). **C feita:** arquivos .evlm (`files.js`, `sha256.js`) e `component`/`ismodel` no EEVL Scripts. **D feita:** os exemplos
`examples/cargas_substituiveis.evlm` e `examples/controladores_substituiveis.evlm` e `tests/evlm-replaceable-examples.test.mjs`. Referência conceitual: `replaceable`/`redeclare` do
Modelica, adaptado à forma `nome = tipo(argumentos)` do .evlm (GRAMATICA.md) e ao que as PRs #539, #540 e #541 entregam no EEVL Scripts
(estruturas, `simulate`, `validate`, otimização).

## 1. O que existe hoje (ponto de partida)

- `param(...)` não tem `type=`: o tipo vem do valor padrão (número/matriz, texto, lógico, período), com `min`/`max`/`choices`/
  `structural` conferidos pelo validador (`validate.js`, `checkValues` e seção `parameters`). Valores de fora (`values` de
  `compileEvlm`) valem só para o modelo principal.
- Uma linha da netlist resolve o tipo pelo nome chamado, nesta ordem: biblioteca (`lib.x`), componente da linguagem (`script`,
  `simple_c`...), submodelo local, catálogo (`validate.js` `componentInstance`; `expand.js` `component`). O IR tem um modelo por
  **definição**; a instância de submodelo vira `origin: 'submodel'` e o Fast Sim achata a hierarquia (`fastsim/model.js`
  `flattenModel`, ids `X1/R1`), com estado próprio por instância (`persistent` por bloco, `static` do C por instância).
- Interface de um submodelo: a seção `ports` (`electrical`, `phasor`, `mechanical`, `thermal`, `input`/`output` com `size`/`type`,
  `enable`, `trigger`), conferida por `netRules` (E108 domínio, E118 tamanho/representação, E109 escalar/vetor...).
- `library('caminho.evlm')` é aceito na gramática, mas nenhum arquivo é lido ainda (etapas 14 e 15 do PLANO): o compilador recebe um
  único texto.
- No EEVL Scripts, `model` é palavra reservada para a futura linguagem de modelagem (`lexer.js`, `FUTURE_RESERVED`); `component` e
  `ismodel` estão livres.

## 2. Princípio

Um componente do catálogo é tratado como um modelo com uma interface (as portas do catálogo) e parâmetros. Um único mecanismo cobre
catálogo, submodelo local, arquivo e biblioteca: um **descritor** (de onde vem o modelo e com quais parâmetros) num **parâmetro do
tipo modelo**, usado por instâncias da netlist. A substituição acontece na elaboração (expand), antes de compilar para o Fast Sim;
nada muda durante a simulação.

## 3. Sintaxe no .evlm

### 3.1 O descritor: `component(...)`

```
component('resistor', R=10)              % do catálogo, com parâmetros
component(carga_rl, R=2, L=1e-3)         % submodelo local (nome sem aspas)
component('cargas/rlc.evlm', C=1e-6)     % arquivo .evlm da pasta (o modelo principal do arquivo)
component('controles.evlm#pi_discreto')  % um submodelo de um arquivo
component(lib.buck_stage)                % de uma library(...) declarada
component('mosfet', pins={p: d, n: s})   % mapeamento explícito: {porta da interface: porta do modelo}
```

Um nome só para tudo (decisão 1): `model` fica reservada para o futuro bloco `model ... end` do EEVL Scripts.

**Resolução sem ambiguidade.** A forma do primeiro argumento diz de onde vem o modelo, sem ordem de busca:

| forma | origem | exemplo |
| --- | --- | --- |
| texto terminado em `.evlm`, com `#submodelo` opcional | arquivo, relativo ao arquivo que declara | `component('cargas/rl.evlm')`, `component('ctrl.evlm#pi')` |
| texto começando por `#` | submodelo local do modelo principal | `component('#carga_rl')` |
| outro texto | tipo do catálogo | `component('resistor')` |
| nome sem aspas (só no .evlm) | submodelo local visível no escopo | `component(carga_rl)` |
| `lib.nome` sem aspas (só no .evlm) | modelo de uma `library(...)` | `component(lib.buck_stage)` |

Um tipo do catálogo e um submodelo local com o mesmo nome nunca se confundem: `'nome'` é o catálogo, `'#nome'` (ou `nome` sem aspas
no .evlm) é o submodelo. Um nome que não existe na origem que a forma indica é erro com sugestão (ex.: `'rl'` não é tipo do catálogo;
você quis `'#rl'`?), nunca uma busca em outra origem.

### 3.2 O parâmetro

```
parameters
  Load = param(component('resistor', R=10), label='Carga')
  SwitchModel = param(component('mosfet', pins={p: d, n: s}), interface=PowerSwitch,
                      choices=[component('mosfet', pins={p: d, n: s}),
                               component('igbt', pins={p: c, n: e}),
                               component('chaves/ideal.evlm')])
  Controller = param(component('controles.evlm#pi'), interface=Controlador)
end

model PowerSwitch          % só a interface: as portas que toda chave deste lugar oferece
  ports
    p = electrical()       % lado de cima (dreno, coletor)
    n = electrical()       % lado de baixo (fonte, emissor)
    g = input()            % comando
  end
end
```

O MOSFET do catálogo tem as portas `d`, `s`, `g` (e `j`, térmica e opcional) e o IGBT `c`, `e`, `g` (e `j`). Nenhum dos dois tem `p`
e `n`, então cada candidato diz como as portas da interface `PowerSwitch` chegam às suas: `pins={p: d, n: s}` no MOSFET e
`pins={p: c, n: e}` no IGBT. `g` tem o mesmo nome nos três e não precisa de mapeamento; `j` é opcional e fica sem ligar. O arquivo
`chaves/ideal.evlm` declara `p`, `n` e `g` e também dispensa `pins=`.

- O tipo **modelo** vem do valor padrão, como os outros tipos: não há `type='model'` (seria redundante).
- `choices` aceita descritores, com a semântica da seção 3.4; um valor fora da lista é E106 `badChoice`, como hoje.
- `interface=` (opcional) aponta um submodelo local sem netlist, só com `ports` (e, se quiser, `parameters` que o pai passa); sem ele,
  a interface é a do modelo padrão.
- `structural` não se aplica: um parâmetro de modelo é sempre estrutural.

### 3.3 A instância

```
netlist
  Q1 = SwitchModel(p=a, n=b, g=g1)     % o nome chamado é o parâmetro; as portas são as da interface
  Q2 = SwitchModel(p=b, n=gnd, g=g2)   % mesma definição, estado independente
  C1 = Controller(e=erro, u=duty, Ts=Ts)
end
```

O identificador (`Q1`), as ligações, o lugar na hierarquia, o layout e a orientação continuam do pai. Só a implementação muda. Várias
instâncias podem usar o mesmo parâmetro (as oito chaves de um DAB), e cada uma pode ter o seu (`SwitchHigh`, `SwitchLow`). Um parâmetro
de modelo com o mesmo nome de um tipo do catálogo ou de um submodelo é erro (sem ambiguidade na ordem de resolução).

### 3.4 `choices` com descritores

**Identidade.** Um descritor pertence às `choices` quando a **implementação** é a mesma de um candidato: a mesma origem e a mesma
referência resolvida (`catalog:mosfet`, `local:carga_rl`, `file:chaves/ideal.evlm#principal`, com o caminho normalizado em relação ao
arquivo que declara). Os parâmetros internos não entram na comparação: com `choices=[component('mosfet'), ...]`, os valores
`component('mosfet', Ron=0.05)` (no .evlm) e `component('mosfet', 'Ron', 0.05)` (no Scripts) são aceitos. Cada parâmetro interno
continua conferido sozinho (nome que o modelo tem, tipo, `min`, `max`, `choices` do `param` dele) e o modelo escolhido continua sujeito
ao contrato de portas (seção 5).

**Parâmetros do candidato.** Os parâmetros que um candidato traz (`component('mosfet', Ron=0.01)` dentro de `choices`) não são
herdados pelo valor escolhido: a lista diz quais implementações valem, não com que números. Quem quer um número comum a todos os
candidatos o escreve na instância (item 2 da precedência, seção 8) ou na `interface=`.

**Mapeamento de portas do candidato.** O `pins=` faz parte do jeito de encaixar a implementação na interface, e não do valor
escolhido. Por isso ele é reaproveitado: um descritor sem mapeamento próprio usa o `pins=` do candidato de mesma identidade. Assim, com
as `choices` do exemplo acima, o valor `{source: 'catalog', ref: 'igbt', params: {Vce0: 1.2}}` (ou
`component('igbt', 'Vce0', 1.2)` no Scripts) liga `p` a `c` e `n` a `e` sem repetir o mapeamento. O padrão segue a mesma regra.

**Ambiguidade e conflito:**

| Caso | Tratamento |
| --- | --- |
| Duas entradas de `choices` com a mesma identidade (`component('mosfet', pins={p: d, n: s})` e `component('mosfet', pins={p: s, n: d})`, ou a mesma repetida com parâmetros diferentes) | Erro na linha do `param` (E119): a lista não pode ter dois candidatos da mesma implementação, porque não haveria como saber de qual vem o mapeamento. |
| O descritor tem `pins=` e o candidato de mesma identidade também, e são iguais | Aceito (repetir o mapeamento não muda nada). |
| O descritor tem `pins=` e o candidato também, e são diferentes (mesmo que só numa porta) | Erro E119 com os dois mapeamentos, nunca uma fusão porta a porta nem a escolha silenciosa de um deles. |
| O descritor tem `pins=` e o candidato não | Vale o do descritor, conferido pelo contrato de portas. |
| Sem `choices` | Vale o `pins=` do descritor; sem ele, os nomes são comparados diretamente. |
| `pins=` que leva a uma porta que o modelo não tem, ou duas portas da interface à mesma porta do modelo | Erro E119 (o mapeamento precisa ser um para um). |
| Porta do mapeamento que não é da interface | Erro E119 com a lista das portas da interface. |

O mapeamento é sempre `{porta da interface: porta do modelo}`; as portas da interface que ele não cita são procuradas pelo mesmo nome.

### 3.5 O nome `pins`

`pins` é reservado **só dentro de `component(...)`**: ali, no .evlm (`pins={p: d}`) e no EEVL Scripts (`'pins', estrutura`), ele é
sempre o mapeamento de portas. Fora disso nada muda: um submodelo pode continuar tendo um parâmetro chamado `pins`, e os modelos que
já existem não precisam de nenhuma alteração (nenhum componente do catálogo tem um parâmetro com esse nome hoje).

Um parâmetro interno chamado `pins` do modelo escolhido recebe valor por um destes caminhos, nunca por `component(..., pins=...)`:

| Onde | Como |
| --- | --- |
| na instância, pelo pai (nível 2 da precedência) | `X1 = Load(p=a, n=b, pins=4)`: na instância, `pins` é um parâmetro como outro qualquer |
| no valor dado de fora (janela, linha de comando, AI Connection) | no campo `params` do descritor canônico: `{source: 'local', ref: 'banco', params: {pins: 4}}`; o campo `pins` do descritor continua sendo o mapeamento |
| no EEVL Scripts | no campo `params` do envelope: `B = component('#banco'); B.params.pins = 4;` (o conteúdo de `params` é conferido como qualquer parâmetro interno; `evlm`, `source` e `ref` continuam protegidos) |

Um `component(m, pins=4)` cujo `pins=` não é um mapa continua sendo erro (E119) com a mensagem que aponta esses três caminhos.

## 4. EEVL Scripts

```matlab
Q = component('mosfet', 'Ron', 0.05);                 % catálogo; o pins= vem do candidato de choices
ctrl = component('controles.evlm#pi', 'Kp', 0.1, 'Ki', 20);   % '#carga_rl' seria um submodelo do próprio buck.evlm
r = simulate('buck.evlm', 'SwitchModel', Q, 'Controller', ctrl);
[ok, problemas] = validate('buck.evlm', 'SwitchModel', Q);

p.L = 1e-3; p.Controller = ctrl;                      % também por estrutura
r = simulate('buck.evlm', p);

Q(1) = component('mosfet', 'Ron', 0.05);              % arrays de descritores
Q(2) = component('igbt', 'Vce0', 1.2);
Q(3) = component('chaves/ideal.evlm');              % os três estão nas choices de SwitchModel (seção 3.2)
for k = 1:3
    r = simulate('buck.evlm', 'SwitchModel', Q(k));
end
```

**Mapeamento de portas.** No Scripts o `pins=` é uma estrutura cujos campos são as portas da interface e cujos valores são textos com
as portas do modelo:

```matlab
pins.p = 'd';
pins.n = 's';
Q = component('mosfet', 'Ron', 0.05, 'pins', pins);
```

`'pins'` é reservado só entre os argumentos de `component` (seção 3.5). Sem `'pins'`, vale o mapeamento do candidato de `choices`
de mesma identidade, com as regras de ambiguidade e conflito da seção 3.4. Um valor que não é texto, ou uma estrutura com mais de um
elemento, é erro no próprio `component`, antes de qualquer simulação.

**Representação:** uma estrutura 1×1 com campos fixos (um envelope), para que arrays 1×N de descritores diferentes funcionem com as
estruturas da #539 (mesmos campos), com semântica de valor, `structuredClone` e `postMessage` sem nada novo:

| campo | conteúdo |
| --- | --- |
| `evlm` | marcador e versão, `'model/1'` |
| `source` | `'catalog'`, `'file'` ou `'local'` |
| `ref` | tipo do catálogo, caminho do arquivo (com `#submodelo` se houver) ou nome do submodelo |
| `params` | estrutura com os parâmetros internos (pode ser vazia; campos diferentes em cada elemento não importam, ela é um campo só) |
| `pins` | estrutura com o mapeamento de portas, `{porta da interface: 'porta do modelo'}` (vazia se não houver) |

`ismodel(x)` confere o envelope. No workspace o descritor aparece como uma estrutura, com
`ref` à vista. O envelope é validado no `simulate`/`validate`: `evlm`, `source` e `ref` alterados à mão (ou um campo a mais) dão erro
claro, nunca um modelo diferente em silêncio; `params` e `pins` são dados que o script pode mudar, conferidos como os de `component`. Nada de função, DOM ou objeto do solver dentro dele.

## 5. Contrato de portas

- A interface é a do `interface=` explícito ou, sem ele, a do modelo padrão, depois de resolvidos os parâmetros que definem portas e
  tamanhos (`portsFrom` do catálogo, `size` dependente de parâmetro).
- Para cada porta da interface, o modelo escolhido precisa ter a porta com o mesmo nome (ou a indicada em `pins=`) e: o mesmo domínio
  (elétrico, fasorial com a mesma representação, mecânico, térmico, sinal); a mesma direção (entrada/saída); o mesmo tipo (real,
  lógico, comando, conforme o que o compilador já distingue) e a mesma dimensão (escalar, vetor de n). Uma porta a mais no modelo é
  aceita se for opcional (como hoje: `out`, `enable`, `when=`); obrigatória e não ligada é E103.
- Não se compara nada de dentro: estados, componentes, topologia, ordem, código C, contínuo ou discreto.
- Nunca há conversão silenciosa de domínio, direção ou dimensão, nem correspondência por posição: nome igual ou `pins=` (o do
  descritor ou o do candidato de `choices`, seção 3.4). Para nomes diferentes sem mapeamento, o caminho é um submodelo adaptador.

## 6. Elaboração

1. Resolver os valores dos parâmetros de modelo do modelo principal: padrão, ou o descritor vindo de fora (`values`), conferido contra
   `choices` pela identidade da implementação, com o `pins=` do candidato quando o descritor não traz o seu (seção 3.4).
2. Carregar as definições necessárias (seção 7) e expandir cada uma pelo `expandEvlm` que já existe: um arquivo vira um modelo do IR
   com chave estável (`file:caminho#sub@sha256`), um submodelo local é o que já é, um tipo do catálogo é o que já é.
3. Na instância `Q1 = SwitchModel(...)`, trocar o tipo pela definição escolhida, como se o texto tivesse o nome do tipo: `origin`
   `catalog` ou `submodel`, com `via: 'SwitchModel'` guardado para o editor e para as mensagens. Não há substituição de texto: a troca é
   no IR, e o resto (validador de rede, `compileIr`, `flattenModel`) não muda.
4. Conferir a interface (seção 5) e os parâmetros (seção 8). Cada instância continua sendo uma instância no Fast Sim: estado próprio.
5. Um submodelo escolhido pode ter os seus parâmetros de modelo (aninhamento). A resolução segue em profundidade, com uma pilha de
   arquivos/definições: um ciclo é erro com a cadeia inteira (`buck.evlm → ctrl.evlm#pi → buck.evlm`).

O validador (AST) e o expand (IR) hoje resolvem submodelos de formas diferentes (escopo vs. lista global); a resolução nova fica num
módulo só (`assets/js/evlm/resolve-models.js`), usado pelos dois.

## 7. Arquivos e dependências

- Um **resolvedor** síncrono `resolve(caminho, deArquivo) -> texto` entra em `compileEvlm`/`validateEvlm`/`runEvlm` como opção. O
  mesmo resolvedor serve depois para `library('caminho.evlm')` (etapa 14), sem um segundo mecanismo.
- Caminhos relativos ao arquivo que os declara; subpastas e bibliotecas do projeto pelas regras de arquivos que já existem (pasta aberta
  do EEVL Scripts / Fast Sim); nada de backend nem acesso fora da pasta; links (etapa 15) ficam para depois.
- Como compilar é síncrono e ler arquivos não é, há uma pré-passagem assíncrona: lê o texto principal, acha os `component('...evlm')`
  e `library(...)`, lê esses arquivos e repete até fechar (com limite de arquivos e de profundidade), e só então compila com o mapa
  pronto. Assim funcionam nomes de arquivo decididos na execução do script e escolhidos dentro de laços: quem lê é a página, na hora do
  pedido, não o tradutor.
- No EEVL Scripts, o pedido de `simulate` leva os descritores; a página (exec/evlm-host.js) faz a pré-passagem na pasta aberta.

## 8. Parâmetros internos e precedência

Do mais fraco ao mais forte, para um parâmetro `X` do modelo escolhido (decisão 2):

1. o padrão do próprio modelo;
2. o que o pai escreve na instância (`C1 = Controller(..., Ts=Ts)`);
3. o que o descritor traz (`component(..., Ts=1e-4)`): o descritor é a escolha mais específica, feita por quem escolheu o modelo;
4. no EEVL Scripts, o descritor é montado pelo script: as sobrescritas do script são o item 3. `simulate('m', 'Controller', ctrl)`
   não tem outro nível.

Um nome que o modelo escolhido não tem, seja no descritor, seja na instância do pai, é erro com o caminho da instância (nunca ignorado).
Para o pai passar um parâmetro a qualquer modelo que entre no lugar (um `Ts` comum, por exemplo), ele é declarado na `interface=`;
todo candidato precisa aceitá-lo.

## 9. Diagnósticos

Mensagens nos três idiomas, com o caminho da instância (`Q1`, `X2/C1`) e, quando houver, arquivo, linha e coluna: modelo inexistente,
arquivo não encontrado, componente desconhecido (com sugestão), porta ausente, porta incompatível (domínio, direção, tipo ou dimensão,
com os dois lados), parâmetro interno inexistente, valor inválido, fora das `choices`, candidatos repetidos em `choices`,
mapeamento de portas em conflito com o do candidato (os dois mapeamentos), dependência circular (cadeia inteira),
referência hierárquica invalidada (uma medição ou `probe` do pai que apontava para dentro da implementação antiga) e modelo que o motor
não simula (E116, como hoje). Códigos novos na faixa dos existentes; `validate()` faz tudo isso sem simular.

## 10. Impacto

- **Formato .evlm:** só acréscimos; modelos atuais não mudam. **IR/JSON:** parâmetros com `kind: 'model'` e o descritor canônico
  (`{source, ref, params, pins}`); instâncias com `via`; `models` com as definições de arquivo por chave estável; `dependencies` com
  caminho e `sha256` de cada arquivo lido. `docs/evlm/IR.md` e `catalog.json` atualizados.
- **Pré-compilação futura:** parâmetro de modelo é sempre estrutural (`classifyChange` já trata instância de submodelo como estrutural).
  A chave de cache futura: hash do texto principal, dos arquivos dependentes (transitivos), dos descritores canônicos, dos parâmetros
  estruturais, das variantes, do C e da configuração. Nada de cache nesta série; o desenho só garante que a chave existe.
- **Paralelo futuro:** o descritor é dado puro (vai a um Worker sem perda), e cada execução já começa do estado inicial (teste A, B, A
  da #541). `parfor` com `simulate` e descritores como entrada: feito (etapa 8 do PLANO, docs/SCRIPT-PARFOR.md).
- **Editor gráfico (depois):** nas propriedades de um componente, "modelo fixo" ou "definido por parâmetro" (nome e padrão). O símbolo
  externo vem da interface (o `external` do submodelo de `interface=`, ou o gerado pelas portas), não do desenho interno do modelo
  escolhido; o layout é por identificador de instância e não muda na troca.

## 11. Entregas

| PR | Conteúdo |
| --- | --- |
| A (feita) | `component(...)` e parâmetros do tipo modelo no .evlm: gramática, validador, IR, `choices`, `interface=`, `pins=`; catálogo e submodelos locais; o descritor pela AI Connection. Arquivos (`'x.evlm'`) dão E119 até a C. |
| B (feita) | Resolução, instanciação e validação: módulo único de resolução, contrato de portas (domínio, direção, `size`, `type`, `representation`, portas que faltam e obrigatórias a mais, conferido também no padrão e em cada candidato de `choices`, que também precisa existir e ter os parâmetros que escreve; por instância, com os parâmetros efetivos e as contas calculadas na elaboração), interfaces abstratas (sem conectividade interna, sem servir de implementação, saídas exigidas presentes), `interface=` pedida quando as portas do padrão dependem da simulação, ciclos com a cadeia inteira (E120). |
| C (feita) | Arquivos e EEVL Scripts: resolvedor e pré-passagem (base também da etapa 14), `component`/`ismodel` no Scripts, descritores em `simulate`/`validate`, otimização sobre parâmetros internos. |
| D (feita) | Exemplos (comparação de cargas; comparação de controladores) e testes de integração: A → B → A com modelos estruturalmente diferentes, igualdade com o circuito equivalente montado à mão, troca de arquivo de dependência entre execuções. |

Cada PR com testes nos dois modos, `node scripts/check.mjs`, a suíte e o navegador, sem merge automático.

## 12. Decisões aprovadas (revisão da #542)

1. **`component(...)`** é a função única, no .evlm e no EEVL Scripts, para catálogo, submodelos locais e arquivos; `ismodel(x)` no
   Scripts. `model` continua reservada no EEVL Scripts para o futuro bloco `model ... end`. A resolução entre catálogo, submodelo local
   e arquivo segue a forma do argumento (tabela da seção 3.1).
2. **Precedência** dos parâmetros internos, do mais fraco ao mais forte: padrão do modelo escolhido, valor dado pelo modelo pai na
   instância, valor explícito do descritor `component()`.
3. **`interface=`** aponta um submodelo local só com declarações de portas (e, se quiser, parâmetros que o pai passa), como contrato.
   Sem `interface=`, o contrato é inferido do modelo padrão quando possível; quando não é (por exemplo, portas cujo tamanho depende de
   um parâmetro que só o modelo escolhido define), o validador pede o `interface=` com uma mensagem própria.
4. **`choices` por identidade da implementação** (revisão seguinte da #542): um descritor pertence às `choices` quando a origem e a
   referência resolvida são as de um candidato; os parâmetros internos podem ser sobrescritos e continuam com as suas validações e o
   contrato de portas. O `pins=` do candidato é reaproveitado por um descritor sem mapeamento próprio; candidatos repetidos e
   mapeamentos diferentes são erros (tabela da seção 3.4). No Scripts, o mapeamento é uma estrutura (`pins.p = 'd'`) passada como
   `'pins'` a `component`. `pins` é reservado só dentro de `component(...)`; um parâmetro interno homônimo continua permitido e recebe
   valor pela instância ou pelo campo `params` (seção 3.5).
