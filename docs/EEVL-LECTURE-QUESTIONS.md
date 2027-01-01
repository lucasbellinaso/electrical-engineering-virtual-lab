# EEVL Lecture — formato das questões (L11a)

**Estado: os sete tipos sem script, as duas [calculadas](#questões-com-script) e o [exercício com algoritmo](#exercício-com-algoritmo) funcionam** no arquivo salvo, ao apresentar e no [formulário do editor](#formulário-do-editor). O [script oculto](#script-oculto) já roda para o aluno, e o editor cria, abre, troca e tira a senha. As decisões de uso estão no [plano, seção 7.6](EEVL-LECTURE-PLAN.md#76-atividades-de-fixação-e-laboratório-proposta), e a discussão na [issue #866](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/issues/866). Aqui fica como cada questão é escrita no HTML da aula e como é conferida.

As questões servem ao estudo, e a aula não mostra nota ao aluno. Ela calcula uma, formativa, para ser levada ao Moodle: as regras estão em [Nota da aula](EEVL-LECTURE-SCORE.md). Quem recebe o arquivo consegue ler o gabarito.

## Estrutura

Uma questão é um objeto do slide, como uma caixa de texto. O tipo está em `data-question`, e cada pedaço tem um `data-part`:

```html
<div data-role="question" data-question="numeric" data-units="Hz=1 kHz=0.001" data-attempts="3" id="questao-corte">
  <div data-part="statement">
    <p>Qual é a frequência de corte com <code data-math="inline">R = 1\ \text{k}\Omega</code> e <code data-math="inline">C = 100\ \text{nF}</code>?</p>
  </div>
  <ul data-part="answers" hidden>
    <li data-value="1591.55" data-relative-tolerance="0.01"></li>
    <li data-value="10000" data-relative-tolerance="0.01" data-grade="0">
      <div data-part="feedback"><p>Esta é a frequência em rad/s. Falta dividir por <code data-math="inline">2\pi</code>.</p></div>
    </li>
  </ul>
  <div data-part="hint" hidden><p>A frequência de corte depende só do produto RC.</p></div>
  <div data-part="solution" hidden><p><code data-math="display">f_c = \frac{1}{2\pi RC} \approx 1{,}59\ \text{kHz}</code></p></div>
</div>
```

| Parte | Conteúdo | Quantas |
| --- | --- | --- |
| `statement` | Enunciado. É sempre a primeira | Uma, obrigatória |
| `options`, `answers`, `pairs`, `gap`, `parameters`, `script`, `starter` | Depende do [tipo](#tipos) | Conforme o tipo |
| `hint` | Pista. Depois de cada erro aparece mais uma, na ordem | Várias |
| `feedback` | Comentário. Dentro de uma alternativa ou resposta, vale para ela. Direto na questão, `data-when` diz quando: `correct`, `partial` ou `incorrect`. O de uma alternativa ou resposta fica no fim dela | Uma de cada |
| `rubric` | [Critérios de avaliação](#critérios-de-avaliação), só na dissertativa | Uma, opcional |
| `solution` | Resposta comentada | Uma. Obrigatória na dissertativa |

- **`hidden`** está em toda parte que o aluno não vê de início, só no elemento mais externo. Assim, sem JavaScript, o arquivo mostra o enunciado e as alternativas, sem o gabarito. O serializador escreve o atributo, e o leitor aceita a falta dele.
- **Blocos.** Enunciado, alternativas, pares, pistas, comentários e solução aceitam `p`, `h3`, `h4`, `h5`, `ul`, `ol`, `pre`, `img` e `figure`, com as marcas de texto, as equações e as regras de imagem do [formato](EEVL-LECTURE-FORMAT.md#objetos-e-marcação). Texto solto é recusado, como na caixa de texto. Uma tabela de dados fica em outro objeto do slide. Só o enunciado tem equação com `id`: o aluno veria um salto na numeração.
- **Objeto.** Valem `id`, posição, `data-area`, `data-group`, `data-show`, `data-appear="object"`, fonte e tamanho, como nas caixas de texto.
- **Nome opcional.** `data-title` identifica a questão no editor e na exportação. O aluno não o vê.

### Atributos comuns

| Atributo | Valores | Sem ele |
| --- | --- | --- |
| `data-attempts` | Inteiro de 1 a 20 | Sem limite |
| `data-reveal` | Quando a solução aparece: `done` (acertou, acabaram as tentativas ou o aluno pediu), `check` (depois de cada conferência) ou `never` | `done` |
| `data-shuffle` | `true`: embaralha alternativas ou a segunda coluna | Ordem do arquivo |
| `data-weight` | Peso na [nota da aula](EEVL-LECTURE-SCORE.md), inteiro de 0 a 100. Com 0, a questão é só para praticar | 1 |
| `data-penalty` | Desconto por erro, em % da questão, inteiro de 0 a 100 | 0 |

Pedir a solução encerra a questão até o aluno recomeçar. Junto da solução aparece a resposta certa do gabarito, mesmo que a parte `solution` não exista. Uma resposta vazia ou um número que não pode ser lido não gasta tentativa, nem conferir de novo a mesma resposta, mesmo que tenha sido mudada e voltado ao que era. Numa questão com script, mudar a resposta durante o cálculo cancela a conferência: a tentativa só vale para o que estava escrito no clique.

## Tipos

| `data-question` | Tipo | Partes próprias | Etapa |
| --- | --- | --- | --- |
| `choice` | Múltipla escolha, uma ou várias | `options` | L11b |
| `truefalse` | Verdadeiro ou falso | — | L11b |
| `numeric` | Numérica | `answers` | L11b |
| `short` | Resposta curta | `answers` | L11b |
| `matching` | Associação | `pairs` | L11b |
| `essay` | Dissertativa | `rubric`, opcional | L11b, L11m.0 |
| `cloze` | Lacunas | `gap` | L11b |
| `calculated` | Calculada | `parameters`, `script`, `answers` | L11f |
| `calculated-choice` | Múltipla escolha calculada | `parameters`, `script` | L11f |
| `algorithm` | Exercício com algoritmo | `parameters`, `script`, `answers`, `starter` | L11h |

### Resultado e nota parcial

`data-grade` é a porcentagem de uma alternativa ou resposta, de −100 a 100, como no Moodle. Em `options`, a falta vale 0. Em `answers`, vale 100.

O aluno vê só **certo**, **parcialmente certo** ou **errado**. O número entra na [nota da aula](EEVL-LECTURE-SCORE.md), que só aparece dentro do Moodle. Certo é 99,99 ou mais, porque três partes de 33,33333 não somam 100. Errado é 0,01 ou menos. O mesmo vale para o sinal ao lado de cada resposta: ✓, um círculo pela metade ou ✗, com o nome para o leitor de tela.

### Múltipla escolha

```html
<div data-role="question" data-question="choice" data-shuffle="true" id="questao-tipo">
  <div data-part="statement"><p>Com a saída no capacitor, o circuito RC série é um filtro:</p></div>
  <ol data-part="options">
    <li data-grade="100"><p>Passa-baixas</p></li>
    <li>
      <p>Passa-altas</p>
      <div data-part="feedback" hidden><p>Isso acontece com a saída no resistor.</p></div>
    </li>
    <li><p>Rejeita-faixa</p></li>
  </ol>
</div>
```

- Uma resposta: ao menos uma alternativa tem 100.
- `data-multiple="true"`: o aluno marca várias, e as porcentagens positivas somam 100. O resultado é **certo** só quando ele marca exatamente as alternativas de valor positivo. Nos outros casos vale a soma das marcadas, limitada entre 0 e 99. Sem essa regra, marcar tudo daria 100 quando as erradas valem 0.
- De 2 a 20 alternativas.

### Verdadeiro ou falso

```html
<div data-role="question" data-question="truefalse" data-answer="false" id="questao-dc">
  <div data-part="statement"><p>Em corrente contínua e regime permanente, o capacitor ideal conduz.</p></div>
  <div data-part="feedback" data-when="incorrect" hidden><p>Com tensão constante, a corrente do capacitor é zero.</p></div>
</div>
```

`data-answer` é `true` ou `false`. Não existe comentário `partial`. Os botões seguem o idioma da aula.

### Numérica

O exemplo está em [Estrutura](#estrutura). Cada `li` de `answers` tem `data-value` e, se quiser, `data-tolerance` (absoluta) e `data-relative-tolerance` (fração: `0.01` é 1%). As respostas são testadas na ordem, e vale a primeira que aceitar. Uma resposta com `data-grade="0"` serve para comentar um erro comum.

**Comparação.** Com `x` do aluno, `r` do gabarito e `T = max(absoluta, relativa·|r|)`, a resposta é aceita quando

`|x − r| ≤ T + 4ε·max(|x|, |r|, T)`, com `ε = 2⁻⁵²`.

A segunda parcela é uma folga para o arredondamento do computador. Sem ela, 1,01 seria recusado para `r = 1` e tolerância 0,01. Numa prova com 72 valores escritos exatamente no limite, a regra sem folga recusou 33; com a folga, nenhum. Valores um milionésimo da tolerância além do limite continuaram recusados. Com `r = 0`, só a tolerância absoluta tem efeito. Perto do maior número do computador, a conta é feita em outra escala, para que um desvio infinito não pareça igual a uma tolerância infinita. Um número pequeno ou grande demais, no arquivo, na resposta ou depois da unidade, é recusado, e não vira zero nem infinito.

**Leitura do número.**

- Vírgula e ponto são o separador decimal, em qualquer idioma. Não há separador de milhar.
- O campo mostra como leu: "1.600" aparece como **1,6**. O aluno percebe a troca antes de conferir.
- São aceitos sinal, `1,6e3`, `1,6x10^3`, `1,6×10^3` e `1,6*10^3`. Dois separadores, frações e expressões são recusados com uma explicação.

**Unidades.** `data-units` lista nomes sem espaço, separados por espaço, cada um com o seu multiplicador. O sentido é o do [Moodle](https://docs.moodle.org/en/Numerical_question_type): **quantas dessas unidades equivalem a uma unidade do gabarito**. Com o gabarito em Hz, `kHz=0.001`, e 1,6 kHz vale 1,6 ÷ 0,001 = 1600 Hz. A primeira unidade é a do gabarito, e o seu `=1` pode ser omitido. Com uma só, ela aparece ao lado do campo. Com várias, o aluno escolhe numa lista.

### Resposta curta

```html
<div data-role="question" data-question="short" id="questao-nome">
  <div data-part="statement"><p>Que componente armazena energia no campo elétrico?</p></div>
  <ul data-part="answers" hidden>
    <li data-value="capacitor"></li>
    <li data-value="condensador"></li>
    <li data-value="indutor" data-grade="0"><div data-part="feedback"><p>O indutor usa o campo magnético.</p></div></li>
  </ul>
</div>
```

- Espaços nas pontas saem, espaços repetidos viram um, e o texto é normalizado em Unicode NFC.
- Maiúsculas e minúsculas são iguais, a menos que a questão tenha `data-case="true"`. **Acentos contam**: para aceitar "tensao", acrescente uma resposta.
- `*` aceita qualquer trecho, e `\*` é o asterisco, como no Moodle. Aspas e apóstrofos curvos equivalem aos retos, o que o Moodle não faz.

### Associação

```html
<div data-role="question" data-question="matching" data-shuffle="true" id="questao-unidades">
  <div data-part="statement"><p>Ligue cada grandeza à sua unidade.</p></div>
  <dl data-part="pairs" hidden>
    <dt><p>Capacitância</p></dt><dd><p>farad</p></dd>
    <dt><p>Indutância</p></dt><dd><p>henry</p></dd>
    <dt></dt><dd><p>tesla</p></dd>
  </dl>
</div>
```

- Um `dt` vazio acrescenta um item a mais na segunda coluna, sem par. São ao menos dois pares, e no máximo 20 itens.
- Dois `dd` iguais são a mesma opção, e qualquer um deles serve. A segunda coluna tem ao menos dois itens diferentes.
- Um par sem resposta conta como errado. Com todos vazios, não gasta tentativa.
- Cada par vale o mesmo. Acertar 3 de 4 é parcialmente certo.
- A lista inteira fica oculta no arquivo, porque a ordem dela é a resposta. A apresentação mostra os itens com letras, e assim imagens e equações cabem nas duas colunas. Itens iguais aparecem uma vez.

### Dissertativa

```html
<div data-role="question" data-question="essay" data-lines="6" id="questao-explique">
  <div data-part="statement"><p>Explique por que o filtro vem antes da amostragem.</p></div>
  <div data-part="solution" hidden><p>Depois da amostragem, uma componente rápida pode aparecer como uma lenta, e as duas não se separam mais.</p></div>
</div>
```

Sem correção automática: o aluno escreve, pede a resposta comentada e compara. A solução é obrigatória. Pistas, comentários, `data-attempts`, `data-reveal`, `data-weight` e `data-penalty` são recusados. `data-lines`, de 2 a 40, é a altura do campo (padrão 5).

#### Critérios de avaliação

Uma dissertativa pode ter uma rubrica, entre o enunciado e a solução. **[Verificado]** no Chrome em 01/01/2027 (L11m.0).

```html
<ul data-part="rubric">
  <li data-points="2.5"><p>Explica o que acontece com uma componente acima de metade da taxa.</p></li>
  <li data-points="1"><p>Escreve com clareza.</p></li>
</ul>
```

- De 1 a 20 critérios. `data-points` é o máximo de cada um: maior que 0, até 100, com até duas casas decimais. O texto segue as regras dos outros blocos da questão.
- **O aluno vê os critérios antes de responder**, e por isso a parte não tem `hidden`. Não escreva a resposta neles.
- Depois da resposta comentada, ele dá os próprios pontos e, se quiser, um comentário em cada critério. A tela chama isso de **autoavaliação**.
- **Pendente não é zero.** Um critério sem pontos, com um texto que não é número, fora do limite ou com mais de duas casas decimais fica fora da soma e é contado à parte. Zero é um valor como os outros.
- **Nada é arredondado.** Os pontos do aluno seguem a regra dos critérios: até duas casas, com vírgula ou ponto. `1,500` vale 1,5; `0,004` e `1,005` são recusados, com um aviso.
- **Não entra na nota.** A autoavaliação é do aluno, e a aula não tem como saber quem escreveu os pontos. Ela não muda a [nota da aula](EEVL-LECTURE-SCORE.md) nem vai ao Moodle.
- **Correção pelo professor, sem serviço novo:** a impressão tem um espaço para os pontos dele em cada critério e no total. Imprima pelo modo leitura, que não corta o que passa do slide. Outro caminho é a [exportação para o Moodle](EEVL-LECTURE-MOODLE-XML.md), que leva os critérios.
- Mudar um critério não apaga a resposta escrita pelo aluno. Apaga os pontos, que eram dos critérios antigos.

Ficam para depois, como diz o [plano, seção 7.6.9](EEVL-LECTURE-PLAN.md#769-rubricas-e-projetos-multietapas-proposta-de-30122026): níveis de desempenho, modelos reutilizáveis, critérios ocultos até a entrega, registro da correção do professor na aula e sugestão por IA.

### Lacunas (Cloze)

O texto fica no enunciado, com um `span` vazio em cada lacuna. As respostas ficam em partes `gap`, com o mesmo nome:

```html
<div data-role="question" data-question="cloze" id="questao-lacunas">
  <div data-part="statement">
    <p>Um filtro RC de primeira ordem, <span data-gap="tipo"></span>, com corte em 1 kHz atenua um tom de 10 kHz em cerca de <span data-gap="ganho"></span>.</p>
  </div>
  <div data-gap-type="choice" data-name="tipo" data-part="gap" hidden>
    <ol data-part="options">
      <li data-grade="100"><p>passa-baixas</p></li>
      <li><p>passa-altas</p></li>
    </ol>
  </div>
  <div data-gap-type="numeric" data-name="ganho" data-part="gap" data-units="dB" data-weight="2" hidden>
    <ul data-part="answers"><li data-value="20" data-tolerance="0.5"></li></ul>
  </div>
</div>
```

- `data-gap-type` é `choice`, `numeric` ou `short`, com as mesmas partes, atributos e regras desses tipos. Numa lacuna, `choice` tem uma só resposta.
- Cada nome aparece uma vez no enunciado e uma vez nas partes. São de 1 a 30 lacunas.
- `data-weight`, inteiro de 1 a 100, é o peso da lacuna. O resultado é a média ponderada, e uma lacuna vazia conta como errada. Um número ilegível em uma lacuna segura a conferência da questão inteira.
- Alternativas só de texto viram uma lista de escolha. Com imagem ou equação, viram botões, porque uma lista do navegador só mostra texto.
- Sem JavaScript, a lacuna aparece como um traço, desenhado pelo estilo da aula.
- Uma lacuna não fica dentro de equação, link ou código.

## Questões com script

### Parâmetros

```html
<div data-role="question" data-question="calculated" id="questao-calculada">
  <div data-part="statement">
    <p>Calcule a frequência de corte com R = <span data-parameter="R"></span> Ω e C = <span data-parameter="C"></span> nF.</p>
  </div>
  <ul data-part="parameters" hidden>
    <li data-max="1000" data-min="100" data-name="R" data-step="100"></li>
    <li data-max="220" data-min="10" data-name="C" data-step="10"></li>
  </ul>
  <pre data-part="script" hidden><code>function fc = resposta(R, C)
  fc = 1/(2*pi*R*C*1e-9);
end</code></pre>
  <ul data-part="answers" hidden>
    <li data-name="fc" data-relative-tolerance="0.02" data-units="Hz=1 kHz=0.001"><p>Frequência de corte</p></li>
  </ul>
</div>
```

- Cada parâmetro tem nome (um identificador do EEVL Scripts), mínimo, máximo e passo. São de 1 a 12. Os valores possíveis são `mínimo + k·passo`, sem passar do máximo.
- `span data-parameter`, vazio, mostra o valor sorteado, no idioma da aula. O enunciado mostra todos os parâmetros. Pistas, comentários e solução também podem mostrar. Sem JavaScript e no editor aparece o nome.
- **Um parâmetro não entra em uma equação.** A aula salva leva cada equação já desenhada, sem o KaTeX, e por isso o arquivo não consegue desenhar outra. Escreva a equação com letras e os valores no texto. No Moodle, `{R}` dentro da equação funciona; ao importar, a questão terá de ser ajustada.
- Convém declarar o parâmetro na unidade em que ele é lido (nF) e converter no script.

**Variante.** É um inteiro de 32 bits sem sinal, a semente de [`mulberry32`](../assets/js/core/random.js). Para cada parâmetro, na ordem do arquivo, `k = floor(u·N)`, com `u` o próximo número do gerador e `N = floor((máximo − mínimo)/passo) + 1`. A conta é exata, com os números decimais do arquivo: nenhum valor passa do máximo, e `1e-120` não vira zero. A validação faz a mesma conta: uma faixa tem até 10⁹ passos, e cada passo precisa dar outro número. Perto de 10¹⁶, por exemplo, o passo é 2 ou maior. Caso de teste: `R` de 100 a 1000 de 100 em 100, `C` de 1e-7 a 1e-6 de 1e-7 em 1e-7 e `Vin` de 5 a 12 de 0,5 em 0,5, com a semente 2026, dão 500, 4e-7 e 9,5.

A semente é sorteada na primeira abertura e guardada com as respostas. **Novos valores** sorteia outra e recomeça a questão, no lugar de **Recomeçar**. Com um só valor possível, o botão continua sendo **Recomeçar**.

### Contrato do script

- O script define `resposta`, com uma entrada por parâmetro, na ordem do arquivo. O nome é fixo em qualquer idioma. Outras funções no mesmo script são livres.
- `calculated`: uma saída real e finita por item de `answers`, na ordem. O aluno vê um campo por item, com o texto do `li` como rótulo, opcional quando há um só. São até 10. Unidade e tolerância são as da [numérica](#numérica). Todos os campos têm o mesmo peso, e parte deles certa dá **parcialmente certo**.
- `calculated-choice`: `function [certa, erradas] = resposta(…)`, com um número e um vetor de 1 a 9 números. `data-units` tem só a unidade mostrada, e `data-digits`, de 1 a 10, os algarismos significativos (padrão 3). Valores de 10⁻⁴ a 10⁶ aparecem sem potência de dez. A ordem é sempre sorteada. Se duas alternativas ficarem com o mesmo texto, a variante é descartada, e a próxima semente é a atual mais um, até 20 vezes.
- `algorithm`: as saídas podem ser vetores, matrizes e números complexos. Cada item de `answers` tem nome e tolerância, sem unidade.
- O script tem até 64 KB de texto e só usa cálculo. O motor da aula não tem figuras, arquivos, simulação de `.evlm`, números aleatórios (`rand`, `rng`) nem relógio (`tic`, `toc`). Quem traduz recusa essas funções e as que não existem, com a linha, venha a questão do editor, do HTML ou da IA. Por isso a mesma variante tem sempre a mesma resposta, também ao reabrir a aula.
- **Teste do editor.** Ao salvar a questão, o script roda com até 200 variantes diferentes. A janela diz o erro com a linha, ou os valores que falharam, demoraram ou não deram um número real e finito. Também avisa quando mais da metade das variantes tem alternativas iguais. O professor pode salvar assim mesmo. **Conferir aula** faz o mesmo teste, também nas questões escritas em HTML ou por uma IA.
- **Resposta certa.** Junto da solução, o número aparece com ao menos 4 algarismos, e o corte é menor que um décimo da tolerância.

### Exercício com algoritmo

`data-cases`, de 1 a 1000 (padrão 10), é o número de casos. `data-report` diz o que o aluno vê quando erra: `case` (a entrada que falhou, a saída dele e a esperada; padrão) ou `result` (só "errado"). A parte `starter`, um `pre` opcional, é o código inicial do aluno.

```html
<div data-role="question" data-question="algorithm" data-cases="20" id="questao-algoritmo">
  <div data-part="statement"><p>Escreva a função <code>resposta(a, n)</code>, com <code>n</code> passos do método de Newton para a raiz de <code>a</code>.</p></div>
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
  <ul data-part="answers" hidden><li data-name="x" data-relative-tolerance="0.000001"></li></ul>
</div>
```

Os parâmetros são as entradas dos testes: nenhum texto os mostra com `data-parameter`. Sem `starter`, o aluno começa com a primeira linha, feita com os nomes de `parameters` e `answers`, e o `end`.

1. Os primeiros casos são os limites: todos os parâmetros no mínimo, todos no último valor da faixa e, para cada parâmetro que pode valer zero, ele em zero e os outros no mínimo. Os demais são sorteados pela semente do aluno. Casos repetidos saem. Com `data-cases` menor que o número de limites, valem os primeiros. Se a faixa tem menos valores que `data-cases`, entram todos, uma vez cada.
2. As duas funções rodam com a mesma entrada, em Workers separados. O nome das variáveis do aluno é livre; o número de entradas é o de parâmetros, e o de saídas, o de `answers` ou mais.
3. A saída do aluno precisa ter o mesmo número de linhas e colunas. Um vetor linha não serve no lugar de um vetor coluna, e a mensagem diz isso.
4. Cada elemento segue a regra de tolerância da numérica. Em complexos, `|x − r|` e `|r|` são módulos. `NaN` só é igual a `NaN`, e `Inf` só a `Inf` de mesmo sinal. Quando o elemento do professor é zero, uma diferença de até 64 ε vezes o maior elemento da saída dele (cerca de 1,4·10⁻¹⁴) é arredondamento: sem isso, um zero de uma matriz que sai como 10⁻¹⁷ estaria errado. Os outros elementos têm só a tolerância do professor. Use a tolerância absoluta quando a saída é só zero, ou quando o script do professor dá um resíduo como 10⁻¹⁷ no lugar do zero.
5. O resultado é certo ou errado, sem parcial. A conferência para no primeiro caso que falha, seja por valor, dimensão, erro ou demora.
6. Um erro de sintaxe, uma função que a aula não tem ou um número errado de entradas ou saídas não gasta tentativa. Um problema no script do professor também não, e o aluno só vê que ele falhou.

**O campo do aluno** tem cores, números de linha e recuo, sem depender do site: o exercício funciona sem internet. Tab recua, e Esc seguido de Tab sai do campo. Mudar o texto durante a conferência a cancela, sem gastar tentativa. O EEVL Scripts completo, com área de trabalho e gráficos, continua disponível como [parte de simulação](EEVL-LECTURE-FORMAT.md), com internet.

**O que o aluno vê ao errar.** Com `case`: a saída e o elemento que diferem, o valor dele e o esperado, ou as dimensões, e as entradas do caso. Com `result`: só "Errado". Nos dois, um erro ou uma demora da função dele aparece com a mensagem e a linha. O script do professor nunca aparece, nem com a solução.

[`question-algorithm.js`](../assets/js/lecture/question-algorithm.js) monta os casos, roda as duas funções e compara. O campo está em `question-view.js`, com as teclas de [`code-keys.js`](../assets/js/lecture/code-keys.js). Só a aula com um exercício destes leva esses dois.

**Verificado** no Chrome de computador, em 28/12/2026: 1000 casos em cerca de 0,4 s, laço sem fim, matrizes, complexos, reabertura e formulário. Ver também a [aula com todos os tipos](#verificação-com-todos-os-tipos).

### Execução

O script é traduzido **no navegador do aluno**, a cada abertura, e o JavaScript nunca é gravado no arquivo: seria código de fora executado como nosso ([#866](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/issues/866)). A aula leva o motor, que é o tradutor e o runtime do EEVL Scripts num arquivo só.

1. A **página da aula** cria um Worker por Blob com o motor, e ele traduz o script.
2. Para conferir, cria outro, com o motor e o texto que o tradutor devolveu, e recebe a resposta de cada caso.
3. O Worker é encerrado no fim de cada tarefa. Cada caso começa do zero, inclusive as variáveis `persistent`.

| Limite | Valor |
| --- | --- |
| Carregar o motor | 30 s |
| Abrir o Worker | 10 s |
| Traduzir | 5 s |
| Cada caso | 2 s |
| Uma conferência | 30 s |
| Casos por conferência | 1000 |
| Números por conferência | 10⁶, somando casos, saídas e partes imaginárias (8 MB) |

O Worker soma antes de enviar, e o que passa do limite não chega à página. A memória do próprio Worker não pode ser limitada pelo navegador, mas o runtime recusa uma matriz com mais de 10⁷ elementos.

| Situação | O aluno vê | Gasta tentativa |
| --- | --- | --- |
| Erro ou demora no script do professor | "O script desta questão falhou. Avise o professor." | Não |
| Erro de sintaxe no código do aluno | A mensagem e a linha do código dele | Não |
| Erro ou demora ao rodar o código do aluno | A mensagem e a linha do código dele | Sim |
| O navegador não permite Worker ou cifra, ou o arquivo está sem o motor | "Esta questão não pode ser conferida neste navegador ou página" | Não |

A CSP ganha só `worker-src blob:`, e só na aula com script. `script-src` continua com hashes. O motor desativa `fetch`, `WebSocket`, `importScripts` e outras capacidades antes de rodar o script, e a CSP também as recusa.

**Verificado (L11e), em 27/12/2026,** no Chrome e no Firefox 162 de computador, com a aula aberta como arquivo:

- Sete funções (fórmula, complexos, sistema linear, função de transferência, FFT, `ode45` e laço) dão no Chrome exatamente os números do EEVL Scripts.
- Um laço sem fim para no limite do caso. No Chrome, tudo se repete num quadro com `sandbox="allow-scripts"`.
- Traduzir e conferir levam de 50 a 100 ms cada, com 200 casos de uma fórmula.
- A aula passa de 96 KB para 506 KB. O motor tem 915 KB, e vai em gzip e Base64. Descomprimir exige `DecompressionStream`: sem ele, a aula abre e a conferência fica indisponível.

Não testado: Safari e Moodle.

**Quando roda.** A calculada só chama o script ao conferir ou ao abrir a solução. A múltipla escolha calculada chama ao abrir a aula, porque as alternativas vêm dele. As questões esperam a vez: roda um script por aula de cada vez.

O motor está em `data/lecture-script-engine.json`, gerado por `npm run lecture:engine`. Uma mudança no EEVL Scripts não o invalida, porque o editor e o aluno usam o mesmo pacote. Gere de novo para levar a mudança às aulas.

## Script oculto

Com senha, a parte `script` guarda duas cópias cifradas no lugar do código:

```html
<p data-edit="…" data-edit-iv="…" data-part="script" data-run="…" data-run-iv="…" data-run-key="…" hidden></p>
```

E a aula tem uma trava, dentro do `main` e depois dos slides:

```html
<p data-iterations="600000" data-kdf="PBKDF2-SHA-256" data-role="script-lock" data-salt="…" hidden></p>
```

| Dado | Regra |
| --- | --- |
| Texto cifrado | O script em UTF-8, com quebras LF |
| Senha | Normalizada em NFC, com ao menos 10 caracteres |
| Chave de edição | PBKDF2-SHA-256 da senha, com `data-salt` (16 bytes) e `data-iterations`: 256 bits. Uma por aula |
| Iterações | 600 000, o valor que a [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) recomenda. O leitor aceita de 600 000 a 10 000 000 |
| Cifra | AES-256-GCM com etiqueta de 128 bits no fim do texto cifrado, e IV de 12 bytes, novo a cada gravação |
| Dados associados | `eevl-lecture-script/1/edit` e `eevl-lecture-script/1/run`, para uma cópia não servir no lugar da outra |
| `data-run-key` | 32 bytes aleatórios, novos a cada gravação |
| Codificação | Base64 com preenchimento |

- **As duas cópias são sempre gravadas juntas**, a partir do mesmo texto. Ao abrir com a senha, o editor decifra as duas e avisa se forem diferentes.
- O `id` da questão não entra nos dados associados. Se entrasse, duplicar ou renomear uma questão sem a senha tornaria o script ilegível.
- Uma aula tem todos os scripts à vista ou todos cifrados. Para acrescentar um script a uma aula com senha, o editor pede a senha. Trocar a senha regrava todos, com outro sal.
- Sem a senha, o editor mantém as cópias como estão e deixa editar o resto da questão, menos os parâmetros, porque a função depende deles.
- **Espera entre tentativas erradas:** 0, 0, 0, 2, 4, 8, 16, 32 e depois 60 s. Vale só na interface.
- A cópia de execução é ocultação, e não segredo: a chave está ao lado dela.

**Caso de teste.** Senha `senha de exemplo`, sal `000102…0f`, IV de edição `101112…1b`, chave de execução `303132…4f`, IV de execução `202122…2b` e o texto de 52 bytes abaixo, terminado em LF:

```
function y = resposta(R, C)
  y = 1/(2*pi*R*C);
end
```

| Resultado | Valor |
| --- | --- |
| Chave de edição (hex) | `498b6a88d92d9abccd1dc2eb03d33d89c3ceb31161f05522e64c68c56129b342` |
| `data-edit` | `NMYl1EbSzwQET/ufpbZnlPYzjxR0zjBPPs+PqHQ18DVhY1CsOPMZXFB0GAoXVwDcYxdHESYWoSdkdGNItZeFWJKieuw=` |
| `data-run` | `khgRxLr4EasvXMCD5S2kSin3+j2S5YEgAVPpFRwYdlOV51S8VqCrV9zbH4p75XHpKd7XUkYjyyIsr28Z15enqyW724g=` |

**Verificado no Chrome de computador, em 27/12/2026**, com uma página aberta por duplo clique (`file://`):

| Onde | Cifra | Cifra num Worker por Blob | Módulo por Blob | `localStorage` |
| --- | --- | --- | --- | --- |
| Na própria página | Sim | Sim | Sim | Sim |
| Num quadro com `sandbox` sem a origem da página | Sim | **Não** | Não testado | **Não** |

A segunda linha é o caso dos aplicativos dentro da aula, e pode ser o do Moodle. Por isso a conferência roda na página da aula, e não num quadro. Se a aula inteira estiver num quadro assim, a página decifra e passa o texto ao Worker. A cópia de execução já não é segredo, e a perda é pequena. Um Moodle em `http://`, sem HTTPS, não oferece a cifra.

### O que já funciona

- **Aluno.** O Worker abre a cópia de execução e a passa ao tradutor. Onde ele não tem a cifra, a página a abre. Um script que falha mostra a mensagem de sempre, sem linha nem trecho.
- **Editor, sem a senha.** Abre, apresenta e salva a aula, e muda os textos, as tolerâncias e as unidades da questão. Os parâmetros ficam travados. A trava sai com a última questão que a usa. **Conferir aula** testa o script oculto e, num erro do código, diz só que ele parou.
- **Copiar, recortar e colar.** Uma questão ou um slide com script oculto leva a trava. A aula sem scripts a adota, e a que tem a mesma trava aceita a questão. Com outra trava, ou com scripts à vista, nada é colado, e o editor diz por quê: a senha da aula não abriria aquele script.
- **Cifra.** [`script-lock.js`](../assets/js/lecture/script-lock.js) cria a trava, cifra e abre as cópias, e reproduz o caso de teste acima.

- **Editor, com a senha.** **Mais → Senha dos scripts** cria a senha, abre os scripts, troca e tira a senha. A janela avisa: isto não é um cofre, não reutilize uma senha, e sem ela o editor não recupera os scripts. A mesma janela exporta cada script em claro (`.evls`).
    - A aula em edição guarda sempre as cópias cifradas. Só as chaves das senhas informadas ficam na memória, até abrir outra aula ou fechar a página. Assim, desfazer uma troca volta à senha de antes.
    - Com a senha, a janela da questão mostra o script. Se o texto dele não muda, as cópias ficam as mesmas. Uma questão nova entra cifrada, e pede a senha se ela ainda não foi informada.
    - O script também entra e sai pela janela da questão, em `.evls`. Uma `.evls` importada gera as duas cópias juntas.
    - Se as duas cópias forem scripts diferentes, o editor avisa ao abrir a questão, na janela da senha e em **Conferir aula**, sempre que a senha foi informada. Salvar a questão, ou trocar a senha, faz o aluno rodar o script que o professor vê. Cancelar não muda nada.
    - Trocar a senha muda as cópias, e por isso as respostas guardadas dos alunos nessas questões recomeçam.

[`lesson-lock.js`](../assets/js/lecture/lesson-lock.js) regrava os scripts da aula, sem tela. A janela é [`script-vault.js`](../experiments/lecture-l2/script-vault.js).

**Verificado** no Chrome de computador, em 28/12/2026, com a aula aberta como arquivo e num quadro com `sandbox="allow-scripts"`. Ver também a [aula com todos os tipos](#verificação-com-todos-os-tipos).

## Respostas do aluno

- **Identificador da aula.** Um atributo no `main`, `data-lesson-id`, com 32 algarismos hexadecimais. O editor o cria quando a aula ganha uma questão e não o muda mais. Uma cópia do arquivo tem o mesmo identificador. Sem ele, as respostas duram só enquanto a página está aberta. É necessário porque aulas diferentes podem dividir o mesmo armazenamento, no Moodle ou no computador.
- **Versão da questão.** Não é escrita no arquivo: é um resumo curto do conteúdo, sem posição, fonte, tamanho, `data-title`, `data-show`, `data-appear`, `data-weight` e `data-penalty`. Mudou o conteúdo, a resposta guardada deixa de valer. Os critérios de uma dissertativa também ficam fora dele, e têm um resumo só deles. Assim ninguém precisa lembrar de aumentar um número. O resumo não é criptográfico: só diz se a questão é a mesma, e funciona também onde o navegador não oferece a cifra.
- **Onde.** `localStorage`, na chave `eevl-lecture-answers/1/<identificador da aula>`, com um objeto JSON por questão: `hash`, `seed` (a ordem sorteada), `tries`, `answer`, `seen` (resumo da última resposta conferida), `checked` (a resposta já foi conferida), `done` e `grade`, a [nota](EEVL-LECTURE-SCORE.md#o-que-fica-guardado). O resultado é recalculado, e não guardado.
- **`answer`:** posições das alternativas no arquivo (`choice`), `true` ou `false`, `{text, unit}` (`numeric`), texto (`short`, `essay`, `algorithm`), a posição escolhida em cada par ou `null` (`matching`), e um objeto por lacuna ou saída (`cloze`, `calculated`).
- **`marks`**, só na dissertativa com critérios: `of`, o resumo dos critérios, e `list`, com `[pontos, comentário]` de cada um, como o aluno escreveu.
- Slides e leitura mostram a mesma questão, com o mesmo estado.
- **Recomeçar** existe na questão e, com ↺ na barra, na aula inteira. O segundo clique confirma quando há texto do aluno a perder.
- **Sem armazenamento**, como num quadro isolado ou com o disco cheio, a aula funciona, e a questão avisa que as respostas não ficam guardadas. Ao apresentar no editor nada é guardado.
- **Impressão:** enunciado, resposta do aluno e resultado, sem os botões. A solução só sai se já apareceu na tela.

## Validação

A questão inválida gera `LectureFormatError` com o código `invalid-question`, o caminho até a parte e uma mensagem, como nos aplicativos.

| Recusa o arquivo |
| --- |
| Tipo desconhecido, parte que não é do tipo, parte repetida ou enunciado fora do primeiro lugar |
| Atributo desconhecido ou fora dos limites deste documento |
| Gabarito ausente: nenhuma alternativa com 100, positivas que não somam 100, nenhuma resposta com 100, menos de dois pares |
| Lacuna ou parâmetro citado que não existe, repetido ou não usado |
| Unidade repetida, com multiplicador zero ou negativo, ou primeira diferente de 1 |
| Faixa vazia, passo zero ou negativo |
| Cópias cifradas incompletas, trava ausente ou sem uso, Base64 inválido, scripts à vista e cifrados na mesma aula |

| Só avisa, em **Conferir aula** |
| --- |
| Numérica com tolerância zero, ou relativa com gabarito zero e sem a absoluta |
| Questão sem solução nem comentário |
| Resposta que nunca é alcançada, porque uma anterior já aceita os mesmos valores |

Ficam para depois os avisos sobre scripts (L11f) e sobre o que não tem equivalente no Moodle, como várias respostas com erradas valendo 0, em que marcar tudo dá 100.

## Formulário do editor

**Adicionar questão** (**?** na barra ou no menu do slide) abre uma janela com os campos do tipo escolhido e, ao lado, a questão como o aluno a vê. A prévia pode ser respondida. Duplo clique, Enter, o menu da questão ou **Editar questão** nas propriedades abrem a mesma janela.

- **Textos.** Os campos usam a escrita das caixas de texto: `**negrito**`, `$equação$`, `- item`. Um código fica entre duas linhas com três crases. Uma imagem vira uma linha própria, com a descrição entre colchetes e `imagem-1` entre parênteses: a descrição é mudada ali, e apagar a linha tira a imagem. O que o campo não consegue escrever sem perda aparece do mesmo jeito, como `bloco-1`, e volta igual.
- **Números.** Vírgula ou ponto. As unidades são escritas como `1 kHz = 1000 Hz`; o arquivo guarda o multiplicador do Moodle.
- **Alternativas.** Basta marcar a certa. **Dar um valor a cada uma** mostra as porcentagens.
- **Peso na nota** e **Desconto por erro** ficam em **Tentativas e comentários gerais**.
- **Lacunas.** Selecione a palavra no enunciado e use **+ Lacuna**: ela vira `[[lacuna-1]]`, e a palavra passa a ser a resposta. O nome pode ser trocado no enunciado.
- **Calculadas.** Cada parâmetro é uma linha com nome, faixa e passo. No texto, `{R}` é o valor de R, como no Moodle, e **Pôr no texto** escreve isso onde está o cursor. Para as chaves serem só texto, use `\{R\}`. A primeira linha do script acompanha a lista de parâmetros enquanto for igual a ela. A questão nova começa com um script de exemplo que funciona. A prévia só muda quando o script roda.
- **Exercício com algoritmo.** Os mesmos parâmetros e script das calculadas, uma tolerância por saída, o número de casos, o que o aluno vê ao errar e o código inicial, opcional. Os nomes das saídas são os do script. Ao salvar, o script é testado em até 200 casos, com os limites.
- **Trocar o tipo** mantém o enunciado, a solução e as pistas. O que era do outro tipo volta se ele for escolhido de novo, até a janela fechar.
- Linhas vazias não entram na questão. O que falta é dito ao lado da prévia e, ao salvar, no campo. Salvar sem mudar nada não altera a aula, e assim as respostas guardadas dos alunos continuam valendo.

## No código

| Arquivo | O que faz |
| --- | --- |
| [`question.js`](../assets/js/lecture/question.js) | Partes, atributos e limites de cada tipo. Chamado por `validateLecture` |
| [`question-answers.js`](../assets/js/lecture/question-answers.js) | `read(questão)` devolve a questão como dados, e `check(dados, resposta)` devolve `correct`, `partial`, `incorrect`, `open` (dissertativa), `empty` ou `unreadable`. `rate(critérios, pontos)` soma a autoavaliação e conta o que está pendente |
| [`question-score.js`](../assets/js/lecture/question-score.js) | A [nota da aula](EEVL-LECTURE-SCORE.md): melhor resposta, descontos e total |
| [`question-view.js`](../assets/js/lecture/question-view.js) | A tela do aluno: campos, tentativas, pistas, solução, respostas guardadas e textos em português, inglês e espanhol |

Os três últimos não usam nada de fora, para ir inteiros na aula salva, e só vão quando a aula tem uma questão. O editor desenha a questão com o mesmo código, sem deixar responder. [`question-form.js`](../assets/js/lecture/question-form.js) converte a questão em campos, e de volta, e reúne os avisos de **Conferir aula**. A janela é [`question-dialog.js`](../experiments/lecture-l2/question-dialog.js).

```bash
node --test tests/lecture-question.test.mjs tests/lecture-question-form.test.mjs tests/lecture-question-calculated.test.mjs tests/lecture-script-lock.test.mjs tests/lecture-question-algorithm.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-question-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-question-form-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-calculated-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-calculated-form-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-lock-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-password-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-algorithm-browser.mjs
```

O segundo comando responde aos exemplos deste documento numa aula salva, aberta por duplo clique: tentativas, pistas, solução, reabertura, impressão, celular, três idiomas, quadro sem armazenamento e editor. O terceiro cria os sete tipos no formulário e reabre os exemplos. Os dois seguintes fazem o mesmo com as calculadas, os dois depois deles, com o script oculto e com a senha no editor, e o último, com o exercício com algoritmo.

## Equivalência com o Moodle

A exportação seletiva Moodle XML será complementar à integração SCORM 1.2 prioritária (L11i, [plano 7.6.8](EEVL-LECTURE-PLAN.md#768-interoperabilidade-com-moodle-proposta-de-30122026)). Importação e GIFT ficam para decisão posterior. A tabela abaixo é um inventário de candidatos, **não uma garantia de exportação por tipo**. O HTML do Lecture continua sendo a fonte e pode ter recursos além do Moodle. Os campos abaixo saem da documentação do [XML](https://docs.moodle.org/en/Moodle_XML_format), da [resposta curta](https://docs.moodle.org/en/Short-Answer_question_type), da [associação](https://docs.moodle.org/en/Matching_question_type) e do [Cloze](https://docs.moodle.org/en/Embedded_Answers_(Cloze)_question_type). **A exportação dos sete primeiros tipos está feita e conferida num Moodle 4.5 local:** as regras, por questão, estão em [As questões no banco do Moodle](EEVL-LECTURE-MOODLE-XML.md). **[Pendente]** as calculadas.

| Aqui | Moodle | Diferença |
| --- | --- | --- |
| `choice` | `multichoice`, com `single` e `fraction` | O Moodle soma as porcentagens, sem a regra do conjunto exato: só difere quando há alternativa que vale 0% |
| `truefalse` | `truefalse` | — |
| `numeric` | `numerical` | A tolerância é absoluta: exportar `T`, que é um número fixo para cada resposta |
| `short` | `shortanswer`, com `usecase` | Apóstrofos curvos e retos são diferentes no Moodle: vão as duas formas. Espaços a mais no meio da resposta contam como erro lá |
| `matching` | `matching` | Item sem par é uma pergunta vazia. A segunda coluna só mostra texto: com imagem ou equação, não vai |
| `essay` | `essay` | A solução vai como comentário geral e como informação para avaliadores. Lá vale 1 ponto ou, com critérios, a soma deles; aqui, nada. Os critérios vão no enunciado e na informação para avaliadores |
| `cloze` | `cloze` | `choice` só de texto vira `MULTICHOICE`, e com equação ou imagem vira `MULTICHOICE_V`. Lacuna não tem unidade. A questão vale a soma dos pesos das lacunas, e um número ilegível só zera a sua lacuna |
| `calculated`, `calculated-choice` | Calculadas | [Só quando o script é uma fórmula](EEVL-LECTURE-MOODLE-XML.md#calculadas) |
| `algorithm` | — | Sem equivalente |
| `hint`, `solution`, `data-when` | Pistas, `generalfeedback` e comentários combinados | — |

### Critérios de exportação seletiva

- **Candidatas à primeira etapa:** `choice`, `truefalse`, `numeric`, `short`, `matching`, `essay` e `cloze`, somente quando a instância usa campos e regras equivalentes. Cloze já existe no Lecture: validar cada lacuna (numérica, curta ou escolha), a composição das notas e as imagens/equações.
- Para múltipla escolha, testar conjunto exato, alternativas com nota negativa e seleção de todas. Para numérica, converter a tolerância somente se a região de aceitação e a conversão de unidades forem preservadas. Testar normalização de texto, associação sem par, feedback e as notas parciais. Uma divergência de correção torna a questão incompatível, mesmo se o enunciado couber no XML.
- `calculated` e `calculated-choice`: exportação condicional, somente para fórmulas/datasets Moodle equivalentes, com verificação numérica de variantes e notas. Não enviar scripts EEVL Scripts como fórmulas.
- `algorithm`, scripts arbitrários, questões dependentes de simuladores, widgets/medições ou futuras extensões sem tradução validada: não exportar como questão Moodle XML. Continuam plenamente editáveis no Lecture.
- Mostrar relatório por questão com ID, slide, tipo, classificação e motivo. Exportar apenas equivalentes; aproximações, se implementadas, exigem confirmação explícita, não alteram a fonte e explicam a diferença. Não converter silenciosamente tipos incompatíveis nem incluir gabaritos em arquivos de resultados de alunos.
- Testar importação no banco de questões de uma instalação Moodle, gabaritos e critérios de nota reais, inclusive o Cloze; identificar versão e limitações. Nenhuma compatibilidade é anunciada como verificada antes disso.

O **arquivo de resultado do aluno** (L11j) e o SCORM (L11k) são saídas distintas do Moodle XML
(L11i); ver o plano para identificação de tentativa, pontuação, integridade e validação.
Rubricas e projetos (L11m/L11n) só terão exportação Moodle XML quando houver equivalência
verificada de instância e critérios; se não houver, mantê-los no Lecture/SCORM e explicar
os limites do transporte de evidências e de correção manual. A correção assistida por IA
(L11o) não é uma funcionalidade nativa do SCORM.

## O que muda no guia para IA

O [guia para IA](EEVL-LECTURE-AI.md) é copiado pelo editor para a conversa com a IA, e só pode pedir o que o editor aceita. Hoje ele tem os sete tipos sem script. Na L11f, ganha os parâmetros e o contrato do script. A IA não escreve `data-lesson-id` nem scripts cifrados.

## A decidir

1. O nome fixo `resposta` em aulas de qualquer idioma.
2. Numerar as questões ("Questão 1") e citá-las com `data-ref`, como as equações.
3. A conferência por **hash** para avaliações é uma hipótese do plano. O formato deixa lugar para ela numa parte nova, `variants`, sem mudar as outras.

## Verificação com todos os tipos

**Verificado em 28/12/2026** com uma aula salva de 11 questões, que cobre os dez tipos, com os scripts ocultos por senha:

- **Chrome e Firefox 162 de computador:** todas conferidas, com a aula aberta como arquivo e num quadro com `sandbox="allow-scripts"`. Nesse quadro as respostas não ficam guardadas, e a aula avisa.
- **Chrome de um celular físico:** teste manual do professor, sem falhas.

Não testado: Safari e Moodle.
