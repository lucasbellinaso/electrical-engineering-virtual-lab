# Buck com PI: transição de CCM para DCM

Ensaio reproduzível da corrente no indutor e da tensão de saída de um Buck assíncrono em malha fechada. A referência externa usa as equações do circuito, controlador e PWM implementados separadamente em Python/SciPy; não lê os comandos de chave nem o controlador do FastSim. A saída JSON do FastSim é usada apenas na comparação. Isso testa uma implementação de referência, não estabelece tolerâncias universais nem equivale a uma medição experimental ou a uma comparação com Xcos.

## Especificação

- Entrada 48 V; referência 24 V; indutor 1 mH; capacitor 100 µF; condições iniciais nulas.
- Carga inicial de 100 Ω em paralelo com 8.695652 Ω e 1 mΩ de chave (aproximadamente 8 Ω equivalente). Aos 30 ms essa carga adicional é desligada e permanecem 100 Ω.
- Chave e diodo assíncrono com Ron 1 mΩ, Roff 1 GΩ, queda do diodo zero. A referência trata Roff como infinito e corrente no indutor exatamente nula após extinção.
- PWM triangular de 10 kHz; controlador PI de tensão amostrado a cada 100 µs, estado inicial 0.5, ganho proporcional 0.01, ganho integral 20 e saturação de razão cíclica de 0.02 a 0.95. Integração condicional quando o comando não satura.
- FastSim: duração 80 ms, passo 2 µs ou 1 µs, eventos ligados com resolução dt/256, salvamento em cada passo, análise por período 100 µs.
- Referência: SciPy 1.17.0 com `solve_ivp` RK45, tolerâncias relativas 1e-9 e absolutas 1e-10, passo máximo 5 µs, detecção de extinção por evento e evolução analítica da descarga do capacitor com iL=0. O PWM independente tem bordas exatas, enquanto as do FastSim são quantizadas. Valores comparados nos instantes de salvamento do FastSim, inclusive bordas onde esse conjunto de amostras as contém.

A saída do controlador é dada por `u = xi + 0.01 e + 20 Ts e`, `d = clamp(u, 0.02, 0.95)` e, se `u == d`, `xi := xi + 20 Ts e`. A referência usa a tensão de sua própria planta a cada instante de controle.

## Reprodução

Requer Node e Python com NumPy/SciPy. A simulação funciona no navegador sem Python; esta dependência é somente para executar a referência de desenvolvimento.

```sh
node --test tests/fastsim-buck-reference.test.mjs tests/fastsim-buck-transition.test.mjs
node scripts/validation/fastsim-buck-ccm-dcm/run.mjs /tmp/buck-2us.json 0.000002
python scripts/validation/fastsim-buck-ccm-dcm/reference.py /tmp/buck-2us.json
node scripts/validation/fastsim-buck-ccm-dcm/run.mjs /tmp/buck-1us.json 0.000001
python scripts/validation/fastsim-buck-ccm-dcm/reference.py /tmp/buck-1us.json
```

## Resultados observados

No FastSim com dt=2 µs, antes da retirada de carga (20–30 ms), a corrente do indutor variou de 2.357 a 3.674 A, com média 3.010 A: **CCM**. Após a transição (70–80 ms), variou aproximadamente de 0 a 0.757 A, média 0.241 A, permanecendo abaixo de 0.01 A em cerca de 38% das amostras: **DCM**. A tensão média foi 24.071 V antes e 24.052 V depois. A aproximação da fração em zero depende da grade de salvamento de 2 µs.

Na retirada de carga a tensão atingiu 31.209 V em 30.43 ms, cerca de 30.0% acima da referência de 24 V. Essa resposta pertence aos parâmetros e PI deste ensaio; não é um limite aceito para todo projeto. Durante o transitório, a menor corrente amostrada foi −0.692 mA em 46.446 ms, diferença numérica na passagem por zero. Com dt=1 µs, o menor valor foi −0.190 mA. Os dados não autorizam considerar ausência absoluta de corrente negativa.

Comparação da malha fechada independente ao longo de 0–80 ms, nos pontos de cada execução:

| dt FastSim | erro RMS iL | erro máximo iL | erro RMS vo | erro máximo vo | erro RMS razão cíclica |
|---|---:|---:|---:|---:|---:|
| 2 µs | 0.442 mA | 1.699 mA | 1.139 mV | 4.032 mV | 2.215e-5 |
| 1 µs | 0.170 mA | 0.819 mA | 0.436 mV | 2.007 mV | 9.845e-6 |

A redução das diferenças nestes dois passos é evidência específica deste caso; também reflete mudança de quantização PWM. A comparação não cobre tolerâncias físicas, perdas dos semicondutores, histerese, condução reversa real ou ruído. Referência e modelo assumem os mesmos parâmetros. A referência de corrente nula usa idealização do bloqueio do diodo.

O teste `fastsim-buck-reference.test.mjs` complementa a transição em malha fechada com três cargas fixas, PWM prescrito e solução analítica por trechos: 2 Ω em CCM, 3.3 Ω próximo da fronteira em DCM e 8 Ω em DCM. Ele compara desde a partida a tensão e a corrente e confere a extinção dentro de um período de salvamento de 0.5 µs.
