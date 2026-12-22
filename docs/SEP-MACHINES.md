# Máquinas no fluxo de potência e no curto-circuito da Região SEP

Motor ou gerador de indução (`induction_motor`), síncrona de ímãs (`pmsm`) e síncrona de campo externo (`wfsm`). Os parâmetros elétricos são os da [simulação temporal](FAST-SIM.md), na frequência nominal
da região. Módulo: `assets/js/fastsim/sep-machine.js`.

## O que se informa

O fluxo não lê o circuito mecânico nem o de campo. Dois campos das propriedades dão o ponto de operação:

| Campo | Significado |
| --- | --- |
| Potência no eixo no fluxo (`flowPm`, W) | entregue à carga do eixo, já fora o atrito B; negativa = gerador; padrão 0 (em vazio) |
| Corrente de campo no fluxo (`flowIf`, A) | só no campo externo; em regime, Vf/Rf |

## Fluxo de potência

- **Indução:** Z = Rs + jωLs + [Rc ∥ jωLm ∥ (Rr/s + jωLr)]. O escorregamento s é o do ramo estável em que a potência no eixo é a pedida.
- **Síncrona:** V = E + Rs·I + jωLq·Iq + jωLd·Id, com E = ω(λ + Maf·If)/√2 e Rc depois de Rs. O ângulo de carga é o da tensão em relação à fem, positivo como motor.
- **Tensão:** a síncrona tem excitação fixa, sem regulador: a tensão da barra e a potência reativa são resultado, não uma barra PV. Para tensão controlada, use a rede equivalente como PV.
- **Potência além da máxima** na tensão encontrada: erro `flow-machine-overload`, sem valores.
- **ABC e 012:** a sequência positiva segue o modelo acima. A negativa é uma admitância: escorregamento 2 − s na indução, e reatância (X'd + Xq)/2 na síncrona. Na indução, a potência no eixo soma as duas sequências: a negativa freia o rotor, então o desequilíbrio aumenta o escorregamento e reduz a potência máxima. Na síncrona, a perda da sequência negativa no rotor é desprezada. Não há sequência zero, porque a estrela é isolada.
- Vale no Newton e na varredura, que dão o mesmo resultado.

Na tabela, o nome da máquina traz o escorregamento ou o ângulo de carga. O balanço de potência tem uma linha própria para as máquinas.

## Curto-circuito

A máquina vira E' = V − Z'·I da pré-falta atrás de Z' = Rs + jX', igual nos níveis por barra e nas faltas desenhadas.

| Máquina | X' | Sequência negativa |
| --- | --- | --- |
| Indução | ω(Ls + Lm·Lr/(Lm + Lr)) | impedância com escorregamento 2 − s |
| Campo externo | ω(Ld − 1,5·Maf²/Lf) | Rs + j(X' + ωLq)/2 |
| Ímãs | ωLd, o enlace do ímã é constante | Rs + j(X' + ωLq)/2 |

O resultado é a componente alternada inicial. O decaimento do fluxo do rotor (rápido na indução), a componente contínua e a variação de velocidade não entram.

## Limites

- Nenhum enrolamento amortecedor: não há período subtransitório.
- Na falta, a saliência transitória (Xq diferente de X') não é representada: é o modelo clássico. Nos casos conferidos, com Xq/X' de 1,75 a 2,1, a diferença nas fases em falta foi de até 5 % e nas sãs foi maior.
- Rc não entra na impedância transitória, mas a corrente pré-falta é a do fluxo.
- Sem saturação e sem limites de corrente ou de potência reativa.
- Uma ilha alimentada só por máquinas fica sem referência de tensão.
- A máquina CC não tem modelo no fluxo.

## Verificação

`tests/sep-flow-machines.test.mjs`: solução contra as equações, com e sem desequilíbrio; motor com tensão desequilibrada e torque imposto contra o EMT; Newton igual à varredura e ABC igual à sequência positiva; e o mesmo desenho em EMT, com a rede de 380 V e velocidade imposta: pré-falta com erro
abaixo de 0,2 % e correntes de falta sem saliência transitória (ímãs em regime, abaixo de 0,3 %; indução e campo externo, componente inicial ajustada, abaixo de 2,5 %).
