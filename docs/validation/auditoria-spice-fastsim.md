# Auditoria do EEVL Spice e do FastSim

Rascunho de 12/12/2026 sobre `179607203e0e293e64542c1397fc8a5ac8b10097`. Este registro propõe correções e critérios de aceite. Nenhuma correção foi aplicada. Ver [critérios de validação](../VALIDATION.md), [FastSim](../FAST-SIM.md) e [Spice linear](../LINEAR-SPICE.md).

P0 indica risco de resultado silenciosamente incorreto, P1 indica falha de execução ou contrato a rever e P2 indica inconsistência de apresentação ou configuração. Os casos reproduzidos usam Node 24.24.0. As conclusões sobre a interface identificadas por inspeção precisam de verificação interativa.

## Atualização de acompanhamento — 17/12/2026

As alterações de engenharia continuam registradas nas PRs vinculadas; este relatório preserva os achados e critérios originais como histórico. Desde o acompanhamento de 15/12, [#404](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/404) foi integrada e passou a abranger a máquina em três escorregamentos. [#405](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/405) acrescentou ensaios de portas, tempo morto, meio-ponte e inversor/máquina com portas comuns; [#413](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/413) ampliou os ensaios de controle, malha fechada, comutações e térmica.

A investigação [#422](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/422) identificou o efeito da retenção de velocidade no caso estudado; a previsão passou à implementação em [#423](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/423) e foi testada em [#424](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/424), com replay OpenModelica em quatro janelas de 2 ms e ensaio eletrotérmico. A diferença máxima amostrada de tensão perto da extinção do diodo nem sempre melhorou. Esses ensaios não validam, por si, todas as trajetórias ou a precisão física.

Os resultados já tratados e as evidências mais recentes estão sintetizados no [roteiro do acionamento](fastsim-foc.md). Continuam necessárias a ampliação de cenários em malha fechada com a implementação atual, a avaliação independente de controle e anti-windup, o balanço de energia e perdas do acionamento, referências externas para térmica e a consolidação de critérios por grandeza. A comparação SIN com LTspice e a verificação visual em aparelho físico continuam pendentes de confirmação específica. O benchmark aquecido da #405 cobre apenas o caso trifásico delimitado, não um acionamento FOC completo.

## Atualização de acompanhamento — 15/12/2026

O diagnóstico abaixo registra a revisão original de 12/12/2026; as reproduções e propostas são históricas e não descrevem necessariamente o comportamento atual. As PRs indicadas foram integradas à main. O vínculo aponta o tratamento documentado, não uma nova execução independente de cada critério de aceite.

| Achados | Tratamento posterior |
|---|---|
| S1, F1, F2 | [PR #318](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/318): validação dos eixos de varredura, instante dos sensores e diagnóstico de convergência. |
| S2, S4, S5, F3, F4 | [PR #319](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/319): limite de eventos, colisões de nomes, diodos em varredura, orçamento de memória e duração efetiva. |
| S3 | [PR #320](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/320): convenção SIN e comparação com ngspice. Comparação com LTspice ainda pendente no relato da PR. |
| V1, V2 | [PR #318](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/318): resultados antigos identificados no Spice; no FastSim, resultados antigos são descartados ao editar. |
| V3, V5, V6, V7 | [PR #319](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/319): gráficos dos exemplos, variáveis internas e tradução. A evidência de V3 e V6 é específica aos exemplos ensaiados. |
| V4, V8 | [PR #320](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/320): escala inicial em tela estreita e organização das propriedades. A validação em aparelho físico ainda é necessária. |

**Validação posterior.** A [PR #319](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/319) documenta uma comparação externa da malha fechada com Scilab, além do replay da planta no OpenModelica e de um ensaio RL no Xcos. A [PR #353](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/353) compara um Buck com PI na transição CCM–DCM com OpenModelica, inclusive com bordas de PWM comuns. Essas evidências têm escopos e limitações próprios: não constituem validação geral dos simuladores ou de todas as grandezas do acionamento. Ver [acompanhamento do FOC](fastsim-foc.md).

Ainda cabe ampliar os casos e as grandezas validadas, definir critérios quantitativos antes dos ensaios, avaliar formas de onda entre amostras e testar em aparelho físico. Os números de testes e limitações registrados abaixo referem-se às revisões originais; consultar as PRs posteriores para suas evidências.

## P0 · Confiabilidade numérica

### S1 · Eixo de tempo das colunas de uma varredura

Em [simulation.js](../../experiments/circuit-editor/simulation.js), o envio de dados de `.step` ao script final compara comprimentos e reutiliza o primeiro eixo. Reproduzido no motor com duas execuções de `solveLinearTransient` usando as opções padrão. Substituir 250 por 260 na segunda execução.

```spice
RC
V1 a 0 PULSE(0 1 0 1u 1u 2m 4m)
R1 a b 250
C1 b 0 100n
.tran 20u 1m
.end
```

Ambas convergiram com 66 amostras. No índice 16 (base zero), os tempos foram 40 µs e 50 µs. A consequência para o script foi identificada por inspeção. A linha 17 da matriz pode representar instantes distintos.

**Aceite proposto.** Conferir todos os valores dos eixos t, f e x, com tolerância explícita para arredondamento. Em caso de divergência, preservar eixos individuais ou informar que a matriz exige reamostragem. Não interpolar silenciosamente através de comutações. Testar eixos iguais, comprimentos diferentes e o caso acima.

### F1 · Instante das medições elétricas

Em [engine.js](../../assets/js/fastsim/engine.js), testar `vsine` de 1 V de pico, 1 kHz, fase e offset zero, resistor de 1 kΩ em paralelo e voltímetro nos terminais. Usar dt de 100 µs, decimação 1 e duração de 1 ms.

| t (µs) | Referência senoidal (V) | Medição (V) |
|---:|---:|---:|
| 0 | 0.0000 | 0.3090 |
| 100 | 0.5878 | 0.3090 |
| 200 | 0.9511 | 0.8090 |
| 1000 | 0.0000 | −0.3090 |

O valor do ponto médio alimenta a integração e também aparece na leitura inicial e na saída do intervalo. A partir do primeiro passo, a diferença equivale a 18° neste ensaio resistivo.

**Aceite proposto.** Separar a entrada usada para avançar o estado da avaliação da saída no instante registrado. Conferir t = 0, tensão, corrente e fase contra a solução analítica com dt e dt/2. Verificar também fontes controladas, eventos e realimentação para evitar alterar a causalidade.

### F2 · Limite de iterações de dispositivos

Repetir o retificador de meia onda de [fastsim-network.test.mjs](../../tests/fastsim-network.test.mjs) com entrada de 10 V no primeiro passo, carga de 100 Ω, Vf de 0.7 V, Ron de 1 mΩ e Roff de 10 MΩ. Com `maxSwitchIter = 1`, a saída foi 0.0001 V sem diagnóstico de inconsistência. Com o padrão 8, convergiu em duas iterações para 9.2999 V. O ensaio força o limite e não demonstra falha com a configuração padrão.

**Aceite proposto.** Em [network.js](../../assets/js/fastsim/network.js), verificar a consistência remanescente ao esgotar as iterações, inclusive em subpassos. Propagar ao motor e ao Worker o instante, os dispositivos e o motivo. Distinguir convergência na última iteração de falha. Testar limites 1, 2 e 8 e impedir que uma execução inválida entre como sucesso numa otimização.

## P1 · Robustez e convenções

### S2 · Muitos eventos de comutação

```spice
Pulsos
V1 a 0 PULSE(0 1 0 1n 1n 5n 10n)
R1 a 0 1k
.tran 1u 1m
.end
```

Reproduzido em [linear-transient.js](../../assets/js/circuits/linear-transient.js) com `Maximum call stack size exceeded`. O mesmo uso de `hard.push(...b)` existe em [nonlinear-transient.js](../../assets/js/circuits/nonlinear-transient.js), por inspeção.

**Aceite proposto.** Conferir o orçamento acumulado antes de inserir pontos e usar iteração ou lotes limitados. Testar os dois motores com uma e várias fontes. Preservar os eventos ou devolver término controlado com motivo explícito.

### S3 · Fase inicial da fonte SIN

No circuito anterior usar `SIN(0 1 1000 0 0 90)`. A saída passa de 0 V em t = 0 para aproximadamente 1 V em 0.1 µs. A regra atual para t ≤ td está [documentada](../LINEAR-SPICE.md). Trata-se de uma decisão de compatibilidade em aberto.

**Aceite proposto.** Comparar com ngspice e LTspice em t = 0 e nos dois lados de td, com fases de 0°, 90° e −90°, com e sem UIC. Documentar a convenção adotada para ponto de operação e transitório antes de mudar o comportamento.

### S4 · Colisão de identificadores no script final

Por inspeção de [circuit-workspace.js](../../assets/js/circuits/circuit-workspace.js), `V(out-a)`, `V(out_a)` e `V(out.a)` geram `V_out_a_`. A atribuição pela mesma chave pode descartar medidas.

**Aceite proposto.** Detectar colisões antes de preencher o objeto e fornecer nomes únicos e estáveis com mapa visível, ou emitir diagnóstico. Incluir nomes de parâmetros de varredura e eixos reservados. Preservar nomes sem conflito.

### F3 · Memória dos sinais discretos

Por inspeção de [engine.js](../../assets/js/fastsim/engine.js), os vetores de tempo e dados discretos são alocados antes do teste de `MAX_RECORDED` (50 milhões de números). Não foi provocado esgotamento de memória.

**Aceite proposto.** Calcular comprimentos, larguras complexas e eixos compartilhados antes das alocações. Testar abaixo, no limite e acima com orçamento reduzido. Se os discretos sozinhos excederem o limite, orientar a reduzir sinais ou duração, pois a decimação da grade contínua não resolve.

## P2 · Configuração e apresentação

### F4 · Duração efetiva

Com dt de 100 µs e decimação 1, durações de 1000, 960 e 40 µs resultaram em 1000, 1000 e 0 µs respectivamente. [engine.js](../../assets/js/fastsim/engine.js) arredonda a razão para o inteiro mais próximo.

**Aceite proposto.** Mostrar duração efetiva antes da execução ou recusar valores fora da grade com sugestão válida. Testar duração menor que dt, múltiplos exatos e erros de ponto flutuante. Distinguir passo final e última amostra gravada.

### S5 · Diodos no Workspace em .op com .step

Por inspeção de [app.js](../../experiments/circuit-editor/app.js), as linhas de tensão nodal percorrem todas as execuções, mas Vd e Id usam um único resultado. O script final já percorre os diodos por nome.

**Aceite proposto.** Montar a tabela e os dados do script a partir das mesmas execuções. Variar a polarização em três pontos e comparar cada coluna com uma execução isolada. Indicar resultados ausentes e não convergentes.

## Estratégia de validação externa

O EEVL Spice segue o [roteiro de comparação com ngspice e Xyce](spice-cross-check-plan.md). O [roteiro de validação do acionamento com controle vetorial](fastsim-foc.md) registra os pilotos iniciais e o acompanhamento das comparações externas posteriores.

| Aplicativo | Referência externa | Escopo |
|---|---|---|
| EEVL Spice | ngspice e Xyce | Circuitos e modelos compatíveis com cada simulador, conforme o roteiro existente |
| FastSim | OpenModelica | Redes elétricas, conversores chaveados, máquinas e acoplamentos mecânicos e térmicos |
| FastSim | Scilab/Xcos | Processamento de sinais, controle contínuo e discreto, diagramas de blocos e sistemas multitaxa |
| FastSim | OpenModelica e Scilab/Xcos | Conversores controlados e sistemas em malha fechada com hipóteses equivalentes |

Usar soluções analíticas sempre que disponíveis. Para circuitos comuns, comparar também FastSim e EEVL Spice como teste interno de consistência. Registrar separadamente a evidência obtida com cada referência externa.

### Ensaio complementar de conversor com PI

Usar um Buck com controle PI digital. Primeiro comparar a etapa de potência com pulsos prescritos e o controlador com uma sequência conhecida de amostras. Em seguida, fechar a malha nos três ambientes. Implementar os modelos de referência independentemente a partir da mesma especificação de componentes, condições iniciais, período de amostragem, saturação, PWM e ordem de atualização.

Comparar tensão de saída, corrente no indutor, razão cíclica e instantes de comutação. Preservar os tempos originais e comparar separadamente os dois lados de cada descontinuidade. Definir tolerâncias por grandeza antes da execução e verificar a convergência ao refinar o passo ou as tolerâncias do integrador.

Para permitir a reprodução com ferramentas abertas, publicar modelos, scripts de execução, versões, parâmetros, resultados de referência e métricas. Nas PRs, comparar com referências versionadas. Em execuções periódicas, regenerar as referências e revisar divergências antes de substituir os valores aceitos.

## Plano de regressão científica

Na revisão inicial passaram 74 testes de sete arquivos em `tests/` (fastsim-crosscheck, fastsim-discrete-rates, fastsim-events, fastsim-network, fastsim-review, linear-transient e linear-transient-lte, com sufixo `.test.mjs`). Os ensaios adicionais acima são manuais. A suíte selecionada não equivale à validação integral dos aplicativos.

1. Fixar soluções analíticas de RC, RL e RLC, erro de amplitude e fase, balanço de energia e convergência ao reduzir o passo.
2. Cruzar retificadores mono e trifásicos, Buck, Boost, Buck-Boost e inversores PWM com tempo morto usando modelos e condições iniciais equivalentes.
3. Comparar JavaScript e WebAssembly e registrar versões, parâmetros, tolerâncias por grandeza e referências externas independentes.
4. Verificar os dados recebidos pelo EEVL Scripts e separar erro do integrador, erro de amostragem e erro de apresentação.

## Auditoria visual e interativa

Ensaios em Chromium 141.0.7390.0, pt-BR, na revisão indicada acima. Janelas de 1366 × 768 e 390 × 844 pixels CSS. A janela estreita simula o espaço disponível em um celular. Gestos em tela tátil e desempenho em aparelho físico ainda precisam de verificação. As soluções abaixo são propostas para discussão.

### V1 · P0 · Figuras antigas após editar o circuito nos dois aplicativos

No Spice, executar o filtro RC passa-baixas em AC, abrir R1 por duplo clique, trocar 1 kΩ por 10 kΩ e confirmar. O Workspace é limpo, mas a curva anterior permanece sem indicação de que pertence a outra configuração. No FastSim, executar a carga RL com PI e substituir a expressão R de R1 por 10. A figura também permanece. Executar novamente altera as curvas nos dois casos.

**Aceite proposto.** Associar cada figura à revisão simulada. Preservar o histórico com aviso visível de “Resultados desatualizados” quando o modelo mudar. Ao executar novamente, identificar o novo resultado como atual e manter a identificação das figuras antigas. Verificar que mover um rótulo sem alterar o modelo elétrico não invalida a simulação.

### V2 · P0 · Workspace e estado de execução do FastSim

Repetir o ensaio RL de V1. Antes da nova execução, a tabela ainda mostra os dados anteriores e a mensagem de simulação concluída permanece visível.

**Aceite proposto.** Sinalizar a desatualização também no Workspace e na mensagem de estado. Distinguir parâmetros editáveis de resultados da última execução. Testar edição seguida de cancelamento, falha e sucesso. Só o sucesso com o modelo vigente deve restabelecer o estado atual.

### V3 · P1 · Títulos e escalas sobrepostos no FastSim

Executar a carga RL com PI em 1366 × 768. O título “Source voltage” ocupa a faixa vertical de 505 a 524 px e os números do eixo superior ocupam de 510 a 527 px. No Buck com submodelo em 390 × 844, abrir Workspace e observar as colisões entre títulos e escalas dos três gráficos.

**Aceite proposto.** Reservar espaço para títulos, marcas e unidades. Definir altura mínima por gráfico e permitir rolagem vertical quando necessário. Verificar ausência de interseção entre textos após redimensionar o painel e ampliar a figura.

### V4 · P1 · Legibilidade dos esquemas em janela estreita

Em 390 × 844, abrir o Buck com submodelo no FastSim e o divisor com medidores no Spice. O ajuste inicial reduz os rótulos, principalmente no Buck. O filtro RC do Spice também fica pequeno ao passar da janela larga para a estreita. A gravidade varia com a geometria do exemplo.

**Aceite proposto.** Avaliar uma escala inicial que preserve a leitura com deslocamento pelo diagrama e manter um comando para enquadrar tudo. Comparar abertura direta, redimensionamento e retorno ao esquema. Validar em aparelho físico se é possível localizar, selecionar e editar componentes sem perder a referência do circuito.

### V5 · P1 · Variável interna no Workspace do FastSim

Executar a carga RL com PI. A tabela exibe `fsa_0_0` ao lado de `Kpi`. O nome é criado em [runner.js](../../assets/js/fastsim/runner.js) para avaliar argumentos do bloco de script.

**Aceite proposto.** Identificar temporários pela origem e omiti-los da lista de variáveis do usuário. Testar um nome de usuário com o mesmo prefixo para evitar ocultação indevida ou sobrescrita.

### V6 · P1 · Unidade de tempo nas figuras dos exemplos do FastSim

Executar RL com PI e Buck com submodelo. Os gráficos mostram até 0.02 s, com marcas como 0.005 s. O script do exemplo RL define explicitamente `xlabel('t (s)')`. A observação diz respeito a essas figuras e não demonstra falha geral da escala automática.

**Aceite proposto.** Avaliar a apresentação de 0 a 20 ms nos exemplos, com marcas de 5 ms. Manter coerência entre valores, rótulos e cursores, preservar os dados em segundos e respeitar as unidades explícitas de scripts do usuário. Usar ponto decimal.

### V7 · P2 · Rótulo sem tradução no FastSim

Com idioma pt-BR, abrir R1 por duplo clique no exemplo RL. O campo `measure` aparece entre rótulos traduzidos.

**Aceite proposto.** Localizar o rótulo conforme a função do campo e conferir pt-BR, en e es sem alterar a chave gravada no modelo.

### V8 · P2 · Organização das propriedades de R1

Comparar o diálogo de R1 no FastSim (RL com PI) e no Spice (filtro RC). A ordem de valor e topologia varia. A medição aparece como seletor no FastSim e como opções separadas de tensão e corrente no Spice. Parte da diferença pode decorrer das capacidades de cada motor.

**Aceite proposto.** Alinhar ordem, nomenclatura e disposição dos controles equivalentes. Preservar opções específicas de cada domínio e verificar navegação por teclado, Aplicar, OK e cancelamento.

### Fluxos de controle

- O filtro RC gerou 81 pontos em AC. O FastSim executou RL com PI e Buck com submodelo.
- Nos dois editores, foi possível abrir propriedades, inserir um resistor e desfazer a inserção.
- No divisor de 12 V do Spice, alterar R1 de 2 kΩ para 1 kΩ na netlist, mantendo R2 em 1 kΩ, atualizou o esquema. Após nova execução, as leituras passaram de 4 V e 8 V para 6 V e 6 V e de 4 mA para 6 mA.
- A navegação entre painéis foi exercitada em janela estreita. Os 74 testes selecionados passaram novamente. A cópia parcial não continha `scripts/check.mjs`, portanto a suíte integral via `npm test` não foi executada.
