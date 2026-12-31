# FastSim — ampliação dos blocos de controle (plano)

**Estado:** proposta documental, 31/12/2026. Base inspecionada: `71a63cbe`. Nenhum dos novos recursos está entregue nesta PR.

**Decisões do autor:** priorizar funcionalidades ausentes, em quatro PRs pequenas: Timer (sem buffer de atraso, com modos contínuo e discreto), Triggered Sample and Hold, ampliar o latch para flip-flops com clock e ampliar o LUT existente para 2D. Não duplicar blocos nem mudar o comportamento dos modelos atuais. Melhorias de Real Pole/filtros, integradores, lead-lag e outros blocos já representáveis ficam para outra etapa.

## 1. Inventário e contratos que devem ser preservados

| Infraestrutura existente | Reaproveitar |
|---|---|
| `latch` em [FAST-SIM.md](FAST-SIM.md), `assets/js/fastsim/blocks.js`; `tests/fastsim-latch.test.mjs` | SR com prioridade reset (padrão) ou set, `q0`, saídas complementares, eventos propagados dentro do passo; preservar inclusive S=R=1. |
| `logic`, `compare`, `deadtime`, eventos de fontes e clocks; `tests/fastsim-logic-events.test.mjs`, `tests/fastsim-events.test.mjs` | Rastreamento de origem, localização de bordas/cortes e ordenação determinística. |
| `sampler`, `zoh`, `delay`, `delayn`, `tdelay` | Semântica de período/offset, tipos/larguras e retenção; não usar atraso com fila para temporizador lógico. |
| `lut`, [FAST-SIM.md](FAST-SIM.md#divisão-e-tabela-1-d-divide-lut), `tests/fastsim-divide-lut.test.mjs` | Tabela 1D, busca binária, métodos linear/nearest/previous, extrapolação clamp/linear/error, portas `u` e `y`, parâmetros `xtab`, `ytab`. |
| `interp2` em `assets/js/core/numeric.js`; `tests/core-interp2.test.mjs` | Bilinear em malha retangular, eixos monotônicos, saturação, convenção Z[linha Y][coluna X], consultas escalares/vetoriais. Não reimplementar algoritmo redundante. |
| [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md), [VISUAL-EDITOR.md](VISUAL-EDITOR.md), `assets/js/editor/block-symbols.js` | Desenhos e descritores já existentes de latch/flip-flop no Spice, quando a semântica for compatível. O Spice usa aproximações analógicas e não deve receber automaticamente alterações do motor causal. |

A proposta histórica de dois tipos `latch`/`flipflop` na seção “Latch e Flip-flop (proposta)” de FAST-SIM fica substituída pela direção deste documento: ampliar a entrada existente `latch` sem alterar o SR atual. Se houver necessidade de identificadores internos distintos, o editor continua com um único componente e modos no inspetor.

## 2. C1 — Timer lógico

Novo bloco em Controle → Lógica e PWM (posição final conforme catálogo), com ícones de modo TON/TOF/TP, uma entrada de comando escalar `u` (bool, ou conversão de real/int segundo `logic`), saída booleana `y`. Parâmetros propostos: `mode` = ton/tof/tp, `domain` = continuous/discrete, `T` em segundos (finito, >= 0, expressão do workspace), valor inicial `y0` explícito e, se necessário, estado inicial da temporização coerente; padrão desenergizado, sem pulso ativo. Não usar tempo de parede, setTimeout ou atraso de sinal `tdelay`. Tratar NaN/complexo conforme política lógica existente; documentar comandos obrigatórios/opcionais.

| Modo | Contrato proposto |
|---|---|
| TON (on delay) | Ao ficar verdadeiro em t0, arma vencimento em t0+T. Se continuar verdadeiro até o vencimento, liga; se cair antes ou no vencimento, cancela (queda vence). Desliga imediatamente ao comando falso. |
| TOF (off delay) | Liga imediatamente quando verdadeiro. Ao cair em t0, arma vencimento em t0+T. Desliga se permanecer falso até esse instante; subida antes/no vencimento cancela desligamento. |
| TP (pulse) | Borda de subida inicia pulso de T segundos, independentemente da queda subsequente. Enquanto ativo não redispara; no vencimento desliga, nova subida posterior pode armar novo pulso. Para T=0, não produz pulso de largura positiva. |

TON/TOF com T=0 seguem o comando sem atraso. Inicialização: TON com entrada ativa no t=0 arma a temporização a partir de zero; TOF com entrada ativa inicializa ligado; TP inicializa com comando observado e não inventa borda na partida (padrão proposto; documentar comportamento de y0/estado inicial para todos os modos, e rejeitar combinações inconsistentes). Não ocultar inconsistências em inicialização seca.

### Domínios: contínuo e discreto (decisão do autor)

Um único Timer no catálogo, com seletor **Tempo contínuo / Tempo discreto** no inspetor, independentemente da escolha TON/TOF/TP. O parâmetro `T` continua em segundos nos dois domínios. Usar a infraestrutura de períodos e herança descrita em [FAST-SIM.md — Ts herdado](FAST-SIM.md#ts-herdado-ts---1); não criar um relógio próprio por temporizador.

- **Contínuo:** sem período de amostragem próprio (`Ts=0` se o formato precisar do campo). Avalia o comando no tempo da simulação e, ao armar, usa um vencimento absoluto `t0+T`. Usar agenda e propagação de eventos existentes; com eventos ligados, localizar bordas rastreáveis e vencimentos dentro do passo. Com eventos desligados ou origem não rastreável, documentar a precisão disponível e aplicar a regra de grade, sem prometer localização subpasso.
- **Discreto:** `Ts > 0` definido explicitamente (número ou expressão do workspace), ou caixa **Herdar**, que salva `Ts=-1` no modelo e resolve o período efetivo e o offset a partir da entrada conforme `inheritSampleTimes`. Exibir no inspetor o período herdado, ou a razão de não haver um; recusar herança de entrada contínua, só constante ou sem taxa resolvível, como nos blocos existentes. Não substituir Ts por dt. A saída tem a taxa do Timer e fica retida entre os instantes de amostragem. Reutilizar agenda de relógios (offset + n·Ts); sem eventos, respeitar as restrições de múltiplos inteiros de dt já existentes.

**Contador discreto:** na preparação do bloco, calcular uma única vez `N = round(T/Ts_efetivo)` (inteiro mais próximo; empate em meio período para cima, pois T >= 0). Tratar razões indistinguíveis de um inteiro ou de um meio inteiro segundo a tolerância numérica dos relógios existente, de modo determinístico. Usar `T_efetivo = N·Ts_efetivo`, não acumular T fracionário. N representa o número de **intervalos completos**, não o número de amostras incluindo o instante de disparo. Ao armar no tick k0, iniciar contador inteiro em zero (ou restante em N); atualizar uma única vez por tick válido e consumir o vencimento no tick k0+N, sem atraso adicional de um Ts ou dt. Contador saturado/reinicializado em vez de acumular tempo em ponto flutuante; validar N representável com segurança, sem recorrer a buffer ou contador de largura arbitrária. Ao cancelar, zerar o estado da temporização. No mesmo tick em que há vencimento e mudança de comando, aplicar a prioridade TON/TOF/TP da tabela acima. TON/TOF com N=0 (T efetivo zero) seguem o comando **amostrado** no próprio tick; TP com N=0 não gera pulso. Isso também vale para T positivo que arredonda para zero; avisar explicitamente nesse caso. Borda entre ticks só é percebida na amostra seguinte se ainda estiver presente; pulsos inteiramente entre amostras podem não ser detectados, deliberadamente. Não processar bordas contínuas entre ticks nem incrementar em cortes de outro relógio ou em avaliações provisórias.

**Arredondamento e aviso obrigatório (decisão do autor):** quando T não for múltiplo do Ts efetivo, arredondar ao múltiplo mais próximo (pode diminuir ou aumentar a duração), sem impedir a simulação. Exibir no inspetor, junto de T, o número de amostras N e o tempo efetivo; exibir aviso de arredondamento com o id do Timer, T solicitado, Ts efetivo, N e T efetivo, também como aviso de compilação/simulação (uma vez por instância por execução, não a cada tick). Não alterar silenciosamente a expressão de T gravada no modelo. Quando Ts depender do workspace ou da herança ainda não resolvida, indicar que o cálculo será feito ao simular, emitir o aviso ao resolver os valores e não apresentar uma estimativa como definitiva. Se T positivo arredondar para zero, indicar que não haverá temporização/pulso de duração positiva. Não avisar por ruído numérico em uma razão efetivamente inteira. Exemplo: T=50 µs, Ts=13 µs → N=4 e T efetivo=52 µs; T=42 µs, Ts=13 µs → N=3 e T efetivo=39 µs; T=45 µs, Ts=10 µs → N=5 e T efetivo=50 µs (empate para cima); T=50 µs, Ts=10 µs → N=5 e tempo exato, sem aviso. A precisão contínua por eventos é distinta da quantização intencional do domínio discreto.

**Motor:** estado O(1) por instância em ambos os domínios (nível anterior, saída, flag e vencimento absoluto no contínuo; contador inteiro no discreto), independente de T/dt e T/Ts. Nada de fila circular, histórico por passo ou lista crescente de vencimentos cancelados. Processar simultaneidade determinística e deduplicar; não mutar/avançar o estado no passo seco. Testar consumo de memória para durações distintas e muitas instâncias, sem limite artificial de duração baseado em tamanho de buffer.

**Testes:** TON/TOF cancelamento e reativação; TP pulso curto e não redisparo; durações zero, negativas, NaN/infinito, expressões; inicialização e simultaneidade; prazo que cruza passo (dt=13 µs, T=50 µs), pulso menor que dt quando origem rastreável, vários eventos no passo; ligação a chaves/logic, execução ao vivo e reinício; passagem pelo editor e texto.

**Testes adicionais do domínio discreto:** Ts explícito/expressão e herdado (inclusive offset não nulo, cadeia de herança via bloco puro e erro de herança irresolúvel); T/Ts inteiro, fracionário (arredonda para cima e para baixo), meio inteiro (empate para cima), próximo de inteiro e T menor que Ts (inclusive N=0); conferir o aviso obrigatório e os valores T/Ts/N/T efetivo no inspetor e na compilação, inclusive taxa herdada/expressões resolvidas só ao simular, ausência de aviso espúrio quando a razão é inteira e preservação do T solicitado no arquivo; comparar índices de amostra de TON/TOF/TP, cancelamento no tick do vencimento, pulso ignorado entre ticks e T=0; dt diferente de Ts, vários ticks dentro de dt, outros relógios/cortes coincidentes, grade sem eventos e validação de razão não inteira, reinício/execução ao vivo, estado e resultados independentes de dt quando as amostragens forem equivalentes. Confirmar contador O(1) e sem avanço indevido no passo seco. Conferir seletor de domínio, caixa Herdar e round-trip do modelo sem alterar contratos dos demais blocos.

## 3. C2 — Triggered Sample and Hold

Novo componente lógico de retenção (ou modo no grupo de amostragem existente, se a UI permitir sem mudar `sampler`/`zoh`); disponibilizar um único modo explicitamente selecionável, não substituir o amostrador periódico. Portas propostas `u` (dados), `trigger` (comando escalar lógico), `y` (saída de mesma largura e tipo de dados). Parâmetros `edge` = rising/falling, `x0` (valor inicial escalar com broadcast ou vetor da largura de u, inclusive representação complexa validada). A saída é contínua por trechos constantes, sem período Ts fixo.

- Na borda selecionada, capturar a entrada no instante de disparo e manter o valor até a próxima borda. Nível constante não recaptura; não inventar borda em t=0 (padrão proposto: observar nível inicial). Distinguir ausência de sinal, borda real em t=0 e valor inicial.
- Aceitar dados real, int, bool e complexo, escalar/vetor; disparo escalar derivado das regras de `logic`. Guardar apenas uma cópia do vetor retido e nível anterior, O(largura).
- Integrar agenda/eventos de fontes, lógica e relógios. Para disparo rastreável dentro do passo, capturar dados coerentes com o estado do motor naquele instante, sem amostrar indevidamente o início/fim do passo. Definir a convenção de simultaneidade de acordo com o contrato de avaliação, registro e atualização existente; proposta: dado avaliável no corte pelo mesmo estado de entrada, antes de atualizar estados com realimentação; preservar causalidade e documentar qual valor é usado numa transição simultânea. Não prometer amostragem exata se a origem de dados/disparo não puder ser avaliada no corte; declarar e testar fallback em grade.
- Não combinar semântica de latch transparente e S/H por borda. Se necessário, modo de nível (track-and-hold) fica para outra etapa. Não alterar `zoh`, suas taxas ou registro de amostras.

**Testes:** rampa com borda em 35 µs e dt=13 µs, valor esperado analítico da rampa no corte; borda de descida, nível alto prolongado, vários disparos no passo, fonte de clock e lógica derivada, entrada/disparo simultâneos, grade sem eventos, sinais vetoriais/complexos/bool/int, x0 inválido, feedback sem laço artificial, reset de simulação, Canvas e round trip textual.

## 4. C3 — Latch / Flip-Flop no mesmo componente

Ampliar `latch` na paleta com seletor de modo. Preservar um modelo antigo sem novo parâmetro como SR com as portas `s,r,q,qn`, prioridade configurável e saídas complementares exatamente como hoje. Não adotar a semântica analógica histórica de saídas iguais em S=R=1.

| Modo | Portas (propostas) | Atualização do estado q |
|---|---|---|
| SR Latch (atual) | s, r | No nível; S/R ativos simultaneamente seguem prioridade existente. |
| SR Flip-Flop | s, r, clk | Na borda selecionada; mesma regra de prioridade. |
| D Flip-Flop | d, clk | q recebe d na borda. |
| JK Flip-Flop | j, k, clk | 00 mantém, 01 zera, 10 seta, 11 inverte q. |

`edge` = rising/falling para modos com clock; `q0` por instância, `qn = !q` sempre; clock inicial observado sem disparo espúrio (mesmo contrato de C2). As propostas históricas D latch transparente, T flip-flop e PRE/CLR assíncronos podem ser avaliadas em extensão posterior, não impedir C3. Não alterar o tipo de sinal booleano nem inferir nível analógico, setup/hold ou metaestabilidade.

Reusar desenho de símbolos sequenciais quando compatível com a identidade visual; adaptar pinos por id e preservar fios de portas remanescentes, confirmar remoção de fios que deixam de existir ao trocar modo. Para clock, detecção e atualização em eventos dentro do passo, inclusive várias bordas no mesmo passo, preservar a ordem do motor e as garantias de não mutar estado no passo seco e não reexecutar uma borda em avaliação provisória. A saída deve chegar à lógica/chaves nos cortes rastreáveis; fallback explícito em grade quando limitações existentes impedirem localização. Não adicionar atraso de um dt onde o SR já comuta em evento. Testar feedback entre estados simultâneos sem torná-lo laço algébrico; documentar ordem de amostragem das entradas versus publicação de q.

**Testes:** tabela verdade de cada tipo, duas polaridades, JK com alternância em pulsos estreitos, entrada S=R simultânea e prioridades; relógios independentes, bordas múltiplas, fonte não rastreável, q0 e reinício, realimentação D=qn, vetores quando já suportados pela infraestrutura (clock escalar com broadcast; confirmar contrato), regressão latch/DAB, compatibilidade dos modelos e pinos no Canvas.

## 5. C4 — Lookup Table 2D (ampliar `lut`)

Um bloco existente com modo 1D (padrão/legado) ou 2D no inspetor. Não criar uma entrada duplicada na paleta. Em 1D preservar todos os parâmetros, pinos e resultados, inclusive os métodos `previous` e `nearest`. Sugestão de parâmetros/ids a validar no editor e no .evlm: `dimension=1|2`; 2D usa entradas `u` e `v` (símbolo X e Y), saída `y` (símbolo Z, preservando id de saída anterior), `xtab`, `ytab` (eixos), `ztab` (matriz), `method` = linear (bilinear em 2D) ou nearest, `extrapolation` = clamp/linear/error. Identificadores são proposta e devem passar pelos validadores existentes, sem colisão entre parâmetros e portas. `previous` permanece 1D; não fingir que é método 2D.

**Dados:** nx,ny >= 2, eixos finitos e estritamente crescentes (primeira entrega coerente com LUT 1D), matriz retangular finita com ny linhas e nx colunas. ztab[j][i] = f(xtab[i], ytab[j]), compatível com `interp2`. Testar malha não quadrada para evitar transposição; negar eixos duplicados, dados inválidos e tamanhos excessivos. Expressões de workspace resolvidas antes da simulação; tabela fixa durante execução. Entrada real/int/bool; complexa recusada como 1D, NaN propaga; broadcast escalar e consultas por elemento de vetores de larguras iguais, saída real.

**Bilinear na célula (i,j):**

- a = (x − xᵢ)/(xᵢ₊₁ − xᵢ), b = (y − yⱼ)/(yⱼ₊₁ − yⱼ).
- z = (1−a)(1−b)zⱼᵢ + a(1−b)zⱼ,ᵢ₊₁ + (1−a)b zⱼ₊₁,ᵢ + ab zⱼ₊₁,ᵢ₊₁.
- `nearest`: nó mais próximo em cada eixo (empate → maior coordenada em coerência com 1D).
- `clamp`: limitar cada coordenada independentemente antes de avaliar; `linear`: escolher células extremas e permitir a/b fora de [0,1], prolongamento bilinear, inclusive em cantos; `error`: recusar consulta fora de qualquer eixo com id, coordenadas, elemento e instante (passo seco conforme contrato atual).

Reaproveitar `interp2` em `core/numeric.js`, que hoje valida malhas a cada chamada, aceita eixos descendentes e implementa apenas bilinear com clamp. Avaliar extrair preparação/validação e busca/avaliação reutilizáveis para o núcleo, sem alterar a API e resultados de interp2/EEVL Scripts. No ciclo de simulação validar/converter somente uma vez; busca binária nos dois eixos, O(log nx + log ny) por consulta, sem alocação de matriz por passo. Medir custo e manter regressão 1D. Não duplicar algoritmos de interpolação nem introduzir dependência externa.

**Interface:** campos de tabelas/expressões, importação CSV explícita (proposta: primeira linha contém X, primeira coluna Y, células interiores Z; validar e exibir prévia; delimitação/decimal sem ambiguidade), visualização local de superfície 3D com biblioteca gráfica já existente, incluindo eixos/valores; não criar dependência em tempo de simulação nem gráfico pesado no Canvas. Reusar componentes de importação/plot quando adequados; recusar CSV inválido sem alterar tabela anterior, não acessar arquivos sem consentimento. Se importação/gráfico exigirem PR separada, C4a entrega motor/editor mínimo e C4b essas duas funções.

**Testes:** nós/exatos, superfície afim e bilinear com termo xy conhecida analiticamente, malha irregular não quadrada, nearest/empate, fora de cada eixo e dois eixos (clamp/linear/error), NaN/complexo, broadcast/forma, expressões do workspace, CSV/visualização e ida e volta .evlm/JSON; comparar `interp2` em domínio comum (não usar a mesma função como única referência para a validação científica), regressões da tabela 1D e do EEVL Scripts. Medir preparação e custo por consulta em malha grande.

## 6. Entrega e critérios transversais

| PR | Escopo | Dependências |
|---|---|---|
| C1 | Timer TON/TOF/TP contínuo por vencimentos e discreto por contador O(1), Ts definido ou herdado | Motor/eventos e agenda de relógios existentes |
| C2 | Triggered Sample and Hold | Eventos e contrato de captura no corte, reutilizar C1 se houver mecanismo compartilhado pertinente |
| C3 | Modos clocked no latch SR existente | Preservar eventos do SR; reutilizar detector de borda de C2 quando aplicável |
| C4 | LUT 2D (motor/editor, CSV e prévia de superfície; C4a/b se necessário) | Núcleo interp2 atual |

Para cada etapa, trabalhar a partir da main atualizada e verificar mudanças concorrentes. Atualizar descritores e compilação (`assets/js/fastsim/model.js`, `blocks.js`, `assets/js/editor/domains/fastsim.js`, `text-model.js` e os módulos de eventos efetivamente afetados), símbolos, propriedades e validação de pinos, tradução pt-BR/en/es, ajuda por componente e exemplos. Atualizar catálogo .evlm gerado pelo procedimento vigente (`scripts/build-evlm-catalog.mjs`), documentação dos contratos/API, inventário offline e modulepreload quando pertinente; conferir ferramenta existente de AI Connection que descobre componentes, sem duplicar ferramentas. Não mudar o motor do Spice para imitar o FastSim; reutilizar apenas infraestrutura visual adequada.

Cobrir modelos textuais e gráficos, salvar/reabrir, integração Scripts/runner e Worker, execução sem rede, determinismo, condições iniciais, tipos/portas, comportamento com/sem eventos, limites, mensagens de erro, múltiplas taxas, regressão e desempenho. Verificar se os blocos são suportados no caminho RMS; caso contrário recusar de forma descritiva, sem anunciar equivalência/compatibilidade não testada. Para lógica temporal testar também comandos de chave física quando aplicável, não só valores gravados na grade. Usar casos analíticos e comparar dados nos instantes conhecidos; reportar erros de tempo e de amplitude, passo e tolerâncias.

Executar `npm test`, testes específicos e checadores de navegador afetados, reusar os casos existentes quando pertinente, registrar resultados reais antes de atualizar o estado implementado. Este plano não modifica código, catálogo, manifestos, modelos, nem declara validação realizada. Questões de nomenclatura, localização de borda, valores iniciais e modos/parametrização marcados como propostas devem ser confirmadas na implementação; não alterar silenciosamente contratos existentes.

Referências: [FAST-SIM](FAST-SIM.md), [SHARED-COMPONENTS](SHARED-COMPONENTS.md), [VISUAL-EDITOR](VISUAL-EDITOR.md), [VALIDATION](VALIDATION.md), [ROADMAP](../ROADMAP.md), [CONTRIBUTING](../CONTRIBUTING.md).
