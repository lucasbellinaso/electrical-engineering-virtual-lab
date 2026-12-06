// Example circuits of the visual editor: plain SPICE netlists (title, cards, .model, analysis cards, optional `* @kind` lines) that the
// editor opens like any other netlist file (automatic layout, one undo entry). Names live in locales.json as `ex.<id>`.
// `* @probe <id> v|i` marks what the transient / AC figures plot (V(C1), I(R1)).
// tests/editor-examples.test.mjs checks that each one parses without errors and that its analysis runs.
export const EXAMPLES = Object.freeze([
  {id: 'rc-lowpass', analysis: 'ac', text: `RC low-pass filter, fc = 1/(2 pi R C) = 1.59 kHz
V1 N001 0 DC 0 AC 1 0
R1 N001 N002 1k
C1 N002 0 100n
* @probe C1 v
.ac dec 20 10 100k
.end
`},
  {id: 'divider-meters', analysis: 'op', text: `Voltage divider with meters
V1 N001 0 DC 12
R1 N001 N002 2k
R2 N002 N003 1k
VAM1 N003 0 DC 0
RVP1 N002 0 1t
RVM1 N001 N002 1t
* @kind RVP1 vprobe
* @kind RVM1 voltmeter
* @kind VAM1 ammeter
.end
`},
  {id: 'rectifier', analysis: 'tran', text: `Half-wave rectifier with filter capacitor
V1 N001 0 SIN(0 5 60 0 0 0)
D1 N001 N002 D1_m
.model D1_m D(IS=1e-14 N=1)
C1 N002 0 100u
R1 N002 0 1k
* @probe C1 v
* @probe D1 i
.tran 100u 50m
.end
`},
  {id: 'rlc-step', analysis: 'tran', text: `Series RLC driven by a pulse (underdamped ringing)
V1 N001 0 PULSE(0 5 0 1u 1u 5m 10m)
R1 N001 N002 50
L1 N002 N003 10m
C1 N003 0 1u
* @probe C1 v
* @probe R1 i
.tran 2u 5m
.end
`},
  {id: 'bjt-bias', analysis: 'op', text: `NPN fixed-bias stage (Ic = BF Ib)
V1 N001 0 DC 12
R1 N001 N002 470k
R2 N001 N003 2.2k
Q1 N003 N002 0 Q1_m
.model Q1_m NPN(IS=1e-14 BF=100 BR=1)
.end
`},
  {id: 'opamp-inverting', analysis: 'op', text: `Inverting amplifier, gain = -R2/R1 = -10
V1 N001 0 DC 1
R1 N001 N002 1k
R2 N002 N003 10k
E1 N003 0 0 N002 1e6
.end
`},
  {id: 'zener-regulator', analysis: 'op', text: `Zener shunt regulator (BV = 5.1 V, IBV = 5 mA)
V1 N001 0 DC 12
R1 N001 N002 330
D1 0 N002 DZ_m
.model DZ_m D(IS=1e-14 N=1 BV=5.1 IBV=5m)
R2 N002 0 1k
RVP1 N002 0 1t
* @kind RVP1 vprobe
.end
`},
  {id: 'transformer', analysis: 'tran', text: `Transformer 1:2 (L1 = 1 H, L2 = 4 H, k = 0.9999) with a resistive load
V1 N001 0 SIN(0 1 1k 0 0 0)
R1 N001 N002 1
K1 L1_K1 L2_K1 0.9999
L1_K1 N002 0 1
L2_K1 N003 0 4
R2 N003 0 1k
* @probe R1 v
* @probe R2 v
.tran 10u 5m
.end
`},
  {id: 'switch', analysis: 'tran', text: `Buck converter: 12 V to about 6 V, 50 kHz, duty 50 percent, switch driven by a PULSE gate
V1 N001 0 DC 12
V2 N002 0 PULSE(0 5 0 100n 100n 9.9u 20u)
S1 N001 N003 N002 0 S1_m
.model S1_m SW(VT=2.5 VH=0.1 RON=50m ROFF=1meg)
D1 0 N003 D1_m
.model D1_m D(IS=1e-14 N=1 CJO=50p)
L1 N003 N004 100u
C1 N004 0 100u
R1 N004 0 5
* @probe R1 v
.tran 100n 3m
.end
`},
  {id: 'dependent', analysis: 'op', text: `Dependent sources: VCVS gain 5 and CCCS sensing the current of R1
V1 N001 0 DC 2
R1 N001 N002 1k
VS_F1 N002 0 DC 0
E1 N003 0 N001 0 5
R2 N003 0 1k
F1 0 N004 VS_F1 3
R3 N004 0 1k
.end
`},
  {id: 'lab-bjt-emitter', analysis: 'tran', text: `Laboratorio TBJ: amplificador emissor-comum com resistor de emissor e capacitores de acoplamento (preset e2)
VCC vcc 0 DC 20
RB vcc base 470k
RC vcc collector 2.2k
RE emitter 0 560
Q1 collector base emitter QLAB
VS source 0 SIN(0 1m 1k)
CIN source base 10u
CE emitter 0 470u
COUT collector output 10u
RO output 0 1k
.model QLAB NPN(IS=1e-14 BF=120 BR=1 NF=1 VAF=100)
* @probe COUT v
* @probe RC v
.tran 2.5u 8m 3m
.end
`},
  {id: 'lab-bjt-pnp', analysis: 'tran', text: `Laboratorio TBJ: amplificador PNP com polarizacao por divisor (preset e7)
VCC vcc 0 DC -18
R1 vcc base 47k
R2 base 0 10k
RC collector 0 2.4k
RE emitter 0 1.1k
Q1 collector base emitter QLAB
VS source 0 SIN(0 1m 1k)
CIN source base 10u
CE emitter vcc 470u
COUT collector output 10u
RO output 0 10k
.model QLAB PNP(IS=1e-14 BF=120 BR=1 NF=1 VAF=100)
* @probe COUT v
* @probe RC v
.tran 2.5u 8m 3m
.end
`},
  {id: 'lab-fet-mosfet', analysis: 'tran', text: `Laboratorio FET: MOSFET canal N em fonte comum com divisor e bypass (preset e6)
VDD vdd 0 DC 24
R1 vdd gate 10Meg
R2 gate 0 6.8Meg
RD vdd drain 2.2k
RS source 0 1k
CS source 0 470u
M1 drain gate source source MLAB
VS input 0 SIN(0 10m 1k)
CIN input gate 10n
COUT drain output 10n
RO output 0 10k
.model MLAB NMOS(Level=1 VTO=3 KP=600u Lambda=0.02)
* @probe COUT v
* @probe RD v
.tran 2.5u 8m 3m
.end
`},
  {id: 'lab-fet-depletion', analysis: 'tran', text: `Laboratorio FET: MOSFET de deplecao canal N em autopolarizacao (preset e5 adaptado)
VDD vdd 0 DC 18
RG gate 0 10Meg
RD vdd drain 1.8k
RS source 0 750
CS source 0 470u
M1 drain gate source source MLAB
VS input 0 SIN(0 10m 1k)
CIN input gate 10n
COUT drain output 10n
RO output 0 10k
.model MLAB NMOS(Level=1 VTO=-3 KP=330u Lambda=0.01)
* @probe COUT v
* @probe RD v
.tran 2.5u 8m 3m
.end
`}
]);
