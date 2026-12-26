import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitLimit, formatLimits, limitWithin, parseLimits } from '../assets/js/lesson-limits.js';

test('Limites da aula: texto lido, escrito igual e recusado quando não é uma faixa', () => {
  const text = 'buffer=10:40:5 mean=0.5:8 length=:200 x-axis=-3: q=::2';
  assert.deepEqual(parseLimits(text), { buffer: { min: 10, max: 40, step: 5 }, mean: { min: 0.5, max: 8 }, length: { max: 200 }, 'x-axis': { min: -3 }, q: { step: 2 } });
  assert.equal(formatLimits(parseLimits(text)), text);
  for (const wrong of ['', ' ', 'buffer', 'buffer=', 'buffer=:', 'buffer=10', 'buffer=40:10', 'buffer=10:10', 'buffer=1:9:0', 'buffer=1:9:-1', 'buffer=1e3:2e3', 'buffer=1:NaN', 'Buffer=1:2',
    'a=1:2  b=1:2', 'a=1:2,b=1:2', 'a=1:2 a=3:4', 'a=1:2:1:1', 'a=1:2&setup=1', '__proto__=1:2']) assert.equal(parseLimits(wrong), null, wrong);
});

test('Limites da aula: o valor mais próximo dentro da faixa, com o passo contado do mínimo', () => {
  for (const [value, limit, expected] of [[5, [10, 40], 10], [50, [10, 40], 40], [17.3, [10, 40], 17.3], [17, [10, 40, 5], 15], [18, [10, 40, 5], 20], [99, [10, 43, 5], 40],
    [43, [10, 43, 5], 40], [0.3, [0.1, 1, 0.1], 0.3], [0.7, [0.1, 1, 0.1], 0.7], [1, [0.1, 1, 0.1], 1], [-1, [-3, 3, 2], -1]]) {
    const [min, max, step] = limit;
    assert.equal(fitLimit(value, { min, max, step }), expected, `${value} ${limit}`);
    assert.equal(fitLimit(expected, { min, max, step }), expected);
  }
});

test('Limites da aula: só valores que o campo do aplicativo alcança', () => {
  const length = { min: 10, max: 5000, step: 10 }, mean = { min: 0.3, max: 20, step: 0.1 }, seed = { min: 1, max: 2147483647, step: 1 };
  for (const [own, limit, expected] of [
    [length, {}, [10, 5000, 10]], [length, { min: 50, max: 900, step: 20 }, [50, 900, 20]],
    // Between two values of the field, the range closes to the ones inside it, and the step grows to a multiple.
    [length, { min: 10.5 }, [20, 5000, 10]], [length, { min: 12, max: 48, step: 2.5 }, [20, 40, 10]], [length, { min: 20, max: 100, step: 25 }, [20, 100, 30]],
    [seed, { min: 2.5, max: 9.5, step: 1.5 }, [3, 9, 2]], [mean, { min: 2, max: 10, step: 0.2 }, [2, 10, 0.2]], [mean, { min: 0.7, max: 0.9 }, [0.7, 0.9, 0.1]],
    // Not beyond the application, and a step that does not fit is the one of the field.
    [length, { min: -5, max: 99999 }, [10, 5000, 10]], [length, { max: 40, step: 500 }, [10, 40, 10]],
  ]) {
    const [min, max, step] = expected, range = limitWithin(own, limit);
    assert.deepEqual(range, { min, max, step }, JSON.stringify(limit));
    for (const typed of [-1, 0.37, 5, 13, 33.3, 1e9]) {
      const value = fitLimit(typed, range), steps = (value - own.min) / own.step;
      assert.ok(value >= own.min && value <= own.max && Math.abs(steps - Math.round(steps)) < 1e-6, `${typed} ${value}`);
    }
  }
  for (const limit of [{ min: 11, max: 19 }, { min: 6000 }, { max: 5 }, { min: 41, max: 50 }]) assert.equal(limitWithin(length, limit), null, JSON.stringify(limit));
});
