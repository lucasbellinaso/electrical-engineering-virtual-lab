# EEVL Lecture — interface do editor

Ajustes pedidos na [PR #537](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/537#issuecomment-7960102603), antes da integração dos simuladores.

## Barra de ferramentas

A [barra](../experiments/lecture-l2/toolbar.js) usa os ícones de `assets/js/ui/icons.js` e as medidas e estados de `.ce-icon-btn`, do FastSim e do Scripts. O nome de cada botão é texto da página, traduzido, e aparece como dica com o ponteiro ou com o foco do teclado. Escape esconde a dica. No toque, um toque longo mostra o nome sem executar a ação.

Os grupos são arquivo, edição, inserção e organização. A aula de exemplo fica no menu Mais. Os painéis de slides e de propriedades podem ser recolhidos.

Até 900 px de largura, como nos demais editores do EEVL, a inserção vira o menu Inserir, e as ações menos frequentes passam para o menu Mais, com ícone e nome. Os painéis começam fechados, e apenas um fica aberto por vez. Selecionar um objeto abre as propriedades.

A página ocupa a altura da janela, e a escala do slide considera largura e altura. A área de 960 por 540 aparece inteira, e um slide mais alto rola no palco.

| Janela | Antes | Depois |
| --- | --- | --- |
| 1366 × 768 | Barra com 113 px, em duas linhas | Barra com 53 px, em uma linha |
| 390 × 844 | Slide a partir de 717 px | Slide a partir de 102 px, inteiro |

## Apresentar

O botão Apresentar, ou F5, abre a aula no slide atual, com as alterações ainda não salvas. Escape ou o botão ✕ volta ao editor no slide em que a apresentação parou. O histórico e as alterações pendentes permanecem.

A [apresentação](../experiments/lecture-l2/presentation.js) monta a mesma página do aluno, lê seu conteúdo como dado inerte e o coloca em um quadro vazio. O motor roda a partir do editor. Nenhum script da página é executado, e a CSP do editor não muda. Imagens vinculadas por caminho não aparecem nessa prévia.

## Edição no slide

Um duplo clique, ou Enter com o objeto selecionado, abre um [campo sobre o slide](../experiments/lecture-l2/inline-edit.js) para título, texto, célula, rótulo de forma e código. O campo usa as mesmas marcas do painel lateral. Em uma equação, ele mostra só o LaTeX e fica abaixo do desenho. Escape fecha o campo e mantém o que foi escrito. Um objeto com vários textos continua no painel lateral.

## Início

O editor começa com uma aula em branco, já com o tema do professor, se houver. O exemplo abre pelo menu Mais ou pelo endereço, com `?example=sistemas-arquivos`.

## Reprodução

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-usability-browser.mjs
```

O roteiro repete o percurso da PR #537: aula de dois slides, com a equação conferida no editor, na apresentação e no HTML reaberto. As medidas de celular são de janela e toque emulados no Chrome, sem aparelho físico. Firefox e Safari ainda requerem teste.
