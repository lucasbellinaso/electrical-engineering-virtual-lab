#!/usr/bin/env node
// The .evlm on the command line (docs/evlm/PLANO.md, step 9): the same compiler, Fast Sim runner and check evaluator as the page and the
// AI Connection (assets/js/evlm/tools.js).
//
//   node scripts/evlm.mjs validate <file.evlm>...           problems of each file; fails when one has an error
//   node scripts/evlm.mjs simulate <file.evlm> [options]    one simulation, the tool's JSON result on stdout
//   node scripts/evlm.mjs check <file.evlm>... [options]    simulates each file and lists its checks; fails when one fails
//
// Options: --param name=value (repeatable; a number, [1 2 3], true/false or a text: dsogi or 'dsogi'), --lang en|pt-BR|es, --points N (simulate), --signals a,b (simulate),
// --json (validate and check: one JSON line per file).
// Exit code: 0 all good (a model with no checks included: it says so); 1 a check failed or a file has an error; 2 a file could not be
// simulated (with these --param values too: they go to the compiler, so a violated requirement or limit stops it) or the command line is wrong.
// Trusted models only: their EEVL Scripts code (init, post, script blocks) and their C run on this machine.
import { readFileSync } from 'node:fs';
import { evlmValidate, evlmSimulate, LANGS } from '../assets/js/evlm/tools.js';
import { runModel } from '../assets/js/fastsim/runner.js';

const USAGE = 'usage: node scripts/evlm.mjs validate|simulate|check <file.evlm>... [--param name=value] [--lang en|pt-BR|es] [--points N] [--signals a,b] [--json]';
/** EEVL Scripts modules are self-contained: Node imports them from a data: URL (the page uses a Blob URL). */
const loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
let compiler = null;
/** wcc, the page's C compiler, loaded only for a model with simple_c blocks. */
async function compileC(job) {
  if (!compiler) {
    const { compileWithWcc } = await import('../assets/js/c-compiler/compile-core.js');
    const wasmBytes = readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
    const sysroot = JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8'));
    compiler = (j) => compileWithWcc(j, { wasmBytes, sysroot });
  }
  return compiler(job);
}
const run = (model, params) => runModel(model, params, { loader });

/** --param values: a number, a MATLAB-like vector or matrix, true or false, or a text ('srf' in quotes, or a bare word: srf). */
function value(text) {
  const s = text.trim();
  if (s === 'true' || s === 'false') return s === 'true';
  const q = /^'((?:[^']|'')*)'$/s.exec(s) ?? /^"([^"]*)"$/s.exec(s);
  if (q) return q[1].replace(/''/g, "'");
  if (/^\[.*\]$/s.test(s)) {
    const rows = s.slice(1, -1).split(';').map((r) => r.trim().split(/[\s,]+/).filter(Boolean).map(Number));
    if (rows.flat().some((x) => !Number.isFinite(x))) throw new Error(`--param: not a vector of numbers: ${text}`);
    return rows.length === 1 ? rows[0] : rows;
  }
  const x = Number(s);
  if (s && Number.isFinite(x)) return x;
  if (/^[A-Za-z_][\w.-]*$/.test(s)) return s;   // a bare word is a text (a choice, a variant)
  throw new Error(`--param: not a number, a matrix, true/false or a text: ${text}`);
}
function parse(argv) {
  const [command, ...rest] = argv, o = { command, files: [], parameters: {}, lang: 'en', json: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i], next = () => { if (i + 1 >= rest.length) throw new Error(`${a} needs a value`); return rest[++i]; };
    if (a === '--param') { const [k, ...v] = next().split('='); if (!v.length) throw new Error('--param name=value'); o.parameters[k.trim()] = value(v.join('=')); }
    else if (a === '--lang') { o.lang = next(); if (!LANGS.includes(o.lang)) throw new Error(`--lang: one of ${LANGS.join(', ')}`); }
    else if (a === '--points') o.maxPoints = Number(next());
    else if (a === '--signals') o.signals = next().split(',').map((x) => x.trim()).filter(Boolean);
    else if (a === '--json') o.json = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o.files.push(a);
  }
  if (!['validate', 'simulate', 'check'].includes(command) || !o.files.length) throw new Error(USAGE);
  if (command === 'simulate' && o.files.length > 1) throw new Error('simulate takes one file');
  return o;
}
const where = (p) => `${p.line ?? '?'}:${p.col ?? '?'}`;

async function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { console.error(String(e.message ?? e)); return 2; }
  const params = Object.keys(o.parameters).length ? { parameters: o.parameters } : {};
  let worst = 0;
  for (const file of o.files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch (e) { console.error(`${file}: ${e.message}`); worst = 2; continue; }
    try {
      if (o.command === 'validate') {
        const r = evlmValidate({ text, lang: o.lang, ...params });
        if (o.json) console.log(JSON.stringify({ file, ...r }));
        else {
          for (const p of r.problems) console.log(`${file}:${where(p)}: ${p.severity === 'error' ? 'error' : 'warning'} ${p.code}: ${p.message}`);
          console.log(`${file}: ${r.ok ? 'ok' : 'errors'}${r.ok && !r.canSimulate ? ' (the Fast Sim does not run all of it yet)' : ''}`);
        }
        if (!r.ok) worst = Math.max(worst, 1);
      } else if (o.command === 'simulate') {
        const r = await evlmSimulate({ text, lang: o.lang, ...params, ...(o.maxPoints !== undefined ? { maxPoints: o.maxPoints } : {}), ...(o.signals ? { signals: o.signals } : {}) }, { run, compileC });
        process.stdout.write(`${JSON.stringify({ file, ...r })}\n`);
        if (!r.ok) worst = 2;
      } else {
        const r = await evlmSimulate({ text, lang: o.lang, ...params, maxPoints: 2, signals: [] }, { run, compileC });
        if (!r.ok) {
          if (o.json) console.log(JSON.stringify({ file, ok: false, problems: r.problems }));
          else for (const p of r.problems.filter((x) => x.severity === 'error')) console.log(`${file}:${where(p)}: ${p.code}: ${p.message}`);
          console.log(o.json ? '' : `${file}: not simulated`);
          worst = 2;
          continue;
        }
        if (o.json) console.log(JSON.stringify({ file, ok: true, passed: r.passed, checks: r.checks }));
        else {
          for (const c of r.checks) console.log(`${file}:${c.line ?? '?'}: ${c.text}`);
          console.log(`${file}: ${r.checks.length ? `${r.checks.filter((c) => c.passed).length} of ${r.checks.length} checks passed` : 'no checks'}`);
        }
        if (r.passed === false) worst = Math.max(worst, 1);   // null: no checks, which is not a failure
      }
    } catch (e) { console.error(`${file}: ${String(e.message ?? e)}`); worst = 2; }
  }
  return worst;
}
process.exitCode = await main();
