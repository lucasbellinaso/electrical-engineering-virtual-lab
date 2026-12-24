# Artigos para simular

A página [papers.html](../papers.html) lista modelos do FastSim que acompanham artigos já publicados. Não há cadastro nem envio pelo site: o autor manda o modelo por e-mail ou por PR, e o
responsável pelo EEVL, ou um colega que ele indicar, confere e aprova.

## O que o artigo precisa ter

- Publicado, com DOI. De preferência em acesso aberto; os outros também podem entrar, porque a página não copia o texto nem as figuras, só aponta para o DOI.
- Um `.evlm` com `authors`, `license` e `publication = paper(...)` com autores, título, ano, revista e DOI.
- Ao menos um [cenário](FAST-SIM.md#cenários) com `shows=['Fig. 6']`, que diz o que ele reproduz.
- O que difere do artigo: valores que ele não informa e números que não coincidem. Esses valores são marcados como escolhidos, nunca atribuídos ao artigo.

O modelo aprovado fica no EEVL como exemplo do FastSim. Assim ele abre protegido, continua disponível se o repositório do autor sair do ar, e os
[exemplos de referência](FAST-SIM.md) avisam se uma mudança no simulador alterar os resultados.

**Estar na página não é validação** dos resultados científicos do artigo. Quer dizer que o modelo abre, roda e diz o que reproduz.

## Como incluir

1. Ponha o arquivo em `experiments/fast-sim/examples/` e registre-o em `experiments/fast-sim/examples.js`, com o nome nos três idiomas em `experiments/fast-sim/locales.json`.
2. Rode `npm run examples:build` e `node scripts/reference-examples.mjs --update <id> --reason "artigo novo"`.
3. Acrescente a entrada em `data/papers.json`:

| Campo | Conteúdo |
|---|---|
| `id`, `example` | identificador do artigo e do exemplo |
| `topics` | uma ou mais áreas de `data/categories.json` |
| `access`, `license` | `open` ou `closed`; licença do texto do artigo, se houver |
| `added` | dia em que entrou, `2026-12-23` |
| `reproduces` | `full` quando os cenários dão os resultados indicados; `partial` quando algo difere |
| `keywords`, `summary`, `differences` | nos três idiomas; `differences` é obrigatório com `partial` |

4. Rode `node scripts/build-papers.mjs`. Ele escreve `model` (título, autores, revista, DOI, citação e figuras) a partir do `.evlm` e recusa um modelo incompleto, dizendo o que falta. Não edite esse campo à mão.
5. Rode `npm run offline:manifest` e `npm test`.

A busca vê título, autores, revista, ano, DOI, figuras, palavras-chave, resumo e área nos três idiomas, sem diferenciar acentos. `papers.html?q=mrac` abre a página já com a busca.

Código: `assets/js/papers-core.js` (busca e filtros), `assets/js/papers.js` (página), `scripts/build-papers.mjs`. Testes: `tests/papers.test.mjs` e `scripts/check-papers-browser.mjs`.
