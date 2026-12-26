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
- `data-app-from="lesson"` é opcional e pede o aplicativo [dentro do arquivo da aula](#dentro-da-aula). Exige o modo compacto.
- `data-app-values`, `data-app-part`, `data-app-controls` e `data-app-limits` são opcionais e guardam [o que o professor preparou](#valores-e-controles). Exigem o modo compacto.
- O conteúdo é um único link, no site do EEVL, sem parâmetros nem fragmento. O texto do link é o título mostrado.
- Posição e tamanho são opcionais. Sem eles, o aplicativo ocupa a largura do slide e 380 px de altura.
- O editor avisa quando o `id` e o endereço não são do mesmo aplicativo do catálogo.

Sem JavaScript, resta o link.

## Valores e controles

Nas propriedades de um aplicativo com modo compacto, **Definir valores e controles** abre o aplicativo em uma janela. O professor o deixa como ele deve abrir no slide e marca o que o aluno pode mudar. **Usar na aula** guarda o que ele escolheu:

| Atributo | O que guarda | Sem ele |
| --- | --- | --- |
| `data-app-values` | Os valores, em JSON: `{"version":1,"state":{…}}`, com até 14.000 bytes, contados também como vão no endereço (`1e9` vira `1000000000`). São os mesmos do [endereço](LESSON-VIEW.md#valores-no-endereço) | Os valores iniciais do aplicativo |
| `data-app-part` | A parte que aparece primeiro, como `timeline` | A primeira |
| `data-app-controls` | Os controles que o aluno pode mudar, separados por espaço, como `mean buffer`. Vazio é nenhum | Todos |
| `data-app-limits` | A faixa dos controles numéricos, como `buffer=10:40:5 mean=1:8`: mínimo, máximo e passo. Qualquer um pode faltar, como em `buffer=:40` | A faixa do aplicativo |

- O que fica igual ao aplicativo não vai para a aula.
- Os controles fixos saem da tela, e o espaço fica para os outros e para os resultados. **Valores fixos** mostra quanto eles valem.
- **Limitar a faixa dos valores** dá mínimo, máximo e passo a um controle numérico que o aluno muda. A faixa aparece abaixo do nome do controle. Um número digitado fora dela não muda os resultados e, ao sair do campo, vai para o valor mais próximo. Uma experiência guiada também fica dentro da faixa.
- O valor do professor precisa estar na faixa, e ela não passa da faixa do aplicativo. O mínimo, o máximo e o passo seguem o passo do próprio campo: em um que vai de 10 em 10, a partir de 10, a faixa pode começar em 20, mas não em 15. A janela avisa e **Usar na aula** espera. Numa aula escrita à mão, o aplicativo fecha a faixa nos valores que o campo alcança.
- **Restaurar padrão**, no slide, volta aos valores do professor.
- Uma experiência guiada muda todos os valores, também os fixos. Para evitar isso, deixe-a desmarcada.
- **Simulador completo ↗** abre a página do site com todos os controles, nos valores do slide. Os controles fixos orientam o aluno; não são uma restrição.
- Vale para o aplicativo aberto do site e para o guardado na aula. Dois slides com o mesmo aplicativo podem ter valores diferentes.
- Uma imagem enviada pelo professor na Compressão com DCT não vai com os valores, e a janela não oferece o envio.
- Com um valor que o aplicativo não aceita, a janela avisa e **Usar na aula** espera a correção.
- Quem confere os valores guardados é o aplicativo, ao abrir. Se não os aceita, ele avisa e abre com os seus.
- A janela usa o site, como a prévia do editor: no editor em arquivo local, precisa de internet.

## Dentro da aula

O aplicativo abre do site, com internet. Nas propriedades, **Guardar na aula, para funcionar sem internet** o leva dentro do arquivo HTML, e o editor mostra quantos KB isso acrescenta. Vale para os quatro aplicativos com modo compacto. Dois slides com o mesmo aplicativo levam um só pacote, e uma aula com os quatro fica com cerca de 0,8 MB.

| Parte do pacote, em KB | Codificação de entropia | Streaming adaptativo | Modulação digital | Compressão com DCT |
| --- | --- | --- | --- | --- |
| Código, sem o KaTeX | 35 | 27 | 37 | 32 |
| Estilo do site e do aplicativo | 39 | 35 | 42 | 35 |
| Equações desenhadas | 67 | 73 | 108 | 82 |
| Textos, no idioma da aula | 8 | 6 | 7 | 7 |
| Conteúdo da página | 6 | 7 | 9 | 6 |
| Caracteres trocados por códigos, para o texto não ser lido como HTML | 8 | 7 | 12 | 8 |
| **Total** | **163** | **156** | **215** | **170** |

- Os resultados são os do site: é o mesmo código. As equações são desenhos, como as da aula, e um leitor de tela lê o LaTeX.
- A aula com todos os aplicativos dentro dela não alcança nenhum site. A CSP autoriza cada script e cada estilo por hash.
- O aplicativo roda em um quadro com `sandbox`, sem origem própria: ele não lê nem altera a aula, e não guarda nada no navegador.
- Na Compressão com DCT, o leitor também pode enviar uma imagem sem internet: ela é lida no próprio navegador.
- **Simulador completo ↗** leva os valores para a página completa, com internet.
- O pacote é montado ao salvar, com os arquivos do site naquele momento. Uma aula já salva continua com a versão que tinha. Para atualizar, abra e salve de novo.
- Se o pacote não puder ser carregado, a aula é salva com um aviso e o aplicativo abre do site.
- A prévia do editor sempre usa o site. Para ver a versão guardada, abra o arquivo salvo.

Para oferecer outro aplicativo, veja [LESSON-VIEW.md](LESSON-VIEW.md#dentro-do-arquivo-da-aula).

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
node --test tests/lecture-app.test.mjs tests/lecture-embedded-app.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l5-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-embedded-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-app-setup-browser.mjs
```

O primeiro roteiro usa uma cópia local do site, que sai do ar durante o teste. O segundo salva a aula com o aplicativo dentro, abre o arquivo sem rede e compara com o site os textos, os valores, as cores e as imagens dos quatro aplicativos. O terceiro prepara cada aplicativo no editor e confere, na prévia e na aula salva sem rede, os valores, a parte inicial e os controles de cada escolha. Os dois últimos também rodam no GitHub, quando uma mudança alcança o editor ou um desses aplicativos.

## Limites

- A aula confere se o site responde, não se o aplicativo ainda existe. Se o endereço mudar, aparece a página de erro do site.
- Fora do arquivo da aula, o aplicativo precisa de internet.
- As opções de uma lista, como a duração do segmento, ainda não podem ser limitadas. Os aplicativos sem modo compacto abrem sempre com os valores iniciais.
- **Simulador completo ↗**, no modo compacto, [leva os valores](LESSON-VIEW.md#valores-no-endereço) para a página completa. Os aplicativos sem modo compacto já aparecem com a página inteira e não têm esse link.
- Sem modo compacto, aparece a página inteira, com cabeçalho, no idioma do navegador ou da última escolha no site.
- Com o foco dentro do aplicativo, as setas do teclado são dele. Os botões da aula continuam funcionando.
- Fora do palco, o Chrome para o desenho e reduz os temporizadores do aplicativo. Um cálculo em `Worker` continua. Entre os aplicativos do catálogo, isso importa em FastSim e EEVL Scripts, que ficam para as etapas L6 e L7.
- As miniaturas mostram só o título do aplicativo. Mostrar o estado depende do contrato de montagem descrito no [plano](EEVL-LECTURE-PLAN.md).
- Verificado em Chrome. O aplicativo dentro da aula também abriu por duplo clique, sem rede, no Firefox 162, com os mesmos números. Safari, celular e Moodle ainda requerem teste.
