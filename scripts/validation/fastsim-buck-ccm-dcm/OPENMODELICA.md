# Referência proposta em OpenModelica para o Buck CCM → DCM

A execução em OpenModelica está pendente. A referência executada para este Buck usa Python/SciPy, com o mesmo ensaio e os resultados registrados no [README](README.md).

O modelo Modelica calcula a tensão e a corrente do conversor com um PI de tensão de 10 kHz. A razão cíclica usa a tensão do capacitor do próprio modelo em cada amostra. Os tempos do PWM vêm da interseção da razão cíclica com a portadora triangular ideal. Quando a corrente chega a zero com a chave aberta, o evento do diodo reinicializa a corrente em zero e o capacitor descarrega na carga. A retirada da carga ocorre em 30 ms. A chave fechada e o diodo em condução têm resistência de 1 mΩ, e os dispositivos bloqueados têm resistência infinita. Essa idealização coincide com a referência SciPy. O FastSim usa 1 GΩ para os dispositivos bloqueados e quantiza os eventos do PWM.

A partir da raiz do repositório, em Linux com OpenModelica, compilador C, Node.js e Python com NumPy:

```bash
scripts/validation/fastsim-buck-ccm-dcm/run-openmodelica.sh
```

Para usar um executável fora do PATH, passe `OMC=/caminho/omc` antes do comando. O script compila em um diretório temporário e executa DASSL com tolerância de 1e-10, passos máximos de 2 µs e 1 µs e uma grade de saída de 1 µs. A comparação verifica a sensibilidade aos passos máximos do DASSL e calcula os desvios do FastSim em relação à execução de 1 µs nas grades de 1 e 2 µs do FastSim. Também mede a corrente mínima e a fração de amostras com iL inferior a 10 mA nas janelas de 20–30 ms e 70–80 ms, além do pico de tensão após a retirada de carga.

A comparação já executada com SciPy registrou, para o FastSim com passo de 1 µs, erros RMS de 0,170 mA na corrente e 0,436 mV na tensão. Os desvios do OpenModelica serão medidos pelo script.

A comparação também pode ser executada pelo workflow de PR `Buck CCM-DCM OpenModelica comparison`, que instala `omc` no runner do GitHub. O workflow e o modelo são preparatórios e ainda não foram executados. As diferenças calculadas precisam ser analisadas antes de qualquer conclusão.
