# Cobertura de validação por modo de componente do FastSim

<!-- Gerado por scripts/build-validation-inventory.mjs a partir de docs/validation/modos-exercitados.json. Não edite à mão. -->

Um **modo** é um valor de um parâmetro de escolha (lista ou sim/não) de um componente numérico do [catálogo](../evlm/catalog.json): `level=ideal`, `domain=discrete`, `method=dsogi`. Parâmetros que só mudam o desenho, quais saídas aparecem, os pinos de medição ou as análises por período não contam (`view`, `symbolStyle`, `connIcon`, `show_*`, `measure*`, `analysisSwitch`, `portKind`). Um parâmetro que um modelo não escreve conta com o valor padrão do catálogo. Ficam de fora `cpl_ac1_core` e `cpl_ac3_core` (o motor os monta a partir de `cpl_ac1` e `cpl_ac3`, onde os modos contam) e `port` (some quando o submodelo é achatado; o enable e o trigger de submodelo têm testes próprios).

A contagem vem de uma execução instrumentada de `npm test` (`node scripts/validation/mode-trace/run.mjs`, base `271ff3f9f9d2`, 2027-01-02; 282 arquivos de teste montam modelos): um gancho em `normComp` (`assets/js/fastsim/model.js`) anota cada modo de cada componente de um modelo que um teste montou, como o editor e o catálogo o escrevem (antes dos apelidos e da normalização do motor, que trocam, por exemplo, `domain = discrete` de um medidor pela simples presença de `Ts`), e o que um script de validação roda conta para o teste que o chamou. **Rodado** diz só que algum teste simulou o modo; **no teste independente** diz que o modo aparece num modelo de um arquivo citado como evidência independente do componente em [COBERTURA-COMPONENTES.md](COBERTURA-COMPONENTES.md), o que aponta onde há oráculo, mas não prova que aquele modo específico tem asserção. Testes que chamam funções internas sem montar modelo não entram.

**617 de 673 modos (92 %)** são rodados por algum teste; **491 (73 %)** aparecem num teste independente do componente. Dos 170 componentes numéricos, 92 têm parâmetro de modo, e 77 desses têm todos os modos rodados.

## Modos nunca rodados

| Componente | Tipo | Modos rodados | Parâmetro | Valores sem teste |
|---|---|---|---|---|
| Disjuntor CC | `breaker_dc` | 0 de 5 | conductors (`conductors`) | `PN`, `PR`, `PMN` |
| Disjuntor CC | `breaker_dc` | 0 de 5 | control (`control`) | `time`, `signal` |
| capacitor3ph | `capacitor3ph` | 13 de 14 | Posição no circuito (`role`) | `series` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Forma de referência (`pqmode`) | `pf`, `qonly` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Controle externo de Q (`extQ`) | `true` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Controle externo de FP (`extFP`) | `true` |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 19 de 25 | Prioridade na saturação (`priority`) | `P`, `FP` |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 33 de 35 | Fases (`phases`) | `C` |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 33 de 35 | Prioridade na saturação (`priority`) | `FP` |
| dfilter | `dfilter` | 8 de 11 | Forma (`kind`) | `lpf` |
| dfilter | `dfilter` | 8 de 11 | Ordem (`order`) | `2` |
| dfilter | `dfilter` | 8 de 11 | hold (`hold`) | `true` |
| dintegrator | `dintegrator` | 1 de 5 | Tipo (`layout`) | `reset`, `reset-pause`, `wrap-pause`, `ext-limits` |
| Diodo | `diode` | 4 de 5 | Térmica (`thermal`) | `label` |
| Falta CC | `fault_dc` | 4 de 11 | conductors (`conductors`) | `PR` |
| Falta CC | `fault_dc` | 4 de 11 | faultType (`faultType`) | `pg`, `ng`, `pn`, `pm`, `pr`, `png` |
| IGBT | `igbt` | 2 de 5 | Nível do modelo (`level`) | `ideal` |
| IGBT | `igbt` | 2 de 5 | Térmica (`thermal`) | `label`, `none` |
| Linha CC | `line_dc` | 4 de 5 | lineModel (`lineModel`) | `pi` |
| Capacitor não linear | `nl_capacitor` | 1 de 2 | mode (`mode`) | `fn` |
| Indutor saturável | `sat_inductor` | 1 de 3 | mode (`mode`) | `table`, `fn` |
| DSP simulado | `sim_dsp` | 14 de 21 | Programa (`prog`) | `blackbox` |
| DSP simulado | `sim_dsp` | 14 de 21 | ADC: arredondamento (`adcRule`) | `floor` |
| DSP simulado | `sim_dsp` | 14 de 21 | DAC: arredondamento (`dacRule`) | `floor` |
| DSP simulado | `sim_dsp` | 14 de 21 | PWM: recarga do registrador (`pwmReload`) | `peak`, `immediate` |
| DSP simulado | `sim_dsp` | 14 de 21 | PWM: quantização (sinal, portadora, nenhuma) (`pwmQuant`) | `carrier`, `none` |
| Chave | `switch_nc` | 19 de 20 | Comando dos polos (`poleControl`) | `vector` |
| Transformador trifásico | `transformer3ph` | 29 de 41 | Neutro do terciário (Y) (`grounding3`) | `solid` |
| Transformador trifásico | `transformer3ph` | 29 de 41 | Defasagem (relógio, ×30°) (`clock`) | `0`, `1`, `2`, `3`, `4`, `6`, `7`, `8`, `9`, `10`, `11` |

## Todos os componentes

| Componente | Tipo | Modos | Rodados | No teste independente |
|---|---|---|---|---|
| αβ → abc | `ab2abc` | 4 | 4 | 4 |
| αβ0 → dq0 | `ab2dq` | 6 | 6 | 6 |
| abc → αβ | `abc2ab` | 4 | 4 | 4 |
| abc → dq | `abc2dq` | 8 | 8 | 8 |
| Folga (backlash) | `backlash` | 3 | 3 | 1 |
| Disjuntor CC | `breaker_dc` | 5 | 0 | 0 |
| capacitor3ph | `capacitor3ph` | 14 | 13 | 10 |
| Entrada numérica (comando) | `cmd_numeric` | 2 | 2 | 2 |
| Chave (comando) | `cmd_switch` | 2 | 2 | 2 |
| Comparador | `compare` | 4 | 4 | 3 |
| Estação conversora (fluxo) | `converter_station` | 8 | 8 | 4 |
| Contador | `counter` | 10 | 10 | 10 |
| Carga/gerador de potência constante (CA monofásico) | `cpl_ac1` | 25 | 19 | 19 |
| Carga/gerador de potência constante (CA trifásico) | `cpl_ac3` | 35 | 33 | 22 |
| Carga/gerador de potência constante | `cpl_dc` | 8 | 8 | 8 |
| Conversão de tipo (bool/int/real) | `datatype` | 8 | 8 | 5 |
| Tempo morto / tempo vivo | `deadtime` | 2 | 2 | 2 |
| dfilter | `dfilter` | 11 | 8 | 8 |
| dintegrator | `dintegrator` | 5 | 1 | 0 |
| Diodo | `diode` | 5 | 4 | 3 |
| Divisão | `divide` | 3 | 3 | 3 |
| dq0 → αβ0 | `dq2ab` | 6 | 6 | 6 |
| dq → abc | `dq2abc` | 8 | 8 | 8 |
| Detector de bordas / passagem por zero | `edge_detect` | 10 | 10 | 10 |
| Rede equivalente | `equivalent_grid` | 5 | 5 | 0 |
| Falta | `fault` | 23 | 23 | 14 |
| Falta CC | `fault_dc` | 11 | 4 | 4 |
| Filtro | `filter` | 11 | 11 | 11 |
| Leitura de arquivo | `from_file` | 4 | 4 | 4 |
| Sequenciador (FSM) | `fsm` | 3 | 3 | 3 |
| Gearbox (engrenagens) | `gearbox` | 6 | 6 | 5 |
| Medidor de harmônicas e THD | `harmonic_meter` | 16 | 16 | 16 |
| IGBT | `igbt` | 5 | 2 | 2 |
| inductor3ph | `inductor3ph` | 14 | 14 | 8 |
| Integrador | `integrator` | 5 | 5 | 3 |
| Fonte CA de corrente | `isine` | 2 | 2 | 2 |
| Fonte CA de corrente bifásica | `isine2p` | 5 | 5 | 5 |
| Fonte CA de corrente bifásica controlada | `isine2pc` | 3 | 3 | 3 |
| Fonte CA de corrente trifásica | `isine3p` | 2 | 2 | 2 |
| Latch SR | `latch` | 13 | 13 | 7 |
| Linha de transmissão | `line` | 18 | 18 | 0 |
| Linha CC | `line_dc` | 5 | 4 | 0 |
| Lógica (E/OU/XOU...) | `logic` | 5 | 5 | 5 |
| Tabela de consulta 1-D / 2-D | `lut` | 10 | 10 | 10 |
| Função matemática | `mathfn` | 17 | 17 | 17 |
| Mínimo / máximo | `minmax` | 2 | 2 | 2 |
| MOSFET | `mosfet` | 5 | 5 | 3 |
| Capacitor não linear | `nl_capacitor` | 2 | 1 | 1 |
| Resistor não linear (tabela) | `nl_resistor` | 2 | 2 | 2 |
| Espaço de estados não linear | `nlss` | 8 | 8 | 8 |
| Amp-op | `opamp` | 2 | 2 | 2 |
| Controlador PI / PID | `pid` | 14 | 14 | 14 |
| PLL (sincronismo com a rede) | `pll` | 12 | 12 | 12 |
| PWL / degraus | `points` | 2 | 2 | 1 |
| Medidor de potência | `power_meter` | 14 | 14 | 14 |
| Separador de potências | `power_split` | 7 | 7 | 7 |
| Pulso | `pulse` | 2 | 2 | 1 |
| Arranjo fotovoltaico | `pv_generator` | 2 | 2 | 2 |
| Arranjo fotovoltaico (entradas G e T) | `pv_generatorc` | 2 | 2 | 2 |
| PWM | `pwm` | 5 | 5 | 4 |
| Sinal aleatório | `random` | 2 | 2 | 2 |
| Limitador de derivada | `rate_limiter` | 3 | 3 | 1 |
| Relé (histerese) | `relay` | 3 | 3 | 1 |
| resistor3ph | `resistor3ph` | 14 | 14 | 8 |
| Valor eficaz / média | `rms_mean` | 11 | 11 | 8 |
| Amostrar e reter por disparo | `sample_hold` | 5 | 5 | 4 |
| Indutor saturável | `sat_inductor` | 3 | 1 | 1 |
| Seletor de elementos | `selector` | 2 | 2 | 2 |
| Fonte shunt de corrente (RMS) | `sep_shunt_current` | 2 | 2 | 2 |
| Fonte shunt de tensão (RMS) | `sep_shunt_voltage` | 2 | 2 | 1 |
| Chave de sinal | `sigswitch` | 6 | 6 | 6 |
| DSP simulado | `sim_dsp` | 21 | 14 | 13 |
| Seno | `sine` | 2 | 2 | 1 |
| Soma | `sum` | 2 | 2 | 1 |
| Chave | `switch` | 20 | 20 | 13 |
| Chave | `switch_nc` | 20 | 19 | 15 |
| Tiristor (SCR) | `thyristor` | 2 | 2 | 1 |
| Temporizador lógico | `timer` | 7 | 7 | 7 |
| Transformador / indutores acoplados | `transformer` | 3 | 3 | 2 |
| Transformador (3 enrolamentos) | `transformer3` | 2 | 2 | 1 |
| Transformador trifásico | `transformer3ph` | 41 | 29 | 21 |
| Transformador (4 enrolamentos) | `transformer4` | 2 | 2 | 2 |
| Transformador (5 enrolamentos) | `transformer5` | 2 | 2 | 2 |
| Transformador (6 enrolamentos) | `transformer6` | 2 | 2 | 2 |
| Enrolar / desenrolar ângulo | `unwrap` | 5 | 5 | 3 |
| Regulador de tensão | `voltage_regulator` | 13 | 13 | 13 |
| Fonte CA de tensão | `vsine` | 2 | 2 | 2 |
| Fonte CA de tensão bifásica | `vsine2p` | 5 | 5 | 5 |
| Fonte CA de tensão bifásica controlada | `vsine2pc` | 3 | 3 | 3 |
| Fonte senoidal trifásica | `vsine3` | 2 | 2 | 1 |
| Fonte CA de tensão trifásica | `vsine3p` | 2 | 2 | 2 |
| Máquina síncrona de campo externo | `wfsm` | 2 | 2 | 1 |
