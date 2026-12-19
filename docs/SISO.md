# Integração do SISO / SISO integration

Este documento mantém a descrição da integração e o inventário confirmado abaixo.
Diretrizes atuais: [arquitetura](../ARCHITECTURE.md); API pública: [API.md](API.md).

## Português
O arquivo fornecido `Control Systems/SisoApp - projeto de controladores.html` permanece intacto
e é a **referência de regressão** do SISO. O programa se identifica como SISO Design App, baseado
no PythonSisoDesignApp, Prof. Lucas V. Bellinaso, UFSM. A atribuição foi preservada, sem usar
marcas institucionais.

**Desde 19/12/2026 o SISO integrado evolui** (decisão do autor). Até então,
`simulators/control-systems/siso/app.html` era uma cópia com duas alterações (Plotly local e a
proteção de `renderRows()` enquanto `P` é `null`). Agora o aplicativo é:

- `app.html`: estrutura e estilos da interface, sem script embutido;
- `app.js`: interface, estado e fluxo do aplicativo;
- `model.js`: modelo específico, sem DOM: parser dos campos, planta processada (`computePlant`),
  fatores do controlador, malha fechada (`closedLoopSS`), simulação de passo fixo (`simulate`),
  constantes de erro estático e configuração (validação, arquivo e link);
- funções numéricas gerais importadas de `assets/js/core/` (polinômios e raízes, matrizes,
  `tf2ss`, `c2d`, `pade`, `makeFR`, `margins`, `logspace`) em vez das cópias internas.

As equações, parâmetros e métodos não foram alterados, com duas exceções documentadas. O `c2d` do
núcleo balanceia A antes da exponencial matricial (arredondamento da ordem de 1e-13 nos casos bem
condicionados; ver [API.md](API.md)). E a fase da resposta em frequência (`makeFR`) passou a ser
contínua: o original somava atan2 dos fatores, que salta 360° quando ω passa por uma raiz no
semiplano direito com parte imaginária (ou, no discreto, por uma raiz à direita do círculo na mesma
altura). Esse salto deslocava o Bode de fase e gerava cruzamentos de fase e margens de ganho
espúrios, por exemplo com zeros 1 ± 2j. Sem essas raízes o resultado é idêntico ao original; com
elas, as margens agora coincidem com a avaliação direta de L (`analysis.margin`). A regressão
compara o integrado com o original:

- `tests/siso-model.test.mjs`: parser, planta processada (contínua, com Padé, ZOH com atraso,
  discreta, com G_f), fatores, malha fechada e simulação contra as funções do original
  carregadas em `vm` por `tests/helpers/siso-reference.mjs` (tolerância relativa 1e-12 na
  planta e 1e-10 na simulação contínua; igualdade exata no discreto);
- `node scripts/check-siso-browser.mjs` (Chrome/Edge headless): para todos os exemplos, as
  métricas exibidas e os polos de malha fechada são iguais aos do original (o código MATLAB, que também era
  comparado, saiu da interface em 19/12/2026)
  (servido com Plotly local e a mesma proteção de inicialização); também testa a API, o link e os
  controles de arquivo;
- `node scripts/check-presenter-browser.mjs --only-siso`: modo apresentador e uso offline.

`docs/provenance.json` registra o SISO em `adaptations`, com o hash do original. O
`scripts/integrate-simulators.py` não regenera mais o SISO.

Classificação atual: **experimental**. A regressão mostra igualdade com o original, não validação
científica; não foram fornecidas comparações analíticas independentes do aplicativo completo nem
medições. Os testes analíticos das funções do núcleo estão em `tests/core-*.test.mjs`.
A notação passou a ser G_c com o ganho K incluído (T = G_c·G_p·G_f), como já faziam os códigos
MATLAB e Python gerados; o cálculo sempre aplicou K uma única vez.

Plotly 2.35.2 é uma dependência herdada necessária aos gráficos; sua licença MIT está em
`assets/vendor/plotly-LICENSE`. A tradução continua pela sobreposição de textos
`assets/js/legacy-locales/siso.js` (en/es), aplicada pela página `index.html`.

### Arquivo e link

O cabeçalho tem os controles compartilhados de arquivo (`assets/js/project-controls.js`): Novo,
Abrir, Salvar, Salvar como, arquivos recentes e recuperação local da sessão. O arquivo é JSON no
envelope comum de projetos (`application: "siso-design"`, `kind: "configuration"`,
`schemaVersion: 1`, em `data`). O conteúdo de `data` é o mesmo objeto do botão
"Copiar link da configuração" (`#c=` em Base64 URL):

| Campo | Conteúdo |
|---|---|
| `funit` | `"Hz"` ou `"rad"` (apenas exibição) |
| `plant` | `domain` (`"c"`, `"zoh"`, `"d"`), `num`, `den`, `fnum`, `fden` (texto como nos campos), `Ts` (s), `delay` (s), `pade` |
| `ctrl` | `kdb` (dB), `sign` (±1), `kmin`/`kmax` (faixa do controle, dB), `rows`: `{en, type, w, zeta}` com `w` em **rad/s** |
| `req` | `os` (%), `tr`, `ts`, `tstep` (s); vazio desativa |
| `dist` | `T`, `dt` (s) e `rows`: `{en, input: r/du/dy/dm, type, f (Hz), t, a, rate}` como na aba Distúrbios |
| `params` | `rows`: `{name, nom, min, max}` (até 12; mínimo ≤ nominal ≤ máximo); `family`: `{mode: none/vertices/grid/montecarlo, n (2–10, grade), count (1–200, Monte Carlo), seed}` |

`type` de fator: `integrator`, `real pole`, `complex pole`, `differentiator`, `real zero`,
`complex zero`, `unit delay` (só discreto). Tipos de sinal: `steps`, `sine`, `square`,
`triangle`, `PWL`, `P-PWL`, `noise`. Configurações inválidas não são salvas nem abertas.
Links antigos continuam aceitos (seções parciais são mescladas aos valores atuais).

### API

O aplicativo publica `window.siso` (na página do EEVL: `iframe.contentWindow.siso`, mesma origem),
para EEVL Scripts, testes e agentes de IA montarem um projeto e a pessoa conferir na tela. Cada
alteração atualiza a interface e devolve `getResults()`. Entradas inválidas lançam `TypeError` e
não alteram o estado.

| Membro | Efeito |
|---|---|
| `getConfig()` | configuração atual (formato acima) |
| `setConfig(patch)` | mescla seções parciais e recalcula |
| `loadConfig(cfg)` / `reset()` | substitui pela configuração completa / pela inicial |
| `setPlant(p)`, `setController(c)`, `setRequirements(r)`, `setDisturbances(d)` | mesclam uma seção (`rows` é substituída inteira) |
| `setGain(k)` | ganho linear com sinal; amplia a faixa do controle se necessário |
| `addFactor({type, w, zeta, en})`, `removeFactor(i)` | edita os fatores do controlador (`w` em rad/s) |
| `getResults({series, maxPoints})` | resultados; com `series: true`, respostas amostradas (até `maxPoints`, padrão 2000) |
| `setParameters(rows)`, `setFamily(f)` | parâmetros variáveis e família de plantas (`f` parcial é mesclado) |
| `factorTypes`, `disturbanceTypes`, `disturbanceInputs`, `familyModes`, `version` | constantes do contrato (versão 1) |

`getResults()` devolve: `ok` e `messages` (planta, controlador, distúrbios, erro); `domain`, `Ts`,
`delay`, `variable`; `gain` (`linear`, `dB`, `sign`); `plant`, `sensor`, `controller` (com `K`),
`openLoop` como `{num, den}` em ordem decrescente (polos e zeros como `[re, im]`);
`closedLoopPoles`; `stability` (`stable`, `unstable`, `marginal`); `margins` (`phaseDeg`,
`gainCrossover` em rad/s, `gainDb`, `phaseCrossover` em rad/s; `null` quando não há cruzamento);
`steadyState` (`type`, `kp`, `kv`, `ka`, `errors` ao degrau, rampa e parábola, `Infinity` quando
ilimitado, `null` se a malha for instável); `step` (só se estável: `overshootPct`, `riseTime90`,
`settlingTime2pct`, `settled`, `finalValue`, `steadyStateError`, `tFinal`, `requirements`); com família,
`family` (`count`, `invalid`, `unstable`, `worst` e `members`, cada um com os valores dos parâmetros,
estabilidade, margens, sobressinal, acomodação e polos de malha fechada).
A ferramenta de AI Connection para o SISO ainda não foi criada; esta API é a base para ela.

### Exemplos, Nyquist/Nichols e layout (19/12/2026)

- **Exemplos no topo** (botão "Exemplos", como no EEVL Scripts e no Fast Sim): dez configurações completas
  (planta, controlador, requisitos e, no buck paramétrico, parâmetros), todas com malha fechada estável e
  margem de fase acima de 20° (conferido pelo teste de navegador). Substituem o seletor de planta da aba
  Planta. Link direto: `app.html?example=<id>` (por exemplo, `dc-motor-lead`).
- **Nyquist e Nichols** sob demanda: o botão "Abrir Nyquist e Nichols", à esquerda da unidade de
  frequência, mostra um cartão acima do Bode com T(jω) (ω > 0 contínuo, ω < 0 tracejado, ponto −1 e círculo
  unitário) e o diagrama de Nichols (fase × módulo, pontos críticos em −180° + k·360°, 0 dB), ambos na grade
  de frequências do Bode e com a família de plantas em traço fino. A faixa do Nyquist vai até 1,5 vez o maior
  |T| ≤ 20 (mínimo ±2); ramos que vão ao infinito (integradores) saem da área.
- **Painel lateral ajustável:** o divisor entre o painel de configurações e os gráficos pode ser arrastado
  (ou movido com as setas do teclado); a largura fica guardada neste navegador.
- **Sem WebGL** (por exemplo, aceleração de hardware desligada no Edge), o lugar das raízes usa SVG com até
  8000 pontos em vez de `scattergl`, que mostrava "WebGL is not supported".
- **Entrada direta:** a página do SISO abre em página inteira (sem a apresentação prévia), mantendo a barra do
  EEVL com idioma, tema, preparo offline e o botão do apresentador; o catálogo abre o SISO em nova aba
  (desde 19/12/2026, todos os aplicativos abrem em nova aba a partir da página principal).

### Interação direta nos gráficos (19/12/2026)

- **Lugar das raízes:** arrastar um polo ou zero do controlador muda a linha correspondente da tabela: fator
  real, a frequência (raiz em −ω; no discreto, em e^{−ωTs}); par complexo, ωn e ζ a partir do ponto (o
  conjugado acompanha). Integrador, derivador e z⁻¹ não se arrastam. Clicar (sem arrastar) a até 25 px do
  lugar escolhe o K do ponto mais próximo do lugar.
- **Bode:** arrastar horizontalmente o marcador de um polo ou zero do controlador muda a frequência (ζ
  mantido); arrastar verticalmente a curva de módulo de T muda o ganho K pela diferença em dB.
- Durante o arraste os eixos ficam fixos; no fim, a tabela e o ganho são atualizados. Fora desses alvos, o
  zoom e o deslocamento do Plotly continuam como antes. Limites: frequências positivas e, no discreto, abaixo
  de 0,999 vezes a de Nyquist; ζ entre 0 e 0,999.
- Teste de navegador (`scripts/check-siso-browser.mjs`): arraste de zero no lugar das raízes (−1 → −3) e no
  Bode (ω = 3 → 10 rad/s), clique no lugar (K do ponto) e arraste do módulo (+10 dB), por eventos de mouse
  reais via DevTools.

### Planta paramétrica (19/12/2026)

Acima da planta, "+ Incluir parâmetro variável" acrescenta linhas com nome, valor nominal, mínimo e máximo,
uma lixeira e um controle deslizante que move o nominal entre o mínimo e o máximo. Os nomes valem no
numerador e no denominador da planta, no sensor G_f e no atraso (que passa a aceitar expressão), por exemplo
`Vin/(L*C s^2 + L/R s + 1)`; parâmetro e s se separam com `*` ou espaço (`Ls` é um nome, não L·s). Ts não é
parâmetro: o controlador discreto é projetado para um Ts fixo. Sem parâmetros, o parser dá exatamente o
resultado anterior (identificadores só viram parâmetro se estiverem declarados).

A planta nominal (valores nominais) é a de todos os cálculos anteriores. Abaixo da tabela escolhe-se a
família de plantas, com o mesmo controlador:

- **Vértices:** todas as 2^k combinações de mínimo e máximo dos k parâmetros que variam;
- **Grade:** n valores igualmente espaçados por parâmetro (n^k plantas);
- **Monte Carlo:** `count` sorteios uniformes, reprodutíveis pela semente (mulberry32);
- **Somente a nominal:** sem família. Parâmetros com mínimo = máximo ficam fixos.

O limite é de 200 plantas (custo no navegador). Cada planta usa as grades da nominal: frequências do Bode,
faixa das margens, tempo final do degrau (até 4001 pontos) e os mesmos sinais da simulação com distúrbios
(só quando pontos × plantas ≤ 4·10⁶). A família aparece em traço fino no Bode (T), no lugar das raízes
(polos de malha fechada no K atual), no degrau e na simulação com distúrbios. As métricas mostram o nominal
e o **pior caso** (as **margens de fase e de ganho mínimas** aparecem em cartões próprios e, na aba Resultados,
com os valores dos parâmetros em que ocorrem; maiores sobressinal, subida e acomodação; quantas plantas instáveis), e o
✓ de um requisito exige que todas as plantas o atendam. Vértices nem sempre contêm o pior caso de sistemas
não convexos nos parâmetros; Monte Carlo e grade ajudam a conferir. O código do EEVL Scripts usa a planta
nominal e inclui a família (ver abaixo). O exemplo "Buck paramétrico" usa L, C, R
e Vin. Testes: `tests/siso-model.test.mjs` (parser, amostragem, validação) e `scripts/check-siso-browser.mjs`
(família, pior caso igual ao mínimo entre as plantas, traços, reprodutibilidade).

### Forma paralela do controlador (PID) (19/12/2026)

A aba Resultados separa G_c (com K) na forma paralela quando a estrutura é de um P, PI, PD ou PID:
contínuo `G_c(s) = Kp + Ki/s + Kd·s/(Tf·s + 1)`; discreto `G_c(z) = Kp + Ki·Ts/(z − 1) + Kd/(Tf + Ts/(z − 1))`
(integral e derivada por Euler progressivo, como `pid(Kp, Ki, Kd, Tf, Ts)` do MATLAB com os padrões). Método
(`pidParallel` em `model.js`): frações parciais exatas de G_c = N/D, D mônico de grau ≤ 2 com polos simples;
termo direto c0 e resíduo r = N(p)/D'(p) de cada polo. Integrador (s = 0 ou z = 1): Ki = r (contínuo) ou r/Ts.
Polo real de filtro p: contínuo Tf = −1/p e Kd = −r·Tf²; discreto Tf = Ts/(1 − p) e Kd = Tf·r/(p − 1);
Kp = c0 − Kd/Tf. Não é PID (e a aba diz por quê): imprópria, mais de dois polos, dois integradores, polo
complexo ou polo de filtro instável. Também mostra a forma padrão Ti = Kp/Ki e Td = Kd/Kp e avisa quando
Kd < 0 (o termo com filtro atua como atraso de fase). A API devolve `pid` em `getResults()`. Testes de
reconstrução exata e dos casos recusados em `tests/siso-model.test.mjs`.

### Código para o EEVL Scripts

A aba Resultados mostra o código do EEVL Scripts (os códigos MATLAB e Python saíram em 19/12/2026, a pedido
do autor), com **Copiar** e **Abrir no EEVL Scripts**: o botão abre o EEVL Scripts em outra aba, com o código
num arquivo novo `projeto_SISO.m`, sem executar. A passagem usa o localStorage da mesma origem
(`assets/js/scripts-handoff.js`: chave de uso único, expira em 10 minutos, até 2 milhões de caracteres;
o EEVL Scripts lê `?import=<id>`, abre o arquivo, grava as abas e só então apaga a entrada, de modo que
o recarregamento feito pelo service worker na primeira visita não perde o código). Quando G_c tem forma PID,
o script define `Kp`, `Ki`, `Kd`, `Tf` e `Gc = Kp + Ki/s + Kd*s/(Tf*s + 1)` (discreto com `z = tf('z', Ts)`),
com a função de transferência equivalente em comentário. Com variação paramétrica, o script inclui a
família: matriz `PAR` com os parâmetros de cada planta, `NUM`/`DEN` (e `ATRASO`, `NUMF`/`DENF` quando variam)
calculados pelo app, um laço que acumula `step` da malha fechada e `bode` da malha aberta de todas as plantas
nas figuras 1 e 2 junto com a nominal, e `[PmMin, iPm] = min(Pmf)` e `[GmMin, iGm] = min(Gmf)` com
`PAR(iPm, :)`, que devem conferir com as margens mínimas do app. A API devolve o texto em
`getResults().scriptsCode`.

O script define `Gc` (com K), `Gp`, `Gf`,
`T = Gc*Gp*Gf` e `MF = feedback(Gc*Gp, Gf)`, e calcula `margin(T)`, `pole(MF)`, `stepinfo(MF)` e
`step(MF)`. O atraso da planta entra como `'InputDelay'`, exato em `T` e em `margin(T)` (iguais às
margens do app). No contínuo, `MF` usa `pade(Gp, N)` com a mesma ordem de Padé das simulações do app, para
os números conferirem (o EEVL Scripts já aceita a malha fechada com o atraso exato). No
discreto (e com ZOH, em que a planta contínua com o atraso arredondado para múltiplo de Ts é
discretizada por `c2d` no próprio script), o atraso é inteiro e entra exatamente também em `MF`. `stepinfo` usa as próprias definições (subida 10–90%), diferentes das métricas
do app. Teste: `tests/siso-model.test.mjs` executa o script gerado no runtime real do EEVL Scripts
e confere os polos de malha fechada e a margem de fase em casos contínuos, com Padé, ZOH com atraso
e discretos (inclusive discreto com atraso de amostras: o código passa a planta sem o fator z^−d, que entra
uma única vez por `'InputDelay'`), e a margem de fase mínima da família contra o cálculo do app.
`scripts/check-siso-browser.mjs` confere a forma PID, as margens mínimas e a abertura do código no EEVL Scripts.

### Funções de transferência em LaTeX (19/12/2026)

G_p e G_f (aba Planta), G_c com os fatores da tabela (aba Controlador), G_c expandido e T (aba Resultados) são
renderizados com o KaTeX local (`assets/vendor/katex`), carregado por import dinâmico. Antes de o KaTeX carregar,
ou se ele falhar, fica a versão em HTML simples de antes. Só a apresentação muda: os números vêm das mesmas
funções (`fmt`, com notação científica escrita como `·10^{n}`).

### Erro em regime permanente

A aba Resultados e as métricas mostram o tipo N de T = G_c·G_p·G_f (G_c inclui o ganho K) e as constantes de erro
estático. Contínuo: N é o número de polos em s = 0, contado exatamente pelos coeficientes finais
nulos, e K_N = lim s^N·T(s). Discreto: N é o número de polos em z = 1 (deflação por z − 1 enquanto
|p(1)| ≤ 1e-9·Σ|p_i|) e K_N = lim ((z − 1)/T_s)^N·T(z). O atraso contínuo vale 1 em s = 0. Para o
erro e = r − y_m: degrau 1/(1 + K_p), rampa 1/K_v, parábola 1/K_a, válidos somente com malha
fechada estável; com G_f de ganho DC unitário, é o erro em y. O "Erro em regime (degrau)" da
simulação é lido no último instante e recebe o aviso "não acomodou" quando a resposta ainda está
fora da faixa de 2% no fim da simulação. Casos analíticos em `tests/siso-model.test.mjs`.

## English
The supplied source is preserved byte for byte and is the regression reference. Since
2026-12-19 the integrated SISO evolves: `app.html` (markup and styles), `app.js` (UI) and
`model.js` (app-specific model without DOM) import the general numerics from
`assets/js/core/` instead of internal copies. Equations, parameters and methods are unchanged;
the only known numerical difference is the core `c2d` balancing (about 1e-13 round-off).
`tests/siso-model.test.mjs` and `scripts/check-siso-browser.mjs` compare the integrated app with
the original (all examples show the same metrics and closed-loop poles). Since 2026-12-19 the Results
tab shows the parallel (PID) form of G_c, the minimum phase and gain margins of the plant family, and only the
EEVL Scripts code (with the PID gains and the family loop), with a button that opens it in EEVL Scripts. The app adds
shared JSON project files, the `window.siso` API and steady-state error constants (see the
Portuguese section for the contracts). Regression is not scientific validation; the laboratory
remains **experimental**. Author attribution is preserved.

## Inventário confirmado por inspeção (26/11/2026)

Registro histórico. Todas as funções abaixo foram localizadas no script do original
(hoje, as que permanecem no aplicativo estão em `app.js` e `model.js`).
Eram funções internas de um script HTML, **não módulos exportados**, nem uma API
MATLAB/Octave pronta. Assinaturas documentam o estado atual; não devem ser tomadas
como convenções definitivas para uma extração.

| Função existente | Papel e acoplamento a revisar |
|---|---|
| pmul(a,b), padd(a,b) | produto e soma de polinômios; coeficientes em ordem decrescente |
| polyFromRoots(rs) | coeficientes a partir de raízes, usa representação complexa interna |
| roots(pIn,init), aberth(c,n,init) | busca de raízes e iteração de Aberth; revisar escalas, condicionamento, convergência e inicialização |
| mmul(A,B), msolve(A,B) | matrizes por linhas; msolve resolve A·X=B com RHS matricial e pivotamento |
| expm(A) | escalonamento, quadratura e aproximação Padé de ordem 6 |
| charpoly(A) | polinômio característico por Faddeev–LeVerrier |
| tf2ss(num,den) | forma canônica controlável, retorna A/B/C/D/n; num/den em ordem decrescente |
| c2d(A,B,dt) | ZOH por exponencial da matriz aumentada; retorna Ad/Bd, não a API MATLAB completa |
| closedLoopSS(Gc,Gp,Gf) | constrói malha específica; entradas r/du/dy/dm, saídas y/uc; verifica denominador algébrico específico |
| simulate(sys,U,dt,discrete) | estado inicial zero, entradas por canais Float64Array; saídas por canal; não é motor híbrido genérico |
| pade(T,N) | aproximação de atraso, retorna num/den |
| makeFR(zeros,poles,k,discrete,Ts,delay=0) | cria avaliador de resposta em frequência |
| margins(fr,w0,w1) | análise de margens no intervalo fornecido; revisar cruzamentos múltiplos e tolerâncias |
| computeLocus() | lugar das raízes dependente do estado global do app; requer desacoplamento |
| stepResponse(sys,Gp,tf,discrete,Ts,wfast=0) | cálculo temporal ligado a configurações internas; revisar dependências antes de extrair |

Há helpers adicionais (normalização polinomial, representação complexa, análise e
formatação) que deverão entrar numa auditoria de dependências antes de reutilização.
Parsers de campos não constituem interpretador MATLAB/Octave genérico. O inventário
não altera classificação experimental, proveniência ou evidências científicas.

## Estratégia gradual de reutilização

1. Inventariar dependências numéricas e de UI, unidades, formatos, índices e tolerâncias.
2. Selecionar uma função independente com necessidade real de outro consumidor.
3. Criar módulo puro com contrato explícito e adaptador, preservando a referência original.
4. Padronizar nomes e comportamento conforme MATLAB/GNU Octave; documentar diferenças
   de assinatura, forma de vetor/matriz, complexos, amostragem, atrasos e convenções de sinal.
5. Testar casos analíticos e referências numéricas reproduzíveis; controlar condicionamento,
   resíduos, entradas inválidas e convergência.
6. Migrar um consumidor por vez e comparar respostas/margens/raízes antes e depois,
   com parâmetros e tolerâncias registrados; preservar exportações/configurações existentes.
7. Só ampliar a API depois de regressão e revisão. Não duplicar o aplicativo SISO.

Nenhuma extração ou mudança de algoritmo foi realizada nesta consolidação documental.

## Estado atual da extração

As funções numéricas puras selecionadas foram extraídas para `assets/js/core/`
([API.md](API.md)) com testes de regressão contra o original. **Desde 19/12/2026 o SISO integrado
usa esses módulos** (veja acima). Continuam no aplicativo, em `model.js`, por dependerem das
convenções do SISO: `closedLoopSS`, `simulate`, parser de campos, `computePlant` e fatores;
`computeLocus` e `stepResponse` continuam em `app.js`, ligados ao estado da interface. A extração
para o núcleo, quando houver outro consumidor, segue a estratégia acima.

## Apresentação compartilhada (03/12/2026)

A página `index.html` adiciona botão de apresentação pelo adaptador `presenter.js`
e estilos `presenter.css`. Captura o iframe da mesma origem, sem modificar
os cálculos. A vista passiva e a camada de anotações
são as mesmas do EEVL Scripts; hover consulta o Plotly da origem. As traduções dos
controles comuns não ampliam os idiomas revisados do simulador legado.
Guia e limites: [PRESENTER-INTEGRATION.md](PRESENTER-INTEGRATION.md).
Regressão: `node scripts/check-presenter-browser.mjs --only-siso` (7 cenários,
Edge 158.0.4370.45), incluindo desenho/undo, recarga e offline em subpasta.
