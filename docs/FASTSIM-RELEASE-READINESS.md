# Prontidão do FastSim para publicação Beta

Registro da auditoria final do EEVL FastSim (`experiments/fast-sim/`) antes da inclusão no catálogo principal. A base foi a `main` em `a8800d55`
(com as PRs #543, #545 e #567). As auditorias [#316](validation/auditoria-spice-fastsim.md) e
[#543](validation/fastsim-auditoria-543.md) foram lidas e **não** foram reabertas: o que elas fecharam não aparece aqui como pendência.
Critérios de evidência: [VALIDATION.md](VALIDATION.md). Contrato do aplicativo: [FAST-SIM.md](FAST-SIM.md).

## 1. Parecer

**O FastSim pode ser publicado como Beta**, com nível de validação **experimental**. A interface, os exemplos, as mensagens, o catálogo e a ajuda de
componentes estão nos três idiomas; a tradução da ajuda para inglês e espanhol foi feita por IA e não tem revisão humana (seção 5). Não há bloqueio P0 aberto. O EEVL Spice **não** foi promovido.

## 2. Escopo auditado

Abertura e inicialização; edição (inserir, mover, conectar, excluir, desfazer, copiar/colar, multisseleção); salvar/abrir/recuperar projetos e `.evlm`;
configuração, execução, parada e reinício da simulação; osciloscópios, gráficos, medições e exportações; diagnóstico de circuitos inválidos;
integração com o EEVL Scripts, Simple C Function e demais blocos programáveis; resoluções de tela; nomes, idiomas e separador decimal; exemplos;
PWA e modo offline; metadados e integração ao catálogo.

Os recursos que já têm teste automático próprio (edição, desfazer, `.evlm`, recuperação, diagnósticos, blocos C e Scripts) foram **conferidos pela
suíte existente**, não reexaminados à mão; o que foi exercitado diretamente num navegador está na seção 4.

## 3. Problemas encontrados e correções

### P0, bloqueio de publicação (corrigido)

| # | Problema | Correção |
|---|---|---|
| 0 | **O compilador C (Simple C Function) não funcionava offline.** O pacote levava só o `index.js` do shim WASI (`assets/vendor/browser-wasi-shim/`); os módulos que ele importa ficavam de fora. O teste offline anterior só contava arquivos do compilador no manifesto e passava mesmo com zero. | O gerador do manifesto segue os `import` do shim; o teste compila e executa um bloco C com a rede desligada e falha se o pacote não listar o compilador. |
| 1 | **A simulação não rodava offline.** Antes de criar o Worker, o aplicativo fazia uma sonda `fetch(WORKER_URL, {method: 'HEAD'})`; o service worker só responde a GET, então, com a rede desligada, toda execução terminava em "não foi possível iniciar o Worker", mesmo com o pacote offline baixado. Online o defeito não aparecia. Encontrado ao desligar a rede num navegador real. | A sonda passou a ser GET (o Worker tem 6,5 KB e vem do cache). Teste de regressão em `tests/fastsim-release.test.mjs` e verificação de navegador `scripts/check-fastsim-offline-browser.mjs`. |

### P1, corrigidos antes de publicar

| # | Problema | Correção |
|---|---|---|
| 2 | **Nome do produto inconsistente**: "Fast Sim", "Fastsim" e "FastSim" conviviam na interface, na ajuda, nos documentos, no `CITATION` e nos testes (240 arquivos). | Padronizado "FastSim" (identificadores como `eevl-fastsim-model` e nomes de arquivo não mudam; "Fast Run" do EEVL Scripts é outra coisa e não foi tocado). `build-citation`, manifesto e índices regenerados. |
| 3 | **Vírgula decimal** em pt-BR e es nos cursores das figuras (`2,5 ms`) e no painel Comparar (`toLocaleString(undefined)`, que usa o idioma do navegador), contra a regra de ponto decimal em todos os idiomas ([I18N.md](I18N.md)). | `Intl.NumberFormat('en', …)` nos dois pontos; teste de `formatQuantity` atualizado. |
| 4 | Recusas ao ampliar o bloco por texto longo (`display-too-large`, `display-resize-connectivity`) apareciam **só em português**. | Chaves `reason.*` nos três idiomas em `locales.json`. |
| 5 | A dica `inspector.idealSymbolHint` aparecia como chave crua no inspetor de capacitor/indutor do FastSim (pendência registrada na #543). | Texto traduzido, correto para o FastSim (o modelo tem `rser`/`rpar`, então a frase do Spice "sem perdas" não serviria). |
| 6 | `scripts/check-help-browser.mjs` estava desatualizado (esperava 12 componentes; a ajuda tem 93) e **os verificadores de navegador da ajuda, de origem de parâmetro e de estado por aba não rodavam na CI**. | Verificador corrigido; ajuda e novo verificador offline incluídos em `.github/workflows/checks.yml`. |

### Catálogo (feito)

Entrada `fast-sim` em `data/simulators.json`: título **EEVL FastSim**, versão `beta-2026-12-20`, `status: available`, caminho
`experiments/fast-sim/index.html`, categoria Eletrônica de Potência, dificuldade avançada, descrição técnica e acessível em pt-BR, en e es, palavras-chave,
autoria, miniatura `assets/images/fast-sim.webp` (imagem escolhida pelo autor: painel fotovoltaico, torre de transmissão, PWM com senoide, IGBT com diodo e
motor; completada com branco para 2:1, a proporção do cartão), `validation: ["experimental"]`. O pacote offline passou de "integração" para simulador do catálogo (um pacote só, 930 recursos). `noindex` e o
rótulo "(experimental)" da página foram mantidos, como no EEVL Scripts. `ai-connection` continua como integração.

## 4. Evidências

Ambiente: Windows 11, Node 26, Microsoft Edge 159 (Chromium) em modo headless, clone com fins de linha LF (igual à CI).

**Navegador real**

- `check-fastsim-release-browser.mjs` (novo): os 13 exemplos de `examples.js` abrem, simulam e geram figuras em pt-BR, en e es (1366×900) e uma amostra em
  390×800 e 820×1100: **sem erro de console, sem amostra não finita, sem chave de tradução crua, sem rolagem horizontal**. Tempos de 0,8 s (RL com PI) a
  7,5 s (inversor com motor, 20 409 pontos; 80 001 pontos no DAB em 2,9 s). Capturas de tela dos exemplos foram examinadas por amostragem.
- `check-fastsim-offline-browser.mjs` (novo): baixa o pacote (930 recursos), **derruba o servidor** e reabre os 13 exemplos (en) e quatro deles em pt-BR e es:
  todos simulam; um bloco Simple C é compilado e executado; a ajuda abre em pt-BR, en e es.
- Passam: `check-canvas-parity`, `check-help` (corrigido), `check-tab-sim-state`, `check-worker` (9/9), `check-c-wasm` (10/10, sem violação de CSP),
  `check-param-origin` (uma falha intermitente numa primeira rodada, `__fastSimTest` indefinido logo após o carregamento; passou na repetição, não investigada).

**Testes automáticos**: `node --test tests/*.test.mjs` no clone LF: 8 363 testes, 8 328 passam, 32 ignorados (funções Octave não puras), 3 falham,
nenhuma no FastSim: `citation.test` (o teste monta um caminho `C:\C:\…` no Windows), `editor-wire-quality` (layout automático do `logic-d-flipflop` sem layout
salvo, também falha na `main` limpa, não é do FastSim) e `script-translate` (limite de 1 s do tradutor sob carga; passa isolado). A CI em Linux é a referência.
`scripts/check.mjs`: 28 entradas de catálogo, 297 chaves de tradução por idioma. Novo `tests/fastsim-release.test.mjs` (6 testes: catálogo, miniatura,
pacote offline, metadados, paridade de traduções, sem sonda HEAD).

**Confiabilidade numérica: mapa dos casos pedidos para a evidência existente.** Nenhum algoritmo numérico foi alterado; não surgiram evidências para isso.

| Caso | Evidência já na `main` |
|---|---|
| RL, RC, RLC | `fastsim-crosscheck` (RLC série contra `ode45` com RelTol 1e-10 e contra a solução analítica; térmico; mecânico), [linear-circuits.md](validation/linear-circuits.md) |
| Buck em CCM, DCM e transição | `fastsim-buck-reference`, `fastsim-buck-transition` (degrau de carga CCM→DCM com PI), `fastsim-events` (dt grosso contra referência fina) |
| Retificador trifásico controlado | `fastsim-example`, exemplos `rectifier-12-pulse(-scr)`; [validação parcial](../scripts/validation/fastsim-rectifier-12-pulse/README.md): só o caso SCR + RL é analítico |
| Inversor PWM e motor de indução | exemplo `inverter-motor`; `fastsim-crosscheck` nº 7 (torque médio do motor de indução contra o circuito equivalente, s = 3 %) |
| Transformadores mono e trifásicos | `fastsim-audit-543-transformer`, `fastsim-transformer-levels`, `fastsim-transformer3ph` ([#543](validation/fastsim-auditoria-543.md); trifásico só por regressão) |
| Controle discreto com Ts fora do múltiplo do passo | `fastsim-discrete-rates`, `fastsim-sample-offset` (múltiplas taxas, offset, Ts fora da grade com erro explícito) |
| Eventos simultâneos e localização de chaveamento | `fastsim-events`, `fastsim-logic-events`, `fastsim-source-events`, `spice-many-events` |
| Modelos eletrotérmicos e perdas | `fastsim-thermal-panel`, `fastsim-audit-543-igbt`, `fastsim-igbt-reverse`, [#567 (buck_perdas)](SCRIPT-TABLES-TRACEABILITY.md) |
| Arranjos fotovoltaicos | `fastsim-pv-generator`, `fastsim-pv-integration`, `photovoltaic*` |
| Scripts, varreduras e `parfor` | `script-parfor-simulate` (`parfor` bit a bit igual ao `for`), `script-table-buck`, `script-table-bench` |

Lacunas que **não** foram preenchidas com testes novos por falta de referência independente nesta PR (seção 6): a comparação externa do inversor,
`Err`, o trifásico com referência analítica.

## 5. Pendências

### P1 resolvido: ajuda dos componentes em inglês e espanhol

As 93 páginas de componentes e os 5 tutoriais, que existiam só em pt-BR, ganharam versões `en` e `es`. A tradução é **feita por IA (modelo Haiku) e
não foi revisada por uma pessoa**: a terminologia foi conferida só por amostragem. Equações, trechos de código, nomes de variáveis, parâmetros e
pinos ficaram fora do texto enviado ao tradutor (ou foram conferidos depois); um teste em `tests/fastsim-release.test.mjs` exige a mesma estrutura do
português, `tex`/`id`/`type` idênticos, o mesmo código (só comentários mudam) e as mesmas fórmulas em linha. Os rótulos de interface citados entre «»
usam as traduções do próprio aplicativo quando há correspondência exata; os demais, e as mensagens de erro citadas, podem divergir do texto da tela.
Ao mudar uma página em pt-BR, atualize também `en` e `es`.

### P2, depois da publicação

- Comparação externa (SPICE/PLECS) dos exemplos de inversor, de `Err` (recuperação reversa) e da comutação com carga indutiva; trifásico compartilhado sem
  referência analítica própria; nível `ideal` do transformador sem magnetização de referência; retificador de 12 pulsos completo ainda não validado
  (limites já registrados em [VALIDATION.md](VALIDATION.md) e na #543).
- Localizador `precise` com limitação reproduzível ([FAST-SIM.md](FAST-SIM.md), seção do retificador).
- Teste de toque em dispositivos reais, Firefox e Safari; só Chromium (Edge) foi exercitado, com emulação de tela de celular e de tablet.
- Verificador de origem de parâmetro com falha intermitente (item acima) e o teste `citation` com caminho do Windows.
- O verificador de lançamento (`check-fastsim-release-browser.mjs`) leva alguns minutos; fica como verificação manual e não entra na CI.

## 6. Nível de validação declarado

`experimental`, como o EEVL Scripts. Há evidências analíticas e de redes independentes para elementos específicos (transformador k = 1, IGBT convencional,
resistências parasitas, corrente do indutor, SCR + RL, buck e RLC), documentadas, mas o aplicativo como um todo **não** tem comparação com ferramenta
externa nem com medições, então nenhum nível acima de `experimental` foi atribuído ao catálogo e `validationEvidence` ficou vazio, seguindo o critério de
[VALIDATION.md](VALIDATION.md) de não inferir nível pela presença de testes.

## 7. Como repetir

```powershell
npm.cmd test
node scripts/check.mjs
$env:CHROME = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
node scripts/check-fastsim-release-browser.mjs --shots=capturas
node scripts/check-fastsim-offline-browser.mjs
```
