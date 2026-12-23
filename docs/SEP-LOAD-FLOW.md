# Fluxo de potência CA (sequência positiva)

Estado: motor experimental puro, independente do Canvas. Base numérica: [SEP-PHASOR.md](SEP-PHASOR.md).
`solveLoadFlow(network, options)` em `assets/js/power-systems/load-flow.js` usa a mesma Ybus e
mesmas convenções RMS trifásicas em pu. O FastSim o usa a partir da Região SEP desenhada: [SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md).

## Contrato
A rede mantém os ramos π, taps e shunts do núcleo. Acrescentar a cada barra:
- `type:'slack', voltage:{re,im}` (não nulo; uma única slack por ilha, ou ao menos uma com a opção `multipleReferences`);
- `type:'pq', p, q, initial?` (injeção líquida positiva = geração; carga negativa);
- `type:'pv', p, vm, qMin?, qMax?, initial?` (vm > 0; limites de injeção líquida de Q, não de um gerador individual).
  Sem limite informado não se impõe limite. Inicial padrão 1∠θslack para PQ, vm∠θslack para PV, com θslack da respectiva ilha.
  O fasor complexo `initial`, quando fornecido, é usado sem rotação ou normalização, inclusive em PV.
  O chute padrão não considera defasagens nominais de transformadores.
- PQ pode ter `zip:{p:[z,i,p],q:[z,i,p]}`, frações não negativas cuja soma é 1 em cada vetor.
  A injeção nominal é multiplicada por z·|V|²+i·|V|+p em V-base. Assim, Z, I e P são casos particulares.
- Qualquer barra pode ter `loads:[{id?, p, q, zip?, v0?}]`: cargas próprias, positivas quando absorvem, somadas à injeção da barra. `v0` (pu, padrão 1) é a tensão de referência do ZIP.
  Numa barra PV os limites de Q são da fonte e não contam as cargas. O resultado traz `loads:[{id, bus, power}]`.

Opções: `method` 'newton-raphson', 'gauss-seidel' ou 'sweep' ([rede radial](SEP-RADIAL-SWEEP.md), sem PV); `tolerance` (1e-9),
`maxIter` por etapa de limites (50 Newton, 1000 GS), `lineSearch` (true para Newton),
`accel` (1; 0 < accel < 2, só GS), `multipleReferences` (false; aceita várias slack na mesma ilha, e o chute inicial usa o ângulo da primeira). O residual máximo é mistura de erros P/Q em pu e
erro |V|² em pu²; a unidade do erro da restrição PV é explicitamente diferente.
Retorno `{converged, reason, method, passes, limits, residual, buses, branches, warnings}`.
A solução candidata pode ser retornada mesmo sem convergência, e **não** deve inicializar a dinâmica nesse caso.
`passes` guarda histórico por solução, `limits` as conversões PV→PQ. Barras retornam
tipos original e efetivo, tensão, injeção e potência. Ramos retornam correntes e potências nos terminais.
Entradas inválidas e ilhas sem exatamente uma slack são erros. Em soluções convergentes,
`warnings` lista `{code:'LOW_VOLTAGE', id, vm, threshold:0.8}` para cada barra com |V| < 0,8 pu.
É um diagnóstico heurístico de baixa tensão, não um critério de rejeição, de estabilidade ou de unicidade.
Um chute alinhado à referência evita a dependência indevida da rotação global, mas não garante convergência para o ramo de alta tensão em toda rede.

## Equações
I=YV e S=V·conj(I). Para V=r+jt e I=a+jb, P=ra+tb e Q=ta-rb.
Em cada barra livre, o Newton em coordenadas retangulares impõe P-Pesp=0 e Q-Qesp=0 (PQ)
ou r²+t²-vm²=0 (PV). O Jacobiano analítico diferencia essas expressões com
dI/dr_j=Yij, dI/dt_j=jYij. Para ZIP diferencia também a injeção dependente de |V|.
O Newton usa `core/solvers.js:fsolve` e a busca linear opcional.
Gauss-Seidel usa V_i=(conj(S_i/V_i)-Σ_{j≠i}Yij V_j)/Yii, com as tensões mais recentes;
em PV calcula Q a partir da rede e normaliza o módulo após a relaxação.
O Q de PV é verificado ao convergir: se viola um limite, fixa Q e muda a barra para PQ,
resolvendo novamente. A estratégia é monotônica, não restaura automaticamente uma barra
e rejeita uma solução final cuja tensão contradiga um limite ativo. Não é um algoritmo geral de
complementaridade nem continuação de fluxo. Não há despacho de várias fontes por barra.
A rede é densa; medir alternativas esparsas antes de alterar o método.

A [dinâmica RMS clássica](SEP-RMS.md) usa este fluxo para inicializar a rede.

## Testes
`node --test tests/sep-phasor.test.mjs tests/sep-load-flow.test.mjs`: soluções analíticas de duas e três barras,
PQ, PV, limites superior/inferior, ZIP, balanço de potência, ilhas e não convergência; invariância angular de Newton e GS,
rotações independentes de ilhas, chutes explícitos e diagnóstico de solução de baixa tensão.
Tolerância de verificação 1e-8 pu; critério de resíduos padrão 1e-9.
Caso de 9 barras do MATPOWER 6.0 conferido contra solução polar independente do SciPy; veja [SEP-REGION-ADAPTER.md](SEP-REGION-ADAPTER.md). Comparação contra o programa MATPOWER e escala maior ainda pendentes.
