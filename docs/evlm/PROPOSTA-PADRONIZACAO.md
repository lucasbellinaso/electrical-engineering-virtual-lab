# Padronização da linguagem `.evlm`

Estado: **decidida em 19/12/2026, falta implementar** (ver seção 4). Nada aqui é lido pelo Fast Sim ainda; a sintaxe lida hoje está em [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md).
A referência ([README.md](README.md)) e os exemplos ([examples/pll_lab.evlm](examples/pll_lab.evlm) e [examples/buck_isr.evlm](examples/buck_isr.evlm)) já estão escritos nesta forma, para ver o resultado inteiro.

Objetivo: uma regra só para todo o arquivo, com a forma de chamada do Python onde ela ajuda, e o resto igual ao EEVL Scripts, que a
pessoa já escreve dentro das cercas. Quanto menos formas de linha, menos uma IA erra.

## 1. A regra

1. **Toda linha de conteúdo tem a mesma forma:** `nome = tipo(argumentos)`. Vale para portas, constantes, parâmetros, estados, pontas
   de prova, verificações (`checks`), componentes, posições, fios, desenhos, símbolo e as linhas do nível do modelo (`title`, `simulation`, `analysis`, bibliotecas).
   O `tipo` diz o que a linha é, então a linha se entende sozinha, sem olhar o cabeçalho da seção.
2. **Argumentos como no Python:** primeiro os posicionais, depois os nomeados (`chave=valor`), em qualquer ordem. Cada tipo diz quais
   posicionais aceita (o valor de um `param`, as opções de um `choice`, as duas pontas de um `wire`); o resto é sempre nomeado.
   Pinos de componente são sempre nomeados.
3. **Valores são expressões do EEVL Scripts:** números (`1e3`, `0.707`), matrizes (`[1 2; 3 4]`), `pi`, `inf`, `sqrt(2)`, nomes de
   parâmetros e comparações (`method=='dsogi'`). Assim o que vai num valor é o mesmo que vai no `init`.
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
| Listas de texto | `{'linha 1', 'linha 2'}` | Célula do EEVL Scripts; não exige linhas do mesmo tamanho, como `['a'; 'b']` exigiria. |
| Condições | `==`, `~=`, `&&`, `\|\|` | Iguais às do EEVL Scripts; `variant` e `when=` usam a mesma expressão. |
| Idiomas | `text(pt_BR='...', en='...')` | Argumento nomeado; o código do idioma troca `-` por `_` (`pt_BR` = `pt-BR`). |
| Versão | primeira linha `evlm 1` | É uma marca de arquivo, como `%YAML 1.2`: tem de ser lida antes de qualquer outra regra. |

## 3. Antes e depois, seção por seção

### Cabeçalho, título e descrição
```
% antes                                  % depois
model pll_lab(abc, theta, f, en)          model pll_lab(abc, theta, f, en)
  title pt-BR 'PLL de laboratório'          title = text(pt_BR='PLL de laboratório', en='Lab PLL')
  title en 'Lab PLL'                        description = text(pt_BR='...')
```
O cabeçalho `model nome(portas)` fica como está (igual a `function` do EEVL Scripts e `def` do Python).

### `ports`
```
% antes                                  % depois
ports                                     ports
  electrical vin, vout                      vin = electrical()
  input abc                                 vout = electrical(net=n1)        % liga a porta a outra rede
  output theta, f                           abc = input(label='Tensões de fase')
  enable en  outputs=hold  states=hold      theta = output(unit='rad')
  trigger sync  edge=rising                 en = enable(outputs='hold', states='hold')
end                                         sync = trigger(edge='rising')
                                          end
```
Tipos: `electrical`, `mechanical`, `thermal`, `input`, `output`, `enable`, `trigger`. Uma porta por linha.

### `constants` e `parameters` (forma 3, já decidida)
```
% antes                                                     % depois
Kp = 177.7   when(method='srf') group='PI'  % [rad/s] Ganho  Kp = param(177.7, unit='rad/s', when=method=='srf', group='PI', label='Ganho')
method = 'srf'  choice('srf', 'dsogi')       % Método        method = choice('srf', 'dsogi', label='Método')
showLock = true  check                                       showLock = check(true, label='Mostrar locked')
Ts = -1  sample                              % [s] Período   Ts = sample(-1, unit='s', label='Período')
k = 1.41421356                                               k = const(sqrt(2), unit='-', label='Fator de pico')
```
`const` só em `constants`; os demais só em `parameters`. O leitor recusa no lugar errado, com mensagem clara.

### `states` e `probes`
```
% antes                                  % depois
states                                    states
  S1 = [0 0]                                S1 = state([0 0])
end                                       end
probes                                    probes
  vo = n3:v,i                               vo = probe(net=n3, vars={'v', 'i'})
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
analysis                                          analysis = ac(input=REF.y, amp=0.1, out='vo', fstart=10, fstop=10e3, points=40)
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
Ao abrir e antes de simular, o Fast Sim confere se cada referência que acompanha um ramo (`@main`) tem commit mais novo que o gravado:
pela API do GitHub (o mesmo token, se for privado) ou, num link comum, pelo cabeçalho `ETag` e pelo hash. As consultas ficam guardadas
por alguns minutos, para respeitar o limite de consultas da API. Se há versão nova, aparece uma faixa com o bloco que mudou, a mensagem
do commit, o autor e a data, e quatro opções:

- **Atualizar:** passa a usar o commit novo e marca o arquivo como modificado (o `commit=` muda ao salvar).
- **Manter a versão atual:** continua no commit gravado; a faixa não volta para esse mesmo commit.
- **Ver mudanças:** abre o compare do GitHub entre os dois commits.
- **Comparar versões:** simula com o commit gravado e com o novo e abre os dois resultados na aba **Comparar** do Fast Sim, sobrepostos
  e rotulados pelos hashes curtos, com os `checks` de cada um (✓ ou ✗). Assim dá para ver as duas simulações antes de decidir.

#### Abrir um `.evlm` por link
- **Fast Sim > Abrir > Abrir de link:** aceita os mesmos links (`https://...`, `github:dono/repo@versão/caminho`, Google Drive). Um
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
2. **Ao simular** (botão Simular do Fast Sim ou `simulate()` do EEVL Scripts), se falta o token daquele repositório, abre a janela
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

### `variant`
```
% antes                                  % depois
variant method='srf'                      variant method == 'srf'
  netlist ... end                           netlist ... end
end                                       end
```
A condição é a mesma expressão de `when=`.

### Desenho: `layout`, `wires`, `drawings`
```
% antes                                          % depois
V1 at (60, 160) rot 90                            V1 = place(x=60, y=160, rot=90)
W1 from V1.p to X1.vin via (60, 120)              W1 = wire(V1.p, X1.vin, via=[60 120])
junction J1 at (480, 110)                         J1 = junction(x=480, y=110)
label NL1 net_label 'Vbus' at (320, 120) mirror   NL1 = net_label('Vbus', x=320, y=120, mirror=true)
TXT1 = note(text=['a'; 'b']) at (200, 380)        TXT1 = note(text={'a', 'b'}, x=200, y=380)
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
  c1 = steady('vo', min=11.8, max=12.2, after=5e-3, label='Saída regulada')
  c2 = settle('vo', within=0.02, before=4e-3)
  c3 = peak('iL', max=8)
  c4 = rms('iL', target=2.4, tol=0.05, after=5e-3)
  c5 = expect('max(abs(vo(t > 5e-3) - Vref)) < 0.3', label='Erro pequeno')
end
```
- O primeiro argumento é o sinal: nome de uma ponta de prova ou de uma rede, entre aspas.
- `after=` e `before=` limitam a janela de tempo (em segundos). Tipos: `steady` (fica entre `min` e `max`), `settle` (entra na faixa
  de ±`within` do valor final antes de `before`), `peak` (máximo e mínimo), `rms` e `mean` (`target` com `tol` relativa, ou
  `min`/`max`), `overshoot` (`max` relativo), `expect` (uma expressão do EEVL Scripts, como texto, avaliada com os sinais e `t`).
- **Se um falha:** a simulação termina normalmente; o editor marca a linha do check com ✗, o valor medido e o limite; o painel de
  resultados lista os checks com ✓ ou ✗. Pelo EEVL Scripts, `r = simulate('modelo.evlm')` devolve `r.checks` (nome, passou, valor);
  `simulate(..., strict=true)` para com erro no primeiro que falhar, para usar em testes e provas.
- `checks` também pode ficar dentro de uma `variant`, para verificar só aquela implementação.

### `external` (símbolo do bloco)
```
% antes                                          % depois
size 120 x 80                                     symbol = box(width=120, height=80, label='PLL')
label 'PLL'                                       abc = pin(side='left', order=1)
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

## 5. O que muda na implementação

O plano, em PRs pequenas e na ordem, está em [PLANO.md](PLANO.md). O leitor e o impressor do Fast Sim
([text-model.js](../../assets/js/fastsim/text-model.js)) passam a falar a forma nova; como o Fast Sim ainda é experimental, a forma
antiga deixa de ser lida. A PR #483 (salvar e abrir `.evlm` com fios, desenhos e análise) usa a forma antiga; ela pode entrar como está
e ser convertida junto com o resto.
