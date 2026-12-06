import {simulateMRAC} from './model.js';

self.addEventListener('message', event => {
  try {
    const result = simulateMRAC(event.data);
    const arrays = [result.time, result.r, ...result.series.flat()];
    self.postMessage({result}, arrays.map(array => array.buffer));
  } catch (error) {
    if (!error.code) console.error(error);
    self.postMessage({error: {code: error.code ?? 'workerError', details: error.details}});
  }
});
