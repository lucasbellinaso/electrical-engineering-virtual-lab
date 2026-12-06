// Verificações do layout de computador do Script Studio (pasta, divisórias, fonte, botões de breakpoint) em Chrome real, usadas
// por scripts/check-script-studio-browser.mjs (--only-layout). Ferramenta de desenvolvimento; fora de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { ArrowRight: [39], ArrowLeft: [37], ArrowUp: [38], ArrowDown: [40], Home: [36], End: [35], F12: [123], Escape: [27], Enter: [13] };

// Capturas opcionais: EEVL_SHOTS=/pasta grava PNGs (Page.captureScreenshot) nos pontos de verificação; sem a variável, nada é gravado.
async function shot(cdp, name, clip) {
  const dir = process.env.EEVL_SHOTS;
  if (!dir) return;
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
  const r = await cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  await writeFile(`${dir}/${name}.png`, Buffer.from(r.data, 'base64'));
}

// Pasta do computador simulada (o seletor real não existe em headless): a.evls, b.m e um .pdf (só listado).
const FAKE_DIR = `window.showDirectoryPicker = async () => {
  const mk = (name, text) => ({ kind: 'file', name, getFile: async () => new File([text], name) });
  const files = [mk('b.m', 'y = 42;\\n'), mk('a.evls', 'x = 7;\\n'), mk('doc.pdf', '%PDF')];
  return { name: 'meus-scripts', kind: 'directory', entries: async function* () { for (const f of files) yield [f.name, f]; } };
};`;

export async function runLayoutChecks({ cdp, events, base }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 8000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const key = async (name) => {
    const [vk] = KEYS[name];
    const p = { key: name, code: name, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(name === 'Enter' ? { text: '\r' } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
    await sleep(60);
  };
  // Capturas (STUDIO_SHOTS=<pasta>): cada uma em claro e escuro.
  const shotBoth = async (name) => {
    if (!process.env.STUDIO_SHOTS) return;
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(process.env.STUDIO_SHOTS, { recursive: true });
    for (const theme of ['light', 'dark']) {
      await ev(`document.documentElement.dataset.theme = '${theme}', true`);
      await sleep(150);
      const r = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${process.env.STUDIO_SHOTS}/${name}-${theme === 'light' ? 'claro' : 'escuro'}.png`, Buffer.from(r.data, 'base64'));
    }
    await ev("document.documentElement.dataset.theme = 'light', true");
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const fileCmd = (id) => ev(`(() => { document.getElementById('files-menu-btn').click(); document.querySelector('.s-ctx [data-id="${id}"]').click(); return true; })()`); // comando do menu ⋯ Arquivo
  const rect = (sel) => ev(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const num = (id) => ev(`Number(document.getElementById('${id}').getAttribute('aria-valuenow'))`);
  let scriptId = null;
  let navigation = 0;
  const open = async ({ mobile = false, w = 1366, h = 768, keep = false, expand = true, noFsa = false }) => {
    await cdp('Emulation.setDeviceMetricsOverride', mobile ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    if (!keep) await cdp('Storage.clearDataForOrigin', { origin: base, storageTypes: 'indexeddb,local_storage' });
    if (scriptId) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
    ({ identifier: scriptId } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__controlledAtStart=!!navigator.serviceWorker.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});${FAKE_DIR}${noFsa ? 'delete window.showDirectoryPicker;' : ''}` }));
    events.length = 0;
    // These tests deliberately replace their synthetic scripts on navigation.
    // Suppress only the test document's unsaved-file dialog, before navigating.
    await ev("window.addEventListener('beforeunload', e => e.stopImmediatePropagation(), true); true");
    // Page.navigate can return before the previous document is replaced. Do not
    // mistake its ready editor for the new page when reopening the same URL.
    await ev("if (document.body) document.body.dataset.ready = '0'; true");
    const query = `?layout-check=${++navigation}`;
    await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html${query}` });
    if (!(await waitFor(`window.__controlledAtStart && location.search === ${JSON.stringify(query)} && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000))) throw new Error('a página não montou');
    // A pasta começa recolhida (sem pasta aberta); os testes que precisam da coluna a expandem, salvo `expand: false`.
    if (expand && !mobile) { await ev("(() => { const t = document.getElementById('folder-toggle'); if (t.getAttribute('aria-expanded') === 'false') t.click(); return true; })()"); await sleep(200); }
  };
  const drag = async (fromX, fromY, toX, toY) => {
    const m = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
    await m('mouseMoved', fromX, fromY, { buttons: 0 });
    await m('mousePressed', fromX, fromY);
    for (let i = 1; i <= 6; i++) await m('mouseMoved', fromX + ((toX - fromX) * i) / 6, fromY + ((toY - fromY) * i) / 6);
    await m('mouseReleased', toX, toY);
    await sleep(250);
  };
  const center = async (id) => { const r = await rect(`#${id}`); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };

  let ok = true;
  try { await open({}); } catch (e) { record('layout: a página monta em 1366x768', false, e.message); ok = false; }
  if (ok && !process.argv.includes('--panels-only')) {
    await test('computador: sem erros de página nem violações da CSP; sem rolagem da página', async () => {
      const csp = await ev('window.__csp');
      const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
      const sc = await ev('[document.documentElement.scrollWidth, document.documentElement.clientWidth, document.documentElement.scrollHeight, innerHeight]');
      if (csp.length || errs.length) return JSON.stringify({ csp, errs: errs.length });
      return sc[0] <= sc[1] && sc[2] <= sc[3] ? true : `rolagem ${sc}`;
    });
    await test('computador: zonas (pasta | editor sobre Command Window | Workspace sobre Figuras), barra de status no rodapé, sem botões Breakpoint/Limpar', async () => {
      const [f, e, c, w, g, s] = await Promise.all(['#panel-folder', '#panel-editor', '#panel-console', '#panel-workspace', '#panel-figures', '#status'].map(rect));
      const gone = await ev("!document.getElementById('bp-toggle') && !document.getElementById('bp-clear')");
      const bar = await ev("[...document.querySelectorAll('.s-editor-bar button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.id)");
      const good = f.x < e.x && e.x < w.x && e.y < c.y && Math.abs(e.x - c.x) < 2 && w.y < g.y && Math.abs(w.x - g.x) < 2 && s.y > c.y + c.h - 1;
      return good && gone && bar.join() === 'files-menu-btn,file-save,greek-editor,fmt-indent' ? true : JSON.stringify({ f, e, c, w, g, s, gone, bar });
    });
    await test('barra superior: marca à esquerda, Fonte e Configurações à direita (sem botão de ajuda duplicado), sem botões de execução; #app-strip com os botões Exemplos e Apps', async () => {
      const r = await ev(`(() => { const x = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return b.x + b.width / 2; };
        const strip = document.getElementById('app-strip'); const top = document.querySelector('.s-top');
        const runIds = ['run', 'fast-run', 'run-section', 'run-selection', 'stop', 'pause', 'continue', 'step-over', 'step-into', 'step-out'];
        return { fontInSettings: document.getElementById('settings-pop').contains(document.getElementById('font-field')), help: ['help-top', 'help-menu', 'help-btn'].filter((i) => document.getElementById(i)), set: x('settings-btn'), w: innerWidth, brand: document.querySelector('.s-brand').getBoundingClientRect().right,
          inTop: runIds.filter((id) => top.contains(document.getElementById(id) )).filter((id) => document.getElementById(id).getClientRects().length > 0),
          strip: [strip.tagName, strip.hidden, strip.children.length, strip.textContent.trim(), strip.getAttribute('aria-label'), getComputedStyle(strip).display], sw: document.documentElement.scrollWidth <= innerWidth }; })()`);
      return r.fontInSettings && r.help.length === 0 && r.set > r.brand && r.inTop.length === 0 && r.sw
        && r.strip.join() === 'NAV,false,2,ExemplosApps,Aplicativos,flex' ? true : JSON.stringify(r);
    });
    await test('Exemplos (computador): botão na faixa central com aria-haspopup, lista com título e resumo, abre aba nova não modificada sem executar', async () => {
      await ev("document.getElementById('examples-btn').click(), true");
      if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu não abriu';
      const r = await ev(`(() => { const b = document.getElementById('examples-btn'); const m = document.querySelector('.s-ctx'); const it = [...m.querySelectorAll('[role=menuitem]')];
        const rb = b.getBoundingClientRect(); const rm = m.getBoundingClientRect(); const c = document.getElementById('app-strip').getBoundingClientRect();
        return { pop: b.getAttribute('aria-haspopup'), exp: b.getAttribute('aria-expanded'), n: it.length, details: it.every((i) => i.querySelector('.s-ctx-detail')?.textContent), titles: it.map((i) => i.querySelector('.s-ctx-label').textContent),
          below: rm.top >= rb.bottom - 1 && Math.abs(rm.left - rb.left) < 4, centered: Math.abs((rb.left + rb.right) / 2 - innerWidth / 2) < innerWidth * 0.2, label: m.getAttribute('aria-label') }; })()`);
      await shotBoth('exemplos-lista-computador');
      const before = await ev("document.querySelectorAll('.s-ftab').length");
      await ev("document.querySelector('.s-ctx [role=menuitem]').click(), true");
      const after = await waitFor("document.querySelectorAll('.s-ftab').length > " + before, 3000);
      const st = await ev("(() => { const a = document.querySelector('.s-ftab[aria-selected=true]'); return { name: a ? a.textContent : '', dirty: document.getElementById('file-save').classList.contains('is-dirty'), ex: document.getElementById('examples-btn').getAttribute('aria-expanded'), run: document.getElementById('stop').disabled }; })()");
      return r.pop === 'menu' && r.exp === 'true' && r.n >= 1 && r.details && r.below && r.centered && r.label && after && /exemplo_/.test(st.name) && !st.dirty && st.ex === 'false' && st.run ? true : JSON.stringify({ r, st, after });
    });
    await test('barra do editor: ⋯ Arquivo, Salvar, π e Indentar à esquerda; Run, Fast Run, Run Section, Run Selection e Stop centralizados; "?" à direita; sem dica de teclas visível', async () => {
      const r = await ev(`(() => { const head = document.querySelector('.s-editor-head'); const h = head.getBoundingClientRect();
        const bx = (id) => { const b = document.getElementById(id); const q = b.getBoundingClientRect(); return { x: q.x, r: q.right, w: q.width, h: q.height, in: head.contains(b) }; };
        const ids = ['files-menu-btn', 'file-save', 'greek-editor', 'fmt-indent', 'run', 'fast-run', 'run-section', 'run-selection', 'stop', 'help-cursor'];
        const o = Object.fromEntries(ids.map((i) => [i, bx(i)]));
        const hint = document.getElementById('tab-hint').getBoundingClientRect();
        return { h: { x: h.x, r: h.right, y: h.y, b: h.bottom }, o, hint: [hint.width, hint.height], tip: document.getElementById('help-cursor').dataset.tip, greek: document.getElementById('greek-editor').textContent,
          lbl: [document.getElementById('run').textContent.trim(), document.getElementById('fast-run').textContent.trim()] }; })()`);
      await shot(cdp, 'desktop-barra-editor', { x: 0, y: 0, width: 1366, height: 140 });
      const o = r.o; const ids = Object.keys(o);
      const order = o['files-menu-btn'].r <= o['file-save'].x + 1 && o['file-save'].r <= o['greek-editor'].x + 1 && o['greek-editor'].x < o['fmt-indent'].x && o['fmt-indent'].r < o.run.x && o.run.r <= o['fast-run'].x + 1 && o['fast-run'].r <= o['run-section'].x + 1 && o['run-section'].r <= o['run-selection'].x + 1 && o['run-selection'].r <= o.stop.x + 1 && o.stop.r < o['help-cursor'].x;
      const mid = (o.run.x + o.stop.r) / 2; const hmid = (r.h.x + r.h.r) / 2;
      const sized = ids.every((i) => o[i].in && o[i].w >= 36 && o[i].h >= 36);
      const minimize = await rect('#editor-minimize');
      return order && Math.abs(mid - hmid) < 30 && sized && o['help-cursor'].r <= minimize.x && Math.abs(minimize.x + minimize.w - (r.h.r - 10)) < 12 && r.hint[0] <= 1 && /F1/.test(r.tip) && /Tab recua/.test(r.tip) && r.greek === 'π' && r.lbl.join() === 'Run,Fast Run' ? true : JSON.stringify(r);
    });
    await test('menu ⋯ Arquivo: aria-haspopup/expanded, itens com texto e atalho, Esc devolve o foco, Novo age; a pasta não tem mais a barra de arquivos', async () => {
      const gone = await ev("!document.getElementById('folder-bar') && !document.getElementById('files-pop') && !document.getElementById('file-new')");
      const attrs = await ev("(() => { const b = document.getElementById('files-menu-btn'); return [b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded'), b.dataset.tip.length > 0]; })()");
      await ev("document.getElementById('files-menu-btn').focus(), true");
      await ev("document.getElementById('files-menu-btn').click(), true");
      const m = await ev(`(() => { const el = document.querySelector('.s-ctx'); if (!el) return null; const b = document.getElementById('files-menu-btn').getBoundingClientRect(); const r = el.getBoundingClientRect();
        return { exp: document.getElementById('files-menu-btn').getAttribute('aria-expanded'), role: el.getAttribute('role'), rows: [...el.querySelectorAll('[role=menuitem]')].map((x) => [x.dataset.id, x.querySelector('.s-ctx-label').textContent, (x.querySelector('.s-ctx-hint') || {}).textContent || '']), under: Math.abs(r.left - b.left) < 2 && r.top >= b.bottom - 1, focus: document.activeElement.dataset.id }; })()`);
      if (!m) return 'menu não abriu';
      const want = 'new:Novo:Alt+N,open:Abrir…:Ctrl+O,save:Salvar:Ctrl+S,saveas:Salvar como…:Ctrl+Shift+S,rename:Renomear…:,duplicate:Duplicar:,examples:Exemplos…:,apps:Apps:,close:Fechar:Alt+W';
      if (m.rows.map((r) => r.join(':')).join() !== want || m.exp !== 'true' || m.role !== 'menu' || !m.under || m.focus !== 'new') return JSON.stringify(m);
      await key('Escape');
      const back = await ev("document.activeElement.id === 'files-menu-btn' && document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'false' && !document.querySelector('.s-ctx')");
      const n0 = await ev("document.querySelectorAll('.s-ftab').length");
      await fileCmd('new');
      await waitFor(`document.querySelectorAll('.s-ftab').length === ${n0 + 1}`);
      await ev("document.getElementById('greek-editor').click(), true");
      const pal = await waitFor("!document.getElementById('greek-palette').hidden");
      await ev("document.getElementById('greek-editor').click(), true");
      await fileCmd('close');
      await sleep(250);
      return gone && attrs.join() === 'menu,false,true' && back && pal ? true : JSON.stringify({ gone, attrs, back, pal });
    });
    await test('Salvar: ● aparece ao digitar (aria-label "alterações não salvas") e some ao trocar para aba limpa', async () => {
      const st = () => ev("(() => { const b = document.getElementById('file-save'); return [!document.getElementById('save-dot').hidden, b.getAttribute('aria-label')]; })()");
      await ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); EditorView.findFromDOM(${SH}.querySelector('.cm-editor')).focus(); return true; })()`);
      await sleep(200);
      await cdp('Input.insertText', { text: 'q = 1;' }); // digitação de verdade
      await waitFor("!document.getElementById('save-dot').hidden");
      const dirty = await st();
      await fileCmd('new');
      await waitFor("document.getElementById('save-dot').hidden");
      const clean = await st();
      await fileCmd('close');
      await sleep(250);
      return dirty[0] && /não salvas/.test(dirty[1]) && !clean[0] && clean[1] === 'Salvar' ? true : JSON.stringify({ dirty, clean });
    });
    await test('pasta começa recolhida sem pasta aberta (também recarregando): faixa de 44 px com Expandir e, abaixo, Abrir pasta; coluna sem Scripts da sessão', async () => {
      await open({ expand: false });
      const r = await ev(`(() => { const t = document.getElementById('folder-toggle'); const k = document.getElementById('folder-pick'); const p = document.getElementById('panel-folder').getBoundingClientRect();
        const tq = t.getBoundingClientRect(); const kq = k.getBoundingClientRect(); const lay = document.getElementById('layout');
        return { collapsed: lay.classList.contains('folder-collapsed'), exp: t.getAttribute('aria-expanded'), tlabel: t.getAttribute('aria-label'), klabel: k.getAttribute('aria-label'), ktip: !!k.dataset.tip, w: p.width, ty: tq.bottom, ky: kq.y, kx: [kq.x >= p.x, kq.right <= p.right], kh: [kq.width, kq.height],
          refresh: document.getElementById('folder-refresh').getBoundingClientRect().width, body: getComputedStyle(document.getElementById('folder-body')).display, split: getComputedStyle(document.getElementById('split-folder')).display,
          session: !!document.getElementById('folder-session'), title: getComputedStyle(document.getElementById('folder-title')).display }; })()`);
      const ok = r.collapsed && r.exp === 'false' && r.tlabel === 'Expandir a pasta' && r.klabel === 'Abrir pasta' && r.ktip && r.w <= 46 && r.ky >= r.ty && r.kx.every(Boolean) && r.kh[0] >= 30 && r.kh[1] >= 30 && r.refresh === 0 && r.body === 'none' && r.split === 'none' && !r.session && r.title === 'none';
      if (!ok) return JSON.stringify(r);
      await shotBoth('recolhida-sem-pasta');
      await open({ keep: true, expand: false }); // recarregar: continua recolhida
      return (await ev("document.getElementById('layout').classList.contains('folder-collapsed')")) ? true : 'expandiu sozinha ao recarregar';
    });
    await test('expandir manualmente sem pasta mostra "Pasta", a mensagem e o botão grande Abrir pasta (sem Atualizar); o estado vale até recarregar', async () => {
      await open({ expand: false });
      await ev("document.getElementById('folder-toggle').click(), true");
      await sleep(200);
      const r = await ev(`(() => { const big = document.getElementById('folder-pick-big'); const q = big.getBoundingClientRect(); const p = document.getElementById('panel-folder').getBoundingClientRect();
        return { collapsed: document.getElementById('layout').classList.contains('folder-collapsed'), title: document.getElementById('folder-title').textContent, note: document.getElementById('folder-disk-note').textContent, big: big.textContent.trim(), bw: q.width, inside: q.x >= p.x && q.right <= p.right, other: document.getElementById('folder-other').hidden, refresh: document.getElementById('folder-refresh').hidden, w: p.width }; })()`);
      await shotBoth('expandida-sem-pasta');
      return !r.collapsed && r.title === 'Pasta' && /Nenhuma pasta aberta/.test(r.note) && r.big === 'Abrir pasta' && r.bw > 100 && r.inside && r.other && r.refresh && r.w > 150 ? true : JSON.stringify(r);
    });
    await test('Abrir pasta (faixa recolhida) expande a coluna sozinha, o título vira "Pasta: <nome>" (nome completo na dica) e aparece Atualizar', async () => {
      await open({ expand: false });
      await ev("document.getElementById('folder-pick').click(), true");
      if (!(await waitFor("document.querySelectorAll('#folder-disk li').length === 3"))) return 'lista não apareceu';
      const r = await ev(`({ collapsed: document.getElementById('layout').classList.contains('folder-collapsed'), exp: document.getElementById('folder-toggle').getAttribute('aria-expanded'), title: document.getElementById('folder-title').textContent, tip: document.getElementById('folder-title').dataset.tip, refresh: !document.getElementById('folder-refresh').hidden, big: document.getElementById('folder-pick-big').hidden, w: document.getElementById('panel-folder').getBoundingClientRect().width })`);
      await ev("document.querySelector('#folder-disk [data-name=\"b.m\"]').click(), true");
      await sleep(300);
      await shotBoth('com-pasta');
      return !r.collapsed && r.exp === 'true' && r.title === 'Pasta: meus-scripts' && r.tip === 'Pasta: meus-scripts' && r.refresh && r.big && r.w > 150 ? true : JSON.stringify(r);
    });
    await test('pasta do computador: Abrir pasta lista os arquivos, clique abre numa aba e destaca; outros formatos usam ações da árvore', async () => {
      await open({});
      await ev("document.getElementById('folder-pick').click(), true");
      if (!(await waitFor("document.querySelectorAll('#folder-disk li').length === 3"))) return 'lista não apareceu';
      const names = await ev("[...document.querySelectorAll('#folder-disk li')].map((l) => l.querySelector('.s-fname')?.textContent.trim() || l.querySelector('button.s-fitem').textContent.replace(/^[·▧]\s*/, '').trim())");
      const pdf = await ev("document.querySelector('#folder-disk [data-path=\"doc.pdf\"]').tagName");
      await ev("document.querySelector('#folder-disk [data-name=\"b.m\"]').click(), true");
      if (!(await waitFor("document.querySelector('.s-ftab[aria-selected=true] .s-ftab-name')?.textContent === 'b.m'"))) return 'b.m não abriu numa aba';
      const code = await ev(`${SH}.querySelector('.cm-content').textContent`);
      const cur = await ev("document.querySelector('#folder-disk [data-name=\"b.m\"]').getAttribute('aria-current')");
      const title = await ev("document.getElementById('folder-title').textContent");
      return names.join() === 'a.evls,b.m,doc.pdf' && pdf === 'BUTTON' && /y = 42/.test(code) && cur === 'true' && /meus-scripts/.test(title) ? true : JSON.stringify({ names, pdf, code, cur, title });
    });
    await test('divisórias: role=separator, aria-orientation, valores e foco visível por teclado', async () => {
      const r = await ev(`['folder', 'right', 'console', 'ws'].map((n) => { const s = document.getElementById('split-' + n); return [s.getAttribute('role'), s.getAttribute('aria-orientation'), s.tabIndex, !!s.getAttribute('aria-label'), +s.getAttribute('aria-valuenow') > 0, +s.getAttribute('aria-valuemin') < +s.getAttribute('aria-valuenow'), +s.getAttribute('aria-valuemax') > +s.getAttribute('aria-valuenow')].join(); })`);
      const want = ['separator,vertical,0,true,true,true,true', 'separator,vertical,0,true,true,true,true', 'separator,horizontal,0,true,true,true,true', 'separator,horizontal,0,true,true,true,true'];
      return r.join('|') === want.join('|') ? true : JSON.stringify(r);
    });
    await test('arrastar a divisória pasta|centro e centro|direita muda as larguras e o CodeMirror e o Plotly se ajustam', async () => {
      await ev(`(() => { const t = document.getElementById('editor'); return true; })()`);
      // uma figura para o Plotly
      await ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); const v = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'plot(1:5, (1:5).^2)' } }); return true; })()`);
      await ev("document.getElementById('run').click(), true");
      if (!(await waitFor("!!document.querySelector('#panel-figures .main-svg')", 15000))) return 'a figura não apareceu';
      const f0 = await rect('#panel-folder'); const r0 = await rect('#col-right'); const e0 = await rect('.s-cm-host');
      const p0 = await ev("document.querySelector('#panel-figures .main-svg').getBoundingClientRect().width");
      const sf = await center('split-folder');
      await drag(sf.x, sf.y, sf.x + 80, sf.y);
      const sr = await center('split-right');
      await drag(sr.x, sr.y, sr.x - 120, sr.y);
      const f1 = await rect('#panel-folder'); const r1 = await rect('#col-right'); const e1 = await rect('.s-cm-host');
      await sleep(400);
      const p1 = await ev("document.querySelector('#panel-figures .main-svg').getBoundingClientRect().width");
      const cmW = await ev(`${SH}.querySelector('.cm-editor').getBoundingClientRect().width`);
      const ok1 = f1.w > f0.w + 60 && r1.w > r0.w + 90 && p1 > p0 + 60 && Math.abs(cmW - e1.w) < 3;
      return ok1 ? true : JSON.stringify({ f0: f0.w, f1: f1.w, r0: r0.w, r1: r1.w, e0: e0.w, e1: e1.w, p0, p1, cmW });
    });
    await test('computador: painel Figuras sem barra no cabeçalho (título só para leitores de tela) e o gráfico começa logo abaixo das abas', async () => {
      const r = await ev(`(() => { const p = document.getElementById('panel-figures'); const pr = p.getBoundingClientRect(); const tools = p.querySelector('.s-panel-head .s-fig-tools'); const t = p.querySelector('.s-fig-tabs').getBoundingClientRect(); const d = p.querySelector('.s-fig-plot:not([hidden])').getBoundingClientRect();
        return { tools: getComputedStyle(tools).display, head: Math.round(p.querySelector('.s-panel-head').getBoundingClientRect().height), tabsTop: Math.round(t.top - pr.top), plotTop: Math.round(d.top - pr.top) }; })()`);
      return r.tools === 'none' && r.head <= 1 && r.tabsTop < 6 && r.plotTop < 50 ? true : JSON.stringify(r);
    });
    await test('arrastar editor/Command Window e Workspace/Figuras muda as alturas', async () => {
      const c0 = await rect('#panel-console'); const g0 = await rect('#panel-figures');
      const sc = await center('split-console');
      await drag(sc.x, sc.y, sc.x, sc.y - 90);
      const sw = await center('split-ws');
      await drag(sw.x, sw.y, sw.x, sw.y - 60);
      const c1 = await rect('#panel-console'); const g1 = await rect('#panel-figures');
      const cmH = await ev(`Math.round(${SH}.querySelector('.cm-editor').getBoundingClientRect().height)`);
      const eh = await ev("Math.round(document.querySelector('.s-cm-host').getBoundingClientRect().height)");
      return c1.h > c0.h + 70 && g1.h > g0.h + 45 && Math.abs(cmH - eh) <= 2 ? true : JSON.stringify({ c0: c0.h, c1: c1.h, g0: g0.h, g1: g1.h, cmH, eh });
    });
    await test('os tamanhos persistem após recarregar (localStorage)', async () => {
      const before = await ev("({ f: Math.round(document.getElementById('panel-folder').getBoundingClientRect().width), r: Math.round(document.getElementById('col-right').getBoundingClientRect().width), c: Math.round(document.getElementById('panel-console').getBoundingClientRect().height), g: Math.round(document.getElementById('panel-figures').getBoundingClientRect().height), v: ['folder','right','console','ws'].map((n) => document.getElementById('split-' + n).getAttribute('aria-valuenow')).join() })");
      await open({ keep: true });
      const after = await ev("({ f: Math.round(document.getElementById('panel-folder').getBoundingClientRect().width), r: Math.round(document.getElementById('col-right').getBoundingClientRect().width), c: Math.round(document.getElementById('panel-console').getBoundingClientRect().height), g: Math.round(document.getElementById('panel-figures').getBoundingClientRect().height), v: ['folder','right','console','ws'].map((n) => document.getElementById('split-' + n).getAttribute('aria-valuenow')).join() })");
      const close = (a, b) => Math.abs(a - b) <= 2;
      return close(before.f, after.f) && close(before.r, after.r) && close(before.c, after.c) && close(before.g, after.g) && before.v === after.v ? true : JSON.stringify({ before, after });
    });
    await test('teclado na divisória: setas ajustam, Shift = passo maior, Home/End vão aos limites (nada some) e duplo clique restaura o padrão', async () => {
      const out = {};
      await ev("document.getElementById('split-folder').focus(), true");
      const v0 = await num('split-folder'); const w0 = (await rect('#panel-folder')).w;
      await key('ArrowRight'); const v1 = await num('split-folder'); const w1 = (await rect('#panel-folder')).w;
      await key('ArrowLeft'); await key('ArrowLeft'); const w2 = (await rect('#panel-folder')).w;
      await key('Home'); const wMin = (await rect('#panel-folder')).w;
      await key('End'); const wMax = (await rect('#panel-folder')).w; const cMin = (await rect('#col-center')).w; const rMin = (await rect('#col-right')).w;
      Object.assign(out, { v0, v1, w0, w1, w2, wMin, wMax, cMin, rMin });
      await ev("document.getElementById('split-console').focus(), true");
      await key('Home'); const hMin = (await rect('#panel-console')).h; const eH = (await rect('#panel-editor')).h;
      await key('End'); const hMax = (await rect('#panel-console')).h; const eH2 = (await rect('#panel-editor')).h;
      Object.assign(out, { hMin, eH, hMax, eH2 });
      await ev("document.getElementById('split-folder').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true");
      await sleep(150);
      const vd = await num('split-folder');
      out.vd = vd;
      const okKeys = v1 > v0 && w1 > w0 && w2 < w1 && wMin >= 159 && wMin < w0 && wMax > wMin && cMin >= 359 && rMin >= 219 && hMin >= 95 && eH >= 199 && hMax > hMin && eH2 >= 199 && vd === 17;
      return okKeys ? true : JSON.stringify(out);
    });
    await test('pasta recolhível: o botão recolhe e expande e o editor ganha espaço', async () => {
      await open({});
      const e0 = (await rect('#panel-editor')).w;
      await ev("document.getElementById('folder-toggle').click(), true");
      await sleep(200);
      const e1 = (await rect('#panel-editor')).w; const col = await ev("document.getElementById('layout').classList.contains('folder-collapsed') && document.getElementById('folder-toggle').getAttribute('aria-expanded') === 'false'");
      await ev("document.getElementById('folder-toggle').click(), true");
      await sleep(200);
      const back = await ev("!document.getElementById('layout').classList.contains('folder-collapsed') && document.getElementById('panel-folder').getBoundingClientRect().width > 150");
      return e1 > e0 + 100 && col && back ? true : JSON.stringify({ e0, e1, col, back });
    });
    await test('sem showDirectoryPicker (Firefox/Safari): coluna, faixa recolhida e divisória ocultas; o editor ocupa a largura', async () => {
      await open({ keep: true, expand: false, noFsa: true });
      const r = await ev(`(() => { const hid = (id) => { const e = document.getElementById(id); return getComputedStyle(e).display === 'none' || e.getBoundingClientRect().width === 0; }; const ed = document.getElementById('panel-editor').getBoundingClientRect(); const l = document.getElementById('layout').getBoundingClientRect();
        return { hid: ['panel-folder', 'split-folder'].map(hid), noFolder: document.getElementById('layout').classList.contains('no-folder'), ex: typeof window.showDirectoryPicker, left: ed.x - l.x, sw: document.documentElement.scrollWidth <= innerWidth, sp: ['split-right', 'split-console', 'split-ws'].map((i) => +document.getElementById(i).getAttribute('aria-valuenow') > 0) }; })()`);
      await shotBoth('sem-fsa');
      return r.hid.every(Boolean) && r.noFolder && r.ex === 'undefined' && r.left < 20 && r.sw && r.sp.every(Boolean) ? true : JSON.stringify(r);
    });
    await test('fonte: a lista tem 4 tamanhos e muda o editor, a Command Window e o Workspace (mesma escala); persiste após recarregar', async () => {
      const opts = await ev("[...document.getElementById('font-size').options].map((o) => o.value).join()");
      const sizes = () => ev(`({ ed: getComputedStyle(${SH}.querySelector('.cm-scroller')).fontSize, lh: getComputedStyle(${SH}.querySelector('.cm-scroller')).lineHeight, con: getComputedStyle(document.getElementById('console')).fontSize, cmd: getComputedStyle(document.getElementById('cmd')).fontSize, ws: getComputedStyle(document.getElementById('ws-table')).fontSize })`);
      const m = await sizes();
      await ev("(() => { const s = document.getElementById('font-size'); s.value = 'xlarge'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      await sleep(300);
      const x = await sizes();
      await open({ keep: true });
      const after = await sizes();
      const sel = await ev("document.getElementById('font-size').value");
      const lines = await ev(`${SH}.querySelector('.cm-line') ? Math.round(${SH}.querySelector('.cm-line').getBoundingClientRect().height) : 0`);
      const ok2 = opts === 'small,medium,large,xlarge' && m.ed === '13px' && m.con === '13px' && x.ed === '20px' && x.con === '20px' && x.cmd === '20px' && parseFloat(x.ws) > parseFloat(m.ws) * 1.4 && after.ed === '20px' && after.con === '20px' && sel === 'xlarge' && lines >= 30;
      await ev("(() => { const s = document.getElementById('font-size'); s.value = 'small'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      await sleep(200);
      const sm = await sizes();
      await ev("(() => { const s = document.getElementById('font-size'); s.value = 'medium'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      return ok2 && sm.ed === '12px' && sm.con === '12px' ? true : JSON.stringify({ opts, m, x, after, sel, lines, sm });
    });
    await test('Depuração na coluna direita: abre entre o Workspace e as Figuras sem esconder nenhum dos dois', async () => {
      await ev("document.getElementById('debug-toggle').click(), true");
      await sleep(300);
      const [w, d, g] = await Promise.all(['#panel-workspace', '#panel-debug', '#panel-figures'].map(rect));
      const inCol = await ev("document.getElementById('panel-debug').closest('#col-right') !== null");
      await ev("document.getElementById('debug-toggle').click(), true");
      return inCol && w.h > 40 && d.h > 40 && g.h > 100 && w.y < d.y && d.y < g.y ? true : JSON.stringify({ w, d, g, inCol });
    });
    await test('1920x1080: as zonas ocupam a janela sem rolagem', async () => {
      await open({ w: 1920, h: 1080, keep: true });
      const r = await ev("({ sw: document.documentElement.scrollWidth <= innerWidth, sh: document.documentElement.scrollHeight <= innerHeight, ed: document.getElementById('panel-editor').getBoundingClientRect().width })");
      await open({ keep: true });
      return r.sw && r.sh && r.ed > 600 ? true : JSON.stringify(r);
    });
  }
  await open({ expand: false });
  const setSource = async source => {
    await ev(`${SH}.querySelector('.cm-content').focus();true`);
    await cdp('Input.dispatchKeyEvent', {type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    await cdp('Input.dispatchKeyEvent', {type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    // Clear first: bulk insertText over differently highlighted spans makes
    // Chromium synthesize an inline style during native contenteditable editing.
    await cdp('Input.dispatchKeyEvent', {type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await cdp('Input.dispatchKeyEvent', {type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await cdp('Input.insertText', {text:source});
  };
  const clickReal = async id => {
    const p = await center(id);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
    await sleep(100);
  };
  await test('minimizar Editor: uma linha com arquivo e modificado, sem conteúdo; restaura tamanho e texto', async () => {
    await setSource('x = 1;\ny = x + 2;');
    const dirty = await waitFor("!document.querySelector('#editor-summary-modified').hidden");
    const before = await rect('#panel-editor');
    await clickReal('editor-minimize');
    const info = await ev(`(()=>{const p=document.querySelector('#panel-editor');return {height:p.getBoundingClientRect().height,summary:document.querySelector('#editor-summary').textContent,name:document.querySelector('.s-ftab[aria-selected=true] .s-ftab-name').textContent,modified:!document.querySelector('#editor-summary-modified').hidden,content:getComputedStyle(document.querySelector('#editor-box')).display,expanded:document.querySelector('#editor-minimize').getAttribute('aria-expanded'),problems:document.querySelector('#problems').parentElement.id}})()`);
    await shotBoth('paineis-editor-minimizado');
    await clickReal('editor-minimize');
    const after = await rect('#panel-editor');
    const text = await ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');return EditorView.findFromDOM(${SH}.querySelector('.cm-editor')).state.doc.toString()})()`);
    return dirty && text === 'x = 1;\ny = x + 2;' && info.height === 36 && info.summary.includes(info.name) && info.modified && info.content === 'none' && info.expanded === 'false' && info.problems === 'col-center' && Math.abs(before.h-after.h)<2 ? true : JSON.stringify({dirty,text,info,before,after});
  });
  await test('Editor minimizado mantém ?: restaura e mostra ajuda da função sob o cursor', async () => {
    await setSource('y = sin(1);');
    await ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));v.dispatch({selection:{anchor:6}});return true})()`);
    await clickReal('editor-minimize');
    const help = await rect('#help-cursor');
    const editor = await rect('#panel-editor');
    await clickReal('help-cursor');
    const shown = await waitFor(`!!${SH}.querySelector('.s-help a[href="help.html#sin"]')`);
    await ev(`${SH}.querySelector('.cm-content').focus();true`);
    await key('Escape');
    return help.w>0 && help.h>0 && help.y>=editor.y && help.y+help.h<=editor.y+editor.h && shown && await ev("!document.querySelector('#panel-editor').classList.contains('is-minimized')") ? true : JSON.stringify({help,editor,shown});
  });
  await test('Command Window minimizada: prompt executa Enter, saída não abre painel e indicador some ao restaurar', async () => {
    await open({ expand: false });
    const before = await rect('#panel-console');
    await clickReal('console-minimize');
    await ev("document.querySelector('#cmd').focus();true");
    await cdp('Input.insertText', {text:'1234 * 2'});
    await key('Enter');
    if (!(await waitFor("!document.querySelector('#cmd').disabled && document.querySelector('#console').textContent.includes('2468')", 8000))) return 'comando não executou';
    const info = await ev("(()=>{const p=document.querySelector('#panel-console');return {height:p.getBoundingClientRect().height,expanded:document.querySelector('#console-minimize').getAttribute('aria-expanded'),output:getComputedStyle(document.querySelector('#console')).display,newOutput:!document.querySelector('#console-new-output').hidden,prompt:document.querySelector('#cmd').getBoundingClientRect().height}})()");
    await shotBoth('paineis-console-minimizado');
    await clickReal('console-minimize');
    const after = await rect('#panel-console');
    return info.height===36 && info.expanded==='false' && info.output==='none' && info.newOutput && info.prompt>0 && Math.abs(before.h-after.h)<2 && await ev("document.querySelector('#console-new-output').hidden && document.querySelector('#console').textContent.includes('2468')") ? true : JSON.stringify({info,before,after});
  });
  await test('Problemas: recolhido por padrão; novos erros atualizam contadores sem abrir; restaura altura anterior', async () => {
    await open({ expand: false });
    const initial = await ev("document.querySelector('#problems-toggle').getAttribute('aria-expanded')==='false' && document.querySelector('#problems-body').hidden");
    await clickReal('problems-toggle');
    const before = await rect('#problems');
    await clickReal('problems-toggle');
    await setSource('x = ;\n');
    const changed = await waitFor("Number(document.querySelector('#problems-count').textContent)>0");
    const diagnostic = changed ? null : { ...(await ev(`(async()=>{const {EditorView}=await import('/assets/vendor/codemirror/index.js');const v=EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));return {text:v.state.doc.toString(),status:document.querySelector('#problems').textContent}})()`)), errors: events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params) };
    const stayed = await ev("document.querySelector('#problems-toggle').getAttribute('aria-expanded')==='false' && document.querySelector('#problems-body').hidden");
    await clickReal('problems-toggle');
    const after = await rect('#problems');
    await clickReal('problems-toggle');
    await clickReal('editor-minimize');
    await clickReal('console-minimize');
    await shotBoth('paineis-todos-minimizados');
    const all = await ev("(()=>{const r=['editor-minimize','console-minimize','problems-toggle'].map(id=>document.getElementById(id).getBoundingClientRect().right);const help=document.querySelector('#help-cursor').getBoundingClientRect();const restore=document.querySelector('#editor-minimize').getBoundingClientRect();return Math.max(...r)-Math.min(...r)<1&&help.right<=restore.left&&['panel-editor','panel-console','problems'].every(id=>document.getElementById(id).getBoundingClientRect().height===36)&&document.documentElement.scrollHeight<=innerHeight})()");
    await clickReal('editor-minimize');
    await clickReal('console-minimize');
    return initial && changed && stayed && Math.abs(before.h-after.h)<2 && all ? true : JSON.stringify({initial,changed,stayed,before,after,all,diagnostic});
  });
  await test('painéis: recolher, restaurar e executar não causam erros de página nem violações de CSP', async () => {
    const csp = await ev('window.__csp');
    const errors = events.filter(e => e.method === 'Runtime.exceptionThrown');
    return !csp.length && !errors.length ? true : JSON.stringify({csp,errors});
  });
  if (process.argv.includes('--panels-only')) return results;
  await test('Exemplos: identificação abre pelo menu e executa no Worker em Run e Fast Run, com 3 figuras e sem violação de CSP', async () => {
    await open({ expand: false });
    await ev("document.getElementById('examples-btn').click(), true");
    const item = '.s-ctx [data-id="ex-system-identification"]';
    if (!(await waitFor(`!!document.querySelector('${item}')`, 3000))) return 'identificação ausente no menu';
    await ev(`document.querySelector('${item}').click(), true`);
    for (const button of ['run', 'fast-run']) {
      await ev(`document.getElementById('console').textContent = ''; document.getElementById('${button}').click(); true`);
      if (!(await waitFor("!document.getElementById('run').disabled && document.getElementById('console').textContent.includes('exitflag = 1')", 15000))) {
        return `${button}: ${await ev("document.getElementById('console').textContent")}`;
      }
      if (!(await waitFor("document.querySelectorAll('#panel-figures .s-fig-tab').length === 3", 10000))) return `${button}: figuras ausentes`;
      for (const id of [1, 2, 3]) {
        await ev(`document.querySelector('#panel-figures .s-fig-tab[data-fig="${id}"]').click(), true`);
        const plot = `document.querySelector('#panel-figures .s-fig-plot[data-fig="${id}"]')`;
        if (!(await waitFor(`!!${plot}?.querySelector('svg.main-svg') && ${plot}.data?.length === 3`, 10000))) return `${button}: gráfico ${id} não renderizou`;
        if (button === 'run') await shotBoth(`identificacao-figura-${id}`);
      }
    }
    return await ev('window.__csp.length === 0');
  });
  // celular: o seletor de fonte vai ao menu de configurações e o layout não ganha pasta nem divisórias
  try {
    await open({ mobile: true });
    await test('celular: Fonte no menu de configurações (muda o editor) e sem pasta nem divisórias visíveis', async () => {
      await ev("document.getElementById('settings-btn').click(), true");
      const vis = await ev("(() => { const s = document.getElementById('font-size-button').getBoundingClientRect(); const r = document.getElementById('settings-pop').getBoundingClientRect(); return s.width > 0 && r.right <= innerWidth && s.height >= 43.5; })()");
      await ev("(() => { const s = document.getElementById('font-size'); s.value = 'large'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      await sleep(200);
      const fs = await ev(`getComputedStyle(${SH}.querySelector('.cm-scroller')).fontSize`);
      const hid = await ev("['presenter-btn', 'panel-folder', 'split-folder', 'split-right', 'split-console', 'split-ws'].every((id) => document.getElementById(id).getBoundingClientRect().width === 0 || getComputedStyle(document.getElementById(id)).display === 'none')");
      const csp = await ev('window.__csp');
      return vis && fs === '16px' && hid && !csp.length ? true : JSON.stringify({ vis, fs, hid, csp });
    });
  } catch (e) { record('celular: fonte e layout', false, e.message); }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  return results;
}
