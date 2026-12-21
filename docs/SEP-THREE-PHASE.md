# Rede trifásica ABC e 012 — solução linear estacionária e faltas

Motor puro de SEP em `assets/js/power-systems/three-phase.js`. Este é o primeiro suporte
numérico desequilibrado; não integra ainda o FastSim, a EVLM, o fluxo PQ/PV desequilibrado
ou a integração dinâmica RMS trifásica.

## Convenções
Fasores RMS em pu (tensão de fase normalizada por Vlinha,b/√3, corrente pela base trifásica).
Ordem ABC é a,b,c; ordem 012 é zero, positiva, negativa. Para a=exp(j2π/3),
A=[[1,1,1],[1,a²,a],[1,a,a²]], Xabc=A X012, X012=Aᴴ Xabc/3.
`transformPhasor(v,from,to)` transforma vetores de três complexos;
`transformPhaseMatrix(M,from,to)` transformações de similaridade completas, preservando
acoplamentos fora da diagonal. Não separar redes de sequência na presença deles.
`threePhasePower(v,i,representation)` calcula potência total na base trifásica:
Sabc=Σ Vfase Ifase*/3; S012=Σ Vseq Iseq*. A potência é invariante.

## Rede
`solveThreePhaseNetwork({buses,branches,representation='abc'}, {voltages,injections,solverOptions})`:
barras com `id,shunt?` e ramos com `id,from,to,z,yShunt?,tap?,enabled?`.
Cada matriz é 3×3 de complexos {re,im}, z inversível, yShunt transversal total (metade
em cada terminal). tap padrão identidade, matriz inversível T no lado from. Tensões fixas e
injeções especificadas por Map de vetor de três fasores no referencial escolhido. Todos os dados
devem estar na mesma representação. Exigir uma referência de tensão por ilha, sem desenergização automática.
A representação 012 resolve acoplamentos diretamente, não três sistemas independentes.

O stamp generaliza o núcleo escalar: y=Z^-1, h=Ysh/2, U=T^-1,
Yff=Uᴴ(y+h)U, Yft=-Uᴴy, Ytf=-yU, Ytt=y+h. `threePhaseBranchStamp` expõe a estampa.
Isso conserva potência no tap ideal; um tap de sequência diagonal pode representar defasagens
opostas na positiva e negativa quando o modelo elétrico assim exigir. Não equivale a um
grupo vetorial completo Δ/Y: ligação de enrolamentos, neutros e caminho real de sequência zero
ainda precisam de modelos específicos. Matrizes singulares são rejeitadas, não regularizadas.
Retorno: representação, tensões, injeções, potência e contribuição de referência por barra,
correntes e potências nos terminais e perdas de ramos ativos, resíduo máximo KCL em pu.
A eliminação de tensões fixas e busca de ilhas foram extraídas para `nodal-linear.js` e também
usadas pelo núcleo escalar. Solver denso compartilhado, sem prometer escala de rede grande.

## Faltas
`faultShunt({phases,z,groundZ=null})` monta matriz de admitância ABC de uma falta:
cada fase selecionada (índices 0,1,2) liga a um nó comum via impedância finita não nula z;
groundZ=null deixa o nó flutuante, zero liga idealmente à referência, outro complexo
liga por impedância finita. Eliminação de Kron: Yij=y δij-y²/(n·y+yg),
onde y=1/z, yg=1/groundZ (0 se flutuante); se aterramento ideal a correção é zero.
LG: uma fase e aterramento. LL: duas fases e junção flutuante (impedância total 2z).
LLG: duas fases e conexão comum à terra. Trifásica: três fases e referência ou junção flutuante.
Converter a matriz obtida para 012 antes de usá-la numa rede 012.
Faltas ideais de impedância zero nos condutores, terra/neutro explícitos como condutor separado,
modelos de arco e grandezas instantâneas não implementados.

## Testes
`node --test tests/sep-*.test.mjs`: transformação inversa e potência, equivalência equilibrada
com solver escalar, divisor analítico em falta LG, carimbo LL/LLG e trifásica,
rede assimétrica com acoplamento e tap complexo ABC/012, resíduos e ilhas.
Tolerância típica 1e-10 pu nos casos trifásicos. A CIs e a comparação independente em casos
maiores, bem como transformadores Δ/Y e falta ideal, são etapas futuras.
