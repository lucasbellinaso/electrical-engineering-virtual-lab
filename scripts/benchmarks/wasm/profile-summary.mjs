// Agrega self-time de um .cpuprofile por arquivo e por função.
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2]));
const self = new Map(); const dt = new Map();
for (let i = 0; i < p.samples.length; i++) dt.set(p.samples[i], (dt.get(p.samples[i]) ?? 0) + (p.timeDeltas[i] ?? 0));
let tot = 0; const byFile = new Map(), byFn = new Map();
for (const n of p.nodes) {
  const t = (dt.get(n.id) ?? 0) / 1000; tot += t;
  const f = (n.callFrame.url || '(' + n.callFrame.functionName + ')').replace(/.*electrical-engineering-virtual-lab\//, '').replace(/.*eevl-prof-[^/]*\//, 'generated/');
  byFile.set(f, (byFile.get(f) ?? 0) + t);
  const k = f + ' :: ' + (n.callFrame.functionName || '(anon)') + ':' + n.callFrame.lineNumber;
  byFn.set(k, (byFn.get(k) ?? 0) + t);
}
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(100 * v / tot).toFixed(1).padStart(5)}%  ${v.toFixed(0).padStart(5)} ms  ${k}`).join('\n');
console.log(`total ${tot.toFixed(0)} ms\n-- arquivos --\n${top(byFile, 10)}\n-- funções --\n${top(byFn, 14)}`);
