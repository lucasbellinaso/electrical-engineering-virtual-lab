# Máquina de indução: comparação com circuito equivalente

Ensaio exploratório do item F1 da auditoria #316. Compara a máquina isolada do FastSim com o circuito equivalente fasorial por fase, calculado por álgebra complexa independente do algoritmo temporal do motor. A comparação adicional com OpenModelica é descrita abaixo; não há comparação com uma máquina física.

## Modelo e procedimento

Alimentação trifásica equilibrada de 380 V RMS entre linhas, 50 Hz, velocidade imposta e escorregamentos positivos de 1%, 3% e 5%. Rs = 1,405 Ω, Rr = 1,395 Ω, Ls = Lr = 0,005839 H (dispersões), Lm = 0,1722 H, dois pares de polos. Sem filtro, saturação ou perdas no ferro; fluxos iniciais nulos. A referência usa Zs = Rs + jωLs, Zm = jωLm, Zr = Rr/s + jωLr, com Zm e Zr em paralelo. Torque eletromagnético = 3 |Ir|² (Rr/s)/(ω/p), com fasores RMS.

Executar na raiz do repositório:

```sh
node scripts/validation/fastsim-induction/validate.mjs
```

Simulam-se 2 s com passos de 10 e 5 µs. A corrente RMS trifásica e o torque médio são calculados na janela de 1,8 a 2 s; cada ciclo tem 20 ms. As fontes são avaliadas no início do passo, o estado é avançado pelo stepper e o torque é calculado antes de avançar o fluxo do rotor. O ensaio usa diretamente os módulos de rede e máquina, não o exemplo completo nem o motor de execução e interface. Em caso de diferenças, verificar o alinhamento temporal dos sinais e o transitório antes de atribuir a causa.

## Resultados observados

Revisão da main `a3f7b8d358472719c0b776668ded3fe5c2724fe4`, Node 24, Linux. Erros assinados: (FastSim − referência)/referência.

| Escorregamento | Passo (µs) | I referência (A RMS) | I FastSim (A RMS) | Erro I (%) | Torque referência (N·m) | Torque FastSim (N·m) | Erro torque (%) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1% | 10 | 4,183860 | 4,183861 | +0,000022 | 6,042331 | 6,065995 | +0,39165 |
| 1% | 5 | 4,183860 | 4,183859 | −0,000008 | 6,042331 | 6,054163 | +0,19583 |
| 3% | 10 | 5,948001 | 5,948003 | +0,000022 | 17,379964 | 17,402640 | +0,13047 |
| 3% | 5 | 5,948001 | 5,948001 | −0,000008 | 17,379964 | 17,391302 | +0,06524 |
| 5% | 10 | 8,325360 | 8,325362 | +0,000022 | 27,666179 | 27,687825 | +0,07824 |
| 5% | 5 | 8,325360 | 8,325359 | −0,000009 | 27,666179 | 27,677002 | +0,03912 |

O erro de torque aproximadamente cai pela metade com o passo nestes pontos; não identifica por si só sua causa. O valor a 3% é coerente com o piloto anterior de OpenModelica documentado na #316. Não foram fixados critérios de aceite antes deste ensaio: os números são informativos e não caracterizam aprovação geral. Formas de onda durante transitórios, acionamento com inversor e investigação da defasagem temporal permanecem fora deste ensaio.

## Comparação com OpenModelica

OpenModelica v1.28.0-dev.beta.1.20+g920d726.cmake, Debian 13, GCC. O modelo independente integra os fluxos αβ do estator e rotor em velocidade imposta, a partir de fluxos nulos, com os mesmos parâmetros e alimentação; integra torque e corrente quadrática na janela de 1,8 a 2 s. Simulação de 2 s, tolerância 1e-10, 20000 intervalos de saída; o solver usa passos internos adaptativos. RMS é calculado pela soma dos quadrados de αβ dividida por dois. Não é modelo da biblioteca padrão Modelica: as equações foram construídas separadamente, com as mesmas hipóteses da máquina do FastSim.

| Escorregamento | OpenModelica I RMS (A) | OpenModelica torque médio (N·m) | FastSim I RMS (A), 10 µs | FastSim torque médio (N·m), 10 µs |
|---:|---:|---:|---:|---:|
| 1% | 4,183860 | 6,042330 | 4,183861 | 6,065995 |
| 3% | 5,948002 | 17,379963 | 5,948003 | 17,402640 |
| 5% | 8,325360 | 27,666179 | 8,325362 | 27,687825 |

Reproduzir com `omc`, GCC, G++ e Make disponíveis:

```sh
python3 scripts/validation/fastsim-induction/validate-openmodelica.py
```

O programa cria os arquivos de modelo, compilação e CSV em um diretório temporário e imprime as métricas. Não há dependência de OpenModelica para executar o ensaio fasorial. Esta comparação cobre médias em regime, não valida ponto a ponto o transitório, inversor ou controle. Nenhum limite foi estabelecido previamente; os resultados são exploratórios.
