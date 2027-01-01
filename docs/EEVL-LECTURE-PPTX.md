# EEVL Lecture: importar PowerPoint, ensaio e escolha (L1c.0)

**Estado: ensaio feito, importador ainda não.** O editor não abre `.pptx`. Este documento diz qual biblioteca usar, por quê e o que falta. A decisão de incorporar é do autor do projeto. Tudo o que está aqui foi **[Verificado por execução]** em 31/12/2026, no Chrome, sob a mesma CSP do editor, salvo onde está escrito **[Pendente]**.

## Recomendação

Usar a parte de leitura do **[PPTX2HTML](https://github.com/g21589/PPTX2HTML)** (MIT, commit `c8a96eb`, sem dependências), com uma alteração pequena e um adaptador nosso, em um Worker e carregado só quando o professor importa.

- É a única das seis que resolve, no modelo, tamanho herdado do mestre e posição dentro de grupos, e uma das duas que leem as anotações.
- Funciona sem documento (DOM), por isso cabe em um Worker.
- As 633 apresentações públicas válidas viraram aulas aceitas pelo Lecture, com o texto de cada objeto igual ao do modelo lido.
- As equações do Office chegam a LaTeX com um conversor nosso de 76 linhas.

Não usar a parte que desenha a apresentação (`renderSlides`): o Lecture já desenha os próprios objetos.

## As seis bibliotecas

Duas aulas próprias de 7 slides (16:9 e 4:3), com gabarito, têm 26 itens a preservar. Depois, 633 arquivos públicos de teste do Apache POI (`87d1039`) e do LibreOffice (`f8b1a3e`).

| Biblioteca | Versão | Itens certos no modelo | Letras encontradas | Número de imagens | Tempo: metade / 95% / pior | Tamanho (gzip) | Worker |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **PPTX2HTML** | `c8a96eb` | **24 de 26** | 99,9% | 99,8% | 2 / 7 / 340 ms | 138 KB (só leitura: 85 KB) | sim |
| pptx-parser (`@fefeding/ppt-parser` 1.0.39) | `d787039` | 20 | 91,9% | 96,3% | 8 / 28 / 878 ms | 165 KB | sim |
| pptx-viewer | `51f1cad` | 16 | 78,7% | 98,3% | 4 / 23 / 1763 ms | 18 KB | não |
| pptx-renderer 1.4.0 | `502a4a4` | 11 | 100% | 100% | 11 / 25 / 715 ms | 401 KB | não |
| PPTXjs 2.0.0 | `1a46ed1` | 8 | 83,9% | 65,1% | 2 / 7 / 364 ms | 80 KB | sim |
| pptx-to-html 1.1.3 | `c074c85` | 3 | 100% | 99,0% | 5 / 28 / 896 ms | 48 KB | não |

Como ler a tabela:

- **"Itens certos no modelo" não é qualidade de desenho.** O pptx-renderer e o pptx-to-html resolvem estilos só ao desenhar. Para nós isso não serve, porque a aula precisa de objetos editáveis.
- **"Letras encontradas" e "Número de imagens" são contagens.** Dizem quantas letras e imagens do XML a biblioteca também tem, no arquivo inteiro. Não provam a ordem, o lugar ou que a imagem é a mesma. Servem para descartar, não para aprovar. Para a escolhida, isso foi medido por slide e por objeto, mais abaixo.
- Esta tabela é das bibliotecas **originais**. A alteração só entra no caminho até a aula.
- Os arquivos públicos são casos de teste, muitos com um só slide. **Não são aulas reais.**
- No PPTX2HTML, os dois itens que faltam são os das equações. A alteração abaixo os resolve.

## Segurança: o que foi medido

Onze arquivos feitos para atacar o leitor: imagem externa, HTML e SVG com script, entidades XML, XML malformado, 400 MB comprimidos, aninhamento profundo, ciclo de relações, arquivo cortado e arquivo que não é ZIP.

**Como a rede foi observada.** O Chrome só tinha uma saída, um proxy que recusa tudo e anota cada tentativa da página, dos quadros e dos Workers. Antes de cada rodada, uma página e um Worker sem CSP pedem endereços de controle, e a rodada só vale se os três pedidos aparecerem. O servidor local anota os pedidos que não passam pelo proxy.

| Caminho | Resultado |
| --- | --- |
| Os 11 arquivos no modelo das seis bibliotecas | Nenhuma tentativa de rede, nenhum script executado |
| Os 11 no conversor do ensaio, em Worker, com leitura e validação da aula | 10 convertidos, 1 recusado (não é ZIP). Nenhuma tentativa de rede, nenhum script executado |
| Os 10 convertidos no editor: abrir, ver cada slide, apresentar, salvar e reabrir | Idem, e nenhum `script`, `onerror`, `onload` ou link `javascript:` na página |
| As 633 públicas no conversor | Nenhuma tentativa de rede |

Nas aulas próprias, limpas ou hostis, o editor registra dois bloqueios de estilo da CSP. Vêm da seta de `\vec`, e não da importação: com a correção da #1065 são zero, conferido em três delas.

**O que a alteração muda no PPTX2HTML:**

| Caso | Original | Com a alteração |
| --- | --- | --- |
| 400 MB dentro do ZIP | Abre tudo, cerca de 1 s | Para no limite de 64 MB por parte, antes de reservar mais memória, e avisa |
| Aninhamento profundo no XML | 7,8 s até esgotar a pilha | Para no limite de 200 níveis. O slide fica vazio, com aviso |
| XML cortado no meio | Perde conteúdo **sem avisar** | A parte aparece no relatório |
| Muitas entradas no ZIP | Sem limite | Recusa ao passar de 5.000, ao ler o índice |
| Equação do Office | Trocada pela figura | Conservada |

A alteração está em [`pptx2html.patch`](../scripts/benchmarks/lecture-pptx/pptx2html.patch), com a [licença MIT do original](../scripts/benchmarks/lecture-pptx/pptx2html.LICENSE.txt). Os endereços `javascript:` continuam no modelo como texto. Quem os recusa é o adaptador, que só aceita `http` e `https`, e depois a validação da aula.

### Riscos que continuam

**Isto não é uma garantia contra ZIP ou XML malicioso.** São 11 casos, e a alteração só trata os que estão na tabela. Falta, para a L1c:

- Limite do número de nós XML, do tamanho do próprio arquivo, da razão de compressão e da cadeia de relações.
- Tempo máximo e cancelamento no importador. No ensaio, quem encerra o Worker é o teste, aos 20 s.
- Validação estrita do XML. O leitor é tolerante: só avisa quando sobra elemento aberto, e não percebe uma etiqueta fechada com outro nome.
- Repetir o teste no importador de verdade, também no Firefox e no Safari.

## Do modelo à aula

O adaptador do ensaio ([`adapter.js`](../scripts/benchmarks/lecture-pptx/adapter.js)) escreve o HTML do Lecture, que passa pela leitura, validação e gravação de sempre. Leitor, adaptador, equações e gráficos somam 130 KB em gzip.

Nas 633 públicas (1.268 slides), o que é mérito da biblioteca e o que é do adaptador foram medidos à parte, slide por slide. Espaços e caracteres de controle não contam.

| Medida | Resultado |
| --- | --- |
| Aulas aceitas, e iguais depois de salvar e reabrir | 633 de 633 |
| **Adaptador, do modelo à aula:** objetos com texto que estão no mesmo slide, com o texto idêntico e na mesma ordem | 4.490 de 4.490, sem nenhum a mais |
| **Biblioteca, do XML do slide ao modelo:** letras encontradas no mesmo slide | 127.114 de 127.331 (99,8%) |
| Biblioteca: letras do modelo que são do próprio slide (precisão) | 127.114 de 142.599 (89,1%) |
| Imagens PNG, JPEG e GIF com o arquivo idêntico, byte a byte, no mesmo slide | 390 de 394 |
| Conversão e validação: metade / 95% / pior | 18 / 53 / 1.122 ms |
| Objetos com tipo próprio no Lecture | 6.042 de 8.398 (72%) |
| Desenhos em SVG: movem e mudam de tamanho, mas as linhas não são editadas | 2.356 (28%), 1.265 deles em um só arquivo |

"Tipo próprio" inclui 632 imagens. Em 476 arquivos não sobrou nenhum desenho.

**As divergências**, todas em [`results.json`](../scripts/benchmarks/lecture-pptx/results.json):

- **Faltam 217 letras, em 19 slides.** São textos em fontes de símbolos (Wingdings, Symbol), que a biblioteca troca pelos símbolos; datas e horas automáticas, que ela troca pelas de hoje; e uma célula mesclada.
- **Sobram 15 mil letras.** Quase todas são texto que o slide mostra, mas está escrito em outra parte: mestre, layout e SmartArt. Um menu no mestre vira objetos repetidos em cada slide. Outras 352 são símbolos, datas e números de slide escritos pela biblioteca.
- **Dois arquivos têm número de slides diferente** entre o XML e o modelo: `tdf119087` e `strict_ooxml`.
- **As 4 imagens que faltam** estão em três arquivos. Em dois, o arquivo guarda também a versão SVG, e a aula usa essa. No terceiro, a imagem está oculta.
- Nos slides em que o título não é o primeiro objeto, a ordem de leitura muda: na aula o título vem primeiro.

Essas medidas não olham cor, posição ou tamanho, e não dizem se o texto cabe na caixa. Isso foi só visto, na comparação abaixo.

**Equações do Office (OMML):** as 6 das aulas próprias saíram idênticas ao gabarito. De 104 equações reais, dos testes do LibreOffice para Word, todas geraram LaTeX aceito pelo KaTeX, e uma foi marcada como incompleta (colchetes duplos). Aceito pelo KaTeX não prova que o significado é o mesmo: para essas 104 não há gabarito.

**MathType:** só havia **um** arquivo real. Ele é reconhecido pelo tipo (`Equation.DSMT4`), a prévia em WMF aparece no lugar certo, e o relatório avisa que não é editável. Nenhuma biblioteca lê o conteúdo (MTEF), e isso não foi tentado aqui. js-cfb, mtef-go e mathtype_to_mathml ficam **[Pendentes]**.

### O que muda de aparência

Conferido lado a lado com o LibreOffice, em slides de sete apresentações (seis públicas e a própria de 16:9):

| No PowerPoint | Na aula |
| --- | --- |
| Linha simples, perto de 1,2 | 1,15, a opção mais próxima. Com o 1,4 padrão, 165 de 281 caixas de texto passavam da altura. Com 1,15 são 35, e 33 estão em uma só apresentação |
| Título sem negrito | Negrito, que é do tema do Lecture |
| Degradê | Uma cor |
| Fundo com imagem, padrão ou degradê | Não vem. Está no relatório |
| Conector em cotovelo ou curvo | Linha reta |
| Imagem espelhada | Sem o espelho |
| Imagem esticada em uma só direção | Mantém a proporção |
| Sombra, animação, transição | Não vêm |
| Gráfico | Figura em SVG |
| Cor de texto fora das nove do Lecture | A mais próxima |
| Fonte fora das disponíveis | A do tema |
| Formato 4:3 | Centrado no slide 16:9, com margens dos lados |

## Licenças e proveniência

- **PPTX2HTML**: MIT, © 2014 g21589. A versão atual foi reescrita em outubro de 2026, em grande parte com commits assinados por "Claude". É recente: convém fixar o commit e manter os nossos testes, sem contar com uma API estável.
- **As tabelas de formas não nasceram no projeto.** `presets.js` é gerado de um arquivo da norma ECMA-376 obtido no repositório do Apache POI, e `textwarps.js` de um obtido no do LibreOffice. Os dois não trazem aviso próprio de licença. **Antes de incorporar**, gerar as tabelas a partir do pacote oficial da ECMA e registrar os termos dele. A segunda só serve ao WordArt e pode sair.
- As outras: MIT, menos o pptx-renderer, que é Apache-2.0 e traz um componente MPL-2.0 (`mtx-decompressor`).
- A licença MIT do projeto não resolve, sozinha, as tabelas que vieram de outros lugares.

Nenhuma apresentação pública entrou neste repositório. De código de terceiros, só as linhas vizinhas que aparecem em `pptx2html.patch`, com o aviso MIT completo ao lado.

## Para a primeira versão (L1c)

1. Resolver a origem das tabelas de formas e incorporar só a leitura, com licença e commit registrados.
2. Levar o adaptador e o conversor de equações para módulos com testes próprios, em um Worker com tempo máximo e botão de cancelar, e com os limites que faltam.
3. Mostrar slides e relatório antes de abrir, sem trocar a aula atual.
4. Medir as caixas de texto no navegador e aumentar as que não couberem.
5. Trazer a imagem de fundo do slide, que é a perda mais visível.
6. Mostrar a figura quando a equação tiver algo desconhecido. O ensaio só avisa.
7. Decidir o que fazer com o texto do mestre, para não repetir o menu em cada slide, e com as datas automáticas.

## O que não foi testado

- **Aulas reais de professores**, com MathType e equações: é o critério de aceitação da L1c.
- Comparação com imagens do próprio PowerPoint. A referência foi o LibreOffice.
- Firefox, Safari e celular.
- Questão, simulador, PDF e SCORM em uma aula importada.
- Arquivos `.ppt` antigos e apresentações com senha.

## Refazer o ensaio

Tudo está em `scripts/benchmarks/lecture-pptx`. A receita baixa as bibliotecas e as apresentações nos commits medidos, instala as dependências do `libs-package-lock.json` sem executar nada delas, aplica a alteração em uma cópia e gera os arquivos. Foi executada do zero, e os números deste documento são dessa execução.

```
bash build.sh <pasta>                                                      # bibliotecas, apresentações e gabaritos
node run.mjs <pasta>/libs <pasta>/own <pasta>/corpus <pasta>/truth.json    # as seis, originais
node lesson.mjs <pasta>/libs <pasta>/own <pasta>/own-truth.json proprias   # até a aula, com os arquivos hostis
node lesson.mjs <pasta>/libs <pasta>/corpus <pasta>/truth.json publicas    # até a aula, com as públicas
node editor.mjs                                                            # os convertidos, no editor de verdade
node equations.mjs <pasta>/src/patched/src <pasta>/math                    # equações reais
```

- **Original e alterada não se misturam:** `pptx2html.js` é a original, `lesson.js` leva a alterada, o adaptador e as equações.
- **Ambiente:** Chrome 159, Node 22.24, Linux, em um só computador. Os tempos mudam com a máquina.
- **Conferência:** `results.json` tem o SHA-256 de cada biblioteca gerada e o da lista de apresentações públicas (`5a29edbef3a30b9e…`), além dos resultados e das divergências.
- Os testes da própria biblioteca dão 35 de 36, na original e na alterada. O que falha é o mesmo.
