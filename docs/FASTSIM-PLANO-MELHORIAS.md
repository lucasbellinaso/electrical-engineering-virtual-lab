# FastSim: plano de melhorias

Estado: **plano (rascunho para revisão do autor). Nada aqui está implementado.** Este documento reúne, em seções numeradas
por item, as melhorias propostas para o FastSim (`experiments/fast-sim/`). Cada item é independente e pode virar uma ou mais PRs.
Novos itens entram no fim, com o próximo número, sem alterar os anteriores.

Contratos vigentes (não duplicados aqui): [FAST-SIM.md](FAST-SIM.md), [FASTSIM-RELEASE-READINESS.md](FASTSIM-RELEASE-READINESS.md),
[COMPONENT-HELP.md](COMPONENT-HELP.md), [I18N.md](I18N.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [ARCHITECTURE.md](../ARCHITECTURE.md).

| Item | Tema | Estado |
|---|---|---|
| 1 | Tutorial «Comece por aqui» com destaque (spotlight) | plano |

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

<!-- Próximos itens: acrescentar abaixo, como "## Item 2 — …", e uma linha na tabela do início. -->
