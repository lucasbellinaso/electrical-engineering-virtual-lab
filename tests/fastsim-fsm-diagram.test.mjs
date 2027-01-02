// C7 diagram: the graph drawn from the same text tables of the fsm block (read only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {fsmGraph, fsmDiagramSvg, guardText, nodeLines} from '../assets/js/fastsim/fsm-diagram.js';

const P = {nin: 3, nout: 2, stateNames: 'precharge, energize, run, fault', stateInit: 'precharge',
  stateTrans: 'precharge>energize: c1 after 0.2; energize>run: c2; run>fault: c3; energize>fault: c3; fault>precharge: !c3 after 0.3; run>run: c1 & !c2', stateOut: '1,0; 1,1; 0,1; 0,0'};

test('o grafo tem um nó por estado, uma aresta por transição, prioridade pela ordem e o estado inicial marcado', () => {
  const g = fsmGraph(P);
  assert.deepEqual(g.nodes.map((n) => n.name), ['precharge', 'energize', 'run', 'fault']);
  assert.equal(g.nodes.filter((n) => n.initial).length, 1);
  assert.equal(g.nodes.find((n) => n.initial).name, 'precharge');
  assert.equal(g.edges.length, 6);   // listed by origin state; the number is the priority within its origin
  assert.deepEqual(g.edges.map((e) => e.label), ['1. c1 after 0.2', '1. c2', '2. c3', '1. c3', '2. c1 & !c2', '1. !c3 after 0.3']);
  assert.equal(g.edges.filter((e) => e.self).length, 1);
  assert.ok(g.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)) && g.edges.every((e) => /^M[-\d. ]+[CQ]/.test(e.path)));
});
test('condição: sempre (1), só tempo (after) e conjunção com negação', () => {
  const g = fsmGraph({...P, stateTrans: 'precharge>run: 1; run>fault: after 2; fault>run: c1 & !c2'});
  assert.deepEqual(g.edges.map((e) => e.label), ['1. 1', '1. after 2', '1. c1 & !c2']);
  assert.equal(guardText({lits: [], after: 0}), '1');
});
test('setas de sentidos opostos e repetidas entre os mesmos estados se separam; um só estado não quebra', () => {
  const two = fsmGraph({nin: 2, nout: 0, stateNames: 'a, b', stateTrans: 'a>b: c1; b>a: c2; a>b: c2'});
  const [ab, ba, ab2] = two.edges;
  assert.notEqual(ab.path, ba.path);
  assert.notEqual(ab.path, ab2.path);
  const one = fsmGraph({nin: 1, nout: 0, stateNames: 'solo', stateTrans: 'solo>solo: c1'});
  assert.equal(one.nodes.length, 1);
  assert.ok(Number.isFinite(one.width) && one.width > 0);
});
test('o SVG traz estados, setas, saídas de Moore e escapa o texto; tabela inválida lança o motivo', () => {
  const svg = fsmDiagramSvg(fsmGraph(P), 'u');
  assert.equal((svg.match(/data-state=/g) ?? []).length, 4);
  assert.equal((svg.match(/data-from=/g) ?? []).length, 6);
  assert.match(svg, /1: 1, 1/);                       // state 1 (energize) outputs 1, 1
  assert.match(svg, /c1 &amp; !c2/);
  assert.equal((svg.match(/data-initial=/g) ?? []).length, 1);
  assert.throws(() => fsmGraph({...P, stateTrans: 'a>b: c1'}), /não é um estado/);
});

test('as saídas de Moore longas quebram em linhas e o nó cresce para conter o texto; o índice aparece mesmo sem saídas', () => {
  const big = '123456,234567,345678,456789,567890,678901,789012,890123';
  const g = fsmGraph({nin: 1, nout: 8, stateNames: 'A, B', stateInit: 'B', stateTrans: 'A>B: c1; B>A: !c1', stateOut: `${big}; 0,0,0,0,0,0,0,0`});
  const A = g.nodes[0];
  assert.ok(A.lines.length > 1 && A.lines.every((l) => l.length <= 24), JSON.stringify(A.lines));
  assert.ok(A.rx * 2 / 1.3 >= Math.max(...A.lines.map((l) => l.length)) * 5.8 * 0.95 && A.ry > 22);
  const none = fsmGraph({nin: 1, nout: 0, stateNames: 'x, y', stateTrans: 'x>y: c1'});
  assert.deepEqual(none.nodes.map((n) => n.lines), [['0:'], ['1:']]);
  assert.deepEqual(nodeLines(2, [1, 0.5]), ['2: 1, 0.5']);
  assert.match(fsmDiagramSvg(none), />0:</);
});
test('o estado inicial com auto-laço recebe a seta de entrada em outro lado', () => {
  const g = fsmGraph({nin: 1, nout: 0, stateNames: 'a, b', stateInit: 'a', stateTrans: 'a>a: c1; a>b: !c1'});
  const a = g.nodes[0];
  assert.ok(a.selfLoop && Math.abs(a.entry - a.angle) > 1);
  assert.equal(g.nodes[1].selfLoop, false);
});
