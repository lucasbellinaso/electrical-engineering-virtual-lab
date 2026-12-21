# FastSim: plano de melhorias

Estado: **plano (rascunho para revisão do autor). Nada aqui está implementado.** Este documento reúne, em seções numeradas
por item, as melhorias propostas para o FastSim (`experiments/fast-sim/`). Hoje são **6 itens**. Cada item é independente e pode virar uma ou mais PRs.
**Estado de cada afirmação:** *Decisão aprovada* = pedida ou aprovada pelo autor em 21/12/2026; *Proposta* = recomendação deste plano, ainda sem aprovação; *Questão aberta* = depende do autor. Os pontos marcados **a verificar** dependem de leitura do código na implementação.
Novos itens entram no fim, com o próximo número, sem alterar os anteriores.
Plano separado (bibliotecas de componentes, FastSim e EEVL Spice): [BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md).

Contratos vigentes (não duplicados aqui): [FAST-SIM.md](FAST-SIM.md), [FASTSIM-RELEASE-READINESS.md](FASTSIM-RELEASE-READINESS.md),
[COMPONENT-HELP.md](COMPONENT-HELP.md), [I18N.md](I18N.md), [UI-CONVENTIONS.md](UI-CONVENTIONS.md), [ARCHITECTURE.md](../ARCHITECTURE.md).

| Item | Tema | Estado |
|---|---|---|
| 1 | Tutorial «Comece por aqui» com destaque (spotlight) | plano |
| 2 | Categoria «Cargas e Geradores» (troca do rótulo da paleta) | rótulo aprovado |
| 3 | Carga/gerador de potência constante (CC, CA monofásico, CA trifásico) | plano, decisões aprovadas |
| 4 | Controlador C completo | plano, decisões aprovadas |
| 5 | DSP simulado (A/D, D/A, quantização, atraso de cálculo, PWM digital) | plano, decisões aprovadas |
| 6 | Controlador caixa-preta (Wasm) | plano, decisões aprovadas |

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

1. **PR 1 — Motor** *(implementado; ver [GUIDED-TOUR.md](GUIDED-TOUR.md))*: `guided-tour(-core|-text).js` + CSS + testes unitários + página de demonstração mínima de teste (sem tocar no FastSim).
2. **PR 2 — Roteiro FastSim (desktop)** *(implementado; ver [GUIDED-TOUR.md](GUIDED-TOUR.md))*: adaptador, passos 0–15, modelo `tour-rc`, textos pt-BR, gatilho (faixa + menu + URL), verificação em navegador.
3. **PR 3 — Celular** *(implementado; ver [GUIDED-TOUR.md](GUIDED-TOUR.md))*: folha inferior, passos `phone`, verificação em 390×844.
4. **PR 4 — en/es** *(implementado como rascunho de IA; revisão do autor pendente; ver [GUIDED-TOUR.md](GUIDED-TOUR.md))* e documentação: [COMPONENT-HELP.md](COMPONENT-HELP.md) e [FAST-SIM.md](FAST-SIM.md) apontam para o tutorial;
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

**Questões abertas** (o plano do Item 1 foi preservado sem mudanças; nenhuma foi respondida até aqui; cada uma tem recomendação padrão, para não travar):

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

### 2.2 Mudança

**Decisão aprovada (Lucas, 21/12/2026): trocar «Máquinas e Geradores» por «Cargas e Geradores» na paleta.** O restante abaixo é proposta de execução.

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

### 2.4 Questões abertas (com recomendação padrão)

1. Motores (indução, CC, PMSM) continuam na mesma categoria? **Recomendado: sim** (são cargas elétricas e geradores quando acionados).
2. Manter o id `machines`? **Recomendado: sim** (só o rótulo muda).

---

## Item 3 — Carga/gerador de potência constante (CC, CA monofásico, CA trifásico)

### 3.1 Objetivo

Um **único componente**, na categoria «Cargas e Geradores» (Item 2), que se comporta como carga ou gerador de potência constante, com seleção de tipo
(menu «Tipo» do inspetor, como as fontes CA): **CC**, **CA monofásico** e **CA trifásico**. Opera nos dois sentidos, tem limite de corrente (baixa tensão:
corrente constante, CC) e de tensão (alta tensão, modo gerador: tensão constante, CV). No CA há potência reativa constante, com prioridade P ou Q quando a corrente
satura, e **ângulo da rede como entrada externa**. Este item só planeja; nada foi implementado.

### 3.2 Decisões aprovadas (Lucas, 21/12/2026)

1. **Sentido da potência ativa**, propriedade explícita: *Absorver (Carga)* ou *Fornecer (Gerador)*. Os valores digitados são sempre **positivos** nos dois sentidos.
2. **Sentido da potência reativa** (só CA), propriedade independente: *Absorver (Indutivo)* ou *Fornecer (Capacitivo)*. Quatro quadrantes.
3. **Convenção passiva interna**: $P>0$ absorve, $P<0$ fornece; $Q>0$ absorve (indutivo), $Q<0$ fornece (capacitivo). Os campos constantes são **magnitudes não negativas**; o sentido
   vem das propriedades. Com **referência externa**, o sinal de entrada pode ser negativo e **inverte dinamicamente** o sentido configurado.
4. **Controle externo independente**: caixa *Controle externo de P* e caixa *Controle externo de Q* (só CA). Ligada, a caixa cria o pino de entrada de sinal real, **à esquerda**,
   e desativa o campo constante correspondente. Todas as combinações valem (P const./Q const., P ext./Q const., P const./Q ext., P ext./Q ext.). Os sentidos independem da origem
   da referência. Segue o padrão de propriedades condicionais e portas dinâmicas já existente no FastSim (seção 3.4).
5. **Símbolo** com seta que indica o sentido configurado da potência ativa.
6. **Ângulo $\theta$ obrigatoriamente externo** nos tipos CA, pino à esquerda, em rad, compatível com a saída `theta` da PLL existente, mas **aceitando qualquer algoritmo de
   sincronização**. Nenhuma PLL interna; não se exige que o sinal venha de um bloco `pll`.
7. **Transformadas**: reutilizar Clarke/Park do FastSim; não duplicar. Se preciso, extrair as funções para módulo compartilhado preservando os blocos atuais.
8. **Amplitude da tensão monofásica**: opções (a) estimativa interna usando o ângulo externo, (b) entrada externa compatível com a saída `amp` da PLL, (c) amplitude nominal, se
   tecnicamente conveniente. Sem PLL interna para isso.
9. **Testes obrigatórios**: quatro quadrantes, inversão dinâmica, passagem por zero e saturação com prioridade P ou Q.
10. **Formas de referência no CA** (Lucas, 21/12/2026, 2ª mensagem): além de $P$ e $Q$, **P e fator de potência** (constante ou externo, com sentido indutivo/capacitivo), **só P** ($Q=0$) e **só Q** ($P=0$). A existência dessas formas
    é decisão aprovada; o desenho detalhado da seção 3.4.1 é proposta, com questões abertas na seção 3.14.
11. **Correções técnicas aprovadas como diretrizes** (Lucas, 21/12/2026, 3ª mensagem): (i) estabilidade da carga de potência constante pela Jacobiana e pelo polinômio característico, com o uso correto de Middlebrook (seção 3.5.3); (ii) saturação com prioridade P, Q e FP
    no **domínio das potências** na formulação dq geral, preservando a formulação alinhada como alternativa (seção 3.9); (iii) **partida do gerador CC com tensão inicial nula** (CC, depois CP, depois CV; seção 3.5.2). As estratégias e os parâmetros detalhados são propostas.
12. **Limite de potência aparente máxima** como parâmetro `Slim`, combinado com $I_{max}$ e com as prioridades P, Q e FP (4ª mensagem, seção 3.9).
13. **Frequência definida nos blocos de potência CA** (propriedade `f`; usos na seção 3.8.1).
14. **Fechamento do Item 3** (Lucas, 21/12/2026, 5ª mensagem), **todas aprovadas**:
    - **Gerador CC com tensão inicial negativa: bloqueia** (corrente zero), **com opção de conduzir em corrente constante** (`vneg`).
    - **Partida do gerador: corrente constante por padrão** (`startup = cc`).
    - **Frequência**: nominal parametrizável em Hz, **padrão 60 Hz**; **caixa «Controle externo de frequência»** e **pino `f` já na primeira versão**, no padrão das demais entradas (`extP`, `extQ`, `extFP`); a entrada **$\theta$ continua obrigatória e independente**.
      A frequência é usada nos algoritmos que dependem do período da rede, como a estimativa de amplitude monofásica.
    - **`Slim` vazio por padrão** (sem limitação adicional) e **independente de $I_{max}$**: $I_{max}$ é a capacidade de corrente dos semicondutores e $S_{lim}$ a potência aparente nominal do equipamento (inversores fotovoltaicos, armazenamento, conversores de rede).
    - **$V_{trans}\ge V_{max}$ é operação válida**: o gerador passa direto de corrente constante para tensão constante, sem região de potência constante; **avisa mas permite simular**, com a mensagem «A potência configurada não será atingida devido aos limites de corrente e tensão.»
      Na igualdade, a potência configurada é atingida **apenas na fronteira** entre os modos.

### 3.3 Estado atual do código (lido na `main` em 21/12/2026, `d80bd83`)

- **Clarke/Park** em `assets/js/fastsim/blocks.js` (≈ linhas 2123–2168): `clarke`, `iclarke`, `parkAxes`, `clarkePark(from, to)` e os seis blocos `abc2ab`, `ab2abc`, `ab2dq`,
  `dq2ab`, `abc2dq`, `dq2abc`. **As funções `clarke`, `iclarke` e `parkAxes` são privadas do módulo** (não exportadas); `clarkePark` é uma fábrica de bloco, não função matemática reutilizável.
- Convenção padrão do bloco (`refaxis = 'd'`, `qaxis = 'lead'`, `scaling = 'amplitude'`): o eixo d está em $\theta$ medido a partir de $\alpha$ (fase a) e o eixo q em $\theta+90^\circ$ (`parkAxes`). Com
  $k=2/3$ (amplitude invariante) e $v_a=V\cos\theta$, resulta $v_\alpha=V\cos\theta$, $v_\beta=V\sin\theta$ e, em dq, $v_d=V$, $v_q=0$. A inversa é
  $[\alpha;\beta]=x_d[\cos d;\sin d]+x_q[\cos q;\sin q]$ seguida de `iclarke` com $k=1$.
- **PLL** (`BLOCKS.pll`, `measure-pins.js`): saídas `theta` (padrão), `w`, `f` (padrão), `vd`, `vq`, `amp`, `locked`; `amp` é a **amplitude de pico** da sequência positiva (ou $\sqrt{3/2}$ vezes com
  `scaling = power`); **sem passagem direta** (um passo de atraso em `vd`, `vq`, `amp`, `locked`). Convenção: $v_a=V\cos\omega t$ dá $\theta=\omega t$; $v_a=V\sin\omega t$ dá $\theta=\omega t-\pi/2$.
- **Elementos não lineares `NR`** (`i=f(v)` por tabela PWL, [FAST-SIM.md](FAST-SIM.md), «Elementos não lineares»): companheiro de Norton por segmento, segmento decidido pela tensão do **fim do passo**,
  índices dos segmentos na chave de topologia do cache LRU, histerese de $10^{-9}$ relativo e iteração até `maxSwitchIter`. **Exigem inclinação $s_k\ge 0$** (monótonos não decrescentes); uma curva
  de potência constante tem inclinação **negativa**, logo **não cabe no `NR`**.
- **Fontes controladas por sinal** (`isinec`, `isine3pc`, `idc` com entrada): «responde um passo depois».
- **Propriedades condicionais e portas dinâmicas**: parâmetros com `when: {param: [valores]}` ou `whenExpr` (`paramActiveByWhen`, `fieldActive` em `app.js` desativa/oculta o campo); parâmetros booleanos
  (`type: 'boolean'`, ex.: `analysisMean`); portas calculadas por função `layout(params)` (`pllLayout`, `powerMeterLayout`, medidores), com lista de parâmetros que alteram portas em `measure-pins.js`
  (`PLL_PORT_PARAMS`, `show_<saída>`); conversão de tipo preservando fios por papel (`role`, `family(...)`).
- **Símbolos de seta**: `assets/js/editor/arrow-symbols.js`; desenhos do FastSim em `assets/js/editor/domains/fastsim-view.js`.

### 3.4 Propriedades, pinos e símbolo

Nomes provisórios (decididos na implementação; os ids ficam em inglês, como os demais).

| Propriedade | Tipos | Valores | Observação |
|---|---|---|---|
| `kind` (Tipo) | todos | `dc`, `ac1`, `ac3` | família de tipos (`family('kind', …)`), como `AC_V` |
| `pdir` Sentido de P | todos | *Absorver (Carga)* · *Fornecer (Gerador)* | padrão: Absorver; $\sigma_P=+1$ ou $-1$ |
| `qdir` Sentido de Q | CA | *Absorver (Indutivo)* · *Fornecer (Capacitivo)* | padrão: Absorver; $\sigma_Q=+1$ ou $-1$ |
| `extP` Controle externo de P | todos | caixa | cria o pino `P` à esquerda; desativa `P` |
| `extQ` Controle externo de Q | CA | caixa | cria o pino `Q` à esquerda; desativa `Q` |
| `P` (W) | todos | número $\ge 0$ ou expressão | ativo só com `extP` desligada; validação: negativo é erro |
| `Q` (var) | CA | número $\ge 0$ ou expressão | ativo só com `extQ` desligada |
| `Imax` (A) | todos | $>0$ | **pico por fase** (CA) ou corrente CC |
| `Vmax` (V) | CC (e AC, ver 3.14) | $>0$ | tensão do modo CV (gerador) |
| `Vmin` (V) | todos | $>0$ | piso de regularização (seção 3.5.1) |
| `Slim` (VA) | CA | $>0$ ou vazio | potência aparente máxima; vazio = sem limite; combinada com $I_{max}$ (seção 3.9) |
| `f` (Hz) | CA | $>0$ (padrão 60) | frequência nominal da rede; usos na seção 3.8.1 |
| `extF` Controle externo de frequência | CA | caixa | cria o pino `f` (Hz) à esquerda; `f` nominal passa a ser valor de reserva (seção 3.8.1) |
| `vneg` Tensão negativa (gerador CC) | CC | `block` · `cc` | padrão `block`: com $v<0$ o gerador não conduz; `cc`: conduz $-I_{max}$ (seção 3.5.1) |
| `startup` | CC | `cc` · `soft` | partida do gerador (seção 3.5.1); **padrão `cc`** (aprovado) |
| `pqmode` Forma de referência | CA | `pq` · `pf` · `ponly` · `qonly` | seção 3.4.1; padrão `pq` |
| `FP` | CA, `pqmode = pf` | $0<FP\le1$ | magnitude; o sentido vem de `qdir`; desativado com `extFP` |
| `extFP` Controle externo de FP | CA, `pqmode = pf` | caixa | cria o pino `FP` à esquerda; desativa `FP` |
| `priority` | CA | `P` · `Q` (e `FP` em `pf`) | quem é preservado quando $|I|>I_{max}$; seção 3.9 |
| `ampsrc` | `ac1` | `internal` · `input` · `nominal` | seção 3.8; `input` cria o pino `amp`; `nominal` ativa `Vnom` |
| `Vnom` (V) | `ac1` | $>0$ | só com `ampsrc = nominal` |
| `pqform` | `ac3` | `aligned` · `exact` | seção 3.7 |

**Pinos.** Elétricos: CC `p`, `n`; CA monofásico `a`, `an`; CA trifásico `a`, `b`, `c` (sequência positiva, equilibrado; sem neutro na 1ª versão), reaproveitando as funções de portas elétricas
já usadas pelas fontes. **Sinais de entrada à esquerda, nesta ordem de cima para baixo: `theta` (CA, sempre), `amp` (`ac1` com `ampsrc = input`), `f` (`extF`), `P` (`extP`), `Q` (`extQ`).** Saída opcional `mode`
(0 = CP, 1 = CC, 2 = CV, 3 = bloqueado, 4 = limite de potência aparente) para registro no workspace. Pinos e campos dependentes de propriedades usam o padrão existente (`layout(params)`, `when`); trocar `extP`/`extQ` ou o
tipo preserva os fios por papel (como `convert` das transformadas de Clarke/Park).

**Combinações de controle externo (CA):** na forma `pq` as quatro valem; `extP` e `extQ` são independentes; nas outras formas, ver a seção 3.4.1. No CC só existe `extP`.

#### 3.4.1 Formas de referência no CA (`pqmode`)

Propriedade `pqmode`; só a forma escolhida mostra seus campos e pinos (mesmo padrão `when` e `layout(params)`). Os sentidos `pdir` e `qdir` e a convenção passiva valem em todas as formas.

| `pqmode` | Referências | Campos e caixas visíveis | Pinos de sinal à esquerda (após `theta`/`amp`) | $P$ e $Q$ efetivos |
|---|---|---|---|---|
| `pq` (padrão) | $P$ e $Q$ | `P`, `Q`, `extP`, `extQ`, `pdir`, `qdir` | `P` se `extP`; `Q` se `extQ` | $P=\sigma_P P_{ref}$, $Q=\sigma_Q Q_{ref}$ |
| `pf` | $P$ e fator de potência | `P`, `FP`, `extP`, `extFP`, `pdir`, `qdir` | `P` se `extP`; `FP` se `extFP` | $P=\sigma_P P_{ref}$; $Q=\sigma_Q\,|P|\tan\varphi$, $\tan\varphi=\sqrt{1-FP^2}/FP$ |
| `ponly` | só $P$ ($Q=0$) | `P`, `extP`, `pdir` (`Q`, `qdir`, `extQ` ocultos) | `P` se `extP` | $Q=0$ |
| `qonly` | só $Q$ ($P=0$) | `Q`, `extQ`, `qdir` (`P`, `pdir`, `extP` ocultos) | `Q` se `extQ` | $P=0$ |

- **As quatro combinações constante/externo** do `pq` valem como já decidido. Em `pf` as combinações são $P$ const. + $FP$ const., $P$ ext. + $FP$ const., $P$ const. + $FP$ ext., $P$ ext. + $FP$ ext.; em `ponly` e `qonly`, só constante ou externo da única referência.
  `extQ` e `extFP` **não coexistem** (o campo que define o reativo é um só por forma).
- **Fator de potência.** $FP$ é magnitude em $(0,1]$ (campo constante) e o **sentido do reativo vem de `qdir`**: *Absorver (Indutivo)* dá $Q>0$, *Fornecer (Capacitivo)* dá $Q<0$, **independente do sinal de $P$**
  (é a convenção passiva, não a de «adiantado/atrasado» do gerador; a ajuda mostra o desenho). Com $FP$ externo, o sinal da entrada **inverte** o sentido configurado de $Q$, como em $Q_{in}$ (propostas: $|FP_{in}|$ limitado a $[FP_{min},1]$).
  $Q=\sigma_Q|P|\tan\varphi$ é contínuo em $P=0$ (vai a $Q=0$); $FP=1$ dá $Q=0$; $FP_{min}$ (padrão $0{,}01$, proposta) evita $\tan\varphi\to\infty$. O mesmo $P$ efetivo (com sinal) entra na conta, de modo que inverter $P$ dinamicamente não troca o sentido de $Q$.
- **Só $P$ e só $Q$** equivalem a $FP=1$ e $P=0$, respectivamente; existem como formas próprias porque escondem campos e pinos inúteis e deixam a prioridade sem efeito (um só eixo a limitar).
- **Prioridade na saturação por forma:** `pq`: `P` ou `Q` (seção 3.9). `pf`: `P`, `Q` ou **`FP`** (preserva o ângulo da corrente e reduz $P$ e $Q$ proporcionalmente). `ponly`: só $I_d$ (ou $I_p$) satura; `qonly`: só $I_q$; a propriedade `priority` fica oculta.
- **Sinais registrados** (workspace): $P$ e $Q$ efetivos e $FP$ efetivo (após saturação), para o usuário ver a diferença entre referência e realizado.
- **Conversão de forma preserva fios por papel**: trocar `pqmode` mantém `theta`/`amp` e os pinos `P`; `Q` e `FP` são papéis diferentes e perdem a ligação se a forma deixar de usá-los (aviso na conversão, como os conversores de tipo existentes).

**Quadrantes (CA), convenção passiva interna:**

| `pdir` | `qdir` | $P$ | $Q$ | Significado |
|---|---|---|---|---|
| Absorver | Absorver (indutivo) | $+$ | $+$ | carga RL |
| Absorver | Fornecer (capacitivo) | $+$ | $-$ | carga RC |
| Fornecer | Absorver (indutivo) | $-$ | $+$ | gerador que absorve reativo |
| Fornecer | Fornecer (capacitivo) | $-$ | $-$ | gerador que fornece reativo |

**Sinal efetivo.** Com referência constante: $P=\sigma_P\,P_{prop}$, $Q=\sigma_Q\,Q_{prop}$ (magnitudes $\ge0$). Com referência externa: $P=\sigma_P\,P_{in}$, $Q=\sigma_Q\,Q_{in}$, com $P_{in}$, $Q_{in}$ de
qualquer sinal; o sinal da entrada **inverte** o sentido configurado (ex.: *Gerador* com $P_{in}<0$ absorve). O símbolo mostra o sentido **configurado** (seta para dentro = Absorver, para fora = Fornecer);
a inversão dinâmica aparece no sinal registrado de $P$ e na saída `mode`, não no desenho.

### 3.5 Modelo CC: características de carga e de gerador, partida e estabilidade

Convenção passiva: $i$ entra pelo terminal `p`; $v=v_p-v_n$ (**com sinal**); $p_{abs}=v\,i$. A corrente de potência constante é $i=P/v$. O sinal de $v$ importa: a expressão $P/\max(|v|,V_{min})$ **não preserva o sinal**
(com $v<0$ dá $i>0$ e $p_{abs}<0$, uma «carga» que fornece). A característica é, portanto, definida **por sentido** e não por uma expressão única.

#### 3.5.1 Características por sentido (polaridade positiva = terminal `p`)

Seja $V_z=\min\!\big(V_{min},|P|/I_{max}\big)$ e $V_{trans}=|P|/I_{max}$ (tensão em que $|P|/v$ atinge $I_{max}$).

**Carga** ($P>0$, absorve): característica **ímpar** em $v$, que garante o sinal correto nas duas polaridades:

$$ i_{c}(v)=\operatorname{clip}\!\left(\frac{P\,v}{\max(v^2,V_z^2)},\,-I_{max},\,+I_{max}\right) $$

- $|v|\ge V_z$: $i=P/v$, limitada a $\pm I_{max}$ (CC para $|v|<V_{trans}$).
- $|v|<V_z$: **região linear** $i=P\,v/V_z^2$ (resistência $V_z^2/P$), contínua, com $i(0)=0$. Uma **carga não pode drenar potência de tensão nula**; $i(0)=0$ evita a singularidade e o
  sinal indeterminado. Se $V_{min}>|P|/I_{max}$, usa-se $|P|/I_{max}$ e o inspetor avisa.

**Gerador** ($P<0$, fornece; o terminal `p` é a saída, $j=-i$ é a corrente entregue). **Característica unilateral, não ímpar** (correção: a característica ímpar anterior dava $i(0)=0$ e **um gerador não energizava um capacitor
descarregado**: $v=0$ era um equilíbrio):

$$ i_{g}(v)=\begin{cases}-I_{max}, & 0\le v\le V_{trans}\quad(\text{CC})\\[2pt] 0\ (\text{ou }-I_{max}\text{ com }vneg=cc), & v<0\quad(\text{bloqueado})\\[2pt] -|P|/v, & V_{trans}<v<V_{max}\quad(\text{CP})\\[2pt] \text{regula }v=V_{max},\ -\min(I_{max},|P|/V_{max})\le i\le 0 & v\ge V_{max}\quad(\text{CV})\end{cases} $$

- Contínua em $V_{trans}$ ($|P|/V_{trans}=I_{max}$) e em $V_{max}$ (a corrente do CV na fronteira é $|P|/V_{max}$ se esta não excede $I_{max}$).
- **Polaridade na partida**: definida pelos **terminais** (o gerador empurra corrente para fora de `p`), nunca por $\operatorname{sgn}(v)$. Com $v=0$ o gerador está em CC e entrega $I_{max}$; $v$ cresce até cruzar $V_{trans}$. Com $v<0$ ver abaixo («tensão inicial negativa»).
- $P=0$: $i=0$ (elemento inativo), $V_{trans}=0$.
- **Se $V_{trans}\ge V_{max}$** ($|P|/I_{max}\ge V_{max}$): **operação válida** (decisão aprovada). A região CP é vazia; o gerador passa **direto de CC para CV** em $V_{max}$; a potência $|P|$ **não é atingida** (máximo $I_{max}V_{max}$), exceto, na igualdade, na fronteira entre os modos. O inspetor (e a compilação) **avisam, sem impedir a simulação**: «A potência configurada não será atingida devido aos limites de corrente e tensão.»
- **Estratégia de partida parametrizável** `startup`: `cc` (**padrão aprovado** do gerador: característica acima) ou `soft` (usa a característica ímpar da carga, com $i(0)=0$, para redes que já impõem tensão ou para quem quer evitar a autoenergização).
  A **carga** usa sempre a característica ímpar.
- **Tensão inicial negativa** (gerador; **decisão aprovada**): **bloqueia** ($i=0$, modo bloqueado) enquanto $v<0$, pois uma fonte de corrente em $v<0$ com $i<0$ absorveria potência ($p_{abs}=v\,i>0$); a rede (outra fonte, carga) leva $v$ a $\ge0$ e o gerador entra em CC. **Opção `vneg = cc`**: conduz $-I_{max}$ como fonte de corrente, cruza zero e segue (útil para pré-carga reversa). No teste de partida isto é verificado nas duas opções.
- **Inversão dinâmica carga↔gerador** ($P$ muda de sinal): a característica troca; para $v>V_{trans}$ a corrente é contínua em $P=0$ ($P/v\to0$); em $0\le v\le |P|/I_{max}$ o gerador entrega $-I_{max}$ e a carga $\approx 0$, salto que ocorre numa
  faixa de tensão que **encolhe com $|P|$** (a energia envolvida tende a zero). Com $P=0$ exato, $i=0$.
- **Oscilação entre modos**: fronteiras CC↔CP (em $V_{trans}$) e CP↔CV (em $V_{max}$) têm corrente **contínua**; usa-se a histerese relativa de $10^{-9}$, `maxSwitchIter` e passo cuidadoso do motor (seção 3.6).

#### 3.5.2 Energização de um barramento CC por um gerador (teste analítico)

Gerador ($P<0$, $P_g=|P|$) alimentando só um capacitor ideal $C$ inicialmente descarregado ($v(0)=0$, sem carga adicional): $C\,\mathrm{d}v/\mathrm{d}t=j$, com $j=-i$.

- **CC** ($v\le V_{trans}$): $j=I_{max}$ ⇒ $v(t)=I_{max}\,t/C$. Instante de transição: $\;t_{tr}=C\,V_{trans}/I_{max}=C\,P_g/I_{max}^2$.
- **CP** ($V_{trans}<v<V_{max}$): $j=P_g/v$ ⇒ $C\,v\,\mathrm{d}v/\mathrm{d}t=P_g$ ⇒ $\tfrac C2\,\mathrm{d}(v^2)/\mathrm{d}t=P_g$ ⇒ $\;v(t)=\sqrt{V_{trans}^2+2P_g(t-t_{tr})/C}$.
- **CV**: $v(t)=V_{max}$ a partir de $\;t_V=t_{tr}+\dfrac{C\,(V_{max}^2-V_{trans}^2)}{2P_g}=\dfrac{C}{2P_g}\Big(V_{max}^2+\dfrac{P_g^2}{I_{max}^2}\Big)$ (e $j\to0$, sem carga).
- **Se $V_{trans}\ge V_{max}$**: CC até $V_{max}$, $t_V=C\,V_{max}/I_{max}$, sem região CP.
- **Conferência de energia**: CC entrega $\int I_{max}v\,\mathrm{d}t=\tfrac12CV_{trans}^2$; CP entrega $P_g(t_V-t_{tr})=\tfrac12C(V_{max}^2-V_{trans}^2)$; a soma é $\tfrac12CV_{max}^2$.

Exemplo numérico (conferido por integração numérica passo a passo, $h=10$ ns): $C=1$ mF, $|P|=1000$ W, $I_{max}=50$ A, $V_{max}=48$ V ⇒ $V_{trans}=20$ V, $t_{tr}=0{,}400$ ms, $t_V=1{,}352$ ms (simulado: $0{,}40001$ ms e
$1{,}35200$ ms). Com $I_{max}=10$ A, $V_{trans}=100$ V $>V_{max}$ e $t_V=4{,}8$ ms. Esses valores viram o teste de partida (seção 3.13).

#### 3.5.3 Estabilidade local da carga de potência constante

**Modelo.** Fonte ideal $V_s$ com $R_s$ e $L$ em série, capacitor $C$ em paralelo com carga de potência constante $P>0$, **na região CP** (sem limites ativos):

$$ L\,\dot i=V_s-R_s i-v,\qquad C\,\dot v=i-\frac{P}{v}. $$

**Equilíbrio (existência).** $i=P/v$ e $V_s-R_sP/v-v=0\Rightarrow v^2-V_sv+R_sP=0$, logo

$$ V_\pm=\frac{V_s\pm\sqrt{V_s^2-4R_sP}}{2},\qquad \text{existe}\iff V_s^2\ge 4R_sP\ (\text{independe de }L\text{ e }C). $$

Se $V_s^2<4R_sP$ **não há equilíbrio** (colapso de tensão, comportamento físico). Para cada raiz vale $R_sP/V^2=V_s/V-1$.

**Linearização.** Com $\partial(P/v)/\partial v=-P/v^2$, a Jacobiana em $(i,v)=(P/V,V)$ é

$$ J=\begin{bmatrix}-R_s/L & -1/L\\ 1/C & P/(CV^2)\end{bmatrix},\quad \operatorname{tr}J=-\frac{R_s}{L}+\frac{P}{CV^2},\quad \det J=\frac1{LC}\Big(1-\frac{R_sP}{V^2}\Big). $$

Polinômio característico: $\;\lambda^2+\Big(\dfrac{R_s}{L}-\dfrac{P}{CV^2}\Big)\lambda+\dfrac1{LC}\Big(1-\dfrac{R_sP}{V^2}\Big)=0.$
Para um sistema $2\times2$, estabilidade local $\iff \operatorname{tr}J<0$ e $\det J>0$:

- $\det J>0\iff R_s<V^2/P$ (equivalente a $V>V_s/2$, porque $R_sP/V^2=V_s/V-1$). **$V_+$ satisfaz sempre**; **$V_-$ nunca** ($\det<0$: **sela**, instável). O limite $R_s=V^2/P$ é a **dobra** ($V_s^2=4R_sP$).
- $\operatorname{tr}J<0\iff R_s>L\,P/(C\,V^2)$ (amortecimento suficiente).

Portanto o equilíbrio em $V$ é localmente estável **se e somente se**

$$ \boxed{\;\frac{L\,P}{C\,V^2}<R_s<\frac{V^2}{P}\;} $$

**Confirmado analiticamente** a expressão proposta. A janela é não vazia sse $V^2/P>\sqrt{L/C}$ (a resistência incremental $|R_{cpl}|=V^2/P$ excede a impedância característica $Z_0=\sqrt{L/C}$). Em $R_s=LP/(CV^2)$ ocorre uma **bifurcação de Hopf** (traço nulo) com
$\omega_0=\sqrt{(1-R_sP/V^2)/(LC)}$.

**Uso correto de Middlebrook (correção).** O critério de Middlebrook é uma condição **suficiente** em frequência: $|Z_o(j\omega)|<|Z_{in}(j\omega)|$ para todo $\omega$, com $Z_o$ a impedância de saída do estágio da fonte (aqui $(R_s+sL)\,\|\,1/(sC)$, com $C$ no filtro) e $Z_{in}=-V^2/P$ a impedância incremental da carga ($|Z_{in}|=V^2/P$).
Em baixa frequência $|Z_o(0)|=R_s<V^2/P$ (a condição de $\det$); no pico de ressonância $|Z_o(j\omega_0)|=Z_0\sqrt{R_s^2+Z_0^2}/R_s\approx Z_0^2/R_s$ (alto $Q$), e $|Z_o|<|Z_{in}|$ dá $R_s>Z_0^2P/V^2=LP/(CV^2)$, **igual à condição exata do traço**. Nesta planta de segunda ordem, a aplicação do critério com a aproximação de alto $Q$
**reproduz** a condição exata; em geral, Middlebrook é conservador. **A afirmação anterior deste plano estava invertida**: dizia que a instabilidade ocorre com $R_s<V^2/P$. O correto: $R_s<V^2/P$ é a condição de **existência/ramo estável**, e a instabilidade por
pouco amortecimento ocorre com $R_s<LP/(CV^2)$.

**Distinções.**

| Conceito | O que é | Depende de |
|---|---|---|
| Existência do equilíbrio | $V_s^2\ge4R_sP$ | $V_s,R_s,P$ |
| Estabilidade local | $LP/(CV^2)<R_s<V^2/P$ no equilíbrio | $R_s,L,C,P,V$ |
| Instabilidade física (resistência incremental negativa) | $\operatorname{tr}J>0$: o modelo contínuo diverge | física do modelo; **não** do método |
| Instabilidade numérica | o esquema discreto diverge (ou **mascara** a divergência) onde o contínuo não diverge (ou diverge) | $dt$ e método |
| Efeito dos limites | muda o modelo: CC e regularização removem a resistência negativa | $I_{max}$, $V_z$ |

**Efeito dos limites e da regularização.** Em CC ($v<V_{trans}$) a carga é fonte de corrente: $\partial i/\partial v=0$, $\operatorname{tr}J=-R_s/L<0$, $\det J=1/(LC)>0$: **estável**; o limite de corrente **barra o crescimento** da instabilidade (resulta ciclo-limite ou colapso para o ponto
de CC, $v=V_s-R_sI_{max}$ se for menor que $V_{trans}$: **biestabilidade**). A região linear $|v|<V_z$ é uma resistência positiva $V_z^2/P$, estável. O CV regula e retira a dinâmica. A forma do ciclo-limite **não** é derivada aqui (a observar por simulação).

**Casos numéricos conferidos** (autovalores da Jacobiana e integração RK4 do modelo não linear, $V_s=48$ V, $P=1000$ W, $L=100\,\mu$H):

| Caso | $R_s$ | $C$ | $V_+$ | $LP/(CV^2)$ | $V^2/P$ | Autovalores ($\mathrm{s^{-1}}$) | Previsão |
|---|---|---|---|---|---|---|---|
| 1 | 0,1 Ω | 1 mF | 45,817 V | 0,0476 Ω | 2,099 Ω | $-262\pm j3075$ | **estável** |
| 2 | 0,1 Ω | 100 µF | 45,817 V | 0,476 Ω | 2,099 Ω | $+1882\pm j9576$ | **instável** |
| 3 | 0,5 Ω | 100 µF | 32,718 V | 0,934 Ω | 1,071 Ω | $+2171\pm j6970$ | **instável** ($R_s<V^2/P$ não basta) |
| 4 | 0,02 Ω | 1 mF | 47,580 V | 0,0442 Ω | 2,264 Ω | $+121\pm j3146$ | **instável** (fracamente) |
| 5 | 2,5 Ω | 1 mF | sem equilíbrio ($V_s^2/4R_sP=0{,}23<1$) | — | — | — | **colapso** |

No caso 1, $V_-=2{,}183$ V é sela (autovalores $-953$ e $+2{,}1\cdot10^5$). Integrando o modelo não linear a partir de 1% de erro: caso 1 decai de 0,458 V a $1{,}3\cdot10^{-5}$ V em 40 ms; caso 2 diverge (322 V de desvio).

**Estabilidade numérica do esquema explícito (valor de $i$ mantido no passo, com a rede discretizada exatamente).** O mapa linearizado é $x_{k+1}=M(h)x_k$, $M=A_d(h)-\tfrac{P}{V^2}B_dC_v$, com $A_d$, $B_d$ de `c2d`. Raio espectral $\rho(M)$ (conferido):

| $h$ | caso 1 (estável) | caso 2 (instável) | caso 3 (instável) |
|---|---|---|---|
| 0,1 µs | 0,99997 | 1,00019 | 1,00022 |
| 1 µs | 0,99974 | 1,00188 | 1,00215 |
| 10 µs | 0,99738 | 1,0184 | 1,01978 |
| 100 µs | 0,97325 | 1,12509 | 1,03493 |
| 1 ms | 0,56846 | **0,92** | **0,44** |

Leitura: com $h\to0$ o esquema reproduz a classificação física (estável/instável). Mas com $h=1$ ms (≈ 1,6 período de ressonância de 0,63 ms no caso 2) os casos fisicamente **instáveis aparecem como estáveis**: **falsa estabilidade numérica** por passo grande demais. Isto é limitação **numérica** e justifica o critério de passo (seção 3.11) e testes que comparam $\rho(M(h))$ com a simulação.

### 3.6 Modo gerador, limites de tensão e modos CP, CC, CV

**Por que um elemento de corrente calculada com a tensão do passo anterior não serve para o CV:** a tensão só é corrigida no passo seguinte, então $v$ oscila em torno de $V_{max}$ com
amplitude que depende de $dt$ e da capacitância; a regulação **não é exata** e pode instabilizar.

Alternativas avaliadas (compatíveis com a arquitetura de [FAST-SIM.md](FAST-SIM.md), seção 1: rede linear por partes, $(A_d,B_d)$ em cache por topologia):

| Alternativa | Como | Regulação exata em $V_{max}$ | Cache | Desempenho | Observação |
|---|---|---|---|---|---|
| A. Fonte de corrente por sinal (atraso de um passo) | $i_k=f(v_{k-1})$ | **Não** | inalterado | melhor | usar só para P externo muito simples; **descartada para CV** |
| B. **Elemento de rede com estados de modo** (CP/CC como fonte de corrente; **CV como Thévenin $V_{max}$ + $R_{cv}$ pequena**), modo decidido na verificação de consistência do fim do passo, como `NR` e diodos | companheiro por modo | **Sim** (no fim do passo), com $R_{cv}$ finita | o modo entra na chave de topologia (LRU) | uma topologia a mais por modo visitado | **recomendada** |
| C. Iteração escalar dentro do passo para achar $i$ | $v_{fim}(i)=a+b\,i$, $a$, $b$ da resposta linear da rede | CV: $i=(V_{max}-a)/b$, fechado | inalterado | uma divisão por passo | complementa B no valor da corrente; exige $b\neq0$ |
| D. Laço de tensão (PI em blocos) | controlador | aproximada, com dinâmica própria | inalterado | sinal a cada passo | é outro modelo (conversor real), **não** CV ideal; vale como exemplo didático |
| E. `NR` com curva PWL | tabela $i=f(v)$ | CV com inclinação alta | por segmento | bom | **exige $s_k\ge0$ e tabela estática**: não hospeda CP (inclinação negativa) nem $P$ externo; só serve CC/CV |

**Escolha proposta: B + C.** Um novo elemento de rede (na linha do `NR`, **a verificar** em `network.js`/`devices.js`) com quatro estados:

- **CP**: fonte de corrente com a característica da seção 3.5.1 (carga ou gerador), sem mudança de matrizes.
- **CC**: fonte de corrente $\pm I_{max}$ (no gerador, para $v\ge0$: é a partida da seção 3.5.2; $v<0$ conforme `vneg`).
- **CV** (só quando entrega potência): $V_{max}$ em série com $R_{cv}$ (condutância $1/R_{cv}$ na MNA e fonte na coluna constante, como o $V_f$ do diodo). $R_{cv}$ pequena e finita para não criar
  laços de fontes ideais com capacitores ou indutores (mesma razão pela qual o app regulariza com resistências série); valor sugerido: fração de $V_{max}/I_{max}$, a calibrar.
- **Bloqueado**: $i=0$ (rede impõe $v>V_{max}$ e o elemento não pode absorver).

**Critérios de entrada e saída (modo gerador; $j=-i\ge0$ é a corrente entregue):**

| De → Para | Condição, avaliada com a solução do fim do passo | Histerese |
|---|---|---|
| CP → CC | $|P|/v>I_{max}$ (equivale a $v<V_{cc}$) | $10^{-9}$ relativo, como `NR` |
| CC → CP | $|P|/v<I_{max}$ | idem |
| CP ou CC → CV | $v>V_{max}$ na solução em CP/CC | idem |
| CV → CP ou CC | corrente necessária para manter $V_{max}$ excede $\min(|P|/V_{max},I_{max})$ (potência ou corrente esgotadas) | idem |
| CV → Bloqueado | corrente necessária $<0$ (a rede pede para o gerador **absorver** para limitar $V_{max}$) | idem |
| Bloqueado → CP | $v$ cai abaixo de $V_{max}$ | idem |

**Continuidade**: em $v=V_{max}$ a corrente do CP é $|P|/V_{max}$ e a do CV na fronteira é a mesma, então a corrente **não salta** na troca de modo (só a inclinação), o que reduz a vibração (mesma propriedade (c)
citada para o `NR`). **Oscilação entre modos**: mesma estratégia dos diodos e do `NR` (histerese, `maxSwitchIter`, passo «cuidadoso», `recoverySplits`); ao esgotar, erro `FASTSIM_CONVERGENCE` com o
elemento e o motivo.

**Rede que impõe $v>V_{max}$**: o gerador não consegue regular (modo bloqueado); a tensão supera $V_{max}$ e isso é **limite físico**, não falha. Se a opção `sink` (a decidir, seção 3.14) estiver ligada, o
CV pode absorver até $I_{max}$ (como um conversor bidirecional ou bateria), e o bloqueado só ocorre além disso.

**Respeito simultâneo aos limites**: a corrente final é $\min$ dos limites ativos, na ordem física: $|i|\le I_{max}$ sempre; potência $|v\,i|\le|P|$ em CP; $v\le V_{max}$ em CV com
$|i|\le\min(|P|/V_{max},I_{max})$. A saída `mode` informa qual limite governa.

**Modo carga.** Sem CV (decisão proposta, questão aberta 2). Subtensão como `Vmin` apenas regulariza; um desligamento por subtensão (UVLO) fica para o futuro.

### 3.7 CA trifásico: referência de corrente em dq

Usa o ângulo externo $\theta$ para obter $v_d$, $v_q$ dos terminais (Clarke amplitude invariante + Park, convenção padrão do bloco) e, depois, $i_{abc}$ pela inversa. Verificação (conferida contra
`clarke`, `parkAxes`, `iclarke`):

- Com $q$ adiantado de $90^\circ$: $v_\alpha+jv_\beta=(v_d+jv_q)e^{j\theta}$ e $i_\alpha+ji_\beta=(i_d+ji_q)e^{j\theta}$.
- Convenção passiva, amplitude invariante: $S=\tfrac32\,\underline v\,\underline i^{*}=\tfrac32\big[(v_di_d+v_qi_q)+j(v_qi_d-v_di_q)\big]$, logo

$$ P=\tfrac32\,(v_d i_d+v_q i_q),\qquad Q=\tfrac32\,(v_q i_d-v_d i_q). $$

- **Formulação 1, alinhada ($v_q\approx0$)**: $\;I_d^{*}=\dfrac{2P}{3V_d},\quad I_q^{*}=-\dfrac{2Q}{3V_d}.\;$ **Confirmado**; a versão anterior deste plano trazia $+2Q/(3V_d)$, **que estava errada** para $q$ adiantado e
  convenção passiva: $Q>0$ (indutivo, corrente atrasada) exige $I_q<0$.
- **Formulação 2, geral ($v_q\ne0$)**, resolvendo o sistema $2\times2$ com $P'=2P/3$, $Q'=2Q/3$:

$$ I_d^{*}=\frac{V_dP'+V_qQ'}{V_d^2+V_q^2},\qquad I_q^{*}=\frac{V_qP'-V_dQ'}{V_d^2+V_q^2}. $$

  Verificação: substituindo, $V_dI_d+V_qI_q=P'$ e $V_qI_d-V_dI_q=Q'$ (conferido também **numericamente** contra os blocos reais `abc2dq`/`dq2abc`, erro $<10^{-11}$, para $\delta$ de $-0{,}3$ a $0{,}5$ rad); com $V_q=0$ reduz-se à formulação 1.

**Comparação.**

| | 1. Alinhada | 2. Geral |
|---|---|---|
| Fórmula | $2P/(3V_d)$, $-2Q/(3V_d)$ | divisão por $V_d^2+V_q^2$ |
| Se $\theta$ está defasado de $\delta$ ($v_q=V\sin\delta$, $v_d=V\cos\delta$) | $P_{real}=P-Q\tan\delta$, $Q_{real}=Q+P\tan\delta$ (mistura, **como um conversor seguidor de rede real durante transitório da PLL**) | $P_{real}=P$, $Q_{real}=Q$ **exatos**; o resultado em $\alpha\beta$ **não depende de $\theta$** |
| Papel de $\theta$ | essencial (define o quadro de referência da corrente) | só define o quadro dq de monitoramento e de filtros opcionais |
| Distorção e desequilíbrio de $v$ | $V_d$ tem ondulação, corrente acompanha em parte | corrente $\propto \underline v/|\underline v|^2$: segue a distorção instantânea |
| Singularidade | $V_d\to0$ | $V_d^2+V_q^2\to0$ (regularizar com $V_z^2$) |
| Uso didático | mostra o efeito da PLL e do erro de ângulo | carga ideal de $P$ e $Q$ |

**Recomendação: formulação 1 como padrão** (a finalidade do componente é representar um conversor seguidor de rede com sincronismo externo; e é a que o autor apresentou), com a **formulação 2 como opção**
`pqform = exact`, documentando que nela $\theta$ não altera a corrente em regime ideal. Em ambas: $V_d$ (ou $V_d^2+V_q^2$) regularizado por $V_z^2$ e saturação conforme 3.9.

### 3.8 CA monofásico: equações e amplitude

Com $v=\hat V\cos(\theta+\delta)$ ($\delta$ = erro do ângulo externo), carga com corrente $i=\hat I\cos(\theta+\delta-\varphi)$ (indutivo $\varphi>0$): $P=\tfrac12\hat V\hat I\cos\varphi$, $Q=\tfrac12\hat V\hat I\sin\varphi$.
Referência na base $\{\cos\theta,\sin\theta\}$ e inversa:

$$ i(t)=I_p\cos\theta+I_q\sin\theta,\qquad I_p=\frac{2P}{\hat V},\quad I_q=\frac{2Q}{\hat V}. $$

(O sinal difere do trifásico porque aqui a base é $\{\cos\theta,\sin\theta\}$ e lá $q$ está $+90^\circ$; os dois descrevem corrente atrasada para $Q>0$, pois $I_q^{(3\phi)}=-I_q^{(1\phi)}$ para a mesma carga.)
**Erro angular**: $P_{real}=P\cos\delta-Q\sin\delta$, $Q_{real}=Q\cos\delta+P\sin\delta$ (derivado por produto de cossenos; vira teste). Comparado ao trifásico alinhado, falta a divisão por $\cos\delta$, porque
$\hat V$ vem de estimativa de amplitude e não da projeção $V_d$. A potência instantânea tem ondulação de $2\omega$ (real). Limite de corrente: seção 3.9 com $\sqrt{I_p^2+I_q^2}\le I_{max}$.

**Fontes de $\hat V$** (decisão 8):

| Opção | Como | Vantagens | Limitações e atrasos | Partida, perda de sincronismo, subtensão |
|---|---|---|---|---|
| (a) **Interna com $\theta$ externo** | $\hat V=2\sqrt{\langle v\cos\theta\rangle^2+\langle v\sin\theta\rangle^2}$, médias de **meio ciclo** (anulam o termo de $2\omega$), janela de $N=\operatorname{round}(1/(2f\,dt))$ amostras, com $f$ = propriedade `f` | sem pino extra; **insensível ao erro $\delta$** (usa as duas projeções); fornece também $\delta$ estimado | atraso de até $T/2$ (≈ 8,3 ms a 60 Hz) na amplitude; ondulação com harmônicos; $f$ errada se $\theta$ salta | partida: corrente **zero** até a janela encher (ou `Vnom` como valor provisório, a decidir); perda de sincronismo: continua estimando amplitude correta, mas $P$/$Q$ se misturam por $\delta$ variável; subtensão: $\hat V$ pequeno, $I=2P/\hat V$ satura em $I_{max}$ (CC) |
| (b) **Entrada externa `amp`** (saída `amp` da PLL) | pino real à esquerda | sem atraso extra do componente; a PLL já filtrou | herda o atraso de um passo da PLL e o transitório do SOGI; vale só se a fonte for confiável | partida: `amp`≈0 até travar, corrente satura em $I_{max}$ → **proteger com $\hat V\ge V_z$**; perda de sincronismo: depende da PLL (`locked`); subtensão: igual (a) |
| (c) **Nominal `Vnom`** | parâmetro | sem atraso, sem estimador | $P_{real}=P\,\hat V_{real}/V_{nom}$: **deixa de ser potência constante** (comporta-se como corrente constante); útil para testes e redes rígidas | sem partida; sem sensibilidade a subtensão |

**Recomendação:** (a) como padrão e (b) quando já houver PLL no modelo; (c) disponível, rotulada como «não é potência constante». Em todas as opções, $\hat V_{ef}=\max(\hat V,V_z)$.
Observação: o componente **não detecta** perda de sincronismo; a PLL tem a saída `locked`. Habilitar/desabilitar a injeção por um pino de entrada fica como questão aberta (seção 3.14).

#### 3.8.1 Frequência nos blocos CA (propriedade `f`)

**Decisão aprovada:** a frequência é definida nos blocos de potência CA (propriedade `f`, Hz, nominal da rede; padrão 60 Hz, igual ao `f1` da PLL). **Relação com $\theta$ e com a PLL.** O ângulo externo $\theta$ **já contém a fase instantânea**; a corrente $i=I_p\cos\theta+I_q\sin\theta$ e as
transformações dq **não precisam de $f$**. A frequência serve para **dimensionar o que depende de tempo**:

| Uso de `f` | Onde | Obrigatório? |
|---|---|---|
| Janela de meio ciclo do estimador de amplitude, $N=\operatorname{round}(1/(2f\,dt))$, com $f$ efetiva (nominal ou externa) | `ac1` com `ampsrc = internal` | sim, nesta opção |
| Aviso de passo: $dt$ deve resolver o ciclo (proposta: aviso se $1/(f\,dt)<20$) | `ac1`, `ac3` | não (diagnóstico) |
| Escala de tempo de filtros opcionais em dq (fora da 1ª versão) | `ac3` | não |
| Ajuda e símbolo (`f` aparece como dado do bloco) | todos os CA | não |

- **Entrada externa `f` (decisão aprovada)**: com `extF` ligada, o pino `f` (Hz, à esquerda, tipo real) fornece a frequência, tipicamente a saída `f` da PLL. O campo nominal `f` fica como **valor de reserva** (antes da primeira amostra válida e se a entrada sair de $[f_{nom}/2,\,2f_{nom}]$, faixa proposta); a janela do estimador é recalculada por passo com a $f$ efetiva (memória circular dimensionada para $f_{nom}/2$). $\theta$ permanece entrada **obrigatória e independente** (a PLL fornece `theta` e `f` em pinos distintos).
- Com `ampsrc = input` ou `nominal`, `f` não altera a corrente. No trifásico (formulações alinhada e exata) `f` **não altera o resultado**; fica na lista de propriedades por consistência com as fontes CA e pelos avisos.
- **Erro de $f$**: se a frequência real difere da nominal por $\varepsilon$ (relativo), a janela de meio ciclo deixa de anular o termo de $2\omega$ e $\hat V$ ganha ondulação residual proporcional a $\varepsilon$ (a quantificar em teste; ver 3.13).
- **Alternativas avaliadas** para a janela: (i) **`f` nominal** (proposto: simples, determinístico, sem ruído); (ii) estimar $f$ de $\mathrm{d}\theta/\mathrm{d}t$ (descartada) por diferença com tratamento do enrolamento em $[-\pi,\pi)$ (adapta-se à rede, mas a derivada de $\theta$ amplifica ruído da PLL e quebra com saltos);
  (iii) **pino `f`** ligado à saída `f` (Hz) da PLL (adapta-se e usa o filtro da PLL, a custo de um pino e do atraso de um passo da PLL). A janela adaptativa exige uma memória circular dimensionada para o menor $f$ esperado. **Aprovado: (i) e (iii) já na 1ª versão**: nominal parametrizável e, com `extF`, pino `f`.
- Unidade: `f` em Hz; $\omega=2\pi f$ e $\theta$ em rad (a saída `w` da PLL é rad/s, `f` é Hz).

### 3.9 Limites de corrente e de potência aparente, e prioridade (domínio das potências)

**Limites.** $I_{max}$ (pico por fase; CA) e, **como parâmetro próprio**, `Slim` (VA; potência aparente máxima da fundamental, vazio = sem limite). Valem juntos: o limite efetivo é o menor.

**Por que limitar no domínio das potências.** Com $v_q\ne0$ (formulação geral), $P$ e $Q$ misturam $i_d$ e $i_q$:
$\;\begin{bmatrix}P\\Q\end{bmatrix}=\tfrac32\begin{bmatrix}v_d&v_q\\v_q&-v_d\end{bmatrix}\begin{bmatrix}i_d\\i_q\end{bmatrix}.$ As duas linhas da matriz são ortogonais e de mesma norma $|v|=\sqrt{v_d^2+v_q^2}$, então a transformação é uma **isometria
a menos do fator $\tfrac32|v|$**: $\sqrt{P^2+Q^2}=\tfrac32|v|\sqrt{i_d^2+i_q^2}$. O disco $|I|\le I_{max}$ (pico da corrente de fase, amplitude invariante) corresponde **exatamente** ao disco $S\le S_I$ do plano $(P,Q)$, com $S_I=\tfrac32|v|I_{max}$.
Mas **recortar $i_d$ e $i_q$ diretamente não é prioridade de $P$ ou de $Q$** quando $v_q\ne0$ (o recorte é nos eixos $d,q$, não nos eixos $P,Q$). Logo a saturação é feita em $(P,Q)$ e só depois se calculam as correntes.

**Potência aparente disponível** (com $V_{ef}=\max(|v|,V_z)$ para não anular em subtensão):

$$ S_{max}=\min\!\big(S_{lim},\,S_I\big),\qquad S_I^{(3\phi)}=\tfrac32\,V_{ef}\,I_{max},\qquad S_I^{(1\phi)}=\tfrac12\,\hat V_{ef}\,I_{max} $$

(monofásico: $S=\tfrac12\hat V\hat I$ com $\hat I=\sqrt{I_p^2+I_q^2}\le I_{max}$; conferido). Em formulação alinhada, $V_{ef}=\max(v_d,V_z)$.

**Prioridade P** (todas as formas; $P,Q$ são os valores solicitados, com a conversão de `pf` aplicada antes):

$$ P_{lim}=\operatorname{clip}(P,-S_{max},S_{max}),\quad Q_{max}=\sqrt{\max(0,S_{max}^2-P_{lim}^2)},\quad Q_{lim}=\operatorname{clip}(Q,-Q_{max},Q_{max}). $$

**Prioridade Q**: $\;Q_{lim}=\operatorname{clip}(Q,\pm S_{max})$, $P_{max}=\sqrt{\max(0,S_{max}^2-Q_{lim}^2)}$, $P_{lim}=\operatorname{clip}(P,\pm P_{max})$.

**Prioridade FP** (preserva o fator de potência e o sentido): se $S_{req}=\sqrt{P^2+Q^2}>S_{max}$, $(P_{lim},Q_{lim})=(P,Q)\,S_{max}/S_{req}$; senão, sem corte.

**`ponly`/`qonly`**: um só eixo; $P_{lim}=\operatorname{clip}(P,\pm S_{max})$ (e $Q=0$) ou $Q_{lim}=\operatorname{clip}(Q,\pm S_{max})$ (e $P=0$); a propriedade `priority` não se aplica. **`pf`**: $Q=\sigma_Q|P|\tan\varphi$ vem **antes** do recorte, e a
prioridade `P`/`Q`/`FP` age sobre o par resultante (com `P` ou `Q`, o $FP$ realizado muda; com `FP`, é preservado).

**Correntes após a saturação**, pela formulação escolhida:

- **Geral/exata** ($\mathbf{i}_{dq}=\tfrac{2}{3V_{ef}^2}\begin{bmatrix}v_d&v_q\\v_q&-v_d\end{bmatrix}\begin{bmatrix}P_{lim}\\Q_{lim}\end{bmatrix}$, com $V_{ef}^2=\max(v_d^2+v_q^2,V_z^2)$): garante $|I|\le I_{max}$, $P_{real}=P_{lim}$, $Q_{real}=Q_{lim}$ (para $|v|\ge V_z$).
- **Alinhada**: $i_d=2P_{lim}/(3v_{d,ef})$, $i_q=-2Q_{lim}/(3v_{d,ef})$. Como o fator comum é o mesmo, o recorte em $(P,Q)$ equivale a recortar $(i_d,i_q)$ no referencial do $\theta$ externo. **Significado da prioridade com erro de sincronismo $\delta$**: prioridade P é prioridade à corrente do **eixo d do referencial externo**; a
  potência ativa real é $P_{lim}-Q_{lim}\tan\delta$ (não $P_{lim}$). A prioridade só é «de $P$» quando $\delta=0$. Isso é **parte do modelo** e não um defeito: é o que um conversor seguidor de rede com PLL defasada faria.
- **Monofásico**: $I_p=2P_{lim}/\hat V_{ef}$, $I_q=2Q_{lim}/\hat V_{ef}$, e $\sqrt{I_p^2+I_q^2}\le I_{max}$; a prioridade é no referencial de $\theta$ (potência real $P_{lim}\cos\delta-Q_{lim}\sin\delta$).

**Continuidade e casos limite.** $P_{lim}$, $Q_{lim}$ são contínuos em $(P,Q)$ (a raiz com $\max(0,\cdot)$ é contínua; a inclinação de $Q_{max}$ é infinita só quando $|P_{lim}|=S_{max}$); a prioridade FP é radial e contínua. A inversão do sinal de $P$ ou $Q$ passa por zero sem salto
(simetria dos recortes). Em subtensão $S_{max}\propto V_{ef}\to0$ e as correntes ficam $\le I_{max}$; para $|v|<V_z$ a corrente cai linearmente com $|v|$ (mesma regularização do CC); com tensão nula as correntes são zero e **a direção não é definida**
(sem ângulo de tensão, como na carga CC). A saída `mode` registra `4` quando o limite de corrente ou de $S_{lim}$ governa (`lim`: 1 corrente, 2 potência aparente, em saída opcional; a decidir).

**Exemplo conferido** (trifásico, formulação geral, $V=311$ V com $\delta=0{,}3$ rad ⇒ $v_d=297{,}1$ V, $v_q=91{,}9$ V; $I_{max}=6$ A; $P=2500$ W, $Q=2000$ var): sem limite $|I|=6{,}86$ A; $S_{max}=2799$ VA.
**Prioridade P**: $P_{lim}=2500$ W, $Q_{lim}=1258{,}7$ var, $|I|=6{,}000$ A, e as potências reconstruídas pela equação direta são exatamente $2500$ e $1258{,}7$. **Recorte direto de $i_d$, $i_q$** (cortar $i_d$ e depois $i_q$ com a mesma regra): $|I|=6$ A, mas $P_{real}=2674$ W e
$Q_{real}=827$ var, ou seja, **sem prioridade** ($+174$ W e $-431$ var). Isto justifica a saturação no domínio das potências.

**Consistência exigida** (cobrada nos testes): quatro quadrantes; $v_q\ne0$; só $P$ ou só $Q$; $P$, $Q$ e $FP$ externos; inversão dinâmica; subtensão e tensão nula; limite de corrente por fase; continuidade nas fronteiras de saturação; $S_{lim}<S_I$ e $S_{lim}>S_I$.

### 3.10 Integração com o motor e com as transformadas

**Transformadas (sem duplicar).** Extrair `clarke`, `iclarke`, `parkAxes` e a rotação de Park (hoje inline em `clarkePark`) para um módulo compartilhado, por exemplo `assets/js/fastsim/transforms.js`
(sem dependência de blocos), exportando funções puras. `blocks.js` passa a importá-las; **nenhum comportamento muda**. O novo componente usa as mesmas funções. Teste de regressão: as saídas dos seis blocos
antes e depois da extração são **idênticas bit a bit** em um conjunto de entradas (todas as combinações de `scaling`, `zeroseq`, `refaxis`, `qaxis`). Pastas candidatas para o módulo (`assets/js/fastsim/` ou `assets/js/core/`) a
decidir na PR, conforme o uso por outros motores.

**Valor da corrente no passo (CP).** Três formas, de **O($dt$)** a mais estável:

| Forma | Como | Efeito |
|---|---|---|
| E. Explícita com o estado do início do passo | $i=f(v(x_k))$, com $v$ vindo de um estado (tensão de capacitor) | sem laço algébrico; erro $O(dt)$; sem atraso extra se $v$ é estado |
| I. Algébrica instantânea | quando $v$ depende de $i$ por caminho resistivo ($D\ne0$): $v=a+d\,i$ e $i=Pv/\ldots$ vira equação do 2º grau | exata no instante; sem atraso; **a verificar** se a rede expõe $D$ por elemento |
| T. Implícita no fim do passo | $v_{fim}=a+b\,i$ com $b$ de $B_d$ | amortece numericamente; **pode mascarar a instabilidade física** |

**Proposta:** E por padrão (e I quando houver laço resistivo); T apenas como opção documentada. Referência externa de $P$ ou $Q$ chega por sinal e **responde um passo depois**, como toda fonte controlada.

### 3.11 Estabilidade numérica e passo

Distinguir (detalhe e números na seção 3.5.3):

- **Limitações físicas**: resistência incremental negativa ($\operatorname{tr}J>0$, ou seja $R_s<LP/(CV^2)$), ausência de equilíbrio ($V_s^2<4R_sP$), colapso de tensão, equilíbrio $V_-$ (sela), CV que não regula por imposição da rede, potência
  indisponível com $v\to0$. Valem para qualquer método.
- **Limitações numéricas**: erro $O(dt)$ do valor mantido constante no passo; possível vibração entre modos; **falsa instabilidade** se $dt$ não resolve a dinâmica LC; **falsa estabilidade** (instabilidade física mascarada) com $dt$ grande (raio espectral $<1$ com $h=1$ ms, seção 3.5.3);
  mascaramento adicional por esquema implícito.

**Critério de passo proposto (a calibrar em teste, não afirmado):** $dt\le T_{res}/20$ com $T_{res}=2\pi\sqrt{LC}$ do filtro mais rápido que vê a carga; aviso em tempo de execução quando $dt>T_{res}/10$ (estimativa por rede, **a verificar** se é viável) e
estatística de trocas de modo. **Verificação**: para a rede linearizada, calcular $\rho(M(h))$ com $M=A_d(h)-\tfrac{P}{V^2}B_dC_v$ e comparar com o crescimento medido na simulação; reduzir $dt$ aproxima a classificação física (os limites de estabilidade **convergem**, não mudam).

### 3.12 Arquivos previstos (na implementação)

`assets/js/fastsim/transforms.js` (novo, extraído); `assets/js/editor/domains/fastsim.js` (tipos `cpl_dc`, `cpl_ac1`, `cpl_ac3` na categoria `machines`, `layout`, `when`); `assets/js/fastsim/devices.js` e `network.js` (elemento
e modos, **a verificar**); `assets/js/editor/domains/fastsim-view.js` e `arrow-symbols.js` (seta de sentido); `experiments/fast-sim/locales.json` (3 idiomas); ajuda por componente com as equações **extraídas do código**
([COMPONENT-HELP.md](COMPONENT-HELP.md)); exemplos: (i) fonte + LC + carga CP (casos 1 e 2 da seção 3.5.3), (ii) rede trifásica + PLL + carga/gerador em quatro quadrantes com saturação, (iii) bateria CC bidirecional com CV;
documentação na seção de componentes de [FAST-SIM.md](FAST-SIM.md).

### 3.13 Testes

- **Quatro quadrantes** (CA mono e tri), nas duas formulações do trifásico: $P$ e $Q$ medidos (IEEE 1459, categoria «Medidas elétricas») = referências, nos sinais da convenção passiva.
- **Inversão dinâmica**: $P_{in}$ e $Q_{in}$ externos que mudam de sinal; **passagem por zero** contínua, sem salto de corrente nem de modo espúrio.
- **Combinações de controle externo**: as quatro (P/Q constante ou externo); campo constante desativado quando a caixa está ligada; pinos criados e removidos mantendo os fios.
- **Formas de referência**: `pf` com $P$ e $FP$ constantes ou externos nas quatro combinações (medir $FP$, $P$, $Q$ e o sinal de $Q$ nos dois valores de `qdir`); $FP=1$ dá $Q=0$; $P\to0$ contínuo; inversão do sinal de $FP_{in}$; limite em $FP_{min}$;
  `ponly` mede $Q\approx0$ e `qonly` mede $P\approx0$; troca de `pqmode` mantém fios por papel e avisa quando perde `Q` ou `FP`.
- **Saturação**: prioridade P e prioridade Q (e FP em `pf`: ângulo da corrente preservado), com valores onde $\sqrt{I_d^2+I_q^2}>I_{max}$; conferir $I_d$, $I_q$ contra a fórmula; transição contínua.
- **Erro angular** $\delta$: mono $P\cos\delta-Q\sin\delta$ e tri $P-Q\tan\delta$ (alinhada) e exatidão na geral.
- **CC**: $V_s$, $R_s$, $P$: $v$ de regime é raiz de $v^2-V_sv+R_sP=0$ (ramo estável), sem solução quando $P>V_s^2/4R_s$ (colapso); polaridade negativa, tensão inicial zero, $V_z$ vs $I_{max}$, transição CP↔CC contínua.
- **CV**: tensão regulada em $V_{max}$ no fim do passo dentro de tolerância; saída para CP/CC por esgotamento de potência/corrente; modo bloqueado com rede impondo $v>V_{max}$; ausência de vibração; estatísticas de cache.
- **Estabilidade (analítica)**: casos da tabela da seção 3.5.3 (estáveis 1 e 2, instáveis 2, 3 e 4, sem equilíbrio 5) variando $R_s$, $L$, $C$ e $P$; os autovalores da Jacobiana são calculados no próprio teste e comparados com o crescimento ou decaimento do desvio na simulação (taxa $\operatorname{Re}\lambda$ dentro de tolerância);
  fronteiras $R_s=LP/(CV^2)$ (Hopf) e $V_s^2=4R_sP$ (dobra); equilíbrio $V_-$ é sela; **varredura de $dt$**: $\rho(M(h))$ previsto × simulado; a instabilidade física persiste ao refinar $dt$; documentar o $dt$ em que ocorre a falsa estabilidade.
- **Estabilidade com limites**: com $I_{max}$ ativo o mesmo circuito não diverge (CC estável, biestabilidade); região linear $|v|<V_z$ estável.
- **Partida do gerador** (seção 3.5.2): capacitor ideal descarregado, sem carga: $v(t)=I_{max}t/C$, $t_{tr}=CP_g/I_{max}^2$, $v=\sqrt{V_{trans}^2+2P_g(t-t_{tr})/C}$, $t_V$ e $v=V_{max}$; exemplo de 1 mF, 1000 W, 50 A, 48 V ($0{,}400$ ms, $1{,}352$ ms) e o caso $V_{trans}\ge V_{max}$ ($4{,}8$ ms com 10 A);
  conferência de energia; tensão inicial nula e negativa; $P=0$; `startup = soft` (não energiza); inversão carga↔gerador; sem oscilação entre modos nas fronteiras; rede impondo tensão.
- **Saturação no domínio das potências**: prioridades P, Q e FP com $v_q\ne0$ (exemplo da seção 3.9: $P_{real}=2500$, $Q_{real}=1258{,}7$, $|I|=6$ A), $P$ e $Q$ reconstruídos pela equação direta, **contra-exemplo do recorte direto em $i_d$, $i_q$**, $S_{lim}<S_I$ e $S_{lim}>S_I$, subtensão e tensão nula, quatro quadrantes, só $P$/só $Q$, $P$/$Q$/$FP$ externos, inversão dinâmica, continuidade nas fronteiras (varrendo $P$ e $Q$ através do disco), monofásico com $S_{max}=\hat VI_{max}/2$, formulação alinhada com $\delta\ne0$.
- **Frequência**: janela do estimador monofásico (`ampsrc = internal`) com $f$ nominal correta e com erro relativo de $\pm5\%$ (ondulação residual medida); **com `extF`**: rede com frequência desviada (ex.: 58 Hz, 62 Hz) e degrau de frequência, comparando a ondulação de $\hat V$ com a nominal; entrada fora da faixa cai para a reserva; pino `f` criado e removido mantendo os fios; $\theta$ continua obrigatório; aviso quando $dt$ não resolve o ciclo.
- **Gerador, tensão negativa e $V_{trans}\ge V_{max}$**: `vneg = block` (padrão) não conduz com $v<0$ e entra em CC ao cruzar zero; `vneg = cc` conduz; caso $V_{trans}\ge V_{max}$ simula, avisa e vai direto de CC para CV (tempo $C V_{max}/I_{max}$); igualdade só toca o CP na fronteira; $S_{lim}$ vazio não limita.
- **Amplitude monofásica**: três opções; partida, queda de tensão e salto de ângulo; atraso de meio ciclo da (a).
- **Regressão das transformadas** após a extração (bit a bit) e paridade i18n; navegador: seta do símbolo, pinos à esquerda, troca de tipo preserva fios.

### 3.14 Questões abertas do Item 3 (com recomendação padrão)

As decisões 1 a 14 da seção 3.2 estão aprovadas e **não** voltam aqui; abaixo ficam só as questões ainda sem resposta.

1. **Modo carga**: a tensão máxima deve ter algum efeito (por exemplo, desligar a carga acima de $V_{max}$)? **Recomendado: não**; $V_{max}$ vale só quando o componente entrega potência.
2. **`sink`** (CV pode absorver até $I_{max}$, como bateria bidirecional) em vez de bloquear? **Recomendado: opção desligada por padrão.**
3. **Limite de tensão no CA**: aplicar CV ou limitar a injeção quando a amplitude passa de $V_{max}$? **Recomendado: não na 1ª versão** (só corrente).
4. **Formulação trifásica padrão**: alinhada (padrão) ou geral? **Recomendado: alinhada, com `pqform = exact` opcional** (seção 3.7).
5. **Forma da corrente CP**: E (padrão) e I quando houver laço resistivo? **Recomendado: sim**; T apenas opcional.
6. **Partida da estimativa monofásica (a)**: corrente zero até a janela encher ou usar `Vnom` provisório? **Recomendado: corrente zero.**
7. **Pino opcional de habilitação** (por exemplo, ligar `locked` da PLL)? **Recomendado: fora da 1ª versão.**
8. **$R_{cv}$**: valor fixo derivado de $V_{max}/I_{max}$ ou parâmetro? **Recomendado: derivado, com campo avançado.**
9. **Sentido do reativo no modo `pf`**: seguir `qdir` (absorver/fornecer, **independente do sinal de $P$**) ou a convenção «atrasado/adiantado» da corrente em relação à tensão? **Recomendado: `qdir`**, por ser a mesma convenção do restante do componente.
10. **Prioridade padrão em `pf`**: `FP` (preserva o ângulo) ou `P`? **Recomendado: `FP`.** Em `pq` o padrão continua `P`.
11. **$FP_{min}$** (limite inferior do fator de potência externo ou constante): valor padrão $0{,}01$ e campo avançado? **Recomendado: sim.**
12. **Sinal negativo em $FP_{in}$** inverte o sentido configurado do reativo (como $Q_{in}$)? **Recomendado: sim.**
13. **Formas `ponly` e `qonly`** como valores de `pqmode` (recomendado) ou apenas como o caso $Q=0$ / $P=0$ das outras formas, com campos ocultos?
14. **`f` externa**: faixa de aceitação do pino (proposta $[f_{nom}/2,\,2f_{nom}]$) e se o campo nominal fica ativo como reserva (proposto) ou é desativado como em `P` e `Q`. **Recomendado: nominal ativo como reserva.**
15. **Avisos de configuração** além de $V_{trans}\ge V_{max}$ (por exemplo, $V_{min}>|P|/I_{max}$ e $S_{lim}<$ potência pedida): só aviso, nunca erro? **Recomendado: sim.**
16. **Saída `lim`** (qual limite governa: corrente ou potência aparente) além de `mode`? **Recomendado: sim, opcional.**

---

## Item 4 — Controlador C completo

### 4.1 Objetivo

O bloco `simple_c` («Simple C Function») recebe o **corpo** de uma função em C. O objetivo é um bloco de controlador em **C completo**: vários arquivos e funções, estruturas, vetores, parâmetros ajustáveis, estado
reiniciável, `double` e funções matemáticas, como num firmware de DSP/microcontrolador, compilado no navegador e executado a cada passo de amostragem.

### 4.2 Decisões aprovadas (Lucas, 21/12/2026)

- **ABI v2 compartilhada** entre este bloco e o caixa-preta (Item 6).
- **`double` como precisão padrão; `float` como opção.**
- **Reinicialização determinística.**
- **Limites de memória.**
- **Compatibilidade com o `simple_c` existente, que é preservado** (ABI v1 inalterada, modelos salvos abrem como hoje).
- **Tarefas rápida e lenta** no mesmo bloco.
- **Watchdog com supervisão externa ao Worker de execução** (seção 4.5).

### 4.3 Estado atual (lido na `main`)

- Compilador: WCC/XCC em WebAssembly, em Worker, com WASI em memória (`assets/js/c-compiler/`, [C-COMPILER.md](C-COMPILER.md)); vários `.c`/`.h`, `entryPoints`, `noMain`; timeout de 30 s só da **compilação**. Limitações
  declaradas: sysroot reduzido, **sem `sinf`/`sqrtf`**, sem depurador, sem limite de tempo/memória na **execução**; `wcc/1` imutável.
- `simple_c` (`simple-c.js`, `simple-c-build.js`, `BLOCKS.simple_c`): ABI `__eevl_inputs()`, `__eevl_outputs()`, `__eevl_step()`, `memory`, **sem imports**; 1 a 16 entradas/saídas **escalares em float32**; `cWasm` (base64) e
  `cStamp` no modelo; reiniciar recria a instância; `sampleTime = Ts`, saídas seguradas (ZOH) entre amostras.
- A execução do motor acontece no `sim-worker` (Worker de módulo); ele envia `progress` (no máximo um a cada 50 ms, sempre que o motor cede) e `chunk`/`log`, e aceita `pause`/`resume`; a página já usa `Worker.terminate()` com timeout
  (`app.js`, execução de scripts, 30 s). **Não há `SharedArrayBuffer`**: o projeto não o habilita (GitHub Pages não define COOP/COEP) e **descartou** o `coi-serviceworker` ([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md), seção sobre o gerador de pausa).

### 4.4 Escopo

1. **ABI v2** (`__eevl_abi()`): entradas/saídas `double` (ou `float` por opção), **vetores** como pinos de largura $N$, parâmetros ajustáveis (`__eevl_params()`) editáveis no inspetor sem recompilar, `__eevl_init()`,
   `__eevl_reset()` (reinício determinístico sem recriar a instância) e as tarefas. Documento: `docs/C-CONTROLLER-ABI.md` (consumido pelo Item 6).
2. **Duas tarefas**, como interrupções: `eevl_step_fast()` (período $T_{s1}$) e `eevl_step_slow()` ($T_{s2}$); agenda pelo relógio do motor (`schedule`/`hit`, eventos de relógio), com a mesma **ordem em instantes coincidentes** já
   documentada (a rápida e a lenta no mesmo instante: lenta primeiro ou rápida primeiro, a decidir; recomendado: **lenta primeiro**, como um escalonador por prioridade invertida em firmware simples).
3. **Vários arquivos**: editor com abas, cabeçalho `eevl.h` fornecido, erros do compilador com arquivo e linha.
4. **Matemática**: `sin`, `cos`, `sqrt`, `atan2`, `fabs`, `floor`, `fmod`, `exp`, `log`, `pow`, `fmin/fmax`. Sem libm no sysroot e sem alterar `wcc/1`: testar `__builtin_*` do WCC (**a verificar**) e, só se faltar,
   **libm mínima de licença permissiva injetada em `files`**, com inventário e licença por arquivo ([AGENTS.md](../AGENTS.md)); comparação com `assets/js/core/` com tolerâncias e referência independente.
5. **Segurança** (seção 4.5): sem imports, teto de memória, interrupção efetiva de laço infinito.
6. **Diagnóstico**: `eevl_log()` opcional por import fechado, **só em modo desenvolvimento** (nunca no caixa-preta), saída no console do FastSim; variáveis exportadas no workspace.
7. **Exemplos**: PI com anti-windup, PR, controle dq, MPPT, observador, comparados com blocos/EEVL Scripts.

**Fora do escopo:** depurador interativo, `malloc` irrestrito (arena fixa), threads, E/S de arquivos, C++/Rust no navegador.

### 4.5 Arquitetura do watchdog

**Problema.** Um laço infinito em Wasm **não pode ser interrompido por temporizador no próprio Worker que o executa**: o Worker não processa eventos enquanto roda, e o Wasm não tem pontos de interrupção.
O mecanismo precisa de um observador **fora** da thread que executa.

**Alternativas avaliadas.**

| Alternativa | Como | Custo por passo | Viabilidade | Resultado |
|---|---|---|---|---|
| A. **Supervisão por batimento pelo thread principal** (ou Worker supervisor) | o `sim-worker` já envia `progress`/`chunk`/`log` sempre que o motor cede entre fatias; o supervisor mantém um temporizador; se não chega mensagem em $T_{stall}$ (padrão 5 s, configurável), chama `worker.terminate()` | **zero** (nenhuma mensagem por passo) | funciona em hospedagem estática, sem COOP/COEP; `terminate()` interrompe até laço infinito de Wasm | **recomendada** |
| B. Executar o Wasm do controlador em sub-Worker com `SharedArrayBuffer` e `Atomics.wait` com tempo limite | o `sim-worker` espera a resposta e chama `terminate()` do filho | **alto**: ida e volta a cada passo (microssegundos a dezenas deles) → milhões de passos em minutos extras | exige `SharedArrayBuffer` (**indisponível**, ver 4.3) | **descartada** |
| C. Sub-Worker com troca de mensagens por passo | `postMessage` | **muito alto** (assíncrono: não cabe no laço síncrono do motor) | inviável | descartada |
| D. **Instrumentação com combustível** (contador decrementado em cabeça de laço e entrada de função, `trap` ao zerar) | passe sobre o `.wasm` (Binaryen já é usado em `tools/blackbox-wasm/`) | baixo a médio (a medir) | determinístico, **independente de relógio**, atribui o erro ao bloco; precisa carregar/instrumentar o módulo (Binaryen é grande) ou escrever passe próprio | **opção futura**, complementar a A |
| E. Orçamento de tempo medido sem interromper | `performance.now()` a cada $N$ chamadas | desprezível | só diagnostica, não interrompe | complementar (aviso) |

**Escolha: A (+ E de diagnóstico), D como evolução.** Detalhes:

- **Quem supervisiona.** Quem cria o `sim-worker` (hoje `app.js`) ganha um **supervisor de batimento** reaproveitável (`assets/js/workers/` junto ao `task-manager.js`, que já tem `timeoutMs`; **estender com batimento** em vez
  de criar outro gerenciador). Qualquer mensagem do Worker (`progress`, `chunk`, `log`) renova o prazo; `pause` suspende o prazo; execuções longas e normais não são afetadas porque o motor já cede e envia progresso.
- **Granularidade.** O prazo é de segundos, não de passos: um controlador lento mas finito (ex.: 50 ms/passo) **não** dispara; um laço infinito dispara em $T_{stall}$. O custo de uma falha é a simulação perdida, não o travamento da página.
- **Atribuição do erro.** Depois de `terminate()`, o supervisor informa o **último batimento** (tempo simulado e passo) e, por cálculo determinístico a partir do modelo (relógios e fases), **quais controladores estavam agendados no passo seguinte**. Sem
  `SharedArrayBuffer` não se lê o estado interno do Worker; a mensagem diz «provável laço infinito em um dos controladores agendados em $t$».
- **Reinício limpo.** Como `terminate()` descarta a instância, a próxima execução cria Worker e módulos novos (reinício determinístico).
- **Impacto de desempenho**: nenhum por passo; custo = um temporizador no thread principal e as mensagens de progresso que já existem. Medido em teste com $10^6$ a $10^7$ passos (comparar com e sem supervisor).
- **Limite de memória.** Validar no carregamento a seção de memória do `.wasm` (analisador pequeno do cabeçalho binário, sem executar): **rejeitar** módulo sem máximo declarado ou com máximo acima do limite
  (padrão 16 MiB, configurável); `memory.grow` respeita o máximo declarado pelo próprio Wasm. Pilha: estouro gera `RangeError` capturado e reportado com o bloco.
- **Traps** (divisão inteira por zero, `unreachable`, acesso fora da memória) são capturados por passo com `try/catch` do chamador e viram erro do bloco, sem derrubar a página.
- **Imports**: nenhum (exceto `eevl_log` em desenvolvimento); validado por `WebAssembly.Module.imports()` antes de instanciar.

### 4.6 Compatibilidade e arquivos

`simple_c` continua como está (ausência de `__eevl_abi` ⇒ ABI v1). O bloco novo é tipo próprio (proposta; questão aberta 1). `cStamp` passa a incluir versão da ABI e hash do conjunto de arquivos. Arquivos previstos:
`docs/C-CONTROLLER-ABI.md`; `assets/js/fastsim/c-controller.js` (instância, agenda, reset, traps); `simple-c-build.js` (vários arquivos, ABI); `assets/js/c-compiler/` (cabeçalho `eevl.h`, libm mínima
se necessária); `assets/js/workers/` (batimento); painel com abas em `experiments/fast-sim/`; ajuda, exemplos, testes.

### 4.7 Testes

- Contrato da ABI (exports, ponteiros alinhados, larguras), `double` versus `float`, vetores, parâmetros ajustáveis, `reset` reproduzindo a mesma saída, duas tarefas 1:4 e **ordem em instante coincidente**.
- **Watchdog**: `while(1)` interrompido em $\approx T_{stall}$ **sem** travar a página; mensagem com último batimento e controladores candidatos; execução normal longa sem falso positivo; pausa não dispara; custo
  por passo medido (sem diferença significativa).
- Memória: módulo sem máximo ou acima do limite é rejeitado; `memory.grow` além do máximo falha com erro legível; trap capturado.
- Libm mínima (se houver): comparação com `core/` e referência independente, erro máximo e mediana/p95 de tempo, casos extremos.
- Equivalência: PI em C versus bloco PI e versus script, até o arredondamento declarado; `simple_c` existente passa em toda a suíte atual sem mudança.
- Navegador: editor multiarquivo, erro mapeado para linha, salvar/abrir.

### 4.8 Questões abertas do Item 4

1. Tipo novo («Controlador C») ou nível do `simple_c`? **Recomendado: tipo novo**, `simple_c` intacto.
2. Libm: testar `__builtin_*` primeiro e só então injetar? **Recomendado: sim.**
3. $T_{stall}$ padrão de 5 s e configurável no diálogo da simulação? **Recomendado: sim.**
4. Na mesma data, tarefa lenta antes da rápida? **Recomendado: lenta primeiro.**
5. `eevl_log` em modo desenvolvimento? **Recomendado: sim, nunca no caixa-preta.**
6. Combustível (D) já na 1ª versão ou depois? **Recomendado: depois**, só se A mostrar-se insuficiente.

---

## Item 5 — DSP simulado (A/D, D/A, quantização, atraso, PWM digital)

### 5.1 Objetivo

Simular o que existe entre a planta e o controlador em um DSP/microcontrolador real: A/D e D/A de resolução finita, instante de amostragem, conversão, execução do controlador, atraso computacional, escrita
no registrador de PWM e atualização efetiva. O Item 4 passa a ter um «hardware» realista.

### 5.2 Decisões aprovadas (Lucas, 21/12/2026)

- **Manter ADC, DAC, atraso computacional e PWM digital.**
- Documentar a **sequência temporal** dos eventos (seção 5.4), tratando **eventos simultâneos** e **períodos que não são múltiplos inteiros de $dt$**.
- **Reutilizar** os mecanismos existentes de eventos, amostragem, quantização e PWM.
- **Testes analíticos** dos atrasos e da quantização, incluindo a influência na resposta dinâmica de sistemas em malha fechada.

### 5.3 O que já existe (lido na `main`; [FAST-SIM.md](FAST-SIM.md), «Tempo discreto e múltiplas taxas»)

- **Relógios e eventos.** Com *Eventos de fontes, PWM e relógios* ligado, $T_s$ e `offset` **podem ficar fora da grade de $dt$**: os instantes são $\text{offset}+nT_s$; o motor divide o passo nesses instantes
  (`stats.clockCuts`); relógios de 50 µs e 1 ms com $dt=13$ µs coincidem em 1 ms. Sem eventos, $T_s$ e `offset` devem ser múltiplos inteiros de $dt$ (`samples()` lança erro).
- **Ordem em instantes coincidentes**, por passo: (1) saídas de todos os blocos em ordem topológica; (2) registro; (3) `update` dos blocos que amostram naquele passo; (4) redes físicas. Determinística.
- **`quantizer`/`quantizer_s`** (`blocks.js`): $L=2^N$ níveis em `[inMin,inMax]`, saída `[outMin,outMax]` ou índice inteiro (`dtype: 'int'`); `quantizer_s` com $T_s>0$ amostra, quantiza e segura.
- **`zoh`** é o D/A explícito; o **`pwm`** é o D/A do controle digital e não emite aviso de ZOH implícito; `delay`/`delayn`, `sampler`, `compare` (com `switchingEvents` o cruzamento é localizado).
- **Exemplo** [DAB com controle digital](FAST-SIM.md): período de 20 µs, filtro de medição, PI, portadora dente de serra, `ZH1` segurando a defasagem; **precedente** do arranjo que o Item 5 generaliza.
- App **ADC: Amostragem e quantização**: fórmulas de referência (mid-tread, mid-rise, truncamento), sem jitter, DNL/INL nem ruído.

### 5.4 Sequência temporal (a documentar na ajuda e a testar)

Um período de controle $T_s$ (tarefa rápida); os instantes são **eventos de relógio** agendados pelo motor, não passos da grade:

| Evento | Instante | Efeito | Mecanismo existente |
|---|---|---|---|
| 1. **Disparo da amostragem** | $t_0=\text{offset}+nT_s$ (ou vale/pico da portadora) | congela o instante de captura | relógio com `offset`; disparo sincronizado à portadora usa a localização de cruzamento do `pwm`/`compare` (**a estender**) |
| 2. **Sample and hold** | $t_0$ | $x_s=x(t_0)$ mantido durante a conversão | `sampler`/`zoh` |
| 3. **Conversão A/D** | $t_0\to t_0+T_{conv}$ | quantização $x_q=Q(x_s)$ com $N$ bits, offset e ganho | `quantFn`; $T_{conv}$ é atraso (`delay` ou relógio) |
| 4. **Resultado disponível** | $t_1=t_0+T_{conv}$ | registrador do ADC atualizado (código inteiro) | saída do bloco ADC |
| 5. **Execução do controlador** | $t_1$ | calcula $u$ (Item 4); sem tempo simulado, a menos de $T_{comp}$ | `simple_c`/controlador C em seu relógio |
| 6. **Atraso computacional** | $t_1\to t_2=t_1+T_{comp}$ | $u$ só existe em $t_2$ | bloco de atraso (uma amostra ou segundos) |
| 7. **Escrita no registrador do PWM** | $t_2$ | valor vai para o registrador **sombra** | bloco PWM digital (novo, parte do Item 5) |
| 8. **Atualização efetiva do PWM** | próximo evento de recarga $t_3\ge t_2$: **pico**, **vale** ou imediato | o comparador usa o novo valor | recarga como evento da portadora |

Atraso total do dado ao efeito: $t_3-t_0=T_{conv}+T_{comp}+\text{espera até a recarga}$; típico em controle síncrono ao pico/vale: **$\tfrac32T_s$** quando a leitura ocorre no vale, o cálculo cabe em $T_s/2$ e a recarga é no vale seguinte.
O plano **mede** esse valor por teste (seção 5.7), não o assume.

**Eventos simultâneos.** Quando disparo, recarga e instantes de outros relógios coincidem, vale a ordem já documentada (saídas → registro → `update` → rede). Em particular, a **recarga em $t_3$ lê o registrador escrito em $t_2\le t_3$**; se $t_2=t_3$,
o valor novo **é** usado (escrita precede recarga no mesmo instante: regra a fixar e testar, com a regra oposta como opção `latch`). O controlador executa **depois** do ADC no mesmo instante ($T_{conv}=0$).

**Períodos não múltiplos de $dt$.** Com eventos ligados, disparo, conversão e recarga caem em instantes **exatos** (corte do passo, `clockCuts`), e o PWM usa `eventQuant` para o cruzamento; sem eventos, o plano **impõe** a regra
do motor (múltiplos inteiros de $dt$) e a ajuda avisa que o disparo cai na grade (erro até $dt$). Períodos incomensuráveis (ex.: 50 µs e 13 µs) produzem cortes frequentes: documentar o custo (`clockCuts`) e recomendar $dt$ = mdc dos períodos.

### 5.5 Blocos propostos

| Bloco | Modelo | Reuso | Parâmetros principais |
|---|---|---|---|
| **ADC** | S&H no disparo, atraso $T_{conv}$, quantização, saturação, saída em código e/ou unidade física | `quantFn`, relógio, `zoh` | `N`, faixa, modo (mid-tread/mid-rise/truncar), `Ts` ou disparo externo `trig`, `Tconv`, offset, erro de ganho; ruído com semente (depois) |
| **DAC** | recebe valor na escrita, quantiza e segura | `quantFn`, `zoh` | `N`, faixa, `Tsettle` |
| **Atraso de cálculo** | aplica o valor $T_{comp}$ depois | `delay` | em amostras ou segundos |
| **PWM digital** | contador, portadora, registrador sombra, recarga (pico/vale/imediata), tempo morto | `pwm`, `deadtime`, `compare` | `fclk`, `fpwm`, modo, recarga, resolução do contador |
| **Cena DSP** | submodelo que agrupa ADCs + controlador + PWM | netlist generalizada | exemplo pronto |

Reuso antes de criar: a quantização é a do `quantizer` (mesma função, sem segunda implementação divergente); a agenda é a dos relógios existentes; a localização do cruzamento é a do PWM. A extensão **nova** mínima é o disparo do ADC sincronizado à portadora e a recarga com
registrador sombra.

### 5.6 Arquivos previstos

`assets/js/fastsim/blocks.js` (ou `blocks-dsp.js` se o arquivo crescer demais; verificar o tamanho antes) para ADC, DAC, atraso, PWM digital; descritores em `domains/fastsim.js` (categoria `discrete`); rótulos nos 3
idiomas; ajuda com o diagrama de tempo da seção 5.4; exemplo «buck com controle digital: efeito de $N$ e do atraso»; submodelo `dsp-scene`.

### 5.7 Testes

- **Quantização**: erro $\le\Delta/2$ (mid-tread) e $<\Delta$ (truncar) dentro da faixa; saturação; códigos nos extremos; **equivalência com o app ADC** para as três regras; SQNR de uma senoide em plena escala $\approx 6{,}02N+1{,}76$ dB com tolerância estatística declarada.
- **Atraso, analítico**: resposta a degrau de um bloco com $T_{conv}$, $T_{comp}$ e recarga no pico/vale tem o deslocamento previsto ($t_3-t_0$), **exato em instantes de relógio** (com eventos) e a $\pm dt$ (sem eventos); caso de $T_s$ **não múltiplo** de $dt$ com eventos;
  eventos simultâneos (escrita e recarga no mesmo instante) segundo a regra fixada.
- **Malha fechada**: laço de corrente simples ($L$, controlador $I$ ou PI discreto): com atraso puro $T_d$, a margem de fase cai $\omega_c T_d$ rad e a sobre-elevação/estabilidade conferem com a previsão $e^{-sT_d}$ (e a de ZOH $e^{-sT_s/2}$);
  efeito de $N$ (ciclo-limite por quantização) comparado com a estimativa $\Delta/2$.
- **Determinismo**: mesma semente, mesma saída; contagem de `clockCuts` esperada.
- Navegador: parâmetros, i18n, celular.

### 5.8 Questões abertas do Item 5

1. **Escopo da 1ª PR**: ADC + DAC + atraso, deixando PWM digital e cena DSP para depois? **Recomendado: sim.**
2. Erros do ADC na 1ª versão: quantização, atraso, offset e ganho; ruído e INL depois? **Recomendado: sim.**
3. Regra para escrita e recarga no mesmo instante: **escrita antes da recarga** (padrão) com opção `latch`? **Recomendado: sim.**
4. Um canal por bloco ADC (sem multiplexação sequencial)? **Recomendado: sim.**
5. Ponto fixo nativo no motor ou só no C do usuário? **Recomendado: só no C do usuário.**
6. Cena DSP como submodelo de exemplo (e não bloco da paleta)? **Recomendado: sim.**

---

## Item 6 — Controlador caixa-preta (Wasm)

### 6.1 Objetivo e situação

Permitir que o autor (ou, no futuro, um fabricante) forneça um controlador **compilado**, sem o código-fonte C, simulado no FastSim sem expor o algoritmo de forma casual. A avaliação completa está em
`planos/plano-bloco-wasm-caixa-preta.md` (pasta de planos do projeto, 18/12/2026); este item a resume e a liga aos Itens 4 e 5.

### 6.2 Decisões aprovadas (Lucas, 21/12/2026)

- **ABI v2 compartilhada** com o Item 4; **`double` por padrão, `float` como opção**; **reinicialização determinística**; **limites de memória**; **`simple_c` preservado**; **tarefas rápida e lenta**.
- **Watchdog por supervisão externa ao Worker** (a arquitetura da seção 4.5 vale integralmente aqui).
- Decisão anterior do autor: **Wasm ofuscado**, ferramenta de compilação/ofuscação **separada** do FastSim; etapa 1 entregue (PR #461, `tools/blackbox-wasm/`).

### 6.3 O que já existe

- Compilador C → Wasm (WCC), bloco `simple_c` com ABI v1; o caixa-preta é uma **variante pequena**: o `cWasm` vem pronto, sem `cSource`.
- `tools/blackbox-wasm/` (Binaryen, Apache-2.0: remove nomes, código morto, reordena funções e locais; `--level strip`) e `createHardener` ([C-COMPILER.md](C-COMPILER.md), seção do endurecimento); testes de equivalência entre módulo cru e ofuscado.
- Conclusões do plano de avaliação a manter: proteção **parcial** (Wasm é desmontável; protege contra cópia casual e contra ver o C, **não** contra engenharia reversa determinada); sem chave guardada no cliente (EEVL estático, sem backend);
  assinatura dá integridade e origem, não confidencialidade; **perda de auditabilidade** (rotular «caixa-preta, não auditável»); o `.wasm` viaja no modelo salvo em base64; código de terceiros exige limites de tempo e de memória.

### 6.4 Etapas restantes

1. **Contrato** (`docs/BLACKBOX-WASM.md`): regras de módulo externo (sem imports, sem `start`, memória com máximo, duas tarefas), cabeçalho `controller_iface.h` para fornecedores; a ABI v2 vem do Item 4.
2. **Importar** `.wasm` ou pacote `.eevlblock` (Wasm + metadados: portas, nomes, $T_s$, versão da ABI, hash); validação estrutural; exibir **SHA-256** e tamanho; `cSource` ausente do arquivo salvo.
3. **Segurança de execução**: o supervisor por batimento e a validação de memória e imports da **seção 4.5**, reaproveitados sem código novo próprio deste item.
4. **Assinatura** (se houver terceiros): Ed25519 via WebCrypto e lista de chaves confiáveis.
5. **Ofuscação adicional** (achatamento de fluxo, predicados opacos, constantes): na ferramenta separada.
6. Ajuda e exemplo didático (pt-BR/en/es) com módulo de teste pequeno.

### 6.5 Testes

- Módulo mínimo importado reproduz o `simple_c`/controlador C equivalente; módulo com imports, com `start`, sem exports ou memória sem máximo **rejeitado** com mensagem; `while(1)` encerrado pelo supervisor; hash exibido igual ao SHA-256 do arquivo.
- Equivalência cru versus ofuscado (já coberta pela PR #461): manter como regressão; modelo salvo sem `cSource`; rótulo e aviso nos três idiomas.

### 6.6 Questões abertas do Item 6

1. Quem produz o Wasm: só o autor na 1ª versão (assinatura depois)? **Recomendado: sim.**
2. O módulo viaja **dentro do modelo** ou em `.eevlblock` separado? **Recomendado: dentro do modelo**, com rótulo e hash visíveis.
3. Ofuscação além de `strip`: no build do fornecedor, não no EEVL? **Recomendado: sim.**
4. Aceitar o rótulo «caixa-preta, não auditável» na ajuda e no arquivo? **Recomendado: sim.**

---

<!-- Próximos itens: acrescentar abaixo, como "## Item 2 — …", e uma linha na tabela do início. -->
