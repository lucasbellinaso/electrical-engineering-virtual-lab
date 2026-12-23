# Máquinas no fluxo de potência e no curto-circuito da Região SEP

Motor ou gerador de indução (`induction_motor`), síncrona de ímãs (`pmsm`) e síncrona de campo externo (`wfsm`). Os parâmetros elétricos são os da [simulação temporal](FAST-SIM.md), na frequência nominal
da região. Módulo: `assets/js/fastsim/sep-machine.js`.

## O que se informa

O fluxo não lê o circuito mecânico nem o de campo. Estes campos das propriedades dão o ponto de operação:

| Campo | Significado |
| --- | --- |
| Potência no eixo no fluxo (`flowPm`, W) | entregue à carga do eixo, já fora o atrito B; negativa = gerador; padrão 0 (em vazio) |
| Excitação no fluxo (`flowExc`) | só no campo externo: `field`, corrente de campo dada (padrão), ou `voltage`, controla a tensão da barra |
| Corrente de campo no fluxo (`flowIf`, A) | com `field`; em regime, Vf/Rf |
| Tensão de linha da barra no fluxo (`flowV`, V eficaz) | com `voltage`: a tensão mantida nos terminais |
| Menor e maior potência reativa entregue (`flowQmin`, `flowQmax`, var) | com `voltage`; vazio = sem limite |

## Fluxo de potência

- **Indução:** Z = Rs + jωLs + [Rc ∥ jωLm ∥ (Rr/s + jωLr)]. O escorregamento s é o do ramo estável em que a potência no eixo é a pedida.
- **Síncrona:** V = E + Rs·I + jωLq·Iq + jωLd·Id, com E = ω(λ + Maf·If)/√2 e Rc depois de Rs. O ângulo de carga é o da tensão em relação à fem, positivo como motor.
- **Tensão:** com a corrente de campo dada, a tensão da barra e a potência reativa são resultado. Para a máquina manter a tensão, use a excitação `voltage` (seção abaixo).
- **Potência além da máxima** na tensão encontrada: erro `flow-machine-overload`, sem valores.
- **ABC e 012:** a sequência positiva segue o modelo acima. A negativa é uma admitância: escorregamento 2 − s na indução, e reatância (X'd + Xq)/2 na síncrona. Na indução, a potência no eixo soma as duas sequências: a negativa freia o rotor, então o desequilíbrio aumenta o escorregamento e reduz a potência máxima. Na síncrona, a perda da sequência negativa no rotor é desprezada. Não há sequência zero, porque a estrela é isolada.
- Vale no Newton e na varredura, que dão o mesmo resultado.

Na tabela, o nome da máquina traz o escorregamento ou o ângulo de carga. O balanço de potência tem uma linha própria para as máquinas.

## Controle de tensão

Com `flowExc` = `voltage`, o cálculo acha a corrente de campo que mantém `flowV` na barra da máquina, com a potência no eixo dada: é uma barra PV em que a máquina continua modelada por inteiro. Módulo: `assets/js/fastsim/sep-voltage-control.js`.

- A corrente de campo sai de um Newton por fora do fluxo, que resolve a mesma rede a cada passo. Por isso vale em sequência positiva, ABC e 012, no Newton e na varredura. Com desequilíbrio, a tensão mantida é a de sequência positiva.
- **Limites:** ao passar de `flowQmin` ou `flowQmax`, a máquina mantém o limite e a tensão deixa de ser a pedida, com aviso; ela volta a controlar a tensão se esta passar para o outro lado do valor pedido. O campo não fica negativo: com campo nulo e tensão ainda alta, há aviso. Os limites continuam valendo nesse ponto: `flowQmin` pode exigir campo, e um `flowQmax` que nem sem campo se cumpre é erro.
- **Mesma barra:** duas máquinas dividem por igual a potência reativa; tensões pedidas diferentes são erro, assim como controlar uma barra que uma fonte já fixa.
- **Resultado:** a tabela mostra a corrente de campo ao lado do ângulo de carga. Para repetir o ponto na simulação temporal, alimente o campo com If·Rf.
- O curto-circuito parte dessa excitação. O regulador não age durante a falta.

A máquina síncrona inserida numa região unifilar é a de campo externo, de 13,8 kV e 5 MVA, com 3 MW entregues e controle de tensão.

## Curto-circuito

A máquina vira E' = V − Z'·I da pré-falta atrás de Z' = Rs + jX', igual nos níveis por barra e nas faltas desenhadas.

| Máquina | X' | Sequência negativa |
| --- | --- | --- |
| Indução | ω(Ls + Lm·Lr/(Lm + Lr)) | impedância com escorregamento 2 − s |
| Campo externo | ω(Ld − 1,5·Maf²/Lf) | Rs + j(X' + ωLq)/2 |
| Ímãs | ωLd, o enlace do ímã é constante | Rs + j(X' + ωLq)/2 |

O resultado é a componente alternada inicial. O decaimento do fluxo do rotor (rápido na indução), a componente contínua e a variação de velocidade não entram.

**Saliência transitória.** Quando Xq é diferente de X', a falta desenhada usa V = E' + R·I + j·Xq·Iq + j·X'·Id, com o eixo do rotor na posição pré-falta. A corrente de sequência negativa induz ainda uma componente de 3ª ordem, que reage sobre a fundamental; ela é resolvida na mesma rede com falta, a 3ω (`salientFault`, `sep-short-circuit.js`). Os resultados mostram só a fundamental.
Os níveis por barra seguem o modelo clássico, só com X', como nas tabelas de curto-circuito usuais; por isso podem diferir um pouco da falta desenhada.

## Limites

- Nenhum enrolamento amortecedor: não há período subtransitório.
- Rc não entra na impedância transitória, mas a corrente pré-falta é a do fluxo.
- Sem saturação e sem limite de corrente de campo ou de armadura.
- Uma ilha alimentada só por máquinas fica sem referência de tensão.
- A máquina CC não tem modelo no fluxo.

## Verificação

`tests/sep-flow-machines.test.mjs`: solução contra as equações, com e sem desequilíbrio; motor com tensão desequilibrada e torque imposto contra o EMT; Newton igual à varredura e ABC igual à sequência positiva; e o mesmo desenho em EMT, com a rede de 380 V e velocidade imposta: pré-falta com erro
abaixo de 0,2 % e correntes de falta, com e sem saliência transitória (ímãs em regime, abaixo de 0,3 %, ou 0,4 % com cargas RL e capacitor na barra; indução e campo externo, componente inicial ajustada, abaixo de 2,5 %, em relação à maior corrente de fase).

`tests/sep-voltage-control.test.mjs`: controle de tensão contra a barra PV da rede equivalente, entre representações e métodos, nos limites, com duas máquinas em barras diferentes e na mesma, e contra o EMT com a corrente de campo achada.
