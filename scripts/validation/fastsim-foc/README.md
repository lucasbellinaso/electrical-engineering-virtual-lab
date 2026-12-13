# Referência independente para FOC em malha fechada

Este ensaio reproduz os parâmetros e a lógica de controle do exemplo `experiments/fast-sim/examples/inverter-motor.json` por equações implementadas separadamente em Scilab. Não lê tensões, correntes ou trajetória do FastSim. Não é o Xcos: a referência usa Scilab CLI, integrador RK4 próprio e uma implementação independente do controlador e inversor. O FastSim executa o próprio exemplo com `runModel`.

Em ambas as simulações: barramento 600 V, motor de indução de dois pares de polos, `Rs=1,405 Ω`, `Rr=1,395 Ω`, `Lm=0,1722 H`, dispersões de `0,005839 H`, filtro por fase `Lf=1 mH, Rf=0,01 Ω`, inércia `0,0131 kg·m²`, atrito `0,003 N·m·s/rad`. A referência de velocidade rampa de zero a 1000 rpm entre 0,05 e 0,25 s; carga de 15 N·m aplicada em 0,6 s. Inicialização em repouso e fluxos nulos. A simulação dura 1 s.

O Scilab calcula a cada 100 µs os PIs de velocidade e corrente, limitação de corrente e tensão, anti-windup, fluxo estimado, escorregamento e Park inversa com injeção min-max. A portadora triangular de 10 kHz tem pico no início do período; a comparação é `modulante > portadora` e o tempo morto é 1 µs. No tempo morto ambas as chaves estão abertas e a fase é presa ao barramento pelo diodo selecionado pelo sinal da corrente. A tensão de fase ideal é convertida a αβ sem componente zero. As equações da planta são as de `scripts/validation/fastsim-omc/Replay.mo`, mas aqui as tensões são geradas pelo inversor independente:

- `i_s = (Lrr ψ_s − Lm ψ_r)/D`, `i_r = (Lst ψ_r − Lm ψ_s)/D`, `D = Lst Lrr − Lm²`, em cada eixo αβ, com `Lst=Lss+Lf`;
- `dψ_s/dt = v_s − (Rs+Rf)i_s`; `dψ_rα/dt = −Rr i_rα − p ω ψ_rβ`, `dψ_rβ/dt = −Rr i_rβ + p ω ψ_rα`;
- `T = 1,5 p (ψ_sα i_sβ − ψ_sβ i_sα)` e `J dω/dt = T − Tload − Bω`.

No Scilab o estado contínuo usa RK4 com tensão constante em cada subpasso; o PWM é calculado no ponto médio e as bordas e o tempo morto são quantizados na grade do subpasso. O inversor é ideal, sem quedas nem perdas térmicas. O FastSim inclui chaves e diodos do exemplo, resolve a rede elétrica com seus próprios passos e eventos e usa acoplamento físico preditivo. Essas diferenças, a quantização de bordas e o método mecânico impedem atribuir toda divergência a um único motor. Não se validam perdas, temperaturas, modelo de dispositivo ou uma máquina real.

Reprodução, a partir da raiz do repositório (Scilab 2027.0.0 CLI e Node 24.24.0 usados na medição):

```sh
node scripts/validation/fastsim-foc/fastsim.mjs /tmp/eevl-foc-fast.csv
FOC_OUTPUT=/tmp/eevl-foc-ref.csv /caminho/scilab/bin/scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
node scripts/validation/fastsim-foc/compare.mjs /tmp/eevl-foc-fast.csv /tmp/eevl-foc-ref.csv
FOC_STEP=0.0000005 FOC_OUTPUT=/tmp/eevl-foc-ref05.csv /caminho/scilab/bin/scilab-cli -nb -f scripts/validation/fastsim-foc/reference.sce
node scripts/validation/fastsim-foc/compare.mjs /tmp/eevl-foc-ref.csv /tmp/eevl-foc-ref05.csv
rm /tmp/eevl-foc-fast.csv /tmp/eevl-foc-ref.csv /tmp/eevl-foc-ref05.csv
```

FastSim: `dt=10 µs`, amostras a cada 100 µs, `mechDecimation=1`, `thermalDecimation=100`, `physicalCoupling=predictive`, `switchingEvents=true`, `autoEventQuant=false`, `eventQuant=1/256`; foram registrados 120000 eventos e 10001 chamadas do controle. A referência Scilab usa por padrão `h=1 µs`. Comparação ponto a ponto em 10001 instantes; erros são FastSim menos Scilab, RMS das três fases agrega igualmente as fases e instantes:

| Intervalo (s) | Velocidade máx. (rad/s) | Velocidade RMS (rad/s) | Corrente trifásica máx. (A) | Corrente trifásica RMS (A) |
|---|---:|---:|---:|---:|
| 0–1 | 0,04252 | 0,00961 | 0,16489 | 0,04617 |
| 0–0,25 | 0,04252 | 0,01246 | 0,16489 | 0,04475 |
| 0,4–0,6 | 0,02339 | 0,00934 | 0,16013 | 0,05098 |
| 0,8–1 | 0,01907 | 0,00703 | 0,15683 | 0,04332 |

No instante final, velocidade FastSim 104,72978 rad/s e Scilab 104,73608 rad/s. As janelas incluem os dois extremos. Trata-se de comparação de uma condição e um conjunto específico de parâmetros; não é certificação geral do FOC nem substitui estudo de convergência e validação experimental.

A redução do subpasso da referência de 1 µs para 0,5 µs muda a própria trajetória: diferença máxima/RMS de velocidade 0,03622/0,00825 rad/s e de corrente trifásica 0,19148/0,04578 A. Comparando o FastSim diretamente à referência de 0,5 µs, as diferenças máximas/RMS são 0,02117/0,00452 rad/s e 0,10454/0,02269 A. A sensibilidade do PWM à grade da referência é da mesma ordem da primeira comparação; estes dois passos não demonstram convergência assintótica nem estabelecem tolerância de erro do FastSim. No instante final, a referência de 0,5 µs produz 104,72926 rad/s.

## Sensibilidade ao passo elétrico do FastSim

A grade mecânica permanece em 10 µs, a térmica em 1 ms, o controle e a gravação em 100 µs. Os eventos têm resolução dt/256. Em 1 s, com as 10001 amostras comuns, obtivemos as seguintes diferenças RMS em relação ao Scilab com subpasso de 0,5 µs.

| Passo FastSim (µs) | Correntes das três fases (A) | Velocidade (rad/s) |
|---:|---:|---:|
| 10 | 0,02269 | 0,00452 |
| 5 | 0,02243 | 0,00447 |
| 2 | 0,02240 | 0,00446 |
| 1 | 0,02239 | 0,00445 |

Para repetir a varredura, execute o bloco abaixo antes de apagar o CSV da referência. A medição a cada período da portadora compara o que o controle amostra. A ondulação entre amostras e a tensão instantânea nas bordas exigem uma grade mais fina.

```sh
for us in 10 5 2 1; do
  node scripts/validation/fastsim-foc/fastsim.mjs "/tmp/fast-$us.csv" "$us"
  node scripts/validation/fastsim-foc/compare.mjs "/tmp/fast-$us.csv" /tmp/eevl-foc-ref05.csv
done
```
