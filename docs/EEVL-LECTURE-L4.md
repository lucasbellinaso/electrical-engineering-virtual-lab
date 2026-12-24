# EEVL Lecture — texto, equações, formas e SVG (L4)

O texto de cada objeto é editado no inspetor em Markdown, com botões de formatação. O arquivo continua guardando HTML semântico e LaTeX, conforme a [convenção nativa](EEVL-LECTURE-FORMAT.md). O Markdown existe apenas no campo de edição.

## Marcas

| No campo | No arquivo |
| --- | --- |
| `**texto**`, `*texto*` | `strong`, `em` |
| `++texto++`, `~~texto~~` | `u`, `s` |
| `` `código` `` | `code` |
| `$x$`, `$$x$$` | `code` com `data-math="inline"` ou `"display"`, que fica centralizado em linha própria |
| `[texto](https://endereço)`, `[texto](#id)` | `a` |
| `[@eq-1]`, `$$x$$ {#eq-1}` | [Referência e equação numerada](EEVL-LECTURE-NUMBERING.md) |
| `~texto~`, `^texto^` | `sub`, `sup` |
| `[texto]{font=georgia size=28}` | `span` com `data-font`, `data-size` ou os dois, nessa ordem |
| `[texto]{color=red highlight=yellow}` | `data-color` e `data-highlight`, depois de fonte e tamanho |
| ` {align=center}` no fim da linha | `data-align` do parágrafo ou item |
| Nova linha | Outro bloco da caixa: `p` ou item da lista. Em célula, legenda ou rótulo, `br` |
| `- texto`, `1. texto` | Item de `ul` ou `ol`; o recuo de dois espaços define o nível |
| `### texto` | `h3` |
| `\` no fim da linha | `br` dentro do mesmo parágrafo ou item |

Uma barra invertida antes de um sinal mostra o próprio sinal. Entre duas marcas que seriam lidas como outra, o editor escreve `\|`, que não aparece no texto: `*\|**a** b*`. Valores como `R$ 5 e R$ 10` continuam sendo texto. Antes de um marcador, a barra também vale: `\- 5` é um parágrafo que começa com hífen. O Tipo de texto muda todas as linhas da caixa; os botões de lista, só as linhas do cursor ou da seleção.

A conversão ([marcas](../assets/js/lecture/text.js), [blocos](../assets/js/lecture/text-box.js)) só é usada quando preserva a marcação do objeto. Nos demais casos, o editor mostra um campo para cada trecho de texto.

## Segurança

O campo aceita apenas as marcas acima. HTML digitado aparece como texto. Links aceitam HTTP, HTTPS e `#id` da aula. A equação usa o KaTeX local com `trust: false`.

## Equações

O [módulo de equações](../assets/js/lecture/math.js) usa o KaTeX e os contornos de `latex-svg.js`, já presentes no EEVL. O resultado é um SVG com a cor do texto e tamanho relativo à fonte.

Ao salvar, os desenhos vão para um `<template data-eevl-lecture-math>` depois do `main`, sem repetição. O arquivo do aluno não carrega o KaTeX nem suas fontes. Na apresentação, cada desenho é associado ao LaTeX correspondente. Se o LaTeX for alterado fora do editor, o desenho antigo não é usado e o código aparece até a aula ser salva de novo no editor.

Uma equação com erro fica sublinhada no slide, com a mensagem do KaTeX no inspetor. Ela não impede o salvamento.

## Formas e setas

```html
<div id="servidor" data-shape="box" data-fill="surface" data-layout-x="520" data-layout-y="90"
  data-layout-width="220" data-layout-height="96" data-layout-layer="0">Servidor <strong>NFS</strong></div>
<div id="pedido" data-shape="arrow" data-direction="right" aria-label="Do cliente ao servidor" data-layout-x="300"
  data-layout-y="130" data-layout-width="220" data-layout-height="16" data-layout-layer="0"></div>
```

| Atributo | Valor | Padrão |
| --- | --- | --- |
| `data-shape` | `box`, `ellipse`, `diamond`, `parallelogram`, `trapezoid`, `triangle`, `right-triangle`, `block-arrow`, `double-arrow`, `quad-arrow`, `chevron`, `arrow` ou `line` | obrigatório |
| `data-direction` | `arrow`, `line` e `block-arrow`: `right`, `left`, `down`, `up` ou diagonais como `right-down` | `right` |
| | `chevron`: `right`, `left`, `up` ou `down` | `right` |
| | `triangle`: para onde aponta, `up`, `right`, `down` ou `left` | `up` |
| | `right-triangle`: canto do ângulo reto, `left-down`, `right-down`, `left-up` ou `right-up` | `left-down` |
| | `parallelogram`: lado para onde se inclina, `right` ou `left` | `right` |
| | `trapezoid`: lado da base menor, `up`, `down`, `left` ou `right` | `up` |
| | `double-arrow`: `right` (horizontal) ou `down` (vertical) | `right` |
| `data-shaft` | `block-arrow`, `double-arrow` e `quad-arrow`: espessura da haste em relação à ponta, 0,05 a 1 | a da forma |
| `data-head` | setas em bloco e `chevron`: tamanho da ponta ou do recorte, 0,05 a 2 | o da forma |
| `data-stroke`, `data-fill` | Cor do tema (`accent`, `text`, `surface` e outras) ou `#rrggbb`; `data-fill` aceita `none` | `accent`, `none` |
| `data-stroke-width`, `data-stroke-style` | 1 a 32; `solid`, `dashed`, `dotted` ou `none` | `3`, `solid` |
| `data-arrow-start`, `data-arrow-end` | `none`, `open`, `closed` ou `dot` | `none`, `open` |
| `data-corner-radius`, `data-opacity` | 0 a 256; 0 a 1 | `8`, `1` |

`arrow` é o conector, uma linha entre dois pontos. `block-arrow` é uma forma: tem preenchimento, texto, tamanho e giro. Um retângulo de cantos retos tem `data-corner-radius="0"`, e um círculo é uma `ellipse` com largura e altura iguais. O texto fica na parte larga da forma.

Os nomes e padrões seguem `editor/drawing.js`, do Canvas do EEVL. A forma exige os cinco atributos de layout e não ocupa espaço no fluxo do slide. O rótulo é texto comum, com as mesmas marcas e equações. Uma seta liga cantos opostos da sua caixa; nas direções horizontais e verticais, passa pelo meio.

O [módulo de formas](../assets/js/lecture/shape.js) desenha o SVG no editor e na apresentação com o mesmo código. Só os atributos ficam no arquivo. No editor, a seta tem uma alça em cada ponta, com ajuste por ponteiro ou pelas setas do teclado. Uma seta em bloco tem alças em losango amarelo para a haste e a ponta, também nas propriedades. Traço, espessura e pontas são escolhidos por desenhos. A área interna de uma forma sem preenchimento deixa selecionar o que está abaixo.

Em tela estreita, um slide com formas mantém o layout em escala, pois as setas perderiam o alvo se o texto refluísse. A pessoa pode ampliar com os dedos ou girar o aparelho.

## Imagens SVG

O arquivo SVG entra como `img`, em Base64 ou por caminho relativo. Nesse contexto o navegador não executa scripts nem carrega recursos externos. Ao importar, o [módulo de SVG](../assets/js/lecture/svg.js) também remove scripts, eventos e referências externas da cópia. Um SVG vinculado por caminho não passa por essa limpeza.

## Reprodução

```sh
node --test tests/lecture-text.test.mjs tests/lecture-shape.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l4-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l4-shapes-browser.mjs
```

Com `EDITOR_FILE=/caminho/editor.html`, os roteiros de navegador verificam o editor em arquivo único. Esse editor passou a incluir as regras e as fontes TTF do KaTeX, com cerca de 1,4 MB no total.

## Limites

- As setas não acompanham as formas quando elas são movidas. Não há agrupamento nem desenho à mão livre.
- Um SVG importado mantém as próprias cores e pode ficar pouco visível em um tema escuro.
- Sem JavaScript, aparecem os rótulos, mas não os desenhos.
- No slide, o texto é editado já formatado, conforme a [interface do editor](EEVL-LECTURE-UI.md). O editor visual de equações pertence ao L4b.
- O leitor de tela recebe o LaTeX como descrição da equação, sem MathML.
- Sem JavaScript, as equações aparecem como LaTeX.
- Macros próprias do EEVL ainda não estão definidas.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
