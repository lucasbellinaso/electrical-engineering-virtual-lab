# EEVL Lecture — motor de apresentação (L3)

O HTML salvo pelo [editor](EEVL-LECTURE-L2.md) abre como apresentação em um duplo clique, sem o editor, sem rede e sem bibliotecas externas. O arquivo continua sendo a aula editável: ao reabri-lo, o editor lê o `main` e ignora o motor, que é escrito de novo ao salvar.

## Peças

| Módulo | Papel |
| --- | --- |
| [`player.js`](../assets/js/lecture/player.js) | Motor. O código-fonte da função é incorporado ao arquivo e não depende de outros módulos. |
| [`stage-style.js`](../assets/js/lecture/stage-style.js) | Regras visuais do slide, compartilhadas pelo editor e pela apresentação. |
| [`page.js`](../assets/js/lecture/page.js) | Monta o arquivo do aluno com a CSP e os hashes do script e das folhas de estilo. |

`serializeLecture` continua gerando a forma canônica sem o motor. É essa forma que uma pessoa ou uma IA precisa escrever.

## Navegação

- **Teclado.** Setas esquerda e direita, Home e End trocam de slide. PageDown, PageUp e espaço, usados também por passadores de slides, percorrem primeiro um slide mais alto que a tela.
- **Toque.** Deslize horizontal. A rolagem vertical e o zoom por pinça continuam disponíveis.
- **Barra.** Anterior, próximo, lista de slides e tela cheia. Em tela cheia, a barra aparece com o ponteiro ou o foco na borda inferior.
- **Endereço.** O slide ativo fica no `#id`. Links internos levam a slides e a objetos.
- **Foco.** Campos, componentes e áreas com rolagem própria mantêm suas teclas. Ao trocar de slide, o foco vai para o título. Se estava na barra, permanece nela e o leitor de tela recebe um anúncio.

## Escala

O slide usa um plano de 960 por 540 unidades, ampliado ou reduzido para caber na janela. Um slide pouco mais alto encolhe até 80%. Acima disso, rola na vertical. Com menos de 640 px de largura, o texto reflui e os objetos posicionados voltam à ordem de leitura.

Na impressão, cada slide ocupa uma página. O conteúdo encolhe até a metade do tamanho antes de continuar em outra página.

## Vistas de componentes

O motor aceita vistas associadas ao `id` de um objeto:

```js
{ mount(container, { scale }) { return { resize({ scale }) {}, unmount() {} }; }, snapshot() { return node; } }
```

A vista existe enquanto o slide está no palco. Fora dele e na impressão, aparece o resultado de `snapshot()`, que não inicia cálculos. Ao imprimir, o motor gera instantâneos de todas as vistas com o estado atual da sessão, antes de medir as folhas. A vista ativa continua montada e volta com o mesmo foco. A sessão fica fora dos slides e pertence ao componente. O [ensaio com sessão simulada](../experiments/lecture-l3/simulated-views.js) usa duas vistas em slides diferentes. O formato da aula ainda não declara componentes; isso pertence ao L5.

## Evidência

| Critério (seção 6.4 do [plano](EEVL-LECTURE-PLAN.md)) | Verificação |
| --- | --- |
| 1. Arquivo local e sem JavaScript | Aula do editor aberta por `file://` sem rede, com objetos a até 1 unidade da posição no editor. Os três slides são lidos em sequência sem JavaScript. |
| 2. Teclado, toque e foco | Teclas, deslize, links, anúncio e foco visível. |
| 3. Escala | Celular deitado e em pé, tela cheia, Canvas com um pixel por pixel da tela e ponteiro correto em duas escalas. |
| 4. Sessão | Valor preservado ao avançar e voltar, uma vista ativa por slide e PDF com o estado atual em todas as vistas, sem nova simulação, inclusive com um controle ativo e a curva ainda não visitada. |
| 5. CSP | Sem `unsafe-inline` e sem violações por arquivo e por HTTP. O arquivo não contém controles docentes. |

```sh
node --test tests/lecture-page.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l3-browser.mjs
```

## Limites

- Verificado em Chrome, com teclado e toque emulados. Firefox, Safari, leitores de tela, aparelhos físicos e Moodle ainda requerem teste.
- As equações aparecem como LaTeX até o L4.
- A nota docente fica oculta, mas permanece legível no código do arquivo.
- O editor ainda não tem um botão para apresentar: salve a aula e abra o arquivo.
- As alças de mover e redimensionar passaram para fora do objeto, para que o texto tenha a mesma largura no editor e na apresentação.
