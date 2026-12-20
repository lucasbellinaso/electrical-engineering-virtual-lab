# FOC de 600 V após a integração da localização de diodos

Ensaio de 17/12/2026 com a [main em 00600d1c](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/tree/00600d1c210240004a69d372b0e624820cfeef63), após [#426](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/426). A [investigação original](../fastsim-foc-precision/README.md) mantém seus resultados. Este complemento usa o exemplo inverter-motor, com acoplamento preditivo, passo mecânico de 10 µs e térmico de 1 ms. Só as cópias do exemplo recebem os valores de fuga do ensaio.

**Conclusão provisória.** O refinamento melhora significativamente duas extinções com o braço aberto. A simulação de 1 s revelou sete falhas de localização. Manter o modo preciso como experimental até investigar essas falhas e repetir a matriz.

## Extinções com as duas portas do braço A desligadas

Passo de 1 µs, PWM em dt/256, 1 GΩ por IGBT. Cada modo fornece à [referência OpenModelica](reference-notes.md) seu próprio estado de seis correntes de indutores, fluxos do rotor e velocidade, além dos seis comandos gravados. Reinícios em 0,601641 s para Q1 e 0,601759 s para Q2. A corrente terminal de fase no limiar é −602 nA em Q1 e +602 nA em Q2, devido às fugas e à queda de 1 V. Os tempos na tabela são relativos ao respectivo reinício, com tolerância 10⁻¹² no OpenModelica. Δt é FastSim menos referência.

| Diodo e modo | FastSim (ns) | OpenModelica (ns) | Δt (ps) | Vab FastSim antes → depois (V) | Vab OMC antes → depois (V) |
|---|---:|---:|---:|---:|---:|
| Q1 fast | 703,125000 | 690,338742 | +12 786,26 | 1,005179 → −539,796147 | 1,005180 → 1,005180 |
| Q1 precise | 689,846334 | 689,849409 | −3,07 | 1,005180 → 1,002351 | 1,005180 → 1,005180 |
| Q2 fast | 375,000000 | 374,624772 | +375,23 | −600,994876 → −580,444524 | −600,994876 → −600,994876 |
| Q2 precise | 374,606760 | 374,617700 | −10,94 | −600,994876 → −600,991892 | −600,994876 → −600,994876 |

O observador usa o fim e o início de trechos aceitos contíguos com mudança do diodo sem mudança de porta. Os [dados laterais](boundaries.json) incluem a corrente em ambos os lados. Eles medem a troca de topologia, não o pico posterior. A referência resolve as condições de condução por eventos. A tolerância do integrador não equivale a uma incerteza em segundos.

### Sensibilidade de Vab imediatamente após a extinção

| Passo e divisões | Q1 fast (V) | Q1 precise (V) | Q2 fast (V) | Q2 precise (V) |
|---|---:|---:|---:|---:|
| 1 µs / 256 | −539,796 | 1,002351 | −580,445 | −600,991892 |
| 1 µs / 1024 | −81,139 | 1,002349 | −289,059 | −600,991892 |
| 0,5 µs / 256 | −136,875 | 1,002349 | −436,231 | −600,991892 |

O modo preciso apresentou menor dispersão de tensão. Seus instantes absolutos variaram cerca de 9,5 ns em Q1 e 10,5 ns em Q2 entre as três configurações. O histórico de PWM e a trajetória também variam. Cada linha foi comparada com novos reinícios locais. As diferenças de instante abaixo usam tolerância 10⁻¹² no OpenModelica.

| Passo e divisões | Δt Q1 fast (ps) | Δt Q1 precise (ps) | Δt Q2 fast (ps) | Δt Q2 precise (ps) |
|---|---:|---:|---:|---:|
| 1 µs / 256 | +12 786,26 | −3,07 | +375,23 | −10,94 |
| 1 µs / 1024 | +1 939,38 | −3,17 | +5 851,75 | −10,73 |
| 0,5 µs / 256 | +3 263,03 | +2,44 | +3 080,82 | −15,65 |

Nos [16 reinícios](reference-results.json), a diferença de tensão antes da extinção ficou abaixo de 1 µV. Imediatamente depois, a diferença em módulo de precise ficou entre 2,82 e 2,99 mV. A 1 µs e 256 divisões, mudar a tolerância da referência de 10⁻¹⁰ para 10⁻¹² deslocou os quatro instantes de referência menos de 0,001 ps. Isso mede a sensibilidade à tolerância. A redução do passo não diminuiu o erro de tempo de Q2 em precise. Não há evidência de convergência monotônica.

## Matriz de 45 execuções de 1 s

Com PWM em dt/256, tanto `off` (sem localização de diodo) quanto `fast` completaram 15/15. As bordas comandadas permanecem habilitadas nos três modos. A tabela mostra as 15 execuções de `precise`, com dispositivo e instante em segundos da primeira falha.

| Passo | 10 MΩ | 100 MΩ | 1 GΩ |
|---|---|---|---|
| 10 µs | Q1 em 0,802441416 | completou | completou |
| 5 µs | Q4 em 0,478389604 | Q3 em 0,283962729 | Q3 em 0,283962731 |
| 2 µs | Q1 em 0,628941307 | Q1 em 0,318489608 | Q6 em 0,174015944 |
| 1 µs | completou | completou | completou |
| 0,5 µs | completou | completou | completou |

O [diagnóstico instrumentado](diagnosis.md) reproduziu as sete interrupções no mesmo instante da execução original. Todas ocorreram na extinção. Já não havia ponto representável no interior do intervalo, mas o resíduo positivo ainda estava entre 1,07 e 2,41 pA, acima do limite de 1 pA. As falhas também ocorreram com 10 MΩ. A origem da variação da corrente merece investigação.

**Refinamento de 1 para 0,5 µs.** Máxima diferença absoluta entre execuções de mesmo modo e mesma fuga, sobre as três fugas e, para a corrente, as três fases. O passo menor serve como comparação interna. O RMS de Vab usa as médias por período de 100 µs, portanto exclui a ondulação intraperíodo. As correntes usam a raiz da média dos quadrados dos RMS de cada período.

| Modo | I RMS (µA) | RMS das médias de Vab (mV) | ω final (µrad/s) | Torque final (mN·m) |
|---|---:|---:|---:|---:|
| off | 6,61 | 0,107 | 53,56 | 0,727 |
| fast | 5,11 | 0,543 | 63,82 | 0,894 |
| precise | 5,69 | 0,428 | 56,96 | 0,754 |

O [método da matriz](matrix-method.md) e os [dados pares](matrix-final-0.json) e [ímpares](matrix-final-1.json) incluem também a média amostrada da soma de Q1.Ploss a Q6.Ploss. As diferenças agregadas pequenas podem coexistir com grandes diferenças instantâneas. As falhas impedem estabelecer convergência em toda a faixa.

## Energia e tempo de execução

- [Balanço elétrico da ponte](energy-notes.md) em 0,600–0,620 s, seis casos. Entraram cerca de 34,408 J pelo barramento. O módulo do resíduo ficou abaixo de 3 × 10⁻¹⁰ J. Os terminais dissiparam cerca de 0,00779 J no modelo elétrico. As estimativas térmicas separadas foram cerca de 0,230 J de condução e 0,411 J de comutação. O fechamento elétrico não valida as perdas térmicas.
- [Desempenho após aquecimento](benchmark.md) a 1 µs e 1 GΩ, com 120 mil eventos comandados e análise periódica desligada. Medianas de 6,759 s em off, 6,842 s em fast e 7,226 s em precise. A diferença de 5,6% entre medianas de precise e fast é descritiva. As faixas se sobrepõem, com três medições por modo em CPU compartilhada.

## Reprodução

A branch de auditoria tem um motor anterior. Execute a partir da raiz da branch que contém este estudo, com Node 24, Python 3, Git, GCC, G++, Make e OpenModelica no PATH. Use uma pasta nova para manter os dados publicados intactos.

```bash
d=scripts/validation/fastsim-diode-merged
git worktree add --detach ../foc-tested 00600d1c210240004a69d372b0e624820cfeef63
cp -R "$d" ../foc-tested/scripts/validation/
cd ../foc-tested
node "$d/matrix.mjs" 0
node "$d/matrix.mjs" 1
node "$d/diagnosis.mjs"
node "$d/boundaries.mjs"
node "$d/energy.mjs"
node --expose-gc "$d/benchmark.mjs"
node "$d/verify.mjs"
```

Para a etapa externa, siga a [reprodução OpenModelica](reference-notes.md). O verificador confere integridade e imprime diferenças absolutas por passo em A, V, rad/s, N·m e W. Uma falha de localização registrada é um resultado do estudo. A aprovação do verificador não significa que o simulador completou todos os casos. Execute a suíte do projeto em uma árvore limpa, separada dos módulos temporários de observação.

Os próximos ensaios devem comparar a corrente perto de zero com uma solução de maior precisão e testar a estabilidade da topologia após a extinção. Repetir os sete casos e a matriz completa ao avaliar mudanças, preservando as tolerâncias.
