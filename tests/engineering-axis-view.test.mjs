import test from 'node:test';
import assert from 'node:assert/strict';
import {createFigureView} from '../assets/js/ui/figures/figure-view.js';
import {tranWaveformSpec} from '../assets/js/circuits/analysis-figures.js';

test('simulation figure formats its visible time range and leaves coordinates unchanged', async () => {
  const events = {}, changes = []; let restyles = 0, visible = true, resizes = 0, nextRange = null;
  const div = {isConnected:true, getClientRects: () => visible ? [{}] : [], ownerDocument: {defaultView: {}}, querySelectorAll: () => [], on: (name, callback) => {events[name] = callback;}};
  const P = {
    async react(target, data, layout) {
      target.data = data; target.layout = layout; target._fullLayout = {xaxis: {range: nextRange || [0, .002]}};
      if (nextRange) { events.plotly_relayout?.({'xaxis.range[1]': nextRange[1]}); nextRange = null; }
    },
    async restyle(target, update, indices) {
      if (++restyles > 5) throw Error('recursive autorange');
      for (const i of indices) {target.data[i].text = update.text[0]; target.data[i].hovertemplate = update.hovertemplate;}
      events.plotly_relayout?.({'xaxis.autorange': true});
    },
    async relayout(target, update) {changes.push(update);},
    Icons: {camera: {}}, Plots: {resize: () => {resizes++; return Promise.reject(Error('hidden during resize'));}}
  };
  const errors = [];
  const ctx = {theme: () => ({dark:false,ink:'#000000',paper:'#ffffff',line:'#cccccc',muted:'#777777',blue:'#0000ff'}), lang: () => 'en', tr: key => key, num: String, announce: () => {}, getPlotly: async () => P, tipMode: () => true, onError: error => errors.push(error)};
  const {spec} = tranWaveformSpec({nodes: ['n'], time: [0, .001, .002], nodeVoltages: {n: [0, 1, 0]}});
  const view = createFigureView(ctx, 1, spec, div);
  await view.draw();
  assert.equal(errors.length, 0);
  assert.deepEqual(div.data[0].x, [0, .001, .002]);
  assert.deepEqual(changes.at(-1)['xaxis.range'], [0, .002], 'unit ticks preserve the autoranged coordinates');
  assert.match(changes.at(-1)['xaxis.title.text'], /ms/);
  assert.equal(div.data[0].text[1], '1 ms');
  div._fullLayout.xaxis.range = [0, .000002];
  events.plotly_relayout({'xaxis.range[0]': 0, 'xaxis.range[1]': .000002});
  for (let i = 0; i < 10 && !changes.at(-1)['xaxis.title.text'].includes('µs'); i++) await new Promise(resolve => setImmediate(resolve));
  assert.match(changes.at(-1)['xaxis.title.text'], /µs/);
  assert.deepEqual(changes.at(-1)['xaxis.range'], [0, .000002], 'unit ticks preserve the zoomed coordinates');
  assert.equal(div.data[0].x[1], .001);
  assert.equal(div.data[0].text[1], '1000 µs');
  assert.equal(restyles, 2, 'autorange emitted by restyle must not schedule another redraw');
  nextRange = [0, .003];
  const beforeReact = restyles;
  await view.draw();
  assert.equal(restyles, beforeReact + 1, 'relayout emitted by react is handled once after render, not concurrently');
  assert.deepEqual(changes.at(-1)['xaxis.range'], [0, .003]);
  events.plotly_relayout({'xaxis.autorange': true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(restyles, beforeReact + 1, 'a delayed event with the same range must not redraw again');
  visible = false; view.resize(P); assert.equal(resizes, 0, 'a hidden plot must not be resized');
  visible = true; view.resize(P); visible = false;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resizes, 1, 'a plot hidden during resize does not produce an unhandled rejection');
  assert.equal(errors.length, 0);
});
