import { PROBES } from './probes.js';

onmessage = async ({ data: { name, path } }) => {
  try { postMessage({ slides: (await PROBES[name](await import(`/libs/${name}.js`), await (await fetch(path)).arrayBuffer())).length }); } catch (error) { postMessage({ error: String(error).slice(0, 200) }); }
};
