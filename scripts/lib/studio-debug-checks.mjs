// Verificações da depuração do Script Studio em Chrome real (Chrome DevTools Protocol), usadas por
// scripts/check-script-studio-browser.mjs: breakpoints na margem do CodeMirror (clique real, F12), pausa, pilha e variáveis,
// Step Over/Into/Out, Continue, breakpoint adicionado durante a pausa, Run Section, Run Selection, seções, pilha do erro e
// CSP. Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const VK = { F5: 116, F9: 120, F10: 121, F11: 122, F12: 123, Enter: 13 };

const DOC = [
  'x = 1;', // 1
  'y = dobro(x);', // 2
  'z = y + 1;', // 3
  'disp(z)', // 4
  '%% segunda', // 5
  'w = 10;', // 6
  'disp(w)', // 7
  'function r = dobro(a)', // 8
  '  r = 2*a;', // 9
  'end', // 10
  '', // 11
  '', // 12
].join('\n');

export async function runDebugChecks({ cdp, events, base, lang = 'en', theme = 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 10000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(80);
    }
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const withView = (body) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); ${body} })()`);
  const setDoc = (text, sel) => withView(`view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} }, selection: ${sel ? `{ anchor: ${sel[0]}, head: ${sel[1]} }` : '{ anchor: 0 }'} }); view.focus(); return true;`).then(async (r) => { await sleep(250); return r; });
  const key = async (name, mods = 0) => {
    const b = { key: name, code: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name], modifiers: mods };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...b });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await sleep(60);
  };
  const consoleText = () => ev("document.getElementById('console').textContent");
  const click = (id) => ev(`document.getElementById('${id}').click(), true`);
  const curLine = () => ev(`(() => { const l = ${SH}.querySelector('.cm-cur-line, .cm-call-line'); return l ? [...${SH}.querySelectorAll('.cm-line')].indexOf(l) + 1 : 0; })()`);
  const waitPaused = (ms) => waitFor("!document.getElementById('continue').disabled", ms);
  const waitIdle = (ms) => waitFor("!document.getElementById('run').disabled", ms);
  const stackItems = () => ev("[...document.querySelectorAll('#stack-list .s-frame')].map((b) => b.textContent)");
  const varNames = () => ev("[...document.querySelectorAll('#dbg-vars-body th')].map((t) => t.textContent)");
  const bpPanel = () => ev("[...document.querySelectorAll('#bp-list .s-bp-go')].map((b) => b.textContent)");
  // clique real na margem de breakpoints da linha n
  const clickMargin = async (n) => {
    const pt = await ev(`(() => { const lines = [...${SH}.querySelectorAll('.cm-line')]; lines[${n - 1}].scrollIntoView({ block: 'center' }); const l = lines[${n - 1}].getBoundingClientRect(); const g = ${SH}.querySelector('.cm-bp-gutter').getBoundingClientRect(); return { x: g.x + g.width / 2, y: l.y + l.height / 2 }; })()`);
    const m = { x: pt.x, y: pt.y, button: 'left', clickCount: 1 };
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...m });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...m });
    await sleep(120);
  };
  const clearBps = async () => { await click('bp-clear-all'); await sleep(100); };
  const run = async () => { await ev("document.getElementById('console').textContent = '', true"); await click('run'); };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});` });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  const mounted = await waitFor(`document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000);
  await test('o editor monta e a margem de breakpoints existe (antes dos números de linha)', async () => {
    if (!mounted) return 'o editor não montou';
    const order = await ev(`[...${SH}.querySelectorAll('.cm-gutters > .cm-gutter')].map((g) => [...g.classList].find((c) => /cm-(bp|lineNumbers)/.test(c) && c !== 'cm-gutter'))`);
    return order[0] === 'cm-bp-gutter' && order.includes('cm-lineNumbers') ? true : JSON.stringify(order);
  });
  if (!mounted) return results;
  await setDoc(DOC, [0, 0]);
  await sleep(300);

  await test('estado ocioso: Run/Run Section/Run Selection habilitados; Pausar, Continuar e passos desabilitados; Stop desabilitado', async () => {
    const st = await ev("Object.fromEntries(['run','fast-run','run-section','run-selection','pause','continue','step-over','step-into','step-out','stop'].map((i) => [i, document.getElementById(i).disabled]))");
    const ok = !st.run && !st['fast-run'] && !st['run-section'] && !st['run-selection'] && st.pause && st.continue && st['step-over'] && st['step-into'] && st['step-out'] && st.stop;
    return ok ? true : JSON.stringify(st);
  });

  await test('clique real na margem alterna o breakpoint; marcador com aria-label; lista no painel', async () => {
    await clickMargin(3);
    const m = await ev(`(() => { const e = ${SH}.querySelector('.cm-bp-dot'); const w = e && e.closest('[role=img]'); return e ? { kind: e.dataset.bp, label: w && w.getAttribute('aria-label') } : null; })()`);
    const list = await bpPanel();
    const ok = m && m.kind === 'ok' && /3/.test(m.label) && list.length === 1 && /3/.test(list[0]);
    return ok ? true : JSON.stringify({ m, list });
  });

  await test('Run pausa na linha do breakpoint; pilha (script) e variáveis (x, y) aparecem; botões por estado', async () => {
    await run();
    if (!(await waitPaused())) return `não pausou: ${await consoleText()}`;
    const line = await curLine();
    const stack = await stackItems();
    const vars = await varNames();
    const st = await ev("Object.fromEntries(['run','pause','continue','step-over','step-into','step-out','stop'].map((i) => [i, document.getElementById(i).disabled]))");
    const panel = await ev("!document.getElementById('panel-debug').hidden");
    const state = await ev("document.getElementById('st-state').textContent");
    const ok = line === 3 && stack.length === 1 && /script/.test(stack[0]) && vars.includes('x') && vars.includes('y') && st.run && st.pause && !st.continue && !st['step-over'] && !st.stop && panel && /3/.test(state);
    return ok ? true : JSON.stringify({ line, stack, vars, st, panel, state });
  });

  await test('Step Over (F10) vai para a linha 4; Continue (F5) termina e imprime o resultado', async () => {
    await key('F10');
    await waitFor("document.getElementById('st-line').textContent.includes('4')", 5000);
    const l = await curLine();
    await key('F5');
    const done = await waitIdle();
    const out = await consoleText();
    return l === 4 && done && /3/.test(out) ? true : JSON.stringify({ l, done, out });
  });

  await test('Step Into entra na função (pilha de 2 quadros, variável a); selecionar o quadro 1 mostra a chamada; Step Out sai', async () => {
    await clearBps();
    await clickMargin(2);
    await run();
    if (!(await waitPaused())) return 'não pausou na linha 2';
    const l0 = await curLine();
    await click('step-into');
    await waitFor("document.querySelectorAll('#stack-list .s-frame').length === 2", 5000);
    const l1 = await curLine();
    const stack = await stackItems();
    const vars = await varNames();
    // quadro 1 (script): linha da chamada, estilo de chamada, variáveis do script
    await ev("document.querySelectorAll('#stack-list .s-frame')[1].click(), true");
    await waitFor("document.querySelectorAll('#stack-list .s-frame')[1].getAttribute('aria-current') === 'true'", 5000);
    const callLine = await curLine();
    const callStyle = await ev(`!!${SH}.querySelector('.cm-call-line')`);
    const selVars = await varNames();
    await click('step-out');
    await waitFor("document.querySelectorAll('#stack-list .s-frame').length === 1 && !document.getElementById('continue').disabled", 5000);
    const lOut = await curLine();
    const outStack = await stackItems();
    await click('continue');
    await waitIdle();
    const ok = l0 === 2 && l1 === 9 && stack.length === 2 && vars.includes('a') && callLine === 2 && callStyle && selVars.includes('x') && outStack.length === 1 && lOut >= 2 && lOut <= 3;
    return ok ? true : JSON.stringify({ l0, l1, stack, vars, callLine, callStyle, selVars, lOut, outStack });
  });

  await test('breakpoint adicionado durante a pausa é respeitado (Continue para na linha 4)', async () => {
    await clearBps();
    await clickMargin(2);
    await run();
    if (!(await waitPaused())) return 'não pausou';
    await clickMargin(4);
    await key('F5');
    const again = await waitFor("!document.getElementById('continue').disabled && document.getElementById('st-line').textContent.includes('4')", 8000);
    const l = await curLine();
    await click('continue');
    await waitIdle();
    return again && l === 4 ? true : JSON.stringify({ again, l });
  });

  await test('Pause durante a execução (laço longo) pausa e Stop encerra a execução pausada', async () => {
    await clearBps();
    await setDoc('k = 0;\nwhile true\n  k = k + 1;\nend\n', [0, 0]);
    await run();
    await waitFor("document.getElementById('stop').disabled === false && document.getElementById('pause').disabled === false", 5000);
    await click('pause');
    const p = await waitPaused(8000);
    await click('stop');
    const idle = await waitIdle(8000);
    const stopped = await ev("document.getElementById('continue').disabled && document.getElementById('stop').disabled");
    return p && idle && stopped ? true : JSON.stringify({ p, idle, stopped });
  });

  await test('breakpoint acompanha a edição (linha inserida acima) e é enviado ao host', async () => {
    await setDoc(DOC, [0, 0]);
    await clickMargin(3);
    await withView('view.dispatch({ changes: { from: 0, insert: "% topo\\n" } });');
    await sleep(150);
    const list = await bpPanel();
    await run();
    const p = await waitPaused();
    const l = await curLine();
    await click('continue');
    await waitIdle();
    return list.length === 1 && /4/.test(list[0]) && p && l === 4 ? true : JSON.stringify({ list, p, l });
  });

  await test('breakpoint em linha sem instrução: marcador "movido" na pedida e "resolvido" na efetiva; depois da última instrução, sem efeito', async () => {
    await clearBps();
    await setDoc(DOC, [0, 0]);
    await run(); // traduz o script (o Worker passa a conhecer as linhas executáveis)
    await waitIdle();
    await key('F12'); // linha 1 (cursor em 0): executável
    await withView('view.dispatch({ selection: { anchor: view.state.doc.line(8).from } });');
    await key('F12'); // linha 8 (function ...): a efetiva é a 9
    await withView('view.dispatch({ selection: { anchor: view.state.doc.line(12).from } });');
    await key('F12'); // linha 12: depois da última instrução
    await sleep(500);
    const kinds = await ev(`[...${SH}.querySelectorAll('.cm-bp-dot')].map((d) => d.dataset.bp).sort()`);
    const labels = await ev(`[...${SH}.querySelectorAll('.cm-bp-wrap[role=img]')].map((d) => d.getAttribute('aria-label'))`);
    const want = ['moved', 'none', 'ok', 'target'];
    return JSON.stringify(kinds) === JSON.stringify(want) && labels.every((x) => x && x.length > 3) ? true : JSON.stringify({ kinds, labels });
  });

  await test('computador: sem botões Breakpoint/Limpar breakpoints na barra do editor; F12 alterna o breakpoint; "Limpar todos" do painel de depuração remove todos', async () => {
    await clearBps();
    await withView('view.dispatch({ selection: { anchor: view.state.doc.line(3).from } }); view.focus();');
    await key('F12');
    const a = await bpPanel();
    await key('F12');
    const b = await bpPanel();
    const gone = await ev("!document.getElementById('bp-toggle') && !document.getElementById('bp-clear') && !document.querySelector('.s-editor-bar #debug-toggle')");
    await key('F12');
    const c = await bpPanel();
    const enabled = await ev("!document.getElementById('bp-clear-all').disabled");
    await clearBps();
    const d = await bpPanel();
    const disabled = await ev("document.getElementById('bp-clear-all').disabled");
    return gone && a.length === 1 && b.length === 0 && c.length === 1 && enabled && d.length === 0 && disabled ? true : JSON.stringify({ gone, a, b, c, enabled, d, disabled });
  });

  await test('seções: linhas %% destacadas (divisória) e fundo da seção do cursor', async () => {
    await setDoc(DOC, [DOC.indexOf('w = 10'), DOC.indexOf('w = 10')]);
    await sleep(400);
    const info = await ev(`(() => { const ls = [...${SH}.querySelectorAll('.cm-line')]; return { head: ls.findIndex((l) => l.classList.contains('cm-sec-head')) + 1, cur: ls.map((l, i) => l.classList.contains('cm-sec-cur') ? i + 1 : 0).filter(Boolean) }; })()`);
    return info.head === 5 && info.cur.includes(6) && info.cur.includes(7) && !info.cur.includes(3) ? true : JSON.stringify(info);
  });

  await test('Run Section (Ctrl+Shift+Enter) roda só a seção do cursor', async () => {
    await run(); // zera o console e roda tudo para ter x definido; depois só a seção
    await waitIdle();
    await ev("document.getElementById('console').textContent = '', true");
    await withView(`view.dispatch({ selection: { anchor: view.state.doc.line(6).from } }); view.focus();`);
    await key('Enter', MOD.ctrl | MOD.shift);
    await waitFor("document.getElementById('console').textContent.trim().length > 0", 8000);
    await waitIdle();
    const out = (await consoleText()).trim();
    return out === '10' ? true : JSON.stringify(out);
  });

  await test('Run Section pelo botão na seção 0 não executa a seção seguinte', async () => {
    await ev("document.getElementById('console').textContent = '', true");
    await withView(`view.dispatch({ selection: { anchor: view.state.doc.line(2).from } }); view.focus();`);
    await click('run-section');
    await waitFor("document.getElementById('console').textContent.trim().length > 0", 8000);
    await waitIdle();
    const out = (await consoleText()).trim();
    return out === '3' ? true : JSON.stringify(out);
  });

  await test('Run Selection (F9) roda só o texto selecionado; seleção vazia mostra o erro traduzido', async () => {
    const from = DOC.indexOf('w = 10');
    await setDoc(DOC, [from, DOC.indexOf('disp(w)') + 'disp(w)'.length]);
    await ev("document.getElementById('console').textContent = '', true");
    await key('F9');
    await waitFor("document.getElementById('console').textContent.trim().length > 0", 8000);
    await waitIdle();
    const out = (await consoleText()).trim();
    await setDoc(DOC, [0, 0]);
    await ev("document.getElementById('console').textContent = '', true");
    await click('run-selection');
    await waitFor("document.getElementById('console').textContent.trim().length > 0", 8000);
    await waitIdle();
    const empty = (await consoleText()).trim();
    const want = { en: /selection is empty/, 'pt-BR': /seleção está vazia/, es: /selección está vacía/ }[lang];
    return out === '10' && want.test(empty) ? true : JSON.stringify({ out, empty });
  });

  await test('erro dentro de função: a pilha do erro aparece no console como links; clicar vai à linha', async () => {
    const src = 'a = 1;\nb = f(a);\nfunction r = g(x)\n  r = x + naoexiste;\nend\nfunction r = f(x)\n  r = g(x);\nend\n';
    await setDoc(src, [0, 0]);
    await run();
    await waitIdle();
    await waitFor("document.querySelectorAll('#console .s-stack-link').length >= 2", 5000);
    const links = await ev("[...document.querySelectorAll('#console .s-stack-link')].map((b) => b.textContent)");
    await ev("document.querySelectorAll('#console .s-stack-link')[1].click(), true");
    await sleep(200);
    const line = await ev(`(() => { const s = ${SH}.querySelector('.cm-activeLine'); return [...${SH}.querySelectorAll('.cm-line')].indexOf(s) + 1; })()`);
    return links.length === 3 && /g/.test(links[0]) && /f/.test(links[1]) && line === 7 ? true : JSON.stringify({ links, line });
  });

  await test('sem violações de CSP durante a depuração e sem erros de página', async () => {
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    return csp.length === 0 && errs.length === 0 ? true : JSON.stringify({ csp, errs: errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text) });
  });
  return results;
}
