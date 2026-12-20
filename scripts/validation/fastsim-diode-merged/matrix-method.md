# Matriz FOC

Modelo original inverter-motor, com Roff alterado nos seis IGBTs. Simulação de 1 s em Node, com acoplamento preditivo, relógio mecânico de 10 µs, térmico de 1 ms, eventos ativos e quantização manual dt/256. Cada worker executa aquecimento de 2 ms antes das medições. Dois workers dividem os 45 casos.

Os medidores elétricos usam análise por período de 100 µs. O RMS de fase é a raiz da média dos quadrados dos RMS por período. meanVab é a média das médias por período e rmsPeriodMeanVab é o RMS dessas médias. Velocidade e torque são valores finais em rad/s e N·m. A perda é a média das somas dos seis sinais Q*.Ploss na grade de gravação de 100 µs, em W. wallMs mede runModel, incluindo compilação e gravação. Os eventos e as divisões estão em stats. Erros são preservados com mensagem e pilha.

Para reproduzir, na raiz do repositório execute `node scripts/validation/fastsim-diode-merged/matrix.mjs 0` e o mesmo comando com argumento 1. Os arquivos matrix-final-0.json e matrix-final-1.json são gravados incrementalmente.
