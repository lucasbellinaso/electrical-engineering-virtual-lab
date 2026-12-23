# Representação intermediária do `.evlm` (IR)

`expandEvlm(texto, {lang, engine, values})` (`assets/js/evlm/expand.js`) valida o modelo e, sem erros, o expande numa representação
plana em JSON, que não depende de nenhum simulador. Um motor (o FastSim, na PR 6c) a compila; o editor desenha a partir dela; uma IA pode
lê-la para conferir o que o modelo significa. `values` troca o valor de parâmetros do modelo principal (uma variante, um número de fases);
o modelo é validado com esses valores, então `{N: 3.5}`, `{N: 20}` acima de `max` ou `{method: 'inexistente'}` não expandem.

```
{ format: 'evlm-ir', version: 1, root: 'buck_isr', reserved: ['statemachine'],
  models: { <nome>: modelo, ... } }      % o principal e cada submodelo
```

`instances`, só quando alguma instância muda a montagem do submodelo dela: `{versions: {'conv#1': {of: 'conv', values: {tipo: 'b'}, model}}, use: {<modelo ou versão>: {X1: 'conv#1'}}}`.
`models` guarda uma definição por submodelo, com os valores padrão, que é o que o texto diz e o editor desenha. Instâncias com os mesmos valores usam a mesma versão, até 64 por submodelo.
`derived: true` numa constante diz que ela lê um parâmetro, direta ou indiretamente.

Cada modelo:

| Campo | Conteúdo |
|---|---|
| `parameters`, `constants` | `{nome: {expr, value?, unit?, label?, min?, max?, choices?, group?, when?, structural?}}`: `expr` é o texto; `value`, quando dá para calcular sem simular |
| `variants` | o `case` escolhido de cada `variants`: `{method: 'srf'}`; só os itens desse `case` entram no resto |
| `ports` | `[{name, kind: e, m, th, ph, in, out, enable ou trigger, net, size?, representation?, V_base?, type?, initial?, when?, active?}]`, na ordem do arquivo; `representation` (padrão `positive`) e `V_base` só nas portas fasoriais (`ph`) |
| `components` | `[{name, type, origin, via?, array?, pins, lists?, params, fn?, file?, code?, disabled?, group?, bypass?, period?, line}]` (`line`: a linha no arquivo; `via`: o parâmetro de modelo que escolheu o tipo) |
| `nets` | `{rede: {endpoints: [{component, pin, kind} ou {port, kind}], domain?}}`; `domain` é `e`, `m`, `th`, `ph` (fasorial) ou `signal`, quando todos os pinos concordam |
| `system` | só no modelo principal: `{type: 'power_system', frame, f_nom?, S_base?, angle_ref?}`, a configuração do domínio fasorial ([FASORIAL.md](FASORIAL.md)) |
| `code` | `init`, `functions` e `post` (EEVL Scripts), `c` (código C por bloco) e `files` (cercas com `file=`) |
| `states`, `probes`, `files`, `libraries` | como no arquivo, já em texto e números |
| `simulation`, `analysis`, `requirements`, `checks`, `layout`, `external` | argumentos já avaliados; uma expressão fica `{expr, value?}` |
| `dependencies` | só no IR: os arquivos .evlm lidos por `component('x.evlm')`, `[{path, sha256}]`; cada modelo que veio de um arquivo tem `file` (`'cargas/rl.evlm'` ou `'controles.evlm#pi'`) |
| `references` | só quando o modelo pede uma citação: os textos de `references = works(...)`; sem efeito na simulação |
| `provenance` | só num modelo copiado de uma biblioteca: os textos de `provenance = source(...)` ([EVLIB.md](../EVLIB.md)); sem efeito na simulação |
| `sourceName` | só num submodelo cujo nome se repete em outro modelo do arquivo: o nome escrito no texto. A chave em `models` é própria (`boost_celula`) e as instâncias já apontam para ela |
| `wires`, `drawings` | o desenho: `{name, type: 'wire', from, to, via: [[x, y], ...]}` (pontas `{component, pin}`, `{junction}` ou `{point}`), `junction` e `net_label` com `x`, `y`; `mux`, `demux` e `busbar` (blocos só do desenho) com `x`, `y` e os seus parâmetros; desenhos com seus argumentos e `points` como `[[x, y], ...]`; `sep_region` com os argumentos da região, `members` como lista de nomes e, se declaradas, `phases`, `anchor`, `bases` e `base_decisions` (listas de textos `'Componente.pino=tensão'`) |

- **`for`:** desenrolado com o valor dos parâmetros estruturais. `S(k)` vira `S(1)`, `S(2)`... com `array: 'S'`; a rede `sw(k)` vira `sw(1)`...
- **`origin` de um componente:** `catalog` (do catálogo), `submodel` (modelo do arquivo), `library` (de uma `library(...)`, ainda só a
  referência) ou `language` (`bus` reservado, `c_function`, `blackbox`).
- **Pinos:** `pins: {pino: {net, kind, vector?, size?, representation?}}`, com `kind` `e`, `m`, `th`, `ph`, `in`, `out` ou `?` (pino que só a
  biblioteca ou o barramento conhecem). `size` aparece quando a porta física do submodelo tem mais de um terminal, e `representation` nos
  pinos fasoriais. `lists` guarda `inputs`/`outputs` dos blocos programáveis, na ordem, com o nome no código quando é uma associação.
- **Período (`period`) dos blocos com `Ts`:** `{kind: 'continuous'}`, `{kind: 'discrete', Ts}`, `{kind: 'discrete', Ts, inherited: true}`
  (herdado da origem discreta das entradas; com origens de períodos diferentes, o menor, com `from` listando todos e o aviso W205 ou W206),
  `{kind: 'triggered'}` (dentro de um modelo com `trigger`) ou `{kind: 'inherit'}` (vem de
  fora, pelas portas do submodelo).
- **Origem no texto (`source`):** componentes, portas, parâmetros, constantes e linhas de `layout` levam
  `source: {model, span, line, index?, loops?, case?}`. `span` são os caracteres exatos da declaração no arquivo; `index` dá o valor das
  variáveis do `for` que geraram esta instância (`{k: 2}`) e `loops` o `span` de cada `for`; `case` é o `{param, value}` de `variants` em que
  a declaração está. O editor grava as mudanças nesses caracteres ([README.md](README.md), "Texto e editor"); a IR nunca é impressa de volta.
- **Expansão tolerante (`{tolerant: true}`, o editor):** com erros de significado a IR sai mesmo assim (`ok: false`); uma linha de tipo
  desconhecido fica com `origin: 'unknown'` e os nomes que recebe como pinos (`kind: '?'`). Só um erro de sintaxe deixa a IR nula.
- **Parâmetro de modelo (`component(...)`):** fica em `parameters` com `kind: 'model'`, `model` (o padrão), `value` (o escolhido, já com o
  valor dado de fora) e, quando existem, `interface` e `choices`, todos na forma do IR `{source: catalog|local|file, ref, params, pins}`:
  cada parâmetro interno é `{expr, value?}` como as outras expressões (`R: {expr: 'Rl', value: 10}`, `modo: {expr: "'b'", value: 'b'}`), e
  `pins` já vem com o mapeamento herdado do candidato de `choices`. `descriptor` é o escolhido na **forma de entrada**, a mesma que
  `values` e a AI Connection recebem: número, `true`/`false`, texto, vetor ou matriz literais com o seu tipo, e `{expr: 'Rl*2'}` para o
  resto (`{source: 'local', ref: 'ajust', params: {R: {expr: 'Rl*2'}, modo: 'b', K: [[3, 4], [5, 6]]}, pins: {}}`). Mandá-lo de volta
  dá o mesmo IR, e a expressão continua seguindo o modelo pai. As instâncias saem já trocadas: `Z1 = Load(p=c, n=gnd)` com `Load` escolhendo `rl` vira o
  componente `{name: 'Z1', type: 'rl', origin: 'submodel', via: 'Load'}`, com as portas renomeadas por `pins=` e os parâmetros na ordem de
  precedência (padrão do modelo < o que o pai escreve na instância < o que o descritor traz). O motor nunca vê o parâmetro de modelo; ele
  não entra no `init` da simulação. Proposta e regras: [PROPOSTA-MODELOS-SUBSTITUIVEIS.md](PROPOSTA-MODELOS-SUBSTITUIVEIS.md).
- **Desabilitado:** o componente fica na lista com `disabled: true`, mas não liga nenhuma rede.
