# EEVL Lecture — criar uma aula com IA

Um assistente de IA, como o ChatGPT, o Claude ou o Gemini, pode escrever uma aula inteira no [formato do Lecture](EEVL-LECTURE-FORMAT.md) ou converter um material existente. O editor abre o resultado como qualquer aula, e tudo continua editável.

1. No [editor](../experiments/lecture-l2/index.html), escolha **Mais → Instruções para IA**. O texto abaixo é copiado, com o catálogo atual de aplicativos. Se o navegador não deixar copiar, ele é baixado em um arquivo.
2. Cole na conversa com a IA, junto do pedido e do material: página, PDF, slides ou anotações.
3. Salve a resposta em um arquivo `.html` e use **Abrir HTML** no editor. Se a aula for recusada, copie a mensagem do rodapé e devolva à IA.
4. Escolha **Mais → Conferir aula**. O editor lista o que não cabe ou falta, e **Copiar para a IA** leva a lista de volta à conversa.
5. Confira cada slide, o modo leitura e principalmente o conteúdo: a IA pode errar fatos, contas e referências.

O EEVL não envia nada à IA. O material vai para o serviço que você escolher: não inclua dados de alunos.

**Para quem mantém o Lecture.** O [módulo do editor](../experiments/lecture-l2/ai-guide.js) copia o que vem depois da marca abaixo e troca a marca do catálogo pela tabela de aplicativos. Assim, um aplicativo novo não exige mudar este arquivo. Ao mudar o formato, atualize o texto e rode o roteiro: ele abre o modelo no editor, confere os limites, as medidas dos desenhos e as mensagens de erro, e copia o guia pelo menu.

```sh
node --test tests/lecture-ai-guide.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-ai-browser.mjs
```

O roteiro não mede se uma IA segue o texto: isso depende do serviço e da versão. A cópia foi verificada em Chrome e Firefox; Safari ainda requer teste.

O texto para a IA começa aqui e basta sozinho.

<!-- início do texto para a IA -->

# Instruções para escrever uma aula do EEVL Lecture

Você vai escrever ou converter uma aula no formato do EEVL Lecture, um editor de slides em HTML. Siga o pedido do professor e, para o formato, siga este texto à risca: o editor recusa o arquivo inteiro se houver um elemento ou atributo que não está aqui.

## 1. O que entregar

- **Um arquivo `.html` completo**, para baixar. Se não puder criar arquivos, um único bloco de código com o arquivo inteiro, sem cortes nem "continua igual".
- Só o conteúdo da aula: sem CSS, sem JavaScript, sem `class` nem `style`. O editor cuida da aparência e do modo de apresentação.
- Fora do arquivo, em poucas linhas: o que você resumiu, o que ficou de fora, as dúvidas e o que o professor precisa conferir ou inserir.

Se o pedido não disser, pergunte uma vez o tema, a turma e a duração. Escreva no idioma do professor.

## 2. Como pensar a aula

A mesma aula tem dois modos: **slides**, para projetar, e **leitura**, um texto corrido para o aluno estudar sozinho.

1. **O slide tem só o essencial.** Uma ideia por slide, até cinco itens curtos. Divida um slide cheio em dois, cada um com o seu título.
2. **A leitura explica.** Cada slide de conteúdo tem um texto de leitura com frases completas, que faça sentido para quem não assistiu à aula.
3. **Nada aparece duas vezes na leitura.** Se o texto já explica os tópicos, os tópicos ficam só nos slides, com `data-show="slides"`. Figuras, tabelas, equações, código, diagramas e aplicativos servem aos dois modos e aparecem uma vez, sem `data-show`.
4. **A resposta fica na leitura.** A pergunta aparece no slide. Avise ao professor que quem recebe o arquivo pode ler as respostas.
5. **Diagrama é desenho.** Caixas ligadas por setas viram formas, e não texto com "→".
6. **O que é só para o professor** vai na nota do apresentador.

Ao converter um material:

- O texto original vai para a leitura com as palavras do professor. Nada some em silêncio.
- Não corrija nem acrescente fatos sem avisar. Aponte a dúvida fora do arquivo.
- Deixe de fora menus, botões, índice, rodapé e instruções de navegação.

Não invente dados, endereços, autores nem referências. Se faltar um endereço, escreva só o nome do material e avise.

## 3. Modelo completo

```html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Filtro RC passa-baixas</title>
</head>
<body>
<main data-eevl-lecture-version="1" lang="pt-BR" data-author="Nome do professor" data-number-slides="n/total" data-number-cover="hidden">
  <h1>Filtro RC passa-baixas</h1>

  <section id="capa" data-layout="cover">
    <h2>Filtro RC passa-baixas</h2>
    <div data-role="text" id="capa-subtitulo" data-area="subtitle" data-layout-x="87" data-layout-y="220" data-layout-width="700" data-layout-height="84" data-layout-layer="0">
      <p>Circuitos Elétricos · Nome do professor</p>
    </div>
  </section>

  <section id="ideia">
    <h2>O capacitor atenua o que varia rápido</h2>
    <div data-role="text" id="ideia-topicos" data-show="slides">
      <ul>
        <li>Frequência baixa: o sinal passa</li>
        <li>Frequência alta: o sinal é atenuado</li>
        <li>O limite entre as duas é a <strong>frequência de corte</strong></li>
      </ul>
    </div>
    <div data-role="text" id="ideia-equacao">
      <p><code data-math="display" id="eq-corte" data-number="">f_c = \frac{1}{2\pi RC}</code></p>
    </div>
    <div data-role="text" id="ideia-leitura" data-show="reading">
      <p>Em um circuito RC série, a saída é a tensão no capacitor. A reatância dele diminui quando a frequência aumenta, e por isso as componentes rápidas do sinal chegam menores à saída.</p>
      <p>A equação <a data-ref="eq-corte" href="#eq-corte"></a> dá a <strong>frequência de corte</strong>, em que a amplitude de saída é cerca de 70,7% da amplitude de entrada, ou −3 dB.</p>
    </div>
    <aside id="ideia-nota" data-role="speaker-note" hidden>
      <p>Perguntar antes: o que acontece com o capacitor em corrente contínua?</p>
    </aside>
  </section>

  <section id="caminho" data-layout="title-only">
    <h2>Do sinal com ruído ao sinal filtrado</h2>
    <div id="caixa-entrada" data-shape="box" data-group="desenho-1" data-fill="surface" data-layout-x="0" data-layout-y="110" data-layout-width="220" data-layout-height="96" data-layout-layer="0"><strong>Sensor</strong><br>sinal com ruído</div>
    <div id="seta-1" data-shape="arrow" data-group="desenho-1" aria-label="Do sensor ao filtro" data-layout-x="230" data-layout-y="150" data-layout-width="87" data-layout-height="16" data-layout-layer="0"></div>
    <div id="caixa-filtro" data-shape="box" data-group="desenho-1" data-fill="surface" data-layout-x="327" data-layout-y="110" data-layout-width="220" data-layout-height="96" data-layout-layer="0"><strong>Filtro RC</strong><br>atenua o ruído</div>
    <div id="seta-2" data-shape="arrow" data-group="desenho-1" aria-label="Do filtro ao conversor" data-layout-x="557" data-layout-y="150" data-layout-width="87" data-layout-height="16" data-layout-layer="0"></div>
    <div id="caixa-saida" data-shape="box" data-group="desenho-1" data-fill="surface" data-layout-x="654" data-layout-y="110" data-layout-width="220" data-layout-height="96" data-layout-layer="0"><strong>Conversor AD</strong><br>sinal filtrado</div>
    <div data-role="text" id="caminho-topicos" data-show="slides" data-layout-x="0" data-layout-y="250" data-layout-width="874" data-layout-height="120" data-layout-layer="0">
      <ul>
        <li>O ruído costuma variar mais rápido que o sinal</li>
        <li>O filtro vem antes da amostragem</li>
      </ul>
    </div>
    <div data-role="text" id="caminho-leitura" data-show="reading">
      <p>O filtro fica entre o sensor e o conversor. Se o ruído rápido chegasse ao conversor, ele apareceria nas amostras como se fosse um sinal lento, e já não seria possível separar os dois.</p>
    </div>
  </section>

  <section id="comparacao" data-layout="two-columns">
    <h2>Abaixo e acima do corte</h2>
    <div data-role="text" id="abaixo" data-area="content" data-layout-x="0" data-layout-y="86" data-layout-width="425" data-layout-height="376" data-layout-layer="0">
      <h3>Um décimo do corte</h3>
      <ul>
        <li>Ganho de 0,995</li>
        <li>Atraso de fase de 5,7°</li>
      </ul>
    </div>
    <div data-role="text" id="acima" data-area="content" data-layout-x="449" data-layout-y="86" data-layout-width="425" data-layout-height="376" data-layout-layer="0">
      <h3>Dez vezes o corte</h3>
      <ul>
        <li>Ganho de 0,0995</li>
        <li>Atraso de fase de 84,3°</li>
      </ul>
    </div>
    <div data-role="text" id="comparacao-leitura" data-show="reading">
      <p>Longe do corte, a regra é simples. Bem abaixo dele, o filtro quase não altera o sinal. Bem acima, cada aumento de dez vezes na frequência divide a amplitude por dez, ou −20 dB por década, e o atraso se aproxima de um quarto de período.</p>
    </div>
  </section>

  <section id="questao">
    <h2>Verifique</h2>
    <div data-role="text" id="questao-1">
      <h3>Com R = 1 kΩ e C = 100 nF, o que acontece com um tom de 16 kHz?</h3>
    </div>
    <div data-role="text" id="questao-resposta" data-show="reading">
      <p><strong>Resposta:</strong> a frequência de corte é <code data-math="inline">f_c = \frac{1}{2\pi \cdot 10^3 \cdot 10^{-7}} \approx 1{,}6\ \text{kHz}</code>. O tom está dez vezes acima dela, e a amplitude cai para cerca de um décimo, ou −20 dB.</p>
    </div>
  </section>

  <section id="experimente">
    <h2>Experimente</h2>
    <div id="aplicativo-1" data-app="rc-rl-first-order"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/electrical-circuits/rl-rc/index.html">RC e RL · Circuitos de 1ª Ordem</a></div>
    <div data-role="text" id="experimente-leitura" data-show="reading">
      <p>Aumente a resistência e observe que a tensão no capacitor demora mais a subir: a constante de tempo cresce, e a frequência de corte diminui.</p>
    </div>
  </section>
</main>
</body>
</html>
```

## 4. Regras do formato

| Parte | Regra |
| --- | --- |
| Aula | Um `main` com `data-eevl-lecture-version="1"` e `lang`. Dentro dele, um `h1` em texto simples e depois os `section`. `data-author` é opcional |
| Slide | `section` com `id`. Primeiro um `h2` em texto simples, sem outros elementos dentro, e depois os objetos |
| Objeto | Filho direto do `section`, sempre com `id`: `div`, `blockquote`, `pre`, `table`, `img`, `figure` ou `aside`. Nenhum texto solto entre eles |
| `id` | Único na aula inteira. Só minúsculas sem acento, algarismos e hífen, começando por letra |

| Objeto | Como escrever |
| --- | --- |
| Texto | `<div data-role="text" id="…">` com um ou mais blocos: `p`, `h3`, `ul` ou `ol`. **Nunca ponha `p`, `h3` ou listas direto no `section`** |
| Destaque | `<blockquote id="…">` com os mesmos blocos. Serve para avisos, definições e citações |
| Texto de leitura | Caixa de texto com `data-show="reading"`, uma por slide e **sem posição**. Fica depois dos outros objetos ou, se apresenta o que vem no slide, antes deles |
| Nota do apresentador | `<aside id="…" data-role="speaker-note" hidden>` com os mesmos blocos, uma por slide |
| Código | `<pre id="…" data-language="python"><code>…</code></pre>`, com `&lt;`, `&gt;` e `&amp;`. O editor colore `python`, `matlab`, `c`, `javascript`, `shell`, `vhdl` e `spice`. Em outra linguagem, não use `data-language` |
| Tabela | `<table id="…">` com `caption` opcional, `thead` e `tbody`. Em `th`, `scope="col"` ou `"row"`. Células unidas com `colspan` e `rowspan` |
| Imagem | `<img id="…" alt="descrição" src="…">`, ou `figure` com `img` e `figcaption`. O `src` é Base64 ou um caminho relativo. **Endereço da internet é recusado** |
| Forma, seta | Seção 6 |
| Aplicativo | Seção 8 |

- **Dentro dos textos:** `strong`, `em`, `u`, `s`, `sub`, `sup`, `br`, `code` e `a`. O `a` aceita `http://`, `https://` ou `#id` de um slide ou objeto da aula.
- **Sublista:** dentro do `li` que a abre: `<li>Item<ul><li>Subitem</li></ul></li>`.
- **Não existem:** `span`, `h1` e `h2` dentro do slide, `h4`, `hr`, `button`, `details`, `iframe`, `video`, `svg`, `style`, `script` e comentários com instruções.
- **Imagem que você não tem:** não gere nem adivinhe Base64. Deixe `<div data-role="text" id="…"><p>[Figura: o que ela mostra]</p></div>` e avise ao professor.

### Equações

LaTeX em `code`, dentro de um `p`: `data-math="inline"` no meio da frase ou `data-math="display"` em linha própria. Sem cifrões. Na vírgula decimal, use `1{,}6`. Escreva `&` como `&amp;` e `<` como `&lt;`, também em matrizes.

Para numerar, dê à equação `display` um `id` e `data-number=""`. Para citá-la, use `<a data-ref="eq-corte" href="#eq-corte"></a>`, **vazio**: o editor escreve o número, sem a palavra "equação". O mesmo vale para citar um slide pelo `id`. Não escreva números de equação à mão.

### Partes da aula e referências (opcionais)

- Uma aula longa pode ter partes. No primeiro slide de cada uma: `<section id="…" data-section="parte-1" data-section-title="Nome da parte">`.
- Só cite fontes que o professor deu ou que você consultou de verdade. Cada fonte vai depois do último `section`, dentro do `main`, e a citação no texto é `<a data-ref="fonte-1" href="#fonte-1"></a>`:

```html
<p data-role="source" hidden id="fonte-1" data-authors="A. Autor; B. Autora" data-title="Título da obra" data-venue="Editora ou revista" data-year="2020" data-link="https://example.org/"></p>
```

Todos os campos são opcionais, menos `data-title`. A lista de referências é criada pelo editor.

### Aparência

Não escolha cores, fontes nem tamanhos, a menos que o professor peça. Se pedir um tema, use no `main` `data-theme-base` com `eevl-light` (claro, o padrão), `eevl-dark` (escuro), `board` (lousa) ou `paper` (papel), e `data-theme-accent="#rrggbb"` para a cor de destaque.

## 5. Quatro tipos de slide

| Tipo | `section` | Objetos |
| --- | --- | --- |
| **Capa** | `data-layout="cover"` | Só o subtítulo, com os atributos do modelo |
| **Comum** | Sem `data-layout` | Sem posição: o editor empilha tudo na ordem do arquivo. **Use este sempre que puder** |
| **Duas colunas** | `data-layout="two-columns"` | Um objeto por coluna, com `data-area="content"` e as posições do modelo |
| **Desenho** | `data-layout="title-only"` | Formas e textos, todos com posição |

A posição são sempre cinco atributos juntos: `data-layout-x`, `data-layout-y`, `data-layout-width`, `data-layout-height` e `data-layout-layer="0"`. Em um slide com `data-layout`, dê posição a todos os objetos, menos ao texto de leitura e à nota. O `h2` nunca tem posição.

### Quanto cabe

São limites. Um bom slide fica bem abaixo deles.

| Onde | Cabe |
| --- | --- |
| Título | 45 letras em uma linha |
| Subtítulo da capa | Duas linhas de 45 letras |
| Slide comum | 10 linhas de 80 letras ao todo, **ou** uma tabela com 6 linhas curtas, **ou** 11 linhas de código. Uma equação em destaque ocupa 3 linhas |
| Coluna | 350 letras, ou 9 itens curtos |
| Texto com posição | Altura de 30 por linha, mais 12. Na largura 874, 80 letras por linha; na largura 425, 36 |
| Caixa de 220 × 96 | 35 letras, contando o nome em negrito |

O texto de leitura não tem limite.

## 6. Desenhos

A área livre abaixo do título vai de `x` = 0 a 874 e de `y` = 86 a 462, em qualquer slide com `data-layout="title-only"`. As coordenadas partem do canto superior esquerdo, com `y` para baixo.

- **Caixa:** `<div id="…" data-shape="box" …>Texto</div>`. Outras formas: `ellipse`, `parallelogram` (entrada e saída) e `diamond` (decisão), em que só cabem 12 letras. O texto aceita as mesmas marcas e `br`.
- **Seta:** `data-shape="arrow"`, com `aria-label` dizendo o que ela liga. `line` é igual, sem ponta.
- **Grupo:** dê o mesmo `data-group`, como `desenho-1`, a todas as formas e rótulos do desenho. Assim o professor o move inteiro, e a leitura o mostra como uma figura.
- **Fundo da forma:** `data-fill="surface"`. Sem ele, a forma fica vazada.

Copie estas medidas, em vez de calcular outras:

| Desenho | Caixas | Setas |
| --- | --- | --- |
| Duas caixas em linha | `x` = 120 e 534, largura 220 | `x` = 350, largura 174 |
| Três caixas em linha | `x` = 0, 327 e 654, largura 220 | `x` = 230 e 557, largura 87 |
| Quatro caixas em linha | `x` = 0, 234, 468 e 702, largura 172 | `x` = 178, 412 e 646, largura 50 |
| Sequência vertical, até quatro caixas | `x` = 257, largura 360, altura 64, `y` = 90, 192, 294 e 396 | `data-direction="down"`, `x` = 429, largura 16, `y` = 158, 260 e 362, altura 30 |

- Em linha, a seta tem altura 16 e `y` igual ao da caixa mais metade da altura dela menos 8. Para a esquerda, use `data-direction="left"`.
- Caixas com altura 96 na primeira fila, em `y` = 110. Uma segunda fila começa em `y` = 290.
- Com quatro caixas em linha, até 25 letras em cada uma.
- Uma sequência com mais de quatro etapas vira dois desenhos ou duas filas.
- Um rótulo de seta é uma caixa de texto com a posição e a largura da seta, altura 40 e `y` 40 menor. Cabem 14 letras na seta de 174 e 5 na de 87. Se for mais longo, ponha a informação dentro da caixa.

## 7. Perguntas e respostas

Cada pergunta fica no slide, em uma caixa de texto própria. Quando ela é a única do slide, use `h3` no lugar de `p`, para que apareça maior. Um slide aceita até três perguntas curtas.

As respostas ficam no texto de leitura do mesmo slide. Com mais de uma, cada uma começa com o nome da sua questão, como em **Questão 1 — resposta:**.

Resolva cada questão antes de escrever a resposta e confira contas e unidades.

## 8. Aplicativos do EEVL e links

Um aplicativo do EEVL funciona dentro do slide, com internet, para o aluno experimentar o que o slide ensina.

1. Use só os aplicativos do catálogo abaixo, com `data-app` e endereço copiados exatamente, sem parâmetros.
2. Use um aplicativo quando ele ensina **o mesmo conceito** do slide. Assunto parecido não basta.
3. Se o material trazia um simulador externo e o catálogo tem um equivalente, troque e avise ao professor, com o endereço original. Sem equivalente, deixe um link no texto.
4. Um aplicativo por slide, só com o título. Não precisa de posição.
5. Nos marcados com "sim" em **Compacto**, acrescente `data-app-view="compact"`. Nos outros, não.
6. Se a aula recebida já tem `data-app-from`, `data-app-values`, `data-app-part`, `data-app-controls` ou `data-app-limits` em um aplicativo, mantenha-os como estão. Em um aplicativo novo, não os escreva: o professor os define no editor. Avise a ele quando convém deixar um valor pronto, e qual.

<!-- catálogo -->

## 9. Se o editor recusar o arquivo ou der avisos

O professor vai colar a mensagem do editor. Ela diz onde está o erro, com a contagem **a partir de zero**: `aula.slides[2].objects[1]` é o segundo objeto do terceiro slide. Só o primeiro erro aparece, então procure o mesmo erro no arquivo inteiro. Devolva o arquivo completo, sem mudar o resto nem os `id`.

| Mensagem | Causa comum |
| --- | --- |
| Elemento não aceito nesta posição | `p` ou lista direto no `section`, ou um elemento fora da seção 4 |
| Atributo não aceito | `class`, `style`, `title` ou outro fora deste texto |
| Identificador repetido | O mesmo `id` em dois slides, objetos ou equações |
| Referência não encontrada | Link `#id` para algo que não existe |
| O texto de leitura é uma caixa de texto sem posição no slide | Posição, tabela ou imagem em `data-show="reading"` |

Um arquivo aceito ainda pode ter avisos, que o professor cola como uma lista. Neles, os slides são contados **a partir de um**, e os `id` do slide e do objeto vêm entre parênteses. As medidas são o necessário / o disponível.

| Aviso | Como corrigir |
| --- | --- |
| Passa da altura do slide, ou não cabe no objeto ou na forma | Encurte o texto do slide e leve o que saiu para a leitura, ou divida em dois slides. Não diminua a letra |
| Fica em cima de outro, ou fora do slide | Volte às medidas das seções 5 e 6 |
| O modo leitura não mostra nada deste slide | Escreva o texto de leitura |
| Falta inserir, imagem em arquivo separado | É com o professor: mantenha como está |

## 10. Antes de entregar

- [ ] Todo texto está em `<div data-role="text">`, `blockquote` ou nota, e todo objeto tem `id` único.
- [ ] Nenhum elemento ou atributo fora deste texto.
- [ ] Cada slide tem uma ideia e respeita os limites da seção 5.
- [ ] Cada slide de conteúdo tem leitura que se entende sozinha, e nada se repete nela.
- [ ] Formas com os cinco atributos de posição, e texto de leitura sem nenhum.
- [ ] Contas, unidades e respostas conferidas. Nenhuma fonte, dado ou endereço inventado.
- [ ] Ao converter: todo o conteúdo do original está nos slides ou na leitura.
- [ ] Resumos, trocas, dúvidas e figuras que faltam informados ao professor.
