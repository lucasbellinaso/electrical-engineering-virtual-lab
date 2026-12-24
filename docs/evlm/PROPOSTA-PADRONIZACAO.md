# Padronização da linguagem `.evlm`

Estado: **sintaxe congelada como candidata à versão 1.0** em 19/12/2026 (seções 4, 5 e 7); o FastSim abre e salva `.evlm` 1.0 ([FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md)).
A referência ([README.md](README.md)) e os exemplos ([examples/pll_lab.evlm](examples/pll_lab.evlm) e [examples/buck_isr.evlm](examples/buck_isr.evlm)) já estão escritos nesta forma, para ver o resultado inteiro.

Objetivo: uma regra só para todo o arquivo, com a forma de chamada do Python onde ela ajuda, e o resto igual ao EEVL Scripts, que a
pessoa já escreve dentro das cercas. Quanto menos formas de linha, menos uma IA erra.

## 1. A regra

1. **Toda linha de conteúdo tem a mesma forma:** `nome = tipo(argumentos)`. Vale para portas, constantes, parâmetros, estados, pontas
   de prova, verificações (`checks`), componentes, posições, fios, desenhos, símbolo e as linhas do nível do modelo (`title`, `simulation`, `analysis`, bibliotecas).
   O `tipo` diz o que a linha é, então a linha se entende sozinha, sem olhar o cabeçalho da seção.
2. **Argumentos como no Python:** primeiro os posicionais, depois os nomeados (`chave=valor`), em qualquer ordem. Cada tipo diz quais
   posicionais aceita (o valor de um `param`, as duas pontas de um `wire`); o resto é sempre nomeado.
   Pinos de componente são sempre nomeados.
3. **Valores são expressões do EEVL Scripts:** números (`1e3`, `0.707`), matrizes (`[1 2; 3 4]`), `pi`, `inf`, `sqrt(2)`, nomes de
   parâmetros e comparações (`method == 'dsogi'`). Assim o que vai num valor é o mesmo que vai no `init`.
4. **Seções agrupam linhas do mesmo tipo** e fecham com `end`. A seção é organização: o leitor confere que o tipo combina com ela.
5. **Código vai entre cercas** do Markdown (`` ```evls init ``, `` ```c PI1 ``). Dentro delas o texto é literal.

## 2. Escolhas de base

| Assunto | Regra | Por quê |
|---|---|---|
| Fim de bloco | `end` | Igual ao EEVL Scripts; não depende de recuo, então colar, mover ou editar um trecho no meio do arquivo não muda o sentido. Recuo errado é o erro mais comum de IA em arquivo longo. |
| Comentário | `%` até o fim da linha. **Decidido.** | Igual ao `.evls` (lá `#` não é comentário). Um caractere só nos dois arquivos. |
| Texto | `'aspas simples'`; `"duplas"` também valem; aspa repetida escapa (`'it''s'`) | Igual ao EEVL Scripts. Sem barra invertida: `'$\theta$'` é LaTeX literal. |
| Lógicos | `true` / `false`. **Decidido.** | Igual ao EEVL Scripts e ao JSON. |
| Números | `10e3`, `1e-6`; sem sufixos (`10k`, `1u`). **Decidido.** O leitor recusa `10k` com a mensagem "use 10e3". | `m` e `M` confundem (mili ou mega); notação científica é inequívoca. |
| Listas de números | matriz `[x y; x y]` | É o valor que o EEVL Scripts entende; serve para pontos, vias e vetores. |
| Listas | Sempre colchetes: `[1 2; 3 4]`, `[P, Ts]`, `['linha 1', 'linha 2']`. **Decidido.** | Um sinal só para listas, como no Python. Numa lista de nomes ou textos cada item fica separado (não é juntado como no EEVL Scripts), então as linhas de uma nota não precisam ter o mesmo tamanho. Chaves só nas associações `{vo: adc}`. |
| Condições | `==`, `~=`, `&&`, `\|\|` | Iguais às do EEVL Scripts; `when=` usa a mesma expressão. |
| Idiomas | `text(pt_BR='...', en='...')` | Argumento nomeado; o código do idioma troca `-` por `_` (`pt_BR` = `pt-BR`). |
| Versão | primeira linha `evlm 1` | É uma marca de arquivo, como `%YAML 1.2`: tem de ser lida antes de qualquer outra regra. |

## 3. Antes e depois, seção por seção

### Cabeçalho, título e descrição
```
% antes                                  % depois
model pll_lab(abc, theta, f, en)          model pll_lab
  title pt-BR 'PLL de laboratório'          title = text(pt_BR='PLL de laboratório', en='Lab PLL')
  title en 'Lab PLL'                        description = text(pt_BR='...')
```
O cabeçalho é só `model nome`: as portas ficam só em `ports`, na ordem dos pinos do bloco (revisão de 19/12/2026, seção 5).

### `ports`
```
% antes                                  % depois
ports                                     ports
  electrical vin, vout                      vin = electrical()
  input abc                                 vout = electrical(net=n1)        % liga a porta a outra rede
  output theta, f                           abc = input(size=3, label='Tensões de fase')
  enable en  outputs=hold  states=hold      theta = output(unit='rad')
  trigger sync  edge=rising                 en = enable(outputs=hold, states=hold)
end                                         sync = trigger(edge=rising)
                                          end
```
Tipos: `electrical`, `mechanical`, `thermal`, `phasor` (reservado: domínio fasorial, [FASORIAL.md](FASORIAL.md)), `input`, `output`,
`enable`, `trigger`. Uma porta por linha. `unit=` e `label=` são
opcionais e só documentam.

### `constants` e `parameters` (forma 3, já decidida)
```
% antes                                                     % depois
Kp = 177.7   when(method='srf') group='PI'  % [rad/s] Ganho  Kp = param(177.7, unit='rad/s', when=method == 'srf', group='PI', label='Ganho')
method = 'srf'  choice('srf', 'dsogi')       % Método        method = param('srf', choices=['srf', 'dsogi'], label='Método')
showLock = true  check                                       showLock = param(true, label='Mostrar locked')
Ts = -1  sample                              % [s] Período   Ts = param(inherit, unit='s', label='Período')
k = 1.41421356                                               k = const(sqrt(2), unit='-', label='Fator de pico')
```
`const` só em `constants`; `param` só em `parameters`. O leitor recusa no lugar errado, com mensagem clara. A janela escolhe o
controle pelo valor: booleano vira caixa de marcar, `choices=` vira lista, `inherit`/`continuous` vira o seletor de período, número
vira campo (decisão de 19/12/2026).

### `states` e `probes`
```
% antes                                  % depois
states                                    states
  S1 = [0 0]                                S1 = state([0 0])
end                                       end
probes                                    probes
  vo = n3:v,i                               vo = probe(net=n3, vars=['v', 'i'])
end                                       end
```

### `netlist`, desabilitar e passar direto
```
% antes                                          % depois
RX = resistor(p=vo, n=0, R=1e3) disabled          RX = resistor(p=vo, n=0, R=1e3, disabled=true)
FILT = gain(u=x, y=xf, K=0.5) bypass              FILT = gain(u=x, y=xf, K=0.5, bypass=true)
```
A linha do componente já estava na forma de chamada; só as marcas viram argumentos nomeados. `disabled` e `bypass` ficam reservados
(nenhum componente pode ter parâmetro com esses nomes).

### Nível do modelo: simulação, análise e bibliotecas
```
% antes                                          % depois
simulation tStop=0.02 dt=1e-5                     simulation = transient(tStop=0.02, dt=1e-5)
analysis                                          analysis = ac(input=REF.y, amp=0.1, out=vo, fstart=10, fstop=10e3, points=40)
  type = ac
  ac input=REF.y amp=0.1 out='vo' ...
end
library                                           conv = library('lib/conversores.evlm')
  conv = 'lib/conversores.evlm'
end
```
Tipos de `analysis`: `op()`, `dc(...)`, `ac(...)`, `transient()` (o padrão, que pode ser omitido).

### Arquivos e bibliotecas por link (novo)
Tudo que um modelo usa de fora, outro `.evlm`, um `.h` ou `.c`, uma caixa-preta `.wasm`, pode vir de um link. A regra é a mesma para
todos: o nome do arquivo se resolve primeiro numa cerca do próprio modelo (`` ```c file=limit.h ``) e depois numa linha de `files`.
```
conv = library('lib/conversores.evlm')                                            % arquivo ao lado deste
ctl = library('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/controle.evlm', sha256='9f2c...')
files
  limit_h = remote('https://raw.githubusercontent.com/lucasbellinaso/eevl-lib/v1.0/c/limit.h', name='limit.h')
  obs = remote('github:lucasbellinaso/eevl-privado@v1.0/observer.wasm', name='observer.wasm', auth='github')
end
```
- `#include "limit.h"` numa cerca C e `blackbox(file='observer.wasm')` na netlist usam esses arquivos pelo `name=`.
- **Formas de link:** `https://...` (qualquer site); `github:dono/repositório@versão/caminho`, atalho para `raw.githubusercontent.com`
  (público) ou para a API do GitHub (privado, com `auth='github'`); link público do Google Drive.
- **Acompanhar ou congelar:** cada referência escolhe.
  - `@main` (ou outro ramo) **acompanha** a última versão: mesclou uma PR no controlador, todos podem passar a simular com ele.
    A página escreve ao salvar o commit em uso (`commit='a1b2c3d'`), como uma trava, e avisa quando há um mais novo (abaixo).
  - `@v1.2` ou um commit **congela** uma versão, para um artigo ou uma prova em que o resultado não pode mudar. Aqui `sha256=` trava o
    arquivo testado: a página o escreve ao salvar (ninguém o digita) e avisa, sem trocar nada sozinha, quando o arquivo do link não bate
    mais; a pessoa escolhe entre a cópia guardada e a versão nova.
  - Nos dois casos, o resultado da simulação registra o commit exato de cada arquivo usado, para repetir as mesmas condições depois.
- **Offline:** a página guarda uma cópia de cada arquivo baixado. "Salvar como pacote único" troca cada link por uma cerca com o
  conteúdo (`` ```c file=limit.h ``, `` ```base64 file=observer.wasm sha256=... ``), para provas sem internet.
- **Segurança:** C e WASM rodam no navegador. Antes de baixar de um site novo, a página pergunta e mostra o endereço; o site do
  próprio EEVL já vem liberado, e a pessoa pode liberar outros (lista guardada no navegador).

| Onde está o arquivo | Funciona direto no navegador? | Como a página faz |
|---|---|---|
| `raw.githubusercontent.com` e GitHub Pages | Sim: respondem com `Access-Control-Allow-Origin: *` (conferido em `raw.githubusercontent.com`); não precisa de GitHub Pages | Busca o link como está. É o caminho recomendado. |
| Repositório privado do GitHub | Sim, com um token só de leitura (abaixo) | Baixa pela API do GitHub (`api.github.com/repos/<dono>/<repo>/contents/<caminho>?ref=<versão>`). |
| Google Drive, link "qualquer pessoa com o link" | Não como está: o link de compartilhamento abre uma página do Drive, não o arquivo, e o download do Drive em geral não libera a leitura por outro site | Reconhece o link do Drive, extrai o id e baixa pela API do Drive (`googleapis.com/drive/v3/files/<id>?alt=media&key=...`), que aceita arquivos públicos com uma chave do EEVL restrita ao domínio do EEVL. A confirmar na implementação; não deu para testar daqui. |
| Outro site | Depende do site | Se o navegador bloquear, a página explica e oferece abrir o arquivo baixado à mão, mantendo o link e o hash. |

O `.evlm` guarda o link como a pessoa colou; a conversão do Drive e do atalho `github:` é feita só na hora de baixar.

#### Aviso de versão nova
Ao abrir e antes de simular, o FastSim confere se cada referência que acompanha um ramo (`@main`) tem commit mais novo que o gravado:
pela API do GitHub (o mesmo token, se for privado) ou, num link comum, pelo cabeçalho `ETag` e pelo hash. As consultas ficam guardadas
por alguns minutos, para respeitar o limite de consultas da API. Se há versão nova, aparece uma faixa com o bloco que mudou, a mensagem
do commit, o autor e a data, e quatro opções:

- **Atualizar:** passa a usar o commit novo e marca o arquivo como modificado (o `commit=` muda ao salvar).
- **Manter a versão atual:** continua no commit gravado; a faixa não volta para esse mesmo commit.
- **Ver mudanças:** abre o compare do GitHub entre os dois commits.
- **Comparar versões:** simula com o commit gravado e com o novo e abre os dois resultados na aba **Comparar** do FastSim, sobrepostos
  e rotulados pelos hashes curtos, com os `checks` de cada um (✓ ou ✗). Assim dá para ver as duas simulações antes de decidir.

#### Abrir um `.evlm` por link
- **FastSim > Abrir > Abrir de link:** aceita os mesmos links (`https://...`, `github:dono/repo@versão/caminho`, Google Drive). Um
  repositório privado usa o mesmo token e a mesma janela, pedida ao simular.
- **Link direto para a aula:** `experiments/fast-sim/?model=<link>` abre o modelo ao carregar a página; o professor manda um link só.
  O endereço é mostrado antes de baixar de um site ainda não liberado, como nas bibliotecas.
- O modelo aberto por link não é alterado na origem: **Salvar** grava um arquivo local (ou outra pasta escolhida), e o arquivo lembra de
  onde veio.

#### Testes automáticos com `checks` (opcional)
Um modelo num repositório pode ter uma Action do GitHub que simula cada `.evlm` a cada PR e recusa a mudança se algum check falhar.
Assim uma alteração no controlador que quebre um resultado esperado não entra na versão `@main` que todos usam.

#### Repositório privado: o token nunca vai no `.evlm`
O modelo só marca a origem como privada (`auth='github'`). O token fica guardado só no navegador de quem simula, um por
dono/repositório, então o `.evlm` pode ser compartilhado sem expor nada.

1. **Ao abrir:** nada é pedido. Um bloco cujo arquivo privado ainda não foi baixado aparece com um cadeado. Os pinos vêm da linha da
   instância na netlist e o símbolo da cópia guardada, se houver; senão, uma caixa simples.
2. **Ao simular** (botão Simular do FastSim ou `simulate()` do EEVL Scripts), se falta o token daquele repositório, abre a janela
   abaixo com um campo para colar. Com o token, a simulação continua de onde parou. Sem tela (EEVL Scripts rodando sem janela),
   `simulate()` termina com o mesmo texto como erro.
3. **Sem permissão** (o GitHub responde 401 ou 404): a página diz que este token não lê aquele repositório e sugere pedir acesso ou
   usar o pacote único, que embute os arquivos.
4. **Configurações > Tokens do GitHub** lista os repositórios com token guardado, com a validade, e permite apagar cada um.

Texto da janela:
- **pt-BR:** "Este modelo usa arquivos de um repositório privado do GitHub: {dono}/{repo}. Para simular, cole um token de acesso
  só de leitura. Ele fica guardado apenas neste navegador e nunca vai para o arquivo .evlm."
- **en:** "This model uses files from a private GitHub repository: {owner}/{repo}. To simulate, paste a read-only access token. It is
  kept only in this browser and is never written to the .evlm file."
- **es:** "Este modelo usa archivos de un repositorio privado de GitHub: {dueño}/{repo}. Para simular, pegue un token de acceso de
  solo lectura. Se guarda solo en este navegador y nunca se escribe en el archivo .evlm."

Como criar o token (passos mostrados na janela, com link para a página do GitHub):
1. No GitHub: **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. Dê um nome (ex.: "EEVL leitura") e uma validade (ex.: 90 dias).
3. Em **Resource owner**, escolha o dono do repositório (a organização, se for de uma). Em **Repository access**, escolha
   **Only select repositories** e marque {dono}/{repo}.
4. Em **Permissions > Repository permissions**, ponha **Contents** em **Read-only** (Metadata read-only vem junto).
5. Clique em **Generate token**, copie e cole no campo da janela.

Entrar com a conta do GitHub sem colar token exigiria um pequeno servidor intermediário, porque o GitHub não deixa a página fazer esse
login sozinha; fica fora desta proposta. Para esconder o código de uma caixa-preta, publique só o `.wasm` compilado e guarde o fonte C
no repositório privado.

### `variants`
```
% antes                                  % depois
variant method='srf'                      variants method
  netlist ... end                           case 'srf'
end                                           netlist ... end
variant method='dsogi'                      case 'dsogi'
  netlist ... end                             netlist ... end
end                                       end
```
Um `case` para cada opção em `choices`; o validador dá erro se faltar uma (revisão de 19/12/2026).

### Desenho: `layout`, `wires`, `drawings`
```
% antes                                          % depois
V1 at (60, 160) rot 90                            V1 = place(x=60, y=160, rot=90)
W1 from V1.p to X1.vin via (60, 120)              W1 = wire(V1.p, X1.vin, via=[60 120])
junction J1 at (480, 110)                         J1 = junction(x=480, y=110)
label NL1 net_label 'Vbus' at (320, 120) mirror   NL1 = net_label('Vbus', x=320, y=120, mirror=true)
TXT1 = note(text=['a'; 'b']) at (200, 380)        TXT1 = note(text=['a', 'b'], x=200, y=380)
```
Uma IA não precisa escrever nada disso: a página posiciona e roteia sozinha, então coordenadas nunca são um problema para quem
escreve o modelo. As seções de desenho existem para guardar o que a pessoa ajeitou à mão.
Posição, rotação e espelho são sempre `x=`, `y=`, `rot=`, `mirror=`, em todo lugar. Uma ponta de fio é `Comp.pino`, `J1` ou um ponto
`[x y]`; as vias são uma matriz com um vértice por linha.

### `checks` (novo): o modelo prova que funciona
Resultados esperados que a página confere depois de cada simulação. Um modelo escrito por IA chega com a prova junto: quem abre vê
na hora se o que ele promete acontece.
```
checks
  c1 = steady(vo, min=11.8, max=12.2, after=5e-3, label='Saída regulada')
  c2 = settle(vo, within=0.02, before=4e-3)
  c3 = peak(iL, max=8)
  c4 = rms(iL, target=2.4, tol=0.05, after=5e-3)
  c5 = expect(max(abs(vo(t > 5e-3) - Vref)) < 0.3, label='Erro pequeno')
end
```
- O primeiro argumento é o sinal: nome de uma rede ou de uma ponta de prova, sem aspas.
- `after=` e `before=` limitam a janela de tempo (em segundos). Tipos: `steady` (fica entre `min` e `max`), `settle` (entra na faixa
  de ±`within` do valor final antes de `before`), `peak` (máximo e mínimo), `rms` e `mean` (`target` com `tol` relativa, ou
  `min`/`max`), `overshoot` (`max` relativo), `expect` (uma expressão do EEVL Scripts avaliada com os sinais como vetores e `t`).
- **Se um falha:** a simulação termina normalmente; o editor marca a linha do check com ✗, o valor medido e o limite; o painel de
  resultados lista os checks com ✓ ou ✗. Pelo EEVL Scripts, `r = simulate('modelo.evlm')` devolve `r.checks` (nome, passou, valor);
  `simulate(..., strict=true)` para com erro no primeiro que falhar, para usar em testes e provas.
- `checks` também pode ficar dentro de um `case` de `variants`, para verificar só aquela implementação.

### `external` (símbolo do bloco)
```
% antes                                          % depois
size 120 x 80                                     symbol = box(width=120, height=80, label='PLL')
label 'PLL'                                       abc = pin(side=left, order=1)  
port abc left 1                                   L1 = line(points=[0 0; 30 -20], x=30, y=50)
draw L1 = line(points=[0 0; 30 -20]) at (30, 50)
```
Os desenhos do símbolo usam os mesmos tipos e argumentos da seção `drawings`.

### Cercas de código
Ficam como estão: `` ```evls init ``, `` ```evls functions ``, `` ```evls post ``, `` ```c PI1 ``, `` ```c file=limit.c ``,
`` ```base64 file=x.wasm sha256=... ``. Depois da linguagem vem o alvo (um nome) ou pares `chave=valor` sem aspas, como no Markdown.

## 4. Decisões de 19/12/2026

Lucas escolheu:
1. **Comentário com `%`**, igual ao `.evls`. `#` é erro, com a mensagem "use %".
2. **Lógicos `true` e `false`**, iguais ao EEVL Scripts. `True` e `False` são erro, com a mensagem "use true/false".
3. **Só a análise padrão fica no arquivo:** `analysis = ac(...)`. Os valores preenchidos para as outras análises não são salvos.
4. **Números só em notação científica:** `10k` é erro, com a mensagem "use 10e3".
5. **Parâmetros e constantes na forma de chamada** (`param(...)`, `const(...)`), a forma 3.
6. **Só `param`:** sem `choice`, `check` e `sample`; a janela deduz o controle pelo valor e por `choices=`.
7. **Listas com colchetes:** `choices=['srf', 'dsogi']`, `inputs=[abc]`, `text=['a', 'b']`. Chaves só nas associações `{vo: adc}`.

## 5. Revisão de 19/12/2026 (aprovada)

Uma revisão externa apontou riscos de um modelo ser escrito certo e simular outra coisa. Lucas aprovou as mudanças abaixo; o README e
os exemplos já estão nesta forma.

### Quebra de linha dentro de parênteses
Dentro de `()`, `[]` e `{}` a linha quebra à vontade, sem `...`, com vírgula final opcional e comentários entre os argumentos:
```
PI1 = simple_c(
  inputs={vo: adc, vref: ref},      % nome no código C: rede do modelo
  outputs={d: d0},
  parameters={Kp: Kp, Ki: Ki},
  Ts=inherit,
)
```
Uma IA muda um argumento sem reescrever a linha inteira.

### Cada informação num lugar só
| Antes | Agora |
|---|---|
| `model pll_lab(abc, theta, f, en)` e as mesmas portas em `ports` | `model pll_lab`; portas só em `ports` |
| `nin=2`, `nout=1` | Inferidos de `inputs` e `outputs` |
| `inNames='vo, vref'`, `outNames='d'` | `inputs={vo: adc, vref: ref}`, `outputs={d: d0}` |
| `fn='srf_pll'`, `args='P'`, `out='vo'`, `steady('vo', ...)` | `fn=srf_pll`, `args=[P, Ts]`, `out=vo`, `steady(vo, ...)`: referências sem aspas, que o validador confere |
| `Ts=-1`, `Ts=0` | `Ts=inherit`, `Ts=continuous`; também `dt=auto`, `none` |
| `outputs='hold'`, `edge='rising'`, `side='left'` | `outputs=hold`, `edge=rising`, `side=left`: opções fixas da linguagem sem aspas |

Aspas ficam só para texto livre (`label=`, opções em `choices`) e nomes de arquivo. Toda lista usa colchetes (`[P, Ts]`,
`['a', 'b']`, `[1 2; 3 4]`); chaves ficam só para associações com dois-pontos (`{vo: adc}`).

### Blocos programáveis com entradas, saídas e parâmetros nomeados
O código C de um `simple_c` usa os nomes de `inputs`, `outputs` e `parameters`, e `Ts`, que é sempre o período efetivo do bloco (já
resolvido o `inherit`; num subsistema disparado, o tempo entre bordas). Uma função de `script` recebe o mesmo por `args`.
```c
static float xi = 0.0f;
float e = vref - vo;
xi += Ki * Ts * e;           /* antes: xi += 200.0f * e * 5e-5f; mudar Ki ou fsw na janela não mudava nada */
d = Kp * e + xi;
```
Os dois exemplos tinham esse erro silencioso (ganhos e período escritos como números no C do buck e `1e-4` no PLL); foram corrigidos.

### Validador semântico
Lê o modelo sem simular e responde com código, linha, coluna, explicação e correção sugerida, para uma IA corrigir sozinha:
```
E104 — linha 23, coluna 28: propriedade desconhecida 'resistance' em resistor.
Você quis dizer 'R'?   Assinatura: resistor(p, n, R)
Correção: R1 = resistor(p=vo, n=gnd, R=10)
```

| Código | Situação | Nível |
|---|---|---|
| E101 | Componente inexistente (com sugestão de nome) | erro |
| E102 | Seção ou tipo de linha no lugar errado (`const` em `parameters`; `system` fora do modelo principal) | erro |
| E103 | Pino obrigatório ausente | erro |
| E104 | Propriedade desconhecida (com as disponíveis e a mais parecida) | erro |
| E105 | Argumento repetido, ou posicional depois de nomeado | erro |
| E106 | Nome não definido (rede de sinal sem origem, parâmetro, função) | erro |
| E107 | Duas saídas na mesma rede de sinal | erro |
| E108 | Porta elétrica ligada a sinal, ou domínios físicos diferentes (porta fasorial em porta elétrica instantânea) | erro |
| E109 | Dimensões incompatíveis (vetor de 3 num pino escalar) | erro |
| E110 | Rede elétrica sem referência | erro |
| E111 | Período de amostragem não resolvido (`inherit` sem origem discreta) | erro |
| E112 | `variants` sem um `case` para alguma opção em `choices` | erro |
| E113 | Sintaxe: `#`, `True`, `10k`, cerca não fechada, parêntese sem par | erro |
| E114 | Seção reservada para o futuro (`equations`, `events`, `initial`, `statemachine`, `domain`): lida como texto, ainda não simulada | erro |
| E115 | `require(...)` não atendido com os valores da janela | erro |
| E117 | Valor fora de `min`/`max`, ou de outro tipo que o padrão (um texto onde o padrão é número), no padrão ou num valor dado para a simulação; `size` que não é inteiro ≥ 1; `f_nom`, `S_base` ou `V_base` que não é positivo | erro |
| E118 | Portas físicas ligadas com `size` diferente, portas fasoriais com `representation` diferente, ou `abc`/`012` sem `size=3` | erro |
| E119 | Parâmetro de modelo (`component(...)`): modelo inexistente, `pins=` inválido ou em conflito, `choices`, `interface=`, valor dado de fora malformado e contrato de portas (porta que falta, domínio, direção, `size`, `type` ou `representation` diferente, porta obrigatória que a interface não liga) | erro |
| E121 | Região SEP (`sep_region`): configuração inválida ou incompatível, membro em duas regiões, região dentro de outra | erro |
| E122 | Bases da região SEP (`anchor`, `bases`, `base_decisions`): pino inexistente ou na referência, âncora sem `V_base`, bases incompatíveis na zona, laço de razões inconsistente, zona sem base; valor em pu ou % (`R='0.05pu'`) em parâmetro que não aceita, fora de região ou em zona sem base | erro |
| W208 | Bases da região SEP: relação residual entre a base manual e a razão nominal, razão do transformador indeterminada, ou registro de conversão para pu divergente, não numérico ou com base alterada. O W207 (portas fasoriais legadas) continua valendo | aviso |
| W209 | Valor de uma instância que escolhe um `case` de `variants` ou é estrutural, mas depende do `init`: a instância é montada com o padrão | aviso |
| W210 | `variants` dentro de um `case`: o conteúdo fica fora da simulação | aviso |
| W211 | Tamanho ou desenho em `external` com valor inválido ou acima do limite: fica fora do símbolo | aviso |
| W213 | Ligação de uma porta que a instância não tem com os valores que recebe (`when=`): fica fora | aviso |
| E120 | Submodelos em ciclo, direto ou por um parâmetro de modelo, com a cadeia inteira (`a1 > b1 > M: a1`) | erro |
| W201 | Parâmetro declarado e nunca usado | aviso |
| W202 | Nó ligado a um único terminal | aviso |
| W203 | Nome muito parecido com outro (`Vref` e `Vrf`) | aviso |
| W204 | Número fixo no código C ou no script onde há parâmetro com o mesmo valor | aviso |
| W205 | Bloco com `Ts=inherit` alimentado por origens discretas de períodos diferentes, múltiplos inteiros entre si: herda o menor | aviso |
| W206 | Idem, com períodos que não são múltiplos inteiros (100 µs e 150 µs): herda o menor, e as amostras não coincidem | aviso |
| W207 | Portas fasoriais com `V_base` diferente na mesma barra: a mudança de nível de tensão fica num transformador | aviso |

### Catálogo único de componentes
Um catálogo em JSON, gerado das definições do editor, descreve cada componente: pinos com tipo, parâmetros com tipo, unidade e limites.
```json
{"resistor": {"ports": {"p": {"type": "electrical"}, "n": {"type": "electrical"}},
              "parameters": {"R": {"type": "real", "unit": "ohm", "exclusiveMin": 0}}}}
```
O mesmo catálogo alimenta a janela de propriedades, o autocompletar, a ajuda, o validador, a leitura e escrita do `.evlm` e as IAs.
Mais adiante, três ferramentas para IAs: `evlm.catalog` (consultar componentes), `evlm.validate` (validar sem simular) e
`evlm.simulate` (simular e devolver resultados e `checks`).

### O que a revisão sugeriu e ficou como estava
- **`R = 10` sem metadados:** não entra; todo parâmetro é `param(...)`, para cada linha dizer o que é.
- **Unidade nas portas:** opcional, só documenta.

## 6. O que muda na implementação

O plano, em PRs pequenas e na ordem, está em [PLANO.md](PLANO.md). O leitor e o impressor do FastSim
([text-model.js](../../assets/js/fastsim/text-model.js)) passam a falar a forma nova; como o FastSim ainda é experimental, a forma
antiga deixa de ser lida. A PR #483 (salvar e abrir `.evlm` com fios, desenhos e análise) usa a forma antiga; ela pode entrar como está
e ser convertida junto com o resto.

## 7. Segunda revisão de 19/12/2026: candidata à versão 1.0

Lucas concordou com a segunda revisão externa: a sintaxe fica congelada e o investimento vai para o leitor, o formatador e o validador.
O que entrou:

- **Tabela de sinais:** `()` chamadas e agrupamento; `[]` listas, vetores e matrizes; `{}` associações com nome; `=` atribuição e
  argumento nomeado; `==` comparação; `:` associação dentro de `{}`; `%` comentário; `end` fim de seção.
- **Colchetes pelo contexto:** num argumento de bloco, `args=[P, Ts]` são dois itens separados, mesmo que `P` seja uma matriz; numa
  cerca `evls`, `A = [P, Ts]` é concatenação de matrizes. O leitor decide pelo lugar, nunca pelo conteúdo.
- **Parâmetros com nome nos scripts:** `args=[Kp, Ki, w0, Ts]` e `Ki*vq*Ts` no script, em vez de `P(2)*vq*Ts`; trocar a ordem de um
  vetor era um erro silencioso.
- **Partida dos subsistemas disparados:** `output(initial=0.25)` dá o valor antes da primeira execução; `trigger(runAtStart=true)` roda
  em t = 0 sem esperar uma borda. O `Ts` efetivo é o período da origem do disparo (inclusive na primeira execução); sem período
  conhecido, o bloco precisa de `Ts` numérico (E111).
- **Evento da portadora:** `carrier(y=c, sync=tick, f=fsw)` gera `tick` no início de cada período, como o PWM de um microcontrolador; a
  ISR dispara por `tick` e continua rodando com razão cíclica de 0 % ou 100 %, quando o pulso não tem bordas.
- **`requirements` com `require(condição, message='...')`:** conferidos antes de simular, com os valores da janela; `checks` continuam
  depois da simulação.
- **Porta condicional:** `locked = output(when=showLock)`; o mesmo `when=` dos parâmetros.
- **Exemplos corrigidos:** o PLL implementa a saída `locked` e um DSOGI de verdade (dois SOGI, sequência positiva, faixa de frequência);
  o buck dispara a ISR pelo `tick` da portadora, começa com `duty` em 0,25 e confere a razão cíclica contra `Vref/Vdc` com tolerância.

A partir daqui, nada de construções novas sem necessidade: a confiabilidade para IAs vem da validação automática, das mensagens de erro e
de uma só forma recomendada de escrever cada coisa.

## 8. Comparação com Modelica e Simulink (19/12/2026)

Uma terceira revisão comparou o `.evlm` com OpenModelica, Simulink, Simscape e Stateflow. Lucas aprovou incluir já na gramática o que
mudaria o leitor depois, e deixar o resto como extensão:

| Recurso | Na 1.0 |
|---|---|
| Arrays de componentes com `for k = 1:N` e `S(k) =`, expandidos antes de simular | Lido e formatado; expansão na conversão para o editor |
| Parâmetros estruturais (`structural=true`), que reconstroem a topologia | Lido; regra do validador: limites de `for` só com estruturais |
| Barramentos `bus(...)` com acesso `M.Vdc`, inclusive aninhados | Reservado: o leitor aceita, a simulação vem depois |
| Tipos nas portas: `type=uint16`, `float32`, `bool`, `fixed(16, 12)`, `bus` | Reservado |
| Seções `equations`, `events`, `initial`, `statemachine`, `domain` | Reservadas: lidas como texto, erro E114 "ainda não simulada" |

Decisões que acompanham:
- **O `.evlm` é independente do FastSim.** A especificação é da linguagem; cada motor diz o que suporta. Assim o mesmo modelo pode ir
  para outros motores, e a linguagem pode chegar perto do Modelica sem ser redesenhada.
- **Ordem de execução e transição entre taxas são regras do motor**, não da sintaxe: quando dois eventos coincidem, que valor é lido,
  atraso de cálculo e atualização no próximo período do PWM entram na especificação de cada motor.
- Ficam para depois, como infraestrutura própria: resolvedor geral de equações algébrico-diferenciais, redução de índice, código
  embarcado, FMI/FMU, simulação em ponto fixo e cossimulação.
