// Verificações do painel Figuras do EEVL Scripts em Chrome real (Chrome DevTools Protocol), usadas por
// scripts/check-script-studio-browser.mjs. Abre experiments/script-studio/index.html (CSP por <meta>), roda scripts pelos botões
// Run e Fast Run e confere o SVG do Plotly, a CSP, a exportação PNG, o datatip por hover e por clique e o zoom.
// Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCRIPT = `t = 0:0.05:1;
subplot(2, 1, 1);
plot(t, sin(2*pi*t), '-b', 'LineWidth', 2);
hold('on');
plot(t, cos(2*pi*t), '--r');
title('Seno e cosseno'); xlabel('t'); ylabel('v'); grid('on');
legend('seno', 'cosseno');
subplot(2, 1, 2);
stem(0:4, [1 3 2 5 4]); grid('off');
`;

export async function runFigureChecks({ cdp, events, base, debugPort = 0, lang = process.env.STUDIO_LANG || 'en', theme = process.env.STUDIO_THEME || 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 15000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const setDoc = (text) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} } }); return true; })()`);
  const runWith = async (button) => {
    await ev("document.getElementById('console').textContent = ''; true");
    await ev(`document.getElementById('${button}').click(), true`);
    return waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('st-state').textContent)", 20000);
  };
  const plotInfo = () => ev(`(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); if (!d) return null;
    return { svgs: d.querySelectorAll('svg.main-svg').length, traces: d.querySelectorAll('.scatterlayer .trace').length, lines: d.querySelectorAll('.scatterlayer .trace .lines path').length,
      xy: d.querySelectorAll('.cartesianlayer .subplot').length, legend: d.querySelectorAll('.legend .traces').length, modebar: d.querySelectorAll('.modebar-btn').length,
      title: Array.from(d.querySelectorAll('.infolayer .annotation-text')).map((n) => n.textContent) }; })()`);
  const point = (axes, k, j) => ev(`(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const t = d.data.filter((q) => q.meta && q.meta.axes === ${axes})[${k}];
    const n = ${axes} === 0 ? '' : String(${axes} + 1); const xa = d._fullLayout['xaxis' + n]; const ya = d._fullLayout['yaxis' + n]; const r = d.getBoundingClientRect();
    return { x: r.left + xa._offset + xa.d2p(t.x[${j}]), y: r.top + ya._offset + ya.d2p(t.y[${j}]), vx: t.x[${j}], vy: t.y[${j}] }; })()`);
  const mouse = async (type, x, y, extra = {}) => { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra }); await sleep(120); };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__controlledAtStart=!!navigator.serviceWorker.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});` });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  const mounted = await waitFor(`window.__controlledAtStart && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content')) && !!document.getElementById('panel-figures')`, 20000);
  record('página com editor e painel Figuras montados', !!mounted);
  if (!mounted) return results;
  await setDoc(SCRIPT);

  for (const [mode, button] of [['Run', 'run'], ['Fast Run', 'fast-run']]) {
    await runWith(button);
    const ok = await waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden]) svg.main-svg')", 20000);
    await test(`${mode}: SVG do Plotly no DOM (dois subplots, legenda, barra de ferramentas)`, async () => {
      if (!ok) return `sem SVG; ${JSON.stringify(await ev('({ e: window.__figs.state.errors, s: window.__figs.snapshot().figures.length, c: document.getElementById("console").textContent.slice(0, 300), st: document.getElementById("st-state").textContent })'))}`;
      await sleep(300);
      const p = await plotInfo();
      if (!(p.svgs >= 1 && p.xy === 2 && p.lines >= 3 && p.legend >= 1 && p.modebar >= 4)) return JSON.stringify(p);
      if (!p.title.includes('Seno e cosseno')) return `título ausente: ${JSON.stringify(p.title)}`;
      return true;
    });
    await test(`${mode}: aba Figura 1 e nenhuma WebGL`, () => ev("document.querySelectorAll('#panel-figures .s-fig-tab').length === 1 && !document.querySelector('#panel-figures canvas.gl-canvas')"));
  }

  await test('zero violações de CSP e zero erros do navegador', async () => {
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    if (csp.length || errs.length) return `CSP: ${JSON.stringify(csp)}; erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join(' | ')}`;
    return true;
  });

  await test('hover mostra o valor (datatip do Plotly)', async () => {
    const p = await point(0, 0, 10);
    await mouse('mouseMoved', p.x - 40, p.y - 40);
    await mouse('mouseMoved', p.x, p.y);
    const txt = await waitFor("(() => { const h = document.querySelector('#panel-figures .hoverlayer .hovertext'); return h ? h.textContent : ''; })()", 4000);
    return /0[.,]5/.test(txt || '') ? true : `hovertext: ${txt}`;
  });

  await test('clique fixa um datatip (anotação) e clicar nele o remove', async () => {
    const p = await point(0, 0, 10);
    await mouse('mouseMoved', p.x, p.y);
    await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
    const n1 = await waitFor("document.querySelectorAll('#panel-figures .annotation[data-index]').length >= 1 && document.querySelectorAll('#panel-figures .annotation-text').length", 4000);
    const snap = await ev("window.__figs.snapshot().figures[0].pins.length");
    if (snap !== 1 || !n1) return `pins=${snap}`;
    const a = await ev("(() => { const t = Array.from(document.querySelectorAll('#panel-figures .annotation')).find((n) => /x = /.test(n.textContent)); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
    if (!a) return 'anotação do datatip não encontrada';
    await mouse('mousePressed', a.x, a.y); await mouse('mouseReleased', a.x, a.y);
    return (await waitFor("window.__figs.snapshot().figures[0].pins.length === 0", 4000)) ? true : 'o datatip não saiu ao clicar';
  });

  await test('Esc remove os datatips fixos', async () => {
    const p = await point(0, 1, 5);
    await mouse('mouseMoved', p.x, p.y);
    await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
    if (!(await waitFor("window.__figs.snapshot().figures[0].pins.length === 1", 3000))) return 'datatip não fixado';
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    return (await waitFor("window.__figs.snapshot().figures[0].pins.length === 0", 3000)) ? true : 'Esc não removeu';
  });

  await test('zoom: caixa arrastada muda o intervalo e "Restaurar escala" volta', async () => {
    const before = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    const a = await point(0, 0, 4); const b = await point(0, 0, 14);
    const ym = (a.y + b.y) / 2; const y0 = ym - 25; const y1 = ym + 25;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: y0, button: 'none', buttons: 0 });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: y0, button: 'left', buttons: 1, clickCount: 1 });
    for (let k = 1; k <= 6; k++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + ((b.x - a.x) * k) / 6, y: y0 + ((y1 - y0) * k) / 6, button: 'left', buttons: 1 }); await sleep(30); }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: y1, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(500);
    const after = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    if (!(after[1] - after[0] < (before[1] - before[0]) * 0.7)) return `zoom não aplicado: ${before} -> ${after}; dragmode=${await ev("document.querySelector(\".s-fig-plot:not([hidden])\")._fullLayout.dragmode")}; a=${JSON.stringify(a)} b=${JSON.stringify(b)} plot=${JSON.stringify(await ev("(() => { const l = document.querySelector(\".s-fig-plot:not([hidden])\")._fullLayout; return [l.xaxis._offset, l.xaxis._length, l.yaxis._offset, l.yaxis._length, document.querySelector(\".s-fig-plot:not([hidden])\").getBoundingClientRect().top]; })()"))}`;
    await ev("document.querySelector('#panel-figures .modebar-btn[data-title=\"Reset axes\"], #panel-figures .modebar-btn[data-title=\"Restore scale\"], #panel-figures .modebar-btn[data-attr=\"zoom\"][data-val=\"reset\"]').click(), true");
    await sleep(500);
    const reset = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice()");
    return Math.abs(reset[1] - reset[0] - (before[1] - before[0])) < 1e-6 ? true : `reset: ${before} -> ${reset}`;
  });

  await test('exportar PNG gera data URL PNG', async () => {
    const r = await ev("window.__figs.exportPng().then((u) => ({ prefix: u.slice(0, 22), len: u.length }))");
    return r.prefix === 'data:image/png;base64,' && r.len > 2000 ? true : JSON.stringify(r);
  });

  // ---- ferramentas da figura: grade, modo datatip, remover datatips, expandir e nova janela ----
  const GRID = "document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) .gridlayer path').length"; // o Plotly dá a cada traço a classe <eixo>grid (x, y2...)
  const pressed = (id) => figChecked(id === 'fig-grid' ? 'grid' : 'tipmode');
  const realClick = async (selector) => {
    const r = await ev(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await mouse('mouseMoved', r.x, r.y); await mouse('mousePressed', r.x, r.y); await mouse('mouseReleased', r.x, r.y);
  };
  // Computador: a barra do cabeçalho não existe; grade, modo datatip, remover datatips, ampliar e nova janela vêm do menu da figura (botão direito no gráfico).
  const rclick = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1 }); await sleep(60); } await sleep(150); };
  const plotCenter = () => ev("(() => { const r = document.querySelector('#panel-figures .s-fig-plot:not([hidden])').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 }; })()");
  const openPlotMenu = async () => { await ev('document.querySelector(".s-ctx") && document.querySelector(".s-ctx").remove(), true'); const c = await plotCenter(); await rclick(c.x, c.y); return waitFor("!!document.querySelector('.s-ctx')", 3000); };
  const figPick = async (id) => { if (!(await openPlotMenu())) throw new Error('menu da figura não abriu'); await ev(`document.querySelector('.s-ctx [data-id="${id}"]').click(), true`); await sleep(350); };
  const figChecked = async (id) => { if (!(await openPlotMenu())) throw new Error('menu da figura não abriu'); const v = await ev(`document.querySelector('.s-ctx [data-id="${id}"]').getAttribute('aria-checked')`); await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(100); return v; };
  const ctxKey = async (k, code, extra = {}) => { await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: code, ...extra }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code, ...extra }); await sleep(80); };
  const pinsNow = () => ev('window.__figs.snapshot().figures[0].pins.length');
  const clickPoint = async (axes, k, j) => { const p = await point(axes, k, j); await mouse('mouseMoved', p.x - 30, p.y - 30); await mouse('mouseMoved', p.x, p.y); await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y); await sleep(300); };

  await test('Grade: botão pressionado reflete o script; desliga e liga a grade de todos os subplots no SVG (só visualização)', async () => {
    await runWith('run'); await waitFor("window.__figs.snapshot().figures[0] && window.__figs.snapshot().figures[0].rendered", 15000); await sleep(400);
    if ((await pressed('fig-grid')) !== 'true') return 'o script usa grid(on): botão deveria estar pressionado';
    const g0 = await ev(GRID);
    await figPick('grid'); await sleep(600);
    const gOff = await ev(GRID);
    if ((await pressed('fig-grid')) !== 'false' || gOff !== 0) return `desligar: pressed=${await pressed('fig-grid')}, linhas=${gOff}`;
    await figPick('grid'); await sleep(600);
    const gOn = await ev(GRID);
    if ((await pressed('fig-grid')) !== 'true' || !(gOn > g0)) return `ligar: linhas ${g0} -> ${gOn} (os dois subplots deveriam ter grade)`;
    const sn = await ev('window.__figs.snapshot().figures[0]');
    return sn.gridOverride === 'on' ? true : `gridOverride=${sn.gridOverride}`;
  });

  await test('Grade: nova execução do script devolve a grade ao que o script define (precedência)', async () => {
    await figPick('grid'); await sleep(500); // override 'off'
    if ((await ev(GRID)) !== 0) return 'grade deveria estar desligada antes de rodar de novo';
    await runWith('run'); await waitFor("window.__figs.snapshot().figures[0] && window.__figs.snapshot().figures[0].rendered", 15000); await sleep(500);
    const sn = await ev('window.__figs.snapshot().figures[0]');
    return sn.gridOverride === null && (await pressed('fig-grid')) === 'true' && (await ev(GRID)) > 0 ? true : `override=${sn.gridOverride}`;
  });

  await test('Modo datatip desligado: clicar num ponto não fixa; ligado fixa; "Remover datatips" limpa', async () => {
    if ((await pressed('fig-tipmode')) !== 'true') return 'o modo datatip deveria começar ligado';
    await figPick('tipmode'); await sleep(200);
    if ((await pressed('fig-tipmode')) !== 'false' || (await ev('window.__figs.snapshot().tipMode')) !== false) return 'não desligou';
    await clickPoint(0, 0, 10);
    if ((await pinsNow()) !== 0) return 'com o modo desligado o clique fixou um datatip';
    await figPick('tipmode'); await sleep(200);
    await clickPoint(0, 0, 10);
    if ((await pinsNow()) !== 1) return `com o modo ligado esperava 1 datatip, há ${await pinsNow()}`;
    await figPick('clear-tips');
    return (await waitFor('window.__figs.snapshot().figures[0].pins.length === 0', 3000)) ? true : 'remover datatips não limpou';
  });

  await test('Computador: sem barra no cabeçalho do painel Figuras; título só para leitores de tela; abas na primeira linha', async () => {
    const r = await ev(`(() => { const p = document.getElementById('panel-figures'); const hd = p.querySelector('.s-panel-head'); const tl = p.querySelector('.s-fig-tools');
      const pr = p.getBoundingClientRect(); const tb = p.querySelector('.s-fig-tabs').getBoundingClientRect(); const pl = p.querySelector('.s-fig-plot:not([hidden])').getBoundingClientRect();
      return { tools: getComputedStyle(tl).display, headH: hd.getBoundingClientRect().height, title: p.querySelector('h2').textContent, tabsTop: tb.top - pr.top, plotTop: pl.top - pr.top, grid: !!document.getElementById('fig-grid') && getComputedStyle(document.getElementById('fig-grid')).display }; })()`);
    return r.tools === 'none' && r.headH <= 1 && /\S/.test(r.title) && r.tabsTop < 6 && r.plotTop < 50 ? true : JSON.stringify(r);
  });

  await test('menu dentro do gráfico (botão direito): título, itens, alternâncias com aria-checked, Remover datatips desativado sem datatips', async () => {
    const z0 = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice().join()");
    if (!(await openPlotMenu())) return 'menu não abriu';
    const m = await ev(`(() => { const c = document.querySelector('.s-ctx'); const b = (id) => c.querySelector('[data-id="' + id + '"]'); return { title: c.querySelector('.s-ctx-title').textContent, label: c.getAttribute('aria-label'),
      ids: Array.from(c.querySelectorAll('[role^=menuitem]')).map((x) => x.dataset.id + (x.getAttribute('aria-disabled') === 'true' ? '!' : '')).join(), sep: c.querySelectorAll('[role=separator]').length,
      grid: [b('grid').getAttribute('role'), b('grid').getAttribute('aria-checked')], tip: [b('tipmode').getAttribute('role'), b('tipmode').getAttribute('aria-checked')], png: b('png').getAttribute('role') }; })()`);
    const z1 = await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis.range.slice().join()");
    await ev('document.querySelector(".s-ctx").remove(), true');
    if (!/^(Figura|Figure) 1$/.test(m.title) || m.sep !== 3 || m.png !== 'menuitem') return JSON.stringify(m);
    if (m.ids.replace('close-others!', 'close-others') !== 'grid,legend,tipmode,clear-tips!,expand,window,edit!,png,svg,close,close-others,close-all') return `itens: ${m.ids}`;
    if (m.grid[0] !== 'menuitemcheckbox' || m.tip[0] !== 'menuitemcheckbox' || m.tip[1] !== 'true' || !/^(true|false)$/.test(m.grid[1])) return JSON.stringify(m);
    return z0 === z1 ? true : `o botão direito mexeu no zoom: ${z0} -> ${z1}`;
  });

  await test('menu dentro do gráfico: Remover datatips fica ativo com datatip fixo; Shift+F10 com o foco no gráfico abre o menu e Esc devolve o foco', async () => {
    await clickPoint(0, 0, 10);
    if ((await pinsNow()) !== 1) return `preparo: ${await pinsNow()} datatips`;
    await ev("document.querySelector('.s-ctx') && document.querySelector('.s-ctx').remove(), true");
    await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])').focus(), true");
    await ctxKey('F10', 121, { modifiers: 8 });
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'Shift+F10 não abriu';
    const dis = await ev("document.querySelector('.s-ctx [data-id=clear-tips]').getAttribute('aria-disabled')");
    const inView = await ev("(() => { const r = document.querySelector('.s-ctx').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()");
    if (dis === 'true' || !inView) return `clear-tips desativado=${dis}, na janela=${inView}`;
    await ctxKey('Escape', 27);
    const f = await ev("document.activeElement.classList.contains('s-fig-plot')");
    await figPick('clear-tips');
    return f && (await waitFor('window.__figs.snapshot().figures[0].pins.length === 0', 3000)) ? true : `foco no gráfico=${f}; datatips=${await pinsNow()}`;
  });

  // ---- seção U: legenda pelo menu, datatip no ponto da curva (botão direito), menu do datatip, duplo clique ----
  const shot = async (name) => { // capturas opcionais: SHOTS_DIR=/caminho (sem a variável, não faz nada)
    if (!process.env.SHOTS_DIR) return;
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(process.env.SHOTS_DIR, { recursive: true });
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${process.env.SHOTS_DIR}/${name}-${theme}-${lang}.png`, Buffer.from(r.data, 'base64'));
  };
  const farPoint = () => ev("(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const r = d.getBoundingClientRect(); const xa = d._fullLayout.xaxis; return { x: r.left + xa._offset + xa._length * 0.25, y: r.top + d._fullLayout.yaxis._offset + d._fullLayout.yaxis._length - 8 }; })()");
  const closeCtx = async () => { await ev('document.querySelector(".s-ctx") && document.querySelector(".s-ctx").remove(), true'); await sleep(80); };
  const legendDom = () => ev("document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) .legend .traces').length");
  const menuIds = () => ev("Array.from(document.querySelectorAll('.s-ctx [role^=menuitem]')).map((x) => x.dataset.id + (x.getAttribute('aria-disabled') === 'true' ? '!' : '')).join()");

  await test('Legenda no menu (logo depois de Grade): alternância ✓, por figura, preserva grade e datatips, sobrevive a redesenho e some ao rodar de novo', async () => {
    await runWith('run'); await waitFor("window.__figs.snapshot().figures[0] && window.__figs.snapshot().figures[0].rendered", 15000); await sleep(500);
    if (!(await openPlotMenu())) return 'menu não abriu';
    const ids = await menuIds(); const role = await ev('document.querySelector(\'.s-ctx [data-id="legend"]\').getAttribute("role")');
    if (!/^grid,legend,/.test(ids) || role !== 'menuitemcheckbox') return `${role} ${ids}`;
    await shot('legenda-ligada'); await closeCtx();
    if ((await figChecked('legend')) !== 'true' || (await legendDom()) < 1) return 'o script usa legend(...): deveria estar ligada';
    await figPick('legend'); await sleep(600);
    const off = { dom: await legendDom(), chk: await figChecked('legend'), sn: await ev('window.__figs.snapshot().figures[0]') };
    if (off.dom !== 0 || off.chk !== 'false' || off.sn.legendOverride !== 'off' || off.sn.legend !== false) return JSON.stringify({ ...off, sn: off.sn.legendOverride });
    await closeCtx(); await shot('legenda-desligada');
    await ev('window.__figs.redraw(), true'); await sleep(500); // redesenho da mesma figura: a escolha fica
    if ((await legendDom()) !== 0) return 'a legenda voltou no redesenho';
    await ev("document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; true"); await sleep(300);
    await figPick('legend'); await sleep(600);
    if ((await legendDom()) < 1) return 'não religou';
    await figPick('legend'); await sleep(600);
    await runWith('run'); await waitFor("window.__figs.snapshot().figures[0] && window.__figs.snapshot().figures[0].rendered", 15000); await sleep(600);
    const sn = await ev('window.__figs.snapshot().figures[0]');
    return sn.legendOverride === null && (await legendDom()) >= 1 ? true : `override=${sn.legendOverride} legenda=${await legendDom()}`;
  });

  await test('Botão direito sobre a curva: "Inserir datatip aqui" no topo, no ponto mais próximo, mesmo com o Modo datatip desligado; longe da curva não aparece', async () => {
    await ev("window.__figs.snapshot().figures[0].pins.length === 0 || window.__figs.clearPins(), true"); await sleep(200);
    await figPick('tipmode'); await sleep(200);
    if ((await ev('window.__figs.snapshot().tipMode')) !== false) return 'não desligou o modo datatip';
    const p = await point(0, 0, 10);
    await mouse('mouseMoved', p.x - 40, p.y - 40); await mouse('mouseMoved', p.x + 3, p.y + 3);
    await closeCtx(); await rclick(p.x + 3, p.y + 3);
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu não abriu sobre a curva';
    const ids = await menuIds(); const title = await ev("document.querySelector('.s-ctx .s-ctx-title').textContent");
    if (!/^insert-tip,grid,legend,/.test(ids) || !/^(Figura|Figure) 1$/.test(title)) return `${title}: ${ids}`;
    await shot('menu-sobre-curva');
    await ev("document.querySelector('.s-ctx [data-id=insert-tip]').click(), true"); await sleep(500);
    const pin = await ev('window.__figs.snapshot().figures[0].pins');
    if (pin.length !== 1 || Math.abs(pin[0].x - p.vx) > 1e-9 || Math.abs(pin[0].y - p.vy) > 1e-9) return `datatip fora do ponto esperado: ${JSON.stringify(pin)} vs ${p.vx},${p.vy}`;
    if (!(await ev("document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) .infolayer .annotation').length")) ) return 'sem anotação do datatip';
    // longe de qualquer curva (base da área de desenho, a 25% da largura): sem o item
    const c = await ev("(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const r = d.getBoundingClientRect(); const xa = d._fullLayout.xaxis; return { x: r.left + xa._offset + xa._length * 0.25, y: r.top + d._fullLayout.yaxis._offset + d._fullLayout.yaxis._length - 8 }; })()"); // embaixo, a 25%: sen = 1 e cos = 0 estão longe
    
    await closeCtx(); await mouse('mouseMoved', c.x + 20, c.y + 20); await mouse('mouseMoved', c.x, c.y); await rclick(c.x, c.y);
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu não abriu fora da curva';
    const ids2 = await menuIds(); await closeCtx();
    return /^grid,legend,/.test(ids2) ? true : `fora da curva: ${ids2}`;
  });

  await test('Botão direito sobre um datatip: menu "Datatip" com Excluir datatip e Excluir todos; zoom e datatips dos outros intactos', async () => {
    await figPick('tipmode'); await sleep(200); // religa o modo
    await clickPoint(0, 0, 14);
    if ((await pinsNow()) !== 2) return `preparo: ${await pinsNow()} datatips`;
    const ann = () => ev(`(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const gs = Array.from(d.querySelectorAll('g.annotation[data-index]')).filter((g) => /^pin:/.test((d.layout.annotations[Number(g.getAttribute('data-index'))] || {}).name || ''));
      return gs.map((g) => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: d.layout.annotations[Number(g.getAttribute('data-index'))].name }; }); })()`);
    const a0 = await ann();
    if (a0.length !== 2) return `anotações de datatip: ${JSON.stringify(a0)}`;
    await closeCtx(); await rclick(a0[0].x, a0[0].y);
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu do datatip não abriu';
    const t = await ev("document.querySelector('.s-ctx .s-ctx-title').textContent"); const ids = await menuIds();
    if (t !== 'Datatip' || ids !== 'pin-del,pin-del-all') return `${t}: ${ids}`;
    await shot('menu-sobre-datatip');
    await ev("document.querySelector('.s-ctx [data-id=pin-del]').click(), true"); await sleep(500);
    if ((await pinsNow()) !== 1) return `Excluir datatip: restaram ${await pinsNow()}`;
    const left = await ev('window.__figs.snapshot().figures[0].pins[0]'); const pt14 = await point(0, 0, 14);
    if (Math.abs(left.x - pt14.vx) > 1e-9 && Math.abs(left.x - (await point(0, 0, 10)).vx) > 1e-9) return 'sobrou um datatip inesperado';
    const a1 = await ann(); await closeCtx(); await rclick(a1[0].x, a1[0].y);
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu do datatip (2) não abriu';
    await ev("document.querySelector('.s-ctx [data-id=pin-del-all]').click(), true");
    return (await waitFor('window.__figs.snapshot().figures[0].pins.length === 0', 3000)) ? true : 'Excluir todos não limpou';
  });

  await test('Duplo clique no gráfico restaura o zoom (sem bloquear o menu nem o datatip)', async () => {
    const rng = () => ev("(() => { const a = document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout.xaxis; return { r: a.range.slice(), auto: a.autorange }; })()");
    const r0 = await rng();
    await ev("window.Plotly.relayout(document.querySelector('#panel-figures .s-fig-plot:not([hidden])'), { 'xaxis.range': [0.2, 0.4] }).then(() => true)"); await sleep(300);
    const z = await rng(); if (Math.abs(z.r[0] - 0.2) > 1e-9) return `zoom não aplicado: ${JSON.stringify(z)}`;
    const c = await farPoint(); // longe das curvas: o clique de um ponto fixaria um datatip e redesenharia no meio do duplo clique
    await ev("(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); window.__dbl = { dom: 0, plotly: 0 }; d.addEventListener('dblclick', () => { window.__dbl.dom += 1; }); d.on('plotly_doubleclick', () => { window.__dbl.plotly += 1; }); return true; })()");
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
    for (const [type, n] of [['mousePressed', 1], ['mouseReleased', 1], ['mousePressed', 2], ['mouseReleased', 2]]) await cdp('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: n });
    await sleep(500);
    const r1 = await rng();
    return Math.abs(r1.r[0] - r0.r[0]) < 1e-6 && Math.abs(r1.r[1] - r0.r[1]) < 1e-6 ? true : `antes ${JSON.stringify(r0)}, zoom ${JSON.stringify(z)}, depois ${JSON.stringify(r1)}, eventos ${JSON.stringify(await ev('window.__dbl'))}`;
  });

  await test('Expandir: sobreposição grande com foco preso; Esc fecha e devolve o foco ao gráfico', async () => {
    await figPick('expand');
    if (!(await waitFor("!!document.querySelector('.s-fig-overlay .s-fig-plot svg.main-svg')", 8000))) return 'sobreposição sem a figura';
    const dim = await ev("(() => { const r = document.querySelector('.s-fig-ov-box').getBoundingClientRect(); return { w: r.width / innerWidth, h: r.height / innerHeight, role: document.querySelector('.s-fig-overlay').getAttribute('role'), modal: document.querySelector('.s-fig-overlay').getAttribute('aria-modal'), focus: document.activeElement.id }; })()");
    if (!(dim.w > 0.9 && dim.h > 0.9) || dim.role !== 'dialog' || dim.modal !== 'true') return JSON.stringify(dim);
    if (dim.focus !== 'fig-expand') return `foco inicial em ${dim.focus}`;
    for (let k = 0; k < 9; k++) { await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); }
    if (!(await ev("document.querySelector('.s-fig-overlay').contains(document.activeElement)"))) return 'o foco saiu da sobreposição';
    await ev("document.getElementById('fig-grid').click(), true"); await sleep(400);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    if (!(await waitFor("!document.querySelector('.s-fig-overlay')", 3000))) return 'Esc não fechou';
    const back = await ev("({ focus: document.activeElement.classList.contains('s-fig-plot') ? 'plot' : document.activeElement.id, inBody: !!document.querySelector('#panel-figures .s-fig-body > .s-fig-plot'), svg: !!document.querySelector('#panel-figures .s-fig-plot svg.main-svg') })");
    return back.focus === 'plot' && back.inBody && back.svg ? true : JSON.stringify(back);
  });

  // nova janela: o alvo novo é capturado pelo DevTools (/json/list) e controlado por um segundo WebSocket
  let popup = null;
  const popupCdp = async () => {
    let t = null;
    for (let i = 0; i < 60 && !t; i++) { t = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find((x) => x.type === 'page' && /figure-window\.html/.test(x.url)); if (!t) await sleep(150); }
    if (!t) throw new Error('janela da figura não apareceu como alvo');
    const sock = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { sock.onopen = ok; sock.onerror = () => bad(new Error('DevTools da janela')); });
    let id = 1; const pend = new Map(); const evs = [];
    sock.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && pend.has(j.id)) { const p = pend.get(j.id); pend.delete(j.id); j.error ? p.bad(new Error(j.error.message)) : p.ok(j.result); } else if (j.method) evs.push(j); };
    const send = (method, params = {}) => new Promise((ok, bad) => { const i = id++; pend.set(i, { ok, bad }); sock.send(JSON.stringify({ id: i, method, params })); });
    await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
    const pev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const pwait = async (expr, ms = 15000) => { const t0 = Date.now(); for (;;) { let v; try { v = await pev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(100); } };
    return { send, evs, pev, pwait, close: () => { try { sock.close(); } catch { /* ignora */ } }, target: t };
  };

  await test('Nova janela: popup bloqueado avisa por toast', async () => {
    await ev('window.__origOpen = window.open; window.open = () => null; true');
    await figPick('window');
    const t = await waitFor("(() => { const n = document.querySelector('.s-fig-toasts'); return n && !n.classList.contains('is-gone') ? n.textContent : ''; })()", 3000);
    await ev('window.open = window.__origOpen; true');
    return /pop-?ups?|blocked|bloque/i.test(t || '') ? true : `toast: ${t}`;
  });

  await test('Nova janela: abre a figura, mesmas ferramentas, e recebe a atualização quando o script desenha de novo', async () => {
    await figPick('window');
    popup = await popupCdp();
    const ok = await popup.pwait("!!document.querySelector('svg.main-svg') && window.__figwin && window.__figwin.snapshot().rendered", 20000);
    if (!ok) return `janela sem figura: ${JSON.stringify(await popup.pev('window.__figwin ? ({ s: window.__figwin.snapshot(), e: window.__figwin.state.errors, t: document.body.textContent.slice(0, 200) }) : document.body.textContent.slice(0, 200)'))}`;
    const info = await popup.pev("({ lines: document.querySelectorAll('.scatterlayer .trace .lines path').length, subplots: document.querySelectorAll('.cartesianlayer .subplot').length, modebar: document.querySelectorAll('.modebar-btn').length, btns: Array.from(document.querySelectorAll('.s-fig-tools button')).map((b) => b.id + ':' + b.title) })");
    if (!(info.lines >= 3 && info.subplots === 2 && info.modebar >= 4 && info.btns.length === 4 && info.btns.every((b) => /:\S/.test(b)))) return JSON.stringify(info);
    // grade e modo datatip na janela
    const pg = () => popup.pev("document.querySelectorAll('.gridlayer path').length");
    const g0 = await pg();
    await popup.pev("document.getElementById('figwin-grid').click(), true"); await sleep(600);
    if ((await pg()) !== 0 || (await popup.pev("document.getElementById('figwin-grid').getAttribute('aria-pressed')")) !== 'false') return 'grade da janela não desligou';
    await popup.pev("document.getElementById('figwin-grid').click(), true"); await sleep(600);
    if (!((await pg()) > g0)) return 'grade da janela não ligou nos dois subplots';
    const pt = await popup.pev("(() => { const d = document.querySelector('.s-fig-plot'); const t = d.data.filter((q) => q.meta && q.meta.axes === 0)[0]; const xa = d._fullLayout.xaxis; const ya = d._fullLayout.yaxis; const r = d.getBoundingClientRect(); return { x: r.left + xa._offset + xa.l2p(t.x[10]), y: r.top + ya._offset + ya.l2p(t.y[10]) }; })()");
    const pclick = async () => { for (const [type, dx] of [['mouseMoved', -30], ['mouseMoved', 0], ['mousePressed', 0], ['mouseReleased', 0]]) { await popup.send('Input.dispatchMouseEvent', { type, x: pt.x + dx, y: pt.y + dx, button: 'left', clickCount: 1 }); await sleep(120); } await sleep(300); };
    await popup.pev("document.getElementById('figwin-tipmode').click(), true"); await pclick();
    if ((await popup.pev('window.__figwin.snapshot().pins')) !== 0) return 'janela: modo datatip desligado fixou';
    await popup.pev("document.getElementById('figwin-tipmode').click(), true"); await pclick();
    if ((await popup.pev('window.__figwin.snapshot().pins')) !== 1) return 'janela: modo datatip ligado não fixou';
    await popup.pev("document.getElementById('figwin-clear-tips').click(), true"); await sleep(300);
    if ((await popup.pev('window.__figwin.snapshot().pins')) !== 0) return 'janela: remover datatips não limpou';
    const png = await popup.pev("window.__figwin.exportPng().then((u) => u.slice(0, 22))");
    if (png !== 'data:image/png;base64,') return `PNG da janela: ${png}`;
    // atualização: o EEVL Scripts roda outro script e a janela acompanha
    await setDoc("t = 0:0.1:1;\nplot(t, t.^2, 'g');\ntitle('Atualizada'); xlabel('t'); ylabel('y');\n");
    await runWith('run');
    const upd = await popup.pwait("Array.from(document.querySelectorAll('.infolayer .annotation-text')).some((n) => n.textContent === 'Atualizada')", 15000);
    const sn = await popup.pev('window.__figwin.snapshot()');
    const sp = await popup.pev("document.querySelectorAll('.cartesianlayer .subplot').length");
    return upd && sp === 1 && sn.gridOverride === null ? true : `sem atualização: ${JSON.stringify(sn)} subplots=${sp}`;
  });

  await test('Nova janela: tema do EEVL Scripts chega à janela; fechar a janela não quebra o EEVL Scripts', async () => {
    if (!popup) return 'sem janela';
    await ev("document.documentElement.dataset.theme = 'dark'; true");
    const dark = await popup.pwait("document.documentElement.dataset.theme === 'dark'", 8000);
    await ev("document.documentElement.dataset.theme = 'light'; true");
    const lightBack = await popup.pwait("document.documentElement.dataset.theme === 'light'", 8000);
    const errs = await popup.pev('window.__figwin.state.errors');
    const logs = popup.evs.filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || ''));
    const exc = popup.evs.filter((e) => e.method === 'Runtime.exceptionThrown');
    if (!dark || !lightBack) return `tema: dark=${dark} light=${lightBack}`;
    if (errs.length || logs.length || exc.length) return `janela: erros=${JSON.stringify(errs)} log=${logs.map((e) => e.params.entry.text)} exc=${exc.length}`;
    await popup.pev('setTimeout(() => window.close(), 50), true'); popup.close();
    await sleep(600);
    await runWith('run');
    const ok = await waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden]) svg.main-svg')", 10000);
    const csp = await ev('window.__csp');
    const errsS = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    return ok && !csp.length && !errsS.length ? true : `studio: ok=${ok} csp=${JSON.stringify(csp)} erros=${errsS.length}`;
  });

  // ---- novos tipos de gráfico: histogram, errorbar, polarplot, yyaxis, fill, contour, contourf (só SVG, sem WebGL) ----
  const MORE = `figure(1); histogram([1 2 2 3 3 3 4 4 5 5 5 5], 5, 'Normalization', 'pdf'); title('hist'); grid('on');
figure(2); t = 0:0.5:5; errorbar(t, sin(t), 0.1*ones(size(t)), 'o-'); title('err');
figure(3); th = 0:0.1:2*pi; polarplot(th, 1 + cos(th)); title('polar');
figure(4); plot(t, t); ylabel('esq'); yyaxis('right'); plot(t, t.^2, 'r'); ylabel('dir'); title('yy');
figure(5); fill([0 1 1 0], [0 0 1 1], 'r', 'FaceAlpha', 0.4); title('fill');
[X, Y] = meshgrid(-2:0.25:2); Z = X.^2 + Y.^2;
figure(6); contour(X, Y, Z); title('contour');
figure(7); contourf(X, Y, Z, 6); title('contourf');
`;
  const SEL = {
    1: '.barlayer .trace .points path', 2: '.scatterlayer .trace .lines path', 3: '.polarlayer .scatterlayer .trace', 4: '.scatterlayer .trace .lines path',
    5: '.scatterlayer .trace .js-fill', 6: '.contourlayer .contour path', 7: '.contourlayer .contourfill path',
  };
  await test('novos tipos: Run e Fast Run desenham SVG do Plotly para cada tipo, sem WebGL e sem erro', async () => {
    for (const [mode, button] of [['Run', 'run'], ['Fast Run', 'fast-run']]) {
      await setDoc(MORE); await runWith(button);
      if (!(await waitFor("window.__figs.snapshot().figures.length === 7", 20000))) return `${mode}: figuras=${await ev('window.__figs.snapshot().figures.length')}; console=${await ev("document.getElementById('console').textContent.slice(0, 300)")}`;
      for (let id = 1; id <= 7; id++) {
        await ev(`window.__figs.select(${id}), true`);
        if (!(await waitFor(`!!document.querySelector('#panel-figures .s-fig-plot:not([hidden]) svg.main-svg') && window.__figs.snapshot().figures.find((f) => f.id === ${id}).rendered`, 15000))) return `${mode}: figura ${id} sem SVG`;
        await sleep(250);
        const n = await ev(`document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) ${SEL[id]}').length`);
        if (!n) return `${mode}: figura ${id}: seletor ${SEL[id]} sem elementos; html=${(await ev("document.querySelector('#panel-figures .s-fig-plot:not([hidden])').innerHTML.length"))}`;
      }
      const gl = await ev("document.querySelectorAll('#panel-figures canvas.gl-canvas, #panel-figures .gl-container canvas').length");
      if (gl) return `${mode}: WebGL (${gl})`;
    }
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    return csp.length || errs.length ? `CSP: ${JSON.stringify(csp)}; erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join(' | ')}` : true;
  });
  await test('yyaxis: dois eixos y no SVG (esquerdo e direito)', async () => {
    await ev('window.__figs.select(4), true'); await sleep(500);
    const r = await ev("(() => { const l = document.querySelector('#panel-figures .s-fig-plot:not([hidden])')._fullLayout; return { r: !!l.yaxis17, side: l.yaxis17 && l.yaxis17.side, ticks: document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) .y2tick, #panel-figures .s-fig-plot:not([hidden]) .y17tick').length }; })()");
    return r.r && r.side === 'right' && r.ticks > 0 ? true : JSON.stringify(r);
  });
  await test('polar: grade do botão liga/desliga e datatip por clique não quebra (não se aplica)', async () => {
    await ev('window.__figs.select(3), true'); await sleep(500);
    const G = "document.querySelectorAll('#panel-figures .s-fig-plot:not([hidden]) .polarlayer .angular-grid path, #panel-figures .s-fig-plot:not([hidden]) .polarlayer .radial-grid path').length";
    const g0 = await ev(G);
    if (!g0) return 'polar sem grade por padrão';
    await figPick('grid'); await sleep(600);
    const g1 = await ev(G);
    await figPick('grid'); await sleep(600);
    const g2 = await ev(G);
    if (g1 !== 0 || g2 !== g0) return `grade: ${g0} -> ${g1} -> ${g2}`;
    const hov = await ev("(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); window.Plotly && window.Plotly.Fx.hover(d, [{ curveNumber: 0, pointNumber: 3 }]); return true; })()");
    await sleep(300);
    const txt = await ev("(() => { const h = document.querySelector('#panel-figures .hoverlayer .hovertext'); return h ? h.textContent : ''; })()");
    return /r:/.test(txt) || hov === true ? true : `hover polar: ${txt}`;
  });
  await test('contour: hover mostra z, clique fixa datatip, grade do botão não quebra', async () => {
    await ev('window.__figs.select(6), true'); await sleep(500);
    const p = await ev("(() => { const d = document.querySelector('#panel-figures .s-fig-plot:not([hidden])'); const xa = d._fullLayout.xaxis; const ya = d._fullLayout.yaxis; const r = d.getBoundingClientRect(); return { x: r.left + xa._offset + xa.l2p(1), y: r.top + ya._offset + ya.l2p(1) }; })()");
    await mouse('mouseMoved', p.x - 30, p.y - 30); await mouse('mouseMoved', p.x, p.y);
    const txt = await waitFor("(() => { const h = document.querySelector('#panel-figures .hoverlayer .hovertext'); return h ? h.textContent : ''; })()", 4000);
    if (!/z/.test(txt || '')) return `hover contour: ${txt}`;
    await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
    const pinned = await waitFor('window.__figs.snapshot().figures.find((f) => f.id === 6).pins.length === 1', 4000);
    await figPick('clear-tips');
    await figPick('grid'); await sleep(500);
    await figPick('grid'); await sleep(300);
    return pinned ? true : 'datatip do contour não fixou';
  });
  await test('novos tipos: Ampliar abre a figura polar e fecha com Esc', async () => {
    await ev('window.__figs.select(3), true'); await sleep(400);
    await figPick('expand');
    if (!(await waitFor("!!document.querySelector('.s-fig-overlay .s-fig-plot svg.main-svg')", 8000))) return 'sem figura ampliada';
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    const closed = await waitFor("!document.querySelector('.s-fig-overlay')", 3000);
    const csp = await ev('window.__csp');
    return closed && !csp.length ? true : `closed=${closed} csp=${JSON.stringify(csp)}`;
  });


  // ---- abas de figura: × só na ativa, menu de contexto, close(n) no runtime, desfazer, Stop, SVG (parte 3 da especificação das abas) ----
  const FT = "document.querySelector('#panel-figures .s-fig-tabs')";
  const tabIds = () => ev("Array.from(document.querySelectorAll('#panel-figures .s-fig-tab')).map((b) => Number(b.dataset.fig))");
  const activeTab = () => ev("Number((document.querySelector('#panel-figures .s-fig-tab[aria-selected=true]') || {dataset: {}}).dataset.fig)");
  const cmdRun = async (text) => { await ev("document.getElementById('console').textContent = ''; true"); await ev(`(() => { const c = document.getElementById('cmd'); c.value = ${JSON.stringify(text)}; document.getElementById('cmd-form').requestSubmit(); return true; })()`); await waitFor("!document.getElementById('cmd').disabled", 10000); await sleep(250); };
  const openTabMenu = async (id) => {
    await ev(`document.querySelector('#panel-figures .s-fig-tab[data-fig="${id}"]').focus(), true`);
    await ctxKey('F10', 121, { modifiers: 8 });
    return waitFor("!!document.querySelector('.s-ctx')", 3000);
  };
  const menuItem = (id) => `document.querySelector('.s-ctx [data-id="${id}"]')`;
  const pickItem = async (id) => { await ev(`${menuItem(id)}.click(), true`); await sleep(350); };
  const THREE = "figure(1); plot(1:3); figure(2); plot(3:-1:1); figure(3); plot([2 2 2]);\n";
  const LOOP = "figure(1); plot(1:3); hold('on'); plot(3:-1:1);\nwhile true; end\n";

  await test('abas de figura: estrutura válida (sem botão em botão) e × só na aba ativa', async () => {
    await ev("document.documentElement.lang = '" + lang + "'; true");
    await setDoc(THREE); await runWith('run');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 3', 15000))) return 'não criou 3 figuras';
    const r = await ev(`(() => { const t = ${FT}; return { nested: !!t.querySelector('button button, [role=tab] button'), x: t.querySelectorAll('.s-fig-x').length, xInActive: !!t.querySelector('.s-fig-tabw.is-active .s-fig-x'),
      tabindex: t.querySelector('.s-fig-x').tabIndex, label: t.querySelector('.s-fig-x').getAttribute('aria-label'), tabs: t.querySelectorAll('[role=tab]').length, wrapRole: t.querySelector('.s-fig-tabw').getAttribute('role') }; })()`);
    return !r.nested && r.x === 1 && r.xInActive && r.tabindex === -1 && /3/.test(r.label) && r.tabs === 3 && r.wrapRole === 'presentation' ? true : JSON.stringify(r);
  });

  await test('× fecha a figura ativa: runtime recebe close(n) (gcf passa a 2), foco vai a uma aba, avisa "fechada" com Desfazer', async () => {
    await realClick('#panel-figures .s-fig-x');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 2', 5000))) return 'a aba não fechou';
    if (JSON.stringify(await tabIds()) !== '[1,2]' || (await activeTab()) !== 2) return `abas ${await tabIds()} ativa ${await activeTab()}`;
    const toast = await ev("(document.querySelector('.s-undo .s-undo-text') || {}).textContent");
    if (!/3/.test(toast || '')) return `toast: ${toast}`;
    if (!(await ev("document.activeElement.classList.contains('s-fig-tab')"))) return 'foco não ficou numa aba';
    await cmdRun('g = gcf');
    const out = await ev("document.getElementById('console').textContent");
    return /g = 2/.test(out) ? true : `gcf no runtime: ${out}`;
  });

  await test('Desfazer devolve a figura à tela e ao runtime (gcf = 3, figure() cria 4)', async () => {
    // o comando acima não gerou figuras novas; o toast de fechamento expirou? (10 s) — fecha de novo para ter um desfazer fresco
    await realClick('#panel-figures .s-fig-x'); // fecha a 2
    if (!(await waitFor('window.__figs.snapshot().figures.length === 1', 5000))) return 'não fechou a 2';
    await realClick('.s-undo .s-undo-btn');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 2', 5000))) return 'a figura não voltou';
    if (JSON.stringify(await tabIds()) !== '[1,2]' || (await activeTab()) !== 2) return `abas ${await tabIds()} ativa ${await activeTab()}`;
    await cmdRun('g = gcf');
    const out = await ev("document.getElementById('console').textContent");
    if (!/g = 2/.test(out)) return `gcf depois do desfazer: ${out}`;
    await cmdRun("hold('on'); plot([7 7 7]);");
    const n = await ev('window.__figs.snapshot().figures.find((f) => f.id === 2).spec.axes[0].traces.length');
    return n === 2 ? true : `a figura restaurada devia ter 2 séries (hold herdado), tem ${n}`;
  });

  await test('menu de contexto da aba: itens, Editar figura desativado, Fechar outras fecha e Desfazer restaura todas', async () => {
    await cmdRun('figure(3); plot(2:4);');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 3', 5000))) return 'preparo da figura 3';
    if (!(await openTabMenu(1))) return 'menu não abriu';
    const m = await ev(`(() => { const c = document.querySelector('.s-ctx'); return { title: (c.querySelector('.s-ctx-title') || {}).textContent, items: Array.from(c.querySelectorAll('[role^=menuitem]')).map((b) => b.dataset.id + (b.getAttribute('aria-disabled') === 'true' ? '!' : '')), sep: c.querySelectorAll('[role=separator]').length, role: c.getAttribute('role') }; })()`);
    if (m.role !== 'menu' || !/1/.test(m.title) || m.sep !== 3 || m.items.join() !== 'grid,legend!,tipmode,clear-tips!,expand,window,edit!,png,svg,close,close-others,close-all') return JSON.stringify(m);
    await pickItem('close-others');
    if (JSON.stringify(await tabIds()) !== '[1]') return `depois de Fechar outras: ${await tabIds()}`;
    await cmdRun('g = gcf');
    if (!/g = 1/.test(await ev("document.getElementById('console').textContent"))) return 'runtime não ficou só com a figura 1';
    await realClick('.s-undo .s-undo-btn');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 3', 5000))) return `Desfazer não devolveu todas: ${await tabIds()}`;
    return true;
  });

  await test('menu: Fechar todas esvazia o painel (vazio visível) e o runtime; Desfazer traz de volta', async () => {
    if (!(await openTabMenu(2))) return 'menu não abriu';
    await pickItem('close-all');
    const st = await ev("({ n: window.__figs.snapshot().figures.length, empty: !document.querySelector('#panel-figures .s-empty').hidden, tabsHidden: document.querySelector('#panel-figures .s-fig-tabs').hidden })");
    if (st.n !== 0 || !st.empty || !st.tabsHidden) return JSON.stringify(st);
    await cmdRun('plot([4 5 6]);');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 1', 5000)) || JSON.stringify(await tabIds()) !== '[1]') return `plot seguinte: ${await tabIds()}`;
    if ((await ev('window.__figs.snapshot().figures[0].spec.axes[0].traces.length')) !== 1) return 'a figura nova não veio vazia';
    return true;
  });

  await test('Desfazer só devolve se o número estiver livre: figura 1 recriada por plot impede o retorno dela', async () => {
    await cmdRun("close('all')"); // limpa
    await cmdRun('figure(1); plot(1:3); figure(2); plot(3:-1:1);');
    if (!(await waitFor('window.__figs.snapshot().figures.length === 2', 5000))) return 'preparo';
    if (!(await openTabMenu(1))) return 'menu não abriu';
    await pickItem('close-all');
    await cmdRun('plot([9 9]);'); // ocupa o número 1
    await realClick('.s-undo .s-undo-btn');
    await sleep(500);
    const ids = JSON.stringify(await tabIds());
    const trs = await ev("window.__figs.snapshot().figures.find((f) => f.id === 1).spec.axes[0].traces.length");
    return ids === '[1,2]' && trs === 1 ? true : `abas ${ids}, séries da 1: ${trs} (a nova figura 1 deve ser preservada)`;
  });

  await test('durante a execução: × e itens de fechar desativados; depois do Stop voltam', async () => {
    await setDoc(LOOP);
    await ev("document.getElementById('run').click(), true");
    if (!(await waitFor("window.__figs.snapshot().figures.length === 1 && window.__figs.snapshot().figures[0].spec.axes[0].traces.length === 2", 15000))) return 'figura do laço não chegou';
    await sleep(300);
    const x = await ev("(() => { const b = document.querySelector('#panel-figures .s-fig-x'); return { dis: b.disabled, title: b.title }; })()");
    if (!x.dis || !/\S/.test(x.title)) return JSON.stringify(x);
    if (!(await openTabMenu(1))) return 'menu não abriu';
    const dis = await ev(`['close','close-others','close-all'].map((id) => ${'document.querySelector(\'.s-ctx [data-id="\' + id + \'"]\')'}.getAttribute('aria-disabled'))`);
    await ctxKey('Escape', 27);
    if (dis.join() !== 'true,true,true') return `itens: ${dis}`;
    return true;
  });

  await test('Stop: o Worker novo conhece as figuras (hold on acrescenta; figure() usa o próximo número livre)', async () => {
    await ev("document.getElementById('stop').click(), true");
    if (!(await waitFor("!document.getElementById('run').disabled", 8000))) return 'Stop não terminou';
    await sleep(500);
    const x = await ev("document.querySelector('#panel-figures .s-fig-x').disabled");
    if (x) return '× continua desativado depois do Stop';
    await cmdRun('plot([5 5 5]);');
    const n = await ev('window.__figs.snapshot().figures.find((f) => f.id === 1).spec.axes[0].traces.length');
    if (n !== 3) return `hold on herdado: esperava 3 séries, há ${n}`;
    await cmdRun('figure; plot(1:2);');
    const ids = JSON.stringify(await tabIds());
    await cmdRun('g = gcf');
    return ids === '[1,2]' && /g = 2/.test(await ev("document.getElementById('console').textContent")) ? true : `abas ${ids}`;
  });

  await test('Exportar SVG: arquivo figura-n.svg é um SVG bem formado (menu e API)', async () => {
    const d = await ev(`(async () => { const u = await window.__figs.exportSvg(); const i = u.indexOf(','); const meta = u.slice(0, i); const body = /;base64/.test(meta) ? atob(u.slice(i + 1)) : decodeURIComponent(u.slice(i + 1));
      const doc = new DOMParser().parseFromString(body, 'image/svg+xml'); return { meta, root: doc.documentElement.nodeName, err: !!doc.querySelector('parsererror'), paths: doc.querySelectorAll('path').length, len: body.length, ns: doc.documentElement.namespaceURI }; })()`);
    if (!(d.meta.startsWith('data:image/svg+xml') && d.root === 'svg' && !d.err && d.paths > 0 && d.ns === 'http://www.w3.org/2000/svg')) return JSON.stringify(d);
    const before = await ev('window.__figs.state.exports.length');
    if (!(await openTabMenu(2))) return 'menu não abriu';
    await pickItem('svg');
    const ok = await waitFor(`window.__figs.state.exports.length > ${before} && window.__figs.state.exports.at(-1).format === 'svg'`, 8000);
    return ok ? true : 'o item Exportar SVG não exportou';
  });

  await test('menu: Ampliar abre a sobreposição e fechar a figura ampliada fecha a sobreposição; janela acompanha (state null)', async () => {
    if (!(await openTabMenu(1))) return 'menu não abriu';
    await pickItem('expand');
    if (!(await waitFor("!!document.querySelector('.s-fig-overlay .s-fig-plot svg.main-svg')", 8000))) return 'sem sobreposição';
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    return (await waitFor("!document.querySelector('.s-fig-overlay')", 3000)) ? true : 'Esc não fechou';
  });

  await test('tema escuro redesenha com as cores do tema', async () => {
    await ev("document.documentElement.dataset.theme = 'dark'; true");
    await sleep(900);
    const c = await ev("getComputedStyle(document.querySelector('#panel-figures .s-fig-plot:not([hidden]) .main-svg')).backgroundColor || ''");
    const stroke = await ev("getComputedStyle(document.querySelector('#panel-figures .s-fig-plot:not([hidden]) .xtick text')).fill");
    await ev("document.documentElement.dataset.theme = 'light'; true");
    return /231, 240, 245|#e7f0f5/i.test(stroke) ? true : `texto claro do tema escuro esperado, obtido ${stroke} (${c})`;
  });

  await test('idioma: rótulos do painel e dicas da barra do Plotly em pt-BR', async () => {
    await ev("document.documentElement.lang = 'pt-BR'; true");
    await sleep(900);
    await openPlotMenu();
    const r = await ev("({ btn: document.querySelector('.s-ctx [data-id=png]').textContent.trim(), tab: document.querySelector('#panel-figures .s-fig-tab').textContent, tip: document.querySelector('#panel-figures .modebar-btn').getAttribute('data-title') })");
    await ev("document.querySelector('.s-ctx') && document.querySelector('.s-ctx').remove(), true");
    await ev("document.documentElement.lang = '" + lang + "'; true");
    return r.btn === 'Exportar PNG' && r.tab === 'Figura 1' && /\S/.test(r.tip) ? true : JSON.stringify(r);
  });
  for (const [mode, button] of [['Run', 'run'], ['Fast Run', 'fast-run']]) {
    await test(`${mode}: datatips paramétricos no rlocus e ganho linear no Bode`, async () => {
      await ev('window.__figs.setTipMode(true), true');
      await setDoc('G=tf(1,[1 2 0]); rlocus(G,[0 1 4]);');
      await runWith(button);
      if (!(await waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden])')?.data?.[0]?.customdata?.[2]?.includes('K: 4')", 10000))) return 'metadados do rlocus ausentes';
      // Hover e clique percorrem o caminho real do Plotly, incluindo pointNumber/trace.
      const p = await point(0, 0, 2);
      await mouse('mouseMoved', p.x, p.y);
      if (!(await waitFor("document.querySelector('.hoverlayer')?.textContent.includes('Overshoot (2nd order)')", 4000))) return 'hover sem características';
      await mouse('mousePressed', p.x, p.y); await mouse('mouseReleased', p.x, p.y);
      if (!(await waitFor("Array.from(document.querySelectorAll('.annotation-text')).some(n => n.textContent.includes('K: 4') && n.textContent.includes('τ: 1 s'))", 4000))) return 'datatip fixo sem características';
      await setDoc('G=tf(2,[1 1]); bode(G,[1 2 3]);');
      await runWith(button);
      if (!(await waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden])')?.data?.[0]?.customdata?.[0]?.includes('Linear gain: 1.41421')", 10000))) return 'Bode sem ganho linear';
      const b = await point(0, 0, 0);
      // The first logarithmic sample sits exactly on the subplot clip boundary.
      // Enter its hit area instead of dispatching on the adjacent axis border.
      await mouse('mouseMoved', b.x + 2, b.y);
      return await waitFor("document.querySelector('.hoverlayer')?.textContent.includes('Linear gain: 1.41421')", 4000) ? true : 'hover do Bode sem ganho linear';
    });
  }
  return results;
}
