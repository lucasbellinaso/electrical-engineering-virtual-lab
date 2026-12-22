# Bases, unidades e zonas da Região SEP (Etapa B1)

Núcleo puro em `assets/js/editor/bases.js`, sem DOM e sem motor numérico. Implementa a seção 4 da [proposta da Região SEP](evlm/PROPOSTA-REGIAO-SEP.md). A persistência EVLM (B2) e a interface (B3) consomem este módulo.

## Convenções
- **Trifásico:** potência total, tensão RMS de linha, `Zb = Vb²/Sb`, `Ib = Sb/(√3·Vb)`.
- **Monofásico:** potência e tensão do circuito, sem √3: `Zb = Vb²/Sb`, `Ib = Sb/Vb`.
- `baseValues({Sb, Vb, phases})` devolve `{Zb, Ib}`; entradas inválidas lançam `BaseError` com código estável.

## Grandezas e unidades
- `makeQuantity(kind, value, unit, base)` guarda o valor informado, a unidade e a base de origem (grandezas: `power`, `voltage`, `current`, `impedance`; `pu` exige base).
- `toSI(q)` converte uma única vez. `display(q, unit, base)` mostra em outra unidade sem alterar a grandeza guardada: **trocar só a unidade exibida preserva o circuito físico**.
- `redefineBase(q, novaBase, {mode})`: `physical` (padrão) conserva o valor físico e muda o número em pu; `reinterpret` conserva o número em pu e muda o físico (decisão deliberada, só para dados em pu).
- `percentToPu(p)` divide por 100 antes de qualquer mudança de base. `rebaseImpedance(z, placa, destino)` aplica `z·(Sb,nova/Sb,placa)·(Vb,placa/Vb,nova)²`; exemplo: 8 % em 50 MVA = 0,16 pu em 100 MVA.

## Zonas de base
`formZones(net, {anchor, Sb, phases, decisions})`:
- **Zonas** por conectividade: linhas e impedâncias (`ties`) mantêm a zona; cada enrolamento de transformador (`transformers[].windings`, com a tensão nominal de **linha** `Vn`) pertence à sua zona. Não se infere nada pela posição no desenho. A topologia é a nominal, então manobras e faltas não mudam a escala.
- **Propagação** a partir da barra inicial (`anchor`) e das bases manuais, pelas razões nominais de tensão de linha, inclusive terciários. Não há novo √3 em Δ/Y: a placa já traz tensões de linha. Tap e deslocamento angular **não** entram na base.
- **Base manual** em outro enrolamento pode diferir da relação nominal: a diferença fica como relação residual (`edges[].residual`, diagnóstico informativo `base-residual-ratio`). Uma base manual (ou uma decisão) não é atravessada pela propagação.
- **Conflitos** nunca são resolvidos pela ordem de percurso e deixam a zona sem base (`Vb: null`): `base-incompatible-in-zone` (duas bases diferentes na mesma zona, com as barras), `base-loop-inconsistent` (laço cujas relações nominais não fecham, com as arestas, os valores e os caminhos) e `base-unanchored` (zona sem âncora). Transformadores em paralelo com relações diferentes são um laço inconsistente: o resultado não depende dos nomes nem da ordem deles. Só duas bases manuais (ou decisões) podem divergir da relação nominal, e então cada diferença vira relação residual. `decisions: {zona: Vb}` resolve explicitamente uma zona. Entradas inválidas nunca lançam exceção em `formZones`: `sbase-invalid`, `phases-invalid`, `decision-invalid` e `decision-zone-unknown` são diagnósticos de erro.
- Saída: `{zones, busBase (Vb, Zb, Ib por barra), edges, diagnostics, ok}`.

## Etapa B2: persistência e validador
- **Parâmetros da região** (JSON e EVLM): `phases` (`three`/`single`), `anchor` (pino `Componente.pino`), `bases` e `base_decisions` (listas `'Componente.pino=tensão de linha em V'`). A base inicial é o `V_base` da região. Só entram no arquivo quando diferem do padrão, então regiões e arquivos existentes não mudam. Normalização e diagnósticos `region-phases-invalid`, `region-base-pin-invalid`, `region-base-value-invalid` e `region-base-duplicate` em `assets/js/editor/regions.js`.
- **Barras por pino.** Uma barra é nomeada por um pino de membro (`G.p`), não por um nome de rede: o pino é o mesmo no editor (id) e no texto (nome do componente), e sobrevive a renomear redes.
- **Análise** (`assets/js/editor/region-bases.js`, `analyzeRegionBases`): extrai as barras das redes dos membros, liga com `formZones` as barras de resistores, indutores e capacitores em série, junta as fases de cada enrolamento de `transformer3ph` em uma barra e tira a razão nominal de `n1..n3` e `conn1..conn3` (Y: √3·n; Δ: n). Os pinos de neutro (`N`, `n`, `tn`) são condutores do seu enrolamento: uma rede só de neutro (inclusive com resistor de aterramento) não vira zona nem exige base, e o pino de neutro vale a base do enrolamento. Duas decisões diferentes na mesma zona são `base-incompatible-in-zone`, em qualquer ordem. Só roda se `anchor`, `bases` ou `base_decisions` estão declarados.
- **Validador EVLM:** `engine.checkBases` (`fastsim-engine.js`) sobre a netlist da primeira combinação de variantes: **E122** (erros) e **W208** (relação residual, razão indeterminada); mensagens pt-BR, en e es em `region-messages.js`. O W207 das portas fasoriais legadas segue como está.
- **Limite desta etapa:** a origem das conversões de parâmetros de componentes em pu (valor, unidade e base de cada parâmetro) ainda não é guardada: B2 persiste as bases declaradas da região e as unidades de exibição. Isso exige uma gramática de parâmetro com unidade e fica para uma etapa própria. A interface é da B3.

## Etapa B3: interface no FastSim
- **Painel "Bases e zonas da região"** (`<details>` no topo da aba de componentes, `region-bases-panel.js`): aparece com uma Região SEP ativa e só calcula aberto. Edita **fases** (trifásico ou monofásico), **tensão-base inicial** (`V_base`, na unidade de tensão da região), **barra inicial**, **bases manuais** e **decisões de zona** (barra por pino + tensão de linha), e mostra a tabela de zonas com **Vb, Zb, Ib** e a origem (barra inicial, base manual, relação nominal ou decisão), mais os erros e avisos em texto (E122/W208 com a mesma mensagem do validador).
- **Cada edição é uma operação desfazível** do documento (`setParam`), então Ctrl+Z, o texto EVLM e o JSON seguem iguais. O painel usa a rede do editor (`toNetlist`) e `analyzeRegionBases`, por isso o resultado coincide com o do validador (`region-bases-model.js`, sem DOM).
- **Canvas:** o cabeçalho da região mostra a tensão-base inicial e a marca `1φ` quando monofásica; regiões sem esses dados mantêm o cabeçalho de antes.
- Textos em pt-BR, en e es (`experiments/fast-sim/locales.json`). Verificação: `tests/sep-bases-interface.test.mjs` e `scripts/check-sep-bases-browser.mjs` (CI).
- **Fora desta etapa:** rótulos de Vb sobre cada barra no desenho e a origem das conversões de parâmetros em pu (ver B2).

## Etapa B4: origem das conversões para pu
O parâmetro do componente continua sendo o valor em **SI** que o motor usa; quando ele foi informado em pu ou em %, a região guarda **como** foi informado, para documentar, conferir e rebasear. Nada muda na equação de nenhum componente.
- **Registro** (`conversions`, lista de textos; `assets/js/editor/region-conversions.js`): `'Componente.parâmetro=<valor><pu|%>@<Sb>/<Vb>'`, por exemplo `'R1.R=0.05pu@100e6/13800'` (Sb em VA total, Vb em V de linha). Parâmetros aceitos: `R` do `resistor`, `L` do `inductor` e `C` do `capacitor`.
- **Fórmulas** (`Zb = Vb²/Sb`, `ω = 2π·f_nom` da região): `R = z·Zb`; `L = z·Zb/ω`; `C = 1/(ω·z·Zb)` (L e C em pu são a reatância indutiva e a reatância capacitiva). A porcentagem é dividida por 100 antes de qualquer conta.
- **Mudança de base** (`rebaseConversion`): `physical` conserva o valor físico (o parâmetro não muda) e refaz o número em pu: `z·(Sb,nova/Sb,antiga)·(Vb,antiga/Vb,nova)²` (8 % em 50 MVA = 0,16 pu em 100 MVA); `reinterpret` conserva o número em pu e muda o valor físico, como decisão deliberada.
- **Persistência:** parâmetro oculto `conversions` do componente da região (JSON) e argumento `conversions=[...]` da `sep_region` na EVLM (lido, impresso e salvo como as demais listas; omitido quando vazio, então arquivos existentes não mudam).
- **Validador** (`checkConversions`): erro **E122** se o componente não é membro ou o parâmetro não é aceito para o tipo; **E121** se o texto é inválido ou duplicado; aviso **W208** se o parâmetro foi editado depois da conversão (`conversion-value-diverges`), se não é um número (`conversion-param-not-numeric`) ou se a base da zona ou da região mudou depois (`conversion-base-changed`).
- **Fora desta etapa:** escrever `0.05pu` diretamente no campo do componente (gramática de parâmetro com unidade): é decisão de arquitetura do autor, por tocar os descritores compartilhados com o EEVL Spice. Hoje o registro é feito na região.

## Verificação
`tests/sep-conversions.test.mjs` (B4: gramática, fórmulas de R, L e C com valores de referência independentes, rebase físico e reinterpretado, JSON e EVLM, validador em três idiomas). `tests/sep-bases-persistence.test.mjs` (B2): ida e volta JSON e EVLM, omissão dos padrões, alimentador 230/69/13,8 kV, Y×Δ, paralelo incompatível, base manual com residual e decisão, pinos desconhecidos, E122/W208 em três idiomas e arquivos legados inalterados.
`tests/sep-bases-core.test.mjs`: tabela da proposta (100 MVA; 230, 69 e 13,8 kV: 251,02 A e 529 Ω; 836,74 A e 47,61 Ω; 4.183,70 A e 1,9044 Ω), equivalência SI/pu, mudança de base física e por reinterpretação, impedância de placa, Δ/Y, tap, terciário, base manual, malha inconsistente (independente da ordem de entrada) e entradas inválidas. Os valores numéricos foram conferidos de forma independente por outro cálculo (Python).
