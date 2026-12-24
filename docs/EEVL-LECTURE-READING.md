# EEVL Lecture — modo leitura

Toda aula tem dois modos no mesmo arquivo: **Slides**, para apresentar, e **Leitura**, em texto corrido, para estudar. O botão na barra da aula troca de um para o outro no mesmo ponto. No editor, o botão de livro abre a prévia da leitura.

## Escrever

Um slide costuma ter tópicos curtos, que não bastam para estudar. O campo abaixo do slide tem duas abas:

| Aba | Quem vê |
| --- | --- |
| Anotações do apresentador | Só quem edita |
| Texto de leitura | O aluno, no modo leitura |

As duas usam as mesmas marcas, com listas, equações numeradas e referências. Um ponto na aba indica que há texto. O texto de leitura fica depois do conteúdo do slide, ou antes dele com **Antes do conteúdo do slide**.

**Mostrar na leitura**, nas propriedades e no botão direito, vale para um objeto, um grupo ou vários selecionados, e começa marcado. Desmarque o que é só para a fala, como os tópicos que o texto já explica. Esconder em um modo não protege a informação: quem recebe o arquivo pode ler tudo.

Ao [importar HTML](EEVL-LECTURE-L1B.md#respostas-fechadas), as respostas que a página mantinha fechadas entram no texto de leitura.

## O que a leitura faz com o slide

- **Ordem.** De cima para baixo e, lado a lado, da esquerda para a direita, como na [numeração](EEVL-LECTURE-NUMBERING.md). Se algum objeto está na posição automática, vale a ordem do arquivo.
- **Texto.** Uma coluna, com um só tamanho de letra. Fonte, alinhamento e cores do tema continuam. Imagens não passam do tamanho que têm no slide.
- **Desenhos.** Formas e setas ficam juntas com o que elas tocam, e um rótulo sobre uma imagem fica com ela. Um grupo que tem formas fica inteiro. Cada conjunto vira uma figura na largura da coluna. O resto do slide continua como texto. Conta o espaço que o texto ocupa, e não o tamanho da caixa.
- **Títulos.** A capa abre o texto, e as seções viram títulos maiores. Um título igual ao do slide anterior não se repete.
- **Aparência.** Um slide com tema próprio aparece como uma faixa com as suas cores. A imagem de fundo sai, a menos que o texto dependa dela para ser lido.
- **Aplicativos.** Abrem quando chegam perto da tela e continuam como estavam ao trocar de modo.
- **Navegação.** As setas da barra e a lista vão ao slide, e a posição acompanha a rolagem. Uma referência leva ao alvo. Se ele só existe no outro modo, leva ao slide dele.
- **Impressão.** No modo leitura, o papel é A4 e o texto continua de um slide para o outro. No modo slides, nada muda: uma página por slide.

`aula.html?mode=reading` abre direto na leitura, o que serve para um link no Moodle. Sem JavaScript, o arquivo é uma página corrida com o conteúdo dos dois modos.

## Formato

| No arquivo | Onde aparece |
| --- | --- |
| Sem `data-show` | Nos dois modos |
| `data-show="slides"` no objeto | Só nos slides |
| `<div data-role="text" data-show="reading" id="leitura-1">` | Só na leitura, sem posição no slide |

O editor mantém um texto de leitura por slide. Se um arquivo escrito fora dele tem vários, eles são reunidos na ordem em que estão. O texto vem antes do conteúdo quando está antes dele na marcação. As equações e citações do texto entram na mesma contagem, e por isso os slides podem pular um número.

## Arquitetura

- [`reading.js`](../assets/js/lecture/reading.js) decide a ordem e os desenhos, sem DOM. A numeração usa a mesma ordem.
- [`player.js`](../assets/js/lecture/player.js) mede os textos ao abrir, e de novo quando uma imagem atrasada chega, e agrupa os desenhos. Nos slides, esses grupos não têm efeito. Um aplicativo aberto nunca muda de lugar na página, para não recomeçar: o resto do desenho vai até ele. As fontes são as do computador, e por isso não chegam atrasadas.
- [`notes.js`](../assets/js/lecture/notes.js) e [`notes-panel.js`](../experiments/lecture-l2/notes-panel.js) cuidam dos dois textos abaixo do slide.

## Limitações

- Em um slide sem posições definidas, uma forma faz do slide inteiro um só desenho. No celular, a letra dele fica pequena.
- Se uma imagem atrasada pedir que dois aplicativos já abertos fiquem no mesmo desenho, os desenhos do slide continuam como estavam.
- O campo do texto de leitura mostra as marcas (`**negrito**`, `$$x$$`), como o das anotações.
- O leitor de tela segue a ordem do arquivo, como nos slides.
- Uma aula com tema escuro é impressa com fundo escuro.
- Componentes incorporados pelo motor (`views`) aparecem como instantâneo.
- O teste usa o Chrome. Firefox, Safari e aparelhos físicos ainda requerem teste. Versões anteriores do editor recusam aulas que usam `data-show`.

## Reprodução

```sh
node --test tests/lecture-reading.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-reading-browser.mjs
```
