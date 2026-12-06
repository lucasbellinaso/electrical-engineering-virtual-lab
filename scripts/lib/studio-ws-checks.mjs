// Verificação do menu por variável do Workspace do Script Studio em Chrome real (scripts/check-script-studio-browser.mjs,
// --only-ws): linhas focáveis, setas, menu (Shift+F10, Enter, toque longo), comandos na Command Window, copiar nome e valor,
// renomear, apagar, apagar todas, regras de desativação (execução, depuração pausada, Fast Run, variáveis do quadro).
// Com WSSHOTS=<pasta> grava capturas de tela. Ferramenta de desenvolvimento; não faz parte de `npm test`.
import { mkdirSync, writeFileSync } from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VK = { ArrowDown: 40, ArrowUp: 38, Escape: 27, Enter: 13, Home: 36, End: 35, F10: 121, F9: 120, ContextMenu: 93 };

export async function runWorkspaceChecks({ cdp, events, base }) {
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
    for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(80); }
  };
  const key = async (k, extra = {}) => {
    const b = { key: k, code: k, windowsVirtualKeyCode: VK[k] || 0, ...extra };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...b });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await sleep(60);
  };
  const shotDir = process.env.WSSHOTS;
  const shot = async (name) => {
    if (!shotDir) return;
    mkdirSync(shotDir, { recursive: true });
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${shotDir}/${name}.png`, Buffer.from(r.data, 'base64'));
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const consoleText = () => ev("document.getElementById('console').textContent");
  const idle = () => waitFor("!document.getElementById('run').disabled", 15000);
  const typeCmd = async (line) => {
    await idle();
    await ev(`(() => { const c = document.getElementById('cmd'); c.value = ${JSON.stringify(line)}; document.getElementById('cmd-form').requestSubmit(); return true; })()`);
    await sleep(60);
    await idle();
    await sleep(120);
  };
  const names = (id = 'ws-body') => ev(`[...document.querySelectorAll('#${id} tr[data-name]')].map((r) => r.dataset.name)`);
  const rowFocus = (name, id = 'ws-body') => ev(`(document.querySelector('#${id} tr[data-name="${name}"]').focus(), true)`);
  const menuItems = () => ev(`[...document.querySelectorAll('.s-ctx [role=menuitem]')].map((b) => ({ id: b.dataset.id, label: (b.querySelector('.s-ctx-label') || b).textContent.trim(), disabled: b.getAttribute('aria-disabled') === 'true', tip: b.title }))`);
  const enabledIds = async () => (await menuItems()).filter((i) => !i.disabled).map((i) => i.id).sort();
  const menuTitle = () => ev("(document.querySelector('.s-ctx') || {}).ariaLabel || (document.querySelector('.s-ctx') && document.querySelector('.s-ctx').getAttribute('aria-label')) || ''");
  const openMenu = async (name, id = 'ws-body') => { await sleep(120); await rowFocus(name, id); await key('F10', { modifiers: 8 }); return waitFor("!!document.querySelector('.s-ctx')", 3000); };
  const choose = async (itemId) => { await ev(`(document.querySelector('.s-ctx [data-id="${itemId}"]').click(), true)`); await sleep(250); };
  const stubDialogs = (prompt, confirm) => ev(`(window.__prompts = [], window.__confirms = [], window.prompt = (m, d) => (__prompts.push(m), ${JSON.stringify(prompt)}), window.confirm = (m) => (__confirms.push(m), ${JSON.stringify(confirm)}), true)`);
  const stubClipboard = () => ev("(window.__clip = [], Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { __clip.push(t); } } }), true)");

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});" });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('a página monta', false, 'não montou'); return results; }
  await stubClipboard();

  await typeCmd('x = 1:1000');
  await typeCmd('m = [1 2; 3 4]');
  await typeCmd('G = tf(1, [1 2 1])');
  await typeCmd("s = 'abc'");
  await typeCmd('c = 1 + 2i');
  await typeCmd('k = 5');

  await test('linhas do Workspace são focáveis: um só tabindex=0; setas, Home e End movem o foco', async () => {
    const ns = await names();
    if (ns.join(',') !== 'c,G,k,m,s,x') return `variáveis: ${ns}`;
    const tab0 = await ev("[...document.querySelectorAll('#ws-body tr[data-name]')].filter((r) => r.tabIndex === 0).length");
    await rowFocus('c');
    await key('ArrowDown');
    const a = await ev('document.activeElement.dataset.name');
    await key('End');
    const b = await ev('document.activeElement.dataset.name');
    await key('ArrowUp');
    const c = await ev('document.activeElement.dataset.name');
    await key('Home');
    const d = await ev('document.activeElement.dataset.name');
    const tab0b = await ev("[...document.querySelectorAll('#ws-body tr[data-name]')].filter((r) => r.tabIndex === 0).map((r) => r.dataset.name)");
    return tab0 === 1 && a === 'G' && b === 'x' && c === 's' && d === 'c' && tab0b.join() === 'c' ? true : JSON.stringify({ tab0, a, b, c, d, tab0b });
  });

  await test('Shift+F10 abre o menu: título "x — 1×1000 double", itens na ordem da especificação, foco volta à linha com Esc', async () => {
    if (!(await openMenu('x'))) return 'não abriu';
    const title = await menuTitle();
    const items = (await menuItems()).map((i) => i.label);
    await shot('menu-desktop');
    await key('Escape');
    const closed = await ev('!document.querySelector(".s-ctx")');
    const foc = await ev('document.activeElement.dataset.name');
    const exp = ['Exibir na Command Window', 'Plotar', 'Copiar nome', 'Copiar valor', 'Renomear…', 'Apagar', 'Apagar todas', 'Abrir no editor de variáveis'];
    return title === 'x — 1×1000 double' && JSON.stringify(items) === JSON.stringify(exp) && closed && foc === 'x' ? true : JSON.stringify({ title, items, closed, foc });
  });

  await test('Enter na linha abre o menu; "Abrir no editor de variáveis" desativado com dica "Em breve"', async () => {
    await rowFocus('x');
    await key('Enter');
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 2000))) return 'Enter não abriu';
    const ed = (await menuItems()).find((i) => i.id === 'ws-editor');
    await key('Escape');
    return ed && ed.disabled && /breve/i.test(ed.tip) ? true : JSON.stringify(ed);
  });

  await test('botão direito na linha abre o menu', async () => {
    const pt = await ev(`(() => { const r = document.querySelector('#ws-body tr[data-name="m"]').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()`);
    const mm = { x: pt.x, y: pt.y, button: 'right', clickCount: 1 };
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...mm });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mm });
    const ok = await waitFor("!!document.querySelector('.s-ctx')", 2000);
    const title = await menuTitle();
    await key('Escape');
    return ok && title === 'm — 2×2 double' ? true : title;
  });

  await test('Exibir na Command Window executa `x` como digitado: eco ">> k" e valor', async () => {
    await ev("document.getElementById('console').textContent = '', true");
    await openMenu('k'); await choose('ws-display');
    await idle();
    const t = await consoleText();
    return /^>> k\n/.test(t) && /k = 5/.test(t) ? true : JSON.stringify(t);
  });

  await test('histórico da Command Window recebe o comando (seta para cima) e o campo de entrada não é alterado', async () => {
    await ev("(document.getElementById('cmd').value = 'rascunho', true)");
    await openMenu('k'); await choose('ws-display');
    await idle();
    const keep = await ev("document.getElementById('cmd').value");
    await ev("(document.getElementById('cmd').value = '', document.getElementById('cmd').focus(), true)");
    await key('ArrowUp');
    const hist = await ev("document.getElementById('cmd').value");
    return keep === 'rascunho' && hist === 'k' ? true : JSON.stringify({ keep, hist });
  });

  await test('Copiar nome e Copiar valor: [1 2; 3 4], 1+2i, \'abc\'; funções e sistemas desativam Copiar valor', async () => {
    await ev('(__clip.length = 0, true)');
    await openMenu('m'); await choose('ws-copy-name');
    await openMenu('m'); await choose('ws-copy-value');
    await openMenu('c'); await choose('ws-copy-value');
    await openMenu('s'); await choose('ws-copy-value');
    const clip = await ev('__clip');
    await openMenu('G');
    const cv = (await menuItems()).find((i) => i.id === 'ws-copy-value');
    await key('Escape');
    return JSON.stringify(clip) === JSON.stringify(['m', '[1 2; 3 4]', '1+2i', "'abc'"]) && cv.disabled ? true : JSON.stringify({ clip, cv });
  });

  await test('Plotar: vetor numérico gera `figure; plot(x)`; sistema tf usa step (gráfico automático); escalar e char desativam', async () => {
    await ev("document.getElementById('console').textContent = '', true");
    await openMenu('x'); await choose('ws-plot');
    await idle();
    const t1 = await consoleText();
    const figs1 = await waitFor("document.querySelectorAll('#panel-figures .js-plotly-plot, #panel-figures svg.main-svg').length > 0", 15000);
    await openMenu('G'); await choose('ws-plot');
    await idle();
    const t2 = await consoleText();
    const noPlot = [];
    for (const n of ['k', 's', 'c']) { await openMenu(n); noPlot.push((await menuItems()).find((i) => i.id === 'ws-plot').disabled); await key('Escape'); }
    await shot('plot-desktop');
    const err = /erro|error/i.test(t1 + t2) ? t1 + t2 : '';
    return />> figure; plot\(x\)/.test(t1) && />> step\(G\)/.test(t2) && figs1 && noPlot.every(Boolean) && !err ? true : JSON.stringify({ t1, t2, figs1, noPlot });
  });

  await test('Renomear: prompt com o nome atual; recusa inválido, reservado e existente com mensagem; aceita novo nome', async () => {
    await ev("document.getElementById('console').textContent = '', true");
    const bad = [];
    for (const [val, re] of [['1abc', /não é um nome/], ['end', /reservada/], ['m', /Já existe/], ['', /null/]]) {
      await stubDialogs(val === '' ? null : val, true);
      await openMenu('k'); await choose('ws-rename');
      const msg = await ev("document.getElementById('files-status').textContent");
      if (val !== '' && !re.test(msg)) bad.push([val, msg]);
      await ev("(document.getElementById('files-status').textContent = '', true)");
    }
    const unchanged = (await names()).join(',');
    await stubDialogs('kk', true);
    await openMenu('k'); await choose('ws-rename');
    await idle(); await sleep(200);
    const after = (await names()).join(',');
    const t = await consoleText();
    const prm = await ev('__prompts[__prompts.length - 1]');
    return !bad.length && unchanged === 'c,G,k,m,s,x' && after === 'c,G,kk,m,s,x' && /^>> if exist\('kk', 'var'\), error\([^\n]*\); end; kk = k; clear\('k'\)\n/.test(t) && /k/.test(prm) ? true : JSON.stringify({ bad, unchanged, after, t, prm });
  });

  await test('Renomear para o nome de uma variável OCULTA (criada com ;): o runtime recusa com mensagem clara e as duas variáveis ficam intactas', async () => {
    await typeCmd('oculta = 42;'); // não publica: a página não a conhece
    await idle();
    const before = (await names()).join(',');
    await ev("document.getElementById('console').textContent = '', true");
    await stubDialogs('oculta', true);
    await openMenu('kk'); await choose('ws-rename');
    await idle(); await sleep(250);
    const after = (await names()).join(',');
    const t = await consoleText();
    await ev("document.getElementById('console').textContent = '', true");
    await typeCmd('oculta');
    await idle(); await sleep(150);
    const t2 = await consoleText();
    await typeCmd("clear('oculta')");
    await idle();
    return before === after && after.includes('kk') && /Já existe uma variável chamada oculta; nada foi renomeado/.test(t) && /oculta\s*=\s*42/.test(t2) ? true : JSON.stringify({ before, after, t, t2 });
  });

  await test('Apagar remove só a variável (`clear(\'kk\')` no histórico); Apagar todas pede confirmação (Cancelar mantém, OK apaga)', async () => {
    await openMenu('kk'); await choose('ws-clear');
    await idle();
    const a = (await names()).join(',');
    await stubDialogs(null, false);
    await openMenu('x'); await choose('ws-clear-all');
    const b = (await names()).join(',');
    const conf = await ev('__confirms.length');
    await stubDialogs(null, true);
    await openMenu('x'); await choose('ws-clear-all');
    await idle(); await sleep(200);
    const c = (await names()).join(',');
    const t = await consoleText();
    const empty = await ev("!document.getElementById('ws-empty').hidden");
    return a === 'c,G,m,s,x' && b === a && conf === 1 && c === '' && empty && />> clear\('kk'\)/.test(t) && />> clear\n/.test(t) ? true : JSON.stringify({ a, b, conf, c, empty });
  });

  // ---- estados: execução, depuração, Fast Run ----
  const setDoc = (text) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); return true; })()`).then(() => sleep(250));
  await typeCmd('a = [1 2 3]');
  await typeCmd('b = 7');

  await test('durante a execução: só Copiar nome e Copiar valor ativos', async () => {
    await setDoc('t = 0;\nwhile true\n  t = t + 1;\nend\n');
    await ev("(document.getElementById('run').click(), true)");
    await waitFor("document.getElementById('run').disabled", 3000);
    await sleep(400);
    // a linha segue acionável no menu mesmo com o painel travado; abre pelo teclado
    await rowFocus('a');
    await key('F10', { modifiers: 8 });
    const open = await waitFor("!!document.querySelector('.s-ctx')", 2000);
    const en = await enabledIds();
    const tip = (await menuItems()).find((i) => i.id === 'ws-rename').tip;
    await key('Escape');
    await ev("(document.getElementById('stop').click(), true)");
    await idle();
    return open && JSON.stringify(en) === JSON.stringify(['ws-copy-name', 'ws-copy-value']) && /execução/.test(tip) ? true : JSON.stringify({ open, en, tip });
  });

  await test('pausado na depuração: só copiar ativo; tabela de variáveis do quadro: só copiar', async () => {
    await setDoc('p = 11;\nq = p + 1;\nr = q * 2;\n');
    // breakpoint na linha 2 (F9 com o cursor na linha 2)
    const pt = await ev(`(() => { const lines = [...${SH}.querySelectorAll('.cm-line')]; const l = lines[1].getBoundingClientRect(); const g = ${SH}.querySelector('.cm-bp-gutter').getBoundingClientRect(); return { x: g.x + g.width / 2, y: l.y + l.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await sleep(150);
    await ev("(document.getElementById('run').click(), true)");
    if (!(await waitFor("!document.getElementById('continue').disabled", 8000))) return 'não pausou';
    await ev("(document.getElementById('debug-toggle').getAttribute('aria-pressed') !== 'true' && document.getElementById('debug-toggle').click(), true)");
    await sleep(200);
    const wsNames = await names();
    if (!wsNames.length) return 'workspace vazio na pausa';
    await openMenu(wsNames[0]);
    const en = await enabledIds();
    await key('Escape');
    const fr = await names('dbg-vars-body');
    let enFrame = null;
    if (fr.length) { const o = await openMenu(fr[0], 'dbg-vars-body'); enFrame = o ? await enabledIds() : 'menu não abriu: ' + JSON.stringify(await ev("(() => { const r = document.querySelector('#dbg-vars-body tr'); return [r.closest('[hidden]') ? 'hidden' : 'vis', getComputedStyle(r).display, innerWidth]; })()")) + ' ' + (await ev('document.activeElement.outerHTML.slice(0, 80)')); await key('Escape'); }
    await shot('debug-paused');
    await ev("(document.getElementById('stop').click(), true)");
    await idle();
    return JSON.stringify(en) === JSON.stringify(['ws-copy-name', 'ws-copy-value']) && fr.length > 0 && JSON.stringify(enFrame) === JSON.stringify(['ws-copy-name', 'ws-copy-value']) ? true : JSON.stringify({ en, fr, enFrame });
  });

  await test('painel de um Fast Run: só copiar ativo; depois Run volta ao workspace da sessão e libera os itens', async () => {
    await ev("(document.querySelectorAll('.cm-gutterElement') && true)");
    await setDoc('f = [4 5 6];\ndisp(f)\n');
    await ev("(document.getElementById('fast-run').click(), true)");
    await idle(); await sleep(300);
    const ns = await names();
    if (!ns.includes('f')) return `variáveis: ${ns}`;
    await openMenu('f');
    const en = await enabledIds();
    await key('Escape');
    await typeCmd('z9 = 1');
    await sleep(300);
    const ns2 = await names();
    if (!ns2.includes('z9')) return `depois do comando: ${ns2}`;
    await openMenu('z9');
    const en2 = await enabledIds();
    await key('Escape');
    return JSON.stringify(en) === JSON.stringify(['ws-copy-name', 'ws-copy-value']) && en2.includes('ws-clear') && en2.includes('ws-rename') ? true : JSON.stringify({ en, en2 });
  });

  await test('sem violações de CSP', async () => {
    const v = await ev('window.__csp');
    return v.length === 0 ? true : JSON.stringify(v);
  });

  // ---- celular: toque longo, alvos de 44 px, menu dentro da tela ----
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  await waitFor("document.body.dataset.ready === '1'", 20000);
  await stubClipboard();
  await typeCmd('v = linspace(0, 1, 5)');
  await typeCmd("w = 'hello'");
  await ev("(document.getElementById('tab-workspace').click(), true)");
  await sleep(300);
  await test('celular: linhas com 44 px de altura mínima; toque longo abre o menu dentro da tela; Copiar valor funciona', async () => {
    const h = await ev("Math.min(...[...document.querySelectorAll('#ws-body tr[data-name]')].map((r) => r.getBoundingClientRect().height))");
    const pt = await ev(`(() => { const r = document.querySelector('#ws-body tr[data-name="v"]').getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; })()`);
    const tp = [{ x: pt.x, y: pt.y, id: 1 }];
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp });
    await sleep(700);
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const open = await waitFor("!!document.querySelector('.s-ctx')", 2000);
    const inside = open && await ev(`(() => { const r = document.querySelector('.s-ctx').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`);
    const minItem = open && await ev("Math.min(...[...document.querySelectorAll('.s-ctx [role=menuitem]')].map((b) => b.getBoundingClientRect().height))");
    await shot('menu-mobile');
    await choose('ws-copy-value');
    const clip = await ev('__clip');
    return h >= 44 && open && inside && minItem >= 44 && clip[0] === '[0 0.25 0.5 0.75 1]' ? true : JSON.stringify({ h, open, inside, minItem, clip });
  });
  await test('celular: Exibir na Command Window leva ao painel Console e mostra o valor', async () => {
    await ev("(document.getElementById('console').textContent = '', true)");
    const pt = await ev(`(() => { const r = document.querySelector('#ws-body tr[data-name="w"]').getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; })()`);
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
    await sleep(700);
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 2000))) return 'menu não abriu';
    await choose('ws-display');
    await idle(); await sleep(200);
    const panel = await ev('document.getElementById("layout") ? document.getElementById("layout").dataset.panel : document.querySelector(".s-layout").dataset.panel');
    const t = await consoleText();
    await shot('display-mobile');
    return panel === 'console' && /w = 'hello'/.test(t) ? true : JSON.stringify({ panel, t });
  });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  return results;
}
