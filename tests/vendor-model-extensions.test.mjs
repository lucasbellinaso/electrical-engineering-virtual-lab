import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {switchEval} from '../assets/js/circuits/switch-model.js';

test('RES model and inline temperature coefficients resolve to explicit resistance at instance temperature',()=>{
  const model=parseNetlist(`R model with temperature
V1 a 0 11
R1 a 0 Rhot 10 TEMP=30
.model Rhot RES(TC1=0.01 TC2=0 TNOM=20)
.end`);
  assert.match(model.linearText,/R1 a 0 11(?:\s|$)/);
  const inline=parseNetlist(`inline resistor temperature
V1 a 0 10
R1 a 0 10k TC1=1m TNOM=27 TEMP=47
.end`);
  assert.match(inline.linearText,/R1 a 0 10200(?:\s|$)/);
});

test('.SIMULATOR DEFAULT is accepted as a simulator-selection comment',()=>{
  const parsed=parseNetlist(`vendor simulator hint
.SIMULATOR DEFAULT
V1 a 0 1
R1 a 0 1k
.end`);
  assert.match(parsed.linearText,/\*\nV1 a 0 1/);
});

test('VSWITCH parses reversed thresholds and follows the cubic resistance curve',()=>{
  const parsed=parseNetlist(`vendor voltage switch
V1 p 0 1
V2 c 0 0.85
S1 p 0 c 0 sw
.model sw VSWITCH(RON=1m ROFF=1G VON=0.5 VOFF=1.2)
.end`);
  assert.equal(parsed.switches.length,1);
  const p=parsed.switches[0],low=switchEval(0.1,p),high=switchEval(1.5,p),mid=switchEval(0.85,p);
  assert.equal(low.g,1/1e-3);
  assert.equal(high.g,1/1e9);
  assert.ok(Math.abs(mid.g-1/Math.sqrt(1e-3*1e9))<1e-10);
  const h=1e-6,numeric=(switchEval(0.85+h,p).g-switchEval(0.85-h,p).g)/(2*h);
  assert.ok(Math.abs(mid.dg-numeric)/Math.abs(numeric)<1e-6);
});

test('VSWITCH accepts finite vendor on/off resistance ratio of 1e14',()=>{
  const parsed=parseNetlist(`vendor VSWITCH range
V1 p 0 1
S1 p 0 c 0 sw
.model sw VSWITCH(RON=10m ROFF=1T VON=1m VOFF=0)
.end`);
  assert.equal(parsed.switches.length,1);
  const p=parsed.switches[0];
  assert.equal(p.ron,0.01);assert.equal(p.roff,1e12);
  assert.equal(switchEval(-1,p).g,1e-12);assert.equal(switchEval(0.01,p).g,100);
  assert.throws(()=>parseNetlist(`too wide
V1 p 0 1
S1 p 0 c 0 sw
.model sw VSWITCH(RON=1m ROFF=1e14 VON=1m VOFF=0)
.end`),{code:'PARSE_ERROR'});
});
