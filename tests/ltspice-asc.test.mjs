import test from 'node:test';
import assert from 'node:assert/strict';
import {convertLtspiceAscToNetlist, LtspiceAscError} from '../assets/js/editor/domains/ltspice-asc.js';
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

test('rejects unsupported symbols, directives, and labels that would short distinct named nets', () => {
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
  assert.throws(() => convertLtspiceAscToNetlist(short), /Conflicting ASC labels/);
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
