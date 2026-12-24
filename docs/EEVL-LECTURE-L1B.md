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
| Resposta que a página mantém fechada até alguém abrir | [Texto de leitura](EEVL-LECTURE-READING.md) do slide |
| Caixas em sequência, ligadas por setas | [Diagrama](#diagramas) em caixas e setas |
| Vídeo, áudio, demais `iframe`, `canvas` e imagem remota | Marca no slide, com o link quando há endereço HTTP(S) |

Os identificadores de slides e objetos válidos são mantidos. Os demais vêm do título ou do tipo do objeto. Links internos acompanham a mudança.

## Diagramas

Uma sequência de caixas com texto curto, separadas por setas, vira um grupo de [formas e setas](EEVL-LECTURE-L4.md) do Lecture. O grupo pode ser movido, editado e desfeito como qualquer outro, e o [modo leitura](EEVL-LECTURE-READING.md) o mostra como um desenho.

- **O que é reconhecido.** Pelo menos duas caixas, com até 90 caracteres cada uma, separadas por um sinal como `→`, `↓`, `↔` ou `-->`, ou por um elemento com classe de seta (`arrow`, `seta`, `connector`). As caixas podem estar em um recipiente próprio ou entre os outros blocos do slide. Um recipiente com a classe `diagram`, `diagrama`, `flowchart`, `fluxograma` ou `pipeline` é aceito também quando faltam setas: nenhuma é inventada.
- **O que continua como texto.** Uma frase com setas, como `<p>A → B</p>`, e um recipiente com listas, tabelas, imagens ou textos longos.
- **Desenho.** Uma sequência que não cabe em uma linha volta na linha seguinte, da direita para a esquerda. O texto junto de uma seta horizontal fica sobre ela; junto de uma vertical, fica ao lado, e a seta cresce com ele.
- **Posição.** Uma forma não ocupa espaço no fluxo do slide. Por isso, em um slide com diagrama, todos os objetos recebem posição, medida com o tema em uso no editor. Os demais slides continuam com posição automática. Um objeto inserido depois vai para baixo de todos, se no fluxo ele cobriria algum. O mesmo vale para qualquer slide em que todos os objetos têm posição.
- **Altura.** O desenho nunca é o motivo de um slide passar da altura da tela. Se não couber, um diagrama vertical é desenhado na horizontal e, depois, com letras e espaços menores. Se ainda assim não couber, fica em uma linha de texto. Quando o slide já passa da altura só com os textos, o desenho é mantido e o relatório avisa que há mais conteúdo do que cabe na tela.
- **Quando não há desenho.** O diagrama fica em uma linha de texto, como `Computador A (mensagem) → Rede → Computador B`, e o relatório avisa. Além da falta de altura, isso acontece quando uma palavra não cabe na caixa ou ao lado da seta, e quando o slide tem uma imagem em arquivo separado, cujo tamanho não é conhecido.

O [importador](../assets/js/lecture/import.js) reconhece o diagrama e devolve a linha de texto. O módulo [`diagram.js`](../assets/js/lecture/diagram.js) o desenha, com as medidas que o editor fornece.

## Respostas fechadas

Muitas páginas têm uma pergunta e um botão que mostra a resposta. A pergunta fica no slide, e a resposta vai para o [modo leitura](EEVL-LECTURE-READING.md), sem aparecer na projeção. Esconder em um modo não protege a informação: quem recebe o arquivo pode ler tudo.

- **O que é fechado.** Um elemento com `display: none`, ou com `max-height: 0` e `overflow` que esconde o resto, no próprio elemento ou nas regras da página, ou com o atributo `hidden`. Vale a regra que venceria no navegador, também dentro de `@media screen`. As de impressão não contam. As de largura da tela também não, mas o relatório diz que resposta elas fechariam. As regras são lidas por [`selector.js`](../assets/js/lecture/selector.js) sem entrar em uso, e um seletor que o navegador não conhece é ignorado. O roteiro compara essa leitura com o Chrome em 4.000 folhas de estilo ao acaso. Um `details` sem `open` também é fechado.
- **O que é resposta.** O nome do elemento diz isso (`answer`, `resposta`, `solution`, `gabarito`, `explicacao`), ou o botão que o abre, ou o texto antes dele termina com `?`.
- **Várias no mesmo slide.** Cada uma começa com a sua questão, como em **Questão 1 — resposta:**, porque o texto de leitura fica junto, no fim do slide.
- **Resposta em uma aba ou painel fechado.** O painel fica no slide, com a pergunta, e só a resposta vai para a leitura.
- **Links.** Um link para a resposta leva a ela no modo leitura. Nos slides, ele fica no mesmo slide e não a mostra.
- **O que continua no slide.** Abas, painéis e passos da apresentação são conteúdo do slide. Também ficam a resposta com tabela ou imagem, que não cabe no texto de leitura, a que está no meio de uma frase e a que é o único conteúdo do slide. O relatório avisa. O conteúdo com `hidden` que não é resposta continua fora da aula, com aviso, como antes.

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

O roteiro inclui uma página hostil e 1.500 páginas geradas ao acaso, com semente fixa, para conferir que cada palavra está na aula ou no relatório. Outros 160 slides ao acaso, com diagramas e dois tamanhos de fonte, são abertos na apresentação: nenhuma palavra falta, nenhuma caixa nem texto de seta cobre outro objeto, nenhum texto sai da sua caixa e nenhum desenho deixa o slide mais alto que a tela. Os testes do desenho estão em `tests/lecture-diagram.test.mjs`.

## Decisão em aberto e limites

- **Blocos opacos (item 17 da seção 12.1 do [plano](EEVL-LECTURE-PLAN.md#121-decisões-que-dependem-do-autor)).** Conteúdo interativo desconhecido vira uma marca com link. Guardá-lo e exibi-lo em um quadro isolado depende da política de isolamento, que o autor ainda precisa definir.
- Cores, fontes, posições e animações da página não são importadas. A aula usa o tema do Lecture.
- Um diagrama com ramificações, ou com linhas de caixas ligadas entre si, não é reconhecido como um só: cada sequência vira um desenho, e o resto fica como texto.
- Em um celular, o modo leitura reduz o desenho à largura da tela. Em uma sequência longa, o texto das caixas fica pequeno.
- Uma resposta que só existe no script da página não é encontrada.
- Células unidas são separadas, com o texto na primeira. Imagens no meio de um texto viram o texto alternativo.
- Equações entre cifrões simples continuam como texto, pois podem ser valores em dinheiro.
- Uma imagem em arquivo separado precisa acompanhar a aula, com o mesmo caminho relativo.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
