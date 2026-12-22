// Etapa U5: portas físicas agrupadas na EVLM (`electrical(size=3, conductors='ABC')`): leitor, validador, IR e contratos de submodelo.
// Arquivos antigos (size sem conductors) continuam válidos; `size` 3 -> ABC e 4 -> ABCN são o padrão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expandEvlm } from '../assets/js/evlm/expand.js';
import { validateEvlm } from '../assets/js/evlm/validate.js';

const model = (ports, net = '') => `evlm 1\nmodel m\n  ports\n${ports.map((p) => `    ${p}`).join('\n')}\n  end\n${net}end\n`;
const errors = (text, lang = 'pt-BR') => (validateEvlm(text, { lang }).issues ?? []).filter((d) => d.severity === 'error');

test('conductors válido não gera diagnóstico e entra no IR em ordem canônica (a ordem escrita não importa)', () => {
  const t = model(["hv = electrical(size=3, conductors='ABC')", "mv = electrical(size=4, conductors='NCBA')", "lat = electrical(size=1, conductors='B')"]);
  assert.deepEqual(errors(t), []);
  const r = expandEvlm(t);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual(r.ir.models.m.ports.map((p) => [p.name, p.size, p.conductors]), [['hv', 3, 'ABC'], ['mv', 4, 'ABCN'], ['lat', 1, 'B']]);
});

test('size sem conductors: 3 -> ABC, 4 -> ABCN; arquivos antigos seguem válidos', () => {
  const t = model(['a = electrical(size=3)', 'b = electrical(size=4)', 'c = electrical()', 'd = electrical(size=2)']);
  assert.deepEqual(errors(t), []);
  const r = expandEvlm(t);
  assert.deepEqual(r.ir.models.m.ports.map((p) => [p.name, p.conductors]), [['a', 'ABC'], ['b', 'ABCN'], ['c', undefined], ['d', undefined]]);
});

test('conductors repetido, inválido ou que não é texto é E117', () => {
  for (const c of ["'AAB'", "'ABX'", "''", '3']) {
    const e = errors(model([`p = electrical(size=3, conductors=${c})`]));
    assert.ok(e.some((d) => d.code === 'E117'), c);
  }
});

test('conductors com tamanho diferente de size é E118', () => {
  const e = errors(model(["p = electrical(size=3, conductors='ABCN')"]));
  assert.ok(e.some((d) => d.code === 'E118' && /4 condutores/.test(d.message)), JSON.stringify(e));
});

test('mensagens nos três idiomas', () => {
  for (const [lang, re] of [['pt-BR', /condutores/], ['en', /conductors/], ['es', /conductores/]]) {
    const e = errors(model(["p = electrical(size=3, conductors='ABCN')"]), lang);
    assert.ok(e.some((d) => re.test(d.message)), lang);
  }
});

test('portas ligadas na mesma rede precisam do mesmo conjunto de condutores (E118), ABC ≠ ABCN ≠ AB', () => {
  const mism = (a, b) => errors(`evlm 1\nmodel m\n  ports\n    x = electrical(${a}, net=n1)\n    y = electrical(${b}, net=n1)\n  end\nend\n`).filter((d) => d.code === 'E118');
  assert.ok(mism("size=3, conductors='ABC'", "size=4, conductors='ABCN'").length >= 1);
  assert.ok(mism("size=3, conductors='ABC'", "size=3, conductors='ABN'").some((d) => /ABC|ABN/.test(d.message)));
  assert.deepEqual(mism("size=3, conductors='ABC'", "size=3, conductors='CBA'"), []);
  assert.deepEqual(mism('size=3', "size=3, conductors='ABC'"), []);
});

const IFACE = (child) => `evlm 1\nmodel m\n  ports\n    g = electrical(size=3, conductors='ABC')\n  end\n  netlist\n    U = child(bus=g)\n  end\n  model child\n    ports\n      bus = electrical(${child})\n    end\n  end\nend\n`;
test('porta do submodelo com outro conjunto de condutores não é igual ao pino do pai (IR guarda os dois)', () => {
  const ok = expandEvlm(IFACE("size=3, conductors='ABC'"));
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  assert.equal(ok.ir.models.m.components[0].pins.bus.conductors, 'ABC');
  assert.equal(ok.ir.models.m.components[0].pins.bus.size, 3);
  const child = ok.ir.models.child.ports[0];
  assert.deepEqual([child.size, child.conductors], [3, 'ABC']);
});

test("G (terra) é um nome reservado aceito: 'AG' é válido, entra no IR em ordem canônica e não implica aterramento", () => {
  const t = model(["p = electrical(size=2, conductors='GA')"]);
  assert.deepEqual(errors(t), []);
  const r = expandEvlm(t);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const port = r.ir.models.m.ports[0];
  assert.deepEqual([port.size, port.conductors], [2, 'AG']);
  // nenhuma referência de terra é criada pela presença do G
  assert.ok(!Object.keys(r.ir.models.m.nets ?? {}).some((n) => /^(gnd|0)$/.test(n)));
  // size 2 sem conductors continua anônimo, e conductors com tamanho diferente continua E118
  assert.equal(expandEvlm(model(['p = electrical(size=2)'])).ir.models.m.ports[0].conductors, undefined);
  assert.ok(errors(model(["p = electrical(size=3, conductors='AG')"])).some((d) => d.code === 'E118'));
});

test('mensagem de conductors inválido lista A, B, C, N e G nos três idiomas (ex.: AX)', () => {
  for (const [lang, re] of [['pt-BR', /A, B, C, N ou G/], ['en', /A, B, C, N or G/], ['es', /A, B, C, N o G/]]) {
    const e = errors(model(["p = electrical(size=2, conductors='AX')"]), lang).find((d) => d.code === 'E117');
    assert.ok(e && re.test(e.message) && /AX/.test(e.message), `${lang}: ${e?.message}`);
  }
});
