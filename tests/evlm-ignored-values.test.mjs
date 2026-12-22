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

test('W209: só quando o valor não é conhecido antes de simular', () => {
  for (const inst of ["X = v(p=x, n=gnd, tipo='b')", "X = v(p=x, n=gnd, tipo='a', R=5)"]) assert.deepEqual(ignored(bench([inst], VARIANTS)), []);
  assert.deepEqual(ignored(bench(['X = f(p=x, n=gnd, N=M)'], COUNT, '  parameters\n    M = param(3)\n  end\n')), []);
  assert.deepEqual(ignored(bench(['X = d(p=x, n=gnd, P=40)'], derived())), [], 'uma constante calculada do parâmetro é refeita');
  const w = ignored(bench(['X = f(p=x, n=gnd, N=Nc)', 'Y = f(p=x, n=gnd)'], COUNT, '  ```evls init\n  Nc = 3;\n  ```\n'));
  assert.deepEqual(w.map((x) => [x.code, x.kind, x.severity]), [['W209', 'instanceChoiceIgnored', 'warning']]);
  assert.match(w[0].message, /X\.N .*f .*init.*\(1\)/);
});
test('W210: variants dentro de um case', () => {
  const nested = VARIANTS.replace("        netlist\n          R1 = resistor(p=p, n=n, R=R)\n        end\n", "        variants tipo\n          case 'a'\n            netlist\n              R1 = resistor(p=p, n=n, R=R)\n            end\n          case 'b'\n            netlist\n              R1 = resistor(p=p, n=n, R=R)\n            end\n        end\n");
  assert.deepEqual(ignored(bench(['X = v(p=x, n=gnd)'], nested)).map((w) => w.code), ['W210']);
});
test('W211: só o que não dá para desenhar; tamanho e desenhos válidos não avisam', () => {
  const ext = (body) => COUNT.replace(/ {2}end\n$/, `    external\n${body}    end\n  end\n`), w = (body) => ignored(bench(['X = f(p=x, n=gnd)'], ext(body)));
  assert.deepEqual(w("      symbol = box(width=120, height=80, label='F')\n      p = pin(side='left', order=1)\n      L1 = line(points=[0 0; 10 10])\n      T1 = note(text='a')\n"), []);
  const bad = w("      symbol = box(width=5000, height=80)\n      L1 = line(points=[0 0; 10 10], color='url(#x)')\n      L2 = line(points=[0 0; 10 10])\n      I1 = image(src='https://a/b.svg')\n      L3 = line(points=[0 0; 1 1], strokeWidth=99)\n");
  assert.deepEqual(bad.map((x) => x.code), ['W211']); assert.match(bad[0].message, /: width, L1, I1, L3\./);
});
test('os avisos existem nos três idiomas e não impedem simular', () => {
  const text = bench(['X = f(p=x, n=gnd, N=Nc)'], COUNT, '  ```evls init\n  Nc = 3;\n  ```\n'), all = ['pt-BR', 'en', 'es'].map((l) => ignored(text, l)[0].message);
  assert.equal(new Set(all).size, 3);
  assert.equal(validateEvlm(text, { lang: 'en' }).canSimulate, true);
});
