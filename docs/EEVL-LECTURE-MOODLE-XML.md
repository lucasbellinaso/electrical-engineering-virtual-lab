# EEVL Lecture: as questões no banco do Moodle, em XML (L11i)

**Estado: funciona no editor, para os sete tipos sem script e para as calculadas em que o script é uma fórmula.** Em **Mais → Exportar questões para o Moodle (XML)**, o professor escolhe as questões e baixa um arquivo para o banco de questões. **[Verificado por execução]** num Moodle 4.5.17+ instalado só para isto. **[Pendente]** num Moodle institucional, e em outras versões do Moodle.

É diferente da [exportação SCORM](EEVL-LECTURE-SCORM.md), que leva a aula inteira. Aqui vão só as questões, que passam a ser do Moodle: ele cuida das tentativas e das notas, no servidor.

## Para o professor

1. **Escolha.** A janela separa as questões em três grupos:
   - **Mesma correção e mesmo peso no Moodle**: já vêm marcadas.
   - **Correção ou peso diferentes no Moodle**: vêm desmarcadas, com a diferença escrita. Só vão se o professor marcar.
   - **Não podem ir**: com o motivo.
2. **No curso**, abra o banco de questões, escolha **Importar**, o formato **Moodle XML**, e envie o arquivo. As questões entram numa categoria com o título da aula.
3. **Confira uma** antes de usar num questionário.

**O arquivo tem o gabarito.** Ele só é feito no editor, e não na página do aluno.

Importar duas vezes cria cópias: o Moodle não atualiza a questão que já está lá.

## O que muda de um lugar para o outro

As regras saem do código do Moodle 4.5: `question/format/xml/format.php` e o `question.php` de cada tipo.

**Correção diferente**

| Caso | Aqui | No Moodle |
| --- | --- | --- |
| Várias respostas, com alternativa que vale 0% | Marcá-la tira a nota máxima | Não muda nada |
| Uma resposta, ou lacuna de escolha, com alternativa negativa | A questão nunca vale menos que zero | Tira pontos do questionário |
| Numérica em que a resposta com a unidade trocada cai em outra resposta | Compara o valor já convertido | Compara também o número sem converter, e pode dar zero a uma resposta certa |
| Resposta curta, ou lacuna, com espaço no meio | Espaços a mais não contam | Tornam a resposta errada |
| Duas ou mais lacunas, uma delas numérica, e o aluno escreve algo que não é um número | Nada é corrigido até ele arrumar | Essa lacuna vale zero, e as outras contam |
| Dissertativa | Não vale nota | O professor corrige |
| Imagem recortada | Aparece o recorte | Aparece inteira |

**Peso diferente**, com a mesma correção. O professor muda o peso no questionário.

| Caso | Aqui | No Moodle |
| --- | --- | --- |
| Só prática (peso 0) | Não conta na nota | Vale 1 ponto ou, com lacunas, a soma dos pesos delas |
| Dissertativa | Não conta na nota | Vale 1 ponto |
| Dissertativa com [critérios](EEVL-LECTURE-QUESTIONS.md#critérios-de-avaliação) | Não conta na nota | Vale a soma dos critérios, que vão no enunciado e, com a solução, na informação para avaliadores. O Moodle não soma os pontos de cada um: o professor digita o total. Só vão os critérios e o máximo de cada um; os pontos e os comentários da autoavaliação ficam na aula |
| Lacunas | Vale o peso da questão, que é 1 se ninguém escolheu outro | Vale a soma dos pesos das lacunas, que são inteiros |

O peso da questão com lacunas é repartido entre elas quando a divisão dá números inteiros: com peso 8 e lacunas de 1, 1 e 2, vão 2, 2 e 4, e a questão fica no primeiro grupo.

**Não podem ir**

| Caso | Por quê |
| --- | --- |
| Exercício com algoritmo | Não há equivalente |
| Calculada em que o script não é [uma fórmula](#calculadas), tem senha ou dá mais de uma resposta | O Moodle só aceita uma fórmula, com uma resposta, e a mostra a quem edita a questão |
| Porcentagem fora da lista do Moodle, como 37% | A importação recusa. Dentro de uma lacuna, ele aceita |
| Imagem em arquivo separado | A aula não tem os bytes dela |
| Imagem numa lacuna, ou lacuna com mais de uma unidade | O Cloze não tem |
| Associação com equação, imagem, índice ou código na segunda coluna, com item de mais de 255 letras, ou com itens que só diferem na formatação | A segunda coluna é uma lista do navegador, só com texto |
| Unidade com fator que não cabe em 19 casas decimais | É o que a tabela do Moodle guarda |

**Vão, com aviso.** Pistas só aparecem no comportamento **Interativo com várias tentativas**. Solução marcada para nunca aparecer não vai. Com uma só unidade, ela vai escrita no enunciado, e o aluno responde só o número. O comentário geral de acerto e erro não existe na numérica, na curta e no Cloze. Referência a uma equação de fora da questão vira só o número dela. Fonte, tamanho e cores do tema não vão. A lista completa está em [`messages.js`](../experiments/lecture-l2/messages.js), nas chaves `moodle-xml-*`.

**O separador decimal é o do idioma do Moodle.** Em português, `1.591,55`: o ponto é separador de milhar. Se o aluno digita `1591.55`, o Moodle pede que ele tire o separador; se ele envia assim mesmo, vale 159155. Em inglês, o mesmo acontece com a vírgula. Aqui valem o ponto e a vírgula. Isso não depende do arquivo, e a janela avisa.

**Tentativas, desconto e revisão** são do questionário. O desconto da questão vai, mas só conta nos comportamentos que o usam.

## Calculadas

O Moodle não roda o script. Ele tem uma fórmula e uma lista de até 100 conjuntos de valores já prontos, e sorteia um deles. Por isso a questão só vai quando o script pode ser escrito como fórmula. O texto do script nunca vai.

**O que é uma fórmula.** Uma só função `resposta`, em que cada linha dá um valor a uma variável, a partir das anteriores:

- contas com `+ - * / ^`, com ou sem ponto, e `pi`;
- `abs`, `sqrt`, `hypot`, `power`, `exp`, `log`, `log2`, `log10`, `min` e `max` de dois valores, `floor`, `ceil`, `round`, `rem`;
- `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2` e as hiperbólicas;
- na múltipla escolha, um vetor com as alternativas erradas.

`if`, laços, comparações, índices, matrizes, números complexos, funções fora desta lista e um script com mais de uma função não vão. A janela diz a linha.

Exemplo: `w = 1/(R*C*1e-9);` e `fc = w/(2*pi);` viram `1/({R}*{C}*1e-9)/(2*pi())`.

**A tradução é conferida.** Ao abrir a janela, o script roda com cada conjunto de valores que vai no arquivo, no mesmo motor do aluno. Se a fórmula der outro número em algum deles, a questão não vai. O que se compara é a conta como ela vai escrita, e não uma equivalente, e a diferença aceita é muito menor que a tolerância da questão, ou que o último algarismo das alternativas.

Dois exemplos: `hypot(x, y)` vai como `sqrt(pow({x},2)+pow({y},2))`, que dá zero ou infinito com valores extremos, como 1e-170, e aí a questão não vai. `round(x)` vai como `floor({x}+0.5)`, porque o `round` do PHP arredonda antes de arredondar: para `0.285*100`, que é 28,499999999999996, ele dá 29, e o script, 28. Num meio negativo, como −2,5, as duas contas diferem, e a questão não vai.

**Valores.** Vão todos, quando são até 100. Quando são mais, vão 100, e a janela avisa. Ficam de fora os que dariam duas alternativas iguais, que aqui também são descartados, e os que poderiam dar no Moodle. Cada valor é um curinga `{R}` do Moodle, no enunciado, nas pistas e na solução. Numa equação, a letra continua letra: `\frac{R}{2}` vai com um espaço, `\frac{R }{2}`, porque o Moodle trocaria `{R}` pelo número. No comentário geral ele não põe os valores, e o comentário que tem um fica de fora.

**Tolerância.** A relativa e a absoluta vão como estão. Com as duas, vão duas respostas com a mesma fórmula, uma para cada, porque aqui vale a maior.

**Alternativas.** São o mesmo número, com os mesmos algarismos significativos. Bem no meio entre dois números, o último algarismo pode ser outro: 2,405 com três algarismos é `2.40` aqui e `2.41` lá. Por isso um conjunto em que esse algarismo deixaria duas alternativas iguais não vai. O Moodle passa para potência de dez antes: `1.59e4` em vez de `15900`. A janela avisa.

**Criar outros valores no Moodle** usa a mesma fórmula, mas sorteia na faixa inteira, só com o número de casas decimais, e não com o passo da aula. Isso não foi testado.

## O arquivo

[`moodle-xml.js`](../assets/js/lecture/moodle-xml.js) lê o modelo validado, sem DOM. `lectureMoodleQuestions(lesson, calculated)` devolve cada questão com `level` (`same`, `near` ou `none`), `notes` e `xml`; `lectureMoodleXml(lesson, questions)` monta o arquivo, e recusa uma lista sem nenhuma exportável. [`moodle-calculated.js`](../assets/js/lecture/moodle-calculated.js) roda os scripts e dá o `calculated`, e [`moodle-formula.js`](../assets/js/lecture/moodle-formula.js) escreve a fórmula, a partir da árvore do [analisador do EEVL Scripts](../assets/js/script/parser.js).

- Equação: `\( … \)` e `\[ … \]`, com o número da aula em `\tag{}`. O Moodle a desenha com o filtro MathJax.
- Imagem: dentro do arquivo, em `<file>`.
- Tolerância relativa: vira o número absoluto daquela resposta, menos nas calculadas.
- Apóstrofo e aspas: vão as formas reta e curva, porque o Moodle as distingue.
- O ID da questão vai em `idnumber`.

## O que foi conferido

```bash
node --test tests/lecture-moodle-xml.test.mjs
node scripts/check-lecture-moodle-xml-browser.mjs
node scripts/benchmarks/lecture-moodle-xml/moodle.mjs <pasta do Moodle de testes>
```

O terceiro importa 35 questões, dos nove tipos, pelo importador do próprio Moodle, responde a cada uma numa tentativa inteira e compara a nota com a da aula. São 14.093 respostas, certas, parciais, erradas, com partes em branco, com número ilegível, com espaço duplo e tabulação, nos limites da tolerância e com cada unidade, em inglês e com o separador do português. **As notas foram iguais em todas as questões do primeiro grupo.** Nas do segundo, a nota diferiu só nos casos avisados, e o peso, só nas questões com aviso de peso, sempre com o valor que a janela mostra. Ele também confere textos, equações, imagens, comentários e categoria no banco de dados. [Saída completa](../scripts/benchmarks/lecture-moodle-xml/results/moodle.txt).

Das calculadas são 13 questões, respondidas em cada conjunto de valores do arquivo. Além da nota, ele confere em cada um o enunciado com os valores, o resultado da fórmula, as alternativas e a resposta certa que o Moodle mostra.

**Não foi conferido:** Moodle institucional, outras versões, outro LMS, o desenho das equações na tela do Moodle, a edição da questão depois de importada e o comportamento com várias tentativas. Do pacote de idioma português, foi usado só o separador, e não o pacote oficial.
