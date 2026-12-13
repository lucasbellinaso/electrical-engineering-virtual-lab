# Replay do inversor e motor em OpenModelica

Compara a planta do exemplo `experiments/fast-sim/examples/inverter-motor.json` com um modelo independente de fluxo em eixos estacionários, com filtro série, motor de indução, inércia e atrito. O FastSim executa o FOC real em malha fechada, a portadora PWM de 10 kHz e o degrau de carga de 15 N·m em 0,6 s. As tensões de linha Vab e Vbc geradas pelo circuito são gravadas e depois impostas à planta do OpenModelica. O ensaio é **replay de planta**, não uma comparação independente da malha fechada ou da lógica do PWM. As quedas e estados das chaves já estão refletidos nas tensões gravadas; perdas e temperaturas não são comparadas.

A rede tem estrela flutuante e usa transformação de Clarke invariante em amplitude. Com `Ls = Lss + Lf`, `D = Ls Lrr − Lm²`, as correntes de estator e rotor são `(Lrr ψs − Lm ψr)/D` e `(Ls ψr − Lm ψs)/D`. As equações são `dψs/dt = vs − (Rs + Rf)is`, `dψr/dt = −Rr ir + p ω J₂ ψr` e `J dω/dt = Te − Tload − Bω`, com `Te = 3p/2 (ψsα isβ − ψsβ isα)`. Iniciais todas nulas; sinais, parâmetros e unidades estão em `Replay.mo`. As tensões de linha são convertidas para `vα = (2 Vab + Vbc)/3` e `vβ = Vbc/√3`.

Requisitos: Node.js, Python 3, OpenModelica e compilador C. A partir da raiz do repositório:

```sh
scripts/validation/fastsim-omc/run.sh
```

Se o OpenModelica estiver em outro caminho, indique `OMC=/caminho/omc` e configure as variáveis da instalação normalmente. O script usa diretório temporário, excluído ao terminar. Executa FastSim com passo elétrico 2 µs, mecânico 10 µs, térmico 1 ms, amostragem em cada passo e sem mudar as demais opções do exemplo; a configuração original usa passo elétrico 1 µs. O OpenModelica usa DASSL, tolerância `1e-9`, passo máximo 2 µs e saída em 2 µs. A entrada CSV do OpenModelica interpola linearmente amostras, portanto não reproduz exatamente os patamares e as transições PWM entre amostras. A comparação inclui todas as amostras de cada janela, não apenas médias por período. A corrente é de fase em A, torque em N·m e velocidade em rad/s. `compare.py` requer grades coincidentes.

Resultado observado em Linux, Node v24.24.0 e OpenModelica `v1.28.0-dev.beta.1.19+ge970447.cmake`:

| Janela (s) | Grandeza | RMS da diferença | Diferença máxima |
|---|---|---:|---:|
| 0–1 | ia / ib / ic | 0,0626 / 0,0707 / 0,0624 | 0,311 / 0,618 / 0,323 |
| 0–1 | torque | 0,205 | 1,477 |
| 0–1 | velocidade | 0,0993 | 0,326 |
| 0,55–0,65 | ia / ib / ic | 0,0460 / 0,0648 / 0,0534 | 0,166 / 0,185 / 0,166 |
| 0,55–0,65 | torque | 0,191 | 0,534 |
| 0,55–0,65 | velocidade | 0,0831 | 0,183 |
| 0,8–1 | ia / ib / ic | 0,0635 / 0,0684 / 0,0604 | 0,207 / 0,266 / 0,223 |
| 0,8–1 | torque | 0,212 | 0,593 |
| 0,8–1 | velocidade | 0,0886 | 0,207 |

Na amostra final, FastSim / referência: 104,734 / 104,700 rad/s, 15,892 / 15,840 N·m e ia 6,752 / 6,773 A. Repetir apenas o solver DASSL com passo máximo 1 µs, mantendo o mesmo replay 2 µs, alterou a referência em RMS até 0,000027 A, 0,000075 N·m e 0,000040 rad/s. Isso verifica sensibilidade do solver para esta entrada, não convergência do FastSim ou das tensões PWM. As diferenças remanescentes incluem interpolação do replay, discretização/acoplamento do FastSim e aproximações da rede. Não há validação de parâmetros físicos reais, nem critério de aceitação pré-estabelecido.
