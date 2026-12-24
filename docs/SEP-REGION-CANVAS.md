# Região SEP no Canvas — núcleo compartilhado (Etapa A, PR A1)

Implementa a base da Etapa A da [proposta da Região SEP](evlm/PROPOSTA-REGIAO-SEP.md) (PR 547). Este módulo é puro
(`assets/js/editor/regions.js`, sem DOM nem motor numérico). **Ainda não há região no Canvas, persistência nem
biblioteca na interface**; as PRs seguintes da Etapa A consomem este contrato:

| PR | Escopo |
| --- | --- |
| A1 | Este núcleo e os testes `tests/sep-regions-core.test.mjs` |
| A2 | Persistência: documento do editor, gramática EVLM, IR, validador, ida e volta (**esta PR**, `tests/sep-regions-persistence.test.mjs`) |
| A3 | Região no Canvas: inserir, selecionar, mover, redimensionar, associar, desfazer, propriedades, i18n |
| A4 | Contexto ativo, categoria SEP na biblioteca, símbolos contextuais, prévia no arraste |

Não há solucionadores novos: o fluxo continua em [SEP-LOAD-FLOW.md](SEP-LOAD-FLOW.md) e o adaptador em
[SEP-REGION-ADAPTER.md](SEP-REGION-ADAPTER.md) (`adapterMode(region)` só indica o modo correspondente). A execução do fluxo a partir do desenho está em [SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md).

## Região
`{id, name, rect:{x,y,w,h}, mode, representation, analysis, fNom, Sbase, Vbase, units, init, showFlow, collapsed, members, extra?}`.
O retângulo está na grade (inteiros, mínimo 120×80). `members` lista ids de componentes: a associação é **explícita**, nunca
inferida pela posição. A região será um componente `sep_region` sem portas, como desenhos e notas.

- **Modos e representações** (proposta, seção 3): `emt` (`single`, `abc`), `steady` (`single`, `positive`, `abc`, `012`), `rms` (`positive`).
- **Análises:** `transient` (EMT); `steady-state`, `power-flow`, `short-circuit` (estacionário); `rms-dynamics`. `power-flow` e `short-circuit` têm
  solucionador (`AVAILABLE_ANALYSES`); as demais geram o aviso `analysis-unavailable`, sem bloquear a edição.
- **Bloqueios** de `checkRegionSettings`: falta em sequência positiva ou monofásica (`region-fault-needs-abc-012`). O fluxo aceita ABC e 012 desde que o motor puro resolve o caso desequilibrado ([SEP-THREE-PHASE-FLOW.md](SEP-THREE-PHASE-FLOW.md)).
- **Troca de modo** (`changeMode`) valida o conjunto antes de aplicar, guarda representação e análise do modo deixado em `extra.<modo>` e as **restaura** ao voltar a ele (uma escolha explícita prevalece); posição, tamanho e membros ficam.
- `fNom` e `Sbase` são obrigatórios e positivos (nulo, zero, negativo e não finito geram diagnóstico); só `Vbase` pode ser nulo.
- Cada região guarda `fNom` e `Sbase` próprios (50 e 60 Hz, potências distintas). Sem relógio por retângulo.

## Geometria e conjunto
`moveRegion` devolve o deslocamento e os membros (o comando move os componentes). `resizeRegion` nunca altera `members`.
`validateRegionSet` recusa ids repetidos, componente em duas regiões, membro inexistente e **aninhamento** (retângulo inteiro dentro de outro).
Sobreposição parcial é permitida; o destino de um componente solto na sobreposição é `ambiguous` até haver escolha (`resolveDropTarget`).
`assignMembers` devolve `{regions, diagnostics}` e, com destino inexistente, não altera nada (nada sai da origem). Uma região nunca é transferida para dentro de outra (`no-nesting`).
`checkTransfer` explica incompatibilidades (código estável traduzido pela interface); o chamador preserva o estado anterior em caso de falha.

## Contexto ativo
`nextActiveRegion(regions, atual, evento)`: fundo, componente-membro ou conexão tornam a região ativa; fora de qualquer região volta ao
contexto convencional (`null`); hover e navegação na biblioteca não mudam. Um fio entre regiões usa a região do ponto clicado.
Não existe seletor global.

## Catálogo SEP
**Catálogo de compatibilidade × biblioteca visual (L1).** `SEP_COMPAT` (alias de leitura `SEP_CATALOG`) é o catálogo **interno**: diz o que cada componente vale em cada análise (`compatibility`, `checkTransfer`, `compatibleVariants`) e qual símbolo unifilar ele tem (`contextualSymbol`). `SEP_LIBRARY_LAYOUT` é a organização **visual** da categoria SEP e lista só os itens exclusivos da região (`scope: 'region'`): a própria região, barra, rede equivalente, linha, falta e os futuros regulador de tensão, religador e relé. Fontes, transformadores, máquinas, cargas, chaves e medidores aparecem **uma só vez**, na categoria original, e se adaptam à região ativa (desabilitados com o motivo quando incompatíveis, miniaturas com o símbolo do contexto). A categoria SEP traz uma nota que diz isso; o filtro da paleta procura em todas as categorias. Um teste afirma que nenhuma `ref` da biblioteca SEP existe em outra categoria.

**Auditoria e representação (L2a).** Todo tipo registrado precisa estar em `SEP_COMPAT` ou na lista explícita `SEP_NEUTRAL` (controle, sinais, mecânico, térmico, anotações e elétricos fora do catálogo); `classifyType` devolve `catalog`, `neutral` ou `unclassified` e `tests/sep-compat-audit.test.mjs` falha para tipos não classificados. `unclassified` (componente novo, de biblioteca ou personalizado) é recusado dentro da região (`no-sep-profile`, decisão D5; ver a seção "Componentes personalizados e o seletor Desenho") e livre fora dela; a procedência aparece em `compatibilityInfo(...).source`. Itens e variantes podem declarar `representations` / `variantRepresentations`; fora delas `compatibility` devolve `representation-incompatible`. O catálogo atual **não declara** restrições de representação (nenhuma combinação foi presumida; a decisão depende do motor de cada análise). Ver a seção 4.3 do plano unifilar.

**Guarda de inserção (L2b).** Inserir um componente (clique, busca, arraste, confirmação no celular: todos passam por `place`) sobre uma região única e incompatível lança `EditorError` com o código (`analysis-incompatible`, `representation-incompatible`...) em `assignOnInsert`: a transação é desfeita, a ferramenta continua armada e a mensagem aparece no status. Sobreposição ambígua e inserção fora de região não mudam. Teste: `tests/sep-insert-guard.test.mjs`.

**Paleta contextual (L2c).** Item indisponível no contexto da região ativa fica no mesmo lugar, em cinza-claro, com `aria-disabled` (não `disabled`: o botão continua focável e tocável), o motivo traduzido em `title` e `aria-description` e, ao ser ativado, o motivo na linha de status sem armar a inserção. A chave de atualização da paleta é região + modo + análise + representação. Verificação de navegador: `scripts/check-sep-context-browser.mjs`.

**Conversores (decisão de 22/12/2026, plano 6.4).** O catálogo tem o item `converters` com `scope: 'boundary'`: aparece uma única vez na categoria SEP, igual dentro e fora da região (nunca `needs-region`). Como o componente ainda não existe (`ref: null`), fica desabilitado como futuro (`not-implemented`); o seletor de tipo no inspetor e a troca com aviso de conexões incompatíveis são de implementação futura.

`SEP_COMPAT` agrupa os itens em região, barras, geração, linhas, transformadores, cargas, manobra e medição. Os itens são
**referências** a tipos do catálogo FastSim (`ref`); um teste confere que cada `ref` existe. Itens sem componente ainda (religador,
relé) têm `ref: null` e aparecem desabilitados com o motivo `not-implemented`. `sepLibrary(regiãoAtiva)` mantém os
itens exclusivos de região visíveis e desabilitados fora dela (`needs-region`), indica `analysis-incompatible` e `no-nesting`.
`contextualSymbol` só escolhe a chave do símbolo unifilar; identidade e parâmetros da instância não mudam.

**Componentes com seletor de tipo (famílias `variants` do FastSim).** Um item do catálogo é o componente da paleta e lista seus tipos em
`variants`, com as análises de cada um; qualquer tipo da família resolve ao mesmo item. A instância é verificada pelo tipo dela; o item da
biblioteca fica habilitado se alguma variante serve (`sepLibrary` devolve `variants` compatíveis, `compatibleVariants` para o seletor).
Um teste compara cada item com a família do FastSim. **Cargas de potência constante (PR 589):** o item `cpl` cobre `cpl_dc` (só
transitório, não entra em fluxo CA), `cpl_ac1` e `cpl_ac3`, com `loadModels: ['constant-power', 'zip']`; a carga CC não tem ZIP
(`variantLoadModels: {cpl_dc: ['constant-power']}`).

## Persistência (A2)
- **Documento do editor (JSON):** tipo `sep_region` do pacote FastSim (`assets/js/editor/region-component.js`), sem portas, `hiddenByDefault`, fora da paleta.
  Posição = canto do retângulo; `width`, `height` e os ajustes são parâmetros (`f_nom`, `S_base`, `V_base`, `unit_*`, `show_flow*`), `members` e `extra` são JSON.
  `regionFromComponent`, `componentFromRegion` e `regionsOfState` convertem. A versão do formato não muda; arquivos sem região são idênticos.
  Desfazer e refazer valem por serem parâmetros e posição do documento. A interface (A3) deve trocar modo, representação e análise em uma só
  operação (`changeMode`), pois ajustar um parâmetro por vez passa por combinações incompatíveis.
- **Fora dos motores:** `isDrawingType` inclui a região; netlist, `model.js`, submodelos e a análise SPICE a ignoram, como a desenhos e notas.
- **EVLM:** linha `sep_region(...)` na seção `drawings` (ver [README](evlm/README.md#desenho-opcional-layout-wires-drawings)), com `members` pelo nome
  do componente no texto. Entra na IR em `drawings` (`type: 'sep_region'`), é impressa por `fastsim-print.js`, lida por `fastsim-view.js` e
  sincronizada por `fastsim-sync.js` como qualquer desenho. O `power_system(...)` global fica como está; as bases e zonas regionais são da Etapa B (ver [SEP-BASES.md](SEP-BASES.md), com o painel de edição da B3).
- **Validador:** E121 e E106 (`validate.js`; E122 e W208 para as bases, Etapa B2), com mensagens pt-BR, en e es de `assets/js/editor/region-messages.js`, reutilizadas pela interface.
- **Compatibilidade:** os exemplos do FastSim abrem e salvam sem mudança de texto; uma região não altera a netlist. Um arquivo com região em uma versão
  anterior do aplicativo é recusado por tipo desconhecido; os arquivos antigos abrem normalmente aqui.

## Etapa A3: a região no Canvas do FastSim

- **Paleta:** categoria permanente "Sistemas Elétricos de Potência (SEP)" com o item Região SEP (insere com um clique; tamanho padrão 480×320, mesma grade de 10).
- **Desenho** (`view/region-view.js`): retângulo tingido atrás dos componentes, quadro tracejado, cabeçalho com `id` (e rótulo, se houver) e resumo do modo (`REGION_TERMS`, pt-BR/en/es). Só o cabeçalho e a borda selecionam (`regionFrameHit`); o interior continua livre para os componentes.
- **Associação explícita:** um componente inserido sobre uma região única e compatível entra em `members`; sobre sobreposição ambígua ou fora de região, não. Remover o componente o retira de `members` (desfazer restaura os dois).
- **Mover e redimensionar:** mover a região leva seus membros; redimensionar (8 alças) não transfere membros. Região dentro de outra é recusada e desfeita; sobreposição parcial vale.
- **Propriedades:** `derive`/`finalize`/`check` do descritor trocam o modo escolhendo representação e análise válidas, guardam as do modo deixado em `extra` e validam f_nom e S_base.
- **Teste de navegador:** `node scripts/check-sep-region-browser.mjs --shots=<pasta>`.

## Etapa A4: contexto ativo, biblioteca e símbolos contextuais

- **Região ativa:** é a da última interação. Clicar no fundo de uma região, num componente membro ou num fio entre membros ativa a região; clicar fora de qualquer região volta ao contexto convencional. Passar o mouse, navegar na biblioteca ou clicar num pino não mudam o contexto (`nextActiveRegion`). Inserir um componente também é interação. A região ativa leva a classe `eev-active`; `view.getActiveRegion()` e a opção `onActiveRegion` expõem o estado. Remover a região limpa o contexto.
- **Símbolo contextual:** um componente membro cujo item do catálogo declara `symbol` (fonte, máquina, transformador, carga) é desenhado com o símbolo unifilar (`view/unifilar-symbol.js`). Identidade, parâmetros e pinos não mudam; só o corpo. Geometria (`unifilarGeometry`): cada terminal elétrico tem o seu fio individual até o corpo (Q0: não há barramento nem traços unindo pinos; os fios de um lado entram no corpo em pontos distintos e abrem em leque até os pinos, de modo que os condutores só se encontram no componente); eixos mecânicos são hastes grossas até o corpo; entradas e saídas de sinal (e térmicas) são só um toco tracejado para dentro, nunca ligado ao corpo. As miniaturas da biblioteca usam o mesmo símbolo do contexto atual.
- **Biblioteca:** a categoria SEP é reconstruída a partir de `sepLibrary(regiãoAtiva)` quando a região ativa ou a análise dela muda. Ela lista só a Região e os itens exclusivos, em grupos (região, barras, linhas, transformadores, manobra, medição; ver L1 acima); item incompatível fica visível e desabilitado, com o motivo no `title` (`needs-region`, `analysis-incompatible`, `no-nesting`, `not-implemented`). Os itens das demais categorias também seguem a compatibilidade (por exemplo, a carga de potência constante CC só serve em análise transitória). Não há seletor global de visualização. Os itens são referências a tipos do catálogo FastSim: nada é duplicado.
- **Prévia no arraste:** ao arrastar componentes, a região sob o ponteiro é realçada (`eev-drop-ok`, verde, ou `eev-drop-bad`, vermelho) e o símbolo já mostra o contexto de destino. Ao soltar: componente compatível entra na região (ou sai dela, se solto fora); incompatível é recusado, o movimento é desfeito e a mensagem diz o motivo; solto onde há regiões sobrepostas, a associação anterior é mantida e a mensagem pede uma área de uma só região. Mover e associar são um único passo de desfazer. Esc (ou cancelar o gesto) limpa a prévia e devolve o componente. Depois de soltar, a região de destino vira a ativa (ou o contexto convencional, se saiu de uma região).
- **Teste de navegador:** `node scripts/check-sep-context-browser.mjs --shots=<pasta>`.

## Itens exclusivos com modelo (Etapa C5)

- **Barra (`busbar`), rede equivalente, linha e falta** têm `ref` no catálogo e aparecem habilitados com uma região ativa. Os quatro têm modelo EMT, por isso `transient` está entre as análises de todos; a falta vale em `transient` e `short-circuit`. Eles não entram nas categorias originais da paleta.
- **Inserção:** o componente nasce no perfil de portas da região (`viewForRegion`: unifilar em `single`, por fase nas demais) e a prévia mostra o mesmo. Fora de uma região, em regiões sobrepostas ou com análise incompatível, a inserção é desfeita e a mensagem diz o motivo.
- **Valores com que os componentes nascem** (`INSERT_DEFAULTS` em `view/region-interaction.js`), escolhidos para que rede, transformador, linha e carga ligados em sequência já resolvam com tensões normais. Só valem na inserção; o padrão de cada tipo, isto é, o de desenhos e textos já salvos, não muda.
  - Rede equivalente de 69 kV e falta com a terra por dentro (`grounding` = `solid`, sem pino de retorno; `returnPin` em `port-profile.js`).
  - Transformador 69/13,8 kV com neutros aterrados por dentro, dispersão de 0,08 pu em 10 MVA e sem ramo de magnetização.
  - Carga de potência constante trifásica (a variante trifásica no desenho unifilar: `defaultVariant`), 1 MW e 0,3 Mvar, que mede o próprio ângulo (`angle` = `int`, sem pino `theta`).
  - Chave de três polos com comando próprio (`symbolStyle` = `timed`, sem pino de sinal), fechada, com abertura no zero de corrente. O estado inicial é o do fluxo; `tFlip` e `tBack` são os instantes de manobra na simulação no tempo.
  - Máquina síncrona de campo externo de 13,8 kV e 5 MVA, que entrega 3 MW e controla a tensão da barra ([Controle de tensão](SEP-MACHINES.md#controle-de-tensão)).
  - Motor de indução de 13,8 kV e cerca de 1 MVA, com 0,8 MW no eixo no fluxo.
  - A frequência da região, quando ela não é de 60 Hz.
- **Simular:** com só regiões de fluxo ou curto-circuito no desenho e sem escolha manual do tipo de simulação, o botão calcula o Ponto de operação e avisa; se a região volta a EMT, a simulação volta a ser no tempo. As mensagens do motor citam as portas desenhadas (`LN1.P`), não cada fase (`drawnPinMessage`).
- **Arraste:** `checkTransfer` recusa levar um item exclusivo para fora de regiões (`needs-region`).
- **Bases:** a linha liga as duas pontas na mesma zona (`analyzeRegionBases`).
- **Terra da linha:** no modelo π, `grounding` diz por onde volta a corrente das capacitâncias. `solid` (com que a linha nasce ao ser inserida) liga a referência à terra por dentro: não há pino nem símbolo de terra, e no unifilar a linha é só um traço cheio. `pin` traz o pino `g` (`G` no unifilar), a ligar à terra; é o padrão de quem não tem o parâmetro, isto é, dos desenhos e textos EVLM já salvos. O cálculo (EMT e fluxo) é o mesmo nos dois. Trocar `pin` por `solid` no inspetor remove o fio do pino; o símbolo de terra que sobrar é apagado à mão.
- **Teste de navegador:** `node scripts/check-sep-library-browser.mjs --shots=<pasta>`.

## Impedância da linha (o fio agrupado)

- **Uso:** numa região, selecionar o fio agrupado ABC e dar clique duplo (ou menu de contexto "Impedância da linha…"; no celular, o botão Propriedades) abre a janela com R e X do trecho, em Ω, pu ou %, e a sequência zero opcional.
  Sem valor, ou com tudo zero, o fio continua o conector comum: nenhum desenho existente muda.
- **Forma interna:** o trecho recebe em série o componente `line` no modelo `lineModel = impedance` (`R1t`, `X1t`, `R0t`, `X0t` totais e `fX`, a frequência em que X vale: `L = X/(2π·fX)`), desenhado como a continuação do fio, sem caixa, com o valor embaixo (ao lado, num trecho vertical). O nome do componente não é escrito no desenho; ele identifica a linha no inspetor, nas tabelas de resultado e no texto EVLM.
  Por ser um componente, vale na simulação temporal, no fluxo (sequência positiva, ABC e 012) e no texto EVLM sem regra própria, e pertence à região. O fio não ganha atributos.
- **Editar:** clique duplo no traço, no valor ou no fio ao lado, no mesmo trecho, abre o inspetor da impedância; no celular, selecionar qualquer um deles e tocar em Propriedades. Um trecho tem uma só impedância. Se o valor cobrir o pino de um componente vizinho, o pino continua valendo para puxar um fio; o meio do valor seleciona a linha.
- **Derivação:** só o trecho clicado (entre duas conexões) recebe a impedância; os outros ramos ficam como estão.
- **Sequência zero:** vazia, é igual à positiva (fases sem acoplamento). `X1t` e `X0t` são ambas positivas ou ambas nulas; sem reatância, `R0t = R1t`. Tudo zero é uma ligação ideal também nos motores: no fluxo os dois lados são a mesma barra (independe de `S_base` e de `sections`); no EMT, fontes de 0 V, como o amperímetro.
- **Voltar ao conector comum:** botão no inspetor da impedância. Inserir e retirar são um passo de desfazer cada (`insertSeries` e `bypassSeries` em `editor/commands.js`; o lugar no fio vem de `editor/series-insert.js`).
- **Limites:** o trecho precisa de um segmento reto de 40 px. Fios de uma só fase (desenho convencional) não têm a janela: neles, use o componente Linha.
- **Testes:** `tests/sep-line-impedance.test.mjs` (matrizes, inserção, pu, fluxo analítico e EMT contra o fluxo ABC) e `node scripts/check-line-impedance-browser.mjs --shots=<pasta>`.

## Desenho da região e paleta por análise

- **Desenho** (`drawing`, `uni` por padrão ou `conv`): propriedade própria da região, independente da representação elétrica e da análise (plano, seção 4.3; PR #547). `viewForRegion` devolve o Desenho: numa região unifilar, os componentes inseridos nascem no perfil `uni` (R, L e C como bancos trifásicos). Trocar o Desenho vale para as próximas inserções; os componentes já inseridos não são convertidos. A representação `single` ("Monofásica") deixou de implicar o desenho unifilar.
- **Dispositivos de chaveamento** (`SEP_TRANSIENT_ONLY`, ampliada na seção "Classificação da paleta na região" abaixo) só são compatíveis com a análise `transient` (região EMT). Nas demais análises o botão fica cinza com o motivo e a inserção é recusada. `compatibleVariants` agora aplica a compatibilidade também a tipos sem item no catálogo.

## Classificação da paleta na região (o que é de SEP)

Dentro de uma região com análise fasorial ou de regime (fluxo de potência, regime permanente, curto-circuito, RMS), o que é de SEP fica habilitado e o que não é fica em cinza com o motivo. Em cinza: dispositivos de chaveamento (diodo, MOSFET, IGBT, tiristor), fontes controladas, amp-op, transformador monofásico e bobinas acopladas, fontes CC, fontes de corrente CA, elementos não lineares, máquina CC e o controle de chaveamento (PWM, portadora, tempo morto) — lista `SEP_TRANSIENT_ONLY` em `regions.js`; só a região EMT os admite. Habilitados: itens do catálogo (R, L, C, fontes e máquinas, transformador trifásico, cargas, medidores), bancos trifásicos e os blocos de sinal, mecânicos e térmicos. Da fonte senoidal e da carga de potência constante só a variante trifásica entra no fluxo; as outras valem na região EMT. A miniatura de um item compartilhado com perfil unifilar (transformador trifásico) usa o mesmo símbolo e perfil que a inserção dá ao componente na região.

## Componentes personalizados e o seletor Desenho (D5)

- **Sem perfil SEP, fora da região.** Um tipo sem declaração (nem em `SEP_COMPAT`, nem entre os auxiliares de `SEP_NEUTRAL`: componentes personalizados `sub.*` e de biblioteca) é recusado dentro de qualquer região, em qualquer análise (`no-sep-profile`, texto nos três idiomas). A paleta o mostra em cinza com o motivo, o botão da biblioteca recusa antes de copiar o modelo, e a inserção e a transferência por arraste são desfeitas com o mesmo motivo. Fora da região nada muda, e os componentes que já estão numa região não são alterados. Verificação de navegador: `scripts/check-sep-custom-block-browser.mjs`.
- A paleta aplica o contexto da região a todos os botões também depois de ser reconstruída (troca de idioma, atualização de biblioteca, submodelos): `applyPaletteContext`.
- O rótulo do seletor **Desenho** informa que ele se aplica às próximas inserções.

## Perfil SEP declarado por um componente personalizado

> **O que a conferência garante.** Cada peça precisa ser aceita pela compatibilidade da região e, em fluxo de potência e curto-circuito, também pelo solucionador (`regionFlowNetwork`): terminais trifásicos (`resistor3ph`, `inductor3ph`, `transformer3ph`, `line`, chave de 3 ou 4 polos, máquinas...), terra, medidores e, só por fase (abc, 012), R, L e C monofásicos e a chave de um polo. Um resistor monofásico em sequência positiva e um tipo elétrico sem adaptador (fonte CC, amplificador) são recusados com `flow-unsupported`. A conferência também olha as **ligações** do bloco pelo mesmo solucionador: o bloco é achatado numa instância de prova e as peças trifásicas ligadas entre si não podem ter fase aberta, fase aterrada, fases em curto nem ordem das fases trocada (`flow-open-phase`, `flow-phase-grounded`, `flow-phase-short`, `flow-phase-order`), nas análises de fluxo e de curto-circuito. Continua fora da conferência o que depende do circuito onde o bloco entra: fontes, cargas, as barras a que ele se liga e os valores dos parâmetros. Combinações que a região recusa (`short-circuit` com `positive`) nem são oferecidas.

- **Declaração.** Dentro de um submodelo (`sub.*`), o painel do Modelo tem a seção **Perfil SEP**: as análises (transitório, regime permanente, fluxo de potência, curto-circuito, dinâmica RMS) e as representações (monofásica, sequência positiva, ABC, 012) em que o componente pode ser usado numa região. O dado fica em `submodelo.sep = {analyses, representations}`, vai e volta no texto do modelo (`external` → `sep analyses ...` / `sep representations ...`) e é independente do desenho do símbolo.
- **Conferência** (`editor/sep-profile.js`, `checkSepProfile`). Para cada combinação declarada que existe numa região (o modo liga análise e representação), cada peça do diagrama precisa ser aceita por `compatibility`; uma peça `sub.*` interna precisa ter perfil conferido que cubra a combinação, e ciclo ou submodelo ausente é recusado. Uma declaração que as peças não sustentam é erro (o painel diz qual peça e qual análise), não confiança no autor.
- **Efeito.** `compatibility('sub.x', região)` aceita o componente só nas combinações declaradas **e conferidas**; nas demais devolve `analysis-incompatible` ou `representation-incompatible`, e sem declaração `no-sep-profile` (D5). O mesmo vale para a paleta, a inserção e a transferência. Fora da região nada muda.
- **Biblioteca (`.evlib`).** O bloco do componente leva o perfil na seção `external`, ao lado do símbolo: `sep = sep_profile(analyses='power-flow steady-state', representations='abc')` (palavras separadas por espaço; o hífen dispensa a expressão). Ao pôr o componente no circuito a declaração vem junto e é conferida de novo pelas peças; uma cópia com outro perfil é outra versão, que convive com a anterior. A sintaxe `requirements: region(...)` do plano continua para uma etapa própria, com a regra de versão do formato.

## Conversores

A categoria SEP tem um único botão **Conversores**, igual dentro e fora da região (item de fronteira). Hoje ele insere um **Agrupar** de condutores identificado (`mux` com `conductors = ABC`, `n = 3`, feixe `b.e#ABC`); o menu **Tipo** do inspetor troca por **Separar** (`demux`) mantendo o conjunto de condutores, em uma só entrada de desfazer, e fios em pinos que o novo tipo não tem são removidos (desfaça para recuperar). Só entram tipos já validados: o seletor de fase, a permutação de fases e a conversão EMT↔fasor continuam no plano (seção 6.4) e a estação conversora de HVDC está fora deste item. Verificação: `scripts/check-sep-converters-browser.mjs`.

**Ordem das fases.** O menu **Tipo** tem um terceiro tipo, `phase_order`: liga o condutor *i* do feixe de entrada ao condutor `order[i]` do feixe de saída (`ACB` troca B e C; `BAC`, `BCA`, `CAB` e `CBA` também). É só desenho, como o Agrupar/Separar com feixe: o simulador não o vê, e `toNetlist` junta as redes dos condutores pela permutação (dois blocos em série compõem as permutações). No texto EVLM vai na seção `wires` (`PO = phase_order(order='BCA', x=…, y=…)`) e volta ao mesmo desenho, com as mesmas redes. Trocar o tipo mantém o feixe ligado (`y` com `u`) e apaga os fios dos condutores. Verificação: `tests/sep-phase-order.test.mjs`, `tests/evlm-phase-order.test.mjs` e `scripts/check-sep-converters-browser.mjs`.

**Seletor de fase.** O quarto tipo, `phase_select` (parâmetro `phase`: `A`, `B` ou `C`), leva o condutor escolhido do feixe ABC de entrada ao feixe de um condutor da saída (`b.e#A`, `b.e#B` ou `b.e#C`). É só desenho, como a Ordem das fases: o condutor escolhido e o único condutor da saída são a mesma rede em `toNetlist`, e as outras duas fases não passam por ele. Depois de uma Ordem das fases, escolhe a fase já permutada. No texto EVLM vai na seção `wires` (`PS = phase_select(phase='B', x=…, y=…)`) e volta ao mesmo desenho. Verificação: `tests/sep-phase-select.test.mjs`, `tests/evlm-phase-select.test.mjs` e o check de navegador dos Conversores.
