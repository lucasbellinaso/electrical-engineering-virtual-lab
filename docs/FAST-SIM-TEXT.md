# Fast Sim e arquivos `.evlm`

O Fast Sim salva e abre modelos em `.evlm`, a linguagem descrita em [evlm/README.md](evlm/README.md) (versão 1.0, arquivos que começam com
`evlm 1`). Este documento diz como o editor do Fast Sim lê e escreve esses arquivos. A linguagem em si, os erros do validador e a
representação intermediária estão em [evlm/README.md](evlm/README.md) e nos documentos ao lado dele.

- **Salvar** grava sempre o `.evlm` 1.0, com posições, fios, rótulos, junções e desenhos: o arquivo reabre com o mesmo desenho.
- **Abrir** aceita `.evlm` 1.0 e `.json` (`eevl-fastsim-model`, [FAST-SIM.md](FAST-SIM.md) seção 3).
- A forma de texto anterior (`model … end` com `name`, `title en '…'`, `x = 5 % [V]`, `W1 from … to …`) não é mais lida: o Fast Sim está em
  desenvolvimento e não mantém compatibilidade com ela. Os exemplos que a usavam foram convertidos.
- Os exemplos embutidos continuam em JSON ou `.evlm`, como estão em `experiments/fast-sim/examples/`.

## 1. API

Em `assets/js/evlm/fastsim.js`:

| Função | Descrição |
|---|---|
| `printEvlmModel(model)` | Modelo do Fast Sim (forma `diagram` ou `netlist`) → `{text, notes}`. O texto sai pelo formatador (`formatEvlm`); `notes` lista nomes trocados para caberem na linguagem (um id `R-1` vira `R_1`). |
| `parseEvlmModel(text, {lang, values})` | `.evlm` → `{ok, model, errors, warnings, notes}`. Passa pelo leitor, pelo validador e pela expansão ([evlm/IR.md](evlm/IR.md)) e compila a representação intermediária num modelo do Fast Sim em forma `netlist`, com `layout`, `wiring` e `drawings`. |

Em `assets/js/fastsim/text-model.js`:

| Função | Descrição |
|---|---|
| `mergeTextIntoModel(model, parsed, {router})` | Aplica o resultado de `parseEvlmModel` a um modelo existente, ou a nenhum (`null`), sem alterar os argumentos (política da seção 4). |
| `sameTopology(netlistA, netlistB)` | Mesmas instâncias, tipos e conectividade (nomes de rede livres; redes de referência fundidas). |

Nada é executado ao ler: os scripts (`` ```evls init|functions|post ``) são texto do EEVL Scripts e o código C fica nos blocos; a execução
continua no runner (Worker, sem `eval`).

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

O Fast Sim ainda não simula tudo o que a linguagem 1.0 escreve. O que ele não lê dá erro E116 com a linha, e o arquivo não abre pela
metade: bibliotecas (`library`), barramentos (`bus`), `c_function`, `blackbox`, `enable`, `trigger` e portas físicas com `size` maior que 1
(e as portas do domínio fasorial, quando ele entrar na linguagem). `analysis` dá aviso E116: o resto do modelo abre.

## 4. Aba Texto: aplicar um texto editado

- **Gerar do diagrama** escreve o `.evlm` do modelo atual. **Aplicar texto** lê o texto e atualiza tabelas, scripts, simulação, `external` e
  submodelos.
- Texto com **a mesma topologia** (mesmas instâncias, tipos e conectividade; nomes de rede livres): o `diagram` é mantido e só recebe os
  parâmetros e as posições do texto (`mode: 'patched'`; fios, junções e rótulos intactos).
- Topologia diferente (instância criada ou removida, tipo alterado, ligação trocada): a netlist do texto manda e o diagrama é refeito de
  forma incremental (`mode: 'relaid'`): componentes existentes mantêm a posição (o `layout` do texto vence), redes inalteradas mantêm fios,
  junções e rótulos, componentes novos são colocados perto dos vizinhos e só as redes afetadas são re-roteadas. O resultado é conferido com
  `computeNets` do editor (conectividade idêntica à do texto; senão o modelo fica em `mode: 'netlist'`, com aviso).
- Terra: redes `gnd` (e redes com `ground`, `mech_ground`, `thermal_ground`) ganham um símbolo de terra por pino; `sameTopology` ignora os
  símbolos de terra.
- Desenhos: omitir a seção `drawings` preserva os desenhos existentes; uma seção vazia os remove.

## 5. Ida e volta

`tests/evlm-fastsim.test.mjs` confere, em todos os exemplos do Fast Sim (JSON e `.evlm`):

- modelo → `.evlm` → editor dá o mesmo desenho (posição, rotação, espelhamento, fios e junções), a mesma conectividade, os mesmos
  parâmetros, a mesma simulação e os mesmos scripts, sem re-roteamento;
- o texto é estável: texto → editor → texto dá o mesmo texto;
- os exemplos `.evlm` estão guardados na forma que o editor imprime.

Diferenças que não mudam o modelo: o id de um componente de porta (`PE1` no JSON, `PORT_vin` depois de ler o texto) e a escrita das
expressões (`[a 1]` vira `[a, 1]`).

Os testes de simulação dos exemplos `.evlm` (`fastsim-nlss`, `fastsim-synchronous-generators`, `fastsim-linear-systems`, `fastsim-text-model`
e outros) leem os arquivos com `parseEvlmModel`, por `tests/helpers/fastsim-examples.mjs`.
