# Linguagem `.evlm`: referência para escrever modelos

Estado: **decidida, falta implementar**. A sintaxe deste texto segue a [padronização](PROPOSTA-PADRONIZACAO.md) decidida em 19/12/2026 e
ainda não é lida por nenhum aplicativo; o Fast Sim lê hoje a forma anterior, descrita em [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md).
Página de demonstração com cores: `experiments/evlm-demo/index.html`. Exemplos completos: [examples/pll_lab.evlm](examples/pll_lab.evlm) e
[examples/buck_isr.evlm](examples/buck_isr.evlm).

Este texto também é o guia para IAs que escrevem modelos: as regras abaixo bastam para produzir um arquivo válido. O plano de
implementação está em [PLANO.md](PLANO.md).

## 1. Regras de ouro (para quem escreve, pessoa ou IA)

1. **Toda linha é `nome = tipo(argumentos)`.** Portas, parâmetros, componentes, fios, desenhos e símbolo seguem a mesma forma. Primeiro
   os argumentos posicionais que o tipo aceita, depois os nomeados (`chave=valor`), como no Python.
2. **Escreva só o que define a simulação:** cabeçalho, `ports`, `parameters`, scripts, `netlist`, `simulation`, `checks` e, se precisar, `analysis`.
   **Sempre escreva `checks`:** é a prova de que o modelo faz o que promete.
   **Não escreva `layout`, `wires` nem `drawings`**: o desenho é opcional; a página posiciona e roteia sozinha, e a pessoa ajeita e salva.
3. **Use pinos nomeados** na netlist: `R1 = resistor(p=a, n=b, R=1e3)`, nunca posicionais.
4. **Valores são expressões do EEVL Scripts:** `1e3`, `[1 2; 3 4]`, `sqrt(2)`, `Rs*2`, `true`, `{'a', 'b'}`. Texto vai entre aspas
   simples. Números em notação científica (`10e3`, não `10k`).
5. **Todo código vai entre cercas** (`` ```evls init `` … `` ``` ``, `` ```c PI1 `` … `` ``` ``). Dentro da cerca o texto é literal:
   `end`, `%` e aspas pertencem ao código, não ao `.evlm`.
6. **Base64 e hashes (`sha256=`) são calculados pela página:** não os invente; tokens nunca vão no arquivo. Escreva o código-fonte C; a página compila.
7. **Nomes de rede** (`a`, `vo`, `n1`) ligam pinos: o mesmo nome = o mesmo nó. `0` e `gnd` são a referência.
8. **Comentários** começam com `%` e vão até o fim da linha (fora das cercas e das aspas). Blocos fecham com `end`; o recuo é livre.

## 2. Estrutura do arquivo

```
evlm 1   % EEVL 1.1.183                       ← versão do formato; o comentário depois é livre
model nome(porta1, porta2, ...)               ← o modelo principal; as portas do cabeçalho são as do símbolo
  title = text(pt_BR='...', en='...')         ← título e descrição por idioma
  description = text(pt_BR='...')
  lib = library('caminho.evlm')               ← outro .evlm usado por referência (arquivo ou link)
  files ... end                               ← .h, .c e .wasm por link
  ports ... end                               ← tipo de cada porta
  constants ... end                           ← valores fixos, fora da janela do bloco
  parameters ... end                          ← valores e campos da janela do bloco
  states ... end                              ← estados iniciais dos blocos script
  probes ... end                              ← pontas de prova
  ```evls init ... ```                        ← script de inicialização
  ```evls functions ... ```                   ← funções usadas pelos blocos script/nlss
  ```evls post ... ```                        ← script depois da simulação
  netlist ... end                             ← instâncias
  variant condição ... end                    ← implementações alternativas
  simulation = transient(...)                 ← simulação no tempo
  analysis = ac(...)                          ← análise padrão, se não for a simulação no tempo
  checks ... end                              ← resultados esperados, conferidos depois de simular
  external ... end                            ← símbolo do bloco
  layout ... end                              ← opcional: posição dos componentes
  wires ... end                               ← opcional: fios, junções, rótulos
  drawings ... end                            ← opcional: desenhos e notas
  model sub(...) ... end                      ← submodelos
  ```c BLOCO``` / ```c file=x.c``` / ```base64 file=x.wasm sha256=...```   ← código C e binários
end
```

A ordem é livre; cada seção aparece no máximo uma vez por modelo (exceto `variant`, `model`, `library` e cercas).

## 3. Seções

### Versão
Primeira linha: `evlm 1`. O leitor recusa uma versão maior que a sua, com mensagem clara. O comentário depois dela é livre (quem salvou).

### `ports`
```
ports
  vin = electrical()                 % nó elétrico (tensão e corrente já vêm da porta)
  vout = electrical(net=n1)          % liga a porta à rede n1, em vez da rede de mesmo nome
  shaft = mechanical()               % eixo (velocidade e torque)
  case = thermal()                   % nó térmico
  ref = input(label='Referência')    % sinal de entrada (o bloco lê)
  y = output(unit='V')               % sinal de saída (o bloco escreve)
  en = enable(outputs='hold', states='hold')    % roda enquanto en > 0,5
  sync = trigger(edge='rising')                 % roda uma vez a cada borda
end
```
- Uma porta por linha. A porta é a rede de mesmo nome, a menos que `net=` diga outra.
- O editor recusa misturar porta elétrica com sinal ou domínios físicos diferentes; uma rede de sinal tem uma só saída.
- **enable**: desligado, as saídas mantêm o valor (`outputs='hold'`) ou voltam ao inicial (`'reset'`); `states=` idem ao religar.
- **trigger**: `edge='rising'|'falling'|'both'`; só blocos discretos dentro. Ideal para imitar a interrupção de um microcontrolador.

### `constants` e `parameters`
```
constants
  k = const(sqrt(2), unit='-', label='Fator de pico')        % protegida: não aparece na janela do bloco
end
parameters
  method = choice('srf', 'dsogi', label='Método')
  f1 = param(60, unit='Hz', min=1, max=1000, group='Rede', label='Frequência nominal')
  Kp = param(177.7, unit='rad/s', min=0, when=method=='srf', group='PI', label='Ganho')
  showLock = check(true, label='Mostrar locked')
  Ts = sample(-1, unit='s', label='Período')                % -1 = Herdar
end
```
O primeiro argumento é o valor padrão; os demais são sempre nomeados.

| Tipo | Na janela do bloco | Argumentos nomeados |
|---|---|---|
| `param(valor, ...)` | campo numérico | `unit`, `label`, `min`, `max`, `group`, `when` |
| `choice('a', 'b', ...)` | lista; padrão é a primeira opção (ou `value='b'`) | `value`, `label`, `group`, `when` |
| `check(true\|false, ...)` | caixa de marcar | `label`, `group`, `when` |
| `sample(Ts, ...)` | seletor Contínuo \| Discreto com Herdar (`-1`) | `unit`, `label`, `group`, `when` |
| `const(valor, ...)` | não aparece (protegida) | só `unit` e `label` |

- `group` é a aba ou o grupo da janela; `when` é uma condição sobre outros parâmetros (`when=method=='dsogi'`) e o campo só aparece
  quando ela vale.
- `const` só existe em `constants`; `param`, `choice`, `check` e `sample` só em `parameters`. O leitor recusa a linha no lugar errado
  com uma mensagem clara (ex.: "`const` não pode ficar em `parameters`: mova para `constants`").
- Cada instância roda o `init` num workspace próprio, com os parâmetros dela.

### `states` e `probes`
```
states
  S1 = state([0 0])                      % estado inicial de um bloco script
end
probes
  vo = probe(net=n3, vars={'v', 'i'})    % ponta de prova com nome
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
  CTL = script(u1=e, y1=d, fn='pictl', Ts=Ts, args='P', nin=1, nout=1)
  RX = resistor(p=vo, n=0, R=1e3, disabled=true)          % fora da simulação
  FILT = gain(u=x, y=xf, K=0.5, bypass=true)              % entrada vai direto para a saída
end
```
- `ID = tipo(pino=rede, ..., parâmetro=valor, ...)`. Parâmetros numéricos são expressões (`R=Rs*2`); de texto, entre aspas.
- Tipos: os da biblioteca do Fast Sim ([FAST-SIM.md](../FAST-SIM.md) seção 4), o nome de um submodelo, ou `lib.<modelo>` de uma biblioteca.
- **disabled=true**: o componente sai da simulação; pino que fica solto gera aviso. **bypass=true**: só blocos de sinal com uma entrada
  e uma saída. Os dois nomes são reservados em todos os componentes.

### `variant`
```
variant method == 'srf'
  netlist ... end
  ```evls functions ... ```
end
```
A condição é a mesma expressão de `when=`. Portas, parâmetros e símbolo são comuns; cada variante tem a sua netlist e os seus scripts.

### Bibliotecas e arquivos por link
```
conv = library('lib/conversores.evlm')                                   % caminho relativo a este arquivo
ctl = library('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/controle.evlm')
files
  limit_h = remote('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/c/limit.h', name='limit.h')
  obs = remote('github:lucasbellinaso/eevl-privado@v1.0/observer.wasm', name='observer.wasm', auth='github')
end
```
- Instâncias `conv.<modelo>` usam o modelo do outro arquivo; mudanças lá valem para todas.
- `files` traz `.h`, `.c` e `.wasm` de fora; `#include "limit.h"` e `blackbox(file='observer.wasm')` os acham pelo `name=`. Um nome
  se resolve primeiro numa cerca do próprio modelo, depois em `files`.
- Links: `https://...`, `github:dono/repo@versão/caminho` (público, ou privado com `auth='github'`) e link público do Google Drive.
  `raw.githubusercontent.com` funciona direto no navegador, sem GitHub Pages.
- `@main` acompanha a última versão; `@v1.2` ou um commit congela, e aí `sha256=` trava o arquivo testado. A página escreve
  `commit=` e `sha256=` ao salvar e registra no resultado o commit exato usado.
- **Versão nova:** quando o `@main` tem commit mais novo que o gravado, uma faixa mostra o que mudou, com **Atualizar**, **Manter a
  versão atual**, **Ver mudanças** (compare do GitHub) e **Comparar versões** (simula as duas e abre na aba Comparar, com os checks). Antes de baixar de um site
  novo, a página pergunta. "Salvar como pacote único" troca os links por cercas com o conteúdo, para provas offline.
- Detalhes, Google Drive incluído, em [PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md).

**Abrir por link:** Fast Sim > Abrir > Abrir de link, ou `experiments/fast-sim/?model=<link>` para mandar um modelo direto a uma turma.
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
analysis = ac(input=REF.y, amp=0.1, out='vo', fstart=10, fstop=10e3, points=40)
```
`analysis` é o padrão do modelo (só no modelo principal, só quando não é a simulação no tempo); só essa análise fica no arquivo.
Quem simula pelo EEVL Scripts pode sobrescrevê-la. Tipos: `op()`, `dc(...)`, `ac(...)`, `transient()`.

### `checks`
```
checks
  c1 = steady('vo', min=11.8, max=12.2, after=5e-3, label='Saída regulada')
  c2 = settle('vo', within=0.02, before=4e-3)
  c3 = peak('iL', max=8)
  c4 = rms('iL', target=2.4, tol=0.05, after=5e-3)
  c5 = expect('max(abs(vo(t > 5e-3) - Vref)) < 0.3', label='Erro pequeno')
end
```
A página confere cada linha depois de simular. Um modelo escrito por IA deve trazer pelo menos um check do resultado principal.

| Tipo | Passa quando | Argumentos nomeados |
|---|---|---|
| `steady('sinal', ...)` | o sinal fica entre `min` e `max` na janela | `min`, `max`, `after`, `before` |
| `settle('sinal', ...)` | entra na faixa ±`within` (relativa) do valor final antes de `before` | `within`, `before` |
| `peak('sinal', ...)` | máximo ≤ `max` e mínimo ≥ `min` | `min`, `max`, `after`, `before` |
| `rms('sinal', ...)`, `mean('sinal', ...)` | valor eficaz ou médio igual a `target` com `tol` relativa, ou entre `min` e `max` | `target`, `tol`, `min`, `max`, `after`, `before` |
| `overshoot('sinal', ...)` | sobressinal relativo ≤ `max` | `max`, `after` |
| `expect('expressão', ...)` | a expressão do EEVL Scripts dá verdadeiro; os sinais são vetores e `t` é o tempo | `after`, `before` |

- O sinal é o nome de uma ponta de prova ou de uma rede, entre aspas. Todos aceitam `label=`. `after` e `before` em segundos.
- **Se falha:** a simulação termina normalmente; o editor marca a linha com ✗, o valor medido e o limite, e o painel lista todos os
  checks. Pelo EEVL Scripts, `r = simulate('modelo.evlm')` devolve `r.checks` (nome, passou, valor); com `strict=true`, para com erro.
- Pode ficar dentro de uma `variant`, para verificar só aquela implementação.

### `external` (símbolo do bloco)
```
external
  symbol = box(width=120, height=80, label='PLL')
  abc = pin(side='left', order=1)                          % lado e ordem de cada porta
  L1 = line(points=[0 0; 30 -20; 60 0], x=30, y=50)        % desenho no símbolo
end
```
Sem `external`, o símbolo é gerado das portas: entradas à esquerda, saídas à direita.

### Código C e binários
````
```c PI1                     ← corpo do bloco simple_c PI1 (entradas e saídas pelos nomes dos pinos)
float e = vref - vo;
d = 0.05f * e;
```
```c file=limit.c            ← arquivo .c/.h do projeto, usado por c_function(file='limit.c')
#include "limit.h"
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
  J1 = junction(x=480, y=110)
  NL1 = net_label('Vbus', x=320, y=120, mirror=true)
end
drawings
  TXT1 = note(text={'linha 1', 'linha 2'}, size=14, x=200, y=380)
  DRW1 = box(width=300, height=140, strokeStyle='dashed', x=180, y=260)
end
```
Posição, rotação e espelho são sempre `x=`, `y=`, `rot=` e `mirror=`. Tipos de desenho: `pen`, `highlight`, `line`, `arrow`, `box`,
`circle`, `image`, `note`.

## 4. Erros comuns

| Erro | Certo |
|---|---|
| Pinos posicionais `resistor(a, b, 10)` | `resistor(p=a, n=b, R=10)` |
| Script sem cerca contendo `end` de `if`/`function` | Script dentro de `` ```evls functions `` … `` ``` `` |
| Cerca não fechada ou fechada com menos crases | Linha só com ```` ``` ```` (ou mais crases, se abriu com mais) |
| Texto de parâmetro sem aspas `fn=pictl` | `fn='pictl'` |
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
| Modelo sem `checks`, ou `assert(...)` fora de script | `checks` com `steady`, `peak` ou `expect('...')` |
| `bypass=true` em bloco com duas entradas | Só blocos de sinal com uma entrada e uma saída |
| Bloco contínuo dentro de modelo com `trigger` | Só blocos discretos num subsistema disparado |

## 5. Exemplo mínimo completo

````
evlm 1
model rc_pi
  parameters
    R = param(1e3, unit='ohm', min=0, label='Resistência')
    C = param(1e-6, unit='F', min=0, label='Capacitância')
    Kp = param(0.5, unit='-', group='PI', label='Ganho proporcional')
  end
  ```evls init
  Ts = 1e-4;
  ```
  ```evls functions
  function u = pi1(e, t, K)
    persistent xi = 0
    xi = xi + K(2)*e;
    u = K(1)*e + xi;
  end
  ```
  netlist
    V1 = vcontrolled(p=a, n=0, u=u)
    R1 = resistor(p=a, n=vc, R=R)
    C1 = capacitor(p=vc, n=0, C=C)
    VM = voltmeter(p=vc, n=0, v=y)
    REF = constant(y=r, value=1)
    ERR = sum(u1=r, u2=y, y=e, signs='+-')
    CTL = script(u1=e, y1=u, fn='pi1', Ts=Ts, args='[Kp 0.01]', nin=1, nout=1)
    P1 = probe(u=y, name='vc')
  end
  simulation = transient(tStop=0.02, dt=1e-5)
  checks
    c1 = steady('vc', min=0.98, max=1.02, after=0.015, label='Segue a referência')
  end
end
````
