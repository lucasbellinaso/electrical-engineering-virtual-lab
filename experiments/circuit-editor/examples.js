// Example circuits of the visual editor: plain SPICE netlists (title, cards, .model, analysis cards, optional `* @kind` lines) that the
// editor opens like any other netlist file (automatic layout, one undo entry). Names live in locales.json as `ex.<id>`.
// `* @probe <id> v|i` marks what the transient / AC figures plot (V(C1), I(R1)).
// tests/editor-examples.test.mjs checks that each one parses without errors and that its analysis runs.
export const DIVIDER_ID = "voltage-divider";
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
RVM2 N002 0 1t
RVM1 N001 N002 1t
* @kind RVM2 voltmeter
* @kind RVM1 voltmeter style=differential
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
RVM1 N002 0 1t
* @kind RVM1 voltmeter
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
  {id: 'controlled-sources', analysis: 'op', text: `Signal-controlled sources (gains 5 V/V, 3 A/A and 1k V/A)
V1 N001 0 DC 2
R1 N001 N002 1k
VAM1 N002 0 DC 0
HVAM1_o iR1 0 VAM1 1
RVM1 N001 0 1t
ERVM1_o vin 0 N001 0 1
E1 N003 0 vin 0 5
R3 N003 0 1k
FG1 0 N004 VAM1 3
R4 N004 0 1k
R2 ip_R2 N005 2k
VIP_R2 N001 ip_R2 DC 0
R5 N005 0 2k
HE2 N006 0 VIP_R2 1k
R6 N006 0 1k
* @kind VAM1 ammeter style=arrow name=iR1
* @kind RVM1 voltmeter style=name name=vin
* @kind E1 vcontrolled style=name signal=vin
* @kind G1 icontrolled style=name signal=iR1
* @kind E2 vcontrolled style=name signal=I(R2)
* @probe R2 i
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
`},
  // Smooth logic gates (vs > 0) with a first-order lag1 Delay per gate: an ANALOG approximation of a latch / flip-flop, not event-driven
  // digital logic (docs/VISUAL-EDITOR.md, "Latches e flip-flops por portas suavizadas"); .nodeset picks the initial state. The SR latch carries
  // a hand-drawn layout (cross-coupled NOR gates); the flip-flop uses the automatic layout.
  {id: 'logic-sr-latch', analysis: 'tran', text: `SR latch: two smooth NOR gates (vs = 0.1 V, 5 V logic) with lag1 delays tpd = 1 us; set, hold, reset, hold, S = R = 1
VS s 0 PWL(0 0 10u 0 10.1u 5 20u 5 20.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)
VR r 0 PWL(0 0 35u 0 35.1u 5 45u 5 45.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)
E1 N001 0 VALUE={5*(0.5-0.5*tanh((v(r)-2.5)/0.1))*(0.5-0.5*tanh((v(qb)-2.5)/0.1))}
E2 q 0 LAPLACE {v(N001)} = {(1)/(0.0000014426950408889634*s+1)}
E3 N002 0 VALUE={5*(0.5-0.5*tanh((v(q)-2.5)/0.1))*(0.5-0.5*tanh((v(s)-2.5)/0.1))}
E4 qb 0 LAPLACE {v(N002)} = {(1)/(0.0000014426950408889634*s+1)}
* @block E1 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E2 math_delay T=0.000001 form=lag1
* @block E3 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E4 math_delay T=0.000001 form=lag1
* @pos VR 180 -110 r0
* @pos VS 180 70 r0
* @pos E1 300 -100 r0
* @pos E2 380 -100 r0
* @pos E3 300 60 r0
* @pos E4 380 60 r0
* @ground GND1 190 -30 r0
* @ground GND2 190 150 r0
* @label LBL1 q 520 -100 r0
* @label LBL2 qb 520 60 r0
* @label LBL3 r 160 -110 r180
* @label LBL4 s 160 70 r180
* @junction J1 460 -100
* @junction J2 480 60
* @wire W1 VR.plus E1.in1 200 -110 300 -110
* @wire W2 VR.minus GND1.gnd 200 -50 200 -30
* @wire W3 VS.plus E3.in2 200 70 300 70
* @wire W4 VS.minus GND2.gnd 200 130 200 150
* @wire W5 E1.out E2.in1 360 -100 380 -100
* @wire W6 E3.out E4.in1 360 60 380 60
* @wire W7 J1 LBL1.p 460 -100 520 -100
* @wire W8 J2 LBL2.p 480 60 520 60
* @wire W9 J1 E3.in1 460 -100 460 -30 280 -30 280 50 300 50
* @wire W10 J2 E1.in2 480 60 480 -60 270 -60 270 -90 300 -90
* @wire W11 VR.plus LBL3.p 200 -110 160 -110
* @wire W12 VS.plus LBL4.p 200 70 160 70
* @wire W13 E2.out J1 440 -100 460 -100
* @wire W14 E4.out J2 440 60 480 60
* @probe VS v
* @probe VR v
* @probe LBL1 v
* @probe LBL2 v
.nodeset V(q)=0 V(qb)=5
.tran 0.1u 100u
.end
`},
  {id: 'logic-d-flipflop', analysis: 'tran', text: `Master-slave D flip-flop, rising edge: smooth gates (vs = 0.1 V, 5 V logic) with lag1 delays tpd = 1 us
VCLK clk 0 PULSE(0 5 20u 0.1u 0.1u 19.9u 40u)
VD d 0 PWL(0 0 30u 0 30.1u 5 110u 5 110.1u 0 135u 0 135.1u 5 145u 5 145.1u 0)
E1 clkn_g 0 VALUE={5*(0.5-0.5*tanh((v(clk)-2.5)/0.1))}
E2 clkn 0 LAPLACE {v(clkn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E3 mdn_g 0 VALUE={5*(0.5-0.5*tanh((v(d)-2.5)/0.1))}
E4 mdn 0 LAPLACE {v(mdn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E5 ms_g 0 VALUE={5*(0.5+0.5*tanh((v(d)-2.5)/0.1))*(0.5+0.5*tanh((v(clkn)-2.5)/0.1))}
E6 ms 0 LAPLACE {v(ms_g)} = {(1)/(0.0000014426950408889634*s+1)}
E7 mr_g 0 VALUE={5*(0.5+0.5*tanh((v(mdn)-2.5)/0.1))*(0.5+0.5*tanh((v(clkn)-2.5)/0.1))}
E8 mr 0 LAPLACE {v(mr_g)} = {(1)/(0.0000014426950408889634*s+1)}
E9 qm_g 0 VALUE={5*(0.5-0.5*tanh((v(mr)-2.5)/0.1))*(0.5-0.5*tanh((v(qmb)-2.5)/0.1))}
E10 qm 0 LAPLACE {v(qm_g)} = {(1)/(0.0000014426950408889634*s+1)}
E11 qmb_g 0 VALUE={5*(0.5-0.5*tanh((v(ms)-2.5)/0.1))*(0.5-0.5*tanh((v(qm)-2.5)/0.1))}
E12 qmb 0 LAPLACE {v(qmb_g)} = {(1)/(0.0000014426950408889634*s+1)}
E13 sdn_g 0 VALUE={5*(0.5-0.5*tanh((v(qm)-2.5)/0.1))}
E14 sdn 0 LAPLACE {v(sdn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E15 ss_g 0 VALUE={5*(0.5+0.5*tanh((v(qm)-2.5)/0.1))*(0.5+0.5*tanh((v(clk)-2.5)/0.1))}
E16 ss 0 LAPLACE {v(ss_g)} = {(1)/(0.0000014426950408889634*s+1)}
E17 sr_g 0 VALUE={5*(0.5+0.5*tanh((v(sdn)-2.5)/0.1))*(0.5+0.5*tanh((v(clk)-2.5)/0.1))}
E18 sr 0 LAPLACE {v(sr_g)} = {(1)/(0.0000014426950408889634*s+1)}
E19 q_g 0 VALUE={5*(0.5-0.5*tanh((v(sr)-2.5)/0.1))*(0.5-0.5*tanh((v(qb)-2.5)/0.1))}
E20 q 0 LAPLACE {v(q_g)} = {(1)/(0.0000014426950408889634*s+1)}
E21 qb_g 0 VALUE={5*(0.5-0.5*tanh((v(ss)-2.5)/0.1))*(0.5-0.5*tanh((v(q)-2.5)/0.1))}
E22 qb 0 LAPLACE {v(qb_g)} = {(1)/(0.0000014426950408889634*s+1)}
* @block E1 logic_not high=5 low=0 vs=0.1
* @block E2 math_delay T=0.000001 form=lag1
* @block E3 logic_not high=5 low=0 vs=0.1
* @block E4 math_delay T=0.000001 form=lag1
* @block E5 logic_and inputs=2 high=5 low=0 vs=0.1
* @block E6 math_delay T=0.000001 form=lag1
* @block E7 logic_and inputs=2 high=5 low=0 vs=0.1
* @block E8 math_delay T=0.000001 form=lag1
* @block E9 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E10 math_delay T=0.000001 form=lag1
* @block E11 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E12 math_delay T=0.000001 form=lag1
* @block E13 logic_not high=5 low=0 vs=0.1
* @block E14 math_delay T=0.000001 form=lag1
* @block E15 logic_and inputs=2 high=5 low=0 vs=0.1
* @block E16 math_delay T=0.000001 form=lag1
* @block E17 logic_and inputs=2 high=5 low=0 vs=0.1
* @block E18 math_delay T=0.000001 form=lag1
* @block E19 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E20 math_delay T=0.000001 form=lag1
* @block E21 logic_nor inputs=2 high=5 low=0 vs=0.1
* @block E22 math_delay T=0.000001 form=lag1
* @pos VCLK 190 -20 r0
* @pos VD 360 -20 r0
* @pos E1 210 -150 r270
* @pos E2 210 -340 r270
* @pos E3 380 -150 r270
* @pos E4 380 -340 r270
* @pos E5 60 -190 r180
* @pos E6 -130 -190 r180
* @pos E7 220 -530 r270
* @pos E8 220 -720 r270
* @pos E9 230 -910 r270
* @pos E10 230 -1100 r270
* @pos E11 20 -670 r180
* @pos E12 50 -820 r270
* @pos E13 230 -1290 r270
* @pos E14 230 -1480 r270
* @pos E15 40 -460 r270
* @pos E16 -130 -520 r90
* @pos E17 60 -1070 r90
* @pos E18 -100 -1010 r180
* @pos E19 -290 -1020 r180
* @pos E20 -480 -1020 r180
* @pos E21 -330 -740 r90
* @pos E22 -180 -840 r0
* @pos RVM1 70 -1310 r90
* @pos RVM2 -680 -1040 r90
* @ground GND1 200 70 r0
* @ground GND2 370 70 r0
* @label LBL1 clk 230 -150 r0
* @label LBL2 clk 50 -440 r90
* @label LBL3 clk 50 -1090 r270
* @label LBL4 d 400 -150 r0
* @label LBL5 d 80 -180 r0
* @label LBL6 clkn_g 190 -210 r180
* @label LBL7 clkn 190 -400 r180
* @label LBL8 clkn 60 -220 r270
* @label LBL9 mdn_g 360 -210 r180
* @label LBL10 mdn 380 -420 r270
* @label LBL11 mdn 190 -530 r180
* @label LBL12 ms_g 0 -210 r270
* @label LBL13 ms -210 -190 r180
* @label LBL14 ms 40 -660 r0
* @label LBL15 mr_g 200 -590 r180
* @label LBL16 mr 200 -780 r180
* @label LBL17 qm_g 210 -970 r180
* @label LBL18 qmb 240 -890 r90
* @label LBL19 qmb 50 -900 r270
* @label LBL20 qm 70 -1270 r90
* @label LBL21 qm 40 -680 r0
* @label LBL22 qm 30 -440 r90
* @label LBL23 qmb_g -60 -670 r180
* @label LBL24 qmb_g 50 -800 r90
* @label LBL25 sdn_g 210 -1350 r180
* @label LBL26 sdn 230 -1560 r270
* @label LBL27 sdn 70 -1090 r270
* @label LBL28 ss_g 40 -540 r270
* @label LBL29 ss -130 -440 r90
* @label LBL30 ss -320 -760 r270
* @label LBL31 sr_g 80 -1010 r0
* @label LBL32 sr -160 -1030 r270
* @label LBL33 q_g -350 -1040 r270
* @label LBL34 qb -270 -1030 r0
* @label LBL35 qb -100 -840 r0
* @label LBL36 q -540 -1040 r270
* @label LBL37 q -340 -760 r270
* @label LBL38 qb_g -330 -660 r90
* @label LBL39 qb_g -200 -840 r180
* @wire W1 VCLK.minus GND1.gnd 210 40 210 70
* @wire W2 VD.minus GND2.gnd 380 40 380 70
* @wire W3 VCLK.plus E1.in1 210 -20 210 -150
* @wire W4 E1.in1 LBL1.p 210 -150 230 -150
* @wire W5 E15.in2 LBL2.p 50 -460 50 -440
* @wire W6 E17.in2 LBL3.p 50 -1070 50 -1090
* @wire W7 VD.plus E3.in1 380 -20 380 -150
* @wire W8 E3.in1 LBL4.p 380 -150 400 -150
* @wire W9 E5.in1 LBL5.p 60 -180 80 -180
* @wire W10 E1.out E2.in1 210 -210 210 -340
* @wire W11 E1.out LBL6.p 210 -210 190 -210
* @wire W12 E2.out E7.in2 210 -400 210 -520 230 -520 230 -530
* @wire W13 E2.out LBL7.p 210 -400 190 -400
* @wire W14 E5.in2 LBL8.p 60 -200 60 -220
* @wire W15 E3.out E4.in1 380 -210 380 -340
* @wire W16 E3.out LBL9.p 380 -210 360 -210
* @wire W17 E4.out LBL10.p 380 -400 380 -420
* @wire W18 E7.in1 LBL11.p 210 -530 190 -530
* @wire W19 E5.out E6.in1 0 -190 -130 -190
* @wire W20 E5.out LBL12.p 0 -190 0 -210
* @wire W21 E6.out LBL13.p -190 -190 -210 -190
* @wire W22 E11.in1 LBL14.p 20 -660 40 -660
* @wire W23 E7.out E8.in1 220 -590 220 -720
* @wire W24 E7.out LBL15.p 220 -590 200 -590
* @wire W25 E8.out E9.in1 220 -780 220 -910
* @wire W26 E8.out LBL16.p 220 -780 200 -780
* @wire W27 E9.out E10.in1 230 -970 230 -1100
* @wire W28 E9.out LBL17.p 230 -970 210 -970
* @wire W29 E9.in2 LBL18.p 240 -910 240 -890
* @wire W30 E12.out LBL19.p 50 -880 50 -900
* @wire W31 E10.out E13.in1 230 -1160 230 -1290
* @wire W32 E13.in1 RVM1.p 230 -1290 70 -1290
* @wire W33 RVM1.p LBL20.p 70 -1290 70 -1270
* @wire W34 E11.in2 LBL21.p 20 -680 40 -680
* @wire W35 E15.in1 LBL22.p 30 -460 30 -440
* @wire W36 E11.out LBL23.p -40 -670 -60 -670
* @wire W37 E12.in1 LBL24.p 50 -820 50 -800
* @wire W38 E13.out E14.in1 230 -1350 230 -1480
* @wire W39 E13.out LBL25.p 230 -1350 210 -1350
* @wire W40 E14.out LBL26.p 230 -1540 230 -1560
* @wire W41 E17.in1 LBL27.p 70 -1070 70 -1090
* @wire W42 E15.out E16.in1 40 -520 -130 -520
* @wire W43 E15.out LBL28.p 40 -520 40 -540
* @wire W44 E16.out LBL29.p -130 -460 -130 -440
* @wire W45 E21.in1 LBL30.p -320 -740 -320 -760
* @wire W46 E17.out E18.in1 60 -1010 -100 -1010
* @wire W47 E17.out LBL31.p 60 -1010 80 -1010
* @wire W48 E18.out E19.in1 -160 -1010 -290 -1010
* @wire W49 E18.out LBL32.p -160 -1010 -160 -1030
* @wire W50 E19.out E20.in1 -350 -1020 -480 -1020
* @wire W51 E19.out LBL33.p -350 -1020 -350 -1040
* @wire W52 E19.in2 LBL34.p -290 -1030 -270 -1030
* @wire W53 E22.out LBL35.p -120 -840 -100 -840
* @wire W54 E20.out RVM2.p -540 -1020 -680 -1020
* @wire W55 E20.out LBL36.p -540 -1020 -540 -1040
* @wire W56 E21.in2 LBL37.p -340 -740 -340 -760
* @wire W57 E21.out LBL38.p -330 -680 -330 -660
* @wire W58 E22.in1 LBL39.p -180 -840 -200 -840
* @probe VCLK v
* @probe VD v
RVM1 qm 0 1t
RVM2 q 0 1t
* @kind RVM1 voltmeter
* @kind RVM2 voltmeter
.nodeset V(qm)=0 V(qmb)=5 V(q)=0 V(qb)=5 V(qm_g)=0 V(qmb_g)=5 V(q_g)=0 V(qb_g)=5
.tran 0.1u 240u
.end
`},
  // The same latch and flip-flop as ready-made blocks of the Logic palette (Latch, Flip-flop: analog-sequential.js). The block is ONE X instance
  // of the generated .subckt (the same smooth gates and lag1 delays as the two examples above, which stay as the "inside" view); Q0 is the
  // .nodeset inside the subcircuit. tests/logic-latch-flipflop-blocks.test.mjs checks that they switch at the same instants as the gate examples.
  {id: 'logic-latch-block', analysis: 'tran', text: `SR latch block: the Latch (SR) of the Logic palette, 5 V logic, vs = 0.1 V, tpd = 1 us; set, hold, reset, hold, S = R = 1 (same circuit as the gate example)
VS s 0 PWL(0 0 10u 0 10.1u 5 20u 5 20.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)
VR r 0 PWL(0 0 35u 0 35.1u 5 45u 5 45.1u 0 60u 0 60.1u 5 70u 5 70.1u 0)
X1 s r q qn EEVL_SRLATCH_087F9E33
RVM1 q 0 1t
RVM2 qn 0 1t
.subckt EEVL_SRLATCH_087F9E33 s r q qn
* EEVL SR latch: smooth gates (vs=0.1 V) + lag1 delay tpd=0.000001 s per stage; Q0=low. Generated from the editor block: edit the block, not this text.
E1 eevl_q_g 0 VALUE={5*(0.5-0.5*tanh((v(r)-2.5)/0.1))*(0.5-0.5*tanh((v(qn)-2.5)/0.1))}
E2 q 0 LAPLACE {v(eevl_q_g)} = {(1)/(0.0000014426950408889634*s+1)}
E3 eevl_qn_g 0 VALUE={5*(0.5-0.5*tanh((v(s)-2.5)/0.1))*(0.5-0.5*tanh((v(q)-2.5)/0.1))}
E4 qn 0 LAPLACE {v(eevl_qn_g)} = {(1)/(0.0000014426950408889634*s+1)}
.nodeset V(q)=0 V(qn)=5 V(eevl_q_g)=0 V(eevl_qn_g)=5
.ends EEVL_SRLATCH_087F9E33
* @pos VS 120 -70 r0
* @pos VR 180 50 r0
* @pos X1 300 0 r0
* @pos RVM1 420 -70 r0
* @pos RVM2 420 50 r0
* @ground GND1 130 10 r0
* @ground GND2 190 130 r0
* @label LBL1 s 100 -70 r180
* @label LBL2 r 100 50 r180
* @label LBL3 q 480 -10 r0
* @label LBL4 qn 480 10 r0
* @block X1 logic_latch high=5 vs=0.1
* @kind RVM1 voltmeter
* @kind RVM2 voltmeter
* @probe VS v
* @probe VR v
* @junction J1 400 -10
* @junction J2 400 10
* @wire W1 VS.plus X1.s 140 -70 260 -70 260 -10 300 -10
* @wire W2 VS.plus LBL1.p 140 -70 100 -70
* @wire W3 VS.minus GND1.gnd 140 -10 140 10
* @wire W4 VR.plus X1.r 200 50 200 10 300 10
* @wire W5 VR.plus LBL2.p 200 50 100 50
* @wire W6 VR.minus GND2.gnd 200 110 200 130
* @wire W7 J1 RVM1.p 400 -10 400 -70 440 -70
* @wire W8 J1 LBL3.p 400 -10 480 -10
* @wire W9 J2 RVM2.p 400 10 400 50 440 50
* @wire W10 J2 LBL4.p 400 10 480 10
* @wire W11 X1.q J1 380 -10 400 -10
* @wire W12 X1.qn J2 380 10 400 10
.tran 0.1u 100u
.end
`},
  {id: 'logic-flipflop-block', analysis: 'tran', text: `Flip-flop block (D, rising edge) of the Logic palette, 5 V logic, vs = 0.1 V, tpd = 1 us (same circuit as the gate example)
VCLK clk 0 PULSE(0 5 20u 0.1u 0.1u 19.9u 40u)
VD d 0 PWL(0 0 30u 0 30.1u 5 110u 5 110.1u 0 135u 0 135.1u 5 145u 5 145.1u 0)
X1 d clk q qn EEVL_DFF_8CB892F6
RVM1 q 0 1t
.subckt EEVL_DFF_8CB892F6 d clk q qn
* EEVL D flip-flop, rising edge: smooth gates (vs=0.1 V) + lag1 delay tpd=0.000001 s per stage; Q0=low. Generated from the editor block: edit the block, not this text.
E1 eevl_clkn_g 0 VALUE={5*(0.5-0.5*tanh((v(clk)-2.5)/0.1))}
E2 eevl_clkn 0 LAPLACE {v(eevl_clkn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E3 eevl_mdn_g 0 VALUE={5*(0.5-0.5*tanh((v(d)-2.5)/0.1))}
E4 eevl_mdn 0 LAPLACE {v(eevl_mdn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E5 eevl_ms_g 0 VALUE={5*(0.5+0.5*tanh((v(d)-2.5)/0.1))*(0.5+0.5*tanh((v(eevl_clkn)-2.5)/0.1))}
E6 eevl_ms 0 LAPLACE {v(eevl_ms_g)} = {(1)/(0.0000014426950408889634*s+1)}
E7 eevl_mr_g 0 VALUE={5*(0.5+0.5*tanh((v(eevl_mdn)-2.5)/0.1))*(0.5+0.5*tanh((v(eevl_clkn)-2.5)/0.1))}
E8 eevl_mr 0 LAPLACE {v(eevl_mr_g)} = {(1)/(0.0000014426950408889634*s+1)}
E9 eevl_qm_g 0 VALUE={5*(0.5-0.5*tanh((v(eevl_mr)-2.5)/0.1))*(0.5-0.5*tanh((v(eevl_qmb)-2.5)/0.1))}
E10 eevl_qm 0 LAPLACE {v(eevl_qm_g)} = {(1)/(0.0000014426950408889634*s+1)}
E11 eevl_qmb_g 0 VALUE={5*(0.5-0.5*tanh((v(eevl_ms)-2.5)/0.1))*(0.5-0.5*tanh((v(eevl_qm)-2.5)/0.1))}
E12 eevl_qmb 0 LAPLACE {v(eevl_qmb_g)} = {(1)/(0.0000014426950408889634*s+1)}
E13 eevl_sdn_g 0 VALUE={5*(0.5-0.5*tanh((v(eevl_qm)-2.5)/0.1))}
E14 eevl_sdn 0 LAPLACE {v(eevl_sdn_g)} = {(1)/(0.0000014426950408889634*s+1)}
E15 eevl_ss_g 0 VALUE={5*(0.5+0.5*tanh((v(eevl_qm)-2.5)/0.1))*(0.5+0.5*tanh((v(clk)-2.5)/0.1))}
E16 eevl_ss 0 LAPLACE {v(eevl_ss_g)} = {(1)/(0.0000014426950408889634*s+1)}
E17 eevl_sr_g 0 VALUE={5*(0.5+0.5*tanh((v(eevl_sdn)-2.5)/0.1))*(0.5+0.5*tanh((v(clk)-2.5)/0.1))}
E18 eevl_sr 0 LAPLACE {v(eevl_sr_g)} = {(1)/(0.0000014426950408889634*s+1)}
E19 eevl_q_g 0 VALUE={5*(0.5-0.5*tanh((v(eevl_sr)-2.5)/0.1))*(0.5-0.5*tanh((v(qn)-2.5)/0.1))}
E20 q 0 LAPLACE {v(eevl_q_g)} = {(1)/(0.0000014426950408889634*s+1)}
E21 eevl_qn_g 0 VALUE={5*(0.5-0.5*tanh((v(eevl_ss)-2.5)/0.1))*(0.5-0.5*tanh((v(q)-2.5)/0.1))}
E22 qn 0 LAPLACE {v(eevl_qn_g)} = {(1)/(0.0000014426950408889634*s+1)}
.nodeset V(eevl_qm)=0 V(eevl_qmb)=5 V(eevl_qm_g)=0 V(eevl_qmb_g)=5 V(q)=0 V(qn)=5 V(eevl_q_g)=0 V(eevl_qn_g)=5
.ends EEVL_DFF_8CB892F6
* @pos VCLK 180 50 r0
* @pos VD 120 -70 r0
* @pos X1 300 0 r0
* @pos RVM1 420 -70 r0
* @ground GND1 190 130 r0
* @ground GND2 130 10 r0
* @label LBL1 clk 100 50 r180
* @label LBL2 d 100 -70 r180
* @label LBL3 q 480 -10 r0
* @label LBL4 qn 480 10 r0
* @block X1 logic_flipflop high=5 vs=0.1
* @kind RVM1 voltmeter
* @probe VCLK v
* @probe VD v
* @junction J1 400 -10
* @wire W1 VD.plus X1.d 140 -70 260 -70 260 -10 300 -10
* @wire W2 VD.plus LBL2.p 140 -70 100 -70
* @wire W3 VD.minus GND2.gnd 140 -10 140 10
* @wire W4 VCLK.plus X1.clk 200 50 200 10 300 10
* @wire W5 VCLK.plus LBL1.p 200 50 100 50
* @wire W6 VCLK.minus GND1.gnd 200 110 200 130
* @wire W7 J1 RVM1.p 400 -10 400 -70 440 -70
* @wire W8 J1 LBL3.p 400 -10 480 -10
* @wire W9 X1.qn LBL4.p 380 10 480 10
* @wire W10 X1.q J1 380 -10 400 -10
.tran 0.1u 240u
.end
`}
]);
