# Modo compacto dos aplicativos em aulas

Dentro de um slide, a página inteira de um aplicativo ocupa espaço demais. O modo compacto tira cabeçalho, autores e introdução, mostra uma parte por vez e segue o idioma e o tema claro ou escuro da aula. Oferecem esse modo:

- [Codificação de entropia](../simulators/digital-communications/entropy-coding/index.html?lesson=1&lang=pt-BR&theme=light)
- [Streaming adaptativo](../simulators/digital-communications/adaptive-streaming/index.html?lesson=1&lang=pt-BR&theme=light)
- [Modulação digital](../simulators/digital-communications/digital-modulation/index.html?lesson=1&lang=pt-BR&theme=light)
- [Compressão de imagens com DCT](../simulators/signal-processing/image-compression-dct/index.html?lesson=1&lang=pt-BR&theme=light)

O [EEVL Lecture](EEVL-LECTURE-L5.md) abre o endereço com `?lesson=1&lang=pt-BR&theme=light`. Sem `lesson=1`, a página é a de sempre.

## Como oferecer em outro aplicativo

Vale para aplicativos que usam `common.js`, `i18n.js` e um `main.sim-wrapper`.

1. Marque cada seção do HTML com `data-part="nome"`. Uma seção pode estar em mais de uma parte: `data-part="fonte arvore"`. Não use `data-part` em um elemento que o aplicativo já esconde com `hidden`.
2. Em `locales.json`, dê o nome curto de cada parte em pt-BR, en e es, com a chave `part-nome`.
3. Depois de carregar as traduções, chame `setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullSimulator'), text: tr, fixed: t('fixedValues')})`, de [`lesson-view.js`](../assets/js/lesson-view.js).
4. O último filho do `main` ocupa a altura restante e rola. Com `.controls` e `.results` dentro dele, cada coluna rola em separado. Os demais espaços ficam no CSS do aplicativo, sob `:root[data-lesson-view]`. Um botão que só calcula de novo o que já está na tela pode sair no modo compacto.
5. Acrescente `"lessonView": true` ao aplicativo em `data/simulators.json` e a sua pasta em `LECTURE_COMPACT_APPS`, em [`app.js`](../assets/js/lecture/app.js). A aula leva essa lista no arquivo, e um teste confere se ela é igual ao catálogo.

6. Marque cada controle com `data-control="nome"`, na `fieldset` ou no `div` dele, e o grupo de experiências com `data-control="experiments"`. É o que o professor vê em [Definir valores e controles](EEVL-LECTURE-L5.md#valores-e-controles), com o texto do primeiro `data-m` de dentro, sem o que está entre `$`. Um campo sem controle não pode ser fixado, e o roteiro de navegador recusa isso. O formulário fica em `.controls`, com o botão que restaura em `.actions`.

O Lecture só envia os parâmetros a quem está na lista, com o identificador e o endereço do mesmo aplicativo. Uma página sem `data-part` também ignora o pedido e aparece inteira.

## O que a aula pede no endereço

| Parâmetro | Significado |
| --- | --- |
| `lang`, `theme` | Idioma e tema claro ou escuro da aula |
| `part=timeline` | Parte que aparece primeiro |
| `controls=mean,buffer` | Controles que o aluno muda. Os outros ficam desativados e fora da tela, com os valores em **Valores fixos**. Vazio é nenhum; sem o parâmetro, todos |
| `limits=buffer=10:40:5,mean=1:8` | Faixa dos controles numéricos: mínimo, máximo e passo. Vale para um controle com um só campo numérico, que precisa ter `min`, `max`, `step` e um `label`. Os números fora do passo do campo são ajustados para dentro dele, e as experiências guiadas precisam segui-lo. A leitura e o arredondamento estão em [`lesson-limits.js`](../assets/js/lesson-limits.js) |
| `setup=1` | Janela do editor: todos os controles ficam livres, e a página envia os valores, a parte aberta e a lista de controles, com a faixa dos numéricos, a quem a abriu, com `postMessage`, a cada mudança. Com um valor que o aplicativo não aceita, `values` vai `null` |
| `#lecture-state=…` | [Valores](#valores-no-endereço) preparados pelo professor. No slide, não aparece o aviso de que foram abertos |

## Dentro do arquivo da aula

Um aplicativo com modo compacto pode ir [dentro da aula](EEVL-LECTURE-L5.md#dentro-da-aula) e funcionar sem o site. Para oferecer isso:

1. As equações ficam em `equations.js`, com `latex` em cada item, e nos textos de `locales.json`, entre `$`. O pacote desenha as que encontra nesses dois lugares. Um valor que muda fica fora do `$`: `$Q$ = {q}`, e não `$Q = {q}$`.
2. O HTML e o que o código escreve nele não têm `style="…"`, que a CSP da aula recusa. Use classes, atributos do SVG ou `element.style`.
3. O texto dentro do `main` usa `data-m`, com a chave em `locales.json`. O pacote não traduz `data-i18n`, e o comando recusa.
4. Os arquivos que o aplicativo lê com `fetch` precisam ir no pacote. Hoje, é só o `locales.json`.
5. Se o aplicativo usa `ui/int-stepper.js`, importe `enhanceIntegerFields` e chame antes de `setupLessonParts`, para que os botões − e + de um controle fixo também fiquem fixos.
6. Acrescente `"lessonFile": true` ao aplicativo em `data/simulators.json` e rode `npm run lecture:apps`, que gera `data/lecture-apps/<id>.json`.
7. Inclua em `check-lecture-embedded-browser.mjs` as ações do leitor que o teste compara com o site.

O pacote tem o código e o conteúdo da página. O estilo e os textos entram quando a aula é salva, então mudar um deles não pede um pacote novo. Depois de alterar um módulo do pacote, rode o comando de novo: `node scripts/check.mjs` diz qual arquivo mudou.

No pacote, `common.js`, `i18n.js`, o KaTeX e o `fetch` são trocados por versões que leem [o que a aula trouxe](../assets/js/lecture/embedded/data.js).

## Comportamento

- A escolha de idioma e de tema que o leitor fez no site não é lida nem alterada.
- A página não registra o service worker, para que uma atualização não a recarregue durante a aula.
- Os links abrem em outra aba. **Simulador completo ↗** abre a página completa, com autores e citação, nos valores em que o aplicativo está no slide.

## Valores no endereço

O link **Simulador completo ↗** leva os valores depois do `#`, parte do endereço que o navegador não envia ao servidor:

```text
…/entropy-coding/index.html#lecture-state=1.<JSON compactado, em base64url>
```

O `1.` indica o JSON compactado com `deflate-raw`. A compactação leva alguns milissegundos: até ela terminar, o link usa `0.`, o mesmo JSON sem compactar. Assim, um clique, a tecla Enter ou uma cópia do endereço levam sempre o estado atual. A página completa abre as duas formas e recusa qualquer outra. O JSON tem o `id` do aplicativo, a versão do estado e o estado. Quem monta o endereço é o próprio aplicativo: uma aula aberta no computador ou no Moodle está em outra origem e não consegue ler o quadro.

A página completa abre com esses valores e diz isso abaixo da introdução. Uma recarga abre os mesmos valores. Um endereço de outro aplicativo, de outra versão ou com valores que o aplicativo não aceita é recusado, com aviso, e ficam os valores que já estavam na página. Quando o endereço deixa de ter valores, eles ficam na página e o aviso sai.

| Aplicativo | O que vai |
| --- | --- |
| Codificação de entropia | Experimento, modelo da fonte e, conforme o modelo, a mensagem ou os símbolos, as probabilidades como foram digitadas, o comprimento e a semente |
| Streaming adaptativo | Experimento, rede, vazão, escada, segmento, buffer, duração, semente e as regras mostradas |
| Modulação digital | Experimento, modulação, $E_b/N_0$, número de símbolos, erro de fase, semente, o que os gráficos mostram e a amostra inspecionada |
| Compressão de imagens com DCT | Experimento, imagem de teste, qualidade, tabela e o bloco escolhido. Uma imagem enviada pelo leitor não vai, e a página avisa |

Não vão a parte aberta, o idioma nem o tema: a página completa usa os que o leitor escolheu no site. Com um valor inválido no slide, o link continua com os últimos valores aceitos, que são os dos resultados na tela.

### Como oferecer

O módulo é [`app-state.js`](../assets/js/app-state.js). O aplicativo declara:

```js
const state = {id: 'entropy-coding', version: 1, check: checkState, read: () => ({…}), write: input => {…}};
await openAppState(state, t);
setupLessonParts({label, fullPage: t('fullSimulator'), stateHash: () => appStateHash(state), text: tr, fixed: t('fixedValues')});
// No slide, restaurar volta aos valores do professor.
reset.addEventListener('click', () => { if (!resetAppState(state)) selectPreset('text'); });
```

- `check` fica no modelo, sem DOM. Devolve uma cópia só com os campos do estado ou lança um erro. O endereço é escrito por qualquer pessoa: confira tipo, limites e listas fechadas, e nunca execute o conteúdo.
- Chame `appStateChanged()` depois de aplicar uma mudança. O link já segue os eventos `input`, `change` e `click`; o aviso cobre o que termina depois deles, como a leitura de um arquivo.
- Aumente `version` só quando um estado antigo deixar de valer. O estado não está apenas em links: ele também fica [guardado nas aulas salvas](EEVL-LECTURE-L5.md#valores-e-controles). Com outra versão, a aula abre com os valores iniciais do aplicativo e um aviso, e o professor perde o que preparou.
  - Para um campo novo, mantenha a versão e faça `check` completar o que falta com o valor que o aplicativo usava antes.
  - Se a mudança for inevitável, o aplicativo precisa converter o estado da versão anterior. Hoje `readAppState` recusa qualquer outra versão antes de chamar `check`, então a conversão começa por ali.
- O estado no endereço tem até 20.000 caracteres. Se ele só couber compactado, o link espera a compactação. Se nem assim couber, abre a página sem estado, e o aplicativo precisa oferecer um arquivo. Nos quatro atuais, o maior estado aceito cabe sem compactar, e um teste confere.

## Reprodução

```sh
node --test tests/lesson-view.test.mjs tests/lesson-limits.test.mjs tests/app-state.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lesson-view-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-app-state-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-app-setup-browser.mjs
```

O roteiro percorre todas as partes de cada aplicativo que declara o modo, em 874 × 420 e em largura de celular. Verificado em Chrome. Firefox e Safari ainda requerem teste.
