# Integrar apresentação e anotações

Implementação compartilhada em `assets/js/presenter/` e `assets/js/annotations/`.
Contratos e limites: [API.md](API.md#apresentador-assetsjspresenter).
Consumidores reais: EEVL Scripts, SISO, FastSim e Lecture.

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
  Não copia listeners, scripts, Workers, handles ou execução. Um canvas vai como
  imagem PNG dos seus pixels, no tamanho que tem na página, comparada no máximo a cada
  400 ms (desenhar não muda o DOM); canvas acima de 3 megapixels é reduzido, e as
  imagens de uma captura ficam abaixo de 8 milhões de caracteres, e as de um mesmo
  iframe abaixo de 3 milhões; a imagem que não cabe guarda só o lugar do canvas, sem
  tirar o resto do aplicativo da cópia. Um canvas WebGL sem
  `preserveDrawingBuffer` sai vazio quando lido fora do quadro que o desenhou: só para
  esse canvas (imagem igual à de um canvas vazio do mesmo tamanho), e só enquanto a
  captura existe, um `captureStream()` entrega os quadros que o navegador compõe (até 8
  canvas). O fluxo de um canvas que sai da cópia é liberado na cópia seguinte, e todos
  os fluxos param quando nenhuma janela de projeção ou de anotações está aberta
  (`capture.pause()`); voltam ao reabrir. Sem janela conectada, o gerenciador também não pede o estado (nem num `refresh(true)` disparado por blur, visibilidade ou ponteiro), e o `snapshot()` de diagnóstico do controlador pausa de novo depois de ler. O aplicativo não muda e nada roda fora do modo
  do apresentador. O Plotly (`scattergl`, 3D) já cria seus canvas WebGL com
  `preserveDrawingBuffer`. Um canvas com pixels de outra origem guarda só o lugar. Um
  iframe da mesma origem vira um bloco do seu tamanho com a página
  dele num shadow root (`mirror-frame-css.js`): `html` e `body` do quadro passam a
  elementos com classes próprias, unidades de viewport valem para o tamanho do quadro
  e as media queries são decididas pela janela do quadro no momento da captura. Um
  iframe de outra origem, com sandbox sem a origem, ou grande demais mesmo sem as
  imagens (mais de 4 milhões de caracteres) guarda só o lugar. Os quadros que saem da
  página ou são recarregados deixam de ser observados na cópia seguinte. Senhas e conteúdo sensível devem ser
  excluídos pelo consumidor antes da captura, também dentro dos quadros.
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

## Slides: o Lecture

O Lecture ([`experiments/lecture-l2/presenter.js`](../experiments/lecture-l2/presenter.js)) mostra como um consumidor
acrescenta campos e ações sem outra infraestrutura:

- Enquanto a aula é editada, o espelho é o editor, como nos outros aplicativos. Apresentada, o espelho é a janela do
  quadro da apresentação (iframe da mesma origem), sem a barra de navegação do professor. Ao trocar de janela, a captura é
  refeita e a revisão continua crescendo.
- `getAnnotationContext()` devolve `slide:<id>` durante a apresentação: cada slide tem sua transparência, que volta ao
  retornar ao slide. Fechar a aba do professor encerra todas, como antes.
- O estado ganha `slides` (posição, total, títulos, notas e uma foto passiva do próximo slide feita com
  `snapshotElement` sobre a miniatura do editor), validado em `presenter-core.js` antes do estado comum.
- A página própria (`presenter.html`, `presenter-view.js`) usa `createPresenterView` com `onState` e mostra, só na Tela de
  anotações, o próximo slide, Voltar/Avançar e as notas. As setas e Page Up/Page Down das duas janelas pedem
  `{type:'lecture',command}`; o professor valida e clica nos mesmos botões do motor de apresentação.
- A Tela de anotações também mostra o tempo de aula, desde que o professor começou a apresentar (`slides.startedAt`, mesmo com as janelas do apresentador fechadas), com Pausar e Zerar, e a hora.
  Tela preta e Tela branca, os botões ou as teclas B/`.` e W/`,` das duas janelas, pedem `black`/`white`; o professor usa
  as mesmas teclas do motor de apresentação, `slides.screen` diz a cor, a projeção desenha a tela por cima de tudo e a
  Tela de anotações continua mostrando o slide (o `.lecture-blank` do motor fica fora do espelho). Repetir a tecla, avançar
  ou voltar mostra o slide de novo, sem trocá-lo. Ir para um slide pelo número (campo da Tela de anotações, ou o número e
  Enter nas duas janelas) pede `{type:'lecture',command:'go',position}`, com a posição que a Tela de anotações mostra ("Slide 3 de 5"), contada entre os slides apresentados; os ocultos ficam de fora. Na Tela de anotações, B também escolhe a
  ferramenta caixa quando a área de desenho tem o foco; ali `.` dá a tela preta.
- A apresentação também é um diálogo modal: depois de abri-la, `raise()` devolve a Tela de anotações para cima. Um botão
  na barra da apresentação reabre o modo do apresentador.
- Aplicativos incorporados nos slides aparecem na projeção pelo espelho dos iframes e dos canvas (acima). Na apresentação
  do editor, mesmo os marcados para ir dentro do arquivo carregam do site, da mesma origem; o quadro isolado, sem origem,
  só existe na página do aluno, onde não há modo do apresentador.

## Recursos e verificação

As páginas estáticas comuns são `assets/presenter/view.html` e `mirror.html`.
Não dependem do EEVL Scripts. Mantenha CSP sem unsafe-eval e caminhos relativos; atualize
VERSION e regenere `data/offline-manifest.json` pelo gerador do repositório.
Os recursos são preparados sob demanda, sem precache de todos os aplicativos.

Execute `npm.cmd test` no Windows e `node scripts/check-presenter-browser.mjs`.
O Lecture tem `node scripts/check-lecture-presenter-browser.mjs`. O segundo consumidor tem checagem separada:
`node scripts/check-presenter-browser.mjs --only-siso`, incluindo hospedagem em
subpasta, desenho por ponteiro real, desfazer, recarga, tema/idioma e reabertura
offline com o servidor HTTP indisponível. Os testes usam perfil temporário.
O autor relatou aprovação manual em Edge/Firefox, dois monitores e ferramentas
em 03/12/2026; ver [estado](SCRIPT-STUDIO-STATUS.md). Safari, leitor de tela e
caneta/toque físicos não estão cobertos por esse relato.
