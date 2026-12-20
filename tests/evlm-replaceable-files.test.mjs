// Etapa C dos modelos substituíveis (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, seções 4 e 7): modelos em arquivos .evlm da pasta
// aberta (component('cargas/rl.evlm'), 'x.evlm#sub'), caminhos relativos, dependências com SHA-256, erros dentro do arquivo com a sua
// linha, a pré-passagem que reúne os arquivos, e component/ismodel no EEVL Scripts com simulate, validate e otimização.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { collectFiles, joinPath, fileRefs, withSkipped, FILE_LIMITS } from '../assets/js/evlm/files.js';
import { prepareRunFiles } from '../experiments/scripts/files-io.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { runModel } from '../assets/js/fastsim/runner.js';

const rt = { ...runtime, ...support };
const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const run = (m, p) => runModel(m, p, { loader });

const RL_BODY = (name = 'rl') => `model ${name}
  parameters
    R = param(5)
    L = param(1e-3)
  end
  ports
    p = electrical()
    n = electrical()
  end
  netlist
    R1 = resistor(p=p, n=m, R=R)
    L1 = inductor(p=m, n=n, L=L)
  end
  simulation = transient(tStop=1, dt=1e-3)
end
`;
const MAIN = (dflt, extra = '') => `evlm 1
model carga
  parameters
    Load = param(${dflt})
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R0 = resistor(p=a, n=b, R=1)
    Z1 = Load(p=b, n=gnd)
    VM = voltmeter(p=b, n=gnd, v=vb)
    AM = ammeter(p=gnd, n=gnd2, i=ig)
  end
  simulation = transient(tStop=2e-3, dt=1e-5)
${extra}end
`;
const LOCAL_RL = (R) => MAIN(`component(rl, R=${R})`, RL_BODY().replace('  simulation = transient(tStop=1, dt=1e-3)\n', '').replace(/^/gm, '  ') + '\n');
const FILES = {
  'cargas/rl.evlm': `evlm 1\n${RL_BODY()}`,
  'cargas/rl2.evlm': `evlm 1\n${RL_BODY().replace('R = param(5)', 'R = param(7)')}`,
  'controles.evlm': `evlm 1
model controles
  netlist
    G = ground(p=gnd)
  end
  ${RL_BODY('rl_sub').replace(/\n/g, '\n  ')}
end
`,
};
const opts = (extra = {}) => ({ files: FILES, path: 'main.evlm', lang: 'pt-BR', ...extra });
const sim = async (text, o = {}) => { const r = await runEvlm(text, { ...opts(o), run }); assert.ok(r.ok, JSON.stringify(r.problems)); return r; };
const same = (a, b, label) => assert.deepEqual(Object.fromEntries(Object.entries(a.signals).map(([k, v]) => [k, Array.from(v)])), Object.fromEntries(Object.entries(b.signals).map(([k, v]) => [k, Array.from(v)])), label);
const errs = (text, o = {}) => validateEvlm(text, opts(o)).problems.filter((p) => p.severity === 'error');
const errAt = (text, o, re, line) => { const e = errs(text, o); assert.ok(e.some((p) => re.test(p.message) && (line === undefined || p.line === line)), `${re}@${line}: ${JSON.stringify(e.map((p) => `${p.code}@${p.line} ${p.message}`))}`); };

test('modelo de um arquivo da pasta: igual ao submodelo local, com a dependência e o SHA-256 do arquivo', async () => {
  const text = MAIN("component('cargas/rl.evlm', R=2)");
  same(await sim(text), await sim(LOCAL_RL(2)), 'arquivo = local');
  const c = compileEvlm(text, { engine: FASTSIM_ENGINE, ...opts() });
  assert.deepEqual(c.ir.dependencies, [{ path: 'cargas/rl.evlm', sha256: createHash('sha256').update(FILES['cargas/rl.evlm']).digest('hex') }]);
  const z = c.ir.models.carga.components.find((x) => x.name === 'Z1');
  assert.equal(z.via, 'Load');
  assert.equal(c.ir.models[z.type].file, 'cargas/rl.evlm');
  // o submodelo de um arquivo ('x.evlm#sub'), e o valor dado de fora com origem file
  same(await sim(MAIN("component('controles.evlm#rl_sub', R=2)")), await sim(LOCAL_RL(2)), '#sub');
  same(await sim(MAIN("component('#rl', R=9)", RL_BODY().replace(/^/gm, '  ').replace('    simulation = transient(tStop=1, dt=1e-3)\n', '') + '\n'), { values: { Load: { source: 'file', ref: 'cargas/rl2.evlm', params: { R: 2 } } } }), await sim(LOCAL_RL(2)), 'valor de fora');
  // o descritor devolvido volta igual: r.parameters.Load
  const r = await sim(text);
  assert.deepEqual(r.parameters.Load, { evlm: 'model/1', source: 'file', ref: 'cargas/rl.evlm', params: { R: 2 }, pins: {} });
  same(await sim(text, { values: { Load: r.parameters.Load } }), r, 'ida e volta');
});

test('caminhos: relativos ao arquivo que escreve, nada fora da pasta, arquivo ausente, sintaxe e erro dentro do arquivo', async () => {
  // o principal numa subpasta: ../cargas/rl.evlm
  same(await sim(MAIN("component('../cargas/rl.evlm', R=2)"), { path: 'conv/main.evlm' }), await sim(LOCAL_RL(2)), 'relativo');
  assert.equal(joinPath('conv', '../cargas/./rl.evlm'), 'cargas/rl.evlm');
  for (const bad of ['../../x.evlm', '/etc/x.evlm', 'https://x/y.evlm', 'C:/x.evlm']) assert.equal(joinPath('conv', bad), null, bad);
  errAt(MAIN("component('../fora.evlm')"), {}, /fica fora da pasta aberta/, 4);
  errAt(MAIN("component('cargas/nada.evlm')"), {}, /cargas\/nada.evlm \(modelo de Load\) não está na pasta aberta/, 4);
  errAt(MAIN("component('controles.evlm#rl_su')"), {}, /controles.evlm#rl_su de Load não existe.*controles.evlm#rl_sub/, 4);
  errAt(MAIN("component('cargas/rl.evlm')"), { files: null }, /aqui não são lidos/, 4);
  errAt(MAIN("component('cargas/q.evlm')"), { files: { ...FILES, 'cargas/q.evlm': 'evlm 1\nmodel q\n  netlist\n    R1 = resistor(p=a, n=gnd, R=1\n  end\nend\n' } }, /cargas\/q.evlm de Load tem um erro de sintaxe na linha 4/, 4);
  // um erro dentro do arquivo sai na linha do component(...), com o arquivo e a linha dele
  const broken = { ...FILES, 'cargas/rl.evlm': FILES['cargas/rl.evlm'].replace('R1 = resistor(p=p, n=m, R=R)', 'R1 = resistr(p=p, n=m, R=R)') };
  const e = errs(MAIN("component('cargas/rl.evlm')"), { files: broken }).find((p) => p.code === 'E101');
  assert.ok(e && e.line === 4 && e.file === 'cargas/rl.evlm' && e.fileLine === 12 && /^cargas\/rl.evlm:12: /.test(e.message), JSON.stringify(e));
});

test('arquivos que pedem arquivos, nomes iguais em arquivos diferentes e ciclo entre arquivos', () => {
  // o arquivo e o texto principal têm um submodelo rl cada: um não vê o do outro
  const files = { ...FILES, 'a.evlm': `evlm 1\nmodel a\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    X = rl(p=p, n=n)\n  end\n  ${RL_BODY().replace('R = param(5)', 'R = param(11)').replace(/\n/g, '\n  ')}\nend\n` };
  const local = MAIN("component('a.evlm')", RL_BODY().replace(/^/gm, '  ').replace('    simulation = transient(tStop=1, dt=1e-3)\n', '') + '\n');
  const c = compileEvlm(local, { engine: FASTSIM_ENGINE, ...opts({ files }) });
  assert.ok(c.canSimulate, JSON.stringify(c.problems));
  const a = c.ir.models.f_a, inner = c.ir.models[a.components[0].type];
  assert.equal(inner.parameters.R.value, 11, 'o rl do arquivo, não o do texto principal');
  // ciclo: a1.evlm pede b1.evlm, que pede a1.evlm
  const ab = { 'a1.evlm': "evlm 1\nmodel a1\n  parameters\n    M = param(component('b1.evlm'))\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    X = M(p=p, n=n)\n  end\nend\n",
    'b1.evlm': "evlm 1\nmodel b1\n  parameters\n    M = param(component('a1.evlm'))\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    X = M(p=p, n=n)\n  end\nend\n" };
  errAt(MAIN("component('a1.evlm')"), { files: ab }, /Submodelos em ciclo: a1.evlm > M: b1.evlm > M: a1.evlm/);
  assert.equal(validateEvlm(MAIN("component('a1.evlm')"), opts({ files: ab })).canSimulate, false);
});

test('a pré-passagem reúne os arquivos pedidos (no texto, nos arquivos e nos valores), relativos a quem pede', () => {
  const read = (p) => FILES[p] ?? ({ 'conv/x.evlm': "evlm 1\nmodel x\n  parameters\n    M = param(component('../cargas/rl2.evlm'))\n  end\nend\n" })[p] ?? null;
  const r = collectFiles(MAIN("component('conv/x.evlm')"), { path: 'main.evlm', values: { Outro: { source: 'file', ref: 'cargas/rl.evlm' } }, read });
  assert.deepEqual(Object.keys(r.files).sort(), ['cargas/rl.evlm', 'cargas/rl2.evlm', 'conv/x.evlm']);
  assert.deepEqual(collectFiles(MAIN("component('nada.evlm')"), { path: 'main.evlm', read }).missing, ['nada.evlm']);
  assert.deepEqual(Object.keys(collectFiles(MAIN("component('../fora.evlm')"), { path: 'main.evlm', read }).files), []);
});

test('o arquivo de dependência muda entre execuções: outra impressão digital e outro resultado, A, B, A', async () => {
  const text = MAIN("component('cargas/rl.evlm')");
  const B = { ...FILES, 'cargas/rl.evlm': FILES['cargas/rl.evlm'].replace('R = param(5)', 'R = param(2)') };
  const a1 = await sim(text), b = await sim(text, { files: B }), a2 = await sim(text);
  same(a1, a2, 'A, B, A');
  assert.notDeepEqual(Array.from(a1.signals.VM), Array.from(b.signals.VM));
  assert.notEqual(a1.dependencies[0].sha256, b.dependencies[0].sha256);
  assert.equal(b.dependencies[0].sha256, sha256Text(B['cargas/rl.evlm']));
});

// ---- EEVL Scripts -------------------------------------------------------------------------------------------------------------------
// a pasta do EEVL Scripts é lida só na raiz (como readmatrix): os arquivos ficam lado a lado
const SCRIPT_FILES = { 'rl.evlm': FILES['cargas/rl.evlm'], 'rl2.evlm': FILES['cargas/rl2.evlm'], 'main.evlm': MAIN("component('rl.evlm')"), 'local.evlm': LOCAL_RL(2) };
async function script(src, mode, files = SCRIPT_FILES) {
  const r = translate(src, { mode, validate: true });
  if (!r.ok) return { compile: r.errors.map((e) => e.code) };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null), calls = [];
  let out = '';
  const sink = (t) => { out += t; };
  const session = { format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) };
  const hooks = () => { rt.setOutputSink(sink); rt.setSession(session); rt.setFileSession({ files, folder: 'proj' }); };
  const evlm = async (req) => { calls.push(req); try { return req.op === 'validate' ? validateEvlm(req.text, req) : await runEvlm(req.text, { ...req, run }); } finally { hooks(); } };
  const io = { env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write: sink, evlm, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  hooks();
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') await mod.main(rt, env, io);
    else {
      const g = mod.main(rt, env, io);
      for (let s = g.next(); !s.done;) {
        if (s.value && typeof s.value.then === 'function') {
          let v, failed = false;
          try { v = await s.value; } catch (e) { v = e; failed = true; }
          s = failed ? g.throw(v) : g.next(v);
        } else s = g.next();
      }
    }
  } catch (e) { err = e; }
  return { env, out, err, calls };
}
const both = async (src, files) => [await script(src, 'debug', files), await script(src, 'fast', files)];
const get = (s, k) => s.elems[0].get(k);
const col = (m) => Array.from(m.re);

test('component e ismodel no EEVL Scripts: o envelope, pins por estrutura e arrays de descritores', async () => {
  for (const { env, err } of await both(`Q = component('mosfet', 'Ron', 0.05);
pins.p = 'd'; pins.n = 's';
Q2 = component('mosfet', 'Ron', 0.05, 'pins', pins);
L = component('#rl', 'R', 2);
F = component('cargas/rl.evlm');
A(1) = component('resistor', 'R', 3);
A(2) = component('igbt', 'Vce0', 1.2);
ok = [ismodel(Q), ismodel(A(2)), ismodel(struct('a', 1)), ismodel(3)];`)) {
    assert.equal(err, null, String(err?.message));
    assert.deepEqual(env.Q.fields, ['evlm', 'source', 'ref', 'params', 'pins']);
    assert.deepEqual([get(env.Q, 'evlm'), get(env.Q, 'source'), get(env.Q, 'ref'), get(get(env.Q, 'params'), 'Ron')], ['model/1', 'catalog', 'mosfet', 0.05]);
    assert.deepEqual([get(get(env.Q2, 'pins'), 'p'), get(get(env.Q2, 'pins'), 'n')], ['d', 's']);
    assert.deepEqual([get(env.L, 'source'), get(env.L, 'ref'), get(env.F, 'source')], ['local', 'rl', 'file']);
    assert.equal(env.A.cols, 2);
    assert.deepEqual(col(env.ok), [1, 1, 0, 0]);
  }
  for (const [src, re] of [["Q = component(3);", /component recebe o modelo/], ["Q = component('mosfet', 'Ron');", /component recebe o modelo/],
    ["Q = component('mosfet', 'Ron', struct('a', 1));", /Ron/], ["p.p = 3; Q = component('mosfet', 'pins', p);", /pins.p/]]) {
    const [d] = await both(src);
    assert.match(String(d.err?.message ?? ''), re, src);
  }
});

test('simulate e validate com descritores: arquivo, local e catálogo, nos dois modos, e o descritor de volta em r.params', async () => {
  const ref = await sim(LOCAL_RL(2));
  for (const { env, err, calls } of await both(`r1 = simulate('main.evlm', 'Load', component('rl.evlm', 'R', 2));
p.Load = component('rl2.evlm', 'R', 2);
r2 = simulate('main.evlm', p);
r3 = simulate('local.evlm');
r4 = simulate('main.evlm', 'Load', r1.params.Load);
[ok, problemas] = validate('main.evlm', 'Load', component('nada.evlm'));`)) {
    assert.equal(err, null, String(err?.message));
    for (const k of ['r1', 'r2', 'r3', 'r4']) assert.deepEqual(col(get(get(env[k], 'signals'), 'VM')), Array.from(ref.signals.VM), k);
    assert.equal(get(get(get(get(env.r1, 'params'), 'Load'), 'params'), 'R'), 2);
    assert.equal(env.ok, false);
    assert.match(get(env.problemas, 'message'), /nada.evlm/);
    // a pré-passagem leu os arquivos no Worker do script e os mandou no pedido
    assert.deepEqual(Object.keys(calls[0].files).sort(), ['rl.evlm']);
    assert.equal(calls[0].path, 'main.evlm');
  }
});

test('otimização sobre um parâmetro interno do modelo escolhido, nos dois modos', async () => {
  // o R da carga que faz vb chegar a 5 V no fim (fonte de 10 V com 1 Ω em série): R = 1 Ω
  const src = `R = fminbnd(@custo, 0.2, 4);
function e = custo(R)
  r = simulate('main.evlm', 'Load', component('rl.evlm', 'R', R));
  v = r.signals.VM;
  e = abs(v(end) - 5);
end`;
  for (const x of await both(src)) {
    const { env, err } = x;
    assert.ok(!x.compile, JSON.stringify(x.compile));
    assert.equal(err, null, String(err?.message));
    assert.ok(Math.abs(env.R - 1) < 0.05, String(env.R));
  }
});

test('a pré-passagem segue as regras léxicas: comentários, textos com component, aspas dobradas, cercas e a transposta', () => {
  const text = [
    "% component('a.evlm')",
    "x = 'component(\"b.evlm\")'   % um texto com a palavra component não conta",
    "M = param(component('c.evlm'))  % component('d.evlm') no fim da linha",
    "N = param(component( 'it''s.evlm#sub' ))",
    "# component('e.evlm')",
    '```evls functions',
    "q = component('f.evlm');",
    '```',
    'K = param(',
    "  component('g.evlm'))",
    "y = z'; w = component('h.evlm');",
  ].join('\n');
  assert.deepEqual(fileRefs(text), ['c.evlm', "it's.evlm#sub", 'g.evlm', 'h.evlm']);
  // 32 referências comentadas, com os arquivos existindo, não gastam o limite: a de verdade é lida
  const many = Array.from({ length: 32 }, (_, k) => `% M${k} = param(component('x${k}.evlm'))`).join('\n') + "\nR = param(component('real.evlm'))";
  const files = Object.fromEntries([...Array.from({ length: 32 }, (_, k) => [`x${k}.evlm`, 'evlm 1\n']), ['real.evlm', 'evlm 1\n']]);
  const got = collectFiles(many, { path: 'main.evlm', read: (p) => files[p] ?? null });
  assert.deepEqual(Object.keys(got.files), ['real.evlm']);
  assert.deepEqual(got.skipped, {});
});

test('limites: quantidade, profundidade e tamanho são diagnósticos próprios, separados do arquivo ausente', () => {
  const leaf = (k) => `evlm 1\nmodel f${k}\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    R1 = resistor(p=p, n=n, R=1)\n  end\nend\n`;
  // quantidade: o principal pede 33 arquivos
  const params = Array.from({ length: 33 }, (_, k) => `    L${k} = param(component('f${k}.evlm'))`).join('\n');
  const inst = Array.from({ length: 33 }, (_, k) => `    Z${k} = L${k}(p=b, n=gnd)`).join('\n');
  const main = `evlm 1\nmodel m\n  parameters\n${params}\n  end\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=b, n=gnd, V=1)\n${inst}\n  end\nend\n`;
  const files = Object.fromEntries(Array.from({ length: 33 }, (_, k) => [`f${k}.evlm`, leaf(k)]));
  const got = collectFiles(main, { path: 'main.evlm', read: (p) => files[p] ?? null });
  assert.equal(Object.keys(got.files).length, FILE_LIMITS.files);
  assert.deepEqual(got.skipped, { 'f32.evlm': 'count' });
  errAt(main, { files: withSkipped(got) }, /f32.evlm de L32 não foi lido: o modelo passa do limite de 32 arquivos/);
  // profundidade: uma cadeia c0 -> c1 -> ... -> c10
  const chain = (k) => `evlm 1\nmodel c${k}\n  parameters\n    M = param(component('c${k + 1}.evlm'))\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    X = M(p=p, n=n)\n  end\nend\n`;
  const cf = Object.fromEntries(Array.from({ length: 11 }, (_, k) => [`c${k}.evlm`, chain(k)]));
  const deep = collectFiles(MAIN("component('c0.evlm')"), { path: 'main.evlm', read: (p) => cf[p] ?? null });
  assert.equal(Object.values(deep.skipped)[0], 'depth');
  errAt(MAIN("component('c0.evlm')"), { files: withSkipped(deep) }, /não foi lido: a cadeia de arquivos passa de 8 níveis/);
  // tamanho: grande demais para ler
  const big = collectFiles(MAIN("component('grande.evlm')"), { path: 'main.evlm', read: () => ({ error: 'fileTooLarge' }) });
  assert.deepEqual(big.skipped, { 'grande.evlm': 'size' });
  errAt(MAIN("component('grande.evlm')"), { files: withSkipped(big) }, /grande.evlm de Load não foi lido: passa de/);
  // e o ausente continua sendo ausente
  assert.deepEqual(collectFiles(MAIN("component('nada.evlm')"), { path: 'main.evlm', read: () => null }).missing, ['nada.evlm']);
});

// ---- a página do EEVL Scripts: prepareRunFiles numa pasta simulada, com subpastas -------------------------------------------------
class FakeFile { constructor(data) { this.data = data; this.size = Buffer.byteLength(data); } async text() { return this.data; } }
class FakeDir {
  constructor(name = 'proj') { this.kind = 'directory'; this.name = name; this.map = new Map(); this.reads = []; }
  put(path, data, root = this) {
    const [head, ...rest] = path.split('/');
    if (!rest.length) { const dir = this; this.map.set(head, { kind: 'file', name: head, async getFile() { root.reads.push(dir === root ? head : `${dir.name}/${head}`); return new FakeFile(data); } }); return this; }
    if (!this.map.has(head)) this.map.set(head, new FakeDir(head));
    this.map.get(head).put(rest.join('/'), data, root);
    return this;
  }
  async *entries() { for (const e of [...this.map]) yield e; }
  async getFileHandle(n) { const h = this.map.get(n); if (!h || h.kind !== 'file') throw new DOMException('x', 'NotFoundError'); return h; }
  async getDirectoryHandle(n) { const h = this.map.get(n); if (!h || h.kind !== 'directory') throw new DOMException('x', 'NotFoundError'); return h; }
}
const BIPOLE = (name, R) => `evlm 1\nmodel ${name.replace(/[^A-Za-z0-9_]/g, '_')}\n  parameters\n    R = param(${R})\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    R1 = resistor(p=p, n=n, R=R)\n  end\nend\n`;
const PROJ_MAIN = `evlm 1
model main
  parameters
    L1 = param(component('carga-rl.evlm'))
    L2 = param(component('carga RL.evlm'))
    L3 = param(component('sum.evlm'))
    L4 = param(component('a/x.evlm'))
    Q = param(component('resistor', R=5))
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    Z1 = L1(p=a, n=gnd)
    Z2 = L2(p=a, n=gnd)
    Z3 = L3(p=a, n=gnd)
    Z4 = L4(p=a, n=gnd)
    Z5 = Q(p=a, n=gnd)
    AM = ammeter(p=gnd, n=g2, i=ig)
  end
  simulation = transient(tStop=1e-4, dt=1e-5)
end
`;
const projDir = () => new FakeDir()
  .put('main.evlm', PROJ_MAIN)
  .put('carga-rl.evlm', BIPOLE('carga_rl', 2)).put('carga RL.evlm', BIPOLE('carga RL', 3)).put('sum.evlm', BIPOLE('soma', 4))
  .put('a/x.evlm', "evlm 1\nmodel x\n  parameters\n    M = param(component('../b/rl.evlm'))  % component('../a/rl.evlm') comentado\n  end\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    X = M(p=p, n=n)\n  end\nend\n")
  .put('a/rl.evlm', BIPOLE('rl', 100)).put('b/rl.evlm', BIPOLE('rl', 7))
  .put('Semicondutores/SiC/C3M0065100K.evlm', BIPOLE('C3M0065100K', 9))
  .put('outro/não usado.evlm', 'isto nem é .evlm').put('dados.csv', '1,2');

test('prepareRunFiles lê as dependências .evlm pelo caminho: hífen, espaço, nome reservado, subpastas, ../ e só o que é pedido', async () => {
  const d = projDir();
  const source = "r = simulate('main.evlm', 'Q', component('Semicondutores/SiC/C3M0065100K.evlm'));";
  const out = await prepareRunFiles({ source, dirHandle: d });
  for (const p of ['main.evlm', 'carga-rl.evlm', 'carga RL.evlm', 'sum.evlm', 'a/x.evlm', 'b/rl.evlm', 'Semicondutores/SiC/C3M0065100K.evlm']) {
    assert.ok(typeof out.files[p] === 'string' && out.files[p].startsWith('evlm 1'), p);
  }
  assert.ok(!('outro/não usado.evlm' in out.files) && !('dados.csv' in out.files), 'nada além do que é pedido (e das funções)');
  assert.ok(!d.reads.includes('outro/não usado.evlm'));
  // o mesmo script roda com esses arquivos, nos dois modos: cada carga lida do seu arquivo (b/rl.evlm, não a/rl.evlm)
  const ref = await runEvlm(PROJ_MAIN, { files: Object.fromEntries(Object.entries(out.files).filter(([k]) => k !== 'main.evlm')), path: 'main.evlm', values: { Q: { source: 'file', ref: 'Semicondutores/SiC/C3M0065100K.evlm' } }, run });
  assert.ok(ref.ok, JSON.stringify(ref.problems));
  const c = compileEvlm(PROJ_MAIN, { engine: FASTSIM_ENGINE, files: out.files, path: 'main.evlm' });
  const x = Object.values(c.ir.models).find((m) => m.file === 'b/rl.evlm');
  assert.equal(x?.parameters.R.value, 7);
  for (const { env, err, calls } of await both(source, out.files)) {
    assert.equal(err, null, String(err?.message));
    assert.deepEqual(Object.keys(calls[0].files).sort(), ['Semicondutores/SiC/C3M0065100K.evlm', 'a/x.evlm', 'b/rl.evlm', 'carga RL.evlm', 'carga-rl.evlm', 'sum.evlm']);
    assert.ok(env.r);
  }
});

test('o limite de 32 conta as leituras tentadas: 50 referências a arquivos que não existem fazem 32 leituras', () => {
  const text = Array.from({ length: 50 }, (_, k) => `    L${k} = param(component('nada${k}.evlm'))`).join('\n');
  let reads = 0;
  const got = collectFiles(`evlm 1\nmodel m\n  parameters\n${text}\n  end\nend\n`, { path: 'main.evlm', read: () => { reads++; return null; } });
  assert.equal(reads, FILE_LIMITS.files);
  assert.equal(got.missing.length, FILE_LIMITS.files);
  assert.equal(Object.values(got.skipped).filter((x) => x === 'count').length, 50 - FILE_LIMITS.files);
});

test('ismodel só é verdadeiro para o que simulate aceita', async () => {
  const src = `Q = component('mosfet', 'Ron', 0.05);
a = ismodel(Q);
B = Q; B.source = 'web'; b = ismodel(B);
C = Q; C.ref = ''; c = ismodel(C);
D = Q; D.source = 'file'; d = ismodel(D);
E = Q; E.params = 3; e = ismodel(E);
F = Q; F.pins.p = 3; f = ismodel(F);
G = Q; G.evlm = 'model/2'; g = ismodel(G);
H = Q; H.extra = 1; h = ismodel(H);
I = Q; I.params.Ron = struct('a', 1); i = ismodel(I);
J = Q; J.source = 'local'; J.ref = 'a b'; j = ismodel(J);
K = component('rl.evlm'); k = ismodel(K);
L = component('#carga_rl'); l = ismodel(L);`;
  for (const { env, err } of await both(src)) {
    assert.equal(err, null, String(err?.message));
    assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((n) => env[n]), [true, false, false, false, false, false, false, false, false, false, true, true]);
  }
  // o que ismodel recusa, simulate também recusa
  const [d] = await both("Q = component('mosfet'); Q.source = 'file'; r = simulate('main.evlm', 'Load', Q);");
  assert.match(String(d.err?.message ?? ''), /em ref/);
});
