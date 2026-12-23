# Modo compacto dos aplicativos em aulas

Dentro de um slide, a página inteira de um aplicativo ocupa espaço demais. O modo compacto tira cabeçalho, autores e introdução, mostra uma parte por vez e segue o idioma e o tema claro ou escuro da aula. Oferecem esse modo:

- [Codificação de entropia](../simulators/digital-communications/entropy-coding/index.html?lesson=1&lang=pt-BR&theme=light)
- [Streaming adaptativo](../simulators/digital-communications/adaptive-streaming/index.html?lesson=1&lang=pt-BR&theme=light)
- [Compressão de imagens com DCT](../simulators/signal-processing/image-compression-dct/index.html?lesson=1&lang=pt-BR&theme=light)

O [EEVL Lecture](EEVL-LECTURE-L5.md) abre o endereço com `?lesson=1&lang=pt-BR&theme=light`. Sem `lesson=1`, a página é a de sempre.

## Como oferecer em outro aplicativo

Vale para aplicativos que usam `common.js`, `i18n.js` e um `main.sim-wrapper`.

1. Marque cada seção do HTML com `data-part="nome"`. Uma seção pode estar em mais de uma parte: `data-part="fonte arvore"`. Não use `data-part` em um elemento que o aplicativo já esconde com `hidden`.
2. Em `locales.json`, dê o nome curto de cada parte em pt-BR, en e es, com a chave `part-nome`.
3. Depois de carregar as traduções, chame `setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullscreen')})`, de [`lesson-view.js`](../assets/js/lesson-view.js).
4. O último filho do `main` ocupa a altura restante e rola. Com `.controls` e `.results` dentro dele, cada coluna rola em separado. Os demais espaços ficam no CSS do aplicativo, sob `:root[data-lesson-view]`.
5. Acrescente `"lessonView": true` ao aplicativo em `data/simulators.json` e a sua pasta em `LECTURE_COMPACT_APPS`, em [`app.js`](../assets/js/lecture/app.js). A aula leva essa lista no arquivo, e um teste confere se ela é igual ao catálogo.

O Lecture só envia os parâmetros a quem está na lista, com o identificador e o endereço do mesmo aplicativo. Uma página sem `data-part` também ignora o pedido e aparece inteira.

## Comportamento

- A escolha de idioma e de tema que o leitor fez no site não é lida nem alterada.
- A página não registra o service worker, para que uma atualização não a recarregue durante a aula.
- Os links abrem em outra aba. **EEVL ↗** abre a página completa, com autores e citação.

## Reprodução

```sh
node --test tests/lesson-view.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lesson-view-browser.mjs
```

O roteiro percorre todas as partes de cada aplicativo que declara o modo, em 874 × 420 e em largura de celular. Verificado em Chrome. Firefox e Safari ainda requerem teste.
