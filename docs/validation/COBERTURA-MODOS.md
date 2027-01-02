# Cobertura de validação por modo de componente do FastSim

<!-- Gerado por scripts/build-validation-inventory.mjs a partir de docs/validation/modos-exercitados.json. Não edite à mão. -->

Um **modo** é um valor de um parâmetro de escolha (lista ou sim/não) de um componente numérico do [catálogo](../evlm/catalog.json): `level=ideal`, `domain=discrete`, `method=dsogi`. Parâmetros que só mudam o desenho, quais saídas aparecem, os pinos de medição ou as análises por período não contam (`view`, `symbolStyle`, `connIcon`, `show_*`, `measure*`, `analysisSwitch`, `portKind`). Um parâmetro que um modelo não escreve conta com o valor padrão do catálogo. Ficam de fora `cpl_ac1_core` e `cpl_ac3_core` (o motor os monta a partir de `cpl_ac1` e `cpl_ac3`, onde os modos contam) e `port` (some quando o submodelo é achatado; o enable e o trigger de submodelo têm testes próprios).

A contagem vem de uma execução instrumentada de `npm test` (`node scripts/validation/mode-trace/run.mjs`, base `8ee39282bf72`, 2027-01-02; 267 arquivos de teste montam modelos): um gancho em `flattenModel` anota cada modo presente num modelo que um teste montou, e o que um script de validação roda conta para o teste que o chamou. **Rodado** diz só que algum teste simulou o modo; **no teste independente** diz que o modo aparece num modelo de um arquivo citado como evidência independente do componente em [COBERTURA-COMPONENTES.md](COBERTURA-COMPONENTES.md), o que aponta onde há oráculo, mas não prova que aquele modo específico tem asserção. Testes que chamam funções internas sem montar modelo não entram.

**585 de 673 modos (87 %)** são rodados por algum teste; **443 (66 %)** aparecem num teste independente do componente. Dos 170 componentes numéricos, 92 têm parâmetro de modo, e 60 desses têm todos os modos rodados.

## Modos nunca rodados

| Componente | Tipo | Modos rodados | Parâmetro | Valores sem teste |
|---|---|---|---|---|
| abc → αβ | `abc2ab` | 2 de 4 | Escala (`scaling`) | `power` |
| abc → αβ | `abc2ab` | 2 de 4 | Componente zero (γ) (`zeroseq`) | `yes` |
| abc → dq | `abc2dq` | 4 de 8 | Escala (`scaling`) | `power` |
| abc → dq | `abc2dq` | 4 de 8 | Componente zero (γ) (`zeroseq`) | `yes` |
| abc → dq | `abc2dq` | 4 de 8 | Eixo alinhado com a fase a (`refaxis`) | `q` |
| abc → dq | `abc2dq` | 4 de 8 | Eixo q (`qaxis`) | `lag` |
| capacitor3ph | `capacitor3ph` | 8 de 14 | Posição no circuito (`role`) | `series` |
| capacitor3ph | `capacitor3ph` | 8 de 14 | Fases (`phases`) | `BC`, `AC`, `A`, `B`, `C` |
| Comparador | `compare` | 3 de 4 | op (`op`) | `<=` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Forma de referência (`pqmode`) | `pf`, `qonly` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Controle externo de Q (`extQ`) | `true` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Controle externo de FP (`extFP`) | `true` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Prioridade na saturação (`priority`) | `P`, `FP` |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 33 de 35 | Fases (`phases`) | `C` |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 33 de 35 | Prioridade na saturação (`priority`) | `FP` |
| Conversão de tipo (bool/int/real) | `datatype` | 6 de 8 | to (`to`) | `real`, `complex` |
| dfilter | `dfilter` | 8 de 11 | Forma (`kind`) | `hpf`, `bpf` |
| dfilter | `dfilter` | 8 de 11 | Polos (`pole`) | `real` |
| Diodo | `diode` | 4 de 5 | Térmica (`thermal`) | `label` |
| Falta | `fault` | 20 de 23 | Fases (`phases`) | `BC`, `AC`, `C` |
| Falta CC | `fault_dc` | 9 de 11 | faultType (`faultType`) | `mg`, `nm` |
| Medidor de harmônicas e THD | `harmonic_meter` | 13 de 16 | Ordem harmônica máxima (hmax) (`hmaxList`) | `33`, `40` |
| Medidor de harmônicas e THD | `harmonic_meter` | 13 de 16 | Domínio (`domain`) | `discrete` |
| IGBT | `igbt` | 2 de 5 | Nível do modelo (`level`) | `ideal` |
| IGBT | `igbt` | 2 de 5 | Térmica (`thermal`) | `label`, `none` |
| inductor3ph | `inductor3ph` | 13 de 14 | Fases (`phases`) | `A` |
| Fonte CA de corrente | `isine` | 1 de 2 | Valor antes do início (`beforeStart`) | `offset` |
| Fonte CA de corrente trifásica | `isine3p` | 1 de 2 | Valor antes do início (`beforeStart`) | `offset` |
| Capacitor não linear | `nl_capacitor` | 1 de 2 | mode (`mode`) | `fn` |
| Espaço de estados não linear | `nlss` | 7 de 8 | Método (`method`) | `euler` |
| PLL (sincronismo com a rede) | `pll` | 11 de 12 | Domínio (`domain`) | `discrete` |
| Medidor de potência | `power_meter` | 10 de 14 | Método de Q (`method`) | `budeanu`, `fryze` |
| Medidor de potência | `power_meter` | 10 de 14 | Unidade da energia (`unit`) | `kWh` |
| Medidor de potência | `power_meter` | 10 de 14 | Domínio (`domain`) | `discrete` |
| Separador de potências | `power_split` | 6 de 7 | Domínio (`domain`) | `discrete` |
| resistor3ph | `resistor3ph` | 12 de 14 | Fases (`phases`) | `AB`, `BC` |
| Valor eficaz / média | `rms_mean` | 10 de 11 | Domínio (`domain`) | `discrete` |
| Indutor saturável | `sat_inductor` | 1 de 3 | mode (`mode`) | `table`, `fn` |
| DSP simulado | `sim_dsp` | 13 de 21 | Programa (`prog`) | `blackbox` |
| DSP simulado | `sim_dsp` | 13 de 21 | ADC: arredondamento (`adcRule`) | `floor` |
| DSP simulado | `sim_dsp` | 13 de 21 | DAC: arredondamento (`dacRule`) | `floor` |
| DSP simulado | `sim_dsp` | 13 de 21 | PWM: recarga do registrador (`pwmReload`) | `peak`, `both`, `immediate` |
| DSP simulado | `sim_dsp` | 13 de 21 | PWM: quantização (sinal, portadora, nenhuma) (`pwmQuant`) | `carrier`, `none` |
| Chave | `switch` | 14 de 20 | Polos (`poles`) | `2` |
| Chave | `switch` | 14 de 20 | Fases (`phases`) | `AB`, `BC`, `A`, `B`, `C` |
| Chave | `switch_nc` | 11 de 20 | Polos (`poles`) | `2` |
| Chave | `switch_nc` | 11 de 20 | Fases (`phases`) | `AB`, `BC`, `AC`, `A`, `B`, `C` |
| Chave | `switch_nc` | 11 de 20 | Estado no fluxo de potência (`flowState`) | `closed`, `open` |
| Temporizador lógico | `timer` | 6 de 7 | Estado inicial (`y0`) | `1` |
| Transformador trifásico | `transformer3ph` | 38 de 41 | Fases (unidades presentes) (`phases`) | `BC`, `AC` |
| Transformador trifásico | `transformer3ph` | 38 de 41 | Neutro do terciário (Y) (`grounding3`) | `open` |
| Regulador de tensão | `voltage_regulator` | 8 de 13 | Fases (`phases`) | `AB`, `BC`, `AC`, `A`, `C` |
| Fonte CA de tensão bifásica | `vsine2p` | 4 de 5 | Valor antes do início (`beforeStart`) | `offset` |
| Fonte CA de tensão trifásica | `vsine3p` | 1 de 2 | Valor antes do início (`beforeStart`) | `offset` |

## Todos os componentes

| Componente | Tipo | Modos | Rodados | No teste independente |
|---|---|---|---|---|
| αβ → abc | `ab2abc` | 4 | 4 | 4 |
| αβ0 → dq0 | `ab2dq` | 6 | 6 | 6 |
| abc → αβ | `abc2ab` | 4 | 2 | 0 |
| abc → dq | `abc2dq` | 8 | 4 | 0 |
| Folga (backlash) | `backlash` | 3 | 3 | 1 |
| Disjuntor CC | `breaker_dc` | 5 | 5 | 5 |
| capacitor3ph | `capacitor3ph` | 14 | 8 | 6 |
| Entrada numérica (comando) | `cmd_numeric` | 2 | 2 | 2 |
| Chave (comando) | `cmd_switch` | 2 | 2 | 2 |
| Comparador | `compare` | 4 | 3 | 2 |
| Estação conversora (fluxo) | `converter_station` | 8 | 8 | 0 |
| Contador | `counter` | 10 | 10 | 10 |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 25 | 19 | 19 |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 35 | 33 | 22 |
| Carga/gerador de potência constante | `cpl_dc` | 8 | 8 | 8 |
| Conversão de tipo (bool/int/real) | `datatype` | 8 | 6 | 3 |
| Tempo morto / tempo vivo | `deadtime` | 2 | 2 | 2 |
| dfilter | `dfilter` | 11 | 8 | 8 |
| dintegrator | `dintegrator` | 5 | 5 | 2 |
| Diodo | `diode` | 5 | 4 | 3 |
| Divisão | `divide` | 3 | 3 | 3 |
| dq0 → αβ0 | `dq2ab` | 6 | 6 | 6 |
| dq → abc | `dq2abc` | 8 | 8 | 8 |
| Detector de bordas / passagem por zero | `edge_detect` | 10 | 10 | 10 |
| Rede equivalente | `equivalent_grid` | 5 | 5 | 2 |
| Falta | `fault` | 23 | 20 | 8 |
| Falta CC | `fault_dc` | 11 | 9 | 9 |
| Filtro | `filter` | 11 | 11 | 11 |
| Leitura de arquivo | `from_file` | 4 | 4 | 4 |
| Sequenciador (FSM) | `fsm` | 3 | 3 | 3 |
| Gearbox (engrenagens) | `gearbox` | 6 | 6 | 5 |
| Medidor de harmônicas e THD | `harmonic_meter` | 16 | 13 | 13 |
| IGBT | `igbt` | 5 | 2 | 2 |
| inductor3ph | `inductor3ph` | 14 | 13 | 7 |
| Integrador | `integrator` | 5 | 5 | 3 |
| Fonte CA de corrente | `isine` | 2 | 1 | 1 |
| Fonte CA de corrente bifásica | `isine2p` | 5 | 5 | 5 |
| Fonte CA de corrente bifásica controlada | `isine2pc` | 3 | 3 | 3 |
| Fonte CA de corrente trifásica | `isine3p` | 2 | 1 | 1 |
| Latch SR | `latch` | 13 | 13 | 7 |
| Linha de transmissão | `line` | 18 | 18 | 7 |
| Linha CC | `line_dc` | 5 | 5 | 4 |
| Lógica (E/OU/XOU...) | `logic` | 5 | 5 | 5 |
| Tabela de consulta 1-D / 2-D | `lut` | 10 | 10 | 10 |
| Função matemática | `mathfn` | 17 | 17 | 17 |
| Mínimo / máximo | `minmax` | 2 | 2 | 2 |
| MOSFET | `mosfet` | 5 | 5 | 3 |
| Capacitor não linear | `nl_capacitor` | 2 | 1 | 1 |
| Resistor não linear (tabela) | `nl_resistor` | 2 | 2 | 2 |
| Espaço de estados não linear | `nlss` | 8 | 7 | 7 |
| Amp-op | `opamp` | 2 | 2 | 2 |
| Controlador PI / PID | `pid` | 14 | 14 | 14 |
| PLL (sincronismo com a rede) | `pll` | 12 | 11 | 11 |
| PWL / degraus | `points` | 2 | 2 | 1 |
| Medidor de potência | `power_meter` | 14 | 10 | 10 |
| Separador de potências | `power_split` | 7 | 6 | 6 |
| Pulso | `pulse` | 2 | 2 | 1 |
| Arranjo fotovoltaico | `pv_generator` | 2 | 2 | 0 |
| Arranjo fotovoltaico (entradas G e T) | `pv_generatorc` | 2 | 2 | 2 |
| PWM | `pwm` | 5 | 5 | 4 |
| Sinal aleatório | `random` | 2 | 2 | 2 |
| Limitador de derivada | `rate_limiter` | 3 | 3 | 1 |
| Relé (histerese) | `relay` | 3 | 3 | 1 |
| resistor3ph | `resistor3ph` | 14 | 12 | 7 |
| Valor eficaz / média | `rms_mean` | 11 | 10 | 7 |
| Amostrar e reter por disparo | `sample_hold` | 5 | 5 | 4 |
| Indutor saturável | `sat_inductor` | 3 | 1 | 1 |
| Seletor de elementos | `selector` | 2 | 2 | 2 |
| Fonte shunt de corrente (RMS) | `sep_shunt_current` | 2 | 2 | 2 |
| Fonte shunt de tensão (RMS) | `sep_shunt_voltage` | 2 | 2 | 1 |
| Chave de sinal | `sigswitch` | 6 | 6 | 6 |
| DSP simulado | `sim_dsp` | 21 | 13 | 13 |
| Seno | `sine` | 2 | 2 | 1 |
| Soma | `sum` | 2 | 2 | 1 |
| Chave | `switch` | 20 | 14 | 6 |
| Chave | `switch_nc` | 20 | 11 | 9 |
| Tiristor (SCR) | `thyristor` | 2 | 2 | 1 |
| Temporizador lógico | `timer` | 7 | 6 | 6 |
| Transformador / indutores acoplados | `transformer` | 3 | 3 | 2 |
| Transformador (3 enrolamentos) | `transformer3` | 2 | 2 | 1 |
| Transformador trifásico | `transformer3ph` | 41 | 38 | 15 |
| Transformador (4 enrolamentos) | `transformer4` | 2 | 2 | 2 |
| Transformador (5 enrolamentos) | `transformer5` | 2 | 2 | 2 |
| Transformador (6 enrolamentos) | `transformer6` | 2 | 2 | 2 |
| Enrolar / desenrolar ângulo | `unwrap` | 5 | 5 | 3 |
| Regulador de tensão | `voltage_regulator` | 13 | 8 | 8 |
| Fonte CA de tensão | `vsine` | 2 | 2 | 2 |
| Fonte CA de tensão bifásica | `vsine2p` | 5 | 4 | 4 |
| Fonte CA de tensão bifásica controlada | `vsine2pc` | 3 | 3 | 3 |
| Fonte senoidal trifásica | `vsine3` | 2 | 2 | 1 |
| Fonte CA de tensão trifásica | `vsine3p` | 2 | 1 | 1 |
| Máquina síncrona de campo externo | `wfsm` | 2 | 2 | 1 |
