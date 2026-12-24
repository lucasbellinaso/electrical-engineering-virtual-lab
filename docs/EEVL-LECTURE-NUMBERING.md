# EEVL Lecture — numeração e referências

Os números de slides, seções, equações e citações são calculados a partir da aula. Uma referência guarda só o identificador do alvo, e o texto dela muda sozinho quando algo é movido, inserido, duplicado ou apagado.

## No editor

O botão **1.2** da barra, ou "Numeração…" no menu do slide, abre a janela única. Cada mudança vale na hora e é um passo do histórico.

| Item | Uso |
| --- | --- |
| Número do slide | Mostrar ou ocultar, no formato `3` ou `3/12`, com a opção de ocultar nos slides com o layout Capa. Todos os slides entram na contagem. |
| Seções | Nome e slide em que cada uma começa. A numeração segue a ordem dos slides. "Seção…" no menu da miniatura começa uma seção naquele slide. O nome aparece acima da miniatura e na lista de slides da apresentação. |
| Equações | Contagem contínua ou por seção. A caixa **Numerar** fica abaixo do LaTeX de cada equação centralizada, na caixa de texto ou sozinha, e começa desmarcada. |
| Referências bibliográficas | Cadastro com autores, título, onde foi publicado, ano e link ou DOI, e colagem de BibTeX. |

O começo de uma seção acompanha o slide quando ele é movido. Se esse slide for excluído, a seção passa a começar no seguinte, a menos que ali já comece outra.

**Ordem.** No slide, equações e citações são contadas de cima para baixo e, lado a lado, da esquerda para a direita. Se algum objeto do slide está na posição automática de um slide sem layout, vale a ordem do arquivo. As notas do professor não geram números. O [texto de leitura](EEVL-LECTURE-READING.md) é contado antes ou depois do conteúdo do slide, conforme o lugar dele. Antes da primeira seção, a contagem por seção não tem prefixo: (1), (2), e depois (1.1).

### Referências

O botão **[1]** está na barra do texto, na barra superior e nos menus. A janela lista equações numeradas, seções, slides e fontes, com busca. A referência entra no cursor, no fim do texto do objeto selecionado ou em uma caixa nova. Antes do número de uma seção ou de um slide, o editor escreve a palavra no idioma da aula; ela é texto comum e pode ser mudada. Um clique seleciona a referência, e outro troca o alvo.

Sem o alvo, a referência mostra **??** em destaque, também na apresentação. O rodapé avisa e leva a cada uma. O identificador de um alvo apagado não é dado a outro objeto enquanto houver referência a ele. Se só a caixa Numerar for desmarcada, marcá-la de novo recupera as referências.

Na apresentação e no arquivo, um clique leva à equação, ao início da seção ou ao slide. Uma citação abre o link da fonte em outra aba ou, sem link, vai ao slide de referências.

Ao colar um trecho, as referências e a numeração vão junto. O que foi recortado mantém os identificadores; uma cópia recebe outros, e as referências internas dela apontam para a própria cópia. O que vem de outra aula fica com "??" nas referências externas ao trecho, pois os mesmos identificadores ali indicam outras coisas.

### Referências bibliográficas

As citações seguem o estilo do IEEE: `[1]`, na ordem da primeira citação. A primeira citação cria o slide **Referências** no fim da aula, e a última retirada o remove. A lista usa tamanho 16 e continua em outros slides quando não cabe. Posição, título, layout, tema e tamanho da letra podem ser mudados e são preservados; o texto é sempre o do cadastro. Excluir o slide desativa a lista, que volta pela janela.

O editor escreve apenas os campos preenchidos. Um DOI vira `https://doi.org/…`, e outros endereços precisam ser HTTP ou HTTPS.

O [leitor de BibTeX](../assets/js/bibtex.js) é próprio e só trata texto. Ele aceita chaves, aspas, `@string`, `#` e acentos do TeX, e segue adiante depois de uma entrada com erro. Os prenomes são abreviados. Volume, número, páginas e edição ficam em "Onde foi publicado". Uma entrada sem título não é importada e é citada no aviso, e uma fonte idêntica não entra duas vezes.

## No campo de texto do painel

| No campo | Significado |
| --- | --- |
| `[@eq-1]` | Referência ao identificador `eq-1` |
| `$$x$$ {#eq-1}` | Equação numerada |
| `$$x$$ {#eq-1 -}` | Equação sem número que ainda é alvo de uma referência |

## Formato

```html
<main data-eevl-lecture-version="1" data-number-slides="n/total" data-number-cover="hidden" data-number-equations="section" lang="pt-BR">
  <h1>Circuitos</h1>
  <section data-section="secao-1" data-section-title="Lei de Ohm" id="slide-1">
    <h2>Resistor</h2>
    <div data-role="text" id="texto-1">
      <p>De <a data-ref="eq-1" href="#eq-1">(1.1)</a>, conforme <a data-ref="fonte-1" href="#referencias">[1]</a>:</p>
      <p><code data-math="display" data-number="(1.1)" id="eq-1">v = R\,i</code></p>
    </div>
  </section>
  <p data-title="Título da fonte" data-role="source" hidden id="fonte-1"></p>
</main>
```

| Atributo | Regra |
| --- | --- |
| `data-number-slides`, `data-number-cover`, `data-number-equations`, `data-number-references` no `main` | `n` ou `n/total`; `hidden`; `section`; `hidden`. Sem o atributo: slides sem número, número também na capa, contagem contínua e lista de referências ativa. |
| `data-section`, `data-section-title` no `section` | Identificador e nome da seção que começa no slide, sempre juntos |
| `id` e `data-number` em `code[data-math="display"]` | Equação numerada. O número exige o `id`. |
| `a[data-ref]` | Referência a uma equação, seção, slide ou fonte. O alvo pode faltar. |
| `p[data-role="source"]` | Fonte, depois dos slides, com `id`, `data-title` e, se houver, `data-authors` (separados por `;`), `data-venue`, `data-year` e `data-link` |
| `data-generated="references"` | Caixa de texto escrita pelo editor com a lista |

O valor de `data-number` e, na referência, o texto, `href` e `data-missing` são derivados: a leitura os ignora e o salvamento os escreve de novo. Quem escreve o HTML à mão pode deixá-los vazios. O arquivo aberto direto no navegador mostra os números do último salvamento; só o número do slide e as seções da lista são calculados na hora.

## Arquitetura

- [`numbering.js`](../assets/js/lecture/numbering.js) calcula os números e resolve o conteúdo. Editor, miniaturas e arquivo recebem o mesmo resultado.
- [`numbering-edit.js`](../assets/js/lecture/numbering-edit.js) cuida das seções, dos identificadores repetidos e dos slides de referências, na mesma mudança que os exigiu.
- [`sources.js`](../assets/js/lecture/sources.js) tem o texto das fontes e os links.
- [`numbering-dialog.js`](../experiments/lecture-l2/numbering-dialog.js) e [`reference-picker.js`](../experiments/lecture-l2/reference-picker.js) são as janelas.

## Limitações

- Todas as fontes usam o mesmo modelo, com o título entre aspas. O IEEE põe o título de um livro em itálico, sem aspas.
- A divisão da lista em slides usa uma estimativa da largura das letras. Pode sobrar espaço, e uma fonte que sozinha não cabe no slide rola.
- O título do slide é texto simples e não recebe referências.
- Figuras e tabelas não têm numeração.
- O teste usa o Chrome. Firefox, Safari e aparelhos físicos ainda requerem teste.

## Reprodução

```sh
node --test tests/bibtex.test.mjs tests/lecture-numbering.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-numbering-browser.mjs
```
