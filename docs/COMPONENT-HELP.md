# Ajuda por componente (FastSim)

Estado: implementado para o FastSim (92 páginas em rascunho, cobrindo os 135 tipos, e 5 tutoriais de funções); o Spice usa a mesma estrutura quando tiver página própria.

## Visão geral

- **Botão Help** no rodapé do inspetor de propriedades (`assets/js/editor/view/inspector.js`), ao lado de OK, Aplicar e Fechar. Há um botão por componente, sem "?" por campo. O app informa o endereço da sua página com a opção `helpUrl(componente)` de `createEditorView`/`createInspector`; sem ela, não há botão (hoje só o FastSim informa). O endereço é pedido no clique, então acompanha a variação que o formulário mostra naquele momento.
- **Tutorial «Comece por aqui»:** o passo «Vários tipos no mesmo componente» mostra o botão Help; o tutorial **aponta** para esta ajuda e não a substitui ([GUIDED-TOUR.md](GUIDED-TOUR.md)).
- **Computador:** abre a página em nova aba. **Celular** (`max-width: 900px`): painel lateral com a mesma página em `<iframe>` (`?embed=1`), em `assets/js/editor/view/help-panel.js`. O formulário não é tocado, então o que foi digitado e ainda não aplicado continua lá. Esc ou × fecham o painel e devolvem o foco ao botão.
- **Página:** `experiments/fast-sim/help.html` (`help.js`, `help.css`, textos de interface em `help-locales.json`). Casca comum com o EEVL Scripts: `assets/css/help.css` e `assets/js/help/shell.js` (busca, idioma, tema, copiar, menu).
- **Conteúdo:** `assets/js/help/components/fastsim/<tipo>.<idioma>.json` (esquema `eevl-help-component/0-draft`) e `index.json` (páginas e lista `referencesRequired`). Em en/es, arquivos `<tipo>.en.json` e `<tipo>.es.json` (os do FastSim vieram de tradução por IA; equações e código iguais aos do português, conferidos por teste); enquanto não existirem, a página mostra o texto em português com um aviso.
- **Fatos vêm do descritor.** Unidade, valor padrão e opções de cada parâmetro são lidos de `fastsimDomain.types` (`domains/fastsim.js`) na hora de montar a página; o JSON só explica. Rótulos de parâmetros e de tipos são os do inspetor (`locales.json` do editor).

## Equações, pinos, exemplos e tutoriais

- **Equações** (`equations`: lista de `{tex, text}`) na página, em `common` ou em cada variação: o modelo que o motor realmente
  implementa, tirado do código (`assets/js/fastsim/model.js`, `network.js`, `devices.js`, `blocks.js`, `engine.js`), nunca de
  memória. A página desenha o LaTeX com o KaTeX local (`assets/vendor/katex/`, por DOM, sem HTML em texto, sob a mesma CSP); sem
  o KaTeX, mostra o código LaTeX. Nos textos, matemática em linha vai entre cifrões (`$v_p - v_n$`).
- **Pinos** (`ports`): além de `id`, `kind` e `text`, cada pino diz `var` (tipo de variável: nó elétrico, real escalar, vetor de
  largura N, lógico 0/1…), `unit` e `example`. Uma variação pode ter `ports` próprios.
- **Parâmetros**: a explicação é texto ou `{text, example}` (valor digitado no inspetor, como `[1 2 1]`).
- **Exemplos** (`examples`: `{title, text, code}`): `code` é netlist do modelo de texto ([FAST-SIM-TEXT.md](FAST-SIM-TEXT.md)); o
  teste passa cada exemplo pelo `parseModelText`.
- **Pendências** (`todo`): o que não foi confirmado no código aparece na página como «A conferir (rascunho)».
- **Tutoriais das funções** (Comparar, Análises: FFT, THD, medidas, frequência): `assets/js/help/tutorials/fastsim/<id>.<idioma>.json`
  (esquema `eevl-help-tutorial/0-draft`: `title`, `summary`, `where`, `keywords`, `sections[]` com `title`, `text`, `steps`,
  `items`, `equations`, `code` em EEVL Scripts e `notes`; `seeAlso`; `apps`, lista de chaves de mini aplicativos do EEVL indicados na página, hoje `photovoltaic`; `todo`) e `index.json` (ordem didática). Âncora `#u-<id>`.
  O teste compila todo o LaTeX no KaTeX e passa o código pelo parser do EEVL Scripts.

## Endereços

O inspetor só conhece o tipo do componente e o parâmetro `level`: abre `help.html#t=<tipo>[&level=<nível>]`. A página resolve isso (`resolveTarget`, em `assets/js/help/component-help.js`) para a página e a variação e troca o hash pela âncora canônica: `#c-<página>` ou `#c-<página>/<variação>`. A variação pedida abre; as outras ficam recolhidas, mas listadas no topo. Tipo sem página: aviso e índice, nunca erro. Variação sem seção: cai na página do tipo.

## Referências

Campo `references` no componente (vale para todas as variações) e em cada `variations.<id>` (só para aquela); a página junta as duas. Cada registro: `id`, `kind` (`article`, `standard`, `thesis`, `book`, `report`, `manual`, `internal`), `role` (`method`, `model`, `validation`, `background`), `cite` (citação completa no estilo IEEE), `doi`/`url` opcionais e `note`. O campo opcional `bib` (`type`, `authors`, `title`, `journal`, `volume`, `number`, `pages`, `year`, …) gera o BibTeX do mesmo registro; sem ele sai uma `@misc` com a citação. A página tem os botões «Copiar citação» e «Copiar BibTeX».

Só entra referência verificada pelo autor do conteúdo (título, autores, ano e DOI conferidos na fonte); nunca se completa citação de memória. Sem referência verificada, `references` fica vazio e o motivo vai em `todo`. A seção é obrigatória só nos componentes de método publicado e mais complexos (PLL específicos, Kalman, separador de sequência, IEEE 1459 e similares): liste-os em `referencesRequired` do `index.json` e o teste passa a exigir ao menos uma referência válida. Nos demais, é opcional.

## Como adicionar uma página

1. Crie `assets/js/help/components/fastsim/<tipo>.pt-BR.json` (copie um existente) e acrescente `<tipo>` a `pages` em `index.json`.
2. Cada variação usa o `type` do descritor; o seletor (`level`, `param` ou `family`) diz qual mecanismo do inspetor a escolhe.
3. Rode `node --test tests/component-help.test.mjs` e `EEVL_CHROME_NO_SANDBOX=1 node scripts/check-help-browser.mjs` (navegador real: resolução dos pedidos, aba nova, painel do celular).
4. `npm run offline:manifest`, se criar arquivos novos fora de `assets/js/help/`.

## O que o teste cobre e o que ainda falta

`tests/component-help.test.mjs`: índice igual aos arquivos; tipo, variações, parâmetros e portas existem no descritor; o seletor bate com `levels`, com o parâmetro `level` ou com a família; toda âncora usada pelo botão existe; registro de referências e BibTeX; CSP e ausência de código dinâmico na página; textos de interface completos nas três línguas. A lista de tipos ainda sem página e de parâmetros ainda sem explicação sai como diagnóstico do teste. O teste também compila no KaTeX todas as equações e a matemática em linha, passa os exemplos pelo parser do modelo de texto e confere os tutoriais (índice, esquema, código do EEVL Scripts, links). O teste exige que todo tipo do descritor tenha página; os parâmetros ainda sem explicação saem como diagnóstico.
