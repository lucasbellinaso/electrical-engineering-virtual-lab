# EEVL Lecture — temas (L2b)

Um tema é um conjunto de campos em texto, separado do conteúdo. O [módulo de temas](../assets/js/lecture/theme.js) não depende do DOM nem do editor. O [editor experimental](../experiments/lecture-l2/index.html) aplica o tema ao palco e às miniaturas pelo botão Tema.

## Campos

| Campo | Valor |
| --- | --- |
| `base` | `eevl-light`, `eevl-dark`, `board` (lousa) ou `paper` (papel) |
| `background`, `surface`, `text`, `muted`, `heading`, `accent`, `line` | Cor `#rrggbb` |
| `font` | `sans`, `serif` ou `mono`, com fontes já instaladas no sistema |
| `size` | Tamanho do texto, inteiro de 16 a 36 px |
| `spacing` | Espaço entre objetos, inteiro de 0 a 40 px |

O esquema claro ou escuro é calculado pela luminância do fundo.

## Camadas

A ordem é plataforma, pessoa, professor ou curso, aula e slide. A camada mais específica vence. Uma camada com `base` substitui tudo que está abaixo. Uma camada sem `base` altera só os campos que informa.

| Camada | Onde fica |
| --- | --- |
| Plataforma | `eevl-light`, ou `eevl-dark` quando o tema escuro está escolhido no EEVL |
| Pessoa | Preferência neste navegador |
| Professor ou curso | Arquivo `.eevl-theme.json`, importado e guardado neste navegador |
| Aula | Atributos `data-theme-*` no `main` |
| Slide | Atributos `data-theme-*` no `section` |

Aulas novas recebem uma cópia do tema do professor, que segue com o arquivo. Uma aula sem tema mostra os padrões locais no editor, sem gravá-los. O primeiro ajuste que depende deles grava o tema completo, para que o aluno veja o mesmo resultado.

## Arquivo da aula

```html
<main data-eevl-lecture-version="1" lang="pt-BR" data-theme-base="eevl-dark" data-theme-size="24">
  <h1>Resposta de um circuito RC</h1>
  <section id="carga" data-theme-base="paper">
```

Ao salvar, o editor gera um `<style data-eevl-lecture-theme>` a partir desses atributos. Assim o arquivo mostra o tema sem JavaScript. A leitura ignora o conteúdo dessa folha e o salvamento a escreve de novo. Para mudar o tema por fora do editor, altere os atributos e salve a aula no editor para atualizar a folha. Aulas sem tema mantêm a saída do L1.

## Componentes incorporados

`lectureComponentTheme(tema)` recebe um tema resolvido e devolve dados simples: `scheme`, `tokens` com as variáveis de tema do EEVL (`--bg`, `--paper`, `--ink` e outras), `series` com seis cores para curvas e `font`. A entrega aos aplicativos depende do contrato de montagem do L5.

## Contraste

O editor calcula a razão de contraste da WCAG 2.x entre texto, texto secundário, links e títulos e os fundos em que aparecem. Abaixo de 4,5:1 ele mostra um aviso, sem impedir o salvamento. Os quatro temas passam nesse critério, e as cores das curvas têm ao menos 3:1 sobre o fundo.

## Reprodução

```sh
node --test tests/lecture-theme.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l2b-browser.mjs
```

## Decisões a confirmar e limites

- Conjunto inicial de quatro temas e cópia do tema do professor em cada aula nova (item 11 da seção 12.1 do [plano](EEVL-LECTURE-PLAN.md#121-decisões-que-dependem-do-autor)).
- Versões do Lecture anteriores ao L2b recusam aulas com `data-theme-*`. A versão da convenção continua 1, porque aulas antigas abrem sem migração.
- Fundo com imagem, estilos por tipo de objeto e slides mestres não fazem parte desta etapa. O [motor do L3](EEVL-LECTURE-L3.md) aplica o tema na apresentação.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
