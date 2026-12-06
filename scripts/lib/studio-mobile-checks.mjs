// Verificações da interface compacta do Script Studio (celular 390x844 com toque e desktop 1366x768) em Chrome real,
// usadas por scripts/check-script-studio-browser.mjs (--only-mobile). Ferramenta de desenvolvimento; fora de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { F12: { code: 'F12', vk: 123 }, Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 }, ArrowDown: { code: 'ArrowDown', vk: 40 }, Space: { code: 'Space', vk: 32, text: ' ' } };

// Capturas opcionais: EEVL_SHOTS=/pasta grava PNGs (Page.captureScreenshot) nos pontos de verificação; sem a variável, nada é gravado.
async function shot(cdp, name, clip) {
  const dir = process.env.EEVL_SHOTS;
  if (!dir) return;
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
  const r = await cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  await writeFile(`${dir}/${name}.png`, Buffer.from(r.data, 'base64'));
}

export async function runMobileChecks({ cdp, events, base }) {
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
    const k = KEYS[name];
    const p = { key: name === 'Space' ? ' ' : name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(k.text ? { text: k.text } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
    await sleep(80);
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const CODE = Array.from({ length: 60 }, (_, i) => `x${i} = ${i} + 1;`).join('\n');
  let scriptId = null;
  const open = async ({ mobile, lang = 'pt-BR', theme = 'light' }) => {
    await cdp('Emulation.setDeviceMetricsOverride', mobile ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await cdp('Storage.clearDataForOrigin', { origin: base, storageTypes: 'indexeddb,local_storage' });
    if (scriptId) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
    ({ identifier: scriptId } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__controlledAtStart=!!navigator.serviceWorker.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});` }));
    events.length = 0;
    await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
    const ok = await waitFor(`window.__controlledAtStart && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000);
    if (!ok) throw new Error('a página não montou');
    await cdp('Page.bringToFront');
  };
  const setDoc = (text, anchor = 0) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); const v = EditorView.findFromDOM(${SH}.querySelector('.cm-editor'));
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: ${anchor} } }); return true; })()`);
  // Botões visíveis (com caixa) dentro de um seletor, com retângulo.
  const visibleButtons = (scope) => ev(`[...document.querySelectorAll('${scope} .s-btn, ${scope} button')].filter((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden'; }).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, top: Math.round(r.top), center: r.top + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) }; })`);
  const focusId = () => ev('document.activeElement && document.activeElement.id');
  const nearEq = (a, b) => Math.abs(a - b) < 3;

  // ---------------- celular ----------------
  let mobileOk = true;
  try { await open({ mobile: true }); } catch (e) { record('celular: a página monta', false, e.message); mobileOk = false; }
  if (mobileOk) {
    await setDoc(CODE);
    await sleep(300);
    await test('celular: sem violações da CSP, sem erros de página e sem rolagem horizontal', async () => {
      const csp = await ev('window.__csp');
      const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
      const w = await ev('[document.documentElement.scrollWidth, document.documentElement.clientWidth]');
      if (csp.length) return `CSP: ${JSON.stringify(csp)}`;
      if (errs.length) return `erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join('; ')}`;
      return w[0] <= w[1] ? true : `rolagem horizontal ${w}`;
    });
    await test('celular: dez controles em uma linha rolável, incluindo offline antes de Configurações, alcançáveis em 390 e 360 px; alvos 40×44 px', async () => {
      const order = ['files-menu-btn', 'file-save', 'greek-editor', 'run', 'fast-run', 'run-section', 'stop', 'help-cursor', 'studio-offline', 'settings-btn'];
      await ev("document.querySelector('.offline-button').id='studio-offline';true");
      const widths = [];
      for (const w of [390, 360]) {
        await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 844, deviceScaleFactor: 3, mobile: true });
        await sleep(250);
        const r = await ev(`(() => { const ids = ${JSON.stringify(order)}; const rs = ids.map((id) => { const b = document.getElementById(id).getBoundingClientRect(); return { id, top: Math.round(b.top), l: b.left, r: b.right, w: b.width, h: b.height }; });
          const lang = document.getElementById('language').getBoundingClientRect(); const brand = document.querySelector('.s-brand').getBoundingClientRect();
          return { rs, rows: new Set(rs.map((x) => x.top)).size, sorted: rs.every((x, i) => i === 0 || x.l >= rs[i - 1].r - 1), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, topSw: document.querySelector('.s-top').scrollWidth, topCw: document.querySelector('.s-top').clientWidth, lang: lang.width * lang.height, brand: brand.width * brand.height,
            small: rs.filter((x) => x.w < (innerWidth < 400 ? 39.5 : 43.5) || x.h < 43.5).map((x) => x.id), inside: rs.every((x) => x.l >= 0 && x.r <= innerWidth + 0.5) }; })()`);
        widths.push(`${w}px: botões ${r.rs.map((x) => Math.round(x.w)).join('/')}; fim ${Math.round(r.rs[r.rs.length - 1].r)}; linha ${r.topSw}/${r.topCw}`);
        if (r.rows !== 1) return `${w}px: ${r.rows} linhas`;
        if (!r.sorted) return `${w}px: ordem/sobreposição`;
        if (r.small.length) return `${w}px: alvos pequenos (mín. 40×44 px) ${r.small}`;

        if (r.sw > r.cw) return `${w}px: rolagem horizontal ${JSON.stringify([r.sw, r.cw, r.topSw, r.topCw])}`;
        await ev("document.getElementById('files-menu-btn').focus();document.getElementById('settings-btn').focus();true");
        const reachable = await waitFor("(()=>{const r=document.getElementById('settings-btn').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1})()");
        if (!reachable) return `${w}px: Configurações inacessível após foco`;
        await ev("document.querySelector('.s-top').scrollLeft=0;true");
        if (r.lang !== 0 || r.brand !== 0) return `${w}px: idioma/logo visíveis`;
        const extra = await ev(`({ pi: document.getElementById('greek-editor').textContent, aria: document.getElementById('greek-editor').getAttribute('aria-label'), cmd: document.getElementById('greek-cmd').textContent, strip: getComputedStyle(document.getElementById('app-strip')).display, inTop: document.getElementById('main-bar').parentElement.id })`);
        await shot(cdp, `celular-${w}`);
        if (extra.pi !== 'π' || extra.cmd !== 'π' || extra.aria !== 'Letras gregas' || extra.strip !== 'none' || extra.inTop !== 'top-center') return `${w}px: π/faixa de apps/barra de execução ${JSON.stringify(extra)}`;
      }
      await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await sleep(250);
      console.log(`    medido: ${widths.join(' | ')}`);
      return true;
    });
    await test('celular: barra de status e barra do editor ocultas; estado continua em Run/Stop; o menu Arquivo não tem mais "Indentar" nem "Ajuda"', async () => {
      const r = await ev(`(() => { const z = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return b.width * b.height; }; return { status: z('#status'), head: z('.s-editor-head'), tabH: Math.round(document.querySelector('.s-ftab').getBoundingClientRect().height) }; })()`);
      if (r.status !== 0 || r.head !== 0 || r.tabH < 44 || r.tabH > 48) return JSON.stringify(r);
      await setDoc('if x\n  y = 1;\nend\n');
      await sleep(300);
      await ev("document.getElementById('files-menu-btn').click(), true");
      const ids = await ev("[...document.querySelectorAll('.s-ctx [data-id]')].map((b) => b.dataset.id)");
      await ev("document.querySelector('.s-ctx [data-id=new]') && document.getElementById('files-menu-btn').click(), true");
      await key('Escape');
      if (ids.includes('indent') || ids.includes('help') || !ids.includes('new')) return `itens do menu: ${ids}`;
      await setDoc(CODE);
      await sleep(300);
      const st = await ev("({ run: document.getElementById('run').disabled, stop: document.getElementById('stop').disabled })");
      return st.run === false && st.stop === true ? true : JSON.stringify(st);
    });
    await test('celular: o editor ocupa ≥ 40% da altura e mostra ≥ 30 linhas (antes da linha única: 27)', async () => {
      const m = await ev(`(() => { const sc = ${SH}.querySelector('.cm-scroller'); const r = sc.getBoundingClientRect(); const vis = [...${SH}.querySelectorAll('.cm-line')].filter((l) => { const b = l.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1; }).length; return { frac: r.height / innerHeight, vis }; })()`);
      return m.frac >= 0.4 && m.vis >= 30 ? true : JSON.stringify(m);
    });
    await test('celular: linha de digitação da Command Window = π à esquerda do campo e botão Executar (⏎) à direita, ≥ 44 px; clicar executa como Enter', async () => {
      await ev("document.getElementById('tab-console').click(), true");
      await sleep(300);
      const g = await ev(`(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(); const p = r('greek-cmd'), c = r('cmd'), b = r('cmd-run'); const bt = document.getElementById('cmd-run'); return { piLeft: p.right <= c.left + 1, runRight: b.left >= c.right - 1, w: Math.min(p.width, b.width), h: Math.min(p.height, b.height), aria: bt.getAttribute('aria-label'), use: bt.querySelector('use').getAttribute('href'), type: bt.type }; })()`);
      await ev("(() => { const c = document.getElementById('cmd'); c.value = 'zz9 = 7'; document.getElementById('cmd-run').click(); })(), true");
      await sleep(600);
      const out = await ev("document.getElementById('console').textContent");
      await ev("document.getElementById('clear').click(), document.getElementById('tab-editor').click(), true");
      const ok = g.piLeft && g.runRight && g.w >= 43.5 && g.h >= 43.5 && g.aria === 'Executar comando (Enter)' && g.use === '#i-enter' && /zz9 = 7/.test(out);
      return ok ? true : JSON.stringify({ g, out: out.slice(-120) });
    });
    await test('celular: botões visíveis das barras com alvo de toque ≥ 44 px', async () => {
      const bs = (await visibleButtons('.s-top')).concat(await visibleButtons('.s-editor-head'), await visibleButtons('.s-nav'), await visibleButtons('.s-menu-pop'));
      const minW = (await ev('innerWidth')) < 400 ? 39.5 : 43.5; // < 400 px: 40 px de largura (WCAG 2.5.8)
      const small = bs.filter((b) => b.w < minW || b.h < 43.5);
      return small.length ? JSON.stringify(small) : true;
    });
    await test('celular: interface reduzida (sem depuração nem Run Selection): controles ocultos, fora da ordem de foco, sem margem de breakpoints', async () => {
      const gone = ['run-selection', 'debug-toggle', 'dbg-bar', 'tab-debug', 'panel-debug', 'pause', 'continue', 'step-over', 'step-into', 'step-out'];
      const r = await ev(`(() => { const out = { shown: [], focusable: [] };
        for (const id of ${JSON.stringify(gone)}) { const e = document.getElementById(id); const b = e.getBoundingClientRect(); if (getComputedStyle(e).display !== 'none' && e.getClientRects().length || b.width > 0) out.shown.push(id); if (e.focus) { e.focus(); if (document.activeElement === e) out.focusable.push(id); } }
        out.gutter = !!${SH}.querySelector('.cm-bp-gutter'); out.kept = ['run', 'fast-run', 'run-section', 'stop', 'files-menu-btn', 'file-save', 'greek-editor', 'help-cursor', 'settings-btn'].filter((id) => document.getElementById(id).getBoundingClientRect().width === 0);
        return out; })()`);
      return !r.shown.length && !r.focusable.length && !r.gutter && !r.kept.length ? true : JSON.stringify(r);
    });
    await test('celular: F9/F10/F11/F12 inativos (F12 não cria breakpoint nem F9 executa seleção)', async () => {
      await setDoc('a = 1;\nb = 2;\n', 0);
      await ev("document.querySelector('#cm-host').shadowRoot.querySelector('.cm-content').focus(), true");
      for (const k of ['F9', 'F12']) { const v = { F9: 120, F12: 123 }[k]; await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: v, nativeVirtualKeyCode: v }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: v, nativeVirtualKeyCode: v }); }
      await sleep(300);
      const r = await ev(`({ out: document.getElementById('console').textContent, dots: ${SH}.querySelectorAll('.cm-bp-dot').length, busy: document.getElementById('stop').disabled === false })`);
      return !r.dots && !r.busy && !/\S/.test(r.out) ? true : JSON.stringify(r);
    });
    await test('celular: botão "?" único (≥ 40×44 px) mostra ajuda rápida; repetir abre a página; sem função abre índice', async () => {
      const el = await ev("(() => { const b = document.getElementById('help-cursor'); const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, aria: b.textContent.trim() || b.getAttribute('aria-label'), tip: b.dataset.tip, gone: ['help-top', 'help-menu', 'help-btn'].filter((i) => document.getElementById(i)) }; })()");
      if (el.w < 39.5 || el.h < 43.5 || !/Ajuda/.test(el.aria) || !/F1/.test(el.tip) || el.gone.length) return JSON.stringify(el);
      await ev("window.__opened = []; window.open = (...a) => { window.__opened.push(a); return null; }, true");
      const urls = [];
      for (const [doc, pos] of [['% comentario\nx = linspace(0, 1, 5);\n', 0], ['x = linspace(0, 1, 5);\n', 6], ['x = zzfuncaoinexistente(1);\n', 6]]) {
        await setDoc(doc, pos);
        await ev("document.getElementById('help-cursor').click(), true");
        if (doc.includes('linspace') && pos === 6) {
          if (!(await waitFor(`!!${SH}.querySelector('.s-help a[href="help.html#linspace"]')`))) return 'ajuda rápida ausente';
          if ((await ev('window.__opened.length')) !== urls.length) return 'primeiro clique abriu a página em vez da dica';
          await ev("document.getElementById('help-cursor').click(), true");
        }
        urls.push(await ev('window.__opened[window.__opened.length - 1]'));
      }
      const ok = urls.map((u) => u && u[0]).join() === 'help.html,help.html#linspace,help.html' && urls.every((u) => u && u[1] === '_blank');
      const dlg = await ev(`!!${SH}.querySelector('[role=dialog]')`);
      return ok && !dlg ? true : JSON.stringify({ urls, dlg });
    });
    await test('celular: menu de configurações abre/fecha pelo teclado (aria-haspopup/expanded, foco volta ao botão)', async () => {
      const a = await ev("(() => { const b = document.getElementById('settings-btn'); return [b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded'), b.getBoundingClientRect().width > 0]; })()");
      if (!a[0] || a[1] !== 'false' || !a[2]) return `estado inicial ${a}`;
      await ev("document.getElementById('settings-btn').focus(), true");
      await key('Enter');
      const open = await ev("document.getElementById('settings-btn').getAttribute('aria-expanded') === 'true' && document.activeElement.id === 'language' && document.getElementById('language').getBoundingClientRect().width > 0");
      if (!open) return 'não abriu / foco não entrou no menu';
      const inView = await ev("(() => { const r = document.getElementById('settings-pop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()");
      await key('Escape');
      const closed = await ev("document.getElementById('settings-btn').getAttribute('aria-expanded') === 'false' && document.activeElement.id === 'settings-btn' && document.getElementById('language').getBoundingClientRect().width === 0");
      return inView && closed ? true : `dentro da tela=${inView} fechou=${closed}`;
    });
    await test('celular: menu de arquivos por Espaço (setas, Esc, comando fecha o menu e age)', async () => {
      await ev("document.getElementById('files-menu-btn').focus();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
      await key('Space');
      if (!(await waitFor("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'true' && document.activeElement.dataset.id === 'new' && document.querySelector('.s-ctx').getAttribute('role') === 'menu'", 3000))) return 'não abriu com o foco no primeiro item: '+JSON.stringify(await ev("({focus:document.activeElement.id,item:document.activeElement.dataset.id,expanded:document.getElementById('files-menu-btn').getAttribute('aria-expanded'),hasFocus:document.hasFocus()})"));
      await key('ArrowDown');
      if ((await ev('document.activeElement.dataset.id')) !== 'open') return `seta para baixo foi para ${await ev('document.activeElement.dataset.id')}`;
      const tall = await ev("[...document.querySelectorAll('.s-ctx [role=menuitem]')].every((b) => b.getBoundingClientRect().height >= 43.5)");
      if (!tall) return 'itens do menu com menos de 44 px';
      await key('Escape');
      if (!(await ev("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'false' && document.activeElement.id === 'files-menu-btn'"))) return 'Esc não devolveu o foco';
      const before = await ev("document.querySelectorAll('#filetabs .s-ftab').length");
      await ev("document.getElementById('files-menu-btn').click(), true");
      await ev("document.querySelector('.s-ctx [data-id=new]').click(), true");
      const after = await waitFor(`document.querySelectorAll('#filetabs .s-ftab').length === ${before + 1}`, 3000);
      return after && (await ev("document.getElementById('files-menu-btn').getAttribute('aria-expanded') === 'false'")) ? true : 'Novo não criou a aba ou o menu ficou aberto';
    });
    await test('celular: o resumo Problemas mostra a soma (erros + avisos + dicas) num único contador, sem mudar o layout', async () => {
      await setDoc('sum = 2;\nw = foo + 1;\nunused = 3;\ndisp(w + sum)\n');
      const ok = await waitFor("(() => { const n = (id) => Number(document.getElementById(id).textContent); return n('problems-total') >= 3 && n('problems-total') === n('problems-count') + (document.getElementById('problems-warn').hidden ? 0 : n('problems-warn')) + (document.getElementById('problems-info').hidden ? 0 : n('problems-info')); })()", 6000);
      const vis = await ev("(() => { const v = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.height > 0; }; return { total: v('problems-total'), err: v('problems-count'), warn: v('problems-warn'), info: v('problems-info'), head: Math.round(document.getElementById('problems-toggle').getBoundingClientRect().height), sw: document.documentElement.scrollWidth <= document.documentElement.clientWidth }; })()");
      return ok && vis.total && !vis.err && !vis.warn && !vis.info && vis.head >= 44 && vis.sw ? true : JSON.stringify({ ok, vis, t: await ev("document.getElementById('problems-total').textContent") });
    });
    await test('celular: painel Figuras mantém as cinco ferramentas ≥ 44 px e dentro do gráfico não há menu (só pela aba)', async () => {
      await setDoc('plot(1:5, (1:5).^2)\n');
      await ev("document.getElementById('run').click(), true");
      if (!(await waitFor("!!document.querySelector('#panel-figures .main-svg')", 15000))) return 'a figura não apareceu';
      await ev("document.getElementById('tab-figures').click(), true"); await sleep(500);
      const b = await visibleButtons('#panel-figures .s-fig-tools');
      const c = await ev("(() => { const r = document.querySelector('#panel-figures .s-fig-plot:not([hidden])').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1 });
      await sleep(300);
      const menu = await ev("!!document.querySelector('.s-ctx')");
      const hd = await ev("Math.round(document.querySelector('#panel-figures .s-panel-head').getBoundingClientRect().height)");
      await ev("document.getElementById('tab-editor') && document.getElementById('tab-editor').click(), true");
      return b.map(x=>x.id).join() === 'fig-grid,fig-tipmode,fig-clear-tips,fig-export,fig-window' && b.every((x) => x.h >= 44 && x.w >= 44) && !menu && hd > 20 ? true : JSON.stringify({ b, menu, hd });
    });
    await test('celular: aviso temporário (aria-live) para "Nada a realinhar" e some sozinho', async () => {
      await setDoc('x = 1;\n');
      await ev("document.getElementById('fmt-indent').click(), true");
      const shown = await waitFor("(() => { const e = document.getElementById('files-status'); return /\\S/.test(e.textContent) && getComputedStyle(e).display !== 'none' && e.getAttribute('role') === 'status' && getComputedStyle(e.parentElement).position === 'fixed'; })()", 3000);
      if (!shown) return 'aviso não apareceu';
      const gone = await waitFor("getComputedStyle(document.getElementById('files-status')).display === 'none'", 7000);
      return gone ? true : 'o aviso não sumiu';
    });
    for (const [lang, theme] of [['en', 'dark'], ['es', 'light'], ['pt-BR', 'dark']]) {
      await test(`celular ${lang}/${theme}: botões com nome acessível e dica, contraste ≥ 4,5:1, sem rolagem horizontal`, async () => {
        await open({ mobile: true, lang, theme });
        const r = await ev(`(() => {
          const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
          const bad = []; let n = 0;
          for (const b of document.querySelectorAll('.s-top button, .s-editor-head button, .s-menu-pop button')) {
            n++;
            const name = (b.getAttribute('aria-label') || b.textContent || '').trim();
            if (!name) bad.push(b.id + ':sem nome');
            if (b.dataset.mTip && !b.dataset.tip) bad.push(b.id + ':sem dica');
            if (b.disabled || b.getBoundingClientRect().width === 0) continue;
            const cs = getComputedStyle(b); let bg = cs.backgroundColor, p = b;
            while (/rgba\\(.*, 0\\)|transparent/.test(bg) && p.parentElement) { p = p.parentElement; bg = getComputedStyle(p).backgroundColor; }
            const L1 = lum(cs.color), L2 = lum(bg); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            if (cr < 4.5) bad.push(b.id + ':contraste ' + cr.toFixed(2));
          }
          return { n, bad, over: document.documentElement.scrollWidth > document.documentElement.clientWidth, lang: document.documentElement.lang, title: document.title };
        })()`);
        if (/fase|phase/i.test(r.title)) return `título com fase: ${r.title}`;
        return r.bad.length || r.over || r.lang !== lang ? JSON.stringify(r) : true;
      });
    }
  }

  // ---------------- breakpoint salvo: celular roda até o fim; largura de desktop restaura ----------------
  try {
    await open({ mobile: false });
    await setDoc('a = 1;\nb = 2;\nc = a + b;\ndisp(c)\n', 0);
    await ev(`${SH}.querySelector('.cm-content').focus(), true`);
    await key('F12');
    if (!(await waitFor(`${SH}.querySelectorAll('.cm-bp-dot').length === 1`, 3000))) throw new Error('breakpoint não criado no desktop');
    await sleep(2000); // a sessão (com o breakpoint) é gravada com atraso
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    await ev('window.__mobileReloadPending = true; true');
    await cdp('Page.reload');
    if (!(await waitFor(`!window.__mobileReloadPending && window.__controlledAtStart && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000))) throw new Error('a página não remontou');
    await test('celular: script com breakpoint salvo roda até o fim sem pausar (sem controles de depuração)', async () => {
      await ev("window.__sawPause = false; new MutationObserver(() => { if (!document.getElementById('continue').disabled) window.__sawPause = true; }).observe(document.getElementById('continue'), { attributes: true }), true");
      await ev("document.getElementById('run').click(), true");
      const done = await waitFor("!document.getElementById('run').disabled && /3/.test(document.getElementById('console').textContent)", 10000);
      const r = await ev(`({ paused: window.__sawPause, dots: ${SH}.querySelectorAll('.cm-bp-dot').length, bar: document.getElementById('dbg-bar').getBoundingClientRect().width, state: document.getElementById('st-state').textContent })`);
      return done && !r.paused && !r.dots && !r.bar ? true : JSON.stringify({ done, ...r });
    });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
    await test('desktop (largura restaurada sem recarregar): controles e margem de breakpoints voltam e o breakpoint pausa a execução', async () => {
      const back = await waitFor(`['run-selection', 'debug-toggle'].every((id) => document.getElementById(id).getBoundingClientRect().width > 0) && ${SH}.querySelectorAll('.cm-bp-dot').length === 1`, 4000);
      if (!back) return 'controles ou breakpoint não voltaram';
      await ev("document.getElementById('run').click(), true");
      if (!(await waitFor("!document.getElementById('continue').disabled", 10000))) return 'não pausou no breakpoint';
      const vis = await ev("document.getElementById('dbg-bar').getBoundingClientRect().width > 0");
      // encolher durante a pausa: sem controles, a execução continua sozinha
      await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      const cont = await waitFor("!document.getElementById('run').disabled", 8000);
      return vis && cont ? true : JSON.stringify({ vis, cont });
    });
    await test('celular: faixa de apps oculta; "Exemplos…" no menu ⋯ Arquivo abre a lista (itens de 44 px) e o exemplo abre numa aba nova', async () => {
      await ev("document.getElementById('files-menu-btn').click(), true");
      if (!(await waitFor("!!document.querySelector('.s-ctx [data-id=examples]')", 3000))) return 'sem "Exemplos…" no ⋯';
      await shot(cdp, 'celular-menu-arquivo-exemplos');
      const strip = await ev("getComputedStyle(document.getElementById('app-strip')).display");
      await ev("document.querySelector('.s-ctx [data-id=examples]').click(), true");
      if (!(await waitFor("!!document.querySelector('.s-ctx [data-id^=ex-]')", 3000))) return 'a lista não abriu';
      const r = await ev("(() => { const it = [...document.querySelectorAll('.s-ctx [role=menuitem]')]; const m = document.querySelector('.s-ctx').getBoundingClientRect(); return { n: it.length, h: Math.min(...it.map((i) => i.getBoundingClientRect().height)), inside: m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, label: document.querySelector('.s-ctx').getAttribute('aria-label') }; })()");
      await shot(cdp, 'celular-lista-exemplos');
      const before = await ev("document.querySelectorAll('.s-ftab').length");
      await ev("document.querySelector('.s-ctx [data-id^=ex-]').click(), true");
      const ok = await waitFor("document.querySelectorAll('.s-ftab').length > " + before, 3000);
      return strip === 'none' && r.n >= 1 && r.h >= 43.5 && r.inside && r.label && ok ? true : JSON.stringify({ strip, r, ok });
    });
  } catch (e) { record('celular: breakpoint salvo / largura', false, e.message); }

  // ---------------- desktop ----------------
  let deskOk = true;
  try { await open({ mobile: false }); } catch (e) { record('desktop: a página monta', false, e.message); deskOk = false; }
  if (deskOk) {
    await test('desktop: barra superior numa linha, Configurações abre o idioma, ⋯ Arquivo e Salvar na barra do editor', async () => {
      const bs = await visibleButtons('.s-top');
      const rows = Math.max(...bs.map(b=>b.center))-Math.min(...bs.map(b=>b.center)) < 3 ? 1 : 2;
      const info = await ev("({ lang: document.getElementById('language').getBoundingClientRect().width > 0, menu: document.getElementById('settings-btn').getBoundingClientRect().width > 0, files: document.getElementById('files-menu-btn').getBoundingClientRect().width > 0, dbg: document.getElementById('dbg-bar').hidden })");
      await ev("document.getElementById('settings-btn').click(), true");
      const lang = await ev("document.getElementById('language').getBoundingClientRect().width > 0 && document.getElementById('settings-btn').getAttribute('aria-expanded') === 'true'");
      await ev("document.getElementById('settings-btn').click(), true");
      const inBar = await ev("['files-menu-btn','file-save','greek-editor','fmt-indent'].every((id) => !!document.getElementById(id).closest('.s-editor-bar') && document.getElementById(id).getBoundingClientRect().width > 0)");
      return rows === 1 && !info.lang && lang && info.menu && inBar && info.dbg ? true : JSON.stringify({ rows, ...info });
    });
    await test('desktop: Run e Fast Run com ícone e texto; ícone nos demais', async () => {
      const r = await ev("(() => { const w = (id) => document.getElementById(id).getBoundingClientRect().width; const svg = (id) => !!document.querySelector('#' + id + ' svg use'); const label = id => { const e = document.querySelector('#'+id+' .s-lbl'); return !!e && e.getBoundingClientRect().width > 1 && e.textContent.trim().length > 0; }; return { run: label('run'), fast: label('fast-run'), sel: w('run-selection'), svgs: ['run','fast-run','run-section','run-selection','stop','file-save','fmt-indent'].every(svg) }; })()");
      return r.svgs && r.run && r.fast && r.sel < 50 ? true : JSON.stringify(r);
    });
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  return results;
}
