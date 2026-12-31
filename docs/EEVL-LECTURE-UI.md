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

## Ordem dos objetos

Para o primeiro plano, para frente, para trás e para o último plano: no botão direito e em quatro botões do painel.

## Links

Um endereço de Internet escrito numa caixa de texto, numa forma ou numa célula (`http://`, `https://` ou `www.`) vira link ao sair da edição. A pontuação que vem depois fica de fora. Editar o endereço atualiza o link. No editor, o link tem só a aparência; na apresentação e na página do aluno, abre em outra aba. Para mostrar outro texto no lugar do endereço, use a marca de link do Markdown no painel ([marcas](EEVL-LECTURE-L4.md#marcas)).

## Apresentar

O botão Apresentar, ou Shift+F5, abre a aula no slide atual, com as alterações ainda não salvas. F5 abre no primeiro slide. Escape ou o botão ✕ volta ao editor no slide em que a apresentação parou. O histórico e as alterações pendentes permanecem. Ctrl+M, ou o botão + abaixo da coluna, cria um slide depois do atual. Excluir um slide, pelo botão, pelo menu ou com Delete na coluna, pede confirmação.

Durante a apresentação, e também na página do aluno:

| Teclas | Ação |
|---|---|
| → ↓ Page Down, Espaço, Enter, N | Avança (um slide alto é lido até o fim antes) |
| ← ↑ Page Up, Shift+Espaço, Backspace, P | Volta |
| Home, End | Primeiro e último slide |
| número e Enter | Vai para o slide |
| B ou . / W ou , | Tela preta / branca; outra tecla ou clique retorna |

A [apresentação](../experiments/lecture-l2/presentation.js) monta a mesma página do aluno, lê seu conteúdo como dado inerte e o coloca em um quadro vazio. O motor roda a partir do editor. Nenhum script da página é executado, e a CSP do editor não muda. Imagens vinculadas por caminho não aparecem nessa prévia.

## Edição no slide

Um duplo clique, ou Enter com o objeto selecionado, abre a [edição sobre o slide](../experiments/lecture-l2/inline-edit.js). O duplo clique seleciona a palavra, e Enter seleciona tudo. Escape fecha e mantém o que foi escrito. Um objeto com vários textos continua no painel lateral.

Caixas de texto, células e rótulos de forma aparecem [já formatados](../experiments/lecture-l2/rich-edit.js), sem as marcas do painel lateral. Uma barra junto do texto traz negrito, itálico, sublinhado e tachado e, nas caixas de texto, marcador, número e nível.

### Listas dentro da caixa de texto

Uma caixa de texto mistura parágrafos, marcadores e numeração. Os botões de lista da barra superior, da barra do texto, do painel e do menu de contexto mudam o tipo das linhas do cursor ou da seleção, e de todas as linhas quando a caixa está só selecionada. Se as linhas já são daquele tipo, voltam a ser parágrafos. Sem caixa selecionada, o botão começa uma caixa com um marcador, na área livre do layout quando há uma.

### Fonte, tamanho e alinhamento

A barra do texto e o painel têm as listas de fonte e de tamanho e os quatro alinhamentos. No texto aberto, a fonte e o tamanho valem para a seleção, ou para o que for digitado a seguir, e o alinhamento vale para as linhas escolhidas. Com tudo escolhido, ou com o objeto só selecionado, a escolha é guardada no objeto, e os marcadores acompanham o tamanho. "Do tema" desfaz a escolha, e "—" indica mais de um valor. Células, rótulos de forma e o título do slide têm as mesmas opções; as do título ficam no painel, e os atalhos de alinhamento valem também nele.

As fontes são as do computador de quem abre a aula. Quando a escolhida não existe, a página usa uma alternativa de medidas próximas, e as quebras de linha podem mudar.

| Teclas | Ação |
| --- | --- |
| Alt+= | Equação no cursor |
| Ctrl+B, Ctrl+I, Ctrl+U | Negrito, itálico, sublinhado |
| Alt+Shift+5, Ctrl+Shift+X | Tachado |
| Ctrl+Shift+8, Ctrl+Shift+7 | Marcadores, numeração |
| Ctrl+Shift+L, E, R, J | Alinhar à esquerda, centralizar, alinhar à direita, justificar |
| `- ` ou `1. ` no início de um parágrafo | Começa a lista; Ctrl+Z devolve os caracteres |
| Tab, Shift+Tab | Nível do item. Em um parágrafo, Tab sai do texto |
| Enter | Próximo parágrafo ou item; em um item vazio, sobe um nível e depois sai da lista |
| Shift+Enter | Quebra de linha no mesmo parágrafo ou item |
| Backspace no início da linha | Tira o marcador e, de novo, junta com a linha anterior |
| Ctrl+Z, Ctrl+Y | Desfazer e refazer na edição aberta |

### Equações no texto

Ao digitar o segundo cifrão de `$x$`, o texto vira uma equação na linha. Com `$$x$$`, ela fica centralizada, em linha própria, dentro da mesma caixa. Ctrl+Z logo depois devolve o que foi digitado. O botão ∑ da barra do texto e Alt+= inserem uma equação no cursor; o texto selecionado vira o LaTeX dela.

Um duplo clique em uma equação, com o texto aberto ou não, mostra o LaTeX em um campo abaixo do desenho, que muda enquanto se digita. Os botões "Em linha" e "Centralizada" trocam o tipo. Enter ou Escape voltam ao texto. Um LaTeX com erro é explicado no campo e continua no texto. Sem LaTeX, a equação some.

Dinheiro continua texto, como em "R$ 10 e R$ 20": o cifrão que abre não vem depois de letra ou número nem antes de espaço, e o que fecha não vem depois de espaço nem antes de número. `\$` escreve um cifrão que nunca abre uma equação.

### Numeração e referências

O botão [1] insere uma referência no cursor, e a caixa Numerar fica abaixo do LaTeX de uma equação centralizada. A janela Numeração reúne números de slides, seções, equações e fontes bibliográficas. Veja [Numeração e referências](EEVL-LECTURE-NUMBERING.md).

### Caracteres especiais

O botão π, à esquerda do ∑ na barra superior e também na barra do texto, abre os [caracteres especiais](../experiments/lecture-l2/symbols.js): letras gregas, operadores, relações, setas, conjuntos e lógica, e símbolos de engenharia. As letras gregas são as do [mesmo catálogo](../assets/js/math-notation/greek.js) do EEVL Scripts.

O caractere entra no cursor do que está em edição, sem fechá-lo: texto, célula, rótulo, título, LaTeX ou campo do painel. Com um objeto só selecionado, vai para o fim do texto. Sem seleção, cria uma caixa de texto. A lista fica aberta para vários cliques seguidos. No teclado, as setas percorrem os caracteres, e Enter insere e devolve o foco ao texto. Escape fecha primeiro a lista.

### Peças inteiras

Equações e código são peças inteiras. Um clique seleciona a peça, e outro clique, ou Enter, a abre. O código abre como texto, com os sinais, e se fecha com Enter ou quando o cursor sai. Ao digitar `` `x` ``, o texto vira código. O texto de um link é editável, e o endereço muda no painel lateral. A colagem insere só o texto puro, exceto o de um trecho copiado no próprio editor, que mantém a formatação, as equações e as referências.

O navegador só digita e move o cursor. As marcas, linhas e exclusões são feitas no [modelo de texto](../assets/js/lecture/rich-text.js), e a página é redesenhada a partir dele. O HTML da área editável não é lido como marcação.

O título do slide, um bloco de código e um parágrafo só com uma equação usam um campo de texto. Na equação, o campo mostra só o LaTeX e fica abaixo do desenho.

## Formas

O botão Adicionar forma abre, abaixo dele, a [galeria](../experiments/lecture-l2/insert-gallery.js) com cinco grupos: básicas, quadriláteros, triângulos, setas em bloco e linhas. Ela também abre por "Inserir forma…", no botão direito do slide, e pelo menu Inserir em tela estreita. As setas percorrem as formas, Enter insere e Escape fecha. O botão Adicionar seta continua inserindo o conector direto.

As propriedades trocam a forma e a direção e mantêm o texto, as cores e o tamanho. Os itens da galeria ficam no [catálogo](../assets/js/lecture/shape-catalog.js), e o desenho de cada ícone é o mesmo do slide.

## Tabelas

O botão Adicionar tabela, ou "Inserir tabela…" no botão direito, mostra uma grade de até 8 linhas por 10 colunas. O tamanho é escolhido passando o mouse, arrastando o dedo ou com as setas e Enter. A tabela ocupa a área vazia do layout, quando há uma, com a primeira linha como cabeçalho e a primeira célula aberta para escrever.

| Ação | Como |
| --- | --- |
| Escrever | Duplo clique na célula, ou Enter com a tabela selecionada |
| Próxima célula, anterior | Tab, Shift+Tab. Na última, Tab cria uma linha. |
| Escolher várias células | Arrastar com o mouse, Shift+clique ou Shift+setas. No toque, arrastar o ponto no canto da célula escolhida. |
| Célula ao lado | Setas, com uma célula escolhida. Escape volta à tabela inteira. |
| Mover a tabela | Arrastar a borda ou, com a tabela inteira escolhida, as setas |
| Mesclar, desfazer a mesclagem | Propriedades ou botão direito. Os textos ficam um abaixo do outro na célula mesclada e continuam nela ao desfazer. |
| Inserir e excluir linha ou coluna | Propriedades ou botão direito. Excluir vale para todas as linhas ou colunas da seleção. Uma célula mesclada que é atravessada cresce ou diminui. |
| Fonte, alinhamento horizontal e vertical, cor de fundo | Propriedades. "Aplicar formatação a" escolhe as células selecionadas, as suas linhas ou colunas, ou a tabela inteira. |
| Cabeçalho, bordas, cor e espessura das bordas | Propriedades, para a tabela inteira |
| Largura das colunas | Arrastar a linha entre duas colunas, ou o campo em porcentagem, que é o da primeira coluna escolhida |
| Altura das linhas | Arrastar a linha de baixo, ou o campo, que vale para as linhas escolhidas |
| Altura da tabela | Arrastar as alças de cima ou de baixo, ou o campo Altura. As linhas mudam na mesma proporção. |
| Apagar | Delete limpa o texto das células escolhidas. Com a tabela inteira escolhida, exclui a tabela. |

Cada ação é um passo do histórico. Escape cancela um arraste, e Alt desliga o passo de quatro unidades. A coluna e a linha novas recebem a aparência da vizinha. Uma linha nunca fica menor que o texto, e o contorno da tabela acompanha as linhas. Se a tabela não tem todas as bordas, o editor mostra as células com um tracejado enquanto ela está selecionada.

Células do cabeçalho e do corpo não podem ser mescladas entre si. Se a primeira linha tem uma célula que desce para a seguinte, as duas viram cabeçalho juntas. Ao importar HTML, as mesclagens são mantidas; só as que se sobrepõem são ajustadas, com aviso.

Não há bordas por célula. Copiar com várias células escolhidas copia a tabela inteira. As células não têm listas. Sem JavaScript, a tabela aparece com larguras automáticas e sem as cores escolhidas.

## Mover, redimensionar e girar

| Ação | Ponteiro | Teclado |
| --- | --- | --- |
| Mover | Arrastar o corpo ou o contorno do objeto. Com o mouse, já na primeira pressão. Com o dedo, depois de selecionar, para não impedir a rolagem. | Setas no objeto; Shift amplia o passo |
| Redimensionar | Oito alças. O lado oposto fica no lugar, também em um objeto girado. | Setas na alça do canto inferior direito |
| Girar | Alça redonda acima do objeto, ou abaixo dele quando não há espaço | Setas na alça; Shift vai ao próximo múltiplo de 15° |

- **Shift** ao mover mantém a horizontal ou a vertical, e ao girar encaixa em 15°. Em uma forma, a largura fica igual à altura, para um quadrado ou um círculo. Nas pontas de linhas e setas, a direção vai de 45° em 45°. Nos demais objetos, preserva a proporção em um canto; nas imagens ela já é preservada, e Shift a libera.
- **Ctrl**, ou Cmd no Mac, encaixa em uma grade de 10 unidades, contada do canto do slide, ao mover, redimensionar e arrastar pontas. Uma guia próxima tem preferência; com Alt, só a grade vale. É a mesma lógica dos [desenhos do Canvas](VISUAL-EDITOR.md). No Mac, Ctrl+clique abre o menu, e o arraste usa Cmd.
- **Encaixe.** Ao mover e ao redimensionar, os lados do objeto encaixam nas guias da aula, nas bordas e no centro do slide e nos lados e centros dos outros objetos. Ao mover, o centro do objeto também encaixa. Uma linha tracejada indica o alinhamento. As pontas de linhas e setas seguem a mesma regra. Um objeto girado fora dos ângulos retos só encaixa ao ser movido.
- **Alt** desativa o encaixe e a grade de quatro unidades.
- **Escape** durante o gesto o cancela. Cada gesto conta como uma ação no histórico.
- Um clique fora dos objetos tira a seleção. Linhas e setas têm só as duas pontas.
- Um objeto pode ir até a borda do slide, inclusive sobre o título.

A geometria está no [módulo de posicionamento](../assets/js/lecture/placement.js), sem DOM. A rotação fica no atributo opcional `data-layout-rotation` da [convenção](EEVL-LECTURE-FORMAT.md) e aparece também no campo Rotação. Em tela estreita, um slide com objeto girado mantém o layout em escala, como o das formas. As miniaturas são esquemáticas e não mostram a rotação. Versões anteriores do editor recusam aulas que usam esse atributo.

## Vários objetos e grupos

A lógica é a dos [desenhos do Canvas](VISUAL-EDITOR.md), com o segundo clique do PowerPoint.

| Ação | Ponteiro | Teclado e menus |
| --- | --- | --- |
| Somar ou tirar da seleção | Shift+clique | |
| Escolher por área | Arrastar um retângulo a partir de um lugar vazio, no slide ou na margem; Shift soma | Ctrl+A escolhe tudo que tem conteúdo, com o título |
| Mover juntos | Arrastar qualquer um deles, ou o contorno | Setas; Shift amplia o passo |
| Redimensionar juntos | Alças dos quatro cantos, sempre na proporção | Setas na alça do canto inferior direito |
| Agrupar, desagrupar | | Ctrl+G, Ctrl+Shift+G, botão direito ou painel |
| Escolher um objeto do grupo | Clicar de novo nele. Outro clique vai a outro objeto do grupo. | Escape volta ao grupo |
| Editar um texto do grupo | Duplo clique | Enter |

- O retângulo escolhe o que ele toca, e as linhas e setas só com as duas pontas dentro. O que está em volta do retângulo inteiro, como uma moldura, não entra. Ele não começa sobre um objeto nem com o dedo, que rola a página.
- Recortar, copiar, colar, duplicar, excluir, a ordem em profundidade e a centralização valem para a seleção inteira, em um passo do histórico. As cópias mantêm as distâncias, os links entre elas e o grupo, com nome próprio. A cópia de um só objeto do grupo fica fora dele.
- Guias, encaixe, Shift, Ctrl e Alt funcionam como em um objeto, com a caixa que envolve todos.
- Agrupar o que já está em um grupo forma um grupo só. A ordem em profundidade não muda. Um objeto na posição automática ganha um layout no lugar em que está, e o de uma área do layout sai dela: ao trocar o layout do slide, os objetos agrupados ficam onde estão.
- O título, as áreas vazias e a lista de referências podem ser escolhidos com outros, mas não entram em um grupo.
- Uma tabela em um grupo, ou escolhida com outros objetos, é arrastada por qualquer parte. As células são escolhidas depois de entrar nela.
- Ao redimensionar, o tamanho da letra não muda, e uma tabela pode ficar mais alta que a proporção se o texto precisar.
- **No toque**, "Selecionar mais objetos", no menu do toque longo, faz cada toque somar ou tirar um objeto. Um toque em uma área vazia termina, e mover, agrupar ou outra ação também.
- Vários objetos não giram juntos, e fonte, cor e alinhamento continuam por objeto.

O formato está na [convenção](EEVL-LECTURE-FORMAT.md), em `data-group`. As operações estão no [módulo de grupos](../assets/js/lecture/group.js), sem DOM, que usa o retângulo e a união de caixas da [geometria compartilhada](../assets/js/editor/view/geometry.js).

## Réguas e guias

As réguas contam a partir do canto superior esquerdo do slide, na unidade dele, 960 × 540. Elas mostram a posição do ponteiro e a extensão da seleção. Os campos X e Y das propriedades partem da área de conteúdo, em (43, 38) nos slides com layout, e por isso são menores que os valores da régua.

| Ação | Ponteiro | Teclado e menus |
| --- | --- | --- |
| Criar | Arrastar da régua de cima (guia horizontal) ou da esquerda (guia vertical) | "Adicionar guia", no menu Mais e no botão direito da régua |
| Mover | Arrastar a linha, em uma parte livre do slide ou na margem, ou a marca dela na régua. Perto do centro, encaixa nele; Alt desativa. | Setas na guia; Shift amplia o passo |
| Remover | Arrastar de volta à régua ou para fora do slide | Delete, ou "Excluir guia" no botão direito |
| Mostrar e ocultar | | "Réguas" e "Guias", no menu Mais e no menu do slide |

As guias são da aula: valem para todos os slides, são salvas no arquivo e entram no histórico. Não aparecem nas miniaturas, na apresentação, na página do aluno nem no PDF. Guias ocultas não atraem os objetos. Mostrar e ocultar é uma escolha do navegador. Até 900 px de largura, as réguas começam ocultas.

A guia aparece por cima dos objetos, mas o ponteiro continua sendo deles. Quando um objeto cobre a guia, ela é arrastada pela marca na régua.

O [módulo de guias](../assets/js/lecture/guides.js) não usa DOM; as [réguas](../experiments/lecture-l2/rulers.js) cuidam do ponteiro e do desenho.

## Anotações do apresentador

O [campo abaixo do slide](../experiments/lecture-l2/notes-panel.js) guarda as anotações do slide atual. A borda de cima ajusta a altura, também com as setas; dois cliques voltam à altura inicial. "Anotações do apresentador", no menu Mais, mostra ou oculta o campo. Em janelas com menos de 540 px de altura, ele começa oculto.

O texto é escrito como vai aparecer, com o [mesmo editor](../experiments/lecture-l2/rich-edit.js) das caixas do slide. A barra aparece acima do campo enquanto se escreve: parágrafo e títulos 1, 2 e 3, negrito, itálico, sublinhado, tachado, listas em níveis, link, símbolos, equação e referência. Valem as teclas do texto do slide e mais estas:

| Teclas | Ação |
| --- | --- |
| Ctrl+Alt+1, 2 ou 3 | Título 1, 2 ou 3 |
| Ctrl+Alt+0 | Parágrafo |
| Ctrl+K | Link: na seleção, na palavra do cursor ou no link em que ele está |
| Esc | Sai do texto para as abas |

- **Colar** mantém títulos, marcas, listas, links e equações do KaTeX ou MathML com o LaTeX anotado. Estilos, imagens e scripts [ficam de fora](../assets/js/lecture/paste-html.js). Ctrl+Shift+V cola só o texto.
- **Desfazer.** Dentro do campo, cada ação é um passo. O que se escreve até sair dele é um passo do histórico da aula, e Ctrl+Z continua por ele quando acabam os do campo.
- **Markdown**, à direita das abas, mostra as [marcas](EEVL-LECTURE-L4.md#marcas) no lugar do texto formatado. O navegador guarda a escolha.
- Um arquivo escrito fora do editor pode ter uma estrutura que o campo não edita, como dois parágrafos no mesmo item. Ela fica como está, e o campo oferece a conversão em texto simples, que pode ser desfeita.

Duplicar o slide copia as anotações. Elas não aparecem no slide, nas miniaturas, na apresentação nem no PDF. A tela de anotações do modo do apresentador as mostra com a formatação e as equações, e a projeção não.

**As anotações vão no arquivo da aula**, ocultas. Quem recebe o HTML pode lê-las no código da página.

As outras abas do campo guardam o texto do [modo leitura](EEVL-LECTURE-READING.md) e a [narração](EEVL-LECTURE-NARRATION.md) do slide.

Uma nota escrita fora do editor pode ter uma estrutura sem marca correspondente. Ela aparece só para leitura, com um botão que a converte em texto simples.

## Menu de contexto e teclas do objeto

O botão direito, a tecla de menu, Shift+F10 ou um toque longo abrem o [menu](../experiments/lecture-l2/menus.js), feito com o componente compartilhado `assets/js/ui/figures/context-menu.js`. Durante a edição de um texto, o menu é o do navegador.

| Lugar | Ações |
| --- | --- |
| Objeto | Editar texto, recortar, copiar, colar, duplicar, excluir, agrupar, desagrupar, ordem em profundidade, centralizar, voltar à posição automática e propriedades. Em imagem incorporada, recortar a imagem. Em [aplicativo](EEVL-LECTURE-L5.md), trocar o aplicativo. Em [questão](EEVL-LECTURE-QUESTIONS.md#formulário-do-editor), editar a questão. Em célula de tabela, inserir e excluir linha e coluna. |
| Vários objetos ou grupo | As mesmas ações que valem para todos: área de transferência, excluir, agrupar, desagrupar, ordem, centralizar e propriedades |
| Slide | Colar, inserir cada tipo de objeto ou uma referência, novo slide, novo slide com layout ou em branco, duplicar, excluir, layout, plano de fundo, tema, réguas e guias |
| Guia ou régua | Excluir a guia, adicionar guia vertical ou horizontal, excluir todas, réguas e guias |
| Miniatura | Novo slide, novo slide com layout ou em branco, duplicar, mover, layout, plano de fundo e excluir. No toque, segure e solte no mesmo lugar; segurar e arrastar reordena. |

Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+D, Ctrl+A, Ctrl+G, Ctrl+Shift+G e Delete agem na seleção quando o foco está no slide, e não nos campos. Ctrl+V também cola imagem ou texto puro de outro programa, e objetos de outra aba do editor. Colar pelo menu usa o último objeto copiado nesta aba. O conteúdo colado passa pela validação do formato, e um link sem destino na aula vira texto.

Um objeto na posição automática não tem camada. Quando a nova ordem exige uma camada maior que zero, ele ganha um layout no lugar em que já está. "Trazer para frente" e "Enviar para trás" passam pelo próximo objeto que se sobrepõe. Uma forma sem preenchimento só responde no contorno e no rótulo. O novo slide entra depois do atual. As operações estão nos módulos de [objetos](../assets/js/lecture/objects.js) e de [tabela](../assets/js/lecture/table.js), sem DOM.

## Layouts

O botão Novo slide, a galeria, as áreas vazias e a troca de layout estão em [Layouts de slides](EEVL-LECTURE-LAYOUTS.md).

## Plano de fundo

A [janela](../experiments/lecture-l2/background-dialog.js) abre pelo menu do slide ou pelo painel Tema. Ela oferece 24 cores, uma cor livre, uma imagem do computador e a volta ao fundo do tema, aplicados só ao slide atual ou a todos. Um aviso aparece quando o texto do tema fica pouco legível na cor escolhida; na imagem, o contraste não é calculado.

A imagem cobre o slide e pode ter as bordas cortadas. Acima de 1 MB, uma foto é reduzida ao tamanho de uma tela de 1920 × 1080, e o resultado pode ter até 3 MB. Um GIF animado reduzido fica parado. O SVG é saneado como as demais imagens. O formato está em [Temas](EEVL-LECTURE-L2B.md#imagem-de-fundo).

## Arquivos

A coluna esquerda tem as abas **Slides** e **Arquivos**. Em Arquivos fica o [painel de pasta](SHARED-COMPONENTS.md#painel-de-pastas-e-ações-de-arquivo) do FastSim: abre uma pasta do computador, lembra dela na próxima visita e permite renomear, duplicar e excluir. Aparecem ali também os modelos que o FastSim salvou neste navegador.

| Arquivo | No slide |
| --- | --- |
| PNG, JPEG, GIF, WebP, SVG | Imagem |
| `.evlm` e `.json` do FastSim; `.cir`, `.sp`, `.spice`, `.net`, `.ckt`, `.asc` | Desenho do circuito, em SVG |
| `.csv`, `.tsv` | Tabela, com até 30 linhas e 12 colunas |
| `.evls`, `.m`, `.txt`, `.c`, `.h`, `.py`, `.js` | Bloco de código, com até 20.000 caracteres |

- **Arrastar** põe o arquivo onde foi solto, ou preenche a área vazia do layout. Uma simulação pergunta antes se entra como cópia ou vinculada. Arquivos arrastados direto do computador entram como cópia, em qualquer navegador.
- **Clicar**, ou Enter, mostra as mesmas duas opções. O botão direito também.
- Num circuito, as opções dizem o que entra: **Desenho do circuito (sem simulação)**, a imagem vetorial, e **Desenho do circuito, vinculado ao arquivo**. Um `.evlm` também oferece, logo depois do desenho, **Simulação no slide, em partes** ([Partes de uma simulação](EEVL-LECTURE-FORMAT.md#partes-de-uma-simulação)). Nas propriedades da parte do circuito, **Trocar por desenho estático** a troca pelo desenho, no mesmo lugar, e **Voltar para a simulação** a devolve ([formato](EEVL-LECTURE-FORMAT.md#o-desenho-no-lugar-do-circuito)).
- Cada inserção é um passo do desfazer, mesmo com vários arquivos.

**Cópia** não muda mais. **Vinculado** acompanha o arquivo: ao voltar para a janela do editor, atualizar a lista ou abrir a aula, o que mudou é relido, em um passo do desfazer. Texto alternativo, recorte, posição e formatação da tabela ficam; o resto do conteúdo é trocado, inclusive o que foi editado no slide. O que foi desfeito não volta sozinho até o arquivo mudar de novo. Em Propriedades há **Atualizar agora** e **Desvincular**.

A aula salva leva o conteúdo atual e não depende da pasta. O nome da pasta e o caminho do arquivo vinculado vão no HTML.

### Limites

- Do FastSim e do Spice entra o desenho do circuito, sem simular. Os resultados não ficam no arquivo do modelo, e calculá-los no Lecture exige afrouxar a CSP (módulos por Blob) e o painel de figuras. Para uma forma de onda, exporte a figura para a pasta e insira a imagem vinculada: gravar por cima dela atualiza o slide.
- A aba precisa do Chrome ou do Edge para abrir pastas. O vínculo exige HTTPS, ou o endereço local.
- O navegador pede para reabrir a pasta a cada visita, conforme a permissão dada. Até lá, os objetos vinculados ficam como foram salvos.
- Ao vincular um circuito, só o próprio arquivo é observado, e não os que ele inclui.

## Início

O editor começa com uma aula nova, com uma capa vazia, já com o tema do professor, se houver. O exemplo abre pelo menu Mais ou pelo endereço, com `?example=sistemas-arquivos`.

## Instruções para IA

**Instruções para IA**, no menu Mais, copia o [guia](EEVL-LECTURE-AI.md) que ensina um assistente externo a escrever ou converter uma aula, com o catálogo de aplicativos que o site tem no momento. Se o navegador não deixar copiar, o texto é baixado em um arquivo. O editor não se conecta a nenhum serviço de IA. O guia está em português também nas outras línguas da interface.

## Exportar para o Moodle

**Mais → Exportar para o Moodle (SCORM)** prepara a aula, mostra o tamanho, o que vale nota e o que depende de internet, e só então baixa o `.zip`. A aula aberta não muda. Ver [A aula dentro do Moodle](EEVL-LECTURE-SCORM.md).

## Conferir aula

**Conferir aula**, no menu Mais, desenha cada slide fora da tela, como na apresentação, e lista o que precisa de atenção. Um toque no aviso leva ao objeto. **Copiar para a IA** copia a lista com os `id`, para devolver a quem escreveu o arquivo.

| Grupo | Avisos |
| --- | --- |
| Corrigir | Slide mais alto que 540; título ou texto maior que a sua área; tabela mais larga que a sua área; texto fora do contorno da forma; título ou objeto fora do slide; texto em cima de outro; equação com erro; referência sem destino; aplicativo que não combina com o catálogo; slide que some no modo leitura |
| Verificar | Slide só com o título; imagem sem descrição ou em arquivo separado; figura por inserir, escrita como `[Figura: …]` ou com o nome que a importação deixa, como `[Vídeo: …]`; [questão](EEVL-LECTURE-QUESTIONS.md#validação) sem tolerância, sem solução nem comentário, ou com resposta que nunca é usada |

O giro conta: o texto é medido na posição em que aparece. A altura de uma tabela é a das suas linhas, e não a do arquivo, como define o [formato](EEVL-LECTURE-FORMAT.md). Por isso, uma tabela alta só gera aviso quando sai do slide ou alcança outro texto. O aviso de leitura só aparece em uma aula que tem texto de leitura; sem nenhum, a janela diz que isso não foi conferido. O tamanho de uma imagem em arquivo separado também não é conferido, porque o editor não a abre. Ao abrir um arquivo com algo a corrigir, o rodapé avisa. A conferência não avalia o conteúdo, e o tamanho do texto depende das fontes do computador. Verificado em Chrome e Firefox, com os mesmos avisos; Safari ainda requer teste. Os conteúdos são conferidos em [check.js](../assets/js/lecture/check.js), sem página, e as medidas, em [lesson-check.js](../experiments/lecture-l2/lesson-check.js).

## Reprodução

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-usability-browser.mjs
node --test tests/lecture-placement.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-gestures-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-text-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-box-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-style-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-equation-browser.mjs
node --test tests/lecture-numbering.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-numbering-browser.mjs
node --test tests/math-symbols.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-symbols-browser.mjs
node --test tests/lecture-font.test.mjs
node --test tests/lecture-objects.test.mjs tests/lecture-background.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-menu-browser.mjs
node --test tests/lecture-shape.test.mjs tests/lecture-table.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-shapes-table-browser.mjs
node --test tests/lecture-group.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-group-browser.mjs
node --test tests/lecture-guides.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-guides-browser.mjs
node --test tests/lecture-files.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-files-browser.mjs
node --test tests/lecture-ai-guide.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-ai-browser.mjs
node --test tests/lecture-check.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-check-browser.mjs
node --test tests/lecture-layouts.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-layouts-browser.mjs
```

O roteiro repete o percurso da PR #537: aula de dois slides, com a equação conferida no editor, na apresentação e no HTML reaberto. As medidas de celular são de janela e toque emulados no Chrome, sem aparelho físico. Firefox e Safari ainda requerem teste.
