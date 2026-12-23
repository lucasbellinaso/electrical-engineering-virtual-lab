# EEVL Lecture — edição visual inicial (L2)

O [editor experimental](../experiments/lecture-l2/index.html) abre e salva a [convenção de HTML nativo v1](EEVL-LECTURE-FORMAT.md). O palco usa a geometria compartilhada do EEVL para converter as coordenadas do ponteiro e encaixar movimentos em uma grade de quatro unidades. O histórico guarda transações do documento. Alterações sucessivas no mesmo campo e cada gesto completo de arraste contam como uma ação.

## Autoria

- Criar, selecionar, ordenar e remover slides pela lista de miniaturas. O organizador em grade permite percorrer e reordenar as miniaturas.
- Selecionar vários slides na coluna (Ctrl+clique, Shift+clique, Shift+setas, Ctrl+A; no toque, pelo menu da miniatura) para movê-los juntos, copiar, recortar, colar, duplicar e excluir. Esc termina a seleção.
- Adicionar texto e incorporar imagens PNG, JPEG, GIF ou WebP. Editar textos, títulos, texto alternativo e conteúdo textual de uma célula existente no inspetor.
- Selecionar, mover, redimensionar e girar objetos no slide ou pelos campos do inspetor, com os [gestos da interface](EEVL-LECTURE-UI.md#mover-redimensionar-e-girar). As setas movem o objeto em uma unidade, e Shift amplia o passo.
- Salvar e reabrir o HTML. Quando o navegador oferece acesso de escrita ao arquivo selecionado pelo editor, Salvar grava nesse arquivo. No modo portátil ou em navegadores sem esse acesso, Salvar gera um download.
- A geometria é mantida na marcação do documento. O [motor do L3](EEVL-LECTURE-L3.md) aplica essa geometria ao abrir o HTML salvo.

O caso principal vem da [aula de Sistemas de Arquivos Distribuídos](../experiments/lecture-l1/sistemas-arquivos.html). O segundo caso, [resposta de um circuito RC](../experiments/lecture-l2/resposta-rc.html), verifica a conservação simultânea de imagem incorporada e LaTeX. A curva usa a expressão fechada normalizada de carga para um capacitor inicialmente descarregado, com a abscissa medida em constantes de tempo.

## Reprodução

Sirva a raiz do repositório por HTTP e abra `experiments/lecture-l2/`. A interface usa pt-BR, inglês e espanhol. O idioma da interface é independente do idioma do conteúdo da aula.

```sh
node --test tests/lecture-editor.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l2-browser.mjs
```

Para gerar também um editor que abre diretamente como arquivo local, a ferramenta de desenvolvimento esbuild reúne os módulos existentes. O empacotador inclui a aula de referência, CSS, JavaScript e os hashes da política de conteúdo. O navegador não precisa de esbuild.

```sh
npm exec --package=esbuild@0.25.12 -- esbuild experiments/lecture-l2/editor.js --bundle --format=esm --target=es2022 --outfile=lecture-editor.bundle.js
node scripts/build-lecture-l2-offline.mjs lecture-editor.bundle.js eevl-lecture-l2.html
```

## Limites da etapa

Imagens vinculadas permanecem no arquivo e aparecem como marcadores no inspetor visual. A criação e a formatação de tabelas estão na [interface do editor](EEVL-LECTURE-UI.md#tabelas). O [L4](EEVL-LECTURE-L4.md) acrescenta texto formatado e equações desenhadas. Importação de HTML livre, edição estrutural de tabelas e apresentação do palco seguem as demais etapas.
