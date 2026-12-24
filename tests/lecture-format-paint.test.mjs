import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paintLectureFormat, pickLectureFormat } from '../assets/js/lecture/format-paint.js';

const text = (attrs, ...children) => ({ tag: 'div', attrs: { 'data-role': 'text', ...attrs }, children: [{ tag: 'p', attrs: {}, children }] });
const shape = (kind, attrs = {}, ...children) => ({ tag: 'div', attrs: { 'data-shape': kind, ...attrs }, children });

test('Lecture: o pincel leva a aparência e não o texto nem a forma', () => {
  const source = shape('box', { 'data-fill': 'accent', 'data-stroke-width': '6', 'data-color': 'white', 'data-size': '28' }, 'origem');
  const format = pickLectureFormat(source);
  const target = shape('ellipse', { 'data-opacity': '0.5' }, 'destino');
  paintLectureFormat(target, format);
  assert.deepEqual(target, shape('ellipse', { 'data-fill': 'accent', 'data-stroke-width': '6', 'data-color': 'white', 'data-size': '28' }, 'destino'));
  const line = shape('line');
  paintLectureFormat(line, format);
  assert.equal(line.attrs['data-fill'], undefined, 'uma linha não tem preenchimento');
  assert.equal(line.attrs['data-stroke-width'], '6');
  const box = text({}, 'um ', { tag: 'span', attrs: { 'data-size': '10' }, children: ['dois'] });
  paintLectureFormat(box, format);
  assert.deepEqual(box, text({ 'data-size': '28', 'data-color': 'white', 'data-valign': 'middle' }, 'um dois'));
  assert.equal(pickLectureFormat({ tag: 'img', attrs: { src: 'x', alt: '' }, children: [] }), null);
});

test('Lecture: o pincel leva a posição vertical que se vê, também entre forma e caixa de texto', () => {
  const box = text({}, 'caixa');
  paintLectureFormat(box, pickLectureFormat(shape('box', {}, 'forma')));
  assert.equal(box.attrs['data-valign'], 'middle');
  const form = shape('box', {}, 'forma');
  paintLectureFormat(form, pickLectureFormat(text({}, 'caixa')));
  assert.equal(form.attrs['data-valign'], 'top');
  paintLectureFormat(form, pickLectureFormat(shape('ellipse', {}, 'forma')));
  assert.equal(form.attrs['data-valign'], undefined, 'o padrão do destino não é escrito');
  paintLectureFormat(box, pickLectureFormat(text({}, 'outra')));
  assert.equal(box.attrs['data-valign'], undefined);
});
