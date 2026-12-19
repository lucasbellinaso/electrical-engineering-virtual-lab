# Linguagem textual do simulador rápido (front-end `model … end`)

Estado: **experimental, implementado na `main`** em `assets/js/fastsim/text-model.js` (PR #190). É um **front-end textual** do formato
`eevl-fastsim-model` ([FAST-SIM.md](FAST-SIM.md) seção 3): o texto compila para o mesmo JSON (forma `netlist`, seção 9) e um impressor faz o
caminho inverso. **O motor não muda**: tudo que o texto expressa já existia no JSON. Parte da proposta preliminar da PR #27
(`docs/MODELING-LANGUAGE.md` e `docs/NETLIST-GENERALIZADA.md` do ramo `docs/eevl-language-design`) e a adapta ao que o EEVL Scripts implementa
([SCRIPT-GRAMMAR.md](SCRIPT-GRAMMAR.md), [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)); divergências na seção 8.

## 1. API

| Função | Descrição |
|---|---|
| `parseModelText(text, {lang, validate})` | `{ok, model, errors:[{line, col, endLine, endCol, code, message}], warnings}`. `lang`: `en` (padrão), `pt-BR`, `es`. Erros de sintaxe, tipo/porta/parâmetro desconhecidos e sintaxe dos scripts; avisos: resultado de `validateModel` (porta não conectada…), mapeados para a linha da instância. |
| `printModelText(model, {wires})` | JSON → texto (diagrama: netlist derivada da conectividade + `layout`; com `wires: true` também a seção `wires`, seção 10). |
| `mergeTextIntoModel(model, parsed, {router})` | Aplica o texto a um modelo existente (política da seção 7). Não altera os argumentos. Retorna `{model, mode, topologyChanged, changes, layout:{placed, netsRouted, labelsAdded}, warnings}`. |
| `sameTopology(netlistA, netlistB)` | Mesmas instâncias, tipos e conectividade (nomes de rede livres; redes de referência fundidas). |

Nada é executado: scripts embutidos são texto do EEVL Scripts, checados só com o parser (`assets/js/script/parser.js`); a execução continua no
runner (Worker, Blob URL, sem `eval`).

## 2. Gramática (EBNF)

Comentários `%` até o fim da linha (fora de aspas). Espaços e quebras de linha são livres, exceto onde indicado "por linha".

```ebnf
file        = model ;
model       = "model" name [ "(" header-list ")" ] EOL { item } "end" ;
name        = ident-ext | string ;                 (* ident-ext: letras, dígitos, "_", "." e "-" *)
header-list = header-item { "," header-item } ;
header-item = ident                                (* porta, elétrica por padrão *)
            | ident "=" literal ;                  (* parâmetro com padrão: igual a uma linha de `parameters` *)
item        = prop | ports | constants | parameters | states | script | netlist
            | simulation | analysis | layout | wires | drawings | external | model ;      (* `model` interno = submodelo; um nível *)
prop        = "name" text EOL | ("title" | "description") lang text EOL ;
ports       = "ports" EOL { kind port-decl { "," port-decl } EOL } "end" ;
kind        = "electrical" | "mechanical" | "thermal" | "input" | "output" ;
port-decl   = ident [ "=" net ] ;                  (* rede da porta; padrão: a rede de mesmo nome *)
constants   = "constants" EOL { ident "=" literal EOL } "end" ;
parameters  = "parameters" EOL { ident "=" literal [ "%" [ "[" unit "]" ] description ] EOL } "end" ;
states      = "states" EOL { ident "=" expr EOL } "end" ;     (* expr: texto do EEVL Scripts (init) *)
script      = ("init" | "functions" | "post") EOL raw-script "end" ;
raw-script  = texto do EEVL Scripts até o `end` que fecha a seção (ver seção 4) ;
netlist     = "netlist" EOL { instance } "end" ;
instance    = (ident | string) "=" type "(" [ arg { "," arg } ] ")" [ ";" ] EOL ;
type        = ident [ "." ident ] ;                (* tipo da seção 4 de FAST-SIM.md, ou `sub.<chave>`, ou <chave> do submodelo *)
arg         = [ ident "=" ] value ;                (* posicionais antes dos nomeados *)
value       = net | expr | text ;                  (* porta -> rede; parâmetro -> expressão; parâmetros de texto -> 'texto' *)
net         = ident | integer | string ;           (* "0" e "gnd" = referência *)
simulation  = "simulation" { ident "=" (number | "true" | "false") [","] } EOL      (* uma linha *)
            | "simulation" EOL { ident "=" ... } "end" ;                              (* ou em bloco *)
layout      = "layout" EOL { (ident | string) "at" "(" number "," number ")" [ "rot" number ] [ "mirror" ] EOL } "end" ;
analysis    = "analysis" EOL { ("type" "=" ("op"|"dc"|"ac"|"tran") | ("dc"|"ac") { ident "=" (number | text | word) }) EOL } "end" ;   (* só no modelo principal *)
drawings    = "drawings" EOL { drawing EOL } "end" ;
drawing     = (ident | string) "=" kind "(" [ ident "=" dvalue { "," ident "=" dvalue } ] ")" "at" "(" number "," number ")" [ "rot" number ] [ "mirror" ] ;
kind        = "pen" | "highlight" | "line" | "arrow" | "box" | "circle" | "image" | "note" ;
dvalue      = number | "true" | "false" | text | "[" number number { ";" number number } "]" | "[" text { ";" text } "]" ;
external    = "external" EOL { "port" ident ("left"|"right"|"top"|"bottom") [ integer ] EOL
                              | "symbol" "label" text EOL } "end" ;
literal     = number | "inf" | "pi" | "[" matriz "]" ;       (* como `parseLiteral` de model.js *)
text        = "'" ... "'" | '"' ... '"' ;                    (* aspa duplicada escapa a aspa *)
```

Seções repetíveis: só `title`/`description` (por idioma) e `model`. As demais aparecem no máximo uma vez por modelo.

### Instâncias

- Em `points(y=ref, t=[0 1], values=[400 800])`, `y` é a porta de saída e `values` representa o parâmetro JSON `params.y` da tabela.
- No `harmonic_meter` com `f1pin=1`, `f1=` é o pino de entrada da frequência; a frequência nominal (parâmetro `f1`) se escreve `f1nom=` (aceito também sem `f1pin`).
- `R1 = resistor(p=a, n=b, R=1e3)`; posicional na ordem declarada: portas e depois parâmetros do descritor, `R1 = resistor(a, b, 1e3)`
  (como `R1 = Resistor(p,n,R)` da PR). O impressor escreve sempre a forma nomeada e **omite parâmetros iguais ao padrão** do descritor.
- Chaves de portas e de parâmetros são distinguidas pelo tipo (portas do descritor/`portSpecs`; `sum` usa `signs`, `mux`/`demux` usam `n`,
  `script` usa `nin`/`nout`). Chave desconhecida é erro com linha e coluna. Sem `nin`/`nout`, a contagem sai do maior pino numerado escrito:
  `script(u1=a, u2=b, y1=c)` vale `nin=2, nout=1` (antes valia 1 e `u2` era recusado). O `gearbox` usa `angle` (`split` e `planetary` têm o pino `q`).
  Também decidem portas: `rms_mean` usa `outputs` (`both` padrão, `rms`, `mean`; sem o parâmetro vale `both`, então `rms_mean(u=x, rms=r)` antigo continua válido), `power_meter`/`power_split`/`harmonic_meter` usam `input`, `mode`, `method` e `show_<saída>`, `voltmeter` usa `grounded`.
- Valor de parâmetro numérico = **expressão em texto do EEVL Scripts**, guardada como string (avaliada depois do `init`): `V=Vdc`, `R=Rs*2`,
  `value=[1 2; 3 4]`. A forma entre aspas (`V='Vdc'`, da proposta) é aceita e equivale à sem aspas. Parâmetros de texto (`STRING_PARAMS`: `name`,
  `fn`, `state`, `signs`, `op`, `mode`, `portKind`, `to`, `round`, `dtype`) usam aspas: `name='vout'`, `fn='foc'`.
- Redes: identificador, número ou texto entre aspas; `0`/`gnd` são a referência. Em submodelo, as portas `vin, g, …` são nomes de rede locais.
- Submodelos: `X1 = sub.buck_stage(vin=n1, g=gate, vout=n2, gnd=0, Lbuck=2e-3)` (ou `X1 = buck_stage(...)`); as chaves de porta vêm do cabeçalho do
  `model buck_stage(vin, g, vout, gnd)` interno, os parâmetros de `parameters`. Instâncias aninhadas dentro de submodelos usam a biblioteca da raiz
  (como no motor).
- `type` `port` não é escrito como instância: as portas externas são o cabeçalho + `ports` (geram componentes `port` com id `PORT_<nome>`).

## 3. Exemplo

```
model rl_pi
  parameters
    R = 2          % [ohm] load resistance
    Kp = 20        % [V/A] proportional gain
  end
  init
    Ts = 1e-4;
    Kpi = [Kp 4000 Ts -50 50];
  end
  functions
    function v = picur(i, iref, t, P) persistent xi = 0 ... end
  end
  netlist
    Vs  = vcontrolled(p=a, n=0, u=vcmd, gain=1)
    R1  = resistor(p=a, n=b, R=R)
    AM1 = ammeter(p=b, n=c, i=iload)
    L1  = inductor(p=c, n=0, L=5e-3)
    CTL = script(u1=iload, u2=iref, y1=vcmd, nin=2, nout=1, fn='picur', Ts=Ts, args='Kpi')   % args: expressions of the init workspace appended to the call; state= (legacy S vector) still accepted
    P1  = probe(u=iload, name='i')
  end
  post ... end
  simulation tStop=0.02 dt=1e-5 decimation=5
  layout
    Vs at (100, 120) rot 90
  end
end
```

Completo e executável em `experiments/fast-sim/examples/rl-pi.evlm` (menu Exemplos da página; os exemplos de texto são lidos no navegador).

Em todo bloco que pode ser discreto, menos o `sampler`, `Ts=-1` herda o período de amostragem do bloco anterior (a caixa **Herdar** do inspetor): `D1 = delay(u=s, y=d, Ts=-1)`. Regras e erros em [FAST-SIM.md](FAST-SIM.md), "Ts herdado".

O bloco **Non-linear state space** (`nlss`, [FAST-SIM.md](FAST-SIM.md) seção 18) se escreve como qualquer outro: `NL = nlss(u1=u, y1=th, y2=w, nin=1, nout=2, x0=x0, args='par')`, com `fn='f'` e `gn='g'` (padrões) nomeando funções de `functions`; `domain='discrete'` + `Ts=…` para o modo discreto. Exemplos: `nlss-*.evlm`.

## 4. Scripts embutidos

`init`, `functions` e `post` são texto do EEVL Scripts **verbatim**. O fim da seção é o primeiro `end` fora de bloco: o analisador usa o **lexer do
EEVL Scripts** (`tokenize`) e conta `if/for/while/switch/parfor/function` (+1) e `end` (−1); `end` dentro de índice, strings e comentários não contam.
Regra de recuo: o impressor recua o corpo em 2 níveis; o leitor remove o **prefixo de espaço em branco comum** a todas as linhas não vazias e os
espaços/linhas finais. Logo `print(parse(print(m)))` é estável e os scripts voltam idênticos desde que o recuo mínimo original seja 0. Erros de sintaxe do script (parser do EEVL Scripts) aparecem com a
linha/coluna do texto; erros de variável indefinida não são checados (dependem do workspace). `model` e `classdef` continuam palavras reservadas **dentro dos scripts**
(`reservedWord`), como no EEVL Scripts.

## 5. Mapeamento texto → JSON

| Texto | Campo JSON |
|---|---|
| `model Nome` / `name '…'` | `name` (submodelo: a chave em `submodels`; `name` só se diferir) |
| `title en '…'`, `description pt-BR '…'` | `title.<lang>`, `description.<lang>` |
| `constants` | `constants` (número ou matriz `number[][]`) |
| `parameters`, `x = 5 % [V] texto` | `parameters.x = {value, unit?, description?}`; `par=val` do cabeçalho também |
| `states` | `states` (expressões em texto) |
| `init` / `functions` / `post` | `scripts.init/functions/post` |
| `netlist` | `netlist.components[{id, type, params, ports}]` (parâmetros como strings; tipo de submodelo `sub.<chave>`) |
| cabeçalho `(p, n)` + `ports` | componentes `port` (`params.name`, `params.portKind` `e|m|th|in|out`), submodelos |
| `simulation k=v …` | `simulation` (só as chaves escritas; o app completa com os padrões) |
| `layout` | campo extra `layout: {id: {x, y, rotation, mirror}}` (ignorado pelo motor) |
| `external` | `external.ports[{id, side:l|r|t|b, order}]`, `external.symbol.label` |
| `model X(...) … end` interno | `submodels.X` |

Impressão a partir de um `diagram`: `computeNets` dá a conectividade; as redes ganham nomes estáveis: `0` (terra elétrico; `gnd_m` mecânico, `gnd_th`
térmico — redes distintas com terra viram uma só, que é a referência), o nome da porta externa, o nome de um rótulo de rede (`net_label`/`goto`/`from`), senão
`n1, n2…` na ordem de aparição. Rótulos e fios não aparecem; o `layout` traz posição, rotação (graus) e espelhamento dos componentes.

## 6. Palavras reservadas para o futuro

`equations`, `every`, `der`, `next` (e `classdef`) são reconhecidas só para dar o erro **"'x' is reserved for future versions … not supported yet"**
(sempre com linha/coluna): como seção do modelo, ou `der(...)`/`next(...)` na netlist. Não há equações acausais, derivadas nem tarefas periódicas no texto:
o comportamento vem de blocos (`integrator`, `tf`, `script`…) e scripts, exatamente como no JSON.

## 7. Política de ida e volta (aba Texto da página)

- **Gerar do diagrama** escreve o texto do modelo atual. **Aplicar texto** lê o texto e atualiza tabelas, scripts, simulação, `external` e submodelos.
- Texto com **a mesma topologia** (mesmas instâncias, tipos e conectividade; nomes de rede livres): o `diagram` é **mantido** e só recebe os parâmetros e as
  posições/rotações do texto (`mode: 'patched'`; fios, junções e rótulos intactos).
- Topologia diferente (instância criada/removida, tipo alterado, ligação trocada): a **netlist do texto manda** e o diagrama é **refeito de forma incremental**
  pelo auto-layout compartilhado (`assets/js/editor/auto-layout.js`, adaptador `assets/js/fastsim/netlist-diagram.js`; método e métricas em
  [VISUAL-EDITOR.md](VISUAL-EDITOR.md) "Auto-layout") e `mode: 'relaid'`: componentes existentes mantêm posição (a seção `layout` do texto vence), redes
  inalteradas mantêm fios, junções e rótulos, componentes novos são colocados perto dos vizinhos e só as redes afetadas são re-roteadas. O resultado é
  verificado com `computeNets` do editor (conectividade idêntica à do texto; senão lança e o modelo cai em `mode: 'netlist'` com aviso, sem diagrama). A
  página não pede mais confirmação; mostra "Diagrama atualizado: N componente(s) posicionado(s), M rede(s) re-roteada(s)".
- Terra: nós `0`/`gnd`/`GND` (e nós com componente `ground`/`mech_ground`/`thermal_ground`) ganham um símbolo de terra por pino; instâncias de terra do texto
  são reutilizadas, e `sameTopology` ignora símbolos de terra (o diagrama sempre desenha um por pino). Redes de um só pino não entram na assinatura.
- Modelos só em texto (exemplo `rl-pi`, arquivos `.evlm`) recebem um diagrama gerado (`mode: 'generated'`; o `layout` do texto, se houver, é respeitado). A execução usa o `diagram` gerado, cuja conectividade é a do texto.
- Por padrão o texto não carrega fios; ids de instâncias são os do diagrama (`V1`, `Q3`…). Portas externas de submodelos são escritas como `PORT_<nome>` (também no `layout`). Com `wires: true` o texto inclui os fios (seção 10).
- Os arquivos que a página salva são sempre impressos com `wires: true`, para que reabrir devolva o desenho exato; a caixa "incluir fios" só vale para o texto mostrado na aba ([FAST-SIM.md](FAST-SIM.md), "Arquivos do modelo: salvar e abrir").

## 8. Divergências em relação à PR #27 e por quê

| PR #27 | Aqui | Motivo |
|---|---|---|
| `model [out]=Nome(portas, par=val)` com saídas de sinal | `model Nome(portas, par=val)`; saídas são portas `output` em `ports` | Um só mecanismo para portas físicas e de sinal do JSON (`port_in/port_out/port_e…`); saídas medidas são blocos `probe`/sensores. |
| `ports electrical p, n;` | `ports` com `electrical|mechanical|thermal|input|output` e `=rede` opcional | Cobre os 5 tipos de porta do motor. Sem `;` obrigatório. |
| `netlist … end` com `R1 = Resistor(p,n,R)` | `R1 = resistor(p=a, n=b, R=R)` (posicional aceito) | Tipos do motor em minúsculas (`resistor`, `igbt`…); nomes de tipo da biblioteca são os de FAST-SIM.md seção 4. |
| `equations`, `der()`, `next()`, `every Ts` | reservados, erro "not supported yet" | Fora do escopo do motor atual (PWL + blocos). |
| `states` com valor inicial no bloco | `states` = expressões para o `S` dos blocos `script` | É o que o motor tem (`states` do JSON). |
| `layout=` como argumento da instância | seção `layout` separada (`ID at (x, y) rot r mirror`) | Topologia e geometria separadas (conceito da PR); o texto de topologia não muda ao mover símbolos. |
| Redes `0` / `"gnd"` | `0`, `gnd`, `GND` ou texto entre aspas | Igual ao motor (`GROUND_NAMES`). Em submodelos, `gnd` é a mesma referência global do motor. |
| Seções `%% INITIAL_SCRIPT/NETLIST/ANALYSIS_SCRIPT` | seções nomeadas `init/functions/netlist/post` | Mapeiam um-a-um em `scripts.*` e `netlist`. |
| Fios, junções e IDs estáveis de trechos | opcionais: seção `wires` (seção 10) só com `printModelText(m, {wires:true})`; por padrão só IDs de instâncias | O motor simula a partir da conectividade; sem `wires` o roteamento é automático. |
| `model` e `netlist` como palavras contextuais em scripts | `model` continua **reservada nos scripts** (EEVL Scripts) | Regra implementada em `lexer.js`; o texto de modelo não altera o EEVL Scripts. `netlist`, `ports`, `parameters`, `states`… só valem no nível do modelo. |
| Unidade/descrição | comentário `% [unidade] descrição` na linha do parâmetro | Mantém o texto legível; vai para `parameters.x.unit/description`. |

Limitações: submodelos só um nível (biblioteca da raiz); strings multilinha em `title`/`description` viram uma linha; nomes de parâmetro de instância de submodelo não podem coincidir com
nomes de porta; expressões não literais em `parameters`/`constants` são rejeitadas (use `states` ou parâmetros de componente); scripts com recuo mínimo > 0 perdem esse recuo comum.

## 9. Testes

`tests/fastsim-text-model.test.mjs`: ida e volta de `inverter-motor.json` e `buck-submodel.json` (conectividade, parâmetros, scripts, tabelas, submodelos,
layout, estabilidade do segundo ciclo); erros com linha/coluna; palavras reservadas; exemplo `rl-pi.evlm` rodando via `runModel` com resultados idênticos
ao JSON equivalente; política de mesclagem (patch × diagrama refeito). `tests/fastsim-autolayout.test.mjs`: auto-layout (conectividade de netlists aleatórias com semente e dos exemplos reconstruídos, edição incremental, ida e volta de `wires`, métricas).

## 10. Seção `wires` (opcional)

`printModelText(model, {wires: true})` (caixa "incluir fios" da aba Texto) escreve, depois de `layout`, o desenho exato do diagrama com ids estáveis:

```
wires
  label NL1 net_label 'Vbus' at (320, 120) mirror      % rótulos de rede (não fazem parte da netlist)
  junction J1 at (480, 110)
  W1 from AM1.n to L1.p via (540, 100)                 % extremidade: Comp.porta | Jn | (x, y) livre; via = vértices
end
```

Ids de componentes são os de `netlist`/`layout` (portas de submodelo: `PORT_<nome>`). O leitor aceita a seção e `mergeTextIntoModel` a usa como diagrama anterior: o
auto-layout mantém tudo o que for consistente com a netlist e re-roteia só o resto, então um texto impresso com fios reproduz o desenho exato (testado) e um texto
editado à mão com fios desatualizados é reparado. Sem a seção (padrão) o roteamento é automático. Erro de sintaxe: linha/coluna (`wiresSyntax`).

## Desenhos e notas

A seção opcional `drawings` guarda os desenhos e as notas do Canvas, um por linha, no mesmo estilo da netlist e do `layout` (`assets/js/fastsim/drawing-text.js`):

```
drawings
  DRW1 = box(fill='#aabbcc', behind=true) at (20, 40)
  DRW2 = pen(points=[0 0; 3.5 -2; 10 4], strokeStyle='dashed') at (0, 0) rot 90
  TXT1 = note(text=['Tensão de saída'; '$v_o = D\,V_{in}$'], size=20) at (140, 200)
end
```

O nome da função é o tipo do desenho (`pen`, `highlight`, `line`, `arrow`, `box`, `circle`, `image`) ou `note`. Só os parâmetros diferentes do padrão do editor são escritos. Valores: números, `true`/`false`, texto entre aspas (`'...'` com `''` para a aspa, ou `"..."`), `points` como matriz de linhas `x y` e o `text` de uma nota como um texto ou uma coluna de linhas `['linha 1'; 'linha 2']`, sem escapes: o LaTeX fica como foi escrito. Cada registro é validado como objeto do editor; erro de sintaxe ou parâmetro desconhecido aparece com linha e coluna (`drawingSyntax`, `drawingParam`). Uma linha que começa com `{` é lida como o objeto JSON escrito por versões anteriores. O exportador escreve a seção quando há desenhos, independentemente da opção **Incluir fios**.

Ao aplicar um texto editado, omitir a seção preserva os desenhos existentes. Uma seção vazia explícita os remove. O mesmo contrato vale dentro de um submodelo.

## Análise (`analysis`)

Tipo de simulação e configurações das varreduras ([FAST-SIM.md](FAST-SIM.md) seção 17), só no modelo principal e só quando diferem do padrão (simulação no tempo):

```
analysis
  type = ac
  dc param=Vdc stop=10k points=5
  ac input=X1.g amp=0.02 out='vo, iL' fstart=1 fstop=1000
end
```

Valores: número, texto entre aspas ou uma palavra sem espaços (`10k`, `X1.g`). São o padrão do modelo; `readSimulationModel(text, {analysis})` (`assets/js/fastsim/simulation-model.js`) lê só a parte de simulação do arquivo (cabeçalho, parâmetros, scripts, netlist, submodelos, `simulation` e `analysis`), pula `layout`, `wires` e `drawings` sem lê-los e aplica as sobrescritas de quem chama.

## Alinhamento com as decisões do EEVL Scripts

- **Extensão:** modelos em texto usam `.evlm`, conforme a decisão 7 de [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (scripts `.evls`, modelos `.evlm`). A página ainda abre arquivos `.eevl` gerados por versões anteriores desta branch.
- **Modelos como tipo:** SCRIPT-STUDIO.md prevê que modelos sejam um tipo especial de classe, com portas, parâmetros, estados e equações (`der`, `next`), registrado no registro de tipos do runtime. Este front-end ainda não registra esse tipo: o texto é traduzido para o JSON `eevl-fastsim-model` fora do runtime do EEVL Scripts. `der`, `next`, `every` e `equations` continuam reservados, à espera desse registro de tipos e de um motor acausal.
