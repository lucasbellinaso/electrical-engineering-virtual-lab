# Benchmark do inversor com motor

Executado em Node com `node --expose-gc scripts/validation/fastsim-diode-merged/benchmark.mjs`, a partir da raiz. O JSON registra ambiente, configuração, tempos brutos, estatísticas e verificação de finitude de todos os sinais, inclusive vetoriais.

Modelo FOC de 1 s, barramento de 600 V, Roff dos IGBTs de 1 GΩ, passo de 1 µs, relógios mecânico e térmico de 10 µs e 1 ms, acoplamento preditivo, eventos habilitados e quantização de 1/256. Uma execução de aquecimento e três medições por modo, alternando a ordem. O tempo inclui compilação do modelo, simulação e registro. Outros processos usaram a CPU durante as medições, portanto os tempos podem variar.

| Localização | Mediana (ms) | Mínimo–máximo (ms) | Eventos | Subpassos de diodo |
|---|---:|---:|---:|---:|
| off | 6759 | 6639–7751 | 120000 | 0 |
| fast | 6842 | 6662–8535 | 120000 | 268 |
| precise | 7226 | 6773–7798 | 120000 | 100 |

Todas as execuções finais produziram sinais finitos. A tentativa inicial tratava sinais vetoriais como escalares e falhou na verificação. Seu registro foi preservado em `benchmark-initial.json`.
