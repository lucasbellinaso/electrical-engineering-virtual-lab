# Retificador controlado de 12 pulsos: evidências parciais

Relacionado à auditoria [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316). **O retificador completo ainda não está validado**. Os ensaios abaixo têm escopos distintos e não estabelecem tolerâncias de aceitação gerais. Não há séries temporais completas de resultados nesta pasta.

## Caso analítico: tiristor e carga RL

Fonte senoidal de pico 100 V e 50 Hz, resistor 10 Ω, indutor 10 mH, `Ron = 0,01 Ω`, `Roff = 1 GΩ`, `Vf = 1 V` e `Ih = 10 mA`; corrente inicial zero. A porta está permanentemente ligada. Na referência analítica a corrente bloqueada é aproximada por zero: a fuga finita do FastSim não é representada na solução fechada. Logo, este ensaio não verifica a corrente de fuga nem a extinção por `Ih` com porta desligada.

Na condução, `L di/dt + (R + Ron) i = V sin(ωt) - Vf`. O disparo ideal é `t_on = asin(Vf/V)/ω`; a solução é `i(t) = p(t) - p(t_on) exp[-(R + Ron)(t - t_on)/L]`, com `p(t) = V[(R + Ron) sin(ωt) - ωL cos(ωt)]/[(R + Ron)^2 + (ωL)^2] - Vf/(R + Ron)`. A primeira raiz posterior dá `t_off = 10,934667535 ms`; `t_on = 31,831519 µs`. Repete-se a solução a cada período de 20 ms.

Simulação no FastSim até 60 ms, modo de localização `precise` com quantização dt/64, Node 24.24.0, revisão da main `4a50aa3fb660cbf7f723bcd4b6c7491c3db65531`. A diferença FastSim − referência na corrente, incluindo trechos bloqueados, foi:

| Passo | Amostras | RMS (A) | Máximo absoluto (A) |
|---:|---:|---:|---:|
| 2 µs | 30.000 | 4,8570e-7 | 1,0114e-6 |
| 1 µs | 60.000 | 1,3224e-7 | 2,5285e-7 |

Execute `node scripts/validation/fastsim-rectifier-12-pulse/analytic-rl.mjs`. As diferenças incluem a aproximação de fuga e os efeitos de localização do evento. Não foi comparado o instante de comutação diretamente, nem foi testado desligamento por `Ih`.

## Retificador de 12 pulsos

O [modelo FastSim histórico](../../../experiments/fast-sim/examples/rectifier-12-pulse-scr.json) usa 12 tiristores com `Ron = 0,01 Ω`, `Roff = 1 GΩ`, `Vf = 1 V`, `Ih = 10 mA`, pulsos de 120°, controles amostrados a 100 e 5 µs, passo de 1 µs e duração de 0,3 s. As condições e os parâmetros dos elementos elétricos estão em [domain.json](domain.json). SHA-256 do modelo FastSim: `68beec4fcf741894e84805863d660010735988a9e2239d2173379b83e0cd0ce9`. A execução histórica usou uma árvore local alterada sobre o snapshot sintético `6b71e347ebbbb23968c27e30ee01749c7e52665b`, baseado em `a911d262`; alguns módulos dessa árvore diferem da main desta PR. Não se afirma reprodução exata da execução histórica com a revisão atual.

O FastSim concluiu 300 ms. Médias da tensão de saída: **800,868 V** em 180–200 ms e **399,348 V** em 280–300 ms. São resultados do próprio FastSim, não comparação independente; outras estatísticas estão em [fastsim-300ms-metrics.json](fastsim-300ms-metrics.json).

O [modelo OpenModelica](RectifierValidation.mo) foi verificado com OpenModelica `1.28.0-dev.beta.1.29+g92298d6`, MSL 4.1.0, IDA, tolerância 1e-7 e amostras de 20 µs. A execução de 1 ms concluiu; ao pedir 300 ms houve repetição excessiva de eventos e o processo foi interrompido perto de 1,365 ms. Um log identificou o cruzamento `c_TH8.i < 0` com o dispositivo bloqueado. Não está demonstrado se a origem é a formulação, o integrador, o condicionamento ou combinação desses fatores.

Comparação de 51 amostras até 1 ms: tensão `VM1` diferença RMS 1,409 mV e máxima 2,161 mV; correntes `AM1`, `AM2`, `AM3` RMS respectivamente 0,503, 0,183 e 0,672 mA. Detalhes em [openmodelica-1ms-metrics.json](openmodelica-1ms-metrics.json). Valores pequenos são evidência apenas para este trecho; não foi realizada análise de convergência nem teste dos eventos do circuito completo.

`omc simulate-1ms.mos` e `omc simulate-300ms.mos`, executados nesta pasta, geram resultados temporários. [compare.py](compare.py) aceita como argumentos um JSON FastSim de sinais em dicionários indexados e o CSV OpenModelica. O [gerador histórico](make_modelica.py) e `domain.json` são preservados como registro, mas o gerador não reproduz exatamente o `.mo` preservado (a declaração de `starts` foi corrigida posteriormente); ele grava `rectifier-generated.mo` para não sobrescrever a referência.

## Reprodução condicionada das comutações

Em [RectifierReplay.mo](RectifierReplay.mo), `switches.txt` fornece ao OpenModelica os estados de condução obtidos do FastSim após cada passo de 1 µs. Os primeiros estados em 1 µs foram antecipados para t = 0, uma aproximação adicional. A tabela contém eventos de entrada necessários à reprodução, não séries completas de resultados. O controle no modelo não determina as comutações de replay. [capture.mjs](capture.mjs) e [capture-engine.patch](capture-engine.patch) registram a instrumentação histórica, que depende da árvore local anterior.

Com a equação de condução reescrita como `v = Vf + Ron*i`, IDA avançou até **8,9017 ms** e falhou. Até então, a diferença RMS foi 0,363 V para `VM1` e 0,202, 0,274 e 0,181 A para `AM1`, `AM2` e `AM3`; o máximo de corrente chegou a 3,842 A. A quantização dos estados é uma hipótese para essas diferenças, não uma causa demonstrada. Os detalhes constam de [replay-partial-metrics.json](replay-partial-metrics.json). Como as comutações são alimentadas pelo FastSim, este ensaio não é validação independente do disparo, bloqueio ou controle.

## Pendências

- Obter execução independente e convergente dos 300 ms com modelos, condições iniciais e sinais de controle equivalentes; verificar primeiro os tiristores isoladamente com porta liberada, `Ih` e `Roff` finitos.
- Comparar corrente de carga, tensão, correntes dos tiristores e secundários, tempos de disparo e extinção, inclusive os lados das comutações; investigar as diferenças da reprodução condicionada.
- Definir critérios por grandeza antes de aceitar resultados e estudar sensibilidade ao passo e às tolerâncias. Comparação analítica ideal de 12 pulsos pode ajudar como verificação complementar sob hipóteses explícitas, mas não substitui o transitório em malha fechada.
- A tentativa inicial com ngspice não concluiu o retificador. Examinar o modelo SPICE e a convergência antes de considerá-lo referência; OpenPE usa ngspice e, portanto, não constitui um motor independente adicional.
