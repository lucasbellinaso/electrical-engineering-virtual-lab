# Plano de implementação da linguagem `.evlm`

Estado: **esperando a aprovação da linguagem** ([README.md](README.md), [PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md) e a página
`experiments/evlm-demo/`). Nenhuma PR abaixo começa antes disso.

Cada PR é pequena, entra sozinha e deixa o Fast Sim funcionando. Todas rodam `npm test`; as que mexem na página também o teste no
Chromium. Nenhuma faz merge sozinha.

| # | PR | Escopo | Testes |
|---|---|---|---|
| 0 | Salvar e abrir `.evlm` (PR #483, já pronta) | Forma atual, com fios, desenhos e análise. Entra como está e é convertida na PR 4. | Já na PR. |
| 1 | Catálogo único de componentes | JSON gerado das definições do editor: pinos com tipo, parâmetros com tipo, unidade e limites, opções fixas. A janela de propriedades e a ajuda passam a lê-lo. Base do validador e das ferramentas para IAs. | Todo componente da paleta está no catálogo; catálogo igual ao gerado (sem edição à mão). |
| 2 | Leitor da forma nova | Linha `evlm 1`; `nome = tipo(argumentos)` com posicionais e nomeados; quebra livre dentro de `()`, `[]`, `{}`, vírgula final e comentários entre argumentos; listas `{a, b}`, associações `{vo: adc}`, matrizes; palavras `inherit`, `continuous`, `auto`, `none`, `gnd`; seções com `end`; cercas; `variants` com `case`. Erros de sintaxe com código, linha e coluna (`#`, `True`, `10k`). Só lê; nada muda na página. | Gramática linha a linha; chamadas em várias linhas; cada mensagem de erro; os dois exemplos de `docs/evlm` lidos sem erro. |
| 3 | Validador semântico | Com o catálogo: códigos E101 a E113 e W201 a W204 da proposta, com sugestão do nome mais parecido e a correção pronta. Função `validate(texto)` usada pela página e pelo EEVL Scripts. | Um modelo com cada erro da tabela dá o código, a linha e a sugestão certos; os exemplos não dão erro. |
| 4 | Impressor e troca do Fast Sim para a forma nova | Escrever o modelo na forma nova: portas só em `ports`, `const`/`param`, blocos programáveis com `inputs`/`outputs`/`parameters` (sem `nin`/`nout`), referências sem aspas, `simulation =`, `analysis =` (só a padrão), `external`, desenho com `place`/`wire`/`junction`, submodelos, cercas. Salvar, abrir e a aba Texto passam a usá-la; a forma antiga deixa de ser lida. `FAST-SIM-TEXT.md` reescrito. | Ida e volta dos 12 exemplos do Fast Sim com o desenho idêntico; os testes atuais do texto convertidos. |
| 5 | Janela de parâmetros | `param` com `unit`, `label`, `min`, `max`, `choices`, `group`, `when` gera a janela do bloco de um submodelo, como a do PLL; o controle sai do valor (booleano: caixa; `choices`: lista; `inherit`/`continuous`: seletor de período; número: campo). `const` fica fora. | Cada tipo de valor dá o controle certo; `when` mostra e esconde; limites recusam valores fora; valor fora de `choices` dá erro. |
| 6 | Blocos programáveis com nomes | `simple_c` e `script` com `inputs`/`outputs`/`parameters`/`args` nomeados; o código usa `vo`, `Kp` e `Ts` efetivo. Aviso W204 para número fixo que repete um parâmetro. | Mudar `Kp` ou `fsw` na janela muda o resultado; `Ts` herdado chega ao código; aviso com o número fixo. |
| 7 | `checks` | Conferir depois de simular: `steady`, `settle`, `peak`, `rms`, `mean`, `overshoot`, `expect`. ✗ na linha do editor com valor medido e limite; painel com a lista. | Cada tipo passando e falhando com sinais sintéticos; marca na linha certa. |
| 8 | Simular um `.evlm` pelo EEVL Scripts | `r = simulate('modelo.evlm')` com a parte de simulação do arquivo (sem desenho), `analysis` sobrescrevível, `r.checks`, `strict=true`; `validate('modelo.evlm')`. | Resultado igual ao do Fast Sim; sobrescrita da análise; erro com `strict`. |
| 9 | Desabilitar e passar direto | `disabled=true` tira o componente da simulação (aviso de pino solto); `bypass=true` liga entrada à saída em blocos de sinal 1×1. Botões no menu do componente. | Netlist sem o componente; bypass recusado em bloco 2×1; ida e volta. |
| 10 | Símbolo do bloco | `external` com `symbol = box(...)`, `pin(side=left, ...)` e desenhos no símbolo. | Desenho do símbolo; ordem e lado dos pinos; ida e volta. |
| 11 | Variantes | `variants parâmetro` com um `case` por opção: a escolha da janela troca netlist e scripts; portas, parâmetros e símbolo comuns; E112 se faltar uma opção. | Troca de variante muda a simulação; opção sem `case` dá erro. |
| 12 | Subsistemas condicionados | Portas `enable(outputs=, states=)` e `trigger(edge=)`; só blocos discretos dentro de um disparado; `Ts` efetivo = tempo entre bordas. | `hold` e `reset`; uma execução por borda; erro com bloco contínuo dentro. |
| 13 | Bibliotecas locais e pacote único | `library('caminho.evlm')` relativo ao arquivo; instâncias `lib.modelo`; "Salvar como pacote único" embute tudo com hash. | Mudança na biblioteca vale para todas as instâncias; pacote abre sem a pasta. |
| 14 | Arquivos por link | `library(...)` e `files` com `remote(...)` para `.evlm`, `.h`, `.c`, `.wasm`; `https://`, `github:dono/repo@versão/caminho` e Google Drive (pela API do Drive; confirmar a leitura por outro site); cópia guardada para offline; `sha256=` e aviso de mudança; registro do commit usado no resultado; pergunta antes de um site novo, com o site do EEVL já liberado. | Downloads simulados: hash igual, hash diferente, site novo, offline com cópia, link do Drive convertido. |
| 15 | Aviso de versão nova | Conferir ao abrir e antes de simular se um `@main` tem commit novo (API do GitHub, com cache, ou `ETag`/hash); faixa com bloco, mensagem, autor e data; Atualizar, Manter, Ver mudanças, Comparar versões (duas simulações na aba Comparar, com os checks). | Commit novo, mesmo commit, limite da API, Manter não repete o aviso, Comparar gera duas execuções rotuladas. |
| 16 | Abrir por link | Fast Sim > Abrir > Abrir de link e `?model=<link>`; Salvar grava um arquivo local. | Abertura pelo parâmetro; endereço mostrado antes de baixar; Salvar não toca a origem. |
| 17 | Repositório privado do GitHub | `auth='github'`: cadeado ao abrir, janela do token ao simular (pt-BR, en, es, com os passos), token só no navegador, por repositório; Configurações > Tokens do GitHub. | API do GitHub simulada: sem token, token válido, 401/404, apagar token; o token nunca aparece no `.evlm` salvo. |
| 18 | Código C e caixa-preta | `c_function(fn=, file=)` com `.c`/`.h` (locais ou por link), `blackbox(file='x.wasm')`. | Compilação e simulação de cada um; `#include` resolvido por cerca e por `files`. |
| 19 | Ferramentas para IAs e testes no GitHub | `evlm.catalog`, `evlm.validate`, `evlm.simulate`; script de linha de comando que valida, simula e roda os `checks` de cada `.evlm`, e um exemplo de Action que o roda a cada PR. | O script falha com um check quebrado e passa com o modelo certo; as ferramentas devolvem o mesmo que a página. |

Em paralelo, sem depender das PRs acima: melhorar o posicionamento e o roteamento automáticos, porque o desenho é opcional e um modelo
escrito por IA chega sem `layout` e sem `wires`.

Ordem sugerida para ver resultado cedo: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8; depois 9 a 12; por fim 13 a 19. O catálogo e o
validador vêm primeiro porque são o que mais ajuda uma IA a acertar.
