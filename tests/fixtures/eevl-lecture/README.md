# EEVL Lecture — amostra para importação de aula em HTML

Esta amostra deriva de uma aula de Fundamentos de Sistemas Distribuídos, do curso de Engenharia de Telecomunicações da UNIPAMPA. Ela propõe um caso de teste para a convenção de HTML editável do nível 2 e para a importação prevista em L1b. Material didático de Bruno Boessio Vizzotto. [Plano do EEVL Lecture](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/c482ea13f2cc08f2e15aeac6caf96f1ee2b2460e/docs/EEVL-LECTURE-PLAN.md#L503-L554)

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `amostra_original.html` | Recorte da aula com os slides 3, 12 e 22. Mantém o HTML desses slides e os controles originais da aula. |
| `amostra_lecture_proposta.html` | Os mesmos slides em uma convenção experimental de HTML editável. |
| `validar_amostra.py` | Verifica equivalência, edições de exemplo e duas entradas inválidas sem executar scripts da aula. |

## Convenção proposta para esta amostra

- `main[data-eevl-lecture-version]` delimita o conteúdo editável. O valor `1` é provisório.
- Cada `section[data-slide-id]` tem identificador único e estável, título em `h2` e ordem definida pela posição no HTML.
- Texto, listas, links, código e tabelas usam elementos HTML semânticos. O conteúdo textual dentro de `pre > code` é literal. O importador precisa distinguir uma quebra de linha de uma sequência escrita como `\n`.
- `aside[data-role="speaker-note"]` identifica nota de quem apresenta. O modo de apresentação decide quando mostrá-la.
- Nesta proposta, o HTML declarativo é a fonte do conteúdo editável. A versão convertida deixa a navegação, o modo de apresentação e o botão de cópia a cargo do ambiente que a exibe.

## Critérios para testar no editor

| Caso | Resultado esperado |
| --- | --- |
| Slides | Importar os três slides na ordem original, com títulos e identificadores estáveis. |
| Slide 3, mapa do experimento | Preservar três colunas, seus cabeçalhos e cinco linhas de dados. Onde houver edição de tabelas, alterar uma célula, salvar e confirmar a mudança ao reabrir. |
| Slide 12, atualização perdida | Preservar o texto literal dos quatro blocos de código. Conferir aspas, `>`, a sequência literal `\n` do `printf` e a quebra real de linha no bloco com dois comandos. |
| Slide 22, referências | Preservar os textos e destinos dos três links e manter a nota vinculada ao slide. Onde houver edição de notas, editar e confirmar a mudança ao reabrir. |
| Versão desconhecida ou identificador repetido | Recusar a amostra com uma mensagem que identifique o problema. |

Tabela e nota exercitam a preservação de conteúdo. O primeiro editor pode relatar esses objetos como ainda sem suporte de edição visual. O plano já coloca tabelas fora do MVP. [Escopo do MVP](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/c482ea13f2cc08f2e15aeac6caf96f1ee2b2460e/docs/EEVL-LECTURE-PLAN.md#L736)

## Reproduzir a checagem da amostra

Execute os comandos na pasta extraída com Python 3.

```sh
python -m pip install lxml
python validar_amostra.py
```

A checagem compara a estrutura e o conteúdo dos arquivos. Também altera uma célula e uma nota na árvore HTML, serializa essa árvore e reabre o resultado para conferir as edições e os identificadores. A cobertura é do recorte e da convenção experimental. A integração com o editor, o isolamento de aulas importadas e a execução no Moodle ficam para testes próprios.
