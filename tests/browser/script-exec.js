// Verificação em navegador da camada de execução (host.js + runtime-worker.js + conductor.js).
// Resultado final em `window.__scriptExec = {done, results:[{name, status, detail}]}` e na tabela.
// Os módulos "gerados" à mão começam com `//js:` (o servidor do verificador instala um tradutor de
// teste que os repassa; qualquer outro texto vai ao tradutor real, se existir; ver README.md).
import { createSession } from '../../assets/js/script/exec/host.js';

const params = new URLSearchParams(location.search);
const REAL = params.get('real') === '1';
const results = [];
window.__scriptExec = { done: false, results };

const cspEvents = [];
document.addEventListener('securitypolicyviolation', (e) => cspEvents.push(`${e.violatedDirective}: ${e.blockedURI}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function report(name, ok, detail = '') {
  const status = ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL';
  results.push({ name, status, detail: String(detail) });
  const tr = document.createElement('tr');
  for (const t of [name, status, String(detail)]) { const td = document.createElement('td'); td.textContent = t; tr.appendChild(td); }
  document.getElementById('results').appendChild(tr);
}

function newSession() {
  const msgs = [];
  const waiters = [];
  const long = [];
  const s = createSession({
    onMessage: (m) => { msgs.push(m); for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); } },
    onLongRun: (sec) => long.push(sec),
  });
  const waitFor = (pred, ms = 8000, from = 0) => new Promise((resolve, reject) => {
    const hit = msgs.slice(from).find(pred);
    if (hit) { resolve(hit); return; }
    const w = { pred, resolve: (m) => { clearTimeout(t); resolve(m); } };
    const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`tempo esgotado esperando mensagem (recebidas: ${msgs.map((m) => m.type).join(',')})`)); }, ms);
    waiters.push(w);
  });
  const text = (from = 0) => msgs.slice(from).filter((m) => m.type === 'out').map((m) => m.text).join('');
  const runAndWait = async (src, opts = {}) => {
    const from = msgs.length;
    s.run(src, opts);
    await waitFor((m) => m.type === 'done' || m.type === 'stopped', 15000, from);
    return from;
  };
  return { s, msgs, waitFor, text, runAndWait, long };
}

async function test(name, fn, { needsReal = false } = {}) {
  if (needsReal && !REAL) { report(name, null, 'tradutor real ainda não existe: não verificado'); return; }
  try {
    const r = await fn();
    if (r && r.pending) { report(name, null, `esperado após a integração: ${r.pending}`); return; }
    report(name, true, typeof r === 'string' ? r : '');
  } catch (e) {
    report(name, false, e && e.message ? e.message : e);
  }
}
const pending = (why) => ({ pending: why });
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

// 1. Worker de módulo por Blob bootstrap carrega runtime + tradutor + suporte sob a CSP
await test('1 Worker via Blob bootstrap carrega runtime e tradutor sob a CSP', async () => {
  const t = newSession();
  try {
    const from = await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; io.write("oi " + typeof rt.formatValue + " " + typeof rt.callFunction); }');
    must(!t.msgs.some((m) => m.type === 'error'), `erro: ${JSON.stringify(t.msgs.find((m) => m.type === 'error'))}`);
    must(t.text(from) === 'oi function function\n', `saída: ${JSON.stringify(t.text(from))}`);
    must(cspEvents.length === 0, `violações de CSP na página: ${cspEvents.join('; ')}`);
  } finally { t.s.dispose(); }
});

// 2. Ordem das mensagens e seq
await test('2 código gerado executa; out/ws/line/snapshot/done chegam em ordem, seq crescente', async () => {
  const t = newSession();
  try {
    await t.runAndWait(`//js:export function* main(rt, env, io) {
      let ln; yield (ln = 1); env["x"] = 3; io.display("x", env["x"]);
      yield (ln = 2); env["y"] = 6; io.display("y", env["y"]); io.display("x", 4);
    }`);
    const types = t.msgs.map((m) => m.type);
    const seqs = t.msgs.map((m) => m.seq);
    must(seqs.every((q, i) => i === 0 || q > seqs[i - 1]), `seq não crescente: ${seqs}`);
    must(t.text() === 'x = 3\ny = 6\nx = 4\n', `saída: ${JSON.stringify(t.text())}`);
    const ws = t.msgs.find((m) => m.type === 'ws');
    must(ws && ws.vars.map((v) => `${v.name}=${v.value}`).join() === 'y=6,x=4', `ws: ${JSON.stringify(ws)}`);
    must(types.indexOf('out') < types.indexOf('ws') && types.indexOf('ws') < types.indexOf('snapshot') && types.indexOf('snapshot') < types.indexOf('done'), `ordem: ${types}`);
    must(t.msgs.at(-1).type === 'done' && t.msgs.at(-1).stats.statements === 2, `done: ${JSON.stringify(t.msgs.at(-1))}`);
  } finally { t.s.dispose(); }
});

// 3. eval bloqueado
await test('3 eval é bloqueado dentro do Worker (CSP herdada)', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; let r; try { r = "permitido " + eval("1+1"); } catch (e) { r = "bloqueado " + e.name; } io.write(r); try { r = "Function " + new Function("return 1")(); } catch (e) { r = "Function bloqueado " + e.name; } io.write(r); }');
    const o = t.text();
    must(/^bloqueado EvalError\nFunction bloqueado EvalError\n$/.test(o), `saída: ${JSON.stringify(o)}`);
    return o.trim().replace(/\n/g, ' | ');
  } finally { t.s.dispose(); }
});

// 4. capacidades neutralizadas
await test('4 fetch, XHR, WebSocket, importScripts, indexedDB, caches, postMessage, Worker neutralizados', async () => {
  const t = newSession();
  try {
    await t.runAndWait(`//js:export function* main(rt, env, io) {
      yield 1;
      const probes = {
        fetch: () => fetch("/"),
        XMLHttpRequest: () => new XMLHttpRequest(),
        WebSocket: () => new WebSocket("ws://127.0.0.1:1"),
        EventSource: () => new EventSource("/"),
        importScripts: () => importScripts("/x.js"),
        indexedDB: () => indexedDB.open("x"),
        caches: () => caches.open("x"),
        postMessage: () => postMessage({ type: "evil" }),
        selfPostMessage: () => self.postMessage({ type: "evil" }),
        Worker: () => new Worker("/x.js"),
        BroadcastChannel: () => new BroadcastChannel("x"),
      };
      for (const [k, f] of Object.entries(probes)) { let r; try { f(); r = "PERMITIDO"; } catch (e) { r = "bloqueado"; } io.write(k + " " + r); }
    }`);
    const lines = t.text().trim().split('\n');
    const bad = lines.filter((l) => !l.endsWith('bloqueado'));
    must(lines.length === 11 && bad.length === 0, `resultado: ${lines.join(' | ')}`);
    must(!t.msgs.some((m) => m.type === 'evil'), 'o código gerado conseguiu postar mensagem');
    return `${lines.length} capacidades bloqueadas`;
  } finally { t.s.dispose(); }
});

// 5. pause / step / continue
await test('5 Pause, Step e Continue', async () => {
  const t = newSession();
  try {
    const from = t.msgs.length;
    t.s.run('//js:export function* main(rt, env, io) { const t0 = Date.now(); let n = 0; while (Date.now() - t0 < 1200) { yield 1; n++; yield 2; env["n"] = n; } io.write("fim " + (n > 0)); }');
    await sleep(150);
    t.s.pause();
    const p1 = await t.waitFor((m) => m.type === 'paused', 5000, from);
    const nOut = t.msgs.length;
    await sleep(400);
    const quiet = t.msgs.length === nOut;
    must(quiet, `mensagens chegaram durante a pausa: ${t.msgs.slice(nOut).map((m) => m.type)}`);
    const k1 = t.msgs.length;
    t.s.step();
    const p2 = await t.waitFor((m) => m.type === 'paused', 5000, k1);
    must(p2.line !== p1.line && [1, 2].includes(p2.line), `step: linha ${p1.line} -> ${p2.line}`);
    const k2 = t.msgs.length;
    t.s.step();
    const p3 = await t.waitFor((m) => m.type === 'paused', 5000, k2);
    must(p3.line === p1.line, `segundo step deveria voltar à linha ${p1.line}, veio ${p3.line}`);
    t.s.cont();
    await t.waitFor((m) => m.type === 'done', 8000, from);
    must(t.text(from) === 'fim true\n', `saída final: ${JSON.stringify(t.text(from))}`);
    return `pausou na linha ${p1.line}; step -> ${p2.line} -> ${p3.line}; continue terminou`;
  } finally { t.s.dispose(); }
});

// 6. Stop em laço infinito + restore do snapshot anterior; 7. persistência
await test('6 Stop em while true termina o Worker e restaura o workspace do snapshot anterior', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; env["a"] = 5; io.display("a", 5); }');
    const from = t.msgs.length;
    t.s.run('//js:export function* main(rt, env, io) { yield 1; env["a"] = 99; env["b"] = 1; io.display("a", 99); while (true) { yield 2; } }');
    await t.waitFor((m) => m.type === 'line' || m.type === 'out', 5000, from);
    await sleep(150);
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, from);
    const k = t.msgs.length;
    t.s.run('//js:export function* main(rt, env, io) { yield 1; io.write("a=" + env["a"] + " b=" + env["b"]); }');
    await t.waitFor((m) => m.type === 'done', 8000, k);
    must(t.text(k) === 'a=5 b=undefined\n', `workspace restaurado: ${JSON.stringify(t.text(k))}`);
    must(t.s.isRunning() === false, 'sessão ainda marcada em execução');
  } finally { t.s.dispose(); }
});

await test('7 uma segunda execução enxerga as variáveis da primeira (persistência da sessão)', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; env["x"] = 41; }');
    const from = await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; env["x"] += 1; io.display("x", env["x"]); }');
    must(t.text(from) === 'x = 42\n', `saída: ${JSON.stringify(t.text(from))}`);
  } finally { t.s.dispose(); }
});

// 8. erro de execução com linha e código; saída anterior ao erro chega primeiro
await test('8 erro de execução: error com code/line/func, depois snapshot e done', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { let ln; yield (ln = 1); io.write("antes"); yield (ln = 4); throw new rt.ScriptError("undefinedFunction", { name: "q" }); }');
    const types = t.msgs.map((m) => m.type);
    const err = t.msgs.find((m) => m.type === 'error');
    must(err && err.error.code === 'undefinedFunction' && err.error.line === 4, `error: ${JSON.stringify(err)}`);
    must(types.indexOf('out') < types.indexOf('error') && types.at(-1) === 'done' && types.at(-2) === 'snapshot', `ordem: ${types}`);
  } finally { t.s.dispose(); }
});

// 9. console de 10 000 linhas
await test('9 console do host limitado a 10 000 linhas com aviso', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; for (let i = 0; i < 12000; i++) io.write("l" + i); }', { lang: 'en' });
    const con = t.s.getConsole();
    must(con.lines.length === 10000 && con.dropped === 2000 && /truncated/.test(con.notice), `console: ${con.lines.length} linhas, ${con.dropped} descartadas, ${con.notice}`);
    must(con.lines[0] === 'l2000', `primeira linha: ${con.lines[0]}`);
  } finally { t.s.dispose(); }
});

// Com o tradutor real
await test('10 script real: x = 3 / y = x*2 exibe e publica; segunda execução lê x', async () => {
  const t = newSession();
  try {
    await t.runAndWait('x = 3\ny = x * 2;\nz = y + 1');
    const err = t.msgs.find((m) => m.type === 'error');
    must(!err, `erro: ${JSON.stringify(err)}`);
    must(t.text() === 'x = 3\nz = 7\n', `saída: ${JSON.stringify(t.text())}`);
    const from = await t.runAndWait('x + z');
    must(t.text(from) === 'ans = 10\n', `saída 2: ${JSON.stringify(t.text(from))}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('11 script real: erro de execução e erro de sintaxe', async () => {
  const t = newSession();
  try {
    await t.runAndWait('a = 1;\nb = naoExiste + 1;');
    const e1 = t.msgs.find((m) => m.type === 'error');
    must(e1 && e1.error.code === 'undefinedFunction' && e1.error.line === 2, `execução: ${JSON.stringify(e1)}`);
    const from = await t.runAndWait('x = (1 + ;');
    const e2 = t.msgs.slice(from).find((m) => m.type === 'error');
    must(e2 && typeof e2.error.code === 'string' && e2.error.line === 1, `sintaxe: ${JSON.stringify(e2)}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('12 script real: Stop em while true', async () => {
  const t = newSession();
  try {
    await t.runAndWait('k = 7');
    const from = t.msgs.length;
    t.s.run('while true\n  k = k + 1;\nend');
    await sleep(300);
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, from);
    const k = t.msgs.length;
    t.s.run('k');
    await t.waitFor((m) => m.type === 'done', 8000, k);
    must(t.text(k) === 'ans = 7\n' || t.text(k) === 'k = 7\n', `saída: ${JSON.stringify(t.text(k))}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('13 script real: fprintf chega ao console pelo output sink', async () => {
  const t = newSession();
  try {
    await t.runAndWait('fprintf("ola %d\\n", 5);');
    const err = t.msgs.find((m) => m.type === 'error');
    must(!err, `erro: ${JSON.stringify(err)}`);
    must(t.text() === 'ola 5\n', `saída: ${JSON.stringify(t.text())}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('14 script real: warning("x") chega ao console com prefixo e kind warning', async () => {
  const t = newSession();
  try {
    await t.runAndWait('warning("x");', { lang: 'en' });
    const w = t.msgs.find((m) => m.type === 'out' && m.kind === 'warning');
    must(w && w.text === 'Warning: x\n', `mensagens out: ${JSON.stringify(t.msgs.filter((m) => m.type === 'out'))}`);
    const from = await t.runAndWait('warning("y");', { lang: 'pt-BR' });
    must(t.text(from) === 'Aviso: y\n', `pt-BR: ${JSON.stringify(t.text(from))}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('15 script real: error("msg") mostra exatamente msg', async () => {
  const t = newSession();
  try {
    await t.runAndWait('a = 1;\nerror("msg");');
    const e = t.msgs.find((m) => m.type === 'error');
    must(e && e.error.code === 'userError' && e.error.message === 'msg' && e.error.line === 2, `error: ${JSON.stringify(e)}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('16 script real: tic; toc imprime Elapsed time (depende do callStmt do tradutor)', async () => {
  const t = newSession();
  try {
    await t.runAndWait('tic;\ntoc');
    const err = t.msgs.find((m) => m.type === 'error');
    must(!err, `erro: ${JSON.stringify(err)}`);
    if (/^ans = /.test(t.text())) return pending('tr/callStmt ainda não integrado: toc imprimiu ' + JSON.stringify(t.text()));
    must(/^Elapsed time is [0-9.]+ seconds\.\n$/.test(t.text()), `saída: ${JSON.stringify(t.text())}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('17 script real: disp, format e clear usam a sessão (depende de fn-session)', async () => {
  const t = newSession();
  try {
    await t.runAndWait('x = 2;\nclear("x");\nwho();');
    const err = t.msgs.find((m) => m.type === 'error');
    if (err && err.error.code === 'undefinedFunction') return pending('sess/fn-session ainda não integrado: ' + err.error.message);
    must(!err, `erro: ${JSON.stringify(err)}`);
    must(t.msgs.some((m) => m.type === 'cleared'), 'sem mensagem cleared');
  } finally { t.s.dispose(); }
}, { needsReal: true });

// ---- Fast Run (fase 4): Worker novo por execução ----
// Os casos com módulos escritos à mão (`//js:`) não dependem do tradutor rápido; os com script real viram SKIP
// enquanto `translate(source, {mode:'fast'})` devolver `unsupportedMode`.
const fastUnsupported = (t, from) => t.msgs.slice(from).find((m) => m.type === 'error' && m.error.code === 'unsupportedMode');

await test('18 Fast Run (módulo à mão): out, ws (só publicadas) e done chegam; sem snapshot/line', async () => {
  const t = newSession();
  try {
    const from = await t.runAndWait('//js:export function main(rt, env, io) { env["x"] = 3; env["oculta"] = 1; io.write("rapido " + typeof rt.plus); io.publish("x", 3); }', { mode: 'fast' });
    must(!t.msgs.some((m) => m.type === 'error'), `erro: ${JSON.stringify(t.msgs.find((m) => m.type === 'error'))}`);
    must(t.text(from) === 'rapido function\n', `saída: ${JSON.stringify(t.text(from))}`);
    const ws = t.msgs.find((m) => m.type === 'ws');
    must(ws && ws.vars.length === 1 && ws.vars[0].name === 'x' && ws.vars[0].value === 3, `ws: ${JSON.stringify(ws)}`);
    const types = t.msgs.map((m) => m.type);
    must(!types.includes('snapshot') && !types.includes('line'), `mensagens de depuração no modo rápido: ${types}`);
    must(types.indexOf('out') < types.indexOf('ws') && types.at(-1) === 'done' && t.msgs.at(-1).stats.ok === true, `ordem: ${types}`);
    must(t.s.isRunning() === false, 'sessão ainda em execução');
  } finally { t.s.dispose(); }
});

await test('19 Fast Run: laço síncrono longo é interrompido por Stop; saída parcial chega', async () => {
  const t = newSession();
  try {
    const from = t.msgs.length;
    t.s.run('//js:export function main(rt, env, io) { let last = 0; while (true) { const n = Date.now(); if (n - last > 100) { last = n; io.write("comecou"); } } }', { mode: 'fast' });
    await t.waitFor((m) => m.type === 'out' && /comecou/.test(m.text), 8000, from);
    must(t.s.isRunning() && t.s.isFastRunning(), 'deveria estar em Fast Run');
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, from);
    must(!t.s.isRunning(), 'ainda em execução depois do Stop');
    must(!t.msgs.slice(from).some((m) => m.type === 'done'), 'done depois de Stop');
    // a página continua útil: nova execução (depuração e rápida)
    const k = await t.runAndWait('//js:export function main(rt, env, io) { io.write("de novo"); }', { mode: 'fast' });
    must(t.text(k) === 'de novo\n', `saída: ${JSON.stringify(t.text(k))}`);
  } finally { t.s.dispose(); }
});

await test('20 Fast Run não altera o workspace da sessão de depuração', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; env["a"] = 5; io.display("a", 5); }');
    const f = await t.runAndWait('//js:export function main(rt, env, io) { io.write("a=" + env["a"] + " " + Object.keys(env).length); env["a"] = 99; env["b"] = 1; io.publish("a", 99); }', { mode: 'fast' });
    must(t.text(f) === 'a=undefined 0\n', `Fast Run deveria começar vazio: ${JSON.stringify(t.text(f))}`);
    // Fast Run interrompido também não altera a sessão
    const k = t.msgs.length;
    t.s.run('//js:export function main(rt, env, io) { env["a"] = 7; while (true) {} }', { mode: 'fast' });
    await sleep(200);
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, k);
    const d = await t.runAndWait('//js:export function* main(rt, env, io) { yield 1; io.write("a=" + env["a"] + " b=" + env["b"]); }');
    must(t.text(d) === 'a=5 b=undefined\n', `workspace de depuração: ${JSON.stringify(t.text(d))}`);
  } finally { t.s.dispose(); }
});

await test('21 Fast Run: erro com código e linha; saída anterior chega primeiro; done ok=false', async () => {
  const t = newSession();
  try {
    await t.runAndWait('//js:export function main(rt, env, io) { io.write("antes"); const e = new rt.ScriptError("undefinedFunction", { name: "q" }); e.line = 4; throw e; }', { mode: 'fast' });
    const types = t.msgs.map((m) => m.type);
    const err = t.msgs.find((m) => m.type === 'error');
    must(err && err.error.code === 'undefinedFunction' && err.error.line === 4, `error: ${JSON.stringify(err)}`);
    must(types.indexOf('out') < types.indexOf('error') && types.at(-1) === 'done' && t.msgs.at(-1).stats.ok === false && !types.includes('snapshot'), `ordem: ${types}`);
  } finally { t.s.dispose(); }
});

await test('22 Fast Run: eval/Function bloqueados e capacidades neutralizadas no Worker rápido', async () => {
  const t = newSession();
  try {
    await t.runAndWait(`//js:export function main(rt, env, io) {
      let r; try { r = "permitido " + eval("1+1"); } catch (e) { r = "bloqueado " + e.name; } io.write(r);
      try { r = "Function " + new Function("return 1")(); } catch (e) { r = "Function bloqueado " + e.name; } io.write(r);
      const probes = { fetch: () => fetch("/"), XMLHttpRequest: () => new XMLHttpRequest(), WebSocket: () => new WebSocket("ws://127.0.0.1:1"),
        importScripts: () => importScripts("/x.js"), indexedDB: () => indexedDB.open("x"), caches: () => caches.open("x"),
        postMessage: () => postMessage({ type: "evil" }), selfPostMessage: () => self.postMessage({ type: "evil" }),
        Worker: () => new Worker("/x.js"), BroadcastChannel: () => new BroadcastChannel("x"), MessageChannel: () => new MessageChannel(), WebAssembly: () => WebAssembly.compile };
      for (const [k, f] of Object.entries(probes)) { let q; try { f(); q = "PERMITIDO"; } catch (e) { q = "bloqueado"; } io.write(k + " " + q); }
    }`, { mode: 'fast' });
    const lines = t.text().trim().split('\n');
    must(lines[0] === 'bloqueado EvalError' && lines[1] === 'Function bloqueado EvalError', `eval: ${lines.slice(0, 2).join(' | ')}`);
    const bad = lines.slice(2).filter((l) => !l.endsWith('bloqueado'));
    must(lines.length === 14 && bad.length === 0, `resultado: ${lines.join(' | ')}`);
    must(!t.msgs.some((m) => m.type === 'evil'), 'o código gerado conseguiu postar mensagem');
    must(cspEvents.length === 0, `violações de CSP: ${cspEvents.join('; ')}`);
  } finally { t.s.dispose(); }
});

await test('23 script real, Fast Run: x = 3; y = x*2; disp(y) publica e imprime como no modo de depuração', async () => {
  const t = newSession();
  try {
    const from = await t.runAndWait('x = 3;\ny = x * 2;\ndisp(y)', { mode: 'fast' });
    if (fastUnsupported(t, from)) return pending('translate(mode:"fast") ainda devolve unsupportedMode (agente F1)');
    must(!t.msgs.some((m) => m.type === 'error'), `erro: ${JSON.stringify(t.msgs.find((m) => m.type === 'error'))}`);
    must(t.text(from) === '6\n', `saída: ${JSON.stringify(t.text(from))}`);
    const ws = t.msgs.filter((m) => m.type === 'ws').flatMap((m) => m.vars);
    must(ws.some((v) => v.name === 'y' && v.value === 6), `ws: ${JSON.stringify(ws)}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('24 script real, Fast Run: erro de execução na mesma linha e código que na depuração', async () => {
  const t = newSession();
  try {
    const from = await t.runAndWait('a = 1;\nb = naoExiste + 1;', { mode: 'fast' });
    if (fastUnsupported(t, from)) return pending('translate(mode:"fast") ainda devolve unsupportedMode (agente F1)');
    const e = t.msgs.slice(from).find((m) => m.type === 'error');
    must(e && e.error.code === 'undefinedFunction' && e.error.line === 2, `error: ${JSON.stringify(e)}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

await test('25 script real, Fast Run: Stop em while true e a sessão de depuração segue intacta', async () => {
  const t = newSession();
  try {
    await t.runAndWait('k = 7');
    const from = t.msgs.length;
    t.s.run('while true\n  k = 1;\nend', { mode: 'fast' });
    await sleep(500);
    if (fastUnsupported(t, from)) return pending('translate(mode:"fast") ainda devolve unsupportedMode (agente F1)');
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, from);
    const k = await t.runAndWait('k');
    must(t.text(k) === 'k = 7\n' || t.text(k) === 'ans = 7\n', `saída: ${JSON.stringify(t.text(k))}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });

for (const mode of ['debug', 'fast']) for (const lang of ['pt-BR', 'en', 'es']) {
  await test(`26 conversões c2d/c2dm/d2c/d2d no Worker (${mode}, ${lang})`, async () => {
    const t = newSession();
    try {
      let source = "[n,d] = c2dm(10,[1 30],0.01,'tustin'); assert(norm(n-[1/23 1/23]) < 1e-12); assert(norm(d-[1 -17/23]) < 1e-12);\n";
      for (const method of ['zoh', 'tustin', 'bilinear', 'prewarp', 'matched', 'euler']) {
        const opt = `'${method}'${method === 'prewarp' ? ',10' : ''}`;
        source += `G=tf([2 3],[1 5 6]); Gd=c2d(G,0.05,${opt});
[n,d]=c2dm([2 3],[1 5 6],0.05,${opt}); [nr,dr]=tfdata(Gd,'v'); assert(norm(n-nr)+norm(d-dr)<1e-12);
[A,B,C,D]=ssdata(G); [Ad,Bd,Cd,Dd]=c2dm(A,B,C,D,0.05,${opt});
assert(abs(evalfr(ss(Ad,Bd,Cd,Dd,0.05),1.1)-evalfr(Gd,1.1))<1e-9);
Gc=d2c(Gd,${opt}); G2=d2d(Gd,0.08,${opt}); Gr=c2d(G,0.08,${opt});
assert(abs(evalfr(Gc,2)-evalfr(G,2))<1e-9); assert(abs(evalfr(G2,1.1)-evalfr(Gr,1.1))<1e-9);
`;
      }
      source += 'disp(12345);';
      const from = await t.runAndWait(source, { mode, lang });
      must(!t.msgs.slice(from).some(m => m.type === 'error'), JSON.stringify(t.msgs.slice(from).find(m => m.type === 'error')));
      must(t.text(from) === '12345\n', t.text(from));
    } finally { t.s.dispose(); }
  }, { needsReal: true });
}


await test('external function debugger: into, out, over and live file breakpoint',async()=>{
 const t=newSession();
 try{
  const files={'sub/calc.m':'function y=calc(x)\ny=x+1;\ny=y*2;\nend'};
  const source='x=3;\ny=calc(x);\ndisp(y);';
  t.s.setBreakpoints([2]);
  let from=t.msgs.length;t.s.run(source,{files,folder:'proj',lang:'en'});
  let p=await t.waitFor(m=>m.type==='paused',8000,from);
  must(p.line===2&&!p.file,JSON.stringify(p));
  from=t.msgs.length;t.s.stepInto();
  p=await t.waitFor(m=>m.type==='paused',8000,from);
  must(p.file==='sub/calc.m'&&p.line===2&&p.frames.length===2,JSON.stringify(p));
  from=t.msgs.length;t.s.setBreakpoints([],[{file:'sub/calc.m',line:3}]);t.s.cont();
  p=await t.waitFor(m=>m.type==='paused',8000,from);
  must(p.file==='sub/calc.m'&&p.line===3,JSON.stringify(p));
  from=t.msgs.length;t.s.stepOut();
  p=await t.waitFor(m=>m.type==='paused',8000,from);
  must(!p.file&&p.line===3,JSON.stringify(p));
  from=t.msgs.length;t.s.cont();await t.waitFor(m=>m.type==='done',8000,from);
  must(t.text(from).trim()==='8',t.text(from));
  t.s.setBreakpoints([2],[]);from=t.msgs.length;t.s.run(source,{files,folder:'proj'});
  await t.waitFor(m=>m.type==='paused',8000,from);
  from=t.msgs.length;t.s.stepOver();p=await t.waitFor(m=>m.type==='paused',8000,from);
  must(!p.file&&p.line===3,JSON.stringify(p));
  from=t.msgs.length;t.s.cont();await t.waitFor(m=>m.type==='done',8000,from);
 }finally{t.s.dispose();}
},{needsReal:true});
for(const mode of ['debug','fast'])await test('external source errors identify file and line '+mode,async()=>{
 const t=newSession();try{
 const from=await t.runAndWait('x=badcalc(1);',{mode,files:{'sub/badcalc.m':'function y=badcalc(x)\ny=missing(x);\nend'},folder:'proj'});
 const e=t.msgs.slice(from).find(m=>m.type==='error')?.error;
 must(e?.file==='sub/badcalc.m'&&e.line===2,JSON.stringify(e));
 }finally{t.s.dispose();}
},{needsReal:true});
// Estruturas: a variável chega ao painel como estrutura (Map por elemento, depois do postMessage), e o Stop a restaura do snapshot
await test('struct: workspace recebe a estrutura e o Stop a restaura do snapshot', async () => {
  const t = newSession();
  try {
    let from = await t.runAndWait("r.a = 5; r.b.c = [1 2 3]; r.b.d = 'x';\nr\n");
    must(!t.msgs.slice(from).some((m) => m.type === 'error'), JSON.stringify(t.msgs.slice(from).find((m) => m.type === 'error')));
    must(/struct com campos:/.test(t.text(from)), t.text(from));
    const ws = t.msgs.slice(from).find((m) => m.type === 'ws' && m.vars.some((v) => v.name === 'r'));
    const r = ws && ws.vars.find((v) => v.name === 'r').value;
    must(r && r.type === 'struct' && r.elems[0] instanceof Map && r.elems[0].get('b').fields.join() === 'c,d', JSON.stringify(ws));
    from = t.msgs.length;
    t.s.run('r.a = 99;\nwhile true\nend');
    await t.waitFor((m) => m.type === 'line' || m.type === 'out', 5000, from);
    await sleep(150);
    t.s.stop();
    await t.waitFor((m) => m.type === 'stopped', 5000, from);
    from = await t.runAndWait('disp(r.a); disp(r.b.c(3))');
    must(t.text(from) === '5\n3\n', `restaurado: ${JSON.stringify(t.text(from))}`);
    from = await t.runAndWait('s(2).x = 4; disp(numel(s)); disp(s(2).x)', { mode: 'fast' });
    must(t.text(from) === '2\n4\n', `rápido: ${JSON.stringify(t.text(from))}`);
  } finally { t.s.dispose(); }
}, { needsReal: true });
// simulate: o Worker do script pede, a página compila o .evlm e simula no Worker do Fast Sim (exec/evlm-host.js), com todas as amostras
await test('simulate: o script recebe a estrutura do Fast Sim, nos dois modos, e validate os problemas', async () => {
  const t = newSession();
  try {
    const text = await (await fetch('../../docs/evlm/examples/buck_interleaved.evlm')).text();
    const files = { 'buck.evlm': text };
    for (const mode of ['debug', 'fast']) {
      const from = await t.runAndWait("r = simulate('buck.evlm', 'N', 2);\ndisp(r.params.N); disp(numel(r.t) > 5000); disp(r.passed); disp(isfield(r.signals, 'AM_2'))\n[ok, p] = validate('buck.evlm', 'N', 0); disp(ok); disp(numel(p) > 0)", { mode, files, folder: 'proj' });
      const err = t.msgs.slice(from).find((m) => m.type === 'error');
      must(!err, `${mode}: ${JSON.stringify(err)}`);
      must(t.text(from) === '2\n1\n1\n1\n0\n1\n', `${mode}: ${JSON.stringify(t.text(from))}`);
    }
  } finally { t.s.dispose(); }
}, { needsReal: true });
// fminbnd com uma função objetivo que simula: o otimizador espera cada simulação, nos dois modos, com o mesmo resultado
await test('fminbnd espera a simulação da função objetivo, nos dois modos', async () => {
  const t = newSession();
  try {
    const rc = "evlm 1\nmodel rc\n  parameters\n    R = param(500, unit='ohm', min=1)\n  end\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=vo, R=R)\n    C1 = capacitor(p=vo, n=gnd, C=1e-6)\n    VM = voltmeter(p=vo, n=gnd, v=vm)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n";
    // direto e por uma função intermediária que recebe a função objetivo como parâmetro
    const src = "f = @(R) (vfinal(R) - 6.3212)^2;\nR = fminbnd(f, 200, 5000);\nfprintf('%.4f\\n', R);\nR2 = otimiza(f);\nfprintf('%.4f\\n', R2);\nfunction R = otimiza(g)\n  R = fminbnd(g, 200, 5000);\nend\nfunction v = vfinal(R)\n  r = simulate('rc.evlm', 'R', R);\n  v = r.signals.VM(end);\nend";
    const out = [];
    for (const mode of ['debug', 'fast']) {
      const from = await t.runAndWait(src, { mode, files: { 'rc.evlm': rc }, folder: 'proj' });
      const err = t.msgs.slice(from).find((m) => m.type === 'error');
      must(!err, `${mode}: ${JSON.stringify(err)}`);
      out.push(t.text(from));
    }
    const vals = out[0].trim().split('\n').map(Number);
    must(out[0] === out[1] && vals.length === 2 && vals[0] === vals[1] && Math.abs(vals[0] - 1000) < 1, JSON.stringify(out));
  } finally { t.s.dispose(); }
}, { needsReal: true });
window.__scriptExec.done = true;
