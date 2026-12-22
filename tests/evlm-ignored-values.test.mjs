// Avisos W209 a W211: o que o texto diz e a simulação ainda não usa (docs/COMPONENTES-PERSONALIZADOS.md, F0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvlm } from '../assets/js/evlm/run.js';

const PORTS = '    ports\n      p = electrical()\n      n = electrical()\n    end\n';
const VARIANTS = `  model v
${PORTS}    parameters
      tipo = param('a', choices=['a', 'b'])
      R = param(2)
    end
    variants tipo
      case 'a'
        netlist
          R1 = resistor(p=p, n=n, R=R)
        end
      case 'b'
        netlist
          R1 = resistor(p=p, n=n, R=10*R)
        end
    end
  end
`;
const COUNT = `  model f\n${PORTS}    parameters\n      N = param(1, structural=true)\n    end\n    netlist\n      for k = 1:N\n        R(k) = resistor(p=p, n=n, R=20)\n      end\n    end\n  end\n`;
const derived = (expr = '20^2/P') => `  model d\n${PORTS}    constants\n      Rd = const(${expr})\n      Re = const(2*Rd)\n    end\n    parameters\n      P = param(10)\n      Q = param(1)\n    end\n    netlist\n      R1 = resistor(p=p, n=n, R=Re + Q)\n    end\n  end\n`;
const bench = (instances, sub, params = '') => `evlm 1\nmodel t\n${params}  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=x, n=gnd, V=20)\n    ${instances.join('\n    ')}\n  end\n${sub}end\n`;
const ignored = (text, lang = 'pt-BR') => validateEvlm(text, { lang }).problems.filter((p) => /^W2(09|10|11)$/.test(p.code));

test('W209: o tipo de variants escolhido pela instância, mesmo com duas instâncias e em qualquer ordem', () => {
  const a = "X = v(p=x, n=gnd)", b = "Y = v(p=x, n=gnd, tipo='b')";
  for (const list of [[a, b], [b, a]]) {
    const w = ignored(bench(list, VARIANTS));
    assert.deepEqual(w.map((x) => [x.code, x.kind, x.severity]), [['W209', 'instanceChoiceIgnored', 'warning']]);
    assert.match(w[0].message, /Y\.tipo/); assert.match(w[0].message, /'a'/);
    assert.equal(w[0].line, 6 + list.indexOf(b));
  }
});
test('W209: o valor igual ao padrão e o parâmetro comum não avisam', () => {
  assert.deepEqual(ignored(bench(["X = v(p=x, n=gnd, tipo='a', R=5)"], VARIANTS)), []);
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd, N=1)'], COUNT)), []);
});
test('W209: parâmetro estrutural, também quando vem de um parâmetro do modelo de cima', () => {
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd, N=3)'], COUNT)).map((w) => w.kind), ['instanceChoiceIgnored']);
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd, N=M)'], COUNT, '  parameters\n    M = param(3)\n  end\n')).map((w) => w.kind), ['instanceChoiceIgnored']);
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd, N=M)'], COUNT, '  parameters\n    M = param(1)\n  end\n')), []);
});
test('W209: constante calculada de um parâmetro, direta ou por outra constante', () => {
  const w = ignored(bench(['X = d(p=x, n=gnd, P=40)'], derived()));
  assert.deepEqual(w.map((x) => [x.code, x.kind]), [['W209', 'instanceConstantIgnored']]);
  assert.match(w[0].message, /Rd/);
  assert.deepEqual(ignored(bench(['X = d(p=x, n=gnd, Q=4)'], derived())), [], 'um parâmetro que nenhuma constante lê');
  assert.deepEqual(ignored(bench(['X = d(p=x, n=gnd, P=40)'], derived('4'))), []);
});
test('W210: variants dentro de um case', () => {
  const nested = VARIANTS.replace("        netlist\n          R1 = resistor(p=p, n=n, R=R)\n        end\n", "        variants tipo\n          case 'a'\n            netlist\n              R1 = resistor(p=p, n=n, R=R)\n            end\n          case 'b'\n            netlist\n              R1 = resistor(p=p, n=n, R=R)\n            end\n        end\n");
  assert.deepEqual(ignored(bench(['X = v(p=x, n=gnd)'], nested)).map((w) => w.code), ['W210']);
});
test('W211: tamanho e desenhos do símbolo; rótulo e pinos não avisam', () => {
  const ext = (body) => COUNT.replace(/ {2}end\n$/, `    external\n${body}    end\n  end\n`);
  const w = ignored(bench(['X = f(p=x, n=gnd)'], ext("      symbol = box(width=120, height=80, label='F')\n      p = pin(side='left', order=1)\n      L1 = line(points=[0 0; 10 10])\n")));
  assert.deepEqual(w.map((x) => x.code), ['W211']); assert.match(w[0].message, /width, height, L1/);
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd)'], ext("      symbol = box(label='F')\n      p = pin(side='left', order=1)\n"))), []);
});
test('os avisos existem nos três idiomas e não impedem simular', () => {
  const text = bench(["X = v(p=x, n=gnd, tipo='b')"], VARIANTS), all = ['pt-BR', 'en', 'es'].map((l) => ignored(text, l)[0].message);
  assert.equal(new Set(all).size, 3);
  assert.equal(validateEvlm(text, { lang: 'en' }).canSimulate, true);
});
