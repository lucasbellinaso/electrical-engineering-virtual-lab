import test from 'node:test';
import assert from 'node:assert/strict';
import {convertLtspiceAscToNetlist, decodeAscBytes, LtspiceAscError} from '../assets/js/editor/domains/ltspice-asc.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {DIODE_DEFAULTS} from '../assets/js/circuits/diode-model.js';

const fetAsc = `Version 4
SHEET 1 880 680
WIRE 0 16 80 16
WIRE 80 96 80 160
WIRE 80 160 300 160
WIRE 300 160 300 0
WIRE 300 0 208 0
FLAG 0 16 vdd
FLAG 0 96 0
FLAG 0 176 gate
FLAG 0 256 0
FLAG 160 80 gate
FLAG 208 96 0
SYMBOL voltage 0 0 R0
SYMATTR InstName VDD
SYMATTR Value 5
SYMBOL voltage 0 160 R0
SYMATTR InstName VG
SYMATTR Value SINE(2 0.1 1k)
SYMBOL res 64 0 R0
SYMATTR InstName RD
SYMATTR Value 2k
SYMBOL nmos 160 0 R0
SYMATTR InstName M1
SYMATTR Value MAMP
TEXT 40 512 Left 2 !.tran 0 2m 0 5u
TEXT 40 544 Left 2 !.model MAMP NMOS(Level=1 Vto=1 Kp=100u Lambda=0.02)
TEXT 40 592 Left 2 ;exported lab drawing
`;

const bjtAsc = `Version 4
SHEET 1 880 680
FLAG 0 16 vcc
FLAG 0 96 0
FLAG 80 16 vcc
FLAG 80 96 base
FLAG 160 -64 vcc
FLAG 160 16 collector
FLAG 160 48 base
FLAG 224 0 collector
FLAG 224 96 0
SYMBOL voltage 0 0 R0
SYMATTR InstName VCC
SYMATTR Value 12
SYMBOL res 64 0 R0
SYMATTR InstName RB
SYMATTR Value 470k
SYMBOL res 144 -80 R0
SYMATTR InstName RC
SYMATTR Value 2.2k
SYMBOL npn 160 0 R0
SYMATTR InstName Q1
SYMATTR Value QAMP
TEXT 40 472 Left 2 !.tran 0 8m 3m 5u
TEXT 40 504 Left 2 !.model QAMP NPN(IS=1e-14 BF=100 BR=1 NF=1 VAF=100)
TEXT 40 536 Left 2 !.temp 27\\n.options tnom=27
`;

test('imports an EEVL LTspice MOSFET schematic, preserves the wired net and runs transient analysis', () => {
  const converted = convertLtspiceAscToNetlist(fetAsc, {title: 'FET lab'});
  assert.equal(converted.stats.components, 4);
  assert.deepEqual(converted.warnings, []);
  assert.match(converted.netlist, /M1\s+N001\s+gate\s+0\s+0\s+MAMP/i);
  assert.match(converted.netlist, /VG\s+gate\s+0\s+SIN\(2 0\.1 1k\)/i);
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  const run = runCircuitAnalysis({kind: 'tran', netlist: converted.netlist});
  assert.ok(run.result, run.error?.message ?? 'transient analysis did not return a result');
  assert.ok(run.result.time.length > 10);
  assert.ok(run.result.nodeVoltages.vdd.every(Number.isFinite));
});

test('imports the generated BJT lab directives, ignores only temperature options, and runs transient analysis', () => {
  const converted = convertLtspiceAscToNetlist(bjtAsc, {title: 'BJT lab'});
  assert.match(converted.netlist, /Q1\s+collector\s+base\s+0\s+QAMP/i);
  assert.match(converted.netlist, /\.tran 5u 8m 3m/i);
  assert.doesNotMatch(converted.netlist, /\.temp|\.options/i);
  assert.equal(converted.warnings.length, 2);
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  const run = runCircuitAnalysis({kind: 'tran', netlist: converted.netlist});
  assert.ok(run.result, run.error?.message ?? 'transient analysis did not return a result');
  assert.ok(run.result.nodeVoltages.collector.at(-1) > 0);
});

test('maps a level-1 NJF channel and both nonlinear gate junctions into native solver devices', () => {
  const asc = `Version 4
SHEET 1 400 300
FLAG 48 0 d
FLAG 0 64 g
FLAG 48 96 0
SYMBOL njf 0 0 R0
SYMATTR InstName J1
SYMATTR Value JAMP
TEXT 0 180 Left 2 !.model JAMP NJF(Beta=1m Vto=-2 Lambda=0.01 Is=1n N=1.2 Isr=2n Nr=2 Cgs=10p Cgd=20p Pb=0.8 M=0.4 Fc=0.5 Rs=4 Rd=6)
TEXT 0 220 Left 2 !.tran 0 1m 0 10u
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /M1\s+d\s+g\s+0\s+0\s+JAMP/i);
  assert.match(converted.netlist, /\.model JAMP NMOS\(VTO=-2 KP=0\.002 LAMBDA=0\.01 RD=6 RS=4\)/i);
  assert.match(converted.netlist, /D_M1_GS\s+g\s+0\s+EEVL_M1_GS/i);
  assert.match(converted.netlist, /D_M1_GD\s+g\s+d\s+EEVL_M1_GD/i);
  assert.match(converted.netlist, /\.model EEVL_M1_GS D\(IS=1e-9 N=1\.2 ISR=2e-9 NR=2 CJO=1e-11 VJ=0\.8 M=0\.4 FC=0\.5\)/i);
  assert.match(converted.netlist, /\.model JAMP NMOS\([^\n]*RD=6 RS=4/i);
  assert.equal(converted.warnings.length, 2);
  assert.match(converted.warnings[1], /gate-source and gate-drain junction diodes, including leakage and depletion capacitance/i);
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  const run = runCircuitAnalysis({kind: 'tran', netlist: converted.netlist});
  assert.ok(run.result, run.error?.message ?? 'JFET transient did not return a result');
  assert.equal(run.result.time.length > 10, true);
  assert.equal(run.result.time.every(Number.isFinite), true);
});

test('preserves JFET gate leakage and reverses both gate junctions for P-channel polarity', () => {
  const asc = `Version 4
SHEET 1 400 300
FLAG 48 0 d
FLAG 0 64 g
FLAG 48 96 0
SYMBOL pjf 0 0 R0
SYMATTR InstName J1
SYMATTR Value PAMP
TEXT 0 180 Left 2 !.model PAMP PJF(Beta=1m Vto=-2 Is=1n)
TEXT 0 220 Left 2 !.tran 1u 10u
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /\.model PAMP PMOS\(VTO=-2 KP=0\.002\)/i);
  assert.match(converted.netlist, /D_M1_GS\s+0\s+g\s+EEVL_M1_GS/i);
  assert.match(converted.netlist, /D_M1_GD\s+d\s+g\s+EEVL_M1_GD/i);
  const opNetlist = converted.netlist.replace(/\.tran[^\n]*/i, 'Vg g 0 -0.3\nVd d 0 0\n.op');
  const op = runCircuitAnalysis({kind: 'op', netlist: opNetlist});
  assert.ok(op.result, op.error?.message ?? 'PJFET operating point did not return a result');
  const gateCurrents = op.result.diodes.filter((d) => /^D_M1_G/i.test(d.name));
  assert.equal(gateCurrents.length, 2);
  assert.ok(gateCurrents.some((d) => d.i > 1e-9), 'forward-biased PJF gate junction should conduct');
  assert.ok(gateCurrents.every((d) => Number.isFinite(d.i)));
  const shockley = 1e-9 * (Math.exp(0.3 / DIODE_DEFAULTS.Vt) - 1) + DIODE_DEFAULTS.gmin * 0.3;
  for (const diode of gateCurrents) assert.ok(Math.abs(diode.i - shockley) < shockley * 1e-8, `${diode.name} current should follow the Shockley equation`);
});

test('JFET depletion capacitance produces the expected transient gate RC response', () => {
  const asc = `Version 4
SHEET 1 400 300
FLAG 48 0 d
FLAG 0 64 g
FLAG 48 96 0
SYMBOL njf 0 0 R0
SYMATTR InstName J1
SYMATTR Value JAMP
TEXT 0 180 Left 2 !.model JAMP NJF(Beta=1m Vto=-2 Cgs=10p Cgd=10p)
TEXT 0 220 Left 2 !.tran 2n 3u
`;
  const converted = convertLtspiceAscToNetlist(asc);
  const netlist = converted.netlist.replace('.end', 'Rg g drive 10k\nVg drive 0 PULSE(0 -0.1 1u 1n 1n 10u 20u)\nVd d 0 0\n.end');
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result, run.error?.message ?? 'JFET capacitance transient did not return a result');
  const i = [...run.result.time].findIndex((t) => t >= 1.2e-6);
  assert.ok(i >= 0);
  const gate = run.result.nodeVoltages.g[i];
  assert.ok(gate < -0.05 && gate > -0.08, `gate voltage at 0.2 us should reflect an approximately 200 ns RC constant, got ${gate} V`);
});

test('rejects JFET channel and impact-ionization parameters outside the implemented physics', () => {
  const base = `Version 4\nSHEET 1 400 300\nFLAG 48 0 d\nFLAG 0 64 g\nFLAG 48 96 0\nSYMBOL njf 0 0 R0\nSYMATTR InstName J1\nSYMATTR Value JAMP\nTEXT 0 180 Left 2 !.model JAMP NJF(Vto=-2 %PARAM%)\nTEXT 0 220 Left 2 !.tran 1u 10u\n`;
  assert.throws(() => convertLtspiceAscToNetlist(base.replace('%PARAM%', 'B=2')), /only the LTspice level-1 default B=1/);
  assert.throws(() => convertLtspiceAscToNetlist(base.replace('%PARAM%', 'Alpha=1 Vk=2')), /impact-ionization parameters ALPHA\/VK/);
  assert.throws(() => convertLtspiceAscToNetlist(base.replace('%PARAM%', 'Beta=1m Unexpected')), /Invalid LTspice JFET model parameter/);
});

test('rejects unsupported symbols and directives; two labels on one wire name one net, as in LTspice', () => {
  assert.throws(() => convertLtspiceAscToNetlist('Version 4\nSHEET 1 10 10\nSYMBOL diode 0 0 R0'), LtspiceAscError);
  assert.throws(() => convertLtspiceAscToNetlist('Version 4\nSHEET 1 10 10\nSYMBOL res 0 0 R0\nSYMATTR InstName R1\nSYMATTR Value 1k\nTEXT 0 0 Left 2 !.control\n'), /Unsupported LTspice directive/);
  const short = `Version 4
SHEET 1 100 100
WIRE 0 0 64 0
FLAG 0 0 in
FLAG 64 0 out
SYMBOL voltage 0 0 R0
SYMATTR InstName V1
SYMATTR Value 1
TEXT 0 200 Left 2 !.tran 1u 1m
`;
  const merged = convertLtspiceAscToNetlist(short);
  assert.ok(merged.warnings.some((w) => /Labels "in" and "out" are on the same wire/.test(w)));
});

test('applies LTspice R90 pin coordinates before assigning node labels', () => {
  const rotated = `Version 4
SHEET 1 200 200
FLAG 84 116 input
FLAG 4 116 0
SYMBOL res 100 100 R90
SYMATTR InstName Rrot
SYMATTR Value 2k
TEXT 0 180 Left 2 !.tran 0 1m 0 10u
`;
  const converted = convertLtspiceAscToNetlist(rotated);
  assert.match(converted.netlist, /^Rrot input 0 2k$/m);
  assert.ok(parseNetlistText(converted.netlist).ok);
});

// ---------- generic LTspice symbols (textbook schematics, not only the lab exports) ----------
const op = (netlist) => {
  const run = runCircuitAnalysis({kind: 'op', netlist: netlist.replace(/^\.(?:tran|ac|dc|op)\b[^\n]*\n/gim, '').replace(/^\.end$/m, '.op\n.end')});
  assert.ok(run.result, run.error?.message ?? 'operating point did not return a result');
  return run.result.nodeVoltages;
};

test('LTspice opamp symbol (Windows path, opamp.sub) becomes the one-pole EEVL op amp of an inverting amplifier', () => {
  // Opamp at (200,100): in- (168,148), in+ (168,180), out (232,164). Nets named by labels on the pins.
  const asc = `Version 4
SHEET 1 880 680
FLAG 168 148 inv
FLAG 168 180 0
FLAG 232 164 out
FLAG 0 16 vin
FLAG 0 96 0
FLAG 316 16 vin
FLAG 316 96 inv
FLAG 416 16 inv
FLAG 416 96 out
SYMBOL Opamps\\\\opamp 200 100 R0
SYMATTR InstName U1
SYMATTR SpiceLine Aol=1Meg
SYMBOL voltage 0 0 R0
SYMATTR InstName V1
SYMATTR Value 0.1
SYMBOL res 300 0 R0
SYMATTR InstName Rin
SYMATTR Value 1k
SYMBOL res 400 0 R0
SYMATTR InstName Rf
SYMATTR Value 10k
TEXT 0 300 Left 2 !.lib opamp.sub
TEXT 0 330 Left 2 !.op
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /^EU1 out 0 0 inv 1Meg GBW=10Meg$/m);
  assert.doesNotMatch(converted.netlist, /opamp\.sub/i);
  assert.ok(converted.warnings.some((w) => /one-pole op amps/.test(w)));
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  const v = op(converted.netlist), A = 1e6, ideal = -10 * 0.1;
  const expected = ideal / (1 + 11 / A); // closed-loop gain -Rf/Rin with finite Aol
  assert.ok(Math.abs(v.out - expected) < 1e-9, `v(out) = ${v.out}, expected ${expected}`);
});

test('maps generic two-terminal parts, parasitics, diagonal wires and ignored LTspice records', () => {
  // V1 (M0) at (0,0): + (0,16), - (0,96); a diagonal wire takes + to label a. L1 at (288,-16): (304,0)-(304,80). C1 at (400,0).
  const asc = `Version 4
SHEET 1 880 680
WIRE 0 16 96 112
FLAG 96 112 a
FLAG 0 96 0
FLAG 304 0 a
FLAG 304 80 b
FLAG 416 0 b
FLAG 416 64 0
IOPIN 416 0 Out
SYMBOL voltage 0 0 M0
SYMATTR InstName V1
SYMATTR Value PULSE(0 1 0 1n 1n 5u 10u)
SYMATTR Value2 AC 1
SYMATTR SpiceLine Rser=50
SYMBOL ind 288 -16 R0
SYMATTR InstName L1
SYMATTR Value 10µ
SYMATTR SpiceLine Ipk=1 Rser=0.1
SYMBOL cap 400 0 R0
SYMATTR InstName C1
SYMATTR Value 1n
LINE Normal 0 0 10 10
TEXT 0 300 Left 2 !.tran 20u startup
TEXT 0 330 Left 2 ;a note
TEXT 0 360 Left 2 !.param Rl=1k\\n.save V(b)
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /^RV1_ser a V1_n\d+ 50$/m);
  assert.match(converted.netlist, /^V1 V1_n\d+ 0 PULSE\(0 1 0 1n 1n 5u 10u\)$/m);
  assert.match(converted.netlist, /^RL1_ser a L1_n\d+ 0\.1$/m);
  assert.match(converted.netlist, /^L1 L1_n\d+ b 10u$/m);
  assert.match(converted.netlist, /^C1 b 0 1n$/m);
  assert.match(converted.netlist, /^\.tran 2e-8 20u 0$/m);
  assert.match(converted.netlist, /^\.param Rl=1k$/m);
  for (const re of [/AC part dropped/, /startup/, /\.save/, /ipk=1/]) assert.ok(converted.warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
});

test('mirrored symbols swap x after the rotation (M90 of a resistor runs left to right)', () => {
  // res pins (16,16),(16,96); R90 -> (-16,16),(-96,16); M90 -> (16,16),(96,16). current pins (0,0),(0,80).
  const asc = `Version 4
SHEET 1 200 200
FLAG 116 116 x
FLAG 196 116 0
FLAG 116 36 0
SYMBOL res 100 100 M90
SYMATTR InstName R1
SYMATTR Value 1k
SYMBOL current 116 36 R0
SYMATTR InstName I1
SYMATTR Value 1m
TEXT 0 300 Left 2 !.op
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /^R1 x 0 1k$/m);
  assert.match(converted.netlist, /^I1 0 x 1m$/m);
  assert.ok(Math.abs(op(converted.netlist).x - 1) < 1e-9, 'SPICE current source pushes 1 mA into x through 1 kΩ');
});

test('crossing wires do not connect, a wire end on another wire does', () => {
  const asc = `Version 4
SHEET 1 400 400
WIRE -100 0 100 0
WIRE 0 -100 0 100
WIRE 0 100 0 200
FLAG -100 0 h
FLAG 100 0 h
FLAG 0 -100 v
FLAG 0 200 v
SYMBOL res -116 -16 R0
SYMATTR InstName R1
SYMATTR Value 1k
SYMBOL res 84 -96 R0
SYMATTR InstName R2
SYMATTR Value 1k
TEXT 0 300 Left 2 !.op
`;
  // The vertical wire crosses the horizontal one at (0,0) without a junction, so h and v stay apart.
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /^R1 h N\d+ 1k$/m);
  // (0,100) is the end of one vertical wire and the start of the next: they are one net.
  const joined = convertLtspiceAscToNetlist(asc.replace('FLAG 0 200 v', 'FLAG 0 200 w'));
  assert.ok(joined.warnings.some((w) => /Labels "v" and "w" are on the same wire/.test(w)));
  assert.ok(!joined.warnings.some((w) => /"h"/.test(w)), 'the crossing must not join h with v');
});

test('controlled sources, Laplace, switch, behavioral source, diode default model and 4-terminal MOSFET', () => {
  const asc = `Version 4
SHEET 1 880 680
FLAG 0 16 o1
FLAG 0 96 0
FLAG -48 32 in
FLAG -48 80 0
FLAG 200 16 o2
FLAG 200 96 0
FLAG 152 32 in
FLAG 152 80 0
FLAG 400 16 o3
FLAG 400 96 0
FLAG 352 80 in
FLAG 352 32 0
FLAG 600 16 in
FLAG 600 96 0
FLAG 816 0 o3
FLAG 816 64 0
FLAG 1048 0 o4
FLAG 1000 80 in
FLAG 1048 96 0
FLAG 1048 48 0
SYMBOL e 0 0 R0
SYMATTR InstName E1
SYMATTR Value Laplace=1/(1+s/1000)
SYMBOL e 200 0 R0
SYMATTR InstName E2
SYMATTR Value 2
SYMBOL sw 400 0 R0
SYMATTR InstName S1
SYMATTR Value MYSW
SYMBOL bv 600 0 R0
SYMATTR InstName B1
SYMATTR Value V=1.5
SYMBOL diode 800 0 R0
SYMATTR InstName D1
SYMBOL nmos4 1000 0 R0
SYMATTR InstName M1
SYMATTR Value NM
TEXT 0 300 Left 2 !.model MYSW SW(Ron=1 Roff=1Meg Vt=0.5)
TEXT 0 330 Left 2 !.model NM NMOS(Vto=1 Kp=1m)
TEXT 0 360 Left 2 !Rload o2 0 1k\\nRs o3 o1 1k\\nRd o4 o2 1k
TEXT 0 390 Left 2 !.op
`;
  const converted = convertLtspiceAscToNetlist(asc);
  assert.match(converted.netlist, /^E1 o1 0 LAPLACE \{v\(in\)\} = \{1\/\(1\+s\/1000\)\}$/m);
  assert.match(converted.netlist, /^E2 o2 0 in 0 2$/m);
  assert.match(converted.netlist, /^S1 o3 0 in 0 MYSW$/m);
  assert.match(converted.netlist, /^EB1 in 0 VALUE=\{1\.5\}$/m);
  assert.match(converted.netlist, /^D1 o3 0 D$/m);
  assert.match(converted.netlist, /^\.model D D$/m);
  assert.match(converted.netlist, /^M1 o4 in 0 0 NM$/m);
  assert.match(converted.netlist, /^Rload o2 0 1k$/m);
  const parsed = parseNetlistText(converted.netlist);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  const v = op(converted.netlist);
  assert.ok(Math.abs(v.in - 1.5) < 1e-9);
  assert.ok(Math.abs(v.o2 - 3) < 1e-6, `E2 doubles the input: ${v.o2}`);
  assert.ok(Math.abs(v.o1 - 1.5) < 1e-6, `Laplace DC gain 1: ${v.o1}`);
});

test('refuses Analog Devices library parts and bundled library models with an explicit reason', () => {
  const part = 'Version 4\nSHEET 1 10 10\nSYMBOL PowerProducts\\\\LT3800 0 0 R0\nSYMATTR InstName U1\n';
  assert.throws(() => convertLtspiceAscToNetlist(part), /LTspice library part.*Analog Devices/);
  assert.throws(() => convertLtspiceAscToNetlist('Version 4\nSHEET 1 10 10\nSYMBOL LTC6268 0 0 R0\n'), /LTspice library part/);
  const lib = 'Version 4\nSHEET 1 10 10\nSYMBOL res 0 0 R0\nSYMATTR InstName R1\nSYMATTR Value 1k\nTEXT 0 0 Left 2 !.lib LTC.lib\n';
  assert.throws(() => convertLtspiceAscToNetlist(lib), /ships with LTspice/);
  const sw = 'Version 4\nSHEET 1 10 10\nFLAG 0 16 a\nFLAG 0 96 0\nFLAG -48 80 c\nFLAG -48 32 0\nSYMBOL sw 0 0 R0\nSYMATTR InstName S1\nSYMATTR Value MYSW\nTEXT 0 0 Left 2 !.tran 1m\n';
  assert.throws(() => convertLtspiceAscToNetlist(sw), /MYSW.*not defined in the schematic/);
  assert.throws(() => convertLtspiceAscToNetlist('Version 4\nSHEET 1 10 10\nSYMBOL mypart 0 0 R0\n'), /not one of the generic LTspice symbols/);
});

test('reads LTspice UTF-16LE and Windows-1252 files, labels with punctuation and .param without "="', () => {
  const asc = 'Version 4\nSHEET 1 100 100\nFLAG 0 16 +Vs\nFLAG 0 96 0\nFLAG 16 16 +Vs\nFLAG 16 96 0\nSYMBOL voltage 0 0 R0\nSYMATTR InstName V1\nSYMATTR Value {Vcc}\nSYMBOL res 0 0 R0\nSYMATTR InstName R1\nSYMATTR Value 4.7µ\nSYMATTR SpiceLine tc1=0.001\nTEXT 0 200 Left 2 !.param Vcc 5\nTEXT 0 230 Left 2 !.op\n';
  const utf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(asc, 'utf16le')]);
  const cp1252 = Buffer.from(asc, 'latin1');
  for (const bytes of [utf16, Buffer.from(asc, 'utf16le'), cp1252, Buffer.from(asc, 'utf8')]) assert.equal(decodeAscBytes(bytes), asc);
  // A UTF-16 file read as 8-bit text (for example by a folder reader) still converts.
  const converted = convertLtspiceAscToNetlist(Buffer.from(asc, 'utf16le').toString('latin1'));
  assert.match(converted.netlist, /^V1 pVs 0 \{Vcc\}$/m);
  assert.match(converted.netlist, /^R1 pVs 0 4\.7u$/m);
  assert.match(converted.netlist, /^\.param Vcc=5$/m);
  assert.ok(converted.warnings.some((w) => /"\+Vs" renamed pVs/.test(w)));
  assert.ok(converted.warnings.some((w) => /tc1/.test(w)));
  assert.ok(Math.abs(op(converted.netlist).pvs - 5) < 1e-12);
});

test('opens a user LTspice 4.1 file in Windows-1252: CWG 1.2/50 us surge generator with CDN', async () => {
  const {readFile} = await import('node:fs/promises');
  const bytes = await readFile(new URL('./fixtures/ltspice/GeradotImpulso.asc', import.meta.url));
  assert.equal(bytes.includes(0xB5), true, 'the fixture keeps LTspice\'s single-byte micro sign');
  const converted = convertLtspiceAscToNetlist(decodeAscBytes(bytes));
  // sw at M90 with SYMATTR Value "" and SpiceModel SWITCH; the control is V2 (PWL step at Ts).
  assert.match(converted.netlist, /^S1 N001 N003 0 N005 SWITCH$/m);
  assert.match(converted.netlist, /^C1 N001 0 6\.038u$/m);
  assert.match(converted.netlist, /^RL1_ser N004 L1_n\d+ 1m$/m);
  assert.match(converted.netlist, /^\.model SWITCH SW\(Ron=1m Roff=1Meg Vt=2\.5 Vh=0\.5\)$/m);
  assert.doesNotMatch(converted.netlist, /^(?:C4|L3) /m, 'C4 and L3 are shorted by the drawing');
  for (const re of [/negative Vh/, /C4 has both terminals/, /L3 has both terminals/, /"0" and "Out_M"/]) assert.ok(converted.warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(converted.netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  // Fire the surge at 10 us instead of 37.5 ms so the check stays short; the impulse network does not depend on the mains.
  const netlist = converted.netlist.replace(/^\.param Ts = 37\.5ms$/m, '.param Ts=10u').replace(/^\.tran.*$/m, '.tran 0.05u 110u');
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result, run.error?.message);
  const t = [...run.result.time], v = [...run.result.nodeVoltages.out_p];
  const k = v.indexOf(Math.max(...v)), peak = v[k];
  assert.ok(peak > 950 && peak < 1010, `peak ${peak} V for Vsurge = 1000 V`);
  const at = (f) => t[v.findIndex((x) => x >= f * peak)];
  const front = 1.67 * (at(0.9) - at(0.3)), origin = at(0.3) - 0.5 * (at(0.9) - at(0.3));
  let h = k; while (v[h] > 0.5 * peak) h++;
  // IEC 61000-4-5 open-circuit voltage: front 1.2 us ± 30 %, time to half value 50 us ± 20 %.
  assert.ok(front > 0.84e-6 && front < 1.56e-6, `front time ${front}`);
  assert.ok(t[h] - origin > 40e-6 && t[h] - origin < 60e-6, `time to half value ${t[h] - origin}`);
});

// ---------- Analog Devices parts through EEVL's own simplified models (generic-ic-models.js) ----------
// The .asy texts below are written for these tests (pin names from the datasheets, positions invented); the importer
// reads the real ones from the user's LTspice installation.
const asyOf = (pins) => ['Version 4', 'SymbolType BLOCK', ...pins.flatMap(([x, y, name], k) => [`PIN ${x} ${y} LEFT 8`, `PINATTR PinName ${name}`, `PINATTR SpiceOrder ${k + 1}`])].join('\n');
const LT8610_PINS = ['SYNC', 'TR/SS', 'RT', 'EN/UV', 'VIN', 'PGND', 'SW', 'BST', 'INTVCC', 'BIAS', 'PG', 'FB', 'GND'].map((name, k) => [0, 16 * k, name]);

test('LT8610 demo-style buck: the user .asy gives the pins and the generic power converter controller (buck) regulates FB to 0.970 V', () => {
  const flags = ['NSYNC', 'ss', 'rt', 'vin', 'vin', '0', 'sw', 'bst', 'intvcc', 'out', 'pg', 'fb', '0'];
  const asc = ['Version 4', 'SHEET 1 880 680', 'SYMBOL PowerProducts\\\\LT8610 0 0 R0', 'SYMATTR InstName U1', 'SYMATTR Value LT8610',
    ...flags.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 200 0 vin', 'FLAG 200 80 0', 'SYMBOL voltage 200 -16 R0', 'SYMATTR InstName V1', 'SYMATTR Value 12',
    'TEXT 0 400 Left 2 !L1 sw out 4.7u\\nC1 out 0 47u\\nRload out 0 2\\nR1 out fb 1Meg\\nR2 fb 0 412k\\nCss ss 0 10n\\nRrt rt 0 18.2k\\nCb bst sw 0.1u\\nCi intvcc 0 1u',
    'TEXT 0 500 Left 2 !.lib LT8610.sub', 'TEXT 0 530 Left 2 !.tran 1m startup', ''].join('\n');
  assert.throws(() => convertLtspiceAscToNetlist(asc), /simplified model for LT8610.*LT8610\.asy/);
  const converted = convertLtspiceAscToNetlist(asc, {symbols: {'lt8610.asy': asyOf(LT8610_PINS)}});
  assert.match(converted.netlist, /^\* @block XU1 power_controller Vref=0\.97 Ilim=4\.8$/m);
  assert.match(converted.netlist, /^XU1 vin sw fb 0 EEVL_PWRCTRL_BUCK_[0-9A-F]{8}$/m);
  assert.match(converted.netlist, /^\.subckt EEVL_PWRCTRL_BUCK_[0-9A-F]{8} vin sw fb gnd$/m);
  assert.match(converted.netlist, /^RXU1_BST bst 0 1G$/m);
  assert.doesNotMatch(converted.netlist, /LT8610\.sub/);
  assert.ok(converted.warnings.some((w) => /not the manufacturer's model/.test(w)));
  const parsed = parseNetlistText(converted.netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.deepEqual(parsed.state.components.filter((c) => c.type === 'power_controller').map((c) => [c.id, c.params.kind, c.params.Vref]), [['XU1', 'buck', 0.97]]);
  const v = op(converted.netlist), target = 0.97 * (1 + 1e6 / 412e3);
  assert.ok(Math.abs(v.out - target) / target < 2e-3, `v(out) = ${v.out}, divider target ${target}`);
  assert.ok(Math.abs(v.fb - 0.97) < 2e-3);
});

test('an op amp library symbol uses EEVL_OPAMP: LT1001 from the datasheet table, others with defaults', () => {
  const pins = [[-32, 80, 'In+'], [-32, 48, 'In-'], [0, 32, 'V+'], [0, 96, 'V-'], [32, 64, 'OUT']];
  const make = (sym) => ['Version 4', 'SHEET 1 880 680', `SYMBOL Opamps\\\\${sym} 0 0 R0`, 'SYMATTR InstName U1',
    'FLAG -32 80 0', 'FLAG -32 48 inv', 'FLAG 0 32 vcc', 'FLAG 0 96 vee', 'FLAG 32 64 out',
    'TEXT 0 300 Left 2 !Vcc vcc 0 15\\nVee vee 0 -15\\nVin in 0 2\\nRin in inv 1k\\nRf inv out 10k', 'TEXT 0 330 Left 2 !.op', ''].join('\n');
  const lt1001 = convertLtspiceAscToNetlist(make('LT1001'), {symbols: {LT1001: asyOf(pins)}});
  assert.match(lt1001.netlist, /^XU1 0 inv vcc vee out EEVL_OPAMP Aol=800000 GBW=800000 SR=250000 Vsat=1 Vos=0$/m);
  { const o = op(lt1001.netlist).out; assert.ok(Math.abs(o + 14) < 5e-3, `gain -10 saturates (1 Ω output resistance and 1.5 mA load) at the -14 V swing of the datasheet: ${o}`); }
  const other = convertLtspiceAscToNetlist(make('LT1234'), {symbols: {LT1234: asyOf(pins)}});
  assert.match(other.netlist, /^XU1 0 inv vcc vee out EEVL_OPAMP$/m);
  assert.ok(other.warnings.some((w) => /generic op amp model with default parameters/.test(w)));
  assert.throws(() => convertLtspiceAscToNetlist(make('LT1234').replace('FLAG 32 64 out', 'FLAG 32 64 out'), {symbols: {LT1234: asyOf([...pins, [0, 0, 'SHDN']])}}), /no EEVL model for LT1234/);
});

test('models LTspice takes from its bundled libraries: EEVL datasheet approximations for known parts, generic ones otherwise', () => {
  const asc = (diode, fet) => ['Version 4', 'SHEET 1 880 680', 'FLAG 16 0 a', 'FLAG 16 64 0', 'SYMBOL diode 0 0 R0', 'SYMATTR InstName D1', `SYMATTR Value ${diode}`,
    'FLAG 248 0 a', 'FLAG 200 80 g', 'FLAG 248 96 0', 'SYMBOL nmos 200 0 R0', 'SYMATTR InstName M1', `SYMATTR Value ${fet}`,
    'TEXT 0 300 Left 2 !V1 a 0 1\\nVg g 0 10', 'TEXT 0 330 Left 2 !.op', ''].join('\n');
  const known = convertLtspiceAscToNetlist(asc('1N4148', 'IPB65R420CFD'));
  assert.match(known.netlist, /^\.model 1N4148 D\(IS=4n N=1\.9 RS=0\.6 CJO=4p TT=6n BV=100 IBV=5u\)$/m);
  assert.match(known.netlist, /^\.model IPB65R420CFD NMOS\(VTO=4 KP=0\.4\)$/m);
  assert.ok(known.warnings.some((w) => /1N4148.*own approximate D model from the datasheet/.test(w)));
  const v = op(known.netlist);
  assert.ok(Number.isFinite(v.a));
  const unknown = convertLtspiceAscToNetlist(asc('BAS16X', 'XYZ123'));
  assert.match(unknown.netlist, /^\.model BAS16X D$/m);
  assert.match(unknown.netlist, /^\.model XYZ123 NMOS\(VTO=2 KP=1\)$/m);
  assert.ok(unknown.warnings.some((w) => /XYZ123.*generic NMOS model \(VTO=2 KP=1\)/.test(w)));
});

// A boost PFC stage drawn around a controller with the LT8312 pin names. The symbol (pin positions) is made up here; the
// circuit values are this test's own, sized like a 80 W universal-input stage.
const PFC_PINS = ['EN/UVLO', 'VIN_SENSE', 'VREF', 'OVP', 'VC', 'FB', 'DCM', 'VIN', 'INTVCC', 'GATE', 'SENSE', 'GND'].map((name, k) => [0, 16 * k, name]);
const pfcAsc = (extra = '') => {
  const nets = ['en', 'vs', 'vref', 'ovp', 'vc', 'fb', 'dcm', 'vin', 'intvcc', 'gate', 'sense', '0'];
  return ['Version 4', 'SHEET 1 880 680', 'SYMBOL LT8312 0 0 R0', 'SYMATTR InstName U1', ...nets.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 448 0 sw', 'FLAG 400 80 g', 'FLAG 448 96 src', 'SYMBOL nmos 400 0 R0', 'SYMATTR InstName Q1', 'SYMATTR Value IPB65R420CFD',
    'FLAG 616 0 dcm', 'FLAG 616 64 0', 'SYMBOL diode 600 0 R0', 'SYMATTR InstName D9', 'SYMATTR Value 1N4148',
    'TEXT 0 400 Left 2 !V1 pin nin SIN(0 167 600)\\nD5 pin lin DB\\nD6 0 nin DB\\nD7 0 pin DB\\nD8 nin lin DB\\nC6 lin 0 0.1u\\nR3 lin vs 1Meg\\nL1 lin sw 450u\\nL2 0 aux 4.5u\\nK1 L1 L2 1\\nRaux aux dcm 2k\\nR13 g gate 10\\nR1 src 0 .015\\nR14 src sense 100\\nD2 sw out DF\\nC5 out 0 10u\\nRload out 0 2k\\nR6 out fb 3Meg\\nR5 fb 0 9.53k\\nR2 vc vcz 4.7k\\nC2 vcz 0 470n\\nC7 vc 0 68n\\nR7 vref ovp 11.8k\\nR10 ovp 0 24.9k\\nVaux vin 0 20\\nR11 vin en 2.4Meg\\nR9 en 0 301k\\nC1 intvcc 0 4.7u',
    'TEXT 0 600 Left 2 !.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)', 'TEXT 0 630 Left 2 !.model DF D(Is=10n Rs=50m N=1.5 Cjo=30p TT=25n)',
    'TEXT 0 660 Left 2 !.lib LT8312.sub', 'TEXT 0 690 Left 2 !.tran 0 120m 80m', extra, ''].join('\n');
};

test('LT8312 PFC boost: generic controller (PFC boost) on the stage found from GATE, unity power factor at 394.7 V', () => {
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc()), /simplified model for LT8312.*LT8312\.asy/);
  const converted = convertLtspiceAscToNetlist(pfcAsc(), {symbols: {'LT8312.asy': asyOf(PFC_PINS)}});
  const {netlist, warnings} = converted;
  assert.match(netlist, /^\* @block XU1 power_controller kind=pfc_boost comp=external aux=ic gm=0\.00017 Rea=1060000 Rs=0\.015$/m);
  assert.match(netlist, /^XU1 lin sw out fb vs 0 vc en ovp vref vin intvcc gate sense dcm EEVL_PWRCTRL_PFC_BOOST_[0-9A-F]{8}$/m);
  assert.doesNotMatch(netlist, /LT8312/, 'the IC name stays in the warnings only');
  assert.doesNotMatch(netlist, /^K1 /m);
  assert.match(netlist, /^RV1_gnd nin 0 100Meg$/m);
  assert.match(netlist, /^\.model IPB65R420CFD NMOS/m);
  assert.match(netlist, /^\.tran 0\.0000333333333333 120m 80m$/m);
  for (const re of [/power converter controller \(pfc_boost/, /Critical conduction: average current = peak \/ 2/, /K1 \(coupling of L1\) dropped/, /V1 feeds only diodes/, /1\/50 of the period/])
    assert.ok(warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.type === 'power_controller').length, 1);
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result?.converged, run.error?.message ?? run.result?.reason);
  const R = run.result, t = [...R.time], out = R.nodeVoltages.out, line = t.map((_, i) => R.nodeVoltages.pin[i] - R.nodeVoltages.nin[i]);
  const iline = R.branchCurrents.V1, i0 = t.findIndex((x) => x >= t.at(-1) - 10 / 600);
  let p = 0, v2 = 0, i2 = 0, vo = 0, il = 0, ia = 0;
  for (let i = i0 + 1; i < t.length; i++) {
    const dt = t[i] - t[i - 1]; p -= line[i] * iline[i] * dt; v2 += line[i] ** 2 * dt; i2 += iline[i] ** 2 * dt; vo += out[i] * dt;
    il += R.branchCurrents.L1[i] * dt; ia += Math.abs(iline[i]) * dt;
  }
  // The averaged inductor carries the rectified line current (C6 = 0.1 µF draws little at 600 Hz).
  assert.ok(Math.abs(il / ia - 1) < 0.05, `mean I(L1) ${il / (t.at(-1) - t[i0])} A, mean |I(V1)| ${ia / (t.at(-1) - t[i0])} A`);
  const span = t.at(-1) - t[i0], pf = p / Math.sqrt(v2 * i2), vout = vo / span, pout = vout ** 2 / 2000;
  assert.ok(Math.abs(vout / (1.25 * (1 + 3e6 / 9.53e3)) - 1) < 0.01, `average output ${vout} V`);
  assert.ok(pf > 0.99, `power factor ${pf}`);
  assert.ok(p / span > pout && pout / (p / span) > 0.97, `input ${p / span} W, output ${pout} W`);
});

test('LT8312: an averaged model needs the MOSFET on GATE, the boost diode and the sense resistor', () => {
  const symbols = {'LT8312.asy': asyOf(PFC_PINS)};
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('R13 g gate 10', 'R13 g 0 10'), {symbols}), /exactly one MOSFET whose gate is driven by GATE/);
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('D2 sw out DF', 'D2 out sw DF'), {symbols}), /one boost diode/);
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('R1 src 0 .015', 'R1 src 0 {Rs}'), {symbols}), /current-sense resistor/);
});

// An isolated PFC flyback with primary-side regulation drawn around a controller with the LT3798 pin names (symbol made up
// here; circuit values this test's own, sized like a 24 V / 2 A universal-input supply): primary, auxiliary and secondary
// windings coupled by K, the auxiliary winding feeding FB and the bias supply, and an RCD clamp with 4 zeners in series.
const FLY_PINS = ['CTRL1', 'CTRL2', 'CTRL3', 'VREF', 'OVP', 'VC', 'COMP+', 'COMP-', 'FB', 'DCM', 'VIN', 'EN/UVLO', 'INTVCC', 'GATE', 'SENSE', 'VIN_SENSE', 'GND'].map((name, k) => [0, 16 * k, name]);
const flyAsc = () => {
  const nets = ['ctrl1', 'vref', 'vref', 'vref', 'ovp', 'vc', 'cp', 'cn', 'fb', 'dcm', 'vin', 'en', 'intvcc', 'gate', 'sense', 'vs', '0'];
  return ['Version 4', 'SHEET 1 880 680', 'SYMBOL PowerProducts\\\\LT3798 0 0 R0', 'SYMATTR InstName U1', ...nets.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 448 0 sw', 'FLAG 400 80 gate', 'FLAG 448 96 sense', 'SYMBOL nmos 400 0 R0', 'SYMATTR InstName Q1', 'SYMATTR Value BSC42DN25NS3',
    'FLAG 616 0 lin', 'FLAG 616 64 clamp', 'SYMBOL zener 600 0 R0', 'SYMATTR InstName D3', 'SYMATTR Value DFLZ33', 'SYMATTR Value2 N=4',
    'TEXT 0 400 Left 2 !V1 pin nin SIN(0 167 600)\\nD5 pin lin DB\\nD6 0 nin DB\\nD7 0 pin DB\\nD8 nin lin DB\\nC6 lin 0 0.22u\\nR3 lin vs 1Meg\\nL1 lin sw 300u\\nL2 0 aux 19u\\nL3 0 s 19u\\nK1 L1 L2 L3 1\\nD2 sw clamp DB\\nR1 sense 0 .03\\nD4 s out DS\\nC5 out 0 200u\\nRload out 0 12\\nR6 aux fb 100k\\nR5 fb 0 5.49k\\nR8 aux vb 20\\nD1 vb vin DB\\nC4 vin 0 10u\\nR4 lin vin 200k\\nR11 vin en 2.4Meg\\nR9 en 0 249k\\nC1 intvcc 0 4.7u\\nC7 vc 0 0.22u\\nC2 cp cn 0.1u\\nR2 vref ctrl1 40.2k\\nR12 ctrl1 0 31.6k\\nR7 vref ovp 10k\\nR10 ovp 0 24.9k\\nC3 dcm aux 22p\\nIk 0 vin PWL(0 0 10u 38 20u 0)',
    'TEXT 0 600 Left 2 !.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)', 'TEXT 0 630 Left 2 !.model DS D(Is=1u N=1.3 Rs=0.25)',
    'TEXT 0 690 Left 2 !.tran 0 60m 30m', ''].join('\n');
};

test('LT3798 PFC flyback: generic controller (PFC flyback) from GATE and K, auxiliary winding as AUX, 4 zeners in series', () => {
  assert.throws(() => convertLtspiceAscToNetlist(flyAsc()), /simplified model for LT3798.*LT3798\.asy/);
  const {netlist, warnings} = convertLtspiceAscToNetlist(flyAsc(), {symbols: {'LT3798.asy': asyOf(FLY_PINS)}});
  assert.match(netlist, /^\* @block XU1 power_controller kind=pfc_flyback comp=external aux=ic Rs=0\.03 Nps=3\.9736$/m);
  assert.match(netlist, /^XU1 lin sw out 0 aux fb vs 0 vc en ovp vref vin intvcc gate sense dcm EEVL_PWRCTRL_PFC_FLYBACK_[0-9A-F]{8}$/m);
  assert.doesNotMatch(netlist, /^(?:K1|L2) /m);
  assert.match(netlist, /^L3 0 s 19u$/m);
  assert.match(netlist, /^D3 lin clamp DFLZ33_S4$/m);
  assert.match(netlist, /^\.model DFLZ33_S4 D\(IS=1n N=6 RS=2 BV=132 IBV=1m\)$/m);
  assert.match(netlist, /^\.model BSC42DN25NS3 NMOS\(VTO=3 KP=0\.36\)$/m);
  assert.doesNotMatch(netlist, /LT3798/);
  for (const re of [/power converter controller \(pfc_flyback/, /K1 \(coupling of L1, L2, L3\) dropped/, /L2 is replaced by the controller's AUX pin/, /4 diodes DFLZ33 in series/, /pins CTRL1, CTRL2, CTRL3, COMP\+, COMP- are not modeled/])
    assert.ok(warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.type === 'power_controller').length, 1);
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result?.converged, run.error?.message ?? run.result?.reason);
  const R = run.result, t = [...R.time], i0 = t.findIndex((x) => x >= t.at(-1) - 6 / 600), line = (i) => R.nodeVoltages.pin[i] - R.nodeVoltages.nin[i];
  let p = 0, v2 = 0, i2 = 0, vo = 0;
  for (let i = i0 + 1; i < t.length; i++) { const dt = t[i] - t[i - 1], il = R.branchCurrents.V1[i]; p -= line(i) * il * dt; v2 += line(i) ** 2 * dt; i2 += il ** 2 * dt; vo += R.nodeVoltages.out[i] * dt; }
  const span = t.at(-1) - t[i0], vout = vo / span, target = 1.25 * (1 + 100 / 5.49) - 0.5;
  assert.ok(Math.abs(vout / target - 1) < 0.01, `average output ${vout} V, AUX divider target ${target} V`);
  assert.ok(p / Math.sqrt(v2 * i2) > 0.95, `power factor ${p / Math.sqrt(v2 * i2)}`);
  assert.ok(R.nodeVoltages.vin.at(-1) > 13.3, 'the bias supply keeps EN above its threshold');
});
