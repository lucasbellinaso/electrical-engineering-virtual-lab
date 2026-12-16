// Exportação de expressões e cartões comportamentais do EEVL para dialetos SPICE (assets/js/circuits/netlist-dialect.js).
// Parte determinística: tradução por dialeto, diagnósticos, precedência, números negativos, nomes de nó e equivalência de
// valor da forma traduzida (reavaliada pelo próprio EEVL quando a sintaxe do alvo é aceita pelo parser do EEVL).
// Parte opcional: se a variável NGSPICE apontar para um executável ngspice (o do PATH não é usado), cada bloco é simulado no
// ngspice e no EEVL e os pontos de operação são comparados (docs/VALIDATION.md, docs/SPICE-DIALECTS.md). Sem o binário,
// o teste é marcado como ignorado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {translateExpression, translateCard, translateNetlist, DIALECTS} from '../assets/js/circuits/netlist-dialect.js';
import {compileBlock, MATH_FUNCTIONS} from '../assets/js/circuits/block-expressions.js';
import {parseBehavioralExpression as parse} from '../assets/js/circuits/behavioral-expression.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const tr = (e, d) => {
  const r = translateExpression(e, d);
  assert.equal(r.ok, true, `${d}: ${e}: ${JSON.stringify(r.diagnostics)}`);
  return r.expression;
};
const codes = (r) => r.diagnostics.map((d) => d.code);
const evalAt = (expr, v) => parse(expr).evaluate((n) => v[n]).value;

test('dialects: metadata and identity for eevl', () => {
  assert.deepEqual(Object.keys(DIALECTS), ['eevl', 'ngspice', 'ltspice', 'pspice', 'xyce']);
  assert.equal(DIALECTS.ngspice.verified, true);
  for (const d of ['ltspice', 'pspice', 'xyce']) assert.equal(DIALECTS[d].verified, false);
  const e = 'if(v(a)>1,2,-3)*limit(v(b),0,1)';
  assert.deepEqual(translateExpression(`{ ${e} }`, 'eevl'), {ok: true, expression: e, diagnostics: []});
  assert.throws(() => translateExpression('1', 'hspice'), RangeError);
});

test('table of translations per dialect', () => {
  const cases = [
    ['if(v(a)>1,2,3)', {ngspice: '((v(a)>1) ? 2 : 3)', ltspice: 'if((v(a)>1),2,3)', pspice: 'IF((v(a)>1),2,3)', xyce: 'IF((v(a)>1),2,3)'}],
    ['(v(a)>1)&(v(b)<0)', {ngspice: '((v(a)>1)&&(v(b)<0))', ltspice: '((v(a)>1)&(v(b)<0))', pspice: 'IF(((v(a)>1)&(v(b)<0)),1,0)'}],
    ['(v(a)>1)|(v(b)<0)', {ngspice: '((v(a)>1)||(v(b)<0))', ltspice: '((v(a)>1)|(v(b)<0))'}],
    ['v(a)!=1', {ngspice: '(v(a)!=1)', ltspice: '((v(a)>1)|(v(a)<1))', pspice: 'IF((v(a)!=1),1,0)'}],
    ['v(a)=1', {ngspice: '(v(a)==1)', ltspice: '((v(a)>=1)&(v(a)<=1))'}],
    ['ln(v(a))+log10(v(a))', {ngspice: '(ln(v(a))+log10(v(a)))', ltspice: '(ln(v(a))+log10(v(a)))', pspice: '(LOG(v(a))+LOG10(v(a)))', xyce: '(LN(v(a))+LOG10(v(a)))'}],
    ['pwr(v(a),2.5)', {ngspice: 'pow(abs(v(a)),2.5)', ltspice: 'pwr(abs(v(a)),2.5)', pspice: 'PWR(ABS(v(a)),2.5)'}],
    ['v(a)^2', {ngspice: 'pow(abs(v(a)),2)', ltspice: 'pwr(abs(v(a)),2)'}],
    ['v(a)**3', {ngspice: '(sgn(v(a))*pow(abs(v(a)),3))', pspice: '(SGN(v(a))*PWR(ABS(v(a)),3))'}],
    ['limit(v(a),2,-1)', {ngspice: 'min(max(v(a),(-1)),2)', pspice: 'MIN(MAX(v(a),(-1)),2)'}],
    ['limit(v(a),v(b),1)', {ngspice: 'max(min(v(a),v(b)),min(max(v(a),v(b)),1))'}],
    ['TABLE(v(a),-1,2,0,0,1,3)', {ngspice: 'pwl(min(max(v(a),(-1)),1),(-1),2,0,0,1,3)', ltspice: 'table(min(max(v(a),(-1)),1),(-1),2,0,0,1,3)', xyce: 'TABLE(MIN(MAX(v(a),(-1)),1),(-1),2,0,0,1,3)'}],
    ['atan2(v(a),v(b))', {ltspice: 'atan2(v(a),v(b))', pspice: 'ATAN2(v(a),v(b))'}],
    ['!v(a)', {ngspice: '(!v(a))', ltspice: '(!((v(a)>0)|(v(a)<0)))', pspice: 'IF((~(v(a)!=0)),1,0)'}],
    ['sgn(v(a))*abs(v(b))', {ngspice: '(sgn(v(a))*abs(v(b)))', xyce: '(SGN(v(a))*ABS(v(b)))'}],
  ];
  for (const [src, want] of cases) for (const [d, text] of Object.entries(want)) assert.equal(tr(src, d), text, `${d}: ${src}`);
});

test('precedence: every subexpression is parenthesized, so associativity differences cannot change the meaning', () => {
  // ngspice 41 evaluates 2^3^2 as (2^3)^2 = 64 (measured); the EEVL as 2^(3^2) = 512.
  assert.equal(tr('v(a)^3^2', 'ngspice'), '(sgn(v(a))*pow(abs(v(a)),pow(abs(3),2)))');   // exponent 9: odd
  assert.equal(tr('1+2*v(a)-v(b)/4', 'ngspice'), '((1+(2*v(a)))-(v(b)/4))');
  assert.equal(tr('-v(a)^2', 'ngspice'), '(-pow(abs(v(a)),2))');
  assert.equal(tr('(v(a)+1)*(v(b)-2)', 'pspice'), '((v(a)+1)*(v(b)-2))');
  assert.equal(tr('v(a)>1|v(b)>1&v(c)>1', 'ngspice'), '((v(a)>1)||((v(b)>1)&&(v(c)>1)))');
  // the EEVL folds a negative constant base: -2 is (-2)^3 only when written with parentheses
  assert.equal(tr('(-2)^3*v(a)', 'ngspice'), '((-8)*v(a))');
  assert.equal(tr('-2^2*v(a)', 'ngspice'), '((-pow(abs(2),2))*v(a))');
});

test('negative numbers, suffixes and node names', () => {
  assert.equal(tr('-1.5e-3*v(a)', 'ngspice'), '((-0.0015)*v(a))');
  assert.equal(tr('2m*v(a)+1meg', 'ngspice'), '((0.002*v(a))+1000000)');
  assert.equal(tr('v(N-1,x:1)+v(a$b)+v(n.1)', 'ngspice'), '((v(n-1,x:1)+v(a$b))+v(n.1))');
  assert.equal(tr('v(a,0)', 'ngspice'), 'v(a)');
  const r = translateExpression('1.2345678901234567*v(a)', 'ngspice');
  assert.ok(codes(r).includes('literal-precision'));
  assert.ok(!codes(translateExpression('1.2345678901234567*v(a)', 'ltspice')).includes('literal-precision'));
});

test('invalid and untranslatable expressions give errors, never a silent result', () => {
  for (const bad of ['v(a', 'foo(v(a))', 'v(a)+', '1/', 'TABLE(v(a),1,2,0,3)', '', 'TABLE(v(a),0,v(b),1,2)']) {
    for (const d of ['ngspice', 'pspice']) {
      const r = translateExpression(bad, d);
      assert.equal(r.ok, false, `${d}: ${bad}`);
      assert.equal(r.expression, null);
      assert.ok(r.diagnostics.some((x) => x.severity === 'error'), bad);
    }
  }
  const nested = Array.from({length: 8}).reduce((e) => `atan2(${e},${e})`, 'v(a)');   // rewrites repeat subexpressions
  assert.equal(translateExpression(nested, 'ngspice').ok, false);
  assert.match(translateExpression(nested, 'ngspice').diagnostics.at(-1).message, /exceeds 32768 characters/);
  assert.equal(translateExpression(nested, 'pspice').ok, true);
  assert.equal(translateExpression('TABLE(v(a),1,2,0,3)', 'ngspice').diagnostics.at(-1).code, 'untranslatable');   // x not increasing
  assert.equal(translateExpression('foo(v(a))', 'ngspice').diagnostics.at(-1).code, 'invalid-expression');
});

test('diagnostics: unverified dialects, rewritten and possibly divergent constructs', () => {
  for (const d of ['ltspice', 'pspice', 'xyce']) assert.ok(codes(translateExpression('v(a)', d)).includes('dialect-unverified'), d);
  assert.deepEqual(codes(translateExpression('v(a)', 'ngspice')), []);
  assert.deepEqual(codes(translateExpression('atan2(v(a),v(b))', 'ngspice')), ['rewritten-atan2']);
  assert.ok(codes(translateExpression('v(a)^v(b)', 'ngspice')).includes('power-sign'));
  assert.ok(codes(translateExpression('v(a)^0.5', 'ngspice')).includes('power-domain'));
  assert.deepEqual(codes(translateExpression('2^v(a)', 'ngspice')), []);
  assert.ok(codes(translateExpression('asin(v(a))', 'pspice')).includes('function-unconfirmed'));
  const temp = translateExpression('temp*v(a)', 'ngspice');   // ngspice-41: `temper` is defined in B sources, `temp` is not (measured)
  assert.equal(temp.expression, '(temper*v(a))');
  assert.ok(codes(temp).includes('temperature-variable'));
  assert.equal(tr('temp*v(a)', 'pspice'), '(TEMP*v(a))');
  const p = translateExpression('k*v(a)', 'ngspice', {parameters: {k: -2}});
  assert.equal(p.expression, '((-2)*v(a))');
  assert.ok(codes(p).includes('parameter-folded'));
});

test('value equivalence: the ngspice form, rewritten in EEVL syntax, gives the EEVL value (rewrites are exact in value)', () => {
  // ngspice syntax differs only in && || ?: pow pwl; map them back to EEVL functions to re-evaluate the rewritten tree.
  const back = (s) => {
    let t = s.replace(/&&/g, '&').replace(/\|\|/g, '|').replace(/\bpow\(/g, 'pwr(').replace(/\bpi\b/g, '3.141592653589793');
    // (c ? a : b) -> if(c,a,b): the exporter always parenthesizes ternaries; rewrite one without nested ternaries at a time
    for (let guard = 0; guard < 200 && t.includes('?'); guard++) {
      // find a '(' ... ')' segment containing exactly one top-level ' ? ' and ' : '
      let done = false;
      for (let i = 0; i < t.length && !done; i++) {
        if (t[i] !== '(') continue;
        let depth = 0, q = -1, c = -1, j = i;
        for (; j < t.length; j++) {
          if (t[j] === '(') depth++;
          else if (t[j] === ')') { depth--; if (depth === 0) break; }
          else if (depth === 1 && t.startsWith(' ? ', j) && q < 0) q = j;
          else if (depth === 1 && t.startsWith(' : ', j) && q >= 0 && c < 0) c = j;
        }
        if (q < 0 || c < 0) continue;
        const inner = t.slice(i + 1, j);
        if (inner.slice(q - i - 1 + 3).includes('?') || inner.slice(0, q - i - 1).includes('?')) continue;
        t = `${t.slice(0, i)}if(${t.slice(i + 1, q)},${t.slice(q + 3, c)},${t.slice(c + 3, j)})${t.slice(j + 1)}`;
        done = true;
      }
      if (!done) break;
    }
    return t.replace(/\bpwl\(/g, 'TABLE(');
  };
  const exprs = [
    compileBlock('xor', {inputs: ['a', 'b', 'c']}), compileBlock('nand', {inputs: ['a', 'b'], params: {high: 5, low: -5}}),
    compileBlock('divide', {inputs: ['a', 'b'], params: {zeroPolicy: 'clamp', eps: 1e-3}}),
    compileBlock('table', {inputs: ['a'], params: {points: [[-1, 2], [0, 0], [1, 3]]}}),
    compileBlock('limiter', {inputs: ['a'], params: {lo: -0.5, hi: 0.5}}), compileBlock('max', {inputs: ['a', 'b', 'c']}),
    'atan2(v(a),v(b))', 'atan2(v(b),v(c))', 'v(a)^3', 'v(b)^2', 'pwr(v(b),2.5)', 'limit(v(a),v(b),0.7)', '!(v(a)-0.3)', 'if(v(b),1,2)', 'v(a)==v(a)',
  ];
  const points = [{a: 0.3, b: -0.7, c: 1.2}, {a: -1.5, b: 0.0005, c: -2}, {a: 2, b: 0.9, c: -0.6}, {a: 0.3, b: 0, c: 0.1}];
  for (const e of exprs) {
    const back1 = back(tr(e, 'ngspice'));
    for (const v of points) {
      let want;
      try { want = evalAt(e, v); } catch { continue; }
      const got = evalAt(back1, v);
      assert.ok(Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want)), `${e} at ${JSON.stringify(v)}: ${got} vs ${want} (${back1})`);
    }
  }
});

test('cards and netlists: B card names, comments kept, untranslatable card kept with an error, collisions', () => {
  assert.deepEqual(translateCard('E1 out 0 VALUE={2*v(in)}', 'ngspice'), {ok: true, line: 'B1 out 0 V=(2*v(in))', name: 'B1', diagnostics: []});
  assert.equal(translateCard('Eblk out ref VALUE={v(a)}', 'xyce').line, 'Bblk out ref V={v(a)}');
  assert.equal(translateCard('E1 out 0 VALUE={v(a)>1}', 'pspice').line, 'E1 out 0 VALUE={IF((v(a)>1),1,0)}');
  assert.equal(translateCard('E1 out 0 2', 'ngspice').ok, false);
  const net = ['title', '* @block E1 gain k=2', 'V1 in 0 1', 'E1 out 0 VALUE={2*v(in)}', 'R1 out 0 1k', 'E2 o2 0 VALUE={foo(v(in))}', '.op', '.end'].join('\n');
  const r = translateNetlist(net, 'ngspice');
  assert.equal(r.ok, false);
  assert.deepEqual(r.text.split('\n'), ['title', '* @block E1 gain k=2', 'V1 in 0 1', 'B1 out 0 V=(2*v(in))', 'R1 out 0 1k', 'E2 o2 0 VALUE={foo(v(in))}', '.op', '.end']);
  assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error').map((d) => [d.line, d.code]), [[6, 'invalid-expression']]);
  assert.ok(codes(r).includes('verbatim-lines'));
  const c = translateNetlist('t\nB1 x 0 V=1\nE1 out 0 VALUE={v(x)}\n.end', 'ngspice');
  assert.equal(c.ok, false);
  assert.ok(c.diagnostics.some((d) => d.code === 'name-collision' && d.line === 3));
  assert.equal(c.text.split('\n')[2], 'E1 out 0 VALUE={v(x)}');
  assert.equal(translateNetlist(net, 'eevl').text, net);
  const u = translateNetlist('t\r\nE1 out 0 VALUE={v(a)}\r\n.end', 'pspice');
  assert.equal(u.text, 't\nE1 out 0 VALUE={v(a)}\n.end');
  assert.ok(codes(u).includes('dialect-unverified'));
  assert.ok(codes(translateNetlist('t\nG1 a 0 VALUE={v(b)}\n.end', 'ngspice')).includes('not-translated'));
});

test('LTspice translates behavioral current sources and refuses collisions or dangling current probes', () => {
  const g=translateCard('Ggain out ref VALUE={2*v(in)}','ltspice');
  assert.equal(g.ok,true);assert.equal(g.line,'Bgain out ref I=(2*v(in))');
  assert.equal(translateCard('G1 a b VALUE={v(c)}','eevl').line,'G1 a b VALUE={v(c)}');
  const net='current\nV1 in 0 1\nGgain out ref VALUE={2*v(in)}\nR1 out ref 1k\n.end';
  const result=translateNetlist(net,'ltspice');
  assert.equal(result.ok,true,JSON.stringify(result.diagnostics));
  assert.match(result.text,/^Bgain out ref I=\(2\*v\(in\)\)$/m);
  assert.ok(!result.diagnostics.some(d=>d.code==='not-translated'));
  assert.ok(translateNetlist(net,'ngspice').diagnostics.some(d=>d.code==='not-translated'));
  for(const text of [
    'title\nG1 a 0 VALUE={1}\nB1 b 0 I=1\n.end',
    'title\nE1 a 0 VALUE={1}\nG1 b 0 VALUE={1}\n.end',
    'title\nG1 a 0 VALUE={1}\nE1 b 0 VALUE={1}\n.end',
  ]) { const r=translateNetlist(text,'ltspice');assert.equal(r.ok,false);assert.ok(r.diagnostics.some(d=>d.code==='name-collision')); }
  for(const probe of ['.meas tran x FIND I(G1) AT=1m','.save @g1[i]','.print tran P(g1)']) {
    const r=translateNetlist(`title\nG1 a 0 VALUE={1}\n${probe}\n.end`,'ltspice');
    assert.equal(r.ok,false);assert.ok(r.diagnostics.some(d=>d.code==='current-reference-unsupported'));assert.match(r.text,/^G1 a 0 VALUE=/m);
  }
  const commented=translateNetlist('title\n* I(G1) is a comment\nG1 a 0 VALUE={1}\nR1 a 0 1k ; I(G1) is a comment\n.end','ltspice');
  assert.equal(commented.ok,true);assert.match(commented.text,/^B1 a 0 I=/m);
});

/* ---------- opcional: comparação do ponto de operação com o ngspice ---------- */
function findNgspice() {
  const candidates = [process.env.NGSPICE].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (r.status === 0 || /ngspice/i.test(`${r.stdout}${r.stderr}`)) {
      const m = /ngspice-(\S+)/.exec(`${r.stdout}${r.stderr}`);
      return {bin, version: m ? m[1] : 'unknown'};
    }
  }
  return null;
}

/** Casos por bloco: expressão EEVL e conjunto de pontos de entrada (a, b, c). */
function comparisonCases() {
  const cases = [
    ['gain', compileBlock('gain', {inputs: ['a'], params: {k: -2.5}})],
    ['sum', compileBlock('sum', {inputs: ['a', 'b', 'c'], params: {signs: '+-+'}})],
    ['product', compileBlock('product', {inputs: ['a', 'b', 'c']})],
    ['divide', compileBlock('divide', {inputs: ['a', 'b']})],
    ['divide-clamp', compileBlock('divide', {inputs: ['a', 'b'], params: {zeroPolicy: 'clamp', eps: 1e-3}})],
    ['min', compileBlock('min', {inputs: ['a', 'b', 'c']})],
    ['max', compileBlock('max', {inputs: ['a', 'b', 'c']})],
    ...Object.keys(MATH_FUNCTIONS).map((fn) => [`fn-${fn}`, compileBlock('mathFunction', {inputs: MATH_FUNCTIONS[fn] === 2 ? ['a', 'b'] : ['c'], params: {fn}})]),
    ['limiter', compileBlock('limiter', {inputs: ['a'], params: {lo: -0.5, hi: 0.75}})],
    ['table', compileBlock('table', {inputs: ['a'], params: {points: [[-1, 2], [0, 0], [0.5, -0.25], [1, 3]]}})],
    ['comparator', compileBlock('comparator', {inputs: ['a', 'b'], params: {high: 5, low: -5, threshold: 0.1}})],
    ['not', compileBlock('not', {inputs: ['a']})],
    ...['and', 'nand', 'or', 'nor', 'xor', 'xnor'].map((k) => [k, compileBlock(k, {inputs: ['a', 'b', 'c'], params: {high: 3.3, low: 0}})]),
    ['xor16', compileBlock('xor', {inputs: Array.from({length: 16}, (_, i) => 'abc'[i % 3])})],
    ['power-odd', 'v(a)^3'], ['power-even', 'v(b)**2'], ['pwr', 'pwr(v(b),2.5)'], ['limit-var', 'limit(v(a),v(b),0.7)'],
    ['if-numeric', 'if(v(b),1,2)'], ['not-numeric', '!(v(a)-0.25)'], ['equal', 'v(a)==v(a)'], ['diff', 'v(a,b)*2'], ['temp', 'temp*v(a)/27'],
  ];
  const points = [
    // away from exact equalities: ngspice-41 solves V1 a 0 0.3 to 0.30000000000000004 (measured), so a test at x == 0.3 would
    // compare the last bit of the node voltage, not the translation
    {a: 0.3, b: -0.7, c: 0.6}, {a: -1.5, b: 0.0005, c: 0.2}, {a: 0.35, b: 0, c: -0.3}, {a: 2, b: 0.9, c: -0.6}, {a: 0.75, b: 1.25, c: 1.5}, {a: -0.2, b: -0.4, c: 3},
  ];
  return {cases, points};
}

test('optional: operating point of every block in ngspice matches the EEVL', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const {cases, points} = comparisonCases();
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ngspice-'));
  let compared = 0, maxAbs = 0, maxRel = 0;
  const perCase = new Map(cases.map(([id]) => [id, 0]));
  try {
    points.forEach((v, k) => {
      const lines = [`eevl vs ngspice point ${k}`, `V1 a 0 ${v.a}`, `V2 b 0 ${v.b}`, `V3 c 0 ${v.c}`];
      const eevl = new Map();
      cases.forEach(([id, expr], i) => {
        const one = solveTry(`t\nV1 a 0 ${v.a}\nV2 b 0 ${v.b}\nV3 c 0 ${v.c}\nE${i} o${i} 0 VALUE={${expr}}\nR${i} o${i} 0 1k\n.end`, `o${i}`);
        if (one === null) return;   // outside the EEVL domain (error): not compared
        eevl.set(i, one);
        lines.push(`* @block E${i} ${id}`, `E${i} o${i} 0 VALUE={${expr}}`, `R${i} o${i} 0 1k`);
      });
      lines.push('.control', 'set numdgt=15', 'op', ...[...eevl.keys()].map((i) => `print v(o${i})`), '.endc', '.end');
      const text = translateNetlist(lines.join('\n'), 'ngspice');
      assert.equal(text.ok, true, JSON.stringify(text.diagnostics));
      const file = join(dir, `p${k}.cir`);
      writeFileSync(file, text.text, 'utf8');
      const run = spawnSync(ng.bin, ['-b', file], {cwd: dir, encoding: 'utf8', timeout: 60000});
      const out = `${run.stdout}${run.stderr}`;
      for (const [i, want] of eevl) {
        const m = new RegExp(`^v\\(o${i}\\) = (\\S+)`, 'm').exec(out);
        assert.ok(m, `ngspice gave no v(o${i}) for ${cases[i][0]} at point ${k}:\n${out.slice(-2000)}`);
        const got = Number(m[1]), err = Math.abs(got - want);
        // B-source literals keep 11 significant digits and print keeps 15: 1e-9 relative + 1e-12 absolute
        assert.ok(err <= 1e-12 + 1e-9 * Math.abs(want), `${cases[i][0]} at ${JSON.stringify(v)}: ngspice ${got}, EEVL ${want}`);
        maxAbs = Math.max(maxAbs, err);
        if (want !== 0) maxRel = Math.max(maxRel, err / Math.abs(want));
        compared++;
        perCase.set(cases[i][0], perCase.get(cases[i][0]) + 1);
      }
    });
  } finally { rmSync(dir, {recursive: true, force: true}); }
  for (const [id, n] of perCase) assert.ok(n > 0, `${id} was not compared at any point`);
  t.diagnostic(`ngspice-${ng.version}: ${compared} values, max abs error ${maxAbs.toExponential(2)}, max rel error ${maxRel.toExponential(2)}`);
});

function solveTry(text, node) {
  try {
    const r = solveNonlinearDC(text, {reltol: 1e-12, vntol: 1e-12, abstol: 1e-15});
    return r.converged ? r.nodeVoltages[node] : null;
  } catch { return null; }
}

test('soft limits export natively for LTspice and reject unsupported dialects',()=>{
  const expression='uplim(dnlim(v(x),0,1),2,0.5)';
  const lt=translateExpression(expression,'ltspice');
  assert.equal(lt.ok,true,JSON.stringify(lt.diagnostics));assert.match(lt.expression,/uplim\(dnlim\(/i);
  const values={x:0.3};assert.ok(Math.abs(evalAt(lt.expression,values)-evalAt(expression,values))<1e-12);
  for(const dialect of ['pspice','xyce'])assert.equal(translateExpression(expression,dialect).ok,false,dialect);
});

test('dynamic TABLE ordinates export for LTspice with explicit rejection in unverified dialects',()=>{
  const expression='table(v(x),0,v(y),1,2*v(y))';
  const lt=translateExpression(expression,'ltspice');
  assert.equal(lt.ok,true,JSON.stringify(lt.diagnostics));
  assert.match(lt.expression,/table\(/i);assert.match(lt.expression,/v\(y\)/i);
  for(const dialect of ['pspice','xyce'])assert.equal(translateExpression(expression,dialect).ok,false,dialect);
});

test('behavioral LOG exports as natural logarithm',()=>{
  const r=translateExpression('log(v(x))','ltspice');assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
  assert.match(r.expression,/ln\(/i);assert.ok(Math.abs(evalAt(r.expression,{x:2})-Math.log(2))<1e-12);
});
