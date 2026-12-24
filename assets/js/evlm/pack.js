/**
 * Um modelo e os arquivos .evlm que ele pede (`component('cargas/rl.evlm')`) num arquivo só (docs/evlm/README.md, "Um arquivo só"). A página do FastSim faz isso ao abrir, por link
 * ou da pasta: o modelo aberto simula, salva e viaja sem depender de mais nada.
 *
 *   packModel(texto, {path, files}) -> {text, packed: [{path, name, sha256}], left: [referência]}
 *
 * Cada arquivo vira um submodelo do modelo principal, com nome próprio, e as referências passam a `component('#nome')`. É uma edição do texto, pelas posições do leitor: comentários,
 * espaços e ordem ficam como estavam. O que só vale num modelo principal (simulação, análise, sistema e checks) fica comentado. `left`: o que não foi lido e continua como estava.
 * @module evlm/pack
 */
import { parseEvlm } from './parser.js';
import { sha256Text } from './sha256.js';
import { FILE_REF, dirOf, joinPath, splitFileRef } from './files.js';

const ROOT_ONLY = new Set(['analysis', 'system', 'simulation']);
const isModel = (i) => i.type === 'model', inner = (m) => m.items.filter(isModel), all = (m) => [m, ...inner(m).flatMap(all)];
/** Os `component('x.evlm')` de um nó da árvore. */
function references(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => references(n, out));
  else if (node && typeof node === 'object') {
    if (node.type === 'call' && node.callee === 'component' && node.args[0]?.type === 'string' && FILE_REF.test(node.args[0].value.trim())) out.push(node.args[0]);
    for (const [k, v] of Object.entries(node)) if (k !== 'span' && v && typeof v === 'object') references(v, out);
  }
  return out;
}
/** Aplica trocas {from, to, text} num trecho, de trás para a frente. */
const change = (text, edits) => [...edits].sort((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), text);
const comment = (t) => t.replace(/^([ \t]*)(?=\S)/gm, '$1% ');
/** Recua cada linha, menos as de dentro de uma cerca (código, tabelas): o conteúdo delas não muda. */
function indent(text) {
  let fence = null;
  return text.split('\n').map((l) => { const open = /^\s*(`{3,})/.exec(l), was = fence; if (open) fence = fence ? (open[1].length >= fence && /^\s*`+\s*$/.test(l) ? null : fence) : open[1].length; return was || !l.trim() ? l : `  ${l}`; }).join('\n');
}

export function packModel(text, { path = '', files = {} } = {}) {
  const src = String(text).replace(/\r\n?/g, '\n'), main = parseEvlm(src);
  const result = { text: String(text), packed: [], left: [] };
  if (!main.model || main.errors.length) return result;
  const parsed = new Map(), names = new Set(all(main.model).map((m) => m.name)), chosen = new Map(), blocks = [], queue = [], left = new Set();
  const read = (p) => {
    if (!parsed.has(p)) { const t = typeof files[p] === 'string' ? files[p].replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : null, tree = t === null ? null : parseEvlm(t); parsed.set(p, tree?.model && !tree.errors.length ? { text: t, root: tree.model } : null); if (parsed.get(p)) all(tree.model).forEach((m) => names.add(m.name)); }
    return parsed.get(p);
  };
  /** Todos os arquivos que se alcançam são lidos antes de dar nomes: um nome novo não pode esconder nem repetir nenhum outro. */
  const reach = (node, from, seen) => { for (const s of references(node)) { const p = joinPath(dirOf(from), splitFileRef(s.value.trim()).path); if (p && !seen.has(p)) { seen.add(p); const f = read(p); if (f) reach(f.root, p, seen); } } };
  reach(main.model, path, new Set());
  const unique = (base) => { let n = base, k = 2; while (names.has(n)) n = `${base}_${k++}`; names.add(n); return n; };
  /** O nome do submodelo que fica no lugar de uma referência, ou null quando o arquivo (ou o submodelo pedido) não existe. */
  const nameFor = (ref, from) => {
    const { path: rel, sub } = splitFileRef(ref), p = joinPath(dirOf(from), rel), f = p && read(p), node = f && (sub ? all(f.root).slice(1).find((m) => m.name === sub) : f.root);
    if (!node) { left.add(ref); return null; }
    const id = `${p}#${sub ?? ''}`;
    if (!chosen.has(id)) { chosen.set(id, unique(`${node.name}_file`)); queue.push({ path: p, sub, file: f, node, name: chosen.get(id) }); }
    return chosen.get(id);
  };
  const refEdits = (node, from, offset = 0) => references(node).flatMap((s) => { const n = nameFor(s.value.trim(), from); return n ? [{ from: s.span[0] - offset, to: s.span[1] - offset, text: `'#${n}'` }] : []; });
  const lineStart = (t, i) => t.lastIndexOf('\n', i - 1) + 1;
  /** O texto de um modelo de arquivo como submodelo: nome novo, referências novas, e o que é só do principal comentado. */
  const block = ({ path: p, sub, file, node, name }) => {
    const [a, b] = node.span, t = file.text, header = /^model\s+([A-Za-z_]\w*)/.exec(t.slice(a, b));
    const gone = node.items.filter((i) => (i.type === 'statement' && ROOT_ONLY.has(i.name)) || (i.type === 'section' && i.name === 'checks')), kept = { ...node, items: node.items.filter((i) => !gone.includes(i)) };
    const edits = [{ from: header[0].length - header[1].length, to: header[0].length, text: name }, ...refEdits(kept, p, a), ...gone.map((i) => ({ from: i.span[0] - a, to: i.span[1] - a, text: comment(t.slice(...i.span)) }))];
    // 'x.evlm#sub': os outros submodelos do arquivo que ele usa, direto ou por outro, vão dentro dele
    if (sub) {
      const others = all(file.root).slice(1).filter((m) => m !== node && !all(node).includes(m) && !all(m).includes(node)), used = [], words = (m) => new Set(t.slice(...m.span).match(/[A-Za-z_]\w*/g));
      for (let q = [node]; q.length;) { const w = words(q.shift()); for (const m of others) if (!used.includes(m) && w.has(m.name) && !others.some((o) => o !== m && all(o).includes(m) && used.includes(o))) { used.push(m); q.push(m); } }
      if (used.length) edits.push({ from: b - a - 3, to: b - a - 3, text: used.map((m) => indent(change(t.slice(lineStart(t, m.span[0]), m.span[1]), refEdits(m, p, lineStart(t, m.span[0]))).trimStart()) + '\n').join('') });
    }
    const sha256 = sha256Text(files[p]); result.packed.push({ path: p, name, sha256 });
    return `% ${p}${sub ? `#${sub}` : ''} sha256=${sha256}\n${change(t.slice(a, b), edits)}`;
  };
  const edits = refEdits(main.model, path);
  while (queue.length) blocks.push(block(queue.shift()));
  result.left = [...left];
  if (!blocks.length) return result;
  const end = lineStart(src, main.model.span[1] - 1);
  result.text = change(src, [...edits, { from: end, to: end, text: blocks.map((x) => `\n${indent(x)}\n`).join('') }]);
  if (/\r\n/.test(text)) result.text = result.text.replace(/\n/g, '\r\n');
  return result;
}
