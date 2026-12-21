# Tutorial guiado (motor compartilhado)

Estado: **motor implementado** (PR 1) e **roteiro do FastSim no desktop implementado** (PR 2), ambos do Item 1 de [FASTSIM-PLANO-MELHORIAS.md](FASTSIM-PLANO-MELHORIAS.md). O **celular** também está implementado (PR 3). As traduções **en e es** também estão implementadas (PR 4): rascunho feito por IA (Claude Haiku), com a conferência automática de variáveis e equações idênticas; **a revisão do autor ainda é necessária** antes de declará-las revisadas (ver [I18N.md](I18N.md)).

O motor destaca uma parte da tela real (halo) e a explica num popover. Ele é de propósito geral: recebe **passos** e um **adaptador** do aplicativo e não importa nenhum aplicativo.

| Arquivo | Papel |
|---|---|
| `assets/js/ui/guided-tour-core.js` | Funções puras: `placePopover`, `unionRect`, `resolveStepIndex`, `validateSteps`, registro de andamento (`parseRecord`, `reduceRecord`, `inviteKind`), `parseTourLocation` |
| `assets/js/ui/guided-tour-text.js` | *Tokenizer* seguro de `$..$` (matemática), `` `..` `` (código) e `{ui:chave}` (rótulo do app) → nós DOM; nunca `innerHTML` |
| `assets/js/ui/guided-tour.js` | `createTour({steps, adapter, tr, renderMath, store, storageKey, version, onClose})` |
| `assets/css/guided-tour.css` | Estilo (tokens do tema, `forced-colors`, `prefers-reduced-motion`, folha do celular) |
| `tests/browser/guided-tour-demo.html` | Página de demonstração usada pela verificação em navegador |

## Passo

`{id, view?, target?, advanceOn?, requires?, before?(ctx), doIt?(ctx), prefer?, learnMore?, phone?: {view?, target?}}`

- `id`: minúsculas, dígitos e hífen; estável (usado na retomada).
- `target`: seletor CSS, lista de seletores (o halo envolve a união) ou `(ctx) => Element | DOMRect | null | array`. Sem `target`, o passo é centralizado, sem halo. Alvo ausente ou oculto após `waitMs` (1,5 s): passo centralizado, sem halo, com aviso, e o registro vai a `log`.
- Textos vêm de `tr`: `tour.<id>.title`, `tour.<id>.text` e, opcionalmente, `tour.<id>.phone`. O texto da interface do próprio motor usa `gt.*` (padrão em inglês em `ENGINE_LABELS`).
- `advanceOn`: `'click'` (no alvo) ou um evento do adaptador (`adapter.events.subscribe(nome, cb) → cancelar`). O avanço é sempre opcional: «Próximo» existe em todo passo; o evento só mostra «Feito ✓».
- `doIt`: ativa o botão «Fazer por mim». Se devolver `false` (tempo esgotado, erro), o passo **não** é marcado como feito e aparece o aviso `gt.failed`; qualquer outro retorno conta como sucesso.
- `extra({doc, ctx, t, next, close})`: devolve um nó DOM com controles próprios do passo (escolha de caminho, links finais).
- Adaptador: `mountPoint()` devolve o elemento que hospeda o overlay (um `<dialog>` modal aberto torna inerte tudo fora dele, inclusive o popover; o motor muda o overlay para dentro dele).

## Comportamento

- O halo é `aria-hidden` e `pointer-events: none`; o popover é `role="dialog"` não modal, sem prender o foco. Teclado: Esc pausa; ← → navegam quando o foco está no popover (decisão sobre `Alt+←/→`: não usado, para não colidir com abas ARIA).
- Celular (`max-width: 900px`): a folha vai para o topo (`side: 'sheet-top'`) quando cobriria o alvo e o topo não o cobre; o adaptador troca a vista (`mobile.showPanel`) e o passo pode ter `phone.target` e o texto `tour.<id>.phone`. Os passos do menu ⋯ abrem o menu e destacam o item. O adaptador informa `isPhone()`; o popover vira folha inferior (`insets().bottom` para a barra de abas) e o passo usa `phone.view`/`phone.target`/`tour.<id>.phone`. Atravessar o ponto de corte durante o tutorial refaz o passo atual.
- Andamento (`store` + `storageKey`): `{version, status: new|seen|skipped|done|paused, step, path, at}`. Cada passo mostrado grava `paused` com o passo atual, de modo que recarregar a página no meio permite continuar. Versão do roteiro mais nova que a gravada nunca retoma passos antigos. O caminho gravado é o de `adapter.path` quando o adaptador o expõe (o aplicativo pode trocá-lo depois de abrir), senão o recebido em `start`.
- Segurança: texto por nós DOM; matemática por `renderMath` injetado (KaTeX com `trust: false` no aplicativo); sem `eval`/`Function`; estilos por CSSOM (compatível com `style-src 'self'`).

## Testes

`tests/guided-tour-core.test.mjs`, `tests/guided-tour-text.test.mjs` e `node scripts/check-guided-tour-browser.mjs` (Chrome real, desktop e celular; `--shots=<pasta>` salva capturas).

## FastSim: «Comece por aqui»

Arquivos em `experiments/fast-sim/tour/`: `steps.js` (20 passos: ids, alvos, ações), `adapter.js` (único ponto que conhece o FastSim), `launcher.js` (carregado sob demanda), `tour-locales.json` (textos pt-BR, en e es), `tour-rc.evlm` e `tour-rc-build.evlm` (modelo RC com degrau; a variante «montar» sai sem o fio R1–C1 e sem a sonda). `app.js` só tem o convite (faixa não modal, item «Comece por aqui» no menu ⋯, `?tour=1` / `#tour` / `#tour=<passo>`) e eventos `fastsim:tour-event` (`sim:finished`, `script:ran`, `figure:created`, `run:saved`, `probe:added`, `tab:changed`).

- O tutorial abre numa **aba própria** («Tutorial»); mudar de aba ou fechá-la pausa o tutorial. Nada do trabalho do usuário é tocado.
- Os dois caminhos do convite são escolhidos no primeiro passo: «Montar comigo» (o modelo vem sem o fio e a sonda; «Fazer por mim» os cria, numa única operação de desfazer) e «Só ver a tela» (modelo completo).
- Se o estudante pular a montagem, o adaptador completa o circuito antes de simular e avisa numa linha.
- Verificação: `tests/fastsim-tour.test.mjs` (passos, alvos no `index.html`, textos e chaves, modelo RC contra 5(1 − e^(−t/RC))) e `node scripts/check-fastsim-tour-browser.mjs` (Chrome real, percorre os 20 passos e as ações).
