# EEVL Lecture — aplicativos na aula (L5, primeira parte)

O botão **Adicionar aplicativo ou link** abre os aplicativos do catálogo do EEVL, com busca. O escolhido entra no slide e funciona ao apresentar. Um endereço externo entra como link. O mesmo comando está no menu do slide e nas áreas vazias dos [layouts](EEVL-LECTURE-LAYOUTS.md).

No editor, o aplicativo aparece como um quadro com o título e se move, gira, copia e troca de layout como os demais objetos. Enter, um duplo clique ou **Trocar aplicativo**, no menu e nas propriedades, abre de novo a escolha.

## Formato

```html
<div id="aplicativo-1" data-app="entropy-coding" data-app-view="compact">
  <a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html">Codificação de entropia: Huffman e aritmética</a>
</div>
```

- `data-app` é o `id` do aplicativo em [`data/simulators.json`](../data/simulators.json).
- `data-app-view="compact"` é opcional e pede o [modo compacto](LESSON-VIEW.md). Em um aplicativo que não o oferece, a aula abre a página inteira.
- O conteúdo é um único link, no site do EEVL, sem parâmetros nem fragmento. O texto do link é o título mostrado.
- Posição e tamanho são opcionais. Sem eles, o aplicativo ocupa a largura do slide e 380 px de altura.
- O editor avisa quando o `id` e o endereço não são do mesmo aplicativo do catálogo.

Sem JavaScript, resta o link.

## Na apresentação

- O aplicativo abre na primeira visita ao slide e continua montado. Ao voltar, está como foi deixado.
- Antes de abrir, a aula confere se o site responde. Sem internet, mostra o link, um aviso e **Tentar de novo**.
- Na impressão e no PDF, um aplicativo já aberto aparece no estado em que está, com texto e gráficos nítidos. Um que ainda não foi aberto aparece com o título e o endereço: antes de gerar o PDF, passe pelos slides. As cores de fundo só são garantidas no modo compacto; na página inteira, o navegador pode omiti-las.
- O aplicativo roda em um quadro com `sandbox`, na origem do site. Ele não lê a aula nem a troca por outra página quando a aula está em outra origem, como no computador do aluno ou no Moodle. Uma aula publicada no próprio site do EEVL, e a prévia do editor, têm a mesma origem do aplicativo e não têm essa separação.
- A CSP da aula só libera o endereço do EEVL, e só quando há aplicativo nela.

## Na importação

Um `iframe` com endereço de um aplicativo do catálogo vira aplicativo. O mesmo vale para um parágrafo que contém apenas esse link. O texto do link, ou o `title` do quadro, vira o título. Parâmetros do endereço não são mantidos e entram no relatório. Um link no meio do texto continua link, e os demais quadros seguem a regra do [L1b](EEVL-LECTURE-L1B.md).

## Reprodução

```sh
node --test tests/lecture-app.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l5-browser.mjs
```

O roteiro usa uma cópia local do site, que sai do ar durante o teste.

## Limites

- A aula confere se o site responde, não se o aplicativo ainda existe. Se o endereço mudar, aparece a página de erro do site.
- O aplicativo precisa de internet e abre com os parâmetros iniciais.
- Sem modo compacto, aparece a página inteira, com cabeçalho, no idioma do navegador ou da última escolha no site.
- Com o foco dentro do aplicativo, as setas do teclado são dele. Os botões da aula continuam funcionando.
- Fora do palco, o Chrome para o desenho e reduz os temporizadores do aplicativo. Um cálculo em `Worker` continua. Entre os aplicativos do catálogo, isso importa em FastSim e EEVL Scripts, que ficam para as etapas L6 e L7.
- Escolher a parte inicial do aplicativo, guardar parâmetros e mostrar o estado nas miniaturas dependem do contrato de montagem descrito no [plano](EEVL-LECTURE-PLAN.md).
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
