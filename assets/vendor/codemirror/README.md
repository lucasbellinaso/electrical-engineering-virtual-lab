# CodeMirror 6 (vendorizado)

Cópia local, sem npm e sem CDN, do CodeMirror 6 e de suas dependências diretas, todas sob licença MIT
(o LICENSE de cada pacote, com a autoria original, está na pasta do pacote). Este diretório é GERADO por
`scripts/vendor-codemirror.mjs`; não edite à mão. É carregado pelo editor do EEVL Scripts experimental
(`experiments/scripts/editor.js`, por `import()` dinâmico; se falhar, a página volta ao `<textarea>`).

Ponto de entrada: `index.js` (reexporta state, view, commands, language, search, autocomplete, lint, o
`basicSetup`/`minimalSetup`, os modos `octave` e `c` (exportado como `cLanguage`) do legacy-modes e `Tag`/`tags`/`classHighlighter`/`tagHighlighter`
do lezer/highlight). Uso: `import {EditorView, EditorState, basicSetup, StreamLanguage, octave} from '.../index.js'`.

## Versões (tags de release mais recentes na data da geração; commits conferidos pelo script)

| Pacote npm | Tag | Commit | Repositório |
| --- | --- | --- | --- |
| `@codemirror/state` | 6.6.0 | `821d9b772a1d2d9c989b6ae472513380bf10136b` | https://github.com/codemirror/state |
| `@codemirror/view` | 6.41.0 | `a0a5ed946cfdfde61dcf33b131d551136378ccf9` | https://github.com/codemirror/view |
| `@codemirror/commands` | 6.10.3 | `6f83cb93abc81cb13993ce4805aafce45bfe2853` | https://github.com/codemirror/commands |
| `@codemirror/language` | 6.12.3 | `f5af31eed71fa22e8c110d74e61098c0fb1c1acb` | https://github.com/codemirror/language |
| `@codemirror/search` | 6.6.0 | `502b2e43fecbb4b49f631e1ba5dce05d1ad493ae` | https://github.com/codemirror/search |
| `@codemirror/autocomplete` | 6.20.1 | `7cbf7fd3b8126fd2b8f3d29a0cb150ac31506fd1` | https://github.com/codemirror/autocomplete |
| `@codemirror/lint` | 6.9.5 | `296d74376596acd4c7aa4cd1cf00e877cdd2ff52` | https://github.com/codemirror/lint |
| `codemirror` | 6.0.2 | `76462c05acb10fe77e0f04edd7fcddfeb9987abd` | https://github.com/codemirror/basic-setup |
| `@codemirror/legacy-modes` | 6.5.2 | `693b4a3131352087ec6eed5e4b87094e45f86db5` | https://github.com/codemirror/legacy-modes |
| `@lezer/common` | 1.5.2 | `de5f96276a2954c249de1475e8b03f79c20d9ce4` | https://github.com/lezer-parser/common |
| `@lezer/highlight` | 1.2.3 | `37e3eef517edd8e8dc8790419d04b61a7ac28420` | https://github.com/lezer-parser/highlight |
| `@lezer/lr` | 1.4.8 | `f81d6a25c3482aa7fc12434e9adea9d75c56ad08` | https://github.com/lezer-parser/lr |
| `style-mod` | 4.1.3 | `f8a0376473b604184916ef2ae4f28edfaf653849` | https://github.com/marijnh/style-mod |
| `w3c-keyname` | 2.2.8 | `5ea93b04bb62230c7de4165e3a9b5c840f05cd44` | https://github.com/marijnh/w3c-keyname |
| `crelt` | 1.0.6 | `25eabb104d50e160cd4e4acd9eed2eacb32b332b` | https://github.com/marijnh/crelt |
| `@marijn/find-cluster-break` | 1.0.2 | `b0b1f10aa0c131cf53f2dc347a09544b4ae87324` | https://github.com/marijnh/find-cluster-break |

Compatibilidade verificada contra os campos `dependencies` de cada `package.json` (cópias na pasta de cada
pacote): todas as faixas exigidas são satisfeitas pelas versões acima (por exemplo, `@codemirror/view` 6.41.0
exige `@codemirror/state` ^6.6.0; `@codemirror/language` 6.12.3 exige `@lezer/common` ^1.5.0). O pacote
`codemirror` (basic-setup) fica em `codemirror-basic-setup/`. De `@codemirror/legacy-modes` só se incluem
`mode/octave.js` e `mode/clike.js` (os demais modos não são necessários).

## Como foi gerado (reprodutível, sem npm)

```text
node scripts/vendor-codemirror.mjs --fetch /tmp/cm-src   # git clone --depth 1 --branch <tag> de cada repositório e gera
node scripts/vendor-codemirror.mjs /tmp/cm-src           # só gera, a partir de clones existentes
```

Requer Node >= 22.13 e git (acesso ao GitHub só para clonar). O script: (1) confere que o commit de cada clone é
o fixado e que a versão do package.json é a da tag; (2) converte cada `src/*.ts` para JavaScript com
`node:module.stripTypeScriptTypes(code, {mode: 'transform'})` (enums e parâmetros-propriedade são
transformados; sem bundler: a estrutura de arquivos do fonte é mantida); (3) remove especificadores de
import/reexportação que são apenas tipos no fonte (o modo `transform` não os elimina); (4) reescreve todos os
imports (`@codemirror/state`, `@lezer/common`, `style-mod`, ...) para caminhos relativos com extensão
`.js`; (5) copia pacotes em JavaScript puro (style-mod, w3c-keyname, crelt, find-cluster-break, modos octave e clike)
e os LICENSE/package.json; (6) grava `index.js`, `MANIFEST.json` (SHA-256 de cada arquivo gerado e arquivo
de origem) e este README. Os pacotes lezer não precisam de arquivos `.grammar` nem de gerador. Diferença em
relação aos `dist/` publicados no npm: não há bundle único por pacote nem constantes inlinadas (`const enum`
vira objeto enum comum); o comportamento é o mesmo. A validação é funcional (navegador, ver abaixo); não houve
comparação byte a byte com o npm, que não estava acessível.

## Tamanho

Total em disco: 1034 KiB em 128 arquivos (JavaScript: 982 KiB; 219 KiB comprimido com gzip). O que o navegador baixa depende dos imports estáticos do `index.js` (ele importa tudo; um ponto de entrada menor reduz o custo).

## Content Security Policy (decisão tomada: ShadowRoot)

A CSP atual do EEVL Scripts (`style-src 'self'`, sem `unsafe-eval`) NÃO bloqueia nenhum script do CodeMirror
(não usa eval/Function), mas o `style-mod` injeta as folhas de estilo do editor num elemento `<style>` quando o
editor é montado no `document`, e isso viola `style-src` (`style-src-elem`, bloqueado). Duas saídas, nenhuma
aplicada ao site (adotada a 1, em `experiments/scripts/editor.js`; a CSP do site não foi alterada):

1. Montar o editor dentro de um ShadowRoot (`new EditorView({parent, root: shadowRoot})`): o style-mod usa
   `adoptedStyleSheets`, que a CSP atual aceita. Testado em `tests/browser/codemirror.html?mode=shadow`:
   0 violações. Implica que estilos externos da página (por exemplo `main.css`) não alcançam o editor; o tema
   do editor precisa ser fornecido por `EditorView.theme`/`HighlightStyle` ou por `adoptedStyleSheets` próprio.
2. Alterar a CSP para `style-src 'self' 'unsafe-inline'` (ou `style-src-elem` com nonce via
   `EditorView.cspNonce`, o que em página estática exige nonce fixo e é fraco). Enfraquece a CSP; requer decisão.

## Verificação

`node scripts/check-codemirror-browser.mjs` (Chrome headless via CDP, sem dependências): monta o editor sob a
mesma CSP do EEVL Scripts, em modo ShadowRoot (deve passar sem violações) e em modo document (documenta as violações
de `style-src-elem` esperadas). Testa destaque Octave, undo/redo, busca, lint, autocompletar e a ausência de eval.
O editor do EEVL Scripts é verificado na página real por `node scripts/check-script-studio-browser.mjs` (ver
`tests/browser/README.md`).

Offline: a página experimental do EEVL Scripts ainda não está no catálogo, no manifesto offline nem no service worker, então
nada precisou mudar ali. Quando ganhar entrada em `data/simulators.json`, esta pasta (e `assets/js/script`) terá de ser
listada em `offlineDependencies`, pois `scripts/build-offline-manifest.mjs` não analisa os imports de arquivos em
`assets/vendor/`.
