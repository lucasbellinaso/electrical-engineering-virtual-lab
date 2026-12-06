// Verificações de arquivos, abas, persistência, Problemas e formatador do Script Studio em Chrome real (Chrome DevTools
// Protocol), usadas por scripts/check-script-studio-browser.mjs. Abre experiments/script-studio/index.html (CSP por <meta>),
// dirige a página com teclado/mouse reais e confere o DOM. Ferramenta de desenvolvimento; não faz parte de `npm test`.
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const KEYS = {
  Enter: { code: 'Enter', vk: 13 }, F12: { code: 'F12', vk: 123 }, PageDown: { code: 'PageDown', vk: 34 }, PageUp: { code: 'PageUp', vk: 33 },
  ArrowRight: { code: 'ArrowRight', vk: 39 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 }, Home: { code: 'Home', vk: 36 },
};
const letter = (ch) => ({ code: `Key${ch.toUpperCase()}`, vk: ch.toUpperCase().charCodeAt(0) });

export async function runFilesChecks({ cdp, events, base, lang = 'en', theme = 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, e && e.message || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const key = async (name, mods = 0) => {
    const k = KEYS[name] || letter(name);
    const b = { key: name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: mods };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...b });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await sleep(60);
  };
  const withView = (body) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); ${body} })()`);
  const setDoc = (text, anchor, head) => withView(`view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: ${anchor === undefined ? text.length : anchor}${head === undefined ? '' : `, head: ${head}`} } }); view.focus(); return true;`);
  const getDoc = () => withView('return view.state.doc.toString();');
  const focusEditor = () => ev(`${SH}.querySelector('.cm-content').focus(), true`);
  const waitFor = async (expr, ms = 8000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const tabs = () => ev("[...document.querySelectorAll('#filetabs .s-ftab')].map((t) => ({ id: t.dataset.fileId, name: t.querySelector('.s-ftab-name').textContent, sel: t.getAttribute('aria-selected') === 'true', mod: !!t.querySelector('.s-ftab-mod'), err: t.querySelector('.s-ftab-err')?.textContent || '', label: t.getAttribute('aria-label'), tabindex: t.tabIndex }))");
  const fileCmd = (id) => ev(`(() => { document.getElementById('files-menu-btn').click(); document.querySelector('.s-ctx [data-id="${id}"]').click(); return true; })()`); // comando do menu ⋯ Arquivo
  const click = (id) => ev(`document.getElementById(${JSON.stringify(id)}).click(), true`);
  const clickTab = (name) => ev(`[...document.querySelectorAll('#filetabs .s-ftab')].find((t) => t.querySelector('.s-ftab-name').textContent === ${JSON.stringify(name)}).click(), true`);
  const saved = () => waitFor("document.getElementById('filetabs').dataset.persist === 'saved'", 8000);
  const consoleText = () => ev("document.getElementById('console').textContent");
  const status = () => ev("document.getElementById('files-status').textContent");
  const bpLines = () => ev("[...document.querySelectorAll('#bp-list .s-bp-go')].map((b) => b.textContent)");

  const dir = await mkdtemp(join(tmpdir(), 'eevl-files-'));
  const downloads = join(dir, 'down');
  const uploads = join(dir, 'up');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(downloads); await mkdir(uploads);
  try {
    try { await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true }); } catch { await cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); }
    // Seletores de arquivo do navegador não funcionam sem pessoa: usa o caminho de reserva (input/download), exceto onde o
    // teste instala um seletor falso. confirm/prompt são controláveis.
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__controlledAtStart=!!navigator.serviceWorker.controller;window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true,writable:true});Object.defineProperty(window,'showOpenFilePicker',{value:undefined,configurable:true,writable:true});
      window.__confirm=true;window.__prompt=null;window.__asked=[];window.confirm=function(m){window.__asked.push(m);return window.__confirm;};window.prompt=function(m,d){return window.__prompt===null?d:window.__prompt;};` });
    await cdp('Network.enable').catch(() => {});
    events.length = 0;
    const url = `${base}/experiments/script-studio/index.html`;
    const origin = new URL(url).origin;
    await cdp('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb,local_storage' });
    const load = async () => { await ev("if(document.body)document.body.dataset.ready='0';true"); await cdp('Page.navigate', { url }); return waitFor(`window.__controlledAtStart && document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000); };
    const mounted = await load();
    await cdp('Page.bringToFront');

    await test('abre com um arquivo (exemplo.evls → example.evls em en), aba selecionada com role=tab, sem violações da CSP', async () => {
      if (!mounted) return 'a página não montou';
      const t = await tabs();
      const csp = await ev('window.__csp');
      const role = await ev("document.getElementById('filetabs').getAttribute('role')");
      return t.length === 1 && t[0].name === 'example.evls' && t[0].sel && !t[0].mod && role === 'tablist' && !csp.length ? true : JSON.stringify({ t, csp, role });
    });
    if (!mounted) return results;

    const DOC1 = 'x = 1;\ndisp(x)\n';
    const DOC2 = 'y = 2;\nz = y * 3\n';
    await test('editar a aba 1, Novo cria a aba 2 vazia e ativa; renomear (prompt) para dois; indicador de modificado', async () => {
      await setDoc(DOC1);
      await fileCmd('new');
      await waitFor("document.querySelectorAll('#filetabs .s-ftab').length === 2");
      const emptyDoc = await getDoc();
      await setDoc(DOC2);
      await ev("window.__prompt = 'dois', true");
      await fileCmd('rename');
      await sleep(400);
      const t = await tabs();
      const ok = emptyDoc === '' && t.length === 2 && t[0].name === 'example.evls' && t[0].mod && t[1].name === 'dois.evls' && t[1].sel && t[1].mod;
      return ok ? true : JSON.stringify({ emptyDoc, t });
    });

    await test('renomear para nome já usado ou inválido é recusado com mensagem', async () => {
      await ev("window.__prompt = 'example', true");
      await fileCmd('rename');
      const dup = await status();
      await ev("window.__prompt = 'a/b', true");
      await fileCmd('rename');
      const bad = await status();
      const t = await tabs();
      await ev('window.__prompt = null, true');
      return /example\.evls/.test(dup) && /\//.test(bad) && t[1].name === 'dois.evls' ? true : JSON.stringify({ dup, bad, t });
    });

    await test('desfazer é por aba: Ctrl+Z na aba 1 não mexe na aba 2; breakpoints são por aba', async () => {
      await clickTab('example.evls');
      await waitFor(`${SH}.querySelector('.cm-content')`);
      if ((await getDoc()) !== DOC1) return 'o texto da aba 1 não voltou';
      await focusEditor();
      await key('z', MOD.ctrl);
      const undone = await getDoc();
      await key('y', MOD.ctrl);
      const redone = await getDoc();
      await key('F12'); // breakpoint na linha do cursor (a última linha, vazia)
      await sleep(150);
      const bp1 = await bpLines();
      await clickTab('dois.evls');
      await sleep(150);
      const doc2 = await getDoc();
      const bp2 = await bpLines();
      await key('z', MOD.ctrl);
      const undone2 = await getDoc();
      await key('y', MOD.ctrl);
      await clickTab('example.evls');
      await sleep(150);
      const bp1b = await bpLines();
      const ok = undone !== DOC1 && redone === DOC1 && doc2 === DOC2 && undone2 === '' && bp1.length === 1 && bp2.length === 0 && bp1b.length === 1;
      return ok ? true : JSON.stringify({ undone, redone, doc2, undone2, bp1, bp2, bp1b });
    });

    await test('Alt+PageDown / Alt+PageUp trocam de aba (atalhos que o navegador não captura)', async () => {
      await focusEditor();
      const a = (await tabs()).find((t) => t.sel).name;
      await key('PageDown', MOD.alt);
      const b = (await tabs()).find((t) => t.sel).name;
      await key('PageUp', MOD.alt);
      const c = (await tabs()).find((t) => t.sel).name;
      return a === 'example.evls' && b === 'dois.evls' && c === 'example.evls' ? true : JSON.stringify({ a, b, c });
    });

    await test('teclado nas abas: setas movem e ativam (tabindex móvel), Home volta à primeira', async () => {
      await ev("document.querySelector('#filetabs [aria-selected=true]').focus(), true");
      await key('ArrowRight');
      const t1 = await tabs();
      await key('Home');
      const t2 = await tabs();
      const ok = t1[1].sel && t1[1].tabindex === 0 && t1[0].tabindex === -1 && t2[0].sel;
      return ok ? true : JSON.stringify({ t1, t2 });
    });

    await test('os arquivos e a aba ativa sobrevivem ao recarregar (texto, modificado, breakpoint, aba ativa)', async () => {
      await clickTab('dois.evls');
      await sleep(100);
      if (!(await saved())) return 'a sessão não foi gravada';
      await sleep(500);
      if (!(await saved())) return 'a sessão não foi gravada (2)';
      const ok0 = await load();
      if (!ok0) return 'a página não montou depois de recarregar';
      const t = await tabs();
      const doc = await getDoc();
      const msg = await status();
      await clickTab('example.evls');
      await sleep(150);
      const doc1 = await getDoc();
      const bp = await bpLines();
      const ok = t.length === 2 && t[0].name === 'example.evls' && t[1].name === 'dois.evls' && t[1].sel && t[0].mod && t[1].mod && doc === DOC2 && doc1 === DOC1 && bp.length === 1 && /2/.test(msg);
      return ok ? true : JSON.stringify({ t, doc, doc1, bp, msg });
    });

    await test('Run executa a aba ativa: aba 2 imprime z = 6; aba 1 imprime 1 (cada uma só o seu arquivo)', async () => {
      await clickTab('dois.evls');
      await click('clear');
      await click('run');
      await waitFor("!document.getElementById('run').disabled && /z =/.test(document.getElementById('console').textContent)", 15000);
      const out2 = await consoleText();
      await clickTab('example.evls');
      await click('bp-clear-all');
      await click('clear');
      await click('run');
      await waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('console').textContent)", 15000);
      const out1 = await consoleText();
      return /z =\s*6/.test(out2) && !/z =/.test(out1) && /(^|\n)1\s*$/.test(out1.trim()) ? true : JSON.stringify({ out2, out1 });
    });

    await test('Salvar baixa dois.evls em UTF-8 com o conteúdo da aba, e limpa o indicador de modificado', async () => {
      await clickTab('dois.evls');
      await setDoc('% τ = RC, ação\ny = 2;\n');
      await sleep(300);
      await click('file-save');
      let files = [];
      for (let i = 0; i < 50 && !files.some((f) => f === 'dois.evls'); i++) { await sleep(100); files = await readdir(downloads); }
      const expected = '% τ = RC, ação\ny = 2;\n';
      let artifact = files.includes('dois.evls') ? join(downloads, 'dois.evls') : null;
      // Edge can report completion in its configured download folder despite
      // accepting setDownloadBehavior. Use only the matching test download GUID;
      // validate the exact fixture before removing that newly generated artifact.
      if (!artifact) {
        const began = events.find(e => e.method === 'Browser.downloadWillBegin' && e.params.suggestedFilename === 'dois.evls' && e.params.url.startsWith('blob:' + base));
        const completed = began && events.find(e => e.method === 'Browser.downloadProgress' && e.params.guid === began.params.guid && e.params.state === 'completed');
        artifact = completed?.params.filePath || null;
      }
      if (!artifact) return 'download não confirmado pelo navegador';
      const text = await readFile(artifact, 'utf8');
      if (text === expected && artifact !== join(downloads, 'dois.evls')) await rm(artifact);
      await sleep(200);
      const t = await tabs();
      return text === '% τ = RC, ação\ny = 2;\n' && !t[1].mod && /dois\.evls/.test(await status()) ? true : JSON.stringify({ text, t });
    });

    await test('com File System Access (seletor simulado): Salvar como grava pelo handle, .m aparece primeiro nos tipos e o nome do seletor vira o da aba; Salvar reusa o handle', async () => {
      await ev(`window.__w = []; window.__pickers = [];
        window.showSaveFilePicker = async (o) => { window.__pickers.push(o); const h = { name: 'filtro.m', createWritable: async () => ({ write: async (t) => { window.__w.push(t); }, close: async () => {}, abort: async () => {} }) }; return h; }; true`);
      await ev("window.__prompt = 'tmp.m', true");
      await fileCmd('rename');
      await ev('window.__prompt = null, true');
      await fileCmd('saveas');
      await waitFor('window.__w.length === 1');
      await setDoc('q = 3;\n');
      await sleep(300);
      await click('file-save');
      await waitFor('window.__w.length === 2');
      const r = await ev('({ w: window.__w, p: window.__pickers.length, ext: Object.values(window.__pickers[0].types[0].accept)[0] })');
      const t = await tabs();
      return r.w[1] === 'q = 3;\n' && r.p === 1 && r.ext.includes('.m') && t[1].name === 'filtro.m' && !t[1].mod ? true : JSON.stringify({ r, t });
    });

    await test('Abrir arquivo do computador (.m em UTF-8) abre numa aba nova; arquivo que não é UTF-8 é recusado com mensagem', async () => {
      await writeFile(join(uploads, 'aberto.m'), 'w = 7; % ω\r\nprintf("%d\\n", w)\r\n', 'utf8');
      await writeFile(join(uploads, 'latin.m'), Buffer.from([0x61, 0x3d, 0xe9, 0x0a]));
      const { root } = await cdp('DOM.getDocument', {});
      const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
      await cdp('DOM.setFileInputFiles', { nodeId, files: [join(uploads, 'aberto.m')] });
      await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'aberto.m')");
      const doc = await getDoc();
      await cdp('DOM.setFileInputFiles', { nodeId, files: [join(uploads, 'latin.m')] });
      await waitFor("/UTF-8/.test(document.getElementById('files-status').textContent)");
      const t = await tabs();
      const msg = await status();
      const ok = doc === 'w = 7; % ω\nprintf("%d\\n", w)\n' && !t.find((x) => x.name === 'aberto.m').mod && !t.some((x) => x.name === 'latin.m') && /UTF-8/.test(msg);
      return ok ? true : JSON.stringify({ doc, t, msg });
    });

    await test('Problemas: lista o erro de sintaxe com arquivo e linha, contador no cabeçalho, na aba e na barra de status; clicar leva à linha da outra aba', async () => {
      await clickTab('example.evls');
      await setDoc('x = 1;\ny = (2;\nz = 3;\n', 0);
      await clickTab('aberto.m');
      await waitFor("[...document.querySelectorAll('#problems-list .s-problem')].some((b) => /example/.test(b.textContent))", 5000);
      if ((await ev("document.getElementById('problems-toggle').getAttribute('aria-expanded')")) !== 'true') await click('problems-toggle');
      const items = await ev("[...document.querySelectorAll('#problems-list .s-problem')].map((b) => ({ t: b.textContent, line: b.dataset.line, id: b.dataset.fileId }))");
      const count = await ev("document.getElementById('problems-count').textContent");
      const tabErr = (await tabs()).find((t) => t.name === 'example.evls').err;
      const st = await ev("document.getElementById('st-problems').textContent");
      if (!items.length) return 'sem itens';
      const mine = items.findIndex((i) => /example\.evls/.test(i.t));
      await ev(`document.querySelectorAll('#problems-list .s-problem')[${mine}].click(), true`);
      await sleep(250);
      const sel = (await tabs()).find((t) => t.sel).name;
      const cur = await ev("document.getElementById('st-cursor').textContent");
      const ok = mine >= 0 && items[mine].line === '2' && Number(count) >= 1 && Number(tabErr) >= 1 && /\d/.test(st) && sel === 'example.evls' && /2:/.test(cur);
      return ok ? true : JSON.stringify({ items, count, tabErr, st, sel, cur });
    });

    await test('corrigir o erro tira o item da lista e o contador da aba; sem erros em nenhum arquivo, o contador volta a 0 e aparece "nenhum problema"', async () => {
      await setDoc('x = 1;\ny = (2);\ndisp(x + y)\n', 0);
      const gone = await waitFor("![...document.querySelectorAll('#problems-list .s-problem')].some((b) => /example/.test(b.textContent))", 5000);
      const badge = (await tabs()).find((t) => t.name === 'example.evls').err;
      await clickTab('aberto.m');
      await setDoc('w = 7;\ndisp(w)\n');
      if ((await tabs()).some((t) => t.name === 'filtro.m')) { await clickTab('filtro.m'); await setDoc('disp(1)\n'); await clickTab('aberto.m'); }
      const zero = await waitFor("document.getElementById('problems-count').textContent === '0'", 5000);
      const empty = await ev("!document.getElementById('problems-empty').hidden");
      return gone && badge === '' && zero && empty ? true : JSON.stringify({ gone, badge, zero, empty, left: await ev("[...document.querySelectorAll('#problems-list .s-problem')].map((b) => b.textContent)") });
    });

    await test('Avisos: um script que gera cada diagnóstico aparece no editor (ondulado/pontilhado) e no painel, com ícones e contadores separados; clicar leva à linha', async () => {
      const SRC = 'n = 5;\nfor k = 1:n\n  y(k) = k;\nend\nsum = 2;\nw = foo + 1;\nunused = 3;\ndisp(w + sum)\n';
      await setDoc(SRC, 0);
      if ((await ev("document.getElementById('problems-toggle').getAttribute('aria-expanded')")) !== 'true') await click('problems-toggle');
      const got = await waitFor("document.querySelectorAll('#problems-list .s-problem-warning').length >= 2 && document.querySelectorAll('#problems-list .s-problem-info').length >= 1", 6000);
      const items = await ev("[...document.querySelectorAll('#problems-list .s-problem')].map((b) => ({ sev: b.dataset.severity, code: b.dataset.code, line: b.dataset.line, icon: b.querySelector('.s-problem-icon').textContent }))");
      const codes = [...new Set(items.map((i) => i.code))].sort().join(',');
      const icons = new Set(items.map((i) => i.icon));
      const counts = await ev("({ e: document.getElementById('problems-count').textContent, w: document.getElementById('problems-warn').textContent, i: document.getElementById('problems-info').textContent, wHidden: document.getElementById('problems-warn').hidden })");
      await waitFor(`${SH}.querySelectorAll('.cm-lintRange-warning').length >= 2 && ${SH}.querySelectorAll('.cm-lintRange-info').length >= 1`, 6000);
      const marks = await ev(`({ warn: ${SH}.querySelectorAll('.cm-lintRange-warning').length, info: ${SH}.querySelectorAll('.cm-lintRange-info').length })`);
      const deco = await ev(`getComputedStyle(${SH}.querySelector('.cm-lintRange-warning')).textDecorationLine + '|' + getComputedStyle(${SH}.querySelector('.cm-lintRange-warning')).textDecorationStyle`);
      const goto = items.findIndex((i) => i.code === 'undefinedBeforeUse');
      await ev(`document.querySelectorAll('#problems-list .s-problem')[${goto}].click(), true`);
      await sleep(250);
      const cur = await ev("document.getElementById('st-cursor').textContent");
      const ok = got && codes === 'growInLoop,protectedName,undefinedBeforeUse,unusedVariable' && icons.size === 3 && counts.e === '1' && counts.w === '2' && Number(counts.i) >= 1 && !counts.wHidden
        && marks.warn >= 2 && marks.info >= 1 && /underline\|wavy/.test(deco) && /6:1/.test(cur);
      return ok ? true : JSON.stringify({ got, items, counts, marks, deco, cur });
    });

    await test('Avisos: ocultar as dicas tira os infos do painel e do editor, é guardado e volta ao reabrir; aviso na aba usa o selo amarelo', async () => {
      const badge = (await tabs()).find((t) => t.sel);
      const warnBadge = await ev("document.querySelector('#filetabs .s-ftab[aria-selected=true] .s-ftab-warn')?.textContent || ''");
      await ev("document.getElementById('problems-info-toggle').click(), true");
      const hid = await waitFor("document.querySelectorAll('#problems-list .s-problem-info').length === 0 && document.getElementById('problems-info').hidden", 4000);
      const markGone = await waitFor(`${SH}.querySelectorAll('.cm-lintRange-info').length === 0`, 4000);
      const stored = await ev("localStorage.getItem('eevl-studio-problems-info')");
      const stillWarn = await ev("document.querySelectorAll('#problems-list .s-problem-warning').length");
      await ev("document.getElementById('problems-info-toggle').click(), true");
      const back = await waitFor("document.querySelectorAll('#problems-list .s-problem-info').length >= 1", 4000);
      const stored2 = await ev("localStorage.getItem('eevl-studio-problems-info')");
      const ok = hid && markGone && stored === '0' && stored2 === '1' && stillWarn === 2 && back && warnBadge === '2' && badge.err === '1';
      return ok ? true : JSON.stringify({ hid, markGone, stored, stored2, stillWarn, back, warnBadge, err: badge.err });
    });

    await test('Avisos: undefinedBeforeUse com a mensagem no idioma da página (en)', async () => {
      await setDoc('y = foo + 1;\ndisp(y)\n', 0);
      const has = await waitFor("[...document.querySelectorAll('#problems-list .s-problem')].some((b) => b.dataset.code === 'undefinedBeforeUse')", 6000);
      const text = await ev("document.querySelector('#problems-list .s-problem[data-code=undefinedBeforeUse]')?.textContent || ''");
      return has && /not a variable/.test(text) ? true : JSON.stringify({ has, text });
    });

    await test('Ctrl+I indenta o arquivo (só indentação) e Ctrl+Z desfaz num único passo', async () => {
      const SRC = 'if 1\n  a = 1;\n      b = 2;\nend\n';
      await setDoc(SRC, 0);
      await key('i', MOD.ctrl);
      await sleep(150);
      const out = await getDoc();
      const msg = await status();
      await key('z', MOD.ctrl);
      const back = await getDoc();
      return out === 'if 1\n    a = 1;\n    b = 2;\nend\n' && back === SRC && /2/.test(msg) ? true : JSON.stringify({ out, back, msg });
    });

    await test('Ctrl+I com seleção formata só as linhas selecionadas; erro de sintaxe não é formatado e avisa', async () => {
      const SRC = 'if 1\n  a = 1;\n      b = 2;\nend\n';
      const from = SRC.indexOf('  a'); const to = from + 5;
      await setDoc(SRC, from, to);
      await key('i', MOD.ctrl);
      const out = await getDoc();
      await setDoc('if 1\n  a = (1;\nend\n', 0);
      await key('i', MOD.ctrl);
      const same = await getDoc();
      const msg = await status();
      return out === 'if 1\n    a = 1;\n      b = 2;\nend\n' && same === 'if 1\n  a = (1;\nend\n' && /syntax/i.test(msg) ? true : JSON.stringify({ out, same, msg });
    });

    await test('fechar aba modificada pede confirmação (Cancelar mantém; OK fecha); fechar a última cria um arquivo vazio', async () => {
      await setDoc('k = 1;\n');
      await sleep(300);
      await ev('window.__confirm = false, true');
      const before = (await tabs()).length;
      await fileCmd('close');
      const kept = (await tabs()).length;
      await ev('window.__confirm = true, true');
      for (let n = before; n > 0; n--) await fileCmd('close');
      await sleep(200);
      const t = await tabs();
      const asked = await ev('window.__asked.length');
      const doc = await getDoc();
      return kept === before && t.length === 1 && asked >= 1 && /^untitled/.test(t[0].name) && doc === '' ? true : JSON.stringify({ before, kept, t, asked, doc });
    });

    await test('persistência com IndexedDB corrompido: sessão inválida não derruba a página, avisa e começa do exemplo', async () => {
      const names = await ev('indexedDB.databases().then((l) => l.map((d) => d.name))');
      const dbName = names.find((n) => n.startsWith('eevl-script-studio'));
      if (!dbName) return `sem banco: ${names}`;
      await ev(`new Promise((ok, bad) => { const r = indexedDB.open(${JSON.stringify(dbName)}); r.onsuccess = () => { const tx = r.result.transaction('sessions', 'readwrite'); tx.objectStore('sessions').put('{"quebrado', 'session'); tx.oncomplete = () => { r.result.close(); ok(true); }; tx.onerror = () => bad(tx.error); }; r.onerror = () => bad(r.error); })`);
      const ok0 = await load();
      if (!ok0) return 'a página não montou';
      const t = await tabs();
      const msg = await status();
      const csp = await ev('window.__csp');
      return t.length === 1 && t[0].name === 'example.evls' && /corrupt/i.test(msg) && !csp.length ? true : JSON.stringify({ t, msg, csp });
    });

    await test('sem violações da CSP e sem erros de página durante os fluxos de arquivos', async () => {
      const csp = await ev('window.__csp');
      const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
      return !csp.length && !errs.length ? true : JSON.stringify({ csp, errs: errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text) });
    });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return results;
}
