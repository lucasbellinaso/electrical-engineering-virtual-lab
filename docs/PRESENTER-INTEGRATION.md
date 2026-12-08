# Integrar apresentação e anotações

Implementação compartilhada em `assets/js/presenter/` e `assets/js/annotations/`.
Contratos e limites: [API.md](API.md#apresentador-assetsjspresenter).
Consumidores reais: EEVL Scripts e a página de integração do SISO.

## Adaptador mínimo

Inclua `assets/css/presenter/host.css` e um botão com nome acessível. No módulo do
aplicativo, use caminhos relativos adequados à sua pasta:

```js
import { createMirrorCapture } from './assets/js/presenter/mirror.js';
import { createPresenterController } from './assets/js/presenter/controller.js';

const capture = createMirrorCapture({
  source: window,
  exclude: element => !!element?.closest('#presenter-preview'),
});
const presenter = createPresenterController({
  button: document.querySelector('#presenter'),
  getContent: () => ({
    mirror: capture.capture(),
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    options: { layout: 'mirror', showConsole: false, fontSize: 22 },
  }),
  onDestroy: () => capture.destroy(),
});
```

O botão abre a projeção e a tela de anotações por gesto explícito. O controlador
possui `open`, `close`, `preview`, `closeAnnotations`, `refresh`, `snapshot` e
`destroy`. Encerrar uma vista não apaga o desenho da sessão. Recarregar o professor
cria outra sessão; somente preferências de ferramentas usam sessionStorage.

O estado mínimo tem exatamente `mirror`, `lang`, `theme`, `options`, `annotations`,
`annotationContext`, `pointer` e `toolPrefs`. O controlador acrescenta os quatro
últimos campos. Não acrescente estado interno sem fornecer validadores nos dois
lados e uma página de apresentação compatível. O EEVL Scripts conserva seus validadores
e campos de documento, figura e console por esse mecanismo.

## Responsabilidades

- O adaptador captura conteúdo e define sua revisão. Na captura de um iframe da
  mesma origem, recrie a captura após `load`; mantenha uma revisão crescente entre
  recargas. O SISO demonstra esse caso sem mudar seu arquivo de execução.
- O espelho comum transfere DOM passivo validado, estilos locais e campos visíveis.
  Não copia listeners, scripts, Workers, handles ou execução. Canvas, WebGL e
  iframes aninhados não são espelhados. Senhas e conteúdo sensível devem ser
  excluídos pelo consumidor antes da captura.
- `getContentSignature(state)` deve incluir revisões extras quando o consumidor
  transmite outros campos. O padrão acompanha revisão/cursor do espelho, idioma,
  tema, opções e anotações. Atualizações são consultadas a cada 150 ms enquanto há
  conexão; isso não garante latência.
- `onHover(point)` recebe pixels no viewport da captura ou null. O auxiliar
  `hoverPlotlyAt(Plotly, plots, point)` consulta somente o Plotly já carregado no
  professor. Não executa cálculos do aplicativo na projeção.
- Comandos da prévia usam evento síncrono de mesma origem, com sessão e janela
  verificadas. Só abrem/fecham projeção e anotações. O isolamento por sessão não
  constitui fronteira de segurança contra código da mesma origem.
- Declare somente idiomas revisados do aplicativo. Controles comuns possuem
  pt-BR/en/es; não traduzem automaticamente o conteúdo capturado.

## Recursos e verificação

As páginas estáticas comuns são `assets/presenter/view.html` e `mirror.html`.
Não dependem do EEVL Scripts. Mantenha CSP sem unsafe-eval e caminhos relativos; atualize
VERSION e regenere `data/offline-manifest.json` pelo gerador do repositório.
Os recursos são preparados sob demanda, sem precache de todos os aplicativos.

Execute `npm.cmd test` no Windows e `node scripts/check-presenter-browser.mjs`.
O segundo consumidor tem checagem separada:
`node scripts/check-presenter-browser.mjs --only-siso`, incluindo hospedagem em
subpasta, desenho por ponteiro real, desfazer, recarga, tema/idioma e reabertura
offline com o servidor HTTP indisponível. Os testes usam perfil temporário.
O autor relatou aprovação manual em Edge/Firefox, dois monitores e ferramentas
em 03/12/2026; ver [estado](SCRIPT-STUDIO-STATUS.md). Safari, leitor de tela e
caneta/toque físicos não estão cobertos por esse relato.
