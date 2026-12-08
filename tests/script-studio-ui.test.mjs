import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { StringStream, StreamLanguage, EditorState, getIndentation, octave, indentUnit } from '../assets/vendor/codemirror/index.js';
import { createStudioParser } from '../experiments/script-studio/editor-language.js';
import { staticCompletions, wordAt, lintDiagnostics, sectionRanges, sectionAtLine, mapBreakpointPositions, KEYWORD_COMPLETIONS, DECL_COMPLETIONS } from '../experiments/script-studio/editor-core.js';
import { greekQuery, matchGreek } from '../experiments/script-studio/greek.js';
import { CM_PHRASES } from '../experiments/script-studio/editor-phrases.js';
import { lookup } from '../assets/js/script/runtime/registry.js';
import { KEYWORDS, DECL_TYPES, DECL_MODIFIER } from '../assets/js/script/lexer.js';

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (name) => readFile(new URL(name, dir), 'utf8');
const LANGS = ['pt-BR', 'en', 'es'];

test('locales.json: mesmas chaves e mesmos placeholders em pt-BR, en e es', async () => {
  const loc = JSON.parse(await read('locales.json'));
  assert.deepEqual(Object.keys(loc).sort(), [...LANGS].sort());
  const keys = Object.keys(loc.en).sort();
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(loc[l]).sort(), keys, `chaves de ${l}`);
    for (const k of keys) {
      assert.ok(typeof loc[l][k] === 'string' && loc[l][k].length, `${l}/${k} vazio`);
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      assert.equal(ph(loc[l][k]), ph(loc.en[k]), `placeholders ${l}/${k}`);
    }
  }
});

test('todas as chaves usadas pela página existem em locales.json', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const html = await read('index.html');
  const js = (await read('app.js')) + (await read('editor.js'));
  const used = new Set();
  for (const m of html.matchAll(/data-m(?:-aria|-tip|-placeholder)?="(\w+)"/g)) used.add(m[1]);
  for (const m of js.matchAll(/\btr\('(\w+)'/g)) used.add(m[1]);
  for (const m of js.matchAll(/tr\('(stateIdle|stateRunning|stateLongRunning|stateStopped|stateError|stateDone|statePaused|stateNoHost)'/g)) used.add(m[1]);
  for (const key of used) assert.ok(key in loc.en, `chave ausente: ${key}`);
});

test('index.html: CSP por meta e nenhum script ou estilo inline', async () => {
  const html = await read('index.html');
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(meta, 'meta CSP ausente');
  for (const part of ["default-src 'self'", "script-src 'self' blob:", "worker-src 'self' blob:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'"]) {
    assert.ok(meta[1].includes(part), `CSP sem ${part}`);
  }
  assert.ok(!meta[1].includes('unsafe-eval') && !meta[1].includes('unsafe-inline'));
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(m[1], /\bsrc=/, 'script inline');
    assert.equal(m[2].trim(), '', 'script com src e corpo');
  }
  assert.ok(!/<style\b/i.test(html), 'bloco <style> inline');
  assert.ok(!/\sstyle\s*=/i.test(html), 'atributo style inline');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'manipulador de evento inline');
});

test('app.js não usa eval nem new Function e importa o host real', async () => {
  const js = await read('app.js');
  assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js));
  assert.match(js, /from '\.\.\/\.\.\/assets\/js\/script\/exec\/host\.js'/);
  assert.match(js, /from '\.\/greek\.js'/);
  assert.match(await read('greek.js'), /from '\.\.\/\.\.\/assets\/js\/script\/lexer\.js'/);
});

// ---- Editor CodeMirror (editor.js, editor-language.js, editor-core.js, greek.js) -----------------------------------
const parserFor = () => createStudioParser(octave, { isFunction: (n) => !!lookup(n) });
function tokensOf(src) {
  const p = parserFor();
  const st = p.startState();
  const out = [];
  for (const line of src.split('\n')) {
    const s = new StringStream(line, 4, 4);
    while (!s.eol()) {
      s.start = s.pos;
      const style = p.token(s, st);
      if (s.pos === s.start) s.next();
      const t = s.current();
      if (t.trim()) out.push([t, style]);
    }
  }
  return out;
}
const styleOf = (src, text, nth = 0) => tokensOf(src).filter(([t]) => t === text)[nth]?.[1];

test('editor: o CodeMirror vendorizado carrega em Node e editor.js importa só nomes que o vendor exporta', async () => {
  const mod = await import('../experiments/script-studio/editor.js');
  assert.equal(typeof mod.createEditor, 'function');
});

test('editor: realce usa as listas do lexer (declarações, varsize, grego, π, palavras-chave)', () => {
  for (const w of DECL_TYPES) assert.equal(styleOf(`${w} q = 1`, w), 'typeName', `declaração ${w}`);
  assert.equal(DECL_MODIFIER, 'varsize');
  assert.equal(styleOf('varsize real v', 'varsize'), 'modifier');
  assert.equal(styleOf('varsize real v', 'real'), 'typeName');
  for (const w of ['if', 'for', 'while', 'function', 'end', 'switch', 'case', 'otherwise', 'elseif', 'return', 'break', 'continue']) assert.ok(KEYWORDS.has(w) && styleOf(`${w} x`, w) === 'keyword', w);
  assert.equal(styleOf('τ = 2*π', 'π'), 'atom');
  assert.equal(styleOf('τ = 2*π', 'τ'), 'variable');
  assert.equal(styleOf('αβ1 = Ω_2', 'αβ1'), 'variable');
  assert.equal(styleOf('endα = 1', 'endα'), 'variable', 'letra grega colada num prefixo ASCII não vira a palavra-chave');
  assert.equal(styleOf('sinθ = 1', 'sinθ'), 'variable');
});

test('editor: `real x` declara, `real(x)` chama a função; declaração só no início da instrução', () => {
  assert.equal(styleOf('real x = 1', 'real'), 'typeName');
  assert.equal(styleOf('y = real(z)', 'real'), 'builtin');
  assert.equal(styleOf('real = 3', 'real'), 'builtin');
  assert.equal(styleOf('x = 1, real y', 'real'), 'typeName');
  assert.equal(styleOf('x = real y', 'real'), 'builtin');
  assert.equal(styleOf('if a, bool b, end', 'bool'), 'typeName');
  assert.equal(styleOf('f(real x)', 'real'), 'builtin');
});

test('editor: funções do registro são builtin; comentários, textos, transposta e comentário de bloco', () => {
  assert.equal(styleOf('y = sin(1)', 'sin'), 'builtin');
  assert.equal(styleOf('y = naoexiste(1)', 'naoexiste'), 'variable');
  assert.equal(styleOf('x = 1 % nota', '% nota'), 'comment');
  assert.equal(styleOf("s = 'a b'", "'a b'"), 'string');
  assert.equal(styleOf("y = A'", "'"), 'operator');
  assert.deepEqual(tokensOf('%{\n real x\n%}\nreal q'), [['%{', 'comment'], [' real x', 'comment'], ['%}', 'comment'], ['real', 'typeName'], ['q', 'variable']], 'dentro do comentário de bloco nada é realçado como código');
  assert.equal(styleOf('endif', 'endif'), 'error');
  assert.equal(styleOf('printf("a")', 'printf'), 'error');
});

test('editor: indentação por blocos (Enter depois de if/for/while/function/switch; end/else/case recuam)', () => {
  const lang = StreamLanguage.define(parserFor());
  const ind = (doc) => {
    const state = EditorState.create({ doc, extensions: [lang, indentUnit.of('    ')] });
    return getIndentation(state, doc.length);
  };
  assert.equal(ind('x = 1\n'), 0);
  assert.equal(ind('if x\n'), 4);
  assert.equal(ind('for k = 1:3\n    if k > 1\n'), 8);
  assert.equal(ind('for k = 1:3\n    y = k\nend\n'), 0);
  assert.equal(ind('function y = f(x)\n'), 4);
  assert.equal(ind('switch a\ncase 1\n'), 8, 'corpo do case: switch(2) + 0 => 8');
  assert.equal(ind('A = [1 2\n'), 0, 'colchete aberto não conta como bloco');
  assert.equal(ind('x = A(end)\n'), 0, 'end dentro de índice não fecha bloco');
  assert.equal(ind('if x, y = 1, end\n'), 0, 'bloco aberto e fechado na mesma linha');
  assert.equal(ind('if x\n    y = 1\nend'), 0);
  assert.equal(ind('if x\n    y = 1\n    else'), 0, 'else recua ao nível do if');
});

test('editor: autocompletar traz o registro (com a primeira forma como detalhe), palavras-chave e tipos do lexer', () => {
  const all = staticCompletions();
  const lin = all.find((e) => e.label === 'linspace');
  assert.ok(lin && lin.kind === 'function' && /linspace\(/.test(lin.detail), JSON.stringify(lin));
  for (const w of KEYWORD_COMPLETIONS) assert.ok(KEYWORDS.has(w) && all.some((e) => e.label === w && e.kind === 'keyword'), w);
  assert.ok(!KEYWORD_COMPLETIONS.includes('classdef') && !KEYWORD_COMPLETIONS.includes('try'), 'não oferece o que o EEVL Scripts recusa');
  for (const w of DECL_COMPLETIONS) assert.ok(all.some((e) => e.label === w), w);
  for (const w of ['int', 'bool', 'char', 'varsize', 'π']) assert.ok(all.some((e) => e.label === w), w);
  const names = all.map((e) => e.label);
  assert.equal(new Set(names).size, names.length, 'sem rótulos repetidos');
  for (const e of all.filter((x) => x.kind === 'function')) assert.ok(lookup(e.label), `${e.label} no registro`);
});

test('editor: wordAt acha o identificador (com letras gregas) sob o cursor', () => {
  assert.deepEqual(wordAt('y = sin(1)', 5), { word: 'sin', from: 4, to: 7 });
  assert.deepEqual(wordAt('y = sin(1)', 4), { word: 'sin', from: 4, to: 7 });
  assert.deepEqual(wordAt('y = sin(1)', 7), { word: 'sin', from: 4, to: 7 });
  assert.deepEqual(wordAt('y = sin(1)', 1), { word: 'y', from: 0, to: 1 });
  assert.equal(wordAt('y = sin(1)', 2), null);
  assert.equal(wordAt('x = 3.5', 5), null, 'número não é nome');
  assert.deepEqual(wordAt('τ_1 = 2', 1), { word: 'τ_1', from: 0, to: 3 });
  assert.equal(wordAt('   ', 1), null);
});

test('editor: lint usa o parser do EEVL Scripts (linha e coluna certas, mensagem do console, intervalo não vazio)', () => {
  assert.deepEqual(lintDiagnostics(''), []);
  assert.deepEqual(lintDiagnostics('x = 1;\ny = 2;\n'), []);
  const d = lintDiagnostics('x = 1;\ny = (2 +;\nz = 3;\n');
  assert.ok(d.length >= 1);
  assert.equal(d[0].line, 2);
  assert.ok(d[0].col >= 5);
  assert.ok(d[0].from >= 7 && d[0].to > d[0].from && d[0].to <= 'x = 1;\ny = (2 +;\nz = 3;\n'.length);
  assert.match(d[0].message, /Esperava|inesperado|Falta/);
  const e = lintDiagnostics('if x\n');
  assert.equal(e[0].code, 'missingEnd');
  assert.equal(lintDiagnostics('x = 1;\n#c')[0].code, 'octaveComment');
});

test('editor: o exemplo de cada idioma e as formas de declaração não geram erros de sintaxe no lint', async () => {
  const loc = JSON.parse(await read('locales.json'));
  for (const l of LANGS) assert.deepEqual(lintDiagnostics(loc[l].sample), [], `exemplo ${l}`);
  assert.deepEqual(lintDiagnostics('varsize real v = [1 2];\nint n = 3, m = 4;\nτ = π*2;\nchar s = \'a\';\n'), []);
});

test('letras gregas: greekQuery (\\nome em código, nunca em texto ou comentário)', () => {
  assert.equal(greekQuery('x = '), null);
  assert.equal(greekQuery('x = \\'), null, 'só a barra não abre a lista');
  const q = greekQuery('x = \\alp');
  assert.deepEqual([q.start, q.items[0].ch, q.items[0].cmd], [4, 'α', '\\alpha']);
  assert.equal(greekQuery("fprintf('%d \\n')"), null);
  assert.equal(greekQuery('x = 1 % usa \\al'), null);
  assert.ok(matchGreek('om').some((i) => i.ch === 'ω') && matchGreek('Om').some((i) => i.ch === 'Ω') && !matchGreek('Om').some((i) => i.ch === 'ω'));
  assert.ok(matchGreek('teta').some((i) => i.ch === 'θ'));
});

test('editor: frases do CodeMirror traduzidas (pt-BR e es) cobrem todas as que o código vendorizado usa', async () => {
  const { readdir } = await import('node:fs/promises');
  const vendor = new URL('../assets/vendor/codemirror/', import.meta.url);
  const phrases = new Set();
  const walk = async (u) => {
    for (const e of await readdir(u, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(new URL(`${e.name}/`, u));
      else if (e.name.endsWith('.js')) {
        const src = await readFile(new URL(e.name, u), 'utf8');
        for (const m of src.matchAll(/phrase\((?:view, )?"([^"]+)"/g)) phrases.add(m[1]);
        for (const m of src.matchAll(/phrase\([^)]*\? "([^"]+)" : "([^"]+)"\)/g)) { phrases.add(m[1]); phrases.add(m[2]); }
      }
    }
  };
  await walk(vendor);
  assert.ok(phrases.size > 20, `frases encontradas: ${phrases.size}`);
  for (const l of ['pt-BR', 'es']) for (const p of phrases) assert.ok(p in CM_PHRASES[l], `${l}: falta "${p}"`);
  for (const l of ['pt-BR', 'es']) for (const [k, v] of Object.entries(CM_PHRASES[l])) assert.equal((k.match(/\$/g) || []).length, (v.match(/\$/g) || []).length, `$ em ${l}/${k}`);
});

test('index.html: editor CodeMirror com reserva <textarea> oculta, sem afrouxar a CSP', async () => {
  const html = await read('index.html');
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(/style-src 'self'(;|$)/.test(csp) && !csp.includes('unsafe-inline') && !csp.includes('unsafe-eval'));
  assert.match(html, /id="cm-host"[^>]*hidden/);
  assert.match(html, /<textarea id="editor"[^>]*\bhidden\b/);
  assert.match(html, /id="gutter"[^>]*hidden/);
  assert.match(html, /<button[^>]*id="help-cursor"(?![^>]*\bhidden\b)[^>]*>/); // "?" único, sempre visível
});

test('botão "?" único: restaura foco e ajuda rápida do editor; textos pt/en/es; sem itens de ajuda/indentar no menu ⋯', async () => {
  const app = await read('app.js');
  assert.match(app, /\$\('help-cursor'\)\.addEventListener\('click', \(\) => \{\s*panelControls\?\.setMinimized\('editor', false\);\s*if \(cm\) \{ cm\.focus\(\); cm\.showHelp\(\); \}/);
  assert.ok(!/id: 'help'/.test(app) && !/id: 'indent'/.test(app), 'o menu ⋯ não traz Ajuda nem Indentar');
  assert.ok(!/help-top|help-menu/.test(app));
  assert.match(await read('editor.js'), /helpWord\(\)/);
  const loc = JSON.parse(await read('locales.json'));
  for (const l of ['pt-BR', 'en', 'es']) {
    assert.match(loc[l].helpCursorBtn, /^(Ajuda|Help|Ayuda) \(/, l);
    assert.ok(loc[l].helpCursorTip.includes('F1'), l);
    assert.ok(!('helpAndTutorials' in loc[l]) && !('helpOpenTip' in loc[l]), l);
  }
  const { helpUrl, helpEntry } = await import('../experiments/script-studio/help-core.js');
  assert.equal(helpUrl(null), 'help.html');
  assert.equal(helpUrl(helpEntry('linspace').name), 'help.html#linspace');
});

test('editor.js: ShadowRoot (sem tocar na CSP), sem eval, reserva no app, atalhos e Esc documentados no código', async () => {
  const js = await read('editor.js');
  assert.match(js, /attachShadow\(\{ mode: 'open' \}\)/);
  assert.match(js, /root: shadow/);
  assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js) && !/\.innerHTML\s*=/.test(js));
  assert.ok(!/document\.head|createElement\('style'\)|cspNonce/.test(js), 'não injeta <style> nem usa nonce');
  for (const k of ["'Mod-Enter'", "'F1'", "'Tab'", "'Escape'"]) assert.ok(js.includes(k), k);
  const app = await read('app.js');
  assert.match(app, /import\('\.\/editor\.js'\)/);
  assert.match(app, /console\.warn\('EEVL Scripts: o CodeMirror não pôde ser carregado; usando o <textarea> de reserva\./);
  assert.match(app, /case 'F5':[\s\S]*?startRun\('script'\)/, 'F5 (Run) preservado');
  assert.match(app, /Mod-Enter|onRun: \(\) => startRun\('script'\)/, 'Ctrl+Enter (Run) preservado');
  assert.match(app, /startRun\('script'\)/);
});

test('lexer: DECL_MODIFIER é o varsize do parser (declarações com varsize continuam válidas)', async () => {
  const { parse } = await import('../assets/js/script/parser.js');
  assert.equal(parse('varsize real v = [1 2];').ok, true);
  assert.equal(parse('varsize x = 1;').ok, false);
});

// ---- Depuração: UI (fase 8) ---------------------------------------------------------------------------------
test('depuração: traduções novas completas (botões, painel, marcadores, erros de seção/seleção) em pt-BR, en e es', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const need = ['runSection', 'runSectionTip', 'runSelection', 'runSelectionTip', 'pause', 'pauseTip', 'continue', 'continueTip', 'stepOver', 'stepOverTip',
    'stepInto', 'stepIntoTip', 'stepOut', 'stepOutTip', 'bpClearAll', 'bpClearTip', 'debugToggle', 'debugTitle', 'stackTitle', 'stackEmpty',
    'dbgVarsTitle', 'bpTitle', 'bpEmpty', 'navDebug', 'stackScript', 'stackFunc', 'bpLine', 'bpRemove', 'bpNoneShort', 'bpMovedShort', 'bpAdded', 'bpRemoved',
    'bpOk', 'bpMoved', 'bpNone', 'bpTarget', 'curTop', 'curCaller', 'announcePaused', 'reason_breakpoint', 'reason_step', 'reason_pause',
    'err_noSection', 'err_emptySelection', 'err_badSelection'];
  for (const l of LANGS) for (const k of need) assert.ok(loc[l][k], `${l}/${k}`);
  // os textos traduzidos não ficam iguais ao pt-BR nos botões de passo (traduzidos de fato)
  for (const k of ['pause', 'stepOver', 'err_emptySelection']) assert.notEqual(loc.en[k], loc['pt-BR'][k], k);
  assert.notEqual(loc.es.err_noSection, loc['pt-BR'].err_noSection);
});

test('depuração: os códigos de erro de seção/seleção do núcleo têm tradução e as chaves de editor.js e app.js existem', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const support = await readFile(new URL('../assets/js/script/translate/support-messages.js', import.meta.url), 'utf8');
  for (const code of ['noSection', 'emptySelection', 'badSelection']) {
    assert.match(support, new RegExp(`${code}:`));
    for (const l of LANGS) assert.ok(loc[l][`err_${code}`], `${l}/err_${code}`);
  }
  const js = (await read('app.js')) + (await read('editor.js'));
  for (const m of js.matchAll(/\b(?:bpText|tr)\('(\w+)'/g)) assert.ok(m[1] in loc.en, `chave ausente: ${m[1]}`);
});

test('depuração: index.html tem os botões (rótulo e dica traduzidos), o painel e a aba, sem estilo inline', async () => {
  const html = await read('index.html');
  for (const id of ['run', 'fast-run', 'run-section', 'run-selection', 'pause', 'continue', 'step-over', 'step-into', 'step-out', 'stop', 'bp-clear-all', 'debug-toggle', 'panel-debug', 'stack-list', 'dbg-vars-body', 'bp-list', 'tab-debug']) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const id of ['pause', 'continue', 'step-over', 'step-into', 'step-out']) assert.match(html, new RegExp(`id="${id}"[^>]*disabled`), `${id} começa desabilitado`);
  for (const m of html.matchAll(/<button[^>]*id="(?:run-section|run-selection|pause|continue|step-over|step-into|step-out)"[^>]*>/g)) assert.match(m[0], /data-m-tip=/);
});

test('depuração: app.js envia breakpoints ao host em toda mudança e usa os atalhos documentados', async () => {
  const app = await read('app.js');
  assert.match(app, /setBreakpoints\(lines,\s*external\)/);
  assert.match(app, /function projectBreakpointLines\(\)/);
  assert.match(app, /sourceBreakpoints:liteUi\(\)/);
  for (const k of ["case 'F10'", "case 'F11'", "case 'F9'", "case 'F12'", "case 'F5'"]) assert.ok(app.includes(k), k);
  assert.match(app, /mod && e\.shiftKey\) \{ runSection/);
  for (const m of ['stepOver()', 'stepInto()', 'stepOut()', 'cont()', 'pause()', 'selectFrame(']) assert.ok(app.includes(m), m);
});

test('breakpoints: mapeados pelas edições (linha deslocada, linha apagada, Enter no início da linha, sem duplicar)', () => {
  // inserir uma linha antes: o breakpoint da 2ª linha vai para a 3ª (início 'b = 2' passa de 4 para 7)
  const t0 = 'a=1\nb=2\nc=3';
  const t1 = 'x=0\na=1\nb=2\nc=3';
  assert.deepEqual(mapBreakpointPositions([4], t0, t1, [[0, 0]], (p) => p + 4), [8]);
  // apagar a linha inteira remove o breakpoint
  assert.deepEqual(mapBreakpointPositions([4], t0, 'a=1\nc=3', [[4, 8]], (p) => (p <= 4 ? p : p - 4)), []);
  // digitar no início da linha mantém a linha
  assert.deepEqual(mapBreakpointPositions([4], t0, 'a=1\nxb=2\nc=3', [[4, 4]], (p) => p + 1), [4]);
  // Enter no início da linha: o breakpoint acompanha o texto
  assert.deepEqual(mapBreakpointPositions([4], t0, 'a=1\n\nb=2\nc=3', [[4, 4]], (p) => p + 1), [5]);
  // duas posições na mesma linha viram uma só
  assert.deepEqual(mapBreakpointPositions([0, 4], 'a\nb', 'ab', [[1, 2]], (p) => (p > 1 ? 1 : p)), [0]);
});

test('seções: o editor usa sectionRanges do núcleo (limites pelo marcador %%) e acha a seção do cursor', () => {
  const src = 'a = 1;\n%% um\nb = 2;\nc = 3;\n%% dois\nd = 4;';
  const r = sectionRanges(src);
  assert.deepEqual(r.map((x) => [x.startLine, x.endLine, x.marker]), [[1, 1, false], [2, 4, true], [5, 6, true]]);
  assert.equal(sectionAtLine(r, 3).title.trim(), 'um');
  assert.equal(sectionAtLine(r, 6).index, 2);
});

test('arquivos: chaves dinâmicas (erros, nomes, abertura) e as de say()/tr() existem nos três idiomas', async () => {
  const loc = JSON.parse(await read('locales.json'));
  const app = await read('app.js');
  const need = new Set(['fileErr_generic']);
  for (const c of ['tooManyTabs', 'size', 'badName', 'sessionTooLarge', 'invalidSession']) need.add(`fileErr_${c}`);
  for (const c of ['empty', 'tooLong', 'chars', 'dots', 'duplicate', 'missing']) need.add(`fileRename_${c}`);
  for (const c of ['size', 'encoding', 'binary', 'read']) need.add(`fileOpenErr_${c}`);
  for (const m of app.matchAll(/\b(?:say|tr)\('(\w+)'/g)) need.add(m[1]);
  for (const k of ['fileSaved', 'fileDownloaded', 'fmtDone', 'fmtNone', 'fmtError', 'problemsTitle', 'problemsN', 'problemsEmpty', 'statusProblems', 'persistRestored', 'persistInvalid']) need.add(k);
  for (const l of LANGS) for (const k of need) assert.ok(loc[l][k], `${l}/${k}`);
  // todo erro lançado pelo modelo tem texto
  const core = await read('files-core.js');
  for (const m of core.matchAll(/new FilesError\('(\w+)'/g)) assert.ok(`fileErr_${m[1]}` in loc.en, m[1]);
});

test('arquivos: index.html tem as abas (tablist), a barra de arquivos, o seletor oculto e o painel Problemas, sem inline', async () => {
  const html = await read('index.html');
  assert.match(html, /id="filetabs"[^>]*role="tablist"/);
  for (const id of ['files-menu-btn', 'file-save', 'save-dot', 'fmt-indent', 'file-input', 'problems', 'problems-toggle', 'problems-list', 'st-problems']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<input type="file" id="file-input"[^>]*\.evls[^>]*\.m[^>]*\.txt[^>]*hidden/);
  for (const m of html.matchAll(/<button[^>]*id="file-[a-z]+"[^>]*>/g)) assert.match(m[0], /data-m-tip=/);
  assert.ok(!/\sstyle\s*=|\son[a-z]+\s*=/i.test(html));
});

test('arquivos: atalhos documentados no código (Ctrl+S/O, Alt+N/W, Alt+PageUp/Down, Ctrl+I e Shift+Alt+F no editor)', async () => {
  const app = await read('app.js');
  for (const k of ["'KeyS'", "'KeyO'", "'KeyN'", "'KeyW'", "'PageDown'", "'PageUp'"]) assert.ok(app.includes(k), k);
  const ed = await read('editor.js');
  assert.match(ed, /key: 'Mod-i'/);
  assert.match(ed, /key: 'Shift-Alt-f'/);
  assert.ok(!/key: '(Mod|Ctrl)-(n|t|w)'/.test(ed + app), 'atalhos que o navegador captura');
});

test('menu Arquivo: os atalhos mostrados existem no manipulador de teclado e o menu usa o menu de contexto', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../experiments/script-studio/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../experiments/script-studio/index.html', import.meta.url), 'utf8');
  assert.match(app, /mod && !e\.altKey && e\.code === 'KeyS'\) saveFile\(e\.shiftKey\)/); // Ctrl+S / Ctrl+Shift+S
  assert.match(app, /e\.code === 'KeyO'\) openFiles\(\)/);                                  // Ctrl+O
  assert.match(app, /e\.code === 'KeyN'\) newFile\(\)/);                                    // Alt+N
  assert.match(app, /e\.code === 'KeyW'\) closeTab\(\)/);                                   // Alt+W
  for (const h of ["'Alt+N'", "'Ctrl+O'", "'Ctrl+S'", "'Ctrl+Shift+S'", "'Alt+W'"]) assert.ok(app.includes(`hint: ${h}`), h);
  assert.match(html, /id="files-menu-btn"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/);
  assert.doesNotMatch(html, /id="(folder-bar|files-pop|file-new)"/);
  assert.match(app, /openContextMenu\(\{ title: model\.active[^\n]*anchor: filesBtn/);
});
