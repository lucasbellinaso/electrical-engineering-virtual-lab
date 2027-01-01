import { facts, PROBES, slideText } from './probes.js';

const load = name => import(`/libs/${name}.js`), bytesOf = async path => (await fetch(path)).arrayBuffer();
/** `read` for one file: how long, the size of the memory, and what came out. */
window.trial = async (name, path, expected) => {
  const library = await load(name), bytes = await bytesOf(path), start = performance.now();
  const slides = await PROBES[name](library, bytes);
  return { ms: performance.now() - start, slides: slides.length, text: slides.map(slideText).join('\n'), images: slides.reduce((total, { items }) => total + items.filter(({ kind }) => kind === 'image').length, 0), ...(expected ? { facts: facts(slides, expected) } : {}) };
};
window.model = async (name, path) => PROBES[name](await load(name), await bytesOf(path));
/** The same in a Worker, where there is no document. */
window.apart = (name, path) => new Promise(done => {
  const worker = new Worker(`/worker.js?${name}`, { type: 'module' });
  worker.onmessage = ({ data }) => { worker.terminate(); done(data); }; worker.onerror = ({ message }) => { worker.terminate(); done({ error: message || 'erro' }); };
  worker.postMessage({ name, path });
});
window.ready = true;
