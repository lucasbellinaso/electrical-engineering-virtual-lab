# Partida da simulação EMT em regime permanente

Opção **Partir do regime permanente** da aba de simulação (`simulation.steadyStart`, desligada por padrão). A simulação temporal começa no ponto de operação senoidal do circuito, sem o transitório de energização.
Módulo: `assets/js/fastsim/steady-start.js`.

## O que é calculado

A rede compilada, com as chaves na posição inicial, é linear: `x' = A·x + B·u`. Em fasores, `X = (jωI − A)⁻¹·B·U` dá correntes de indutores e tensões de capacitores em t = 0. Fontes constantes entram por superposição.

| Elemento | Em t = 0 |
| --- | --- |
| Linhas, transformadores, bancos, R, L e C | corrente e tensão do regime |
| Carga de potência constante com ângulo próprio | janela de um ciclo já preenchida com a tensão do regime |
| Máquina de indução | escorregamento que equilibra o torque do eixo, fluxo do rotor e velocidade |
| Máquina síncrona | ângulo do rotor que equilibra o torque do eixo, corrente de campo do circuito de campo (`Vf/Rf`) |
| Rede mecânica | velocidades e torques constantes, com atrito, redutores e cargas |

As cargas e máquinas saem de um Newton sobre o próprio circuito, iniciado no ramo estável do modelo do [fluxo de potência](SEP-MACHINES.md). O desequilíbrio entra por fase.

O ponto é o do circuito EMT desenhado, e coincide com o do fluxo de potência quando os dados coincidem:

- a rede equivalente é sempre a fonte atrás da impedância, mesmo que no fluxo ela seja barra de referência ou PV;
- a potência da máquina vem do torque ligado ao eixo, e a excitação, do circuito de campo. `flowPm` só é usada na síncrona com a velocidade imposta por uma fonte, em que o ângulo ficaria livre;
- `theta0`, `w0`, `i0` e `v0` dos componentes são ignorados.

Uma falta ou manobra com instante marcado age normalmente depois da partida.

## Quando não se aplica

A simulação roda como sem a opção, e o motivo aparece em Avisos:

- fontes de frequências diferentes, ou nenhuma fonte senoidal;
- fonte ou torque comandado por sinal que varia no tempo;
- chave cujo comando muda no ciclo, ou não dá para garantir que fica parado. Uma tensão ou corrente medida entra com os extremos exatos, `média ± amplitude`, e ganho, soma, módulo, comparação e lógica têm regra própria; outro bloco no caminho só serve com entradas constantes;
- máquina síncrona com ondulação na corrente de campo, ou máquina com corrente contínua no estator;
- carga de potência constante com ângulo externo;
- diodo ou tiristor que conduz, IGBT, MOSFET, gerador fotovoltaico;
- elemento não linear que sai do trecho inicial da curva durante o ciclo, como um núcleo que satura;
- máquina CC, eixo com potência acima da máxima, ou carga acima do que a rede entrega (o cálculo não converge).

## Limites

- O comando de chave é conferido com os extremos do regime contínuo. Se a medida fica mais perto do limiar do que o erro do passo, a simulação ainda pode comutar. Exemplo: um RL de 1 µs com passo de 17 µs.
- PLL, filtros e outros blocos de sinal partem dos próprios estados iniciais.
- A síncrona com tensão desequilibrada parte sem as correntes de 2ª e 3ª ordem do rotor, e a velocidade parte do valor médio. Resta um pequeno transitório.
- O regime do cálculo é contínuo. Com o passo `dt`, a simulação assenta a uma distância da ordem de `ω·dt`; no motor de indução, o acoplamento preditivo reduz essa diferença.

## Verificação

`tests/fastsim-steady-start.test.mjs`: o primeiro ciclo é igual ao de vários ciclos depois, com linha π, transformador Δ–Y, cargas em triângulo, estrela e por fase, chaves e máquinas; tensões, escorregamento e ângulo iguais aos do fluxo de potência no mesmo desenho; falta aplicada após a partida igual à mesma falta após um longo assentamento; e cada motivo de recusa.
