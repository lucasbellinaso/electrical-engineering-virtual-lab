# Núcleo fasorial SEP — sequência positiva (etapa inicial)

Implementação experimental e independente da interface em `assets/js/power-systems/`.
É a fundação numérica da futura Região SEP do FastSim, não um modo já disponível no Canvas ou no compilador.
As convenções de linguagem estão em [FASORIAL.md](evlm/FASORIAL.md).

## Unidades e bases

Sistema trifásico equilibrado: potência-base total S (VA), tensão-base de linha RMS V (V),
Zb = V²/S, Ib = S/(√3 V), Yb = 1/Zb, Vfase,b = V/√3.
A representação canônica do solver é pu; os fasores de tensão são fase-neutro normalizados por Vfase,b.
S = V I* em pu representa a potência trifásica na base S. Todos os ângulos são em radianos.
Não confundir com os fasores de pico do laboratório de análise nodal AC.

- `threePhaseBase(S,V)` → `{S,V,I,Z,Y,Vphase}`, números finitos positivos.
- `impedanceBaseFactor({S,V},{S,V})` → fator multiplicativo Zb antiga/Zb nova,
  na mesma face física do transformador; multiplicar R e X por esse fator.
- `voltageBases(zones,links,anchors,{tolerance=1e-9})` → Map (identificador → V RMS de linha).
  Cada link `{from,to,ratio}` impõe Vto = ratio·Vfrom. Cada âncora `{zone,V}` fixa a base.
  Propagação nas duas direções, com detecção de conflitos relativos em malhas e zonas sem âncora.
  Os identificadores de zona vêm da topologia nominal de um futuro adaptador; este módulo não descobre
  zonas em desenhos nem reinterpreta bases manuais fora da relação nominal.

## Rede e método

`buildYbus({buses,branches})` monta Ybus densa complexa (ordem do array de barras) e estampas de ramos.
Barra: `{id,shunt?}`; ramo: `{id,from,to,z,yShunt?,tap?,enabled?}`.
Valores complexos são objetos {re,im}; z é a impedância série não nula em pu; yShunt é a admitância
transversal total do π, dividida igualmente nos dois lados; tap a é complexo, não nulo, no lado from.
O tap padrão é 1 e o shunt padrão é zero. Um ramo desligado é retirado por inteiro. O tap deve incluir
qualquer relação residual de bases, além do módulo e da defasagem física, calculados pelo adaptador.

Para y = 1/z e h = yShunt/2, os termos da estampa são:
- Yff = (y+h)/|a|²
- Yft = -y/a*
- Ytf = -y/a
- Ytt = y+h

`branchAdmittance({z,yShunt?,tap?})` devolve estes quatro coeficientes.
Correntes de ramo entram no ramo pelos respectivos terminais; injeção de barra entra na rede.
A solução `solvePhasorNetwork(network,{voltages,injections,solverOptions})` recebe dois Maps
indexados pelo id da barra (injections é opcional). Se K são as barras de tensão fixa e U as demais,
resolve Yuu Vu = Iu - Yuk Vk usando `core/cmatrix.js: csolve`. Uma ilha sem referência de tensão é erro,
assim como matriz singular; não há desenergização automática. O resultado contém barras com
tensão, injeção líquida, potência líquida e contribuição das fontes de tensão fixa (ou null);
ramos ativos com correntes, potências nos terminais e perda complexa; e o máximo resíduo
absoluto da KCL em pu nas barras livres. As injeções nas barras fixas são subtraídas da contribuição
calculada para a fonte de tensão fixa. Não se modificam entradas.

Para o fluxo não linear PQ/PV/slack que consome este núcleo, ver [SEP-LOAD-FLOW.md](SEP-LOAD-FLOW.md).

## Evidências e limites

`node --test tests/sep-phasor.test.mjs`: casos analíticos de bases, malhas inconsistentes,
π e ramos paralelos, circuito de duas barras com injeção de corrente, balanço de potência,
tap complexo sem carga, carga de admitância, referências e ilhamento. Tolerância típica 1e-12 pu
nos casos pequenos e 1e-9 V nas bases. Não é validação de escala industrial.
A solução é densa O(n³); futura implementação esparsa deve comparar precisão, resíduos e
desempenho antes de escolher despacho. Não há barras PQ/PV, limites Q, Newton de fluxo de potência,
dinâmica RMS, ABC/012, faltas, adaptador EVLM, integração no FastSim nem ferramenta AI Connection.
A futura chamada `simulate` deverá reutilizar este núcleo em vez de expor um segundo solver.
