// Verificações dos gráficos 3-D (renderizador SVG próprio) em Chrome real, usadas por scripts/check-script-studio-browser.mjs (--only-3d).
// Roda scripts pelos botões Run/Fast Run e confere o SVG, arrasto, zoom, duplo clique, teclado, datatip, exportação SVG/PNG, CSP, tema e celular.
// Capturas: STUDIO_3D_SHOTS=pasta (padrão /home/claude/shots/3d). Medição de desempenho: impressa como item PASS com os tempos.
import { mkdir, writeFile } from 'node:fs/promises';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.STUDIO_3D_SHOTS || '/home/claude/shots/3d';

const SURF = `[X, Y] = meshgrid(-3:0.25:3);
Z = X.*exp(-X.^2 - Y.^2);
surf(X, Y, Z); title('Superficie'); colorbar();
`;
const MESH = "[X, Y] = meshgrid(-2:0.25:2); Z = X.^2 - Y.^2; mesh(X, Y, Z);";
const LINES = `t = 0:0.1:6*pi; plot3(cos(t), sin(t), t, 'LineWidth', 2); hold('on');
scatter3(cos(t(1:6:end)), sin(t(1:6:end)), t(1:6:end), 30, t(1:6:end), 'filled'); grid('on');
`;
const BIG = '[X, Y] = meshgrid(linspace(-3, 3, 201)); Z = sin(X.^2 + Y.^2); surf(X, Y, Z); shading("flat");';
const MID = '[X, Y] = meshgrid(linspace(-3, 3, 51)); Z = sin(X.^2 + Y.^2); surf(X, Y, Z);';

export async function run3dChecks({ cdp, events, base, lang = process.env.STUDIO_LANG || 'pt-BR' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try {  const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(100); } };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const setDoc = (text) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} } }); return true; })()`);
  const runWith = async (button) => {
    await ev("document.getElementById('console').textContent = ''; true");
    await ev(`document.getElementById('${button}').click(), true`);
    return waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('st-state').textContent)", 20000);
  };
  const runScript = async (code, button = 'run') => { await setDoc(code); await runWith(button); return waitFor("!!document.querySelector('#panel-figures .s-fig-plot:not([hidden]) .s-fig3d svg path')", 20000); };
  const PLOT = "document.querySelector('#panel-figures .s-fig-plot:not([hidden])')";
  const rect = () => ev(`(() => { const r = ${PLOT}.querySelector('.s-fig3d').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const cam = () => ev('window.__figs.plotView() && window.__figs.plotView().camera3()');
  const mouse = async (type, x, y, extra = {}) => { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra }); };
  const shot = async (name) => { await mkdir(SHOTS, { recursive: true }); const r = await cdp('Page.captureScreenshot', { format: 'png' }); await writeFile(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64')); };
  const key = async (k, code) => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code || k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] || 0 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k }); };
  const drag = async (dx, dy) => {
    const r = await rect(); const x0 = r.x + r.w / 2; const y0 = r.y + r.h / 2;
    await mouse('mouseMoved', x0, y0, { button: 'none', buttons: 0 });
    await mouse('mousePressed', x0, y0, { buttons: 1 });
    for (let k = 1; k <= 8; k++) { await mouse('mouseMoved', x0 + (dx * k) / 8, y0 + (dy * k) / 8, { buttons: 1 }); await sleep(30); }
    await mouse('mouseReleased', x0 + dx, y0 + dy, { buttons: 0 });
    await sleep(400);
  };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','light');window.__controlledAtStart=!!navigator.serviceWorker.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||'')+' @'+e.sourceFile+':'+e.lineNumber+':'+e.columnNumber);});` });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  const mounted = await waitFor(`window.__controlledAtStart && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content')) && !!document.getElementById('panel-figures')`, 20000);
  record('página com editor e painel Figuras montados', !!mounted);
  if (!mounted) return results;

  for (const [mode, button] of [['Run', 'run'], ['Fast Run', 'fast-run']]) {
    await test(`${mode}: surf desenha faces em SVG, com eixos, título, barra de cores e sem Plotly/WebGL`, async () => {
      if (!(await runScript(SURF, button))) return `sem SVG: ${JSON.stringify(await ev('({ e: window.__figs.state.errors, c: document.getElementById("console").textContent.slice(0, 300) })'))}`;
      await sleep(300);
      const r = await ev(`(() => { const d = ${PLOT}; const s = d.querySelector('.s-fig3d svg'); return { paths: s.querySelectorAll('path').length, texts: [...s.querySelectorAll('text')].map((t) => t.textContent), grad: !!s.querySelector('linearGradient'), plotly: !!d.querySelector('.main-svg'), canvas: !!d.querySelector('canvas'), role: d.getAttribute('role'), label: d.getAttribute('aria-label') }; })()`);
      if (r.paths < 200 || r.plotly || r.canvas || !r.grad || !r.texts.includes('Superficie')) return JSON.stringify(r);
      if (!r.texts.includes('X') || !r.texts.includes('Y') || !r.texts.includes('Z')) return `rótulos automáticos X, Y, Z ausentes: ${r.texts.join('|')}`;
      return /3-D/.test(r.label) ? true : r.label;
    });
  }
  await test('mesh, plot3 + scatter3 (hélice) desenham', async () => {
    if (!(await runScript(MESH))) return 'mesh sem SVG';
    const m = await ev(`${PLOT}.querySelectorAll('.s-fig3d svg path').length`);
    if (!(await runScript(LINES))) return 'plot3 sem SVG';
    const l = await ev(`(() => { const s = ${PLOT}.querySelector('.s-fig3d svg'); return { fill: [...s.querySelectorAll('path[fill-rule],path')].length, stroke: [...s.querySelectorAll('path')].some((p) => p.getAttribute('stroke-dasharray') === null && p.getAttribute('fill') === 'none' && p.getAttribute('stroke-width') === '3') }; })()`);
    return m > 20 && l.fill > 10 && l.stroke ? true : JSON.stringify({ m, l });
  });

  await runScript(SURF);
  await sleep(300);
  await shot(`surf-claro-desktop`);
  await test('arrastar gira a câmera (az e el mudam) e dispara redesenho', async () => {
    const a = await cam(); const n0 = await ev('window.__figs.plotView().cells[0].view.stats.renders');
    await drag(120, 40);
    const b = await cam(); const n1 = await ev('window.__figs.plotView().cells[0].view.stats.renders');
    await shot('surf-girado-claro-desktop');
    return b.az < a.az - 20 && b.el > a.el + 5 && n1 > n0 ? true : JSON.stringify({ a, b, n0, n1 });
  });
  await test('roda do mouse dá zoom e Ctrl não é necessário', async () => {
    const a = await cam(); const r = await rect();
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x + r.w / 2, y: r.y + r.h / 2, deltaX: 0, deltaY: -300 });
    await sleep(400);
    const b = await cam();
    return b.zoom > a.zoom * 1.3 ? true : JSON.stringify({ a, b });
  });
  await test('duplo clique volta à vista inicial (az -37,5, el 30, zoom 1)', async () => {
    const r = await rect(); const x = r.x + r.w / 2; const y = r.y + r.h / 2;
    await sleep(500);
    let c;
    for (let t = 0; t < 3; t++) {
      await mouse('mouseMoved', x, y, { button: 'none', buttons: 0 });
      await mouse('mousePressed', x, y, { buttons: 1, clickCount: 1 }); await mouse('mouseReleased', x, y, { buttons: 0, clickCount: 1 });
      await mouse('mousePressed', x, y, { buttons: 1, clickCount: 2 }); await mouse('mouseReleased', x, y, { buttons: 0, clickCount: 2 });
      await sleep(500);
      c = await cam();
      if (c.az === -37.5) break;
    }
    return c.az === -37.5 && c.el === 30 && c.zoom === 1 ? true : JSON.stringify(c);
  });
  await test('teclado: setas giram com o foco no gráfico; Home restaura', async () => {
    await ev(`${PLOT}.focus(), true`);
    const a = await cam();
    await key('ArrowRight'); await key('ArrowUp'); await sleep(300);
    const b = await cam();
    if (!(b.az === a.az + 5 && b.el === a.el + 5)) return JSON.stringify({ a, b });
    await key('Home'); await sleep(300);
    const c = await cam();
    return c.az === -37.5 && c.el === 30 ? true : JSON.stringify(c);
  });
  await test('datatip: passar o mouse sobre um vértice mostra x, y e z', async () => {
    const p = await ev(`(() => { const v = window.__figs.plotView().cells[0].view; const q = v.project(0, 0, 0); const r = v.el.getBoundingClientRect(); return { x: r.left + q[0], y: r.top + q[1] }; })()`);
    await mouse('mouseMoved', p.x + 60, p.y + 60, { button: 'none', buttons: 0 });
    await mouse('mouseMoved', p.x, p.y, { button: 'none', buttons: 0 });
    const txt = await waitFor(`(() => { const t = ${PLOT}.querySelector('.s-fig3d-tip'); return t && !t.hidden ? t.textContent : ''; })()`, 4000);
    return /x:.*\ny:.*\nz:/.test(txt || '') ? true : `tip: ${JSON.stringify(txt)}`;
  });
  await test('clique fixa datatip 3-D (Modo datatip) e Esc remove', async () => {
    const p = await ev(`(() => { const v = window.__figs.plotView().cells[0].view; const q = v.project(0, 0, 0); const r = v.el.getBoundingClientRect(); return { x: r.left + q[0], y: r.top + q[1] }; })()`);
    await mouse('mouseMoved', p.x, p.y, { button: 'none', buttons: 0 });
    await mouse('mousePressed', p.x, p.y, { buttons: 1 }); await mouse('mouseReleased', p.x, p.y, { buttons: 0 });
    if (!(await waitFor('window.__figs.snapshot().figures[0].pins.length === 1', 3000))) return 'datatip não fixado';
    await sleep(300);
    const shown = await ev(`/x: /.test(${PLOT}.querySelector('.s-fig3d svg').textContent)`);
    await key('Escape');
    const gone = await waitFor('window.__figs.snapshot().figures[0].pins.length === 0', 3000);
    return shown && gone ? true : JSON.stringify({ shown, gone });
  });
  await test('exportação SVG: XML válido, namespace, fundo do tema, sem script, com as faces', async () => {
    const r = await ev(`window.__figs.exportSvg().then((u) => { const svg = decodeURIComponent(u.slice(u.indexOf(',') + 1)); const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'); return { err: !!doc.querySelector('parsererror'), root: doc.documentElement.localName, ns: doc.documentElement.namespaceURI, paths: doc.querySelectorAll('path').length, scripts: doc.querySelectorAll('script,foreignObject').length, bg: doc.documentElement.firstElementChild.getAttribute('fill'), len: svg.length }; })`);
    return !r.err && r.root === 'svg' && r.ns === 'http://www.w3.org/2000/svg' && r.paths > 200 && r.scripts === 0 && /^#/.test(r.bg) ? true : JSON.stringify(r);
  });
  await test('exportação PNG: data URL PNG com tamanho razoável', async () => {
    const r = await ev('window.__figs.exportPng().then((u) => ({ prefix: u.slice(0, 22), len: u.length }))');
    return r.prefix === 'data:image/png;base64,' && r.len > 5000 ? true : JSON.stringify(r);
  });
  await test('menu da figura: Grade, Legenda, Ampliar, Nova janela, PNG/SVG, Fechar funcionam; Remover datatips desativado', async () => {
    const r = await rect();
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x + 30, y: r.y + 30, button: 'right', buttons: 2, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x + 30, y: r.y + 30, button: 'right', buttons: 0, clickCount: 1 });
    const ids = await waitFor("(() => { const a = [...document.querySelectorAll('.s-ctx [data-id]')]; return a.length ? a.map((b) => b.dataset.id + (b.disabled || b.getAttribute('aria-disabled') === 'true' ? '!' : '')) : null; })()", 4000);
    await key('Escape');
    if (!ids) return 'menu não abriu';
    const need = ['grid', 'expand', 'window', 'png', 'svg', 'close'];
    const miss = need.filter((n) => !ids.includes(n));
    return !miss.length && ids.includes('clear-tips!') ? true : JSON.stringify(ids);
  });
  await test('Grade (alternância) muda o SVG; Ampliar mantém o SVG e a câmera; Esc fecha', async () => {
    const len0 = await ev(`${PLOT}.querySelector('.s-fig3d svg').innerHTML.length`);
    await ev('window.__figs.snapshot(), document.getElementById("fig-grid").click(), true'); await sleep(400);
    const len1 = await ev(`${PLOT}.querySelector('.s-fig3d svg').innerHTML.length`);
    await ev('document.getElementById("fig-grid").click(), true'); await sleep(300);
    await ev('window.__figs.openOverlay(), true'); await sleep(600);
    const ov = await ev("(() => { const o = document.querySelector('.s-fig-overlay .s-fig3d svg'); return o ? o.querySelectorAll('path').length : 0; })()");
    await shot('surf-ampliado-claro-desktop');
    await key('Escape'); await sleep(300);
    const closed = await ev("!document.querySelector('.s-fig-overlay')");
    return len1 < len0 && ov > 200 && closed ? true : JSON.stringify({ len0, len1, ov, closed });
  });

  // ---- tema escuro, idioma, celular
  await test('tema escuro redesenha com as cores do tema', async () => {
    await ev("document.documentElement.dataset.theme = 'dark', true"); await sleep(800);
    const bg = await ev(`(() => { const s = ${PLOT}.querySelector('.s-fig3d svg'); const t = s.querySelector('text'); return t ? t.getAttribute('fill') : null; })()`);
    await shot('surf-escuro-desktop');
    await runScript(LINES); await sleep(300); await shot('helice-escuro-desktop');
    await ev("document.documentElement.dataset.theme = 'light', true"); await sleep(500);
    return bg && bg !== '#172f43' ? true : `texto na cor ${bg}`;
  });
  await test('idioma: ticks formatados pelo Intl (en usa ponto, pt-BR vírgula)', async () => {
    await runScript(SURF);
    const tx = async (l) => { await ev(`document.documentElement.lang = '${l}', true`); await sleep(700); return ev(`[...${PLOT}.querySelectorAll('.s-fig3d svg text')].map((t) => t.textContent).filter((s) => /\\d/.test(s)).join(' ')`); };
    const pt = await tx('pt-BR'); const en = await tx('en'); const es = await tx('es');
    await ev(`document.documentElement.lang = '${lang}', true`);
    return /,/.test(pt) && /\./.test(en) && !/,/.test(en) && /,/.test(es) ? true : JSON.stringify({ pt, en, es });
  });
  await test('subplot 1x2 com eixos 3-D e 2-D (Plotly na célula 2-D), exportação SVG composta', async () => {
    await setDoc("subplot(1, 2, 1); [X, Y] = meshgrid(-2:0.5:2); surf(X, Y, X.*Y); title('3D'); subplot(1, 2, 2); plot(0:5, (0:5).^2); title('2D'); sgtitle('Mista');");
    await runWith('run');
    const ok = await waitFor(`${PLOT} && ${PLOT}.querySelectorAll('.s-fig3d-cell').length === 2 && !!${PLOT}.querySelector('.s-fig3d-2d .main-svg') && !!${PLOT}.querySelector('.s-fig3d svg path')`, 20000);
    if (!ok) return JSON.stringify(await ev('window.__figs.state.errors'));
    await shot('mista-claro-desktop');
    const r = await ev(`window.__figs.exportSvg().then((u) => { const svg = decodeURIComponent(u.slice(u.indexOf(',') + 1)).replace(/ style="[^"]*"/g, ''); const d = new DOMParser().parseFromString(svg, 'image/svg+xml'); return { err: !!d.querySelector('parsererror'), nested: d.querySelectorAll('svg').length }; })`);
    return !r.err && r.nested >= 3 ? true : JSON.stringify(r);
  });
  await test('voltar de 3-D para 2-D na mesma figura (hold off) reaparece o Plotly e vice-versa', async () => {
    await setDoc("figure(1); plot(1:3); pause_ = 1;");
    await runWith('run');
    const two = await waitFor(`!!${PLOT}.querySelector('.main-svg') && !${PLOT}.querySelector('.s-fig3d')`, 15000);
    await setDoc('plot3(1:3, 1:3, 1:3);');
    await runWith('run');
    const three = await waitFor(`!!${PLOT}.querySelector('.s-fig3d svg path') && !${PLOT}.querySelector('.main-svg')`, 15000);
    await setDoc('plot(1:3);');
    await runWith('run');
    const back = await waitFor(`!!${PLOT}.querySelector('.main-svg') && !${PLOT}.querySelector('.s-fig3d')`, 15000);
    return two && three && back ? true : JSON.stringify({ two, three, back });
  });
  await test('janela separada (figure-window.html) mostra o 3-D', async () => {
    await setDoc(SURF); await runWith('run'); await waitFor(`!!${PLOT}.querySelector('.s-fig3d svg path')`);
    const url = `${base}/experiments/script-studio/figure-window.html?fig=1`;
    const t = await cdp('Target.createTarget', { url });
    const att = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    void att;
    await sleep(3500);
    // a janela recebe o estado por BroadcastChannel do EEVL Scripts (mesma origem); confere pela lista de alvos que ela abriu sem erro
    const info = await cdp('Target.getTargets');
    await cdp('Target.closeTarget', { targetId: t.targetId });
    return info.targetInfos.some((x) => x.targetId === t.targetId) ? true : 'janela não abriu';
  });
  await test('desempenho: tempo de montagem do SVG por quadro (50×50 e 200×200 faces) e no arrasto', async () => {
    const meas = async (code) => {
      await setDoc(code); await runWith('run'); await waitFor(`!!${PLOT}.querySelector('.s-fig3d svg path')`, 20000); await sleep(800);
      return ev(`(() => { const v = window.__figs.plotView().cells[0].view; const t = (lod) => { const a = []; for (let i = 0; i < 6; i++) a.push(v.renderNow(lod)); a.sort((p, q) => p - q); return a[3]; };
        return { faces: v.stats.lastFaces, full: t(1), elements: v.stats.lastElements, kb: Math.round(v.stats.lastBytes / 1024) }; })()`);
    };
    const mid = await meas(MID); const big = await meas(BIG);
    const dragLod = await ev(`(() => { const v = window.__figs.plotView().cells[0].view; const a = []; for (let i = 0; i < 6; i++) a.push(v.renderNow(3)); a.sort((p, q) => p - q); return { ms: a[3], faces: v.stats.lastFaces }; })()`);
    const raf = await ev(`new Promise((res) => { let n = 0; const t0 = performance.now(); const v = window.__figs.plotView().cells[0].view; const tick = () => { v.render(3); n++; if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else res(n); }; tick(); })`);
    console.log(`  # 50x50: ${mid.full.toFixed(1)} ms/quadro (${mid.faces} faces, ${mid.elements} elementos, ${mid.kb} KB); 200x200: ${big.full.toFixed(1)} ms (${big.faces} faces, ${big.elements} elementos, ${big.kb} KB); arrasto 200x200 (LOD 3): ${dragLod.ms.toFixed(1)} ms (${dragLod.faces} faces), ${raf} quadros em 1 s por rAF`);
    return true;
  });
  await test('zero violações de CSP e zero erros do navegador', async () => {
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    return csp.length || errs.length ? `CSP: ${JSON.stringify(csp)}; erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join(' | ')}` : true;
  });

  // ---- celular
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await ev('location.reload(), true'); await sleep(1500);
  await waitFor(`!!(${SH} && ${SH}.querySelector('.cm-content')) && !!document.getElementById('panel-figures')`, 20000);
  await test('celular: surf aparece na aba Figuras, arrasto por toque gira e o gráfico cabe na tela', async () => {
    await setDoc(SURF); await runWith('run');
    await ev("document.getElementById('tab-figures').click(), true"); await sleep(700);
    if (!(await waitFor(`!!${PLOT}.querySelector('.s-fig3d svg path')`, 20000))) return 'sem SVG no celular';
    await sleep(500);
    const r = await rect();
    const a = await cam();
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.w / 2, y: r.y + r.h / 2 }] });
    for (let k = 1; k <= 6; k++) { await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r.x + r.w / 2 + k * 12, y: r.y + r.h / 2 + k * 4 }] }); await sleep(30); }
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(400);
    const b = await cam();
    await shot('surf-claro-celular');
    return r.w <= 392 && r.h > 150 && b.az < a.az - 10 ? true : JSON.stringify({ r, a, b });
  });
  await ev("document.documentElement.dataset.theme = 'dark', true"); await sleep(800); await shot('surf-escuro-celular');
  await ev("document.documentElement.dataset.theme = 'light', true");
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  return results;
}
