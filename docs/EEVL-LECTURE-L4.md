# EEVL Lecture — texto formatado, equações e links (L4, primeira parte)

O texto de cada objeto é editado no inspetor em Markdown, com botões de formatação. O arquivo continua guardando HTML semântico e LaTeX, conforme a [convenção nativa](EEVL-LECTURE-FORMAT.md). O Markdown existe apenas no campo de edição.

## Marcas

| No campo | No arquivo |
| --- | --- |
| `**texto**`, `*texto*` | `strong`, `em` |
| `` `código` `` | `code` |
| `$x$`, `$$x$$` | `code` com `data-math="inline"` ou `"display"` |
| `[texto](https://endereço)`, `[texto](#id)` | `a` |
| `~texto~`, `^texto^` | `sub`, `sup` |
| Nova linha | `br` ou novo item da lista |

Uma barra invertida antes de um sinal mostra o próprio sinal. Valores como `R$ 5 e R$ 10` continuam sendo texto. Parágrafo, subtítulo e listas podem ser trocados entre si pelo Tipo de texto.

A [conversão](../assets/js/lecture/text.js) só é usada quando preserva a marcação do objeto. Nos demais casos, o editor mostra um campo para cada trecho de texto.

## Segurança

O campo aceita apenas as marcas acima. HTML digitado aparece como texto. Links aceitam HTTP, HTTPS e `#id` da aula. A equação usa o KaTeX local com `trust: false`.

## Equações

O [módulo de equações](../assets/js/lecture/math.js) usa o KaTeX e os contornos de `latex-svg.js`, já presentes no EEVL. O resultado é um SVG com a cor do texto e tamanho relativo à fonte.

Ao salvar, os desenhos vão para um `<template data-eevl-lecture-math>` depois do `main`, sem repetição. O arquivo do aluno não carrega o KaTeX nem suas fontes. Na apresentação, cada desenho é associado ao LaTeX correspondente. Se o LaTeX for alterado fora do editor, o desenho antigo não é usado e o código aparece até a aula ser salva de novo no editor.

Uma equação com erro fica sublinhada no slide, com a mensagem do KaTeX no inspetor. Ela não impede o salvamento.

## Reprodução

```sh
node --test tests/lecture-text.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l4-browser.mjs
```

Com `EDITOR_FILE=/caminho/editor.html`, o roteiro de navegador verifica o editor em arquivo único. Esse editor passou a incluir as regras e as fontes TTF do KaTeX, com cerca de 1,4 MB no total.

## Limites

- Formas, setas e SVG, também previstos no L4, ficam para a segunda parte.
- A edição é feita no inspetor, não diretamente sobre o slide. O editor visual de equações pertence ao L4b.
- O leitor de tela recebe o LaTeX como descrição da equação, sem MathML.
- Sem JavaScript, as equações aparecem como LaTeX.
- Macros próprias do EEVL ainda não estão definidas.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
