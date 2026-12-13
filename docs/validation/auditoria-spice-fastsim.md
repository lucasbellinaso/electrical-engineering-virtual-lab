# Auditoria do EEVL Spice e do FastSim

Rascunho de 12/12/2026 sobre `179607203e0e293e64542c1397fc8a5ac8b10097`. Este registro propõe correções e critérios de aceite. Nenhuma correção foi aplicada. Ver [critérios de validação](../VALIDATION.md), [FastSim](../FAST-SIM.md) e [Spice linear](../LINEAR-SPICE.md).

P0 indica risco de resultado silenciosamente incorreto, P1 indica falha de execução ou contrato a rever e P2 indica inconsistência de apresentação ou configuração. Os casos reproduzidos usam Node 24.24.0. As conclusões sobre a interface identificadas por inspeção precisam de verificação interativa.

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

## Plano de regressão científica

Na revisão inicial passaram 74 testes de sete arquivos em `tests/` (fastsim-crosscheck, fastsim-discrete-rates, fastsim-events, fastsim-network, fastsim-review, linear-transient e linear-transient-lte, com sufixo `.test.mjs`). Os ensaios adicionais acima são manuais. A suíte selecionada não equivale à validação integral dos aplicativos.

1. Fixar soluções analíticas de RC, RL e RLC, erro de amplitude e fase, balanço de energia e convergência ao reduzir o passo.
2. Cruzar retificadores mono e trifásicos, Buck, Boost, Buck-Boost e inversores PWM com tempo morto usando modelos e condições iniciais equivalentes.
3. Comparar JavaScript e WebAssembly e registrar versões, parâmetros, tolerâncias por grandeza e referências externas independentes.
4. Verificar os dados recebidos pelo EEVL Scripts e separar erro do integrador, erro de amostragem e erro de apresentação.

## Auditoria visual e interativa

Etapa posterior. Registrar versão, navegador, dimensões, passos, resultado observado e critério de aceite por fluxo.
