# Balanço energético do inversor

Execute na raiz com `node scripts/validation/fastsim-diode-merged/energy.mjs`. O script gera energy-results.json e remove seus módulos temporários ao terminar. Requer Node com módulos ES.

Modelo de exemplo de 600 V com FOC, Roff dos seis IGBTs ajustado para 1 GΩ, acoplamento preditivo, passo elétrico de 1 ou 0,5 µs, mecânico de 10 µs, térmico de 1 ms e quantização de eventos dt/256. A simulação começa em zero e a janela de integração é 0,600–0,620 s. O contador diodeSplits abrange toda a simulação.

A energia DC é a integral de −600 i(V1). A energia AC é a integral da soma das tensões dos polos relativas ao barramento negativo multiplicadas pelas correntes dos amperímetros de fase. A energia nos dispositivos é a integral da soma de v(Q) i(Q), incluindo a fuga representada pela rede. O resíduo é DC − AC − dispositivos. Os produtos são integrados exatamente para interpolação linear dos valores nas extremidades de cada segmento aceito. A interpolação é uma aproximação da trajetória contínua.

As estimativas de condução e comutação são obtidas do cálculo térmico do próprio simulador. Seus parâmetros de perda podem diferir da resistência elétrica efetiva do canal. Não são subtraídas novamente no balanço elétrico. O fechamento verifica a consistência das fronteiras elétricas e dos sinais, com precisão limitada pela interpolação e pela quantização de eventos. Não valida a energia térmica nem a exatidão física dos parâmetros de dispositivos. O script modifica cópias temporárias dos módulos para observar os segmentos, preservando o motor original.
