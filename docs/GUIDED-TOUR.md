# Tutorial guiado (motor compartilhado)

Estado: **implementado o motor** (PR 1 do Item 1 de [FASTSIM-PLANO-MELHORIAS.md](FASTSIM-PLANO-MELHORIAS.md)). O roteiro do FastSim, o celular e as traduções en/es ainda não existem; vêm nas PRs seguintes. Nenhum aplicativo usa o motor ainda.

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
- `doIt`: ativa o botão «Fazer por mim».

## Comportamento

- O halo é `aria-hidden` e `pointer-events: none`; o popover é `role="dialog"` não modal, sem prender o foco. Teclado: Esc pausa; ← → navegam quando o foco está no popover (decisão sobre `Alt+←/→`: não usado, para não colidir com abas ARIA).
- Celular: o adaptador informa `isPhone()`; o popover vira folha inferior (`insets().bottom` para a barra de abas) e o passo usa `phone.view`/`phone.target`/`tour.<id>.phone`. Atravessar o ponto de corte durante o tutorial refaz o passo atual.
- Andamento (`store` + `storageKey`): `{version, status: new|seen|skipped|done|paused, step, path, at}`. Cada passo mostrado grava `paused` com o passo atual, de modo que recarregar a página no meio permite continuar. Versão do roteiro mais nova que a gravada nunca retoma passos antigos.
- Segurança: texto por nós DOM; matemática por `renderMath` injetado (KaTeX com `trust: false` no aplicativo); sem `eval`/`Function`; estilos por CSSOM (compatível com `style-src 'self'`).

## Testes

`tests/guided-tour-core.test.mjs`, `tests/guided-tour-text.test.mjs` e `node scripts/check-guided-tour-browser.mjs` (Chrome real, desktop e celular; `--shots=<pasta>` salva capturas).
