# Referência OpenModelica para o Buck CCM → DCM

A comparação foi executada com OpenModelica 1.26.1 na PR #353. O mesmo ensaio também foi comparado com Python/SciPy; veja o [README](README.md).

O modelo Modelica calcula a tensão e a corrente do conversor com um PI de tensão de 10 kHz. A razão cíclica usa a tensão do capacitor do próprio modelo em cada amostra. Os tempos do PWM vêm da interseção da razão cíclica com a portadora triangular ideal. Quando a corrente chega a zero com a chave aberta, o evento do diodo reinicializa a corrente em zero e o capacitor descarrega na carga. A retirada da carga ocorre em 30 ms. A chave fechada e o diodo em condução têm resistência de 1 mΩ, e os dispositivos bloqueados têm resistência infinita. Essa idealização coincide com a referência SciPy. O FastSim usa 1 GΩ para os dispositivos bloqueados e quantiza os eventos do PWM.

A partir da raiz do repositório, em Linux com OpenModelica, compilador C, Node.js e Python com NumPy:

```bash
scripts/validation/fastsim-buck-ccm-dcm/run-openmodelica.sh
```

Para usar um executável fora do PATH, passe `OMC=/caminho/omc` antes do comando. O script compila em um diretório temporário e executa DASSL com tolerância de 1e-10, passos máximos de 2 µs e 1 µs e uma grade de saída de 1 µs. A comparação verifica a sensibilidade aos passos máximos do DASSL e calcula os desvios do FastSim em relação à execução de 1 µs nas grades de 1 e 2 µs do FastSim. Também mede a corrente mínima e a fração de amostras com iL inferior a 10 mA nas janelas de 20–30 ms e 70–80 ms, além do pico de tensão após a retirada de carga.

## Resultados da execução

Na [execução da PR](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/actions/runs/49346561086), com DASSL e tolerância 1e-10:

| Comparação no intervalo de 0 a 80 ms | Corrente RMS / máximo | Tensão RMS / máximo |
| --- | --- | --- |
| FastSim, 2 µs × OpenModelica, 1 µs | 0,442 / 1,699 mA | 1,141 / 15,575 mV |
| FastSim, 1 µs × OpenModelica, 1 µs | 0,170 / 0,819 mA | 0,439 / 14,795 mV |
| OpenModelica, 2 µs × 1 µs | 0,0000141 / 0,0000453 mA | 0,0000331 / 0,0001502 mV |

No OpenModelica a corrente média foi 3,010 A em 20–30 ms (CCM) e 0,239 A em 70–80 ms (DCM), com 38,4% das amostras abaixo de 10 mA nesta última janela. O pico de tensão após o degrau de carga foi 31,207 V em 30,431 ms. Os valores descrevem este circuito e estes ganhos, não uma garantia geral para o FastSim.

O exportador pode omitir pontos coincidentes com eventos: corrente e tensão, que são contínuas neste modelo, são interpoladas linearmente entre pontos disponíveis; o último ponto é excluído quando não há referência. A razão cíclica é avaliada no meio do período, sem interpolação. A interpolação pode afetar máximos perto de eventos, inclusive o degrau de carga. O OpenModelica avisou que as condições iniciais não estão totalmente especificadas, embora a inicialização e a simulação tenham terminado; isso limita a interpretação da comparação. O script imprime métricas, sem estabelecer limites automáticos de aprovação.
