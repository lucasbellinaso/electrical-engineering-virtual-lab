# Plano de implementação da linguagem `.evlm`

Estado: **linguagem aprovada como candidata à versão 1.0** em 19/12/2026 ([README.md](README.md),
[PROPOSTA-PADRONIZACAO.md](PROPOSTA-PADRONIZACAO.md)); a implementação segue a ordem abaixo, uma PR de cada vez.

Cada PR é pequena, entra sozinha e deixa o Fast Sim funcionando. Todas rodam `npm test`; as que mexem na página também o teste no
Chromium. Nenhuma faz merge sozinha.

| # | PR | Escopo | Testes |
|---|---|---|---|
| 0 | Salvar e abrir `.evlm` (PR #483, já pronta) | Forma atual, com fios, desenhos e análise. Entra como está e é convertida na PR 6. | Já na PR. |
| 1 | Gramática formal | EBNF da linguagem 1.0 em `docs/evlm/GRAMATICA.md`: arquivo, seções, linhas `nome = tipo(argumentos)`, valores, listas, associações, cercas, `variants`/`case`, e a regra dos colchetes pelo contexto. | Os dois exemplos e todos os trechos de código do README são reconhecidos pela gramática (teste que extrai cada trecho). |
| 2 | Leitor e árvore sintática | `assets/js/evlm/parser.js`: texto → árvore com posição (linha e coluna) de cada nó; chamadas em várias linhas, vírgula final, comentários entre argumentos; erros de sintaxe com código E113 e mensagem que diz o que escrever (`#` → use %, `True` → use true, `10k` → use 10e3). Só lê; nada muda na página. | Gramática linha a linha; chamadas em várias linhas; cada mensagem de erro; os exemplos lidos sem erro. |
| 2b | Extensões reservadas da gramática | `for` estrutural com `S(k) =` e redes `sw(k)`; `structural=true`; `bus(...)` e `type=` aceitos; seções `equations`, `events`, `initial`, `statemachine`, `domain` lidas como texto com E114. | Exemplos novos (buck interleaved, barramento, supervisor) lidos; E114 com a linha certa; o resto do modelo lido normalmente. |
| 3 | Formatador automático | Árvore → texto na forma recomendada: recuo, uma porta por linha, quebra das chamadas longas, ordem das seções, comentários preservados. Mesma entrada, mesma saída. | Formatar duas vezes dá o mesmo texto; formatar não muda a árvore; os exemplos já estão formatados. |
| 4 | Catálogo único de componentes | [`catalog.json`](catalog.json) gerado das definições do editor por `scripts/build-evlm-catalog.mjs`: pinos com tipo, parâmetros com tipo, unidade e limites, opções fixas, condição `when`, nomes nas três línguas e quais parâmetros mudam os pinos (`portsFrom`); consultas e o nome mais parecido em `assets/js/evlm/catalog.js`. A janela de parâmetros passa a lê-lo na PR 7; a ajuda, quando for revista. | Todo componente da paleta está no catálogo; catálogo igual ao gerado (sem edição à mão); pinos iguais aos do simulador. |
| 5 | Validador semântico | Com o catálogo: E101 a E112 e W201 a W204 (E113 e E114 vêm do leitor), com o nome mais parecido; `requirements` avaliados com os valores padrão (E115). Função `validateEvlm(texto)` em `assets/js/evlm/validate.js` para a página (botão Conferir modelo na demonstração), o EEVL Scripts e as IAs. | Um modelo com cada erro da tabela dá código, linha e sugestão certos; os exemplos não dão erro. |
| 6 | Conversão entre `.evlm` e o editor | Expansão do `for` com os valores dos parâmetros estruturais; árvore → modelo do Fast Sim e modelo → texto (pelo formatador): salvar, abrir e a aba Texto passam a usar a forma 1.0; a forma antiga deixa de ser lida. `FAST-SIM-TEXT.md` reescrito. | Ida e volta dos 12 exemplos do Fast Sim com o desenho idêntico; os testes atuais do texto convertidos. |
| 7 | Fast Sim: janela de parâmetros e blocos programáveis | Janela do bloco a partir de `param` (controle pelo valor, `when`, `group`); `script`/`simple_c` com `inputs`/`outputs`/`parameters`/`args` e `Ts` efetivo. | Cada tipo de valor dá o controle certo; mudar `Kp` ou `fsw` muda o resultado. |
| 8 | Fast Sim: `checks` e simulação pelo EEVL Scripts | Checks conferidos depois de simular, com ✗ na linha; `r = simulate('modelo.evlm')`, `r.checks`, `strict=true`, `validate(...)`. | Cada tipo de check passando e falhando; resultado igual ao do Fast Sim. |
| 9 | Conexão com IAs | Ferramentas `evlm.catalog`, `evlm.validate` e `evlm.simulate`, e um script de linha de comando que valida, simula e roda os checks (base de uma Action a cada PR). | As ferramentas devolvem o mesmo que a página; o script falha com um check quebrado. |
| 10 | Desabilitar e passar direto | `disabled=true` e `bypass=true`, com botões no menu do componente. | Netlist sem o componente; bypass recusado em bloco 2×1; ida e volta. |
| 11 | Símbolo do bloco | `external` com `symbol = box(...)`, `pin(side=left, ...)` e desenhos no símbolo; portas com `when=`. | Desenho do símbolo; ordem e lado dos pinos; porta some quando a condição é falsa. |
| 12 | Variantes | `variants parâmetro` com um `case` por opção; E112 se faltar uma. | Troca de variante muda a simulação; opção sem `case` dá erro. |
| 13 | Subsistemas condicionados e evento da portadora | `enable(outputs=, states=)`, `trigger(edge=, runAtStart=)`, `output(initial=)`, `carrier(..., sync=tick)`; `Ts` efetivo pela origem do disparo. | `hold` e `reset`; uma execução por borda e em t = 0; ISR roda com 0 % e 100 %. |
| 14 | Bibliotecas locais e pacote único | `library('caminho.evlm')`; "Salvar como pacote único" embute tudo com hash. | Mudança na biblioteca vale para todas as instâncias; pacote abre sem a pasta. |
| 15 | Arquivos por link | `library(...)` e `files` com `remote(...)`; `https://`, `github:` e Google Drive (confirmar a leitura por outro site); cópia offline; `sha256=`; commit registrado; pergunta antes de site novo. | Downloads simulados: hash igual e diferente, site novo, offline, link do Drive convertido. |
| 16 | Aviso de versão nova | Commit novo num `@main`: Atualizar, Manter, Ver mudanças, Comparar versões (duas simulações na aba Comparar, com os checks). | Commit novo e mesmo commit; limite da API; Comparar gera duas execuções rotuladas. |
| 17 | Abrir por link | Fast Sim > Abrir > Abrir de link e `?model=<link>`; Salvar grava um arquivo local. | Abertura pelo parâmetro; Salvar não toca a origem. |
| 18 | Repositório privado do GitHub | `auth='github'`: cadeado ao abrir, janela do token ao simular, token só no navegador; Configurações > Tokens do GitHub. | Sem token, token válido, 401/404, apagar; o token nunca vai para o `.evlm`. |
| 19 | Código C e caixa-preta | `c_function(fn=, file=)` com `.c`/`.h` (locais ou por link), `blackbox(file='x.wasm')`. | Compilação e simulação; `#include` resolvido por cerca e por `files`. |

Em paralelo, sem depender das PRs acima: melhorar o posicionamento e o roteamento automáticos, porque o desenho é opcional e um modelo
escrito por IA chega sem `layout` e sem `wires`.

A ordem segue a segunda revisão: gramática, leitor, formatador, catálogo e validador primeiro, porque são o que mais ajuda uma IA a
acertar; depois a conversão com o editor e a integração com o Fast Sim e com as IAs.
