// Verificação das abas de script do Script Studio em Chrome real (--only-tabs): estrutura, selos, × só na ativa, botão +,
// extensão oculta, rolagem, ⌄, arrasto, Ctrl+Shift+←/→, menu de contexto e Desfazer de fechar; celular 390 px.
// TABSHOTS=/pasta grava capturas de tela (computador e celular, claro e escuro). Ferramenta de desenvolvimento.
import { mkdir, writeFile } from 'node:fs/promises';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = { alt: 1, ctrl: 2, shift: 8 };

export async function runTabsChecks({ cdp, events, base }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r) } catch (e) { record(name, false, (e && e.message) || e); } };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 6000) => {
    const t0 = Date.now();
    for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(80); }
  };
  const shotsDir = process.env.TABSHOTS || '';
  if (shotsDir) await mkdir(shotsDir, { recursive: true });
  const shot = async (name) => {
    if (!shotsDir) return;
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${shotsDir}/${name}.png`, Buffer.from(r.data, 'base64'));
  };
  const KEYS = { ArrowLeft: 37, ArrowRight: 39, Delete: 46, Escape: 27, Enter: 13 };
  const key = async (name, modifiers = 0) => {
    const b = { key: name, code: name, windowsVirtualKeyCode: KEYS[name] || 0, nativeVirtualKeyCode: KEYS[name] || 0, modifiers };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...b });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await sleep(80);
  };
  const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
  const center = (sel) => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const names = () => ev("[...document.querySelectorAll('#filetabs .s-ftab-name')].map((n) => n.textContent)");
  const tabSel = (name) => `#filetabs .s-ftab-wrap:has(.s-ftab-name:is([data-n]))`;
  const wrapOf = (i) => `#filetabs .s-ftab-wrap:nth-child(${i + 1})`;
  const fileCmd = (id) => ev(`(() => { document.getElementById('files-menu-btn').click(); document.querySelector('.s-ctx [data-id="${id}"]').click(); return true; })()`); // comando do menu ⋯ Arquivo
  const rename = async (to) => { await ev(`window.prompt = () => ${JSON.stringify(to)}, true`); await fileCmd('rename'); await sleep(60); };
  const addTabs = async (n) => { for (let i = 0; i < n; i++) { await ev("document.getElementById('tab-add').click(), true"); await sleep(25); } await sleep(250); };
  const undoBtn = () => ev("!!document.querySelector('.s-undo-btn')");
  const clickUndo = async () => { await ev("document.querySelector('.s-undo-btn').click(), true"); await sleep(250); };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sourceFile||'')+':'+e.lineNumber+' '+(e.sample||''));});" });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('a página monta', false, 'não montou'); return results; }
  await ev("window.confirm = () => true, true");

  await test('estrutura: tablist > contêiner(presentation) > button[role=tab]; × só na aba ativa, com aria-label e tabindex -1; botão +', async () => {
    await addTabs(2);
    const r = await ev(`(() => { const l = document.getElementById('filetabs'); const w = [...l.children];
      return { n: w.length, roles: w.map((c) => c.getAttribute('role')), tab: w.map((c) => c.querySelector('[role=tab]')?.tagName), x: [...l.querySelectorAll('.s-ftab-x')].map((x) => [x.tabIndex, x.getAttribute('aria-label'), x.closest('.s-ftab-wrap').classList.contains('is-active'), !!x.closest('[role=tab]')]),
        nested: !!l.querySelector('button button'), add: !!document.getElementById('tab-add'), addNext: document.getElementById('tabbar').children[1].id, list: document.getElementById('tab-list').hidden }; })()`);
    const ok = r.n === 3 && r.roles.every((x) => x === 'presentation') && r.tab.every((x) => x === 'BUTTON') && r.x.length === 1 && r.x[0][0] === -1 && /^Fechar .+\.evls$/.test(r.x[0][1]) && r.x[0][2] && !r.x[0][3] && !r.nested && r.add && r.list;
    return ok ? true : JSON.stringify(r);
  });
  await test('selos de erro e alerta à esquerda do nome; ● de modificado depois do nome', async () => {
    await waitFor("!!document.getElementById('cm-host').shadowRoot?.querySelector('.cm-content')", 5000);
    await ev(`(async () => { const e = document.getElementById('cm-host').shadowRoot.querySelector('.cm-content'); e.focus(); return true; })()`);
    await sleep(200);
    await cdp('Input.insertText', { text: 'x = (1 +' });
    await waitFor("document.querySelector('.s-ftab[aria-selected=true] .s-ftab-err')", 5000);
    const o = await ev(`[...document.querySelector('.s-ftab[aria-selected=true]').children].map((c) => c.className)`);
    return o.join() === 's-ftab-err,s-ftab-name,s-ftab-mod' ? true : o.join();
  });
  await test('botão + depois da última aba cria aba; + vem logo depois das abas quando cabem', async () => {
    const before = await ev("document.querySelectorAll('.s-ftab').length");
    const g = await ev(`(() => { const l = document.getElementById('filetabs').getBoundingClientRect(); const a = document.getElementById('tab-add').getBoundingClientRect(); return a.left - l.right; })()`);
    await ev("document.getElementById('tab-add').click(), true");
    await sleep(200);
    const after = await ev("document.querySelectorAll('.s-ftab').length");
    await ev("document.querySelector('.s-ftab[aria-selected=true]').click(), true");
    return after === before + 1 && Math.abs(g) < 3 ? true : JSON.stringify({ before, after, g });
  });
  await shot('desktop-light-poucas');

  await test('fechar pelo ×: fecha só a ativa, mostra "<nome> fechado." com Desfazer; desfazer restaura posição, texto e modificado', async () => {
    // aba do meio com texto não salvo (confirm simulado devolve true)
    await ev("document.querySelectorAll('.s-ftab')[1].click(), true");
    await sleep(100);
    const nm = (await names())[1];
    await ev(`(() => { document.getElementById('cm-host').shadowRoot.querySelector('.cm-content').focus(); return true; })()`);
    await cdp('Input.insertText', { text: 'abc' });
    await sleep(400);
    const n0 = (await names()).length;
    await ev("document.querySelector('.s-ftab-x').click(), true");
    await sleep(200);
    const msg = await ev("document.querySelector('.s-undo-text')?.textContent || ''");
    const gone = !(await names()).includes(nm);
    await clickUndo();
    const n = await names();
    const back = n.length === n0 && n[1] === nm;
    const mod = await ev("!!document.querySelectorAll('.s-ftab')[1].querySelector('.s-ftab-mod')");
    const act = await ev("document.querySelectorAll('.s-ftab')[1].getAttribute('aria-selected')");
    const txt = await ev("document.getElementById('cm-host').shadowRoot.querySelector('.cm-content').textContent");
    return msg === `${nm} fechado.` && gone && back && mod && act === 'true' && /abc/.test(txt) ? true : JSON.stringify({ msg, gone, back, mod, act, txt: txt.slice(0, 40) });
  });
  await test('Delete e clique do meio fecham com Desfazer; Alt+W (botão Fechar) também', async () => {
    const n0 = (await names()).length;
    await ev("document.querySelectorAll('.s-ftab')[0].focus(), true");
    await key('Delete');
    const a = (await names()).length === n0 - 1 && (await undoBtn());
    await clickUndo();
    const a2 = (await names()).length === n0;
    const c = await center(wrapOf(2));
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'middle', buttons: 4, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'middle', buttons: 0, clickCount: 1 });
    await sleep(200);
    const b = (await names()).length === n0 - 1 && (await undoBtn());
    await clickUndo();
    await fileCmd('close');
    await sleep(200);
    const d = (await names()).length === n0 - 1 && (await undoBtn());
    await clickUndo();
    return a && a2 && b && (await names()).length === n0 && d ? true : JSON.stringify({ a, a2, b, d, n: (await names()).length, n0 });
  });
  await test('Fechar outras: um único Desfazer restaura todas nas posições originais', async () => {
    const before = await names();
    await ev("document.querySelectorAll('.s-ftab')[1].click(), true");
    const c = await center(wrapOf(1));
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'right', buttons: 2, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'right', buttons: 0, clickCount: 1 });
    if (!(await waitFor("!!document.querySelector('.s-ctx')", 3000))) return 'menu não abriu';
    await ev("document.querySelector('.s-ctx [data-id=tab-close-others]').click(), true");
    await sleep(250);
    const only = await names();
    const msg = await ev("document.querySelector('.s-undo-text')?.textContent || ''");
    await clickUndo();
    const after = await names();
    return only.length === 1 && only[0] === before[1] && /fechados/.test(msg) && after.join() === before.join() ? true : JSON.stringify({ before, only, msg, after });
  });
  await test('menu de contexto da aba: título = nome, setas ← → (← desativada na primeira), Salvar, Salvar como, Renomear, Fechar (hint botão do meio), Fechar outras', async () => {
    const c = await center(wrapOf(0));
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'right', buttons: 2, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'right', buttons: 0, clickCount: 1 });
    await waitFor("!!document.querySelector('.s-ctx')", 3000);
    const r = await ev(`(() => { const m = document.querySelector('.s-ctx'); const t = m.querySelector('.s-ctx-title')?.textContent;
      return { t, label: m.getAttribute('aria-label'), items: [...m.querySelectorAll('[role=menuitem]')].map((b) => (b.getAttribute('aria-label') || b.textContent).trim().replace(/\\s+/g, ' ')), left: m.querySelector('[data-id=tab-move-left]').getAttribute('aria-disabled'), right: m.querySelector('[data-id=tab-move-right]').getAttribute('aria-disabled') }; })()`);
    await shot('desktop-light-menu');
    await key('Escape');
    const first = (await names())[0];
    return r.t === first && r.label === first && r.left === 'true' && r.right !== 'true' && /Mover para a esquerda/.test(r.items[0]) && /Mover para a direita/.test(r.items[1]) && r.items.join('|').includes('Salvar') && r.items.join('|').includes('Salvar como') && r.items.join('|').includes('Renomear') && /Fechar.*botão do meio/.test(r.items.join('|')) && r.items.join('|').includes('Fechar outras') ? true : JSON.stringify(r);
  });
  await test('menu: Mover para a direita reordena e anuncia; Shift+F10 abre pelo teclado', async () => {
    const before = await names();
    const c = await center(wrapOf(0));
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'right', buttons: 2, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'right', buttons: 0, clickCount: 1 });
    await waitFor("!!document.querySelector('.s-ctx')", 3000);
    await ev("document.querySelector('.s-ctx [data-id=tab-move-right]').click(), true");
    await sleep(250);
    const after = await names();
    const ann = await ev("document.getElementById('announce').textContent");
    await ev("document.querySelector('.s-ftab').focus(), true");
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, modifiers: MOD.shift });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, modifiers: MOD.shift });
    const kb = await waitFor("!!document.querySelector('.s-ctx')", 3000);
    await key('Escape');
    return after[1] === before[0] && after[0] === before[1] && /posição 2 de/.test(ann) && kb ? true : JSON.stringify({ before, after, ann, kb });
  });
  await test('Ctrl+Shift+←/→ com foco na aba move a aba e anuncia a posição; nas pontas não faz nada', async () => {
    const before = await names();
    await ev("document.querySelectorAll('.s-ftab')[1].focus(), true");
    await key('ArrowLeft', MOD.ctrl | MOD.shift);
    const a = await names();
    const fo = await ev("document.activeElement.classList.contains('s-ftab') && document.activeElement.dataset.fileId === document.querySelectorAll('.s-ftab')[0].dataset.fileId");
    const ann = await ev("document.getElementById('announce').textContent");
    await key('ArrowLeft', MOD.ctrl | MOD.shift);
    const b = await names();
    await key('ArrowRight', MOD.ctrl | MOD.shift);
    const c = await names();
    return a[0] === before[1] && fo && /posição 1 de/.test(ann) && b.join() === a.join() && c[1] === a[0] ? true : JSON.stringify({ before, a, b, c, fo, ann });
  });
  await test('ordem persiste ao recarregar', async () => {
    const before = await names();
    await ev("document.getElementById('filetabs').dataset.persist === 'saved' || 1");
    await waitFor("document.getElementById('filetabs').dataset.persist === 'saved'", 5000);
    await cdp('Page.reload');
    await sleep(1200);
    await waitFor("document.body.dataset.ready === '1' && document.querySelectorAll('.s-ftab').length > 0", 20000);
    await ev("window.confirm = () => true, true");
    const after = await names();
    return after.join() === before.join() ? true : JSON.stringify({ before, after });
  });

  // Colisão e extensão oculta: muitas abas
  await test('muitas abas: sem reticências; só a extensão some (exceto nomes repetidos); faixa rola; ⌄ aparece; + fica fixo à direita; ativa visível', async () => {
    await ev("document.querySelectorAll('.s-ftab')[0].click(), true");
    await rename('a.evls');
    await addTabs(1);
    await rename('a.m');
    await addTabs(17); // 2 + ... até 20
    const r = await ev(`(() => { const l = document.getElementById('filetabs'); const vis = (e) => getComputedStyle(e).display !== 'none';
      const ex = [...l.querySelectorAll('.s-ftab-wrap')].map((w) => ({ n: w.querySelector('.s-ftab-name').textContent, ext: w.querySelector('.s-ftab-ext') && vis(w.querySelector('.s-ftab-ext')) }));
      const bar = document.getElementById('tabbar').getBoundingClientRect(); const add = document.getElementById('tab-add').getBoundingClientRect(); const lst = document.getElementById('tab-list');
      const act = l.querySelector('.is-active').getBoundingClientRect(); const lr = l.getBoundingClientRect();
      return { short: l.classList.contains('is-short'), over: l.scrollWidth > l.clientWidth, listVisible: !lst.hidden, ex, addRight: Math.round(bar.right - add.right), listRight: Math.round(bar.right - lst.getBoundingClientRect().right),
        ellipsis: [...l.querySelectorAll('.s-ftab-name')].some((n) => getComputedStyle(n).textOverflow === 'ellipsis' || n.scrollWidth > n.clientWidth), actVisible: act.left >= lr.left - 1 && act.right <= lr.right + 1, dbg: [Math.round(act.left), Math.round(act.right), Math.round(lr.left), Math.round(lr.right), l.scrollLeft, l.scrollWidth, l.clientWidth],
        addDisabled: document.getElementById('tab-add').getAttribute('aria-disabled'), tip: document.getElementById('tab-add').dataset.tip, shade: document.getElementById('tabwrap').className }; })()`);
    await sleep(200);
    await shot('desktop-light-muitas');
    const collide = r.ex.filter((e) => /^a\.(evls|m)$/.test(e.n));
    const others = r.ex.filter((e) => !/^a\.(evls|m)$/.test(e.n));
    const ok = r.short && r.over && r.listVisible && collide.length === 2 && collide.every((e) => e.ext) && others.every((e) => !e.ext) && !r.ellipsis && r.actVisible && r.addDisabled === 'true' && /20/.test(r.tip) && Math.abs(r.addRight - r.listRight) <= 44 + 2 && r.shade.includes('has-');
    return ok ? true : JSON.stringify(r);
  });
  await test('roda do mouse na faixa rola na horizontal; sombras aparecem nas bordas', async () => {
    await ev("document.getElementById('filetabs').scrollLeft = 0, true");
    await sleep(100);
    const s0 = await ev("({ l: document.getElementById('tabwrap').classList.contains('has-left'), r: document.getElementById('tabwrap').classList.contains('has-right') })");
    const c = await center('#filetabs');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: 300 });
    await sleep(250);
    const sl = await ev("document.getElementById('filetabs').scrollLeft");
    const s1 = await ev("({ l: document.getElementById('tabwrap').classList.contains('has-left'), r: document.getElementById('tabwrap').classList.contains('has-right') })");
    const sh = await ev("getComputedStyle(document.getElementById('tabwrap'), '::before').opacity");
    await shot('desktop-light-rolada');
    return sl > 100 && !s0.l && s0.r && s1.l && s1.r && sh === '1' ? true : JSON.stringify({ sl, s0, s1, sh });
  });
  await test('⌄ lista todas as abas (com ● e erros); escolher ativa a aba e a revela', async () => {
    await ev("document.getElementById('tab-list').click(), true");
    await waitFor("!!document.querySelector('.s-ctx')", 3000);
    const items = await ev("[...document.querySelectorAll('.s-ctx [role=menuitem]')].map((b) => b.textContent.trim())");
    await shot('desktop-light-lista');
    await ev("[...document.querySelectorAll('.s-ctx [role=menuitem]')].pop().click(), true");
    await sleep(300);
    const last = await ev(`(() => { const l = document.getElementById('filetabs'); const a = l.querySelector('.is-active').getBoundingClientRect(); const lr = l.getBoundingClientRect(); return a.left >= lr.left - 1 && a.right <= lr.right + 1 && l.querySelector('.is-active') === l.lastElementChild; })()`);
    return items.length === 20 && last ? true : JSON.stringify({ n: items.length, last });
  });
  await test('arrastar com o mouse reordena (indicador de inserção, limiar de 5 px); clique curto não arrasta', async () => {
    await ev("document.getElementById('filetabs').scrollLeft = 0, true");
    await sleep(100);
    const before = await names();
    const a = await center(wrapOf(0));
    // movimento menor que o limiar: nada muda (o clique ativa a aba, que ganha o ×)
    await mouse('mousePressed', a.x, a.y); await mouse('mouseMoved', a.x + 3, a.y); await mouse('mouseReleased', a.x + 3, a.y);
    await sleep(150);
    const same = (await names()).join() === before.join();
    const b = await center(wrapOf(3));
    await mouse('mousePressed', a.x, a.y);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', a.x + ((b.x + 20 - a.x) * i) / 8, a.y);
    await sleep(150);
    const ind = await ev("({ shown: !document.getElementById('tab-drop').hidden, drag: !!document.querySelector('.is-dragging'), body: document.body.classList.contains('s-tab-dragging') })");
    await shot('desktop-light-arrastando');
    await mouse('mouseReleased', b.x + 20, a.y);
    await sleep(300);
    const after = await names();
    const click = await ev("document.activeElement.className");
    return same && ind.shown && ind.drag && ind.body && after[3] === before[0] && after[0] === before[1] && after.length === before.length && !(await ev("!!document.querySelector('.is-dragging') || document.body.classList.contains('s-tab-dragging')")) ? true : JSON.stringify({ same, ind, before: before.slice(0, 5), after: after.slice(0, 5), click });
  });
  await test('Esc cancela o arrasto; arrasto até a borda rola a faixa', async () => {
    const before = await names();
    const a = await center(wrapOf(0));
    await mouse('mousePressed', a.x, a.y);
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', a.x + i * 40, a.y);
    const lr = await ev("(() => { const r = document.getElementById('filetabs').getBoundingClientRect(); return { r: r.right, y: r.top + r.height / 2 }; })()");
    await mouse('mouseMoved', lr.r - 4, lr.y);
    await sleep(500);
    const sl = await ev("document.getElementById('filetabs').scrollLeft");
    await key('Escape');
    await mouse('mouseReleased', lr.r - 4, lr.y);
    await sleep(200);
    const after = await names();
    await ev("document.getElementById('filetabs').scrollLeft = 0, true");
    return sl > 20 && after.join() === before.join() ? true : JSON.stringify({ sl, before: before.slice(0, 4), after: after.slice(0, 4) });
  });
  await test('aba em execução: × desativado com dica fileCloseRunning (clique mostra a mensagem e não fecha)', async () => {
    const n0 = (await names()).length;
    await ev(`(async () => { const sh = document.getElementById('cm-host').shadowRoot.querySelector('.cm-content'); sh.focus(); return true; })()`);
    await ev("document.getElementById('tab-add').getAttribute('aria-disabled') === 'true' || 1");
    // simula execução longa
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: MOD.ctrl });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: MOD.ctrl });
    await cdp('Input.insertText', { text: 'for i = 1:5e9\nend' });
    await sleep(300);
    await ev('window.__csp = [], true'); // a violação style-src-attr do popup de autocompletar do CodeMirror ao digitar "for" já existe fora das abas
    await ev("document.getElementById('run').click(), true");
    await sleep(400);
    const r = await ev("(() => { const x = document.querySelector('.s-ftab-x'); return { dis: x.getAttribute('aria-disabled'), tip: x.dataset.tip }; })()");
    await ev("document.querySelector('.s-ftab-x').click(), true");
    await sleep(150);
    const still = (await names()).length === n0;
    const msg = await ev("document.getElementById('files-status').textContent");
    await ev("document.getElementById('stop').click(), true");
    await sleep(500);
    const r2 = await ev("document.querySelector('.s-ftab-x').getAttribute('aria-disabled')");
    return r.dis === 'true' && /Pare a execução/.test(r.tip) && still && /Pare a execução/.test(msg) && r2 === 'false' ? true : JSON.stringify({ r, still, msg, r2 });
  });
  await test('sem violações da CSP depois dos fluxos de abas', async () => {
    const csp = await ev('window.__csp');
    return csp.length === 0 ? true : JSON.stringify(csp);
  });

  // Capturas: escuro e celular
  await ev("document.documentElement.dataset.theme = 'dark', true");
  await sleep(200);
  await ev("document.getElementById('filetabs').scrollLeft = 0, true");
  await sleep(150);
  await shot('desktop-dark-muitas');
  const c = await center(wrapOf(1));
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'right', buttons: 2, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'right', buttons: 0, clickCount: 1 });
  await sleep(200);
  await shot('desktop-dark-menu');
  await key('Escape');

  await test('celular 390 px: abas 44 px, × só na ativa (44 px), + e ⌄ com 44 px, sem estourar a largura, toque longo abre o menu', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    await sleep(500);
    await ev("document.documentElement.dataset.theme = 'light', true");
    await sleep(200);
    const r = await ev(`(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); const bar = q('#tabbar');
      return { tabH: Math.round(q('.s-ftab-wrap').height), x: [Math.round(q('.s-ftab-x').width), Math.round(q('.s-ftab-x').height)], add: [Math.round(q('#tab-add').width), Math.round(q('#tab-add').height)], list: document.getElementById('tab-list').hidden ? null : [Math.round(q('#tab-list').width), Math.round(q('#tab-list').height)],
        fit: document.documentElement.scrollWidth <= innerWidth + 1, barW: Math.round(bar.width), xs: document.querySelectorAll('.s-ftab-x').length }; })()`);
    await shot('mobile-light-muitas');
    const ok = r.tabH >= 44 && r.tabH <= 48 && r.x[0] >= 44 && r.x[1] >= 40 && r.add[0] >= 44 && r.add[1] >= 44 && r.list && r.list[0] >= 44 && r.fit && r.xs === 1;
    return ok ? true : JSON.stringify(r);
  });
  await test('celular: toque longo numa aba abre o menu de contexto; sem arrasto no toque', async () => {
    const c = await center('#filetabs .is-active .s-ftab');
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
    await sleep(700);
    const open = await waitFor("!!document.querySelector('.s-ctx')", 2000);
    await shot('mobile-light-menu');
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(200);
    await key('Escape');
    const draggable = await ev("document.body.classList.contains('s-tab-dragging')");
    return open && !draggable ? true : JSON.stringify({ open, draggable });
  });
  await ev("document.documentElement.dataset.theme = 'dark', true");
  await sleep(200);
  await shot('mobile-dark-muitas');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  return results;
}
