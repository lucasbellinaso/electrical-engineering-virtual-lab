# EEVL Lecture — importar HTML (L1b, primeira parte)

Ao abrir um HTML que não segue a [convenção do Lecture](EEVL-LECTURE-FORMAT.md), o editor o converte em uma aula nova. Antes de trocar a aula atual, mostra um relatório do que não entrou e do que convém conferir. O arquivo original não é alterado: o salvamento cria outro, com o sufixo `-lecture`.

## O que é convertido

| Na página | Na aula |
| --- | --- |
| `section[data-slide-id]`, `.reveal .slides`, `.slide`, `section` ou `article`; sem eles, os títulos do nível principal | Slides |
| Primeiro título do slide | Título do slide |
| Parágrafos, títulos e listas | Caixas de texto. Uma lista sem `id` fica na mesma caixa do parágrafo que a introduz |
| Citações, código e tabelas | Objetos equivalentes |
| `\(…\)`, `\[…\]`, `$$…$$`, KaTeX, `math` com anotação TeX e `script[type="math/tex"]` | Equações em LaTeX |
| `img` incorporada ou com caminho relativo, `figure` e SVG | Imagens; o SVG passa pela limpeza do [L4](EEVL-LECTURE-L4.md) |
| `aside.notes`, `data-role="speaker-note"`, ou `.note` que o CSS da página esconde | Nota do professor |
| `iframe` ou parágrafo só com o link de um aplicativo do EEVL | [Aplicativo](EEVL-LECTURE-L5.md) |
| Vídeo, áudio, demais `iframe`, `canvas` e imagem remota | Marca no slide, com o link quando há endereço HTTP(S) |

Os identificadores de slides e objetos válidos são mantidos. Os demais vêm do título ou do tipo do objeto. Links internos acompanham a mudança.

## Garantias

- **Nada é executado.** O [importador](../assets/js/lecture/import.js) lê a página em um `template`, o mesmo fragmento inerte do leitor nativo, e devolve apenas o modelo da aula. O roteiro conta os pedidos em um servidor, durante e depois da importação, com imagens, `srcset`, `iframe`, CSS, mídia e SVG: nenhum chega. A mesma página, montada, faz os pedidos. A medição foi feita em Chrome; em Firefox e Safari ainda precisa ser repetida.
  O Chrome registra no console um aviso da CSP para cada atributo `style` da página lida. O estilo não é aplicado.
- **Nenhum texto some em silêncio.** Cada texto lido é marcado. No fim, os que ficaram sem marca entram no relatório. Trechos longos aparecem resumidos.
- **Uma aula nativa com erro não é convertida.** Todo arquivo com `data-eevl-lecture-version` é tratado como aula, mesmo que a marca esteja em `html`, `head` ou `body`. Uma marca citada em comentário, script ou texto não conta. Versão desconhecida, identificador repetido ou marcação fora da convenção geram a mensagem do validador, para que o arquivo seja corrigido sem perder layout e tema.

## Caso de referência

A aula de Sistemas Distribuídos da [PR #537](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/537) está em [`tests/fixtures/eevl-lecture`](../tests/fixtures/eevl-lecture/README.md). O recorte original e a convenção experimental geram a mesma aula, exceto pelos identificadores de slide, que o original não tem. A convenção experimental é anterior ao formato nativo e usa a mesma marca, `data-eevl-lecture-version`. Por isso o editor a recusa, como qualquer aula com erro, e o roteiro retira a marca antes de convertê-la. O roteiro repete três vezes o ciclo de importar, editar uma célula, salvar e reabrir. Em cada volta, compara o `main` inteiro. Também confere os quatro blocos de código, os três links e a nota fora da projeção.

## Reprodução

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-l1b-browser.mjs
```

O roteiro inclui uma página hostil e 1.500 páginas geradas ao acaso, com semente fixa, para conferir que cada palavra está na aula ou no relatório.

## Decisão em aberto e limites

- **Blocos opacos (item 17 da seção 12.1 do [plano](EEVL-LECTURE-PLAN.md#121-decisões-que-dependem-do-autor)).** Conteúdo interativo desconhecido vira uma marca com link. Guardá-lo e exibi-lo em um quadro isolado depende da política de isolamento, que o autor ainda precisa definir.
- Cores, fontes, posições e animações da página não são importadas. A aula usa o tema do Lecture.
- Células unidas são separadas, com o texto na primeira. Imagens no meio de um texto viram o texto alternativo.
- Equações entre cifrões simples continuam como texto, pois podem ser valores em dinheiro.
- Uma imagem em arquivo separado precisa acompanhar a aula, com o mesmo caminho relativo.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
