# FastSim: plano de melhorias

Estado: **plano (rascunho para revisão do autor). Nada aqui está implementado.** Este documento reúne, em seções numeradas
por item, as melhorias propostas para o FastSim (`experiments/fast-sim/`). Hoje são **6 itens**. Cada item é independente e pode virar uma ou mais PRs.
Novos itens entram no fim, com o próximo número, sem alterar os anteriores.

Contratos vigentes (não duplicados aqui): [FAST-SIM.md](FAST-SIM.md), [FASTSIM-RELEASE-READINESS.md](FASTSIM-RELEASE-READINESS.md),
[COMPONENT-HELP.md](COMPONENT-HELP.md), [I18N.md](I18N.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [ARCHITECTURE.md](../ARCHITECTURE.md).

| Item | Tema | Estado |
|---|---|---|
| 1 | Tutorial «Comece por aqui» com destaque (spotlight) | plano |
| 2 | Categoria «Cargas e Geradores» (troca do rótulo da paleta) | plano |
| 3 | Carga/gerador de potência constante (DC, AC monofásico, AC trifásico) | plano |
| 4 | Controlador C completo | plano |
| 5 | DSP simulado (A/D, D/A, quantização, atraso de cálculo) | plano |
| 6 | Controlador caixa-preta (Wasm) | plano |

---

## Item 1 — Tutorial «Comece por aqui»

### 1.1 Objetivo e não objetivos

**Objetivo.** O próprio FastSim apresenta, na tela real, cada uma de suas partes, destacando-a e explicando-a, como fazem muitos
programas: escolher componentes, escolher o tipo dentro de um mesmo componente, ligar, definir o tipo de simulação, script
inicial (`init`), executar, script final (`post`), workspace, figuras, salvar e comparar execuções. Um estudante que nunca viu o
aplicativo deve conseguir, em cerca de 5 a 8 minutos, montar e simular um circuito simples e ler o resultado.

**Não objetivos.** Não substitui a ajuda por componente ([COMPONENT-HELP.md](COMPONENT-HELP.md)) nem os tutoriais de funções
(`assets/js/help/tutorials/fastsim/`); o tutorial **aponta** para elas. Não ensina eletrônica de potência nem EEVL Scripts além do
mínimo para o primeiro uso. Não altera o motor, o formato do modelo nem equações existentes.

### 1.2 Estado atual relevante (levantado no código)

- Interface em três regiões, ids estáveis em `experiments/fast-sim/index.html`: dock esquerdo `#dock-left` (abas `#tab-folder`,
  `#tab-components`, `#tab-scripts` com sub-abas `#stab-init`/`#stab-functions`/`#stab-post`, `#tab-model`), centro (`#col-center`:
  barra de ferramentas com `#tool-select`, `#tool-wire`…, `#example-select`, `#sim-config`, `#run-sim`; `#canvas`), dock direito
  `#dock-right` (`#panel-workspace` com abas Workspace/Compare, botões `#ws-saverun` e `#ws-newfig`, `#fig-host`) e painel inferior
  `#panel-console`. Configuração da simulação em `<dialog id="sim-dialog">`.
- No celular (`max-width: 900px`, `assets/js/ui/editor-mobile.js`): uma vista por vez, escolhida pela barra inferior (`#tab-canvas`,
  `#tab-parts`, `#tab-netlist`, `#tab-ws`, `#tab-console`); o inspetor abre como folha sobre o diagrama; funções secundárias vão
  para o menu ⋯ (`#ce-menu-pop`).
- **Tipos dentro de um mesmo componente** são escolhidos no inspetor (menu «Tipo», chaves `inspector.menu.*` em `locales.json`; por
  exemplo transformador de 2 a 6 enrolamentos, fontes CA monofásica/bifásica/trifásica, parâmetro `level`). O botão **Help** do
  inspetor já abre a página do tipo escolhido.
- Há `projectTabs` (`assets/js/ui/doc-tabs.js`): cada projeto aberto mantém seu modelo, resultado e figuras; abrir uma aba nova não
  toca no trabalho do usuário.
- CSP da página: `style-src 'self'` e `script-src 'self' blob:`. Não há `style="..."` em marcação nem `innerHTML` com texto de
  usuário; posição por CSSOM (`el.style.setProperty`) é permitida.
- Preferências do editor: `assets/js/ui/editor-prefs.js` (acesso seguro a `localStorage`). i18n do app: `locales.json`
  `{idioma: {chave: texto}}`, `tr(chave)` com `{nome}` e fallback en → chave.
- **Não existe** hoje nenhum mecanismo de tour, spotlight ou onboarding no repositório (busca por `tour|spotlight|onboarding|coachmark`
  não encontra nada além de falsos positivos).

### 1.3 Decisões propostas (resumo)

1. **Motor genérico compartilhado**, texto e passos específicos do FastSim. Em linha com [AGENTS.md](../AGENTS.md) (infraestrutura de
   propósito geral em módulo compartilhado com testes próprios) e com o ROADMAP (FastSim e EEVL Spice compartilham a casca do
   editor): `assets/js/ui/guided-tour.js` (+ `assets/css/guided-tour.css`) recebe uma lista de passos e um adaptador do app. O EEVL
   Spice e o EEVL Scripts poderão reutilizá-lo depois; **esta PR não os altera**.
2. **Passos e textos do FastSim** em `experiments/fast-sim/tour/` (`steps.js`, `tour-locales.json`), fora do `locales.json` principal
   (mesmo padrão de `help-locales.json`), para não inflar o dicionário carregado em toda abertura. Carregamento sob demanda (import
   dinâmico) só quando o tutorial é aberto.
3. **Destaque sem bloquear**: halo visual com `pointer-events: none`; o usuário continua podendo clicar no elemento destacado e em
   qualquer outro. O tutorial se adapta ao que o usuário faz (seção 1.5), em vez de aprisioná-lo.
4. **Tutorial em aba de projeto própria** («Tutorial»), com um modelo pequeno pronto, para nunca sobrescrever o trabalho do usuário.
5. **Passos interativos opcionais**: cada passo «faça você» tem «Fazer por mim» e «Próximo»; nenhum passo exige acerto para avançar.
6. **Gatilho**: convite discreto na primeira visita + entrada permanente no menu e na ajuda (seção 1.8).

### 1.4 Mecanismo de destaque

**Alternativas avaliadas**

| Opção | Como funciona | Prós | Contras |
|---|---|---|---|
| A. Halo por `box-shadow` | Um `div` posicionado sobre o alvo com `box-shadow: 0 0 0 100vmax <cor translúcida>` e contorno | Simples; uma peça; anima bem; funciona sob CSP | Alvo com cantos arredondados e rolagem em contêineres exigem recálculo; vários alvos pedem vários halos |
| B. SVG com máscara | `<svg>` em tela cheia com `<mask>` e retângulos recortados | Vários buracos, cantos arredondados, formas livres | Mais código; custo de repintura; bloqueia cliques se não se usar `pointer-events: none` com cuidado |
| C. Quatro retângulos | Quatro `div` ao redor do alvo | Deixa o alvo clicável mesmo com overlay bloqueante | Costuras de subpixel; bloqueia o resto da tela, o que contraria a decisão 3 |
| D. `<dialog>` modal + `inert` | Torna o resto inerte | Foco preso nativamente | Impede o passo interativo; ruim para leitor de tela que precisa navegar o alvo |

**Escolha: A** (halo), com **B** como evolução somente se algum passo precisar de vários buracos. O halo é um elemento
`aria-hidden="true"`, `pointer-events: none`, posicionado por CSSOM; a caixa de explicação (popover) é a única parte focável.

**Alvos.** Cada passo declara `target` como seletor CSS, lista de seletores (halo envolve a união dos retângulos) ou função
`(ctx) => Element | DOMRect | null`. Para elementos **dentro do SVG do diagrama** (um componente inserido, um pino) o alvo é
resolvido por função que usa `data-id`/`data-type` do `editor-view.js` (`g.eev-comp`) ou a API do `view` para obter a caixa em
coordenadas de tela; os detalhes dessa API serão confirmados na implementação (**a verificar**; hoje só se sabe que o grupo do
componente carrega `data-id` e `data-type`).

**Posicionamento.** Função pura `placePopover(targetRect, popoverSize, viewport, prefer)`: tenta `bottom`, `top`, `right`, `left`
conforme `prefer`, recua para o lado com mais espaço, prende dentro da janela respeitando `env(safe-area-inset-*)` e, se nada
couber, usa centro da tela sem seta. Função pura, testável em Node.

**Recálculo.** `ResizeObserver` no alvo e no `visualViewport`, `scroll` (captura) nos contêineres rolantes, `transitionend` dos
painéis recolhíveis, `matchMedia(PHONE_QUERY).change`. Quadros agrupados com `requestAnimationFrame`; sem laço contínuo.

**Alvo ausente ou oculto.** Antes de mostrar o passo, executa `before(ctx)` (por exemplo abrir a aba certa) e espera o alvo por até
~1,5 s (`MutationObserver`). Se continuar ausente/oculto (`getClientRects().length === 0`), o passo aparece **centralizado, sem
halo**, com o texto «Esta parte não está visível agora», e o registro vai ao console de diagnóstico. Nunca lança erro nem trava.

**Movimento.** Transição curta do halo (≈150 ms); com `prefers-reduced-motion: reduce` não há animação. Cores só de tokens do
tema (`--blue`, `--paper`, `--ink`, `--line`); o escurecimento usa `color-mix` sobre `--ink`, com contraste do halo verificado em
claro e escuro.

### 1.5 Interação com o aplicativo e andamento dos passos

- **Adaptador do app** (`createFastSimTourAdapter`): único ponto que conhece o FastSim. Expõe `showPanel(view)` (desktop: `shell.expand`
  + `selectTab`; celular: `mobile.showPanel`), `openTab(id)`, `selectSubTab('init'|'functions'|'post')`, `openSimDialog()`/`closeSimDialog()`,
  `insertComponent(type, pos)`, `selectComponent(id)`, `loadTutorialModel()`, `run()`, `ensureResult()`, `events` (ver abaixo). O
  motor do tutorial **não** importa `app.js`, o que evita dependência circular e permite teste com adaptador falso.
- **Eventos** que podem avançar o passo (`advanceOn`): `click` no alvo, `component:added`, `component:selected`, `wire:added`,
  `inspector:opened`, `sim:configured`, `sim:finished`, `script:ran`, `figure:created`, `run:saved`. O app já tem pontos para a maioria
  (`onSelection`, `run-sim`, `ws-newfig`, `ws-saverun`); os demais viram `CustomEvent` em `document`, sem mudar comportamento.
- **Avanço é sempre opcional**: o botão «Próximo» existe em todo passo; o evento só o adianta e mostra «Feito ✓». Se o usuário fez
  a ação antes de chegar ao passo, o passo mostra «Você já fez isto» e permite seguir.
- **Passo com pré-condição** (ex.: «Workspace» exige um resultado): `requires: 'result'`. Se não houver, o adaptador roda o modelo do
  tutorial (rápido, poucos ms de simulação) e informa em uma linha.
- **Desfazer**: ações feitas «por mim» entram na pilha de desfazer do editor como uma única operação nomeada (`tour.undo`).

### 1.6 Roteiro dos passos

Modelo do tutorial: circuito pequeno e rápido, **proposto**: fonte de tensão CC + chave/PWM não são necessários; sugere-se um **RC
alimentado por degrau** (ou RLC) com `Vdc`, `R`, `C` definidos no `init`, uma Sonda e um `post` que calcula a constante de tempo.
Arquivo novo `experiments/fast-sim/examples/tour-rc.evlm` (formato de texto, [FAST-SIM-TEXT.md](FAST-SIM-TEXT.md)); valores exatos e
resultado analítico (`\tau = RC`) serão conferidos por teste, sem inventar números. Detalhes do modelo ficam para a PR de
implementação.

Cada passo: `id` estável (usado na retomada), `view` (vista de celular), `target`, título, texto curto (≤ 45 palavras), `advanceOn`
opcional, `learnMore` opcional (link para ajuda/tutorial de função), `phone` (substituições para celular).

| # | `id` | Parte destacada (desktop) | Celular (vista) | O que explica / pede | Avança em |
|---|---|---|---|---|---|
| 0 | `welcome` | tela inteira (sem halo) | — | O que é o FastSim; o tutorial usa uma aba própria; opções «Começar», «Agora não» | botão |
| 1 | `layout` | `#dock-left`, `#col-center`, `#dock-right`, `#panel-console` em sequência | `diagram` + barra inferior `.ce-tab` | As quatro regiões; o que cada uma faz | botão |
| 2 | `toolbar` | barra de ferramentas (`#tool-select`, `#tool-wire`, `#tool-erase`, `#tool-text`, `#tool-drawing`) | menu ⋯ + barra de ferramentas | Selecionar, fio, apagar, texto, desenho; atalhos V/W | botão |
| 3 | `palette` | `#tab-components`, `#palette-search`, `#cats-toggle`, `#palette` | `parts` | Componentes por categoria; filtrar; inserir (arrastar ou clicar) | `component:added` |
| 4 | `variants` | inspetor do componente selecionado: menu «Tipo» e botão **Help** | folha do inspetor | Mesmo componente, vários tipos (fonte CC/CA 1f-2f-3f, transformador por nº de enrolamentos); trocar o tipo muda pinos e parâmetros; Help explica o tipo | `inspector:opened` |
| 5 | `wiring` | `#tool-wire` e os pinos do componente | `diagram` | Ligar pinos arrastando; pino sobre pino conecta; ponto de junção | `wire:added` |
| 6 | `probe` | item «Sonda» na paleta e a Sonda no diagrama | `diagram` | Medir tensão/corrente numa rede; o que vira variável do workspace | `component:added` |
| 7 | `simtype` | `#sim-config` → `<dialog #sim-dialog>`, `#sim-fields` e o seletor «Tipo de simulação» | diálogo em tela cheia | Escolher o tipo (no tempo, etc.); `tStop`, `dt`; regra de ouro do passo (`dt` ≪ período de chaveamento) com link para [FAST-SIM.md](FAST-SIM.md) | `sim:configured` |
| 8 | `init` | `#tab-scripts` → `#stab-init`, `#script-host`, `#script-run` | `netlist` (vista Modelo) | Script inicial: define `Vdc`, `R`, `C`; roda antes da simulação; os componentes usam esses nomes; ↗ mostra a origem do valor (`param-origin`) | `script:ran` |
| 9 | `run` | `#run-sim`, `#run-progress`, `#run-status` | botão ▶ da barra | Executar (F5 / Ctrl+Enter); pausa e parada; o que aparece no console | `sim:finished` |
| 10 | `workspace` | `#panel-workspace`, `#ws-table`, `#ws-filter` | `ws` | Variáveis do `init` e sinais registrados; filtrar; de onde vem cada uma | botão |
| 11 | `figures` | `#ws-newfig`, `#fig-host` | `ws` (figuras) | Criar figura a partir de sinais; cursores/medidas na figura (com link para a ajuda das figuras, quando houver) | `figure:created` |
| 12 | `post` | `#stab-post`, `#analysis-host` («Análises»), `#script-run` | `netlist` | Script final: roda **depois** da simulação, vê o workspace do `init` + sinais e `t`; inserir análise (FFT, THD, medidas) | `script:ran` |
| 13 | `runs` | `#ws-saverun`, aba `#wtab-cmp` (Compare) | `ws` | Salvar a execução e comparar duas | `run:saved` |
| 14 | `files` | `#act-new`, `#act-open-file`, `#act-save-file`, `#example-select`, `#tab-folder`, `#tab-model` | menu ⋯ | Salvar/abrir modelo, exemplos, pasta, modelo em texto `.evlm` | botão |
| 15 | `help` | menu ⋯/ajuda, painel «Atalhos e gestos» do console | menu ⋯ | Onde achar a ajuda por componente, atalhos, e como **reabrir** o tutorial; próximos passos (exemplos) | botão |

Observações:

- A ordem segue o fluxo real do trabalho (montar → configurar → `init` → executar → ler → `post`), não a posição na tela. O `post`
  vem depois do workspace e das figuras porque só faz sentido com um resultado.
- Passos 3 a 6 podem ser **opcionais** se o modelo do tutorial já estiver pronto: o convite oferece dois caminhos, «Montar
  comigo» (passos 3 a 6 interativos) ou «Ver só a tela» (o adaptador carrega o modelo montado e os passos 3 a 6 viram apenas
  descrição). O caminho curto leva ~3 min.
- «Fazer por mim» existe nos passos 3, 5, 6, 7, 8, 11 e 12.
- A lista exata de ids e a ordem final ficam em `steps.js`; este quadro é o contrato de conteúdo para a revisão.

### 1.7 Internacionalização (pt-BR, en, es)

- **Dicionário** `experiments/fast-sim/tour/tour-locales.json`: `{"pt-BR": {...}, "en": {...}, "es": {...}}`, chaves `tour.<passo>.title|text|…`;
  `tr` com fallback en → chave, igual ao app. A fonte é pt-BR; en e es entram na mesma PR e só são declarados quando revisados
  ([I18N.md](I18N.md): «declarar somente os idiomas realmente disponíveis e revisados»). Sem tradução, mostra o texto em pt-BR com aviso, como a ajuda.
- **Não traduzir nomes de variáveis, equações, unidades, tipos de componente (ids), nomes de funções do EEVL Scripts nem código.** Mecanismo
  único de marcação nos textos, igual ao da ajuda: `$...$` para matemática (renderizada pelo KaTeX local, `trust: false`, por DOM) e
  `` `...` `` para identificadores/código (monoespaçado, nunca traduzido). Exemplos: «Defina `Vdc` e `R` no script inicial» e «a constante
  de tempo é $\tau = RC$».
- **Segurança**: o texto é interpretado por um *tokenizer* próprio que gera nós DOM (`createTextNode`, `code`, KaTeX); **nunca**
  `innerHTML`. Nenhuma marcação HTML nos dicionários.
- **Rótulos de controles do app** (nomes de botões, abas) **não são duplicados** no dicionário do tutorial: o texto referencia por
  chave, `{ui:tb.run}`, resolvida com o `tr` do app, para que o tutorial acompanhe renomeações.
- **Números e atalhos**: formatação com `Intl` ([I18N.md](I18N.md)); atalhos (`F5`, `Ctrl+Enter`) iguais nos três idiomas.
- **Troca de idioma durante o tutorial**: o tutorial reouve o evento de idioma (`languagechange` do app), re-renderiza o passo atual
  e mantém o `id` do passo.
- **Comprimento**: es e en costumam ser mais longos que pt-BR em alguns trechos; o popover tem largura máxima e rolagem interna, nunca corta texto.

### 1.8 Gatilho de abertura, pular e retomar

**Armazenamento**: chave `eevl-fastsim-tour-v1` (via `editor-prefs.js`, tolerando `localStorage` bloqueado, caso em que vale só na sessão):
`{version, status: 'new'|'seen'|'skipped'|'done'|'paused', step: '<id>', path: 'build'|'view', at: <ISO>}`.
`version` sobe quando o roteiro muda de forma relevante; passos antigos não são retomados por `id` inexistente (volta ao início).

**Abertura**

1. **Primeira visita** (sem registro): faixa discreta e **não modal**, abaixo da barra, «Primeira vez no FastSim? Comece por aqui —
   [Iniciar] [Agora não]», com foco **não** roubado e `role="region"`/`aria-live="polite"`. Some ao primeiro uso do editor ou ao fechar.
2. **Sempre disponível**: item «Comece por aqui» no menu ⋯ (`#ce-menu-pop`) e na página de ajuda; no celular, no mesmo menu.
3. **Por URL**: `…/fast-sim/?tour=1` (ou `#tour`) inicia diretamente (útil para links de aula); `#tour=<passo>` abre um passo.
4. **Não abre sozinho** quando: a URL carrega modelo/arquivo/exemplo, o modo apresentador está ativo, há projeto não vazio salvo na sessão,
   ou o registro diz `skipped`/`done`.
5. Após uma **atualização relevante** do roteiro (`version` maior), só aparece o convite do item 2 («Novidades do tutorial»), sem faixa.

**Controles em todo passo**: «Anterior», «Próximo», «Pular tutorial», fechar (✕/Esc), contador «Passo 4 de 15» e indicador de progresso
(`<progress>` ou `role="progressbar"` com texto).

- **Esc / ✕ / «Pausar»**: fecha mantendo `status: 'paused'` e o passo; a faixa vira «Continuar de onde parou (passo 7)». A aba «Tutorial» permanece.
- **«Pular tutorial»**: `status: 'skipped'`; pergunta uma vez, em linha, «Não mostrar o convite de novo» (marcada por padrão).
- **Concluir**: `status: 'done'`, tela final com links (exemplos, ajuda, o tutorial de análises) e «Fechar aba Tutorial».
- **Retomar**: ao reabrir (convite, menu ou URL), se `paused` e a aba «Tutorial» ainda existe, volta ao passo; senão recarrega o modelo e
  pergunta «Recomeçar» ou «Ir ao passo N».
- **Reiniciar** sempre disponível no menu do tutorial.
- Fechar a aba «Tutorial» durante o tutorial encerra-o como `paused`.

### 1.9 Acessibilidade

- O popover é `role="dialog"` **não modal** (`aria-modal` ausente), com `aria-labelledby` (título do passo) e `aria-describedby` (texto).
  Foco vai para o título/popover a cada passo (`tabindex="-1"`), porém **sem prender o foco**: Tab segue a ordem natural e o alvo continua
  alcançável. Ao fechar, o foco volta ao elemento que abriu o tutorial (ou ao alvo do último passo).
- **Teclado**: ← → (ou `Alt+←/→`, a decidir para não colidir com abas ARIA do app) navegam; Esc fecha; Enter no botão focalizado.
  Todos os controles têm nome acessível e foco visível (token de tema), alvo de toque ≥ 44 px no celular.
- **Leitor de tela**: mudança de passo anunciada por região `aria-live="polite"` («Passo 4 de 15: Tipos de componente»); o halo é
  `aria-hidden`. O texto do passo diz **onde** está o alvo em palavras («painel à esquerda, aba Componentes»), sem depender só de posição/cor.
- **Contraste e cor**: halo e contorno atendem 3:1 sobre o fundo nos dois temas (e `forced-colors` usa `Highlight`); a informação não
  depende só de cor (contorno + texto).
- **Movimento**: respeita `prefers-reduced-motion`; sem piscar.
- **Zoom/texto grande**: layout fluido; popover rola internamente; testado em 200% de zoom.
- **Matemática acessível**: KaTeX com MathML (como o resto do app, [UI-CONVENTIONS.md](UI-CONVENTIONS.md)).

### 1.10 Celular (`max-width: 900px`)

- Popover vira **folha inferior** (acima da barra de abas `.ce-tab`, respeitando `env(safe-area-inset-bottom)`), com altura máxima ≈ 45% da
  tela e rolagem interna; se o alvo ficar atrás da folha, o app rola/reposiciona (ou a folha vai ao topo) via `placePopover`.
- Cada passo tem `view` (`diagram`, `parts`, `netlist`, `ws`, `console`); o adaptador troca a vista (`mobile.showPanel`) **antes** de
  procurar o alvo. Os passos do inspetor abrem a folha do inspetor; os de menu (⋯) abrem o menu e destacam o item.
- O halo usa `visualViewport` (teclado virtual não deve deslocá-lo); gestos do app (arrastar, pinça) seguem funcionando.
- A orientação retrato é a de referência; em paisagem cai no layout de desktop quando a largura passar de 900 px.
- Passos «arrastar» (inserir componente) têm alternativa por toque: **tocar no item da paleta** insere (o app já oferece, **a verificar**) e
  o texto do passo diz qual gesto vale no aparelho.

### 1.11 Arquitetura e arquivos propostos

| Arquivo | Papel | Compartilhado? |
|---|---|---|
| `assets/js/ui/guided-tour.js` | Motor: máquina de estados dos passos, halo, popover, teclado, foco, anúncios, persistência injetada | sim |
| `assets/js/ui/guided-tour-core.js` | Funções puras: `placePopover`, `unionRect`, `resolveStepIndex`, `nextState`, validação do esquema de passos | sim |
| `assets/js/ui/guided-tour-text.js` | *Tokenizer* seguro `$..$`, `` `..` ``, `{ui:chave}` → nós DOM | sim |
| `assets/css/guided-tour.css` | Estilo (tokens do tema, `forced-colors`, `prefers-reduced-motion`, folha do celular) | sim |
| `experiments/fast-sim/tour/steps.js` | Lista de passos do FastSim (ids, alvos, `before`, `advanceOn`, `phone`) | não |
| `experiments/fast-sim/tour/adapter.js` | Adaptador FastSim ↔ motor | não |
| `experiments/fast-sim/tour/tour-locales.json` | Textos pt-BR/en/es | não |
| `experiments/fast-sim/examples/tour-rc.evlm` | Modelo do tutorial | não |
| `tests/guided-tour-core.test.mjs`, `tests/fastsim-tour.test.mjs` | Testes (seção 1.12) | — |
| `scripts/check-fastsim-tour-browser.mjs` | Verificação em navegador real | — |

Regras do repositório a cumprir na implementação: UTF-8; sem `eval`/`Function`; sem `innerHTML` com texto; caminhos relativos;
parâmetro `?v=` de *cache busting* igual ao dos imports vizinhos; arquivos novos no manifesto offline (`npm run offline:manifest`) para o
tutorial funcionar offline/PWA, **sem** pré-cachear nada que não seja necessário na primeira carga (o tutorial carrega sob demanda,
como os módulos pesados); `VERSION` do *service worker* não é editada à mão.

**Desempenho**: o app só carrega o motor ao abrir o tutorial (import dinâmico) e a faixa de convite é um pequeno trecho no
`app.js` (leitura da preferência + um botão). Sem custo de simulação extra.

### 1.12 Testes

**Unitários (Node, `node --test`)**

- `placePopover`: encaixe nas 4 direções, recuo quando falta espaço, limites da janela, folha do celular, alvo maior que a tela.
- `unionRect`, `resolveStepIndex` (id → índice; id inexistente → início), máquina de estados do armazenamento
  (`new → seen → paused → done/skipped`, versão nova, `localStorage` indisponível).
- Validação do esquema dos passos: ids únicos, `view` válida, `advanceOn` conhecido, `target` presente, texto ≤ limite.
- **Alvos existem**: cada seletor estático de `steps.js` é achado no `index.html` do FastSim (ou está na lista de alvos dinâmicos).
- **i18n**: as 3 línguas têm as mesmas chaves e mesmos *placeholders*; os trechos `$..$` e `` `..` `` são **idênticos** em
  pt-BR/en/es (garante que variáveis e equações não foram traduzidas); todo LaTeX compila no KaTeX; chaves `{ui:…}` existem em `locales.json`.
- *Tokenizer*: não gera HTML, escapa `<`/`&`, rejeita `$` não fechado, não executa nada.
- O modelo `tour-rc.evlm` passa pelo `parseModelText` e simula; o resultado confere com a solução analítica do RC dentro de tolerância
  declarada (mesmo padrão dos exemplos já testados; ver `tests/evlm-fastsim-examples.test.mjs`).
- Tamanho: o tutorial não pode aumentar o JS carregado na abertura além de um limite pequeno (verificação simples de bytes do trecho do convite).

**Navegador real** (`scripts/check-fastsim-tour-browser.mjs`, mesmo modelo de `check-help-browser.mjs`; entrar em `.github/workflows/checks.yml`)

- Desktop (≈1280×800) e celular (≈390×844): percorre **todos** os passos; para cada um confere que o halo cobre o alvo (tolerância de px),
  que o popover está dentro da janela e não cobre o alvo, e que o foco está no popover.
- Retomada: pausa no passo N, recarrega, «Continuar» volta ao N; «Pular» não reabre; URL `?tour=1` abre; `localStorage` bloqueado não quebra.
- Troca de idioma no meio do passo; troca de tema; redimensionar a janela cruzando 900 px no meio do tutorial.
- Interações: executar a ação de cada passo interativo e ver o passo avançar; «Fazer por mim» deixa o modelo no estado esperado; desfazer reverte.
- Sem erros no console e sem violações de CSP; teclado completo; *screenshots* de cada passo anexados à PR (padrão do projeto).
- Verificação automatizada de acessibilidade básica (nomes acessíveis, `aria-live`, contraste do halo) e *snapshot* da árvore de acessibilidade.

### 1.13 Fases e PRs sugeridas

1. **PR 1 — Motor**: `guided-tour(-core|-text).js` + CSS + testes unitários + página de demonstração mínima de teste (sem tocar no FastSim).
2. **PR 2 — Roteiro FastSim (desktop)**: adaptador, passos 0–15, modelo `tour-rc`, textos pt-BR, gatilho (faixa + menu + URL), verificação em navegador.
3. **PR 3 — Celular**: folha inferior, passos `phone`, verificação em 390×844.
4. **PR 4 — en/es** (revisados) e documentação: [COMPONENT-HELP.md](COMPONENT-HELP.md) e [FAST-SIM.md](FAST-SIM.md) apontam para o tutorial;
   [I18N.md](I18N.md) cita o novo dicionário.
5. Depois: avaliar o mesmo tutorial para o EEVL Spice (reuso do motor, passos próprios).

### 1.14 Riscos e decisões em aberto

| Risco / dúvida | Mitigação / proposta |
|---|---|
| O app muda e o alvo some | Teste de «alvos existem» + degradação elegante (passo centralizado, sem halo) |
| Texto desatualiza ao renomear controles | Rótulos por referência `{ui:chave}`, não copiados |
| Tutorial atrapalha quem já conhece o app | Faixa discreta, não modal, «Agora não», nunca reabre sozinho depois de pular |
| Posição de elementos dentro do SVG do diagrama | Adaptador usa a API do `view`; confirmar o que já existe antes de criar (item **a verificar** em 1.4) |
| Idiomas en/es por IA | Revisão do autor antes de declarar; igual à ajuda por componente |
| Tamanho do roteiro | Dois caminhos (curto/montar) e passos opcionais |

**Perguntas para o autor** (cada uma tem uma recomendação padrão, para não travar):

1. Modelo do tutorial: RC com degrau (recomendado, mais simples) ou um conversor chaveado (mais atraente, mas `dt` e perdas distraem)?
2. «Fazer por mim» em todos os passos interativos (recomendado) ou só nos de montagem?
3. Convite na primeira visita como faixa discreta (recomendado) ou *popup* centralizado?
4. O tutorial deve também cobrir o painel do tipo **Sub-modelos**, **Arquivos/pasta** e **Texto `.evlm`** em passos próprios, ou apenas citá-los no passo 14?
5. Fica para outra PR o tutorial equivalente do EEVL Spice (sugerido) ou o motor já deve nascer com passos dele?

---

## Item 2 — Categoria «Cargas e Geradores» (troca do rótulo na paleta)

Item pequeno e independente; pode sair antes do Item 3.

### 2.1 Estado atual

- A categoria da paleta tem id `machines` (`assets/js/editor/domains/fastsim.js`, linhas `cat: 'machines'`; lista de ordem das categorias
  perto da linha 1036) e rótulo em `experiments/fast-sim/locales.json`, chave `cat.machines`: «Máquinas e Geradores» (pt-BR), «Machines and
  Generators» (en), «Máquinas y Generadores» (es).
- Hoje contém, entre outros, `induction_motor`, `dc_machine`, `pmsm` (e a variante de excitação) e `pv_generator`.
- Há também `ws.filter.auto` («Automáticos (máquinas)»): é outro conceito (filtro do workspace) e **não** muda.

### 2.2 Mudança proposta

- Trocar **apenas o rótulo** (`cat.machines`): pt-BR «Cargas e Geradores», en «Loads and Generators», es «Cargas y Generadores».
- **Manter o id `machines`**: arquivos salvos, exemplos, testes e preferências de categorias recolhidas (`palette-categories.js`) continuam
  válidos; nenhuma migração. Se um dia for útil renomear o id, fazer em PR própria com compatibilidade.
- O Item 3 acrescenta o componente de potência constante a esta categoria.
- Conferir e atualizar os textos que citam o nome antigo: `docs/FAST-SIM.md`, `docs/COMPONENT-HELP.md`, páginas de ajuda em
  `assets/js/help/components/fastsim/`, tutorial do Item 1 (passo da paleta) e capturas de tela, quando houver.

### 2.3 Testes

- Teste de paridade de chaves de `locales.json` (já existente) continua passando; novo teste simples: os três idiomas têm `cat.machines`
  com o novo texto e não restou «Máquinas e Geradores» em `locales.json`, `docs/` e na ajuda (busca textual, com lista de exceções históricas).
- Verificação em navegador: a categoria aparece com o novo nome em desktop e celular e a busca de componentes continua achando os mesmos itens.

### 2.4 Perguntas (com recomendação padrão)

1. Motores (indução, CC, PMSM) continuam na mesma categoria? **Recomendado: sim** (são cargas elétricas e geradores quando acionados).
2. Manter o id `machines`? **Recomendado: sim** (só o rótulo muda).

---

## Item 3 — Carga/gerador de potência constante (DC, AC monofásico, AC trifásico)

### 3.1 Objetivo

Um componente único, na categoria «Cargas e Geradores», que se comporta como **carga ou gerador de potência constante**, em **três
opções no mesmo componente** (escolhidas no inspetor, menu «Tipo», como as fontes CA): **DC**, **AC monofásico** e **AC trifásico**.
É **bidirecional** (o sinal de $P$ diz se absorve ou fornece). Inclui limite de corrente (baixa tensão) e de tensão (alta tensão).
No AC há potência reativa $Q$ constante, com prioridade escolhível ($P$ ou $Q$) quando a corrente satura, e uma **entrada de ângulo da
rede** pelo lado esquerdo, vinda de uma PLL, sem a qual $P$ e $Q$ não podem ser separados.

### 3.2 Estado atual relevante

- Rede elétrica do FastSim é **linear por partes** com discretização exata por topologia ([FAST-SIM.md](FAST-SIM.md), seção 1). Uma
  potência constante é **não linear** ($i = P/v$); precisa de tratamento explícito (seção 3.5).
- Já existem fontes de corrente controladas por sinal (variantes `isinec`, `isine3pc`, `idc` etc.) e o texto do contrato diz: «como toda
  fonte controlada por sinal, a saída responde um passo depois». É o mecanismo mais direto para reaproveitar.
- A PLL (`pll`) tem saídas `theta`, `f`, `w`, `vd`, `vq`, `amp`, `locked`, para 1 ou 3 fases; Clarke/Park usam **amplitude invariante** por
  padrão (opção de potência invariante). O ângulo entra pela esquerda nos blocos de Park, o mesmo padrão pedido aqui.
- Famílias de variantes (`family(...)`) já permitem um item de paleta com vários tipos (ex.: `AC_V` com fases 1, 2, 3 e versões controladas).
- Medidas de $P$/$Q$ (IEEE 1459) existem na categoria «Medidas elétricas» e servem de verificação nos testes.

### 3.3 Convenções

- **Convenção de carga**: $P>0$ e $Q>0$ = a carga **absorve** potência ativa e reativa indutiva; $P<0$ = **fornece** (gerador). Corrente
  positiva entra pelo pino `+` (DC) ou é a corrente de fase entrando no terminal. A página de ajuda mostra a convenção desenhada.
- $P$ e $Q$ são valores **de regime (médios)**: no monofásico a potência instantânea tem ondulação em $2\omega$, que é real e fica no resultado.
- Ângulo $\theta$ em rad, da PLL, alinhado com a tensão (SRF-PLL: $v_q\to 0$, $v_d$ = amplitude).

### 3.4 Variantes e pinos

| Tipo (`kind`) | Pinos elétricos | Entradas de sinal | Observação |
|---|---|---|---|
| DC | `p`, `n` | opcional `P` externo | corrente CC; bidirecional |
| AC monofásico | `a`, `an` | **`theta` (esquerda, obrigatória)**; opcional `P`, `Q` externos | $i = I_p\cos\theta + I_q\sin\theta$ |
| AC trifásico | `a`, `b`, `c` (equilibrado, sequência positiva) | **`theta` (esquerda, obrigatória)**; opcional `P`, `Q` externos | controle em dq; corrente trifásica |

Parâmetros (nomes provisórios): `P` (W), `Q` (var; AC), `Imax` (A), `Vmax` (V), `Vmin` (V, piso para não dividir por zero),
`priority` (`P` | `Q`; AC), `source` (`param` | `input`, como a convenção `c` das fontes). Saída opcional `mode` (0 = potência constante,
1 = limite de corrente, 2 = limite de tensão), para colorir/registrar no workspace.

### 3.5 Modelo

**DC.** Com $v$ a tensão nos terminais e $i$ a corrente que entra (convenção de carga):

$$ i = \operatorname{clip}\!\left(\frac{P}{\max(|v|, V_{\min})},\,-I_{\max},\,I_{\max}\right) $$

- **Baixa tensão** ($|P|/|v| > I_{\max}$): fica em **corrente constante** (CC), $i = \pm I_{\max}$ (o sinal segue $P$).
- **Alta tensão**: para $v \ge V_{\max}$ o componente passa a **tensão constante** (CV): em modo gerador ($P<0$) a tensão é mantida em $V_{\max}$
  e a corrente é a que a rede exigir, sem exceder $|P|/V_{\max}$ nem $I_{\max}$; em modo carga ($P>0$) não há CV, só potência constante
  (decisão a confirmar, pergunta 1).
- **Bidirecional**: a troca de sinal de $P$ inverte o sentido da corrente (carga ↔ gerador); em $P=0$, $i=0$.

**AC monofásico.** Referências de corrente de pico a partir de $P$, $Q$ e da amplitude $\hat V$ (estimada; seção 3.6):

$$ I_p^{*} = \frac{2P}{\hat V},\qquad I_q^{*} = \frac{2Q}{\hat V},\qquad i(t) = I_p\cos\theta + I_q\sin\theta $$

(com $v = \hat V\cos\theta$ e carga indutiva absorvendo $Q>0$).

**AC trifásico.** Em dq com amplitude invariante e $v_q\approx 0$ (alinhado pela PLL):

$$ I_d^{*} = \frac{2P}{3 v_d},\qquad I_q^{*} = \frac{2Q}{3 v_d} $$

(na convenção de carga; sinal de $I_q$ a conferir contra Clarke/Park do repositório antes de implementar). A corrente $i_{abc}$ é
obtida pela transformada inversa com o ângulo de entrada.

**Limite de corrente com prioridade (AC).** Com $|I|=\sqrt{I_d^2+I_q^2}\le I_{\max}$ (no monofásico, $\sqrt{I_p^2+I_q^2}$):

- **Prioridade P**: $I_d=\operatorname{sat}(I_d^*, I_{\max})$; $I_q=\operatorname{sat}\!\big(I_q^*,\sqrt{I_{\max}^2-I_d^2}\big)$.
- **Prioridade Q**: simétrico, $I_q$ primeiro.

A saída `mode` indica quando o limite está ativo. Em baixa tensão o mesmo limite gera o comportamento CC do DC.

**Integração com o motor (decisão).** Três opções:

| Opção | Como | Prós | Contras |
|---|---|---|---|
| A. Fonte de corrente controlada, valor do passo anterior | $i_k = f(v_{k-1})$ | Reaproveita a fonte controlada; sem mudar o motor; mantém o cache por topologia | Atraso de um passo; potência constante tem resistência incremental **negativa**, o que pode instabilizar com filtros LC se $dt$ não for pequeno frente à dinâmica |
| B. Linearização por passo (Norton: $G=-P/v_0^2$) | acrescenta condutância negativa à rede | Estável para passos maiores | Quebra o cache de $(A_d,B_d)$ por topologia (muda a cada passo) |
| C. Iteração dentro do passo (como o teste de consistência dos diodos) | repete o passo até $i=f(v)$ convergir | Preciso | Mais caro; exige integrar com o laço de comutação |

**Recomendado: A na primeira PR**, com a limitação documentada e um aviso em tempo de simulação se o passo for grande demais
(critério a definir), e **C como opção posterior** (`iterate`) se os testes de estabilidade mostrarem necessidade. Detalhes de onde
a fonte controlada é montada ficam em `assets/js/fastsim/network.js`/`devices.js` (**a verificar** na implementação).

### 3.6 Entrada de ângulo e estimativa de amplitude

- **Pino `theta` à esquerda**, tipo escalar real (rad), exigido nos tipos AC. Sem ligação, erro de compilação do modelo claro:
  «ligue o ângulo da rede (saída `theta` de uma PLL)». Não há ângulo interno por padrão: o componente é **seguidor de rede**.
- **Amplitude $\hat V$**: trifásico usa $v_d$ calculado internamente (Clarke/Park com o $\theta$ de entrada). Monofásico precisa de uma
  estimativa: **média móvel de meio ciclo de $2v\cos\theta$** (frequência a partir de $\mathrm{d}\theta/\mathrm{d}t$), ou, opcionalmente,
  `amp` da PLL ligada em pino extra. Recomendação: média móvel interna, com opção `Vnom` fixo para quem prefere estimativa trivial.
- O efeito de um erro de ângulo $\delta$ entre $\theta$ e a rede é mistura de $P$ e $Q$:
  $P_{med}\approx P\cos\delta + Q\sin\delta$, o que justifica a entrada e vira teste (seção 3.8).

### 3.7 Arquivos previstos

- `assets/js/editor/domains/fastsim.js`: tipos `cpl_dc`, `cpl_ac1`, `cpl_ac3` numa `family('kind', …)` na categoria `machines`; layout com `theta` à
  esquerda nos AC; `val` com `P`.
- `assets/js/fastsim/devices.js`/`network.js`: modelo (a verificar o ponto exato de integração).
- `experiments/fast-sim/locales.json`: rótulos e dicas nos 3 idiomas; ajuda por componente (`assets/js/help/components/fastsim/cpl_*.pt-BR.json`,
  equações do código, nunca de memória, conforme [COMPONENT-HELP.md](COMPONENT-HELP.md)).
- Exemplos: (i) fonte + filtro LC + carga CC de potência constante (instabilidade de Middlebrook e critério $R_{fonte}<v^2/P$); (ii) rede
  trifásica + PLL + carga/gerador com $P,Q$ e saturação; (iii) bateria bidirecional (DC).
- `docs/FAST-SIM.md`: seção do componente; `docs/FASTSIM-PLANO-MELHORIAS.md`: marcar o item.

### 3.8 Testes

- **DC, analítico**: fonte $V_s$ com $R_s$ e carga $P$: $v$ de regime é raiz de $v^2-V_sv+R_sP=0$ (ramo estável); comparar com a simulação
  dentro de tolerância declarada. Casos: sem solução ($P>V_s^2/(4R_s)$, colapso) deve avisar; região CC (cargas altas); região CV (gerador
  em tensão alta); inversão de sinal; $P=0$.
- **AC mono/tri, regime**: com rede ideal e PLL travada, $P$ e $Q$ medidos (IEEE 1459) = referências; verificar o limite de corrente e as duas
  prioridades com valores onde $\sqrt{I_p^2+I_q^2}>I_{\max}$ (conferir $I_d,I_q$ resultantes contra a fórmula).
- **Erro de ângulo** $\delta$: confere $P_{med}$ e $Q_{med}$ com a mistura prevista.
- **Estabilidade/convergência**: critério de passo da opção A (resposta a degrau de $P$ com $dt$ decrescente converge).
- **Compatibilidade**: arquivos antigos abrem sem mudança; paridade i18n; navegador: item aparece na categoria, trocar o tipo preserva os fios por papel.
- Comparação cruzada opcional com o EEVL Spice (fonte controlada $i=P/v$) para o caso DC.

### 3.9 Perguntas (com recomendação padrão)

1. Em modo **carga** ($P>0$), a «tensão máxima» deve ter efeito? **Recomendado: não**; $V_{\max}$ vale só no modo gerador (CV), e uma
   `Vmin` opcional (subtensão) desliga/limita a carga.
2. Integração com o motor: opção A (atraso de um passo) agora, C depois? **Recomendado: sim.**
3. No AC, o limite de tensão alta também aplica CV? **Recomendado: não na 1ª versão** (o seguidor de rede só limita corrente).
4. Trifásico: só equilibrado, sequência positiva? **Recomendado: sim**; desequilíbrio/sequência negativa em item futuro.
5. $P$ e $Q$ também como **entradas de sinal** (variante controlada)? **Recomendado: sim**, no mesmo componente (`source`).
6. Monofásico: média móvel interna para $\hat V$ ou amplitude vinda da PLL? **Recomendado: média móvel interna**, com `Vnom` opcional.

---

## Item 4 — Controlador C completo

### 4.1 Objetivo

Hoje o bloco `simple_c` («Simple C Function») recebe o **corpo** de uma função em C. O objetivo é um bloco de controlador em **C completo**: o
usuário escreve um programa de controle de verdade, com vários arquivos e funções, estruturas, vetores, parâmetros ajustáveis, estado
reiniciável, números `double` e funções matemáticas, como num firmware de DSP/microcontrolador, e o FastSim o compila no navegador e
executa a cada passo da amostragem.

### 4.2 Estado atual (levantado no repositório)

- Compilador: WCC/XCC em WebAssembly, em Worker, com WASI em memória (`assets/js/c-compiler/`, [C-COMPILER.md](C-COMPILER.md)); aceita
  vários arquivos `.c`/`.h`, `entryPoints`, `noMain`. Limitações declaradas: sysroot reduzido, **sem `sinf`/`sqrtf`**, sem depurador,
  sem limite de tempo/memória na execução; `wcc/1` é imutável (alterações vão em diretório novo e versionado).
- Bloco `simple_c` (`assets/js/fastsim/simple-c.js`, `simple-c-build.js`, `BLOCKS.simple_c` em `blocks.js`): ABI com `__eevl_inputs()`,
  `__eevl_outputs()`, `__eevl_step()` e `memory`, **sem imports**; 1 a 16 entradas e saídas **escalares em float32**; um módulo por bloco;
  `cWasm` (base64) e `cStamp` guardados no modelo; reiniciar a simulação recria a instância.
- Painel do bloco em `experiments/fast-sim/app.js` e seu editor de código compartilhado (`assets/js/ui/code-editor.js`).

### 4.3 O que significa «completo» (escopo proposto)

1. **ABI v2** (versionada, `__eevl_abi()`): entradas/saídas `double` (float32 como opção de fidelidade a firmware), **vetores** como pinos de
   largura $N$ (como o resto do FastSim), parâmetros ajustáveis exportados (`__eevl_params()`) editáveis no inspetor sem recompilar,
   `__eevl_init()`, `__eevl_reset()` (reinício determinístico sem recriar a instância) e `__eevl_step()`.
2. **Mais de uma tarefa/período** no mesmo bloco, como interrupções de firmware: `eevl_step_fast()` (ex.: laço de corrente a $T_{s1}$) e
   `eevl_step_slow()` (ex.: tensão/MPPT a $T_{s2}$, múltiplo de $T_{s1}$), escalonadas pelo relógio do motor (reaproveita `hit`/`schedule`).
3. **Projeto em vários arquivos**: editor com abas (`controller.c`, `*.h`), cabeçalho `eevl.h` fornecido (tipos, macros de entradas/saídas,
   declarações da ABI), erros do compilador mapeados para arquivo e linha no editor.
4. **Biblioteca matemática**: `sin`, `cos`, `sqrt`, `atan2`, `fabs`, `floor`, `fmod`, `exp`, `log`, `pow`, `fmin/fmax`. O sysroot do WCC não as tem
   e `wcc/1` não pode ser alterado: oferecer um **cabeçalho/fonte de libm mínima de licença permissiva** (inventário e licença por arquivo
   conforme [AGENTS.md](../AGENTS.md)) injetado em `files`, ou usar intrínsecos do Wasm (`sqrt`, `floor`, `abs` existem como instruções) via
   `__builtin_*` se o WCC os gerar (**a verificar**). Testar contra as funções do `assets/js/core/` com tolerância declarada (ver seção 4.7).
5. **Segurança de execução** (comum ao Item 6): módulo sem imports (ou lista fechada), teto de memória, **orçamento de tempo por passo**
   com *watchdog* no Worker, erro claro («o controlador excedeu N ms no passo k»).
6. **Diagnóstico**: `eevl_log()` opcional (import fechado, só em modo desenvolvimento) que escreve no console do FastSim; inspeção das
   variáveis estáticas selecionadas no workspace (símbolos exportados). Sem depurador passo a passo na primeira versão.
7. **Exemplos**: PI com anti-windup, controlador ressonante (PR), controle dq de corrente, MPPT P&O, observador; cada um comparado com o equivalente em
   blocos/EEVL Scripts.

**Fora do escopo**: depurador interativo, `malloc` dinâmico irrestrito (vetor estático/arena fixa), threads, E/S de arquivos, compilar
C++ ou Rust no navegador.

### 4.4 Relação com os Itens 5 e 6

- **ABI v2 é uma só** e vira o contrato do Item 6 (caixa-preta): o mesmo `.wasm` rodaria no bloco de C completo ou no bloco caixa-preta.
  Recomenda-se definir a ABI v2 **neste item**, em `docs/C-CONTROLLER-ABI.md`, e o Item 6 apenas a consome.
- O Item 5 (DSP simulado) cobre o que **cerca** o controlador (A/D, D/A, atraso de cálculo, PWM digital). Aritmética de ponto fixo
  (`int16_t`, `int32_t`, Q15) é do próprio C do usuário e funciona assim que `stdint.h` estiver no sysroot (**a verificar**).

### 4.5 Compatibilidade

- `simple_c` continua funcionando como está (ABI v1 por `__eevl_abi` ausente); o novo bloco é um tipo novo ou um `level` do mesmo item de
  paleta (decisão na pergunta 1). Modelos salvos não mudam; `cStamp` passa a incluir versão da ABI e hash do conjunto de arquivos.
- Float32 versus `double`: o modelo de simulação é `double`; a conversão fica explícita e documentada (erro de arredondamento é parte do firmware real).

### 4.6 Arquivos previstos

`docs/C-CONTROLLER-ABI.md`; `assets/js/fastsim/c-controller.js` (instância, escalonamento, reset, watchdog); extensão de
`simple-c-build.js` (vários arquivos, versão da ABI); `assets/js/c-compiler/` (injeção do `eevl.h` e da libm mínima, sem mexer em
`wcc/1`); `experiments/fast-sim/` painel de projeto com abas; ajuda e exemplos; testes.

### 4.7 Testes

- Node, com Wasm pequeno compilado em teste: contrato da ABI (exports, ponteiros alinhados, larguras), `reset` reproduz a mesma saída,
  duas tarefas com períodos 1:4, `double` versus `float`, vetores, parâmetros ajustáveis.
- Comparação de funções matemáticas da libm mínima com a implementação do `core/` e referência independente, com tolerâncias e casos
  extremos registrados (mesma regra de [AGENTS.md](../AGENTS.md) para funções equivalentes); erro máximo e mediana/p95 de tempo.
- Equivalência: PI em C versus bloco PI do FastSim e versus script, mesma saída até a tolerância do arredondamento declarado.
- Segurança: `while(1)` é interrompido pelo *watchdog* sem travar a página; estouro de memória gera erro legível.
- Navegador: editor multiarquivo, mapeamento de erros para a linha, salvar/abrir modelo com o projeto C, i18n das mensagens.

### 4.8 Perguntas (com recomendação padrão)

1. Tipo novo («Controlador C») ou nível do `simple_c`? **Recomendado: tipo novo**, mantendo `simple_c` intacto.
2. Precisão: `double` por padrão com opção `float`? **Recomendado: sim.**
3. Libm: escrever mínima própria/permissiva ou testar `__builtin_*` primeiro? **Recomendado: testar `__builtin_*` e só então injetar libm.**
4. Duas tarefas (rápida e lenta) já na primeira versão? **Recomendado: sim**, é o que um controlador real precisa.
5. Log de depuração em import fechado? **Recomendado: sim, só no modo desenvolvimento** (nunca no caixa-preta, Item 6).

---

## Item 5 — DSP simulado (A/D, D/A, quantização)

### 5.1 Objetivo

Simular o que existe entre a planta e o controlador num DSP/microcontrolador real: **conversores A/D e D/A com resolução finita**, instantes
de amostragem, tempo de conversão e de cálculo (atraso), saturação e **quantização**, e a saída por PWM digital. Assim o estudante vê o
efeito da quantização, do atraso e da amostragem sincronizada sobre a malha, e o Item 4 (controlador em C) ganha um «hardware» realista.

### 5.2 Estado atual

- `quantizer` / `quantizer_s` (`assets/js/fastsim/blocks.js`): com `Ts` > 0 já amostra, quantiza em $L=2^N$ níveis e segura (A/D simples); faixa de
  entrada e saída, saída inteira (`dtype: 'int'`) ou real; saturação nas pontas. Semântica: índice $=\operatorname{round}((u-\text{inMin})\,M/(\text{inMax}-\text{inMin}))$,
  $M=L-1$.
- `sampler`, `zoh`, `delay`/`delayn`, blocos `pwm` e `compare` (com `switchingEvents` o cruzamento exato dentro do passo é calculado).
- O aplicativo **ADC: Amostragem e quantização** (`simulators/signal-processing/adc-sampling-quantization/`, [ADC-SAMPLING-QUANTIZATION.md](ADC-SAMPLING-QUANTIZATION.md)) fornece
  as fórmulas didáticas ($\Delta=(V_{\max}-V_{\min})/2^N$; mid-tread, mid-rise, truncamento) e serve de **referência cruzada**. Esse app não
  modela jitter, DNL/INL nem ruído; o plano os trata como extensões opcionais.

### 5.3 Blocos propostos

| Bloco | Modelo | Parâmetros principais |
|---|---|---|
| **ADC** | amostra-e-segura no instante de disparo, conversão com atraso $T_{conv}$, quantização, saturação; saída em código inteiro e/ou em unidade física | `N` bits, faixa `Vmin`..`Vmax`, modo (mid-tread/mid-rise/truncar), `Ts` ou **disparo externo** (entrada `trig`), `Tconv`, offset, erro de ganho, ruído (RMS, com semente), bipolar/unipolar |
| **DAC** | recebe código/valor no instante de escrita, quantiza e segura (ZOH) | `N`, faixa, `Tsettle` (atraso), erro de ganho/offset, filtro de reconstrução opcional |
| **PWM digital** | contador, portadora (dente de serra ou triangular), registrador de comparação quantizado, **recarga** (ao pico, ao vale ou imediata), tempo morto | `fclk`, `fpwm`, modo, `deadtime`, resolução do contador |
| **Atraso de cálculo** | o valor calculado no tick $k$ só é aplicado no tick $k+1$ (ou após $T_{comp}$) | `Tcomp` em amostras ou segundos |
| **Cena DSP** (submodelo opcional) | agrupa ADCs + controlador C (Item 4) + PWM com a **linha do tempo** da interrupção | modelo de referência pronto (submodelo) |

Linha do tempo de um período (a ser desenhada na ajuda): disparo do ADC (vale ou pico da portadora) → fim da conversão ($+T_{conv}$) →
interrupção: controlador roda ($+T_{comp}$) → registrador de comparação escrito → **recarregado no próximo evento** da portadora (por
isso o atraso total típico de ~1,5 $T_s$ com atualização no pico/vale). O plano garante que esse atraso **é medido por teste**, não afirmado.

### 5.4 Decisões de modelagem

- Os blocos novos **reaproveitam `quantFn`** (mesma fórmula do `quantizer`), para não haver duas quantizações divergentes; as opções de arredondamento
  do app ADC (mid-rise e truncamento) entram como parâmetro, com teste de equivalência numérica com esse app.
- Disparo sincronizado à portadora precisa de **evento exato**: estender o mecanismo de `switchingEvents` (que hoje localiza cruzamentos de
  `pwm`/`compare`) para um evento de disparo do ADC; sem `switchingEvents`, o disparo cai na grade de $dt$ (documentar o erro de até $dt$).
- Ruído e jitter **determinísticos** (gerador com semente por bloco), para as execuções serem reproduzíveis e comparáveis.
- Resultados em **código inteiro** e em unidade física; ponto fixo (`Q15` etc.) fica no C do usuário (Item 4).
- Sem nova infraestrutura geral além do necessário: a «cena DSP» é submodelo (netlist generalizada) e não bloco novo do motor.

### 5.5 Relação com os outros itens

- O ADC alimenta o controlador do Item 4; o PWM digital alimenta a planta com o atraso correto; o Item 6 (caixa-preta) usa as mesmas portas.
- O tutorial do Item 1 pode ganhar um passo opcional «do controle analógico ao digital» depois deste item.

### 5.6 Arquivos previstos

`assets/js/fastsim/blocks.js` (ou `blocks-dsp.js`, se o arquivo ficar grande demais; verificar tamanho antes) para `adc`, `dac`, `pwm_dsp`,
`compute_delay`; descritores em `domains/fastsim.js` na categoria `discrete`; rótulos nos 3 idiomas; ajuda por componente com equações; exemplo
«conversor buck com controle digital: efeito de N bits e do atraso»; submodelo `dsp-scene`.

### 5.7 Testes

- **Quantização**: erro máximo $\le\Delta/2$ (mid-tread) e $<\Delta$ (truncar) dentro da faixa; saturação nas pontas; código inteiro correto nos
  extremos; equivalência com o app ADC para as três regras.
- **SQNR**: para senoide em plena escala e muitas amostras, $\approx 6{,}02N+1{,}76$ dB com tolerância estatística declarada.
- **Atraso**: resposta a degrau com $T_{conv}$, $T_{comp}$ e recarga no pico/vale tem o deslocamento previsto (exato em múltiplos de $dt$); com
  `switchingEvents`, o instante de disparo coincide com o cruzamento (erro $\ll dt$).
- **Determinismo**: mesma semente, mesma saída; sementes diferentes alteram só o ruído.
- **Malha completa**: efeito de $N$ e do atraso na margem de fase de um laço de corrente simples, comparado com a previsão analítica (atraso puro $e^{-sT_d}$).
- Navegador: parâmetros, seletor de modo, i18n, celular.

### 5.8 Perguntas (com recomendação padrão)

1. Escopo da 1ª PR: ADC + DAC + atraso de cálculo, deixando PWM digital e «cena DSP» para PRs seguintes? **Recomendado: sim.**
2. Modelos de erro (offset, ganho, ruído) já na 1ª versão ou só quantização/atraso? **Recomendado: quantização, atraso, offset e ganho; ruído e INL depois.**
3. ADC com 1 canal por bloco ou multiplexado com conversão sequencial? **Recomendado: 1 canal por bloco** (multiplexação em PR futura).
4. Ponto fixo nativo no motor (tipos inteiros saturantes) ou só no C do usuário? **Recomendado: só no C do usuário.**
5. A «cena DSP» deve ser exemplo/submodelo ou bloco pronto da paleta? **Recomendado: submodelo de exemplo.**

---

## Item 6 — Controlador caixa-preta (Wasm)

### 6.1 Objetivo e situação

Permitir que um fabricante ou o autor forneça um **controlador compilado**, sem o código-fonte C, para ser simulado no FastSim sem expor o algoritmo
de forma casual. A avaliação completa está em `planos/plano-bloco-wasm-caixa-preta.md` (pasta de planos do projeto, data 18/12/2026); este item a
resume e a encaixa nos Itens 4 e 5. **Nada novo foi executado aqui**; as afirmações vêm daquele documento e do código lido.

### 6.2 O que já existe

- O compilador C do FastSim gera **WebAssembly**, não assembly: WCC/XCC em Worker. O bloco `simple_c` já instancia um módulo Wasm por bloco
  com a ABI `__eevl_inputs/__eevl_outputs/__eevl_step`; o caixa-preta é uma **variante pequena**: o `cWasm` vem pronto de fora, sem `cSource`.
- **Etapa 1 entregue** (PR #461, `tools/blackbox-wasm/`, [C-COMPILER.md](C-COMPILER.md), seção do endurecimento): CLI em Node que reaproveita
  o WCC e usa o **Binaryen** (Apache-2.0) para remover nomes, código morto e reordenar funções e variáveis locais (`--level strip`); a página de
  compilação já tem `createHardener`. Testes de equivalência passo a passo entre módulo cru e ofuscado.
- Decisão já tomada pelo autor: **Wasm ofuscado**, não execução remota; ferramenta de compilação/ofuscação **separada** do FastSim.

### 6.3 Resumo das conclusões do plano de avaliação (a manter)

- Viabilidade técnica alta; **proteção parcial**: o Wasm é desmontável (`wasm2wat`, Ghidra, DevTools). Protege contra cópia casual e contra
  ver o C; **não** protege contra engenharia reversa determinada, e um controlador pequeno é recuperável por identificação entrada/saída.
- Nada de chave guardada no cliente: o EEVL é estático e não tem backend; **assinatura digital** dá integridade e origem, não confidencialidade.
- Riscos: código de terceiros (limites de tempo/memória, sem imports), **perda de auditabilidade** (contraria a transparência matemática do EEVL: rotular
  como «caixa-preta, não auditável»), o `.wasm` viaja dentro do modelo salvo (base64), `float32` por padrão, ABI precisa de versão.

### 6.4 Etapas restantes (ordem proposta)

1. **Contrato**: a ABI v2 vem do Item 4 (`docs/C-CONTROLLER-ABI.md`); este item acrescenta apenas as regras de módulo externo (sem imports, sem `start`,
   limites de memória e de tempo) em `docs/BLACKBOX-WASM.md`, com cabeçalho `controller_iface.h` de exemplo para fornecedores.
2. **Importar módulo externo**: arquivo `.wasm` ou pacote `.eevlblock` (Wasm + metadados: portas, nomes, $T_s$ sugerido, versão da ABI, hash); validação
   estrutural (`WebAssembly.Module.imports/exports`), exibição de **SHA-256**, tamanho e rótulo «caixa-preta»; `cSource` vazio e ausente do arquivo salvo.
3. **Segurança de execução** (compartilhada com o Item 4): *watchdog* por passo, teto de memória, rejeição de imports.
4. **Assinatura** (opcional, depende da decisão 2): Ed25519 via WebCrypto, lista de chaves confiáveis, aviso para módulo sem assinatura.
5. **Ofuscação adicional** (achatamento de fluxo, predicados opacos, constantes divididas): na ferramenta separada, fora do FastSim.
6. Ajuda e exemplo didático em pt-BR/en/es, com módulo de teste pequeno.

Etapas 1 a 3 são pequenas e não mudam o motor; dependem do Item 4 (ABI) apenas para a versão 2.

### 6.5 Testes

- Node: módulo mínimo importado reproduz a saída do `simple_c` equivalente; módulo com imports, com `start`, sem exports ou com memória fora do limite é
  **rejeitado** com mensagem; `while(1)` interrompido pelo *watchdog*; hash exibido igual ao SHA-256 do arquivo.
- Equivalência cru versus ofuscado: já coberta pela PR #461; manter como regressão.
- Navegador: importar, simular, salvar e reabrir o modelo; modelo salvo não contém `cSource`; rótulo e aviso visíveis nos três idiomas.

### 6.6 Perguntas (com recomendação padrão; as da avaliação original que ainda estão abertas)

1. Quem produz o Wasm: só o autor ou também terceiros? **Recomendado: só o autor na 1ª versão** (assinatura fica para quando houver terceiros).
2. O módulo viaja **dentro do modelo** ou em `.eevlblock` separado? **Recomendado: dentro do modelo** (simples), com o rótulo de caixa-preta e o hash visíveis.
3. Precisão da ABI: `float32` basta ou `double` já na v2? **Recomendado: `double` na ABI v2** (herdado do Item 4).
4. Ofuscação adicional além de `strip`? **Recomendado: no build do fornecedor, não no EEVL.**
5. Aceitar o rótulo «caixa-preta, não auditável» na ajuda e no arquivo? **Recomendado: sim.**

---

<!-- Próximos itens: acrescentar abaixo, como "## Item 2 — …", e uma linha na tabela do início. -->
