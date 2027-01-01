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
4. **O aluno responde na aula.** Uma pergunta com resposta é uma questão (seção 7), que ele resolve e confere sozinho nos dois modos.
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
    <div data-role="question" data-question="choice" data-shuffle="true" id="questao-tom">
      <div data-part="statement"><p>Com R = 1 kΩ e C = 100 nF, o que acontece com um tom de 16 kHz?</p></div>
      <ol data-part="options">
        <li data-grade="100"><p>A amplitude cai para cerca de um décimo</p></li>
        <li><p>A amplitude cai para 71%</p><div data-part="feedback" hidden><p>Isso acontece na frequência de corte, em 1,6 kHz.</p></div></li>
        <li><p>Quase nada muda</p><div data-part="feedback" hidden><p>Isso acontece bem abaixo da frequência de corte.</p></div></li>
      </ol>
      <div data-part="solution" hidden><p>A frequência de corte é <code data-math="inline">f_c = \frac{1}{2\pi \cdot 10^3 \cdot 10^{-7}} \approx 1{,}6\ \text{kHz}</code>. O tom está dez vezes acima dela, e a amplitude cai para cerca de um décimo, ou −20 dB.</p></div>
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
| Texto | `<div data-role="text" id="…">` com um ou mais blocos: `p`, `h3`, `ul` ou `ol`. Um texto de leitura longo pode ter `h4` e `h5` abaixo do `h3`. **Nunca ponha `p`, `h3` ou listas direto no `section`** |
| Destaque | `<blockquote id="…">` com os mesmos blocos. Serve para avisos, definições e citações |
| Texto de leitura | Caixa de texto com `data-show="reading"`, uma por slide e **sem posição**. Fica depois dos outros objetos ou, se apresenta o que vem no slide, antes deles |
| Nota do apresentador | `<aside id="…" data-role="speaker-note" hidden>` com os mesmos blocos, uma por slide |
| Narração | Só se o professor pedir: `<aside data-role="narration" hidden>` com `p` de texto simples, sem `id`, no fim do slide. É o que será dito, e a legenda. Escreva para ser ouvido: símbolos e unidades por extenso. **Não escreva `audio`**: o professor escolhe o MP3 no editor |
| Código | `<pre id="…" data-language="python"><code>…</code></pre>`, com `&lt;`, `&gt;` e `&amp;`. O editor colore `python`, `matlab`, `c`, `javascript`, `shell`, `vhdl` e `spice`. Em outra linguagem, não use `data-language` |
| Tabela | `<table id="…">` com `caption` opcional, `thead` e `tbody`. Em `th`, `scope="col"` ou `"row"`. Células unidas com `colspan` e `rowspan` |
| Imagem | `<img id="…" alt="descrição" src="…">`, ou `figure` com `img` e `figcaption`. O `src` é Base64 ou um caminho relativo. **Endereço da internet é recusado** |
| Forma, seta | Seção 6 |
| Questão | Seção 7 |
| Aplicativo | Seção 8 |

- **Dentro dos textos:** `strong`, `em`, `u`, `s`, `sub`, `sup`, `br`, `code` e `a`. O `a` aceita `http://`, `https://` ou `#id` de um slide ou objeto da aula.
- **Sublista:** dentro do `li` que a abre: `<li>Item<ul><li>Subitem</li></ul></li>`.
- **Não existem:** `span` (a não ser em uma lacuna ou em um parâmetro, seção 7), `h1` e `h2` dentro do slide, `h4`, `hr`, `button`, `details`, `iframe`, `video`, `svg`, `style`, `script` e comentários com instruções.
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
| Questão | Enunciado de 3 linhas e 4 alternativas de uma linha, só ela no slide |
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

## 7. Questões para o aluno responder

O aluno responde na própria aula e recebe um comentário na hora. Cada questão é um objeto, com `data-role="question"` e o tipo em `data-question`. Copie a estrutura do exemplo do tipo:

```html
<div data-role="question" data-question="choice" id="questao-escolha">
  <div data-part="statement"><p>Com a saída no capacitor, o circuito RC série é um filtro:</p></div>
  <ol data-part="options">
    <li data-grade="100"><p>Passa-baixas</p></li>
    <li><p>Passa-altas</p><div data-part="feedback" hidden><p>Isso acontece com a saída no resistor.</p></div></li>
    <li><p>Rejeita-faixa</p></li>
  </ol>
  <div data-part="solution" hidden><p>Em frequências altas, o capacitor quase curto-circuita a saída.</p></div>
</div>

<div data-role="question" data-question="truefalse" data-answer="false" id="questao-vf">
  <div data-part="statement"><p>Em corrente contínua e regime permanente, o capacitor ideal conduz.</p></div>
  <div data-part="solution" hidden><p>Com tensão constante, a corrente do capacitor é zero.</p></div>
</div>

<div data-role="question" data-question="numeric" data-units="Hz=1 kHz=0.001" id="questao-numero">
  <div data-part="statement"><p>Qual é a frequência de corte com R = 1 kΩ e C = 100 nF?</p></div>
  <ul data-part="answers" hidden>
    <li data-value="1591.55" data-relative-tolerance="0.02"></li>
    <li data-value="10000" data-relative-tolerance="0.02" data-grade="0"><div data-part="feedback"><p>Esta é a frequência em rad/s.</p></div></li>
  </ul>
  <div data-part="hint" hidden><p>Comece pela constante de tempo.</p></div>
  <div data-part="solution" hidden><p><code data-math="display">f_c = \frac{1}{2\pi RC} \approx 1{,}59\ \text{kHz}</code></p></div>
</div>

<div data-role="question" data-question="short" id="questao-curta">
  <div data-part="statement"><p>Que componente armazena energia no campo elétrico?</p></div>
  <ul data-part="answers" hidden><li data-value="capacitor"></li><li data-value="condensador"></li></ul>
</div>

<div data-role="question" data-question="matching" data-shuffle="true" id="questao-pares">
  <div data-part="statement"><p>Ligue cada grandeza à sua unidade.</p></div>
  <dl data-part="pairs" hidden>
    <dt><p>Capacitância</p></dt><dd><p>farad</p></dd>
    <dt><p>Indutância</p></dt><dd><p>henry</p></dd>
    <dt></dt><dd><p>tesla</p></dd>
  </dl>
</div>

<div data-role="question" data-question="essay" id="questao-texto">
  <div data-part="statement"><p>Explique por que o filtro vem antes da amostragem.</p></div>
  <ul data-part="rubric">
    <li data-points="3"><p>Explica o que acontece com uma componente acima de metade da taxa.</p></li>
    <li data-points="1"><p>Escreve com clareza.</p></li>
  </ul>
  <div data-part="solution" hidden><p>Depois da amostragem, uma componente rápida pode aparecer como uma lenta, e as duas não se separam mais.</p></div>
</div>

<div data-role="question" data-question="cloze" id="questao-lacunas">
  <div data-part="statement"><p>Um filtro <span data-gap="tipo"></span> de primeira ordem atenua <span data-gap="ganho"></span> por década.</p></div>
  <div data-part="gap" data-name="tipo" data-gap-type="choice" hidden>
    <ol data-part="options"><li data-grade="100"><p>passa-baixas</p></li><li><p>ideal</p></li></ol>
  </div>
  <div data-part="gap" data-name="ganho" data-gap-type="numeric" data-units="dB" hidden>
    <ul data-part="answers"><li data-value="20" data-tolerance="0.5"></li></ul>
  </div>
</div>

<div data-role="question" data-question="calculated" id="questao-calculada">
  <div data-part="statement"><p>Calcule a frequência de corte com R = <span data-parameter="R"></span> Ω e C = <span data-parameter="C"></span> nF.</p></div>
  <ul data-part="parameters" hidden>
    <li data-name="R" data-min="100" data-max="1000" data-step="100"></li>
    <li data-name="C" data-min="10" data-max="220" data-step="10"></li>
  </ul>
  <pre data-part="script" hidden><code>function fc = resposta(R, C)
  fc = 1/(2*pi*R*C*1e-9);
end</code></pre>
  <ul data-part="answers" hidden>
    <li data-name="fc" data-relative-tolerance="0.02" data-units="Hz=1 kHz=0.001"><p>Frequência de corte</p></li>
  </ul>
</div>

<div data-role="question" data-question="calculated-choice" data-units="V" data-digits="3" id="questao-calculada-escolha">
  <div data-part="statement"><p>Um divisor com R1 = <span data-parameter="R1"></span> Ω e R2 = <span data-parameter="R2"></span> Ω recebe 12 V. Qual é a tensão em R2?</p></div>
  <ul data-part="parameters" hidden>
    <li data-name="R1" data-min="100" data-max="900" data-step="100"></li>
    <li data-name="R2" data-min="150" data-max="950" data-step="100"></li>
  </ul>
  <pre data-part="script" hidden><code>function [certa, erradas] = resposta(R1, R2)
  certa = 12*R2/(R1 + R2);
  erradas = [12*R1/(R1 + R2), 12*R2/R1];
end</code></pre>
</div>

<div data-role="question" data-question="algorithm" data-cases="20" id="questao-algoritmo">
  <div data-part="statement"><p>Escreva a função <code>resposta(a, n)</code>, que calcula a raiz quadrada de <code>a</code> com <code>n</code> passos do método de Newton, a partir de <code>x = a</code>.</p></div>
  <ul data-part="parameters" hidden>
    <li data-name="a" data-min="1" data-max="100" data-step="0.5"></li>
    <li data-name="n" data-min="0" data-max="8" data-step="1"></li>
  </ul>
  <pre data-part="script" hidden><code>function x = resposta(a, n)
  x = a;
  for k = 1:n
    x = (x + a/x)/2;
  end
end</code></pre>
  <ul data-part="answers" hidden>
    <li data-name="x" data-relative-tolerance="0.000001"></li>
  </ul>
</div>
```

| Regra | Como escrever |
| --- | --- |
| Textos | Enunciado, alternativas, pares, comentários, pistas e solução contêm blocos: `p`, `h3`, `h4`, `h5`, `ul`, `ol`, `pre`, `img` ou `figure`. **Nunca texto solto** |
| Alternativas | De 2 a 20. A certa tem `data-grade="100"`. Para marcar várias, use `data-multiple="true"` e porcentagens que somem 100 |
| Ordem | `data-shuffle="true"` embaralha. Não use se uma alternativa cita outra, como "todas as anteriores" |
| Números | Ponto decimal e sem unidade em `data-value`. Dê sempre uma tolerância: `data-tolerance` (na unidade da resposta) ou `data-relative-tolerance` (`0.02` é 2%) |
| Unidades | A primeira é a da resposta. Nas outras, o número é quantas delas equivalem a uma da resposta: 1 Hz são `0.001` kHz |
| Resposta curta | Escreva cada variação aceita, também sem acento. Maiúsculas não importam |
| Valores sorteados | `calculated` e `calculated-choice` dão valores diferentes a cada aluno. Cada parâmetro aparece no enunciado em um `span` vazio com `data-parameter`, fora das equações |
| Script | EEVL Scripts (sintaxe do MATLAB). A função se chama `resposta` e recebe os parâmetros na ordem da lista. Em `calculated`, devolve uma saída por `li` de `answers`. Em `calculated-choice`, devolve `[certa, erradas]`, com `erradas` em um vetor de 1 a 9 números. Só cálculo: sem `rand`, figuras, arquivos nem `input` |
| Exercício com algoritmo | Em `algorithm`, o aluno escreve a função, e a aula a compara com a do `script`. O enunciado diz o nome `resposta`, as entradas e as saídas, sem `data-parameter`. Cada saída é um `li` de `answers`, vazio, com o nome e a tolerância, e pode ser vetor ou matriz. `data-cases` vai de 1 a 1000. Use quando o objetivo é programar um método |
| Comentário | `feedback` no fim da alternativa ou da resposta errada, dizendo qual foi o erro provável |
| Pistas e solução | `hint` aparece depois de cada erro, um por vez. `solution` explica a resposta, e é obrigatória na dissertativa |
| Tentativas | Sem limite. `data-attempts="3"` só se o professor pedir |
| Nota | Todas as questões valem o mesmo. Só se o professor pedir: `data-weight="2"` vale o dobro, `data-weight="0"` é só para praticar, e `data-penalty="25"` tira 25% por erro. Não valem na dissertativa |
| Um passo de cada vez | `data-appear="object"` faz a questão esperar um clique. `items` não vale aqui |

- **Uma questão por slide.** O comentário e a solução aparecem abaixo dela e precisam de espaço. Prefira enunciados de até 3 linhas.
- A questão já aparece na leitura. **Não repita** a resposta em um texto de leitura.
- Prefira os tipos que a aula corrige sozinha. Deixe a dissertativa para o que pede explicação.
- Nas alternativas erradas, use erros que os alunos cometem de verdade.
- Resolva cada questão antes de escrever o gabarito, e confira contas, unidades e tolerância.
- Os critérios de uma dissertativa (`data-part="rubric"`) são opcionais, e o aluno os lê antes de responder: diga o que será avaliado, sem dar a resposta. Os pontos servem à autoavaliação e não entram na nota.
- Avise ao professor que a aula não mostra nota ao aluno, e que quem abre o código do arquivo consegue ler o gabarito.
- Uma pergunta para a turma discutir, sem resposta escrita, continua em uma caixa de texto.
- Se a aula recebida tem `data-lesson-id` no `main`, mantenha-o. Em uma aula nova, não o escreva.

## 8. Aplicativos do EEVL e links

Um aplicativo do EEVL funciona dentro do slide, com internet, para o aluno experimentar o que o slide ensina.

1. Use só os aplicativos do catálogo abaixo, com `data-app` e endereço copiados exatamente, sem parâmetros.
2. Use um aplicativo quando ele ensina **o mesmo conceito** do slide. Assunto parecido não basta.
3. Se o material trazia um simulador externo e o catálogo tem um equivalente, troque e avise ao professor, com o endereço original. Sem equivalente, deixe um link no texto.
4. Um aplicativo por slide, só com o título. Não precisa de posição.
5. Nos marcados com "sim" em **Compacto**, acrescente `data-app-view="compact"`. Nos outros, não.
6. Se a aula recebida já tem `data-app-from`, `data-app-values`, `data-app-part`, `data-app-controls` ou `data-app-limits` em um aplicativo, mantenha-os como estão. Em um aplicativo novo, não os escreva: o professor os define no editor. Avise a ele quando convém deixar um valor pronto, e qual.

<!-- catálogo -->

### Simulação do FastSim em partes

Quando o professor manda um modelo `.evlm` do EEVL FastSim, ou pede uma simulação de circuito que o aluno possa rodar, a simulação pode entrar em partes, cada uma como um objeto do slide e até em slides diferentes: o circuito (`circuit`), uma figura (`figure`, com `data-sim-figure` de 1 a 99), a workspace (`workspace`, com `data-sim-vars` opcional, nomes separados por um espaço) e os parâmetros (`params`). Todas as partes da mesma simulação ficam ligadas na apresentação.

Quando o professor quer só o desenho do circuito, sem simular, não escreva simulação: ele insere o desenho, uma imagem vetorial, a partir do arquivo, na aba Arquivos do editor. No lugar dele, deixe o marcador de imagem que você não tem, como `[Figura: circuito RC, do arquivo rc.evlm]`, e avise o professor.

1. Escreva a simulação **uma vez**, num `script` depois do último slide, dentro de `main`. O conteúdo é JSON numa linha: `version` 1, `app` `"fast-sim"`, `model` com o texto do `.evlm` e `figures` `null`. No texto do modelo, cada quebra de linha vira `\n`, cada aspa vira `\"`, e cada `<` vira `\u003c`.
2. Cada parte é um `div` com `data-sim` (o `id` do `script`), `data-sim-part` e um único link para o FastSim, copiado exatamente.
3. Use o modelo que o professor mandou, sem mudar. Se precisar escrever um, siga o [guia do .evlm para IAs](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/main/docs/evlm/AI-GUIDE.md) e avise o professor para conferir o modelo.
4. Não escreva gráficos nem resultados. Avise o professor para abrir a parte no editor e usar **Preparar início do slide**: ele simula e salva os gráficos, e o slide passa a abrir com eles.

```html
<section id="slide-degrau">
  <h2>Resposta ao degrau</h2>
  <div id="parte-circuito" data-sim="simulacao-1" data-sim-part="circuit"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/">EEVL FastSim</a></div>
  <div id="parte-grafico" data-sim="simulacao-1" data-sim-part="figure" data-sim-figure="1"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/">EEVL FastSim</a></div>
</section>
<script data-role="simulation" data-sim-app="fast-sim" id="simulacao-1" type="application/json">{"version":1,"app":"fast-sim","model":"evlm 1\nmodel rc_degrau\n  parameters\n    R = param(1e3, unit='ohm', label='Resistência')\n    C = param(1e-6, unit='F', label='Capacitância')\n  end\n  netlist\n    REF = constant(y=u, value=1)\n    V1 = vcontrolled(p=a, n=gnd, u=u)\n    R1 = resistor(p=a, n=vc, R=R)\n    C1 = capacitor(p=vc, n=gnd, C=C)\n    VM = voltmeter(p=vc, n=gnd, v=y)\n    P1 = probe(u=y, name='vc')\n  end\n  simulation = transient(tStop=0.005, dt=1e-6)\nend\n","figures":null}</script>
```

### Simulação do EEVL Scripts em partes

Um script do EEVL Scripts (`.evls` ou `.m`, na sintaxe do MATLAB) entra em partes do mesmo jeito, quando o professor o manda ou pede um cálculo que o aluno possa editar e rodar no slide. As partes são o código (`code`), uma figura (`figure`, com `data-sim-figure`: as figuras contam na ordem dos seus números, `figure(1)`, `figure(2)`) e a workspace (`workspace`, com `data-sim-vars` opcional). A workspace mostra só as variáveis que o script exibe, numa linha sem `;` no fim.

1. Escreva a simulação **uma vez**, num `script` depois do último slide, com `data-sim-app="scripts"`. O conteúdo é JSON numa linha: `version` 1, `app` `"scripts"`, `model` com o texto do script e `figures` `null`, com as mesmas trocas do texto do modelo (`\n`, `\"` e `\u003c`).
2. Cada parte é um `div` com `data-sim`, `data-sim-part` e um único link para o EEVL Scripts, copiado exatamente. O `id` da simulação é diferente do de outra simulação da aula.
3. Use o script que o professor mandou, sem mudar. Se precisar escrever um, use só funções comuns do MATLAB, numere as figuras com `figure(1)`, `figure(2)` e avise o professor para conferir.
4. Não escreva gráficos nem resultados. Avise o professor para usar **Preparar início do slide**: ele roda o script com **Run** e salva.

```html
<section id="slide-parabola">
  <h2>Uma parábola</h2>
  <div id="parte-codigo" data-sim="simulacao-2" data-sim-part="code"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/scripts/">EEVL Scripts</a></div>
  <div id="parte-parabola" data-sim="simulacao-2" data-sim-part="figure" data-sim-figure="1"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/scripts/">EEVL Scripts</a></div>
</section>
<script data-role="simulation" data-sim-app="scripts" id="simulacao-2" type="application/json">{"version":1,"app":"scripts","model":"a = 2\nt = linspace(-1, 1, 101);\ny = a*t.^2;\nfigure(1); plot(t, y); grid on; title('y = a t^2');\n","figures":null}</script>
```

## 9. Se o editor recusar o arquivo ou der avisos

O professor vai colar a mensagem do editor. Ela diz onde está o erro, com a contagem **a partir de zero**: `aula.slides[2].objects[1]` é o segundo objeto do terceiro slide. Só o primeiro erro aparece, então procure o mesmo erro no arquivo inteiro. Devolva o arquivo completo, sem mudar o resto nem os `id`.

| Mensagem | Causa comum |
| --- | --- |
| Elemento não aceito nesta posição | `p` ou lista direto no `section`, ou um elemento fora da seção 4 |
| Atributo não aceito | `class`, `style`, `title` ou outro fora deste texto |
| Identificador repetido | O mesmo `id` em dois slides, objetos ou equações |
| Referência não encontrada | Link `#id` para algo que não existe |
| Atributo não aceito nesta parte, parte não aceita, falta a parte | Questão diferente do exemplo do seu tipo, na seção 7 |
| O texto de leitura é uma caixa de texto sem posição no slide | Posição, tabela ou imagem em `data-show="reading"` |

Um arquivo aceito ainda pode ter avisos, que o professor cola como uma lista. Neles, os slides são contados **a partir de um**, e os `id` do slide e do objeto vêm entre parênteses. As medidas são o necessário / o disponível.

| Aviso | Como corrigir |
| --- | --- |
| Passa da altura do slide, ou não cabe no objeto ou na forma | Encurte o texto do slide e leve o que saiu para a leitura, ou divida em dois slides. Não diminua a letra |
| Fica em cima de outro, ou fora do slide | Volte às medidas das seções 5 e 6 |
| O modo leitura não mostra nada deste slide | Escreva o texto de leitura |
| Questão numérica sem tolerância | Dê uma tolerância, a não ser que só o número exato sirva |
| Resposta que nunca é usada | Outra antes dela já aceita o mesmo: troque a ordem ou retire uma |
| Questão sem solução nem comentário | Escreva a solução |
| Falta inserir, imagem em arquivo separado | É com o professor: mantenha como está |

## 10. Antes de entregar

- [ ] Todo texto está em `<div data-role="text">`, `blockquote` ou nota, e todo objeto tem `id` único.
- [ ] Nenhum elemento ou atributo fora deste texto.
- [ ] Cada slide tem uma ideia e respeita os limites da seção 5.
- [ ] Cada slide de conteúdo tem leitura que se entende sozinha, e nada se repete nela.
- [ ] Formas com os cinco atributos de posição, e texto de leitura sem nenhum.
- [ ] Cada questão tem a estrutura do exemplo do seu tipo, um gabarito e um comentário ou uma solução.
- [ ] Contas, unidades, respostas e tolerâncias conferidas. Nenhuma fonte, dado ou endereço inventado.
- [ ] Ao converter: todo o conteúdo do original está nos slides ou na leitura.
- [ ] Resumos, trocas, dúvidas e figuras que faltam informados ao professor.
