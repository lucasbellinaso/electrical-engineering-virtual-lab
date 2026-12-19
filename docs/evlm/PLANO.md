# Plano de implementação da linguagem `.evlm`

Estado: **esperando a aprovação da linguagem** ([README.md](README.md), [PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md) e a página
`experiments/evlm-demo/`). Nenhuma PR abaixo começa antes disso.

Cada PR é pequena, entra sozinha e deixa o Fast Sim funcionando. Todas rodam `npm test`; as que mexem na página também o teste no
Chromium. Nenhuma faz merge sozinha.

| # | PR | Escopo | Testes |
|---|---|---|---|
| 0 | Salvar e abrir `.evlm` (PR #483, já pronta) | Forma atual, com fios, desenhos e análise. Entra como está e é convertida na PR 2. | Já na PR. |
| 1 | Leitor da forma nova | Linha `evlm 1`; linhas `nome = tipo(argumentos)` com posicionais e nomeados; valores como expressões do EEVL Scripts; seções com `end`; cercas; erros com linha e coluna, inclusive `#` ("use %"), `True` ("use true"), `10k` ("use 10e3"), tipo na seção errada, argumento posicional depois de nomeado. Só lê; nada muda na página. | Gramática linha a linha; cada mensagem de erro; os dois exemplos de `docs/evlm` lidos sem erro. |
| 2 | Impressor e troca do Fast Sim para a forma nova | Escrever o modelo na forma nova: portas, `const`/`param`, estados, pontas de prova, netlist, `simulation =`, `analysis =` (só a padrão), `external`, `layout`/`wires`/`drawings` com `place`/`wire`/`junction`, submodelos e cercas. Salvar, abrir e a aba Texto passam a usá-la; a forma antiga deixa de ser lida (o Fast Sim é experimental). `FAST-SIM-TEXT.md` reescrito. | Ida e volta dos 12 exemplos do Fast Sim com o desenho idêntico; os testes atuais do texto convertidos. |
| 3 | Janela de parâmetros | `param`, `choice`, `check`, `sample` com `unit`, `label`, `min`, `max`, `group`, `when` geram a janela do bloco de um submodelo, como a do PLL. `const` fica fora. | Esquema da janela; `when` mostra e esconde; limites recusam valores fora. |
| 4 | Desabilitar e passar direto | `disabled=true` tira o componente da simulação (aviso de pino solto); `bypass=true` liga entrada à saída em blocos de sinal 1×1. Botões no menu do componente. | Netlist sem o componente; bypass recusado em bloco 2×1; ida e volta. |
| 5 | Símbolo do bloco | `external` com `symbol = box(...)`, `pin(...)` e desenhos no símbolo. | Desenho do símbolo; ordem e lado dos pinos; ida e volta. |
| 6 | Variantes | `variant condição ... end`: a escolha da janela troca netlist e scripts; portas, parâmetros e símbolo comuns. | Troca de variante muda a simulação; variante sem saída ligada dá erro claro. |
| 7 | `checks` | Conferir depois de simular: `steady`, `settle`, `peak`, `rms`, `mean`, `overshoot`, `expect`. ✗ na linha do editor com valor medido e limite; painel com a lista. | Cada tipo passando e falhando com sinais sintéticos; marca na linha certa. |
| 8 | Simular um `.evlm` pelo EEVL Scripts | `r = simulate('modelo.evlm')` com a parte de simulação do arquivo (sem desenho), `analysis` sobrescrevível, `r.checks`, `strict=true`. | Resultado igual ao do Fast Sim; sobrescrita da análise; erro com `strict`. |
| 9 | Subsistemas condicionados | Portas `enable(outputs=, states=)` e `trigger(edge=)`; só blocos discretos dentro de um disparado. | `hold` e `reset`; uma execução por borda; erro com bloco contínuo dentro. |
| 10 | Bibliotecas locais e pacote único | `library('caminho.evlm')` relativo ao arquivo; instâncias `lib.modelo`; "Salvar como pacote único" embute tudo com hash. | Mudança na biblioteca vale para todas as instâncias; pacote abre sem a pasta. |
| 11 | Arquivos por link | `library(...)` e `files` com `remote(...)` para `.evlm`, `.h`, `.c`, `.wasm`; `https://`, `github:dono/repo@versão/caminho` e Google Drive (pela API do Drive; confirmar a leitura por outro site); cópia guardada para offline; `sha256=` e aviso de mudança; registro do commit usado no resultado; pergunta antes de um site novo, com o site do EEVL já liberado. | Downloads simulados: hash igual, hash diferente, site novo, offline com cópia, link do Drive convertido. |
| 11b | Aviso de versão nova | Conferir ao abrir e antes de simular se um `@main` tem commit novo (API do GitHub, com cache, ou `ETag`/hash); faixa com bloco, mensagem, autor e data; Atualizar, Manter, Ver mudanças, Comparar versões (duas simulações na aba Comparar, com os checks). | Commit novo, mesmo commit, limite da API, Manter não repete o aviso, Comparar gera duas execuções rotuladas. |
| 12 | Abrir por link | Fast Sim > Abrir > Abrir de link e `?model=<link>`; Salvar grava um arquivo local. | Abertura pelo parâmetro; endereço mostrado antes de baixar; Salvar não toca a origem. |
| 13 | Repositório privado do GitHub | `auth='github'`: cadeado ao abrir, janela do token ao simular (pt-BR, en, es, com os passos), token só no navegador, por repositório; Configurações > Tokens do GitHub. | API do GitHub simulada: sem token, token válido, 401/404, apagar token; o token nunca aparece no `.evlm` salvo. |
| 14 | Código C e caixa-preta | Corpo do `simple_c` em cerca, `c_function(file=)` com `.c`/`.h` (locais ou por link), `blackbox(file='x.wasm')`. | Compilação e simulação de cada um; `#include` resolvido por cerca e por `files`. |
| 15 | Testes de modelo no GitHub | Um script de linha de comando que simula cada `.evlm` e roda os `checks`, e um exemplo de Action que o roda a cada PR. | O script falha com um check quebrado e passa com o modelo certo. |

Em paralelo, sem depender das PRs acima: melhorar o posicionamento e o roteamento automáticos, porque o desenho é opcional e um modelo
escrito por IA chega sem `layout` e sem `wires`.

Ordem sugerida para ver resultado cedo: 1 → 2 → 3 → 7 → 8; depois 4, 5, 6, 9; por fim 10 a 15.
