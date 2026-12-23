# EEVL Lecture — layouts de slides

Um layout organiza o início de um slide: onde ficam o título e as áreas de conteúdo e para que serve cada uma. Depois disso, todos os elementos continuam livres.

| Layout | Áreas |
| --- | --- |
| Capa | Título centralizado e subtítulo opcional |
| Somente título | Título no alto |
| Título e conteúdo | Título e uma área |
| Duas colunas | Título e duas áreas lado a lado |
| Comparação | Título e duas colunas, cada uma com subtítulo e área |
| Em branco | Nenhuma |

## No editor

- **Novo slide** insere o último layout utilizado, depois do slide selecionado. A seta ao lado abre a galeria. O botão com o retângulo vazio insere um slide em branco. As mesmas opções estão no menu do slide e no da miniatura.
- Uma aula nova começa com a Capa. Enquanto nenhum layout é escolhido, o botão segue com Título e conteúdo. Ao abrir um arquivo, segue o último layout da aula, sem contar a capa.
- **Layout do slide**, no painel Propriedades e nos menus, troca o layout do slide atual. Escolher de novo o mesmo layout devolve os conteúdos às áreas e repõe as áreas excluídas.
- Um clique em uma área vazia começa a escrita. Os botões da área inserem texto, lista, equação, código, imagem ou [aplicativo](EEVL-LECTURE-L5.md). A barra de ferramentas preenche a área selecionada ou, sem seleção, a primeira área de conteúdo livre. Sem área livre, insere um objeto como antes. Formas e setas não ocupam áreas.
- O título também pode ser movido, redimensionado, girado e excluído. Um título excluído volta pelo campo Título do slide. A cópia de um título é um subtítulo, pois cada slide tem um só título.
- No menu do objeto, "Voltar à posição automática" devolve o título ou o conteúdo ao lugar previsto no layout.

As indicações das áreas vazias são desenhadas pela folha de estilo do editor e não são texto do slide. Elas não aparecem nas miniaturas, na apresentação, na impressão nem no arquivo.

## Troca de layout

1. O título vai para o lugar do título. Em branco, um título com texto fica onde está.
2. Cada conteúdo vai para a próxima área livre com a mesma função, na ordem de leitura. O subtítulo da capa vira conteúdo, e um parágrafo pode virar subtítulo.
3. Os excedentes dividem a última área de conteúdo, um abaixo do outro. Na Capa, ficam abaixo do subtítulo. Em Somente título e Em branco, não saem do lugar. Em layouts de duas colunas, cada conteúdo permanece na sua coluna, junto do seu subtítulo, mesmo com áreas vazias. Quando são muitos, os intervalos e as alturas diminuem; se nem a altura mínima couber, sobrepõem-se em cascata.
4. Objetos posicionados à mão fora das áreas, formas, setas e notas não mudam.
5. Áreas vazias do layout anterior saem, e as do novo aparecem. Uma área vazia citada por um link permanece.

Nenhum conteúdo é removido, e a troca é um só passo do histórico. Um conteúdo que ocupava uma área e foi movido à mão volta para uma área e perde a rotação. Ao voltar ao layout anterior, os conteúdos retornam às suas áreas.

## Arquitetura

- O [catálogo](../assets/js/lecture/layouts.js) contém só dados, em unidades do slide de 960 × 540. Uma área tem função (`subtitle`, `heading` ou `content`) e caixa. Um layout novo é mais uma entrada, com os nomes em três idiomas. As miniaturas da galeria são desenhadas a partir dessas caixas.
- As [operações](../assets/js/lecture/slide-layout.js) de criar, trocar, mover o título e empilhar excedentes não usam DOM.
- **Layout e tema são independentes.** O catálogo não tem cor, fonte nem fundo, e os [temas](EEVL-LECTURE-L2B.md) não têm posição. A ligação é a função da área, gravada em `data-area`: a folha do palco a usa para dar tamanho e cor com as variáveis do tema. Um tema da UFSM, do DERlab ou do EEVL poderá usar os mesmos layouts.
- Uma área vazia é um objeto comum, sem texto. Por isso, seleção, alças, guias, teclado, cópia e histórico são os que já existiam.
- A lista `offers` do catálogo diz o que uma área oferece. Tabelas e gráficos entram nela quando o editor puder inseri-los.

## Formato

Os atributos são opcionais, e a versão da convenção continua 1.

```html
<section data-layout="title-content" id="slide-2">
  <h2 data-layout-height="92" data-layout-layer="0" data-layout-width="874" data-layout-x="0" data-layout-y="-18">Circuito RC</h2>
  <div data-area="content" data-layout-height="376" data-layout-layer="0" data-layout-width="874" data-layout-x="0" data-layout-y="86" data-role="text" id="conteudo-1" hidden>
    <p></p>
  </div>
</section>
```

| Atributo | Regra |
| --- | --- |
| `data-layout` no `section` | `cover`, `title-only`, `title-content`, `two-columns`, `comparison` ou `blank` |
| `data-layout-*` no `h2` | Posição do título, só em slide com `data-layout`. Sem os atributos, vale a do catálogo. |
| `data-area` no objeto | `subtitle`, `heading` ou `content`. Não se aplica a notas e formas. |
| `data-column` no objeto | `0` ou `1`, só com `data-area`. Guarda a coluna de origem enquanto o slide está em um layout sem colunas. |
| `hidden` | Marca o título ou a área vazia. Com conteúdo, o arquivo é recusado. |

Em um slide com `data-layout`, as coordenadas partem do ponto (43, 38) do slide, e o título pode ficar vazio. Sem ele, partem de baixo do título, como antes, e o título é obrigatório.

## Compatibilidade

Aulas anteriores abrem e são salvas sem mudança. Um slide antigo só passa a ter `data-layout` quando seu layout é trocado ou quando seu título é movido ou excluído. Nesse momento, as coordenadas dos objetos são ajustadas para que eles fiquem no mesmo lugar. Versões anteriores do editor recusam aulas que usam os atributos novos.

## Limitações

- O texto não diminui para caber na área. O que passa da caixa rola, como nos demais objetos posicionados.
- Uma imagem é ajustada à área sem corte, e a caixa selecionada continua do tamanho da área.
- O editor ainda não insere tabelas, gráficos nem aplicativos. Uma tabela já existente na aula pode ocupar uma área.
- Não há layouts criados pelo usuário nem slide mestre.
- Os testes usam o Chrome. Firefox, Safari e aparelhos físicos ainda requerem teste.

## Reprodução

```sh
node --test tests/lecture-layouts.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-layouts-browser.mjs
```
