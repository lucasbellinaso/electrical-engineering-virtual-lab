// Verificação do menu de contexto compartilhado (context-menu.js) e da mensagem com Desfazer (undo-toast.js) em Chrome real,
// usada por scripts/check-script-studio-browser.mjs (--only-ctxmenu). Os módulos são carregados por import() dinâmico na página
// real do EEVL Scripts (ainda não há menus ligados às abas): teclado, Esc, foco de retorno, setas ←/→, clique fora, posição e Desfazer.
// Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runContextMenuChecks({ cdp, events, base }) {
  const results = [];
  const record = (name, ok, detail = '') => (process.env.CTXDEBUG && console.log(ok ? 'ok' : 'NOT ok', name, detail), results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) }));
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
    const codes = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Escape: 27, Enter: 13, Home: 36, End: 35, F10: 121, ContextMenu: 93 };
    const b = { key: k, code: k, windowsVirtualKeyCode: codes[k] || 0, ...extra };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...b });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await sleep(40);
  };
  const focusedId = () => ev("document.activeElement && (document.activeElement.dataset.id || document.activeElement.id) || ''");
  const menuOpen = () => ev("!!document.querySelector('.s-ctx')");

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});" });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/script-studio/index.html` });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('a página monta', false, 'não montou'); return results; }

  // Fixture: faixa de "abas" ligada ao menu por bindContextMenu, mais um botão fora dela.
  await ev(`(async () => {
    const m = await import('/experiments/script-studio/context-menu.js');
    window.__m = m; window.__log = [];
    document.getElementById('__fx')?.remove();
    const box = document.createElement('div'); box.id = '__fx'; box.style.cssText = 'position:fixed;left:100px;top:300px;z-index:10';
    box.innerHTML = '<button id="t1" class="fx" tabindex="0">aba1</button> <button id="t2" class="fx" tabindex="0">aba2</button> <button id="outside">fora</button>';
    document.body.append(box);
    window.__unbind = m.bindContextMenu(box, '.fx', (t) => ({ title: 'nome-completo-' + t.id, items: [
      { id: 'arrows', arrows: { left: { id: 'left', label: 'Mover para a esquerda', disabled: true }, right: { id: 'right', label: 'Mover para a direita', onSelect: () => __log.push('right') } } },
      { id: 'save', label: 'Salvar', hint: 'Ctrl+S', onSelect: () => __log.push('save:' + t.id) },
      { id: 'off', label: 'Desativado', disabled: true, disabledTip: 'não agora', onSelect: () => __log.push('off') },
      { separator: true },
      { id: 'close', label: 'Fechar', danger: true, onSelect: () => __log.push('close:' + t.id) },
    ] }));
    return true; })()`);
  const sel = (q) => `document.querySelector(${JSON.stringify(q)})`;

  // Shift+F10 abre; foco no primeiro item ativo (a linha de setas, lado ativo = direito)
  await ev("document.getElementById('t1').focus(), true");
  await key('F10', { modifiers: 8 });
  record('Shift+F10 abre o menu com role=menu e aria-label = título', await waitFor("!!document.querySelector('.s-ctx[role=menu][aria-label=\"nome-completo-t1\"]')", 3000));
  record('primeiro foco no botão ativo da linha de setas', (await focusedId()) === 'right', await focusedId());
  record('itens têm role=menuitem; título não focável; desativado com aria-disabled e dica', await ev(`(() => { const m = document.querySelector('.s-ctx'); const t = m.querySelector('.s-ctx-title'); const d = m.querySelector('[data-id=off]');
    return m.querySelectorAll("[role=menuitem]").length === 5 && t.tabIndex < 0 && !t.matches('button,[tabindex]') && d.getAttribute('aria-disabled') === 'true' && d.title === 'não agora' && !!m.querySelector('[role=separator]'); })()`));
  record('dentro da viewport', await ev(`(() => { const r = document.querySelector('.s-ctx').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`));
  await key('ArrowDown'); record('↓ vai a Salvar', (await focusedId()) === 'save', await focusedId());
  await key('ArrowDown'); record('↓ pula desativado e separador (vai a Fechar)', (await focusedId()) === 'close', await focusedId());
  await key('ArrowDown'); record('↓ circular volta à linha de setas', (await focusedId()) === 'right', await focusedId());
  await key('ArrowLeft'); record('← na linha de setas com o outro lado desativado mantém o foco', (await focusedId()) === 'right', await focusedId());
  await key('End'); record('End vai ao último ativo', (await focusedId()) === 'close', await focusedId());
  await key('Home'); record('Home vai ao primeiro ativo', (await focusedId()) === 'right', await focusedId());
  await key('Escape');
  record('Esc fecha e devolve o foco à aba de origem', !(await menuOpen()) && (await focusedId()) === 't1', await focusedId());

  // Tecla ContextMenu; Enter ativa depois de fechar e devolver o foco
  await ev("document.getElementById('t2').focus(), true");
  await key('ContextMenu');
  await waitFor("!!document.querySelector('.s-ctx')", 3000);
  await key('ArrowDown'); await key('Enter');
  record('Enter ativa o item (onSelect roda), fecha e devolve o foco', !(await menuOpen()) && JSON.stringify(await ev('__log')) === '["save:t2"]' && (await focusedId()) === 't2', JSON.stringify(await ev('__log')) + ' ' + await focusedId());

  // Mouse: botão direito (evento contextmenu real), clique em item, clique fora, rolagem
  const center = async (id) => JSON.parse(await ev(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
  const mouse = async (type, p, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1, ...extra });
  const c1 = await center('t1');
  await mouse('mousePressed', c1, { button: 'right', buttons: 2 }); await mouse('mouseReleased', c1, { button: 'right', buttons: 0 });
  record('botão direito abre o menu', await waitFor("!!document.querySelector('.s-ctx')", 3000));
  record('abertura pelo mouse não rouba foco para um item (foco no menu)', await ev("document.activeElement === document.querySelector('.s-ctx')"));
  const it = JSON.parse(await ev(`(() => { const r = document.querySelector('[data-id=save]').getBoundingClientRect(); return JSON.stringify({ x: r.left + 10, y: r.top + r.height / 2 }); })()`));
  await mouse('mousePressed', it); await mouse('mouseReleased', it); await sleep(80);
  record('clique no item ativa e fecha', !(await menuOpen()) && JSON.parse(await ev('JSON.stringify(__log)')).pop() === 'save:t1');
  await mouse('mousePressed', c1, { button: 'right', buttons: 2 }); await mouse('mouseReleased', c1, { button: 'right', buttons: 0 });
  await waitFor("!!document.querySelector('.s-ctx')", 3000);
  const dis = JSON.parse(await ev(`(() => { const r = document.querySelector('[data-id=off]').getBoundingClientRect(); return JSON.stringify({ x: r.left + 10, y: r.top + r.height / 2 }); })()`));
  const before = await ev('__log.length'); await mouse('mousePressed', dis); await mouse('mouseReleased', dis); await sleep(80);
  record('clique em item desativado não ativa nem fecha', (await menuOpen()) && (await ev('__log.length')) === before);
  const out = { x: 900, y: 600 }; await mouse('mousePressed', out); await mouse('mouseReleased', out); await sleep(80);
  record('clique fora fecha', !(await menuOpen()));
  // Posicionamento perto da borda inferior/direita: inverte e cabe
  await mouse('mousePressed', { x: 1360, y: 765 }, { button: 'right', buttons: 2 }); await mouse('mouseReleased', { x: 1360, y: 765 }, { button: 'right', buttons: 0 });
  // (fora da faixa, não há menu; abre manualmente na mesma posição)
  await ev("(() => { __m.openContextMenu({ title: 'canto', x: 1360, y: 765, items: [{ id: 'a', label: 'A', onSelect() {} }, { id: 'b', label: 'B', onSelect() {} }] }); return true; })()");
  record('no canto da viewport o menu inverte e cabe', await ev(`(() => { const r = document.querySelector('.s-ctx').getBoundingClientRect(); return r.right <= 1366 && r.bottom <= 768 && r.left < 1360 && r.top < 765; })()`));
  await ev('window.dispatchEvent(new Event("resize")), true');
  record('redimensionar fecha', !(await menuOpen()));
  await ev("(() => { __m.openContextMenu({ title: 'x', x: 50, y: 50, items: [{ id: 'a', label: 'A', onSelect() {} }] }); return true; })()");
  await ev("(() => { __m.openContextMenu({ title: 'y', x: 60, y: 60, items: [{ id: 'b', label: 'B', onSelect() {} }] }); return true; })()");
  record('um menu aberto por vez', (await ev("document.querySelectorAll('.s-ctx').length")) === 1 && (await ev("document.querySelector('.s-ctx').getAttribute('aria-label')")) === 'y');
  await ev("(() => { document.dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('scroll')); return true; })()");
  record('rolagem fecha', !(await menuOpen()));

  // Toque longo (eventos de ponteiro sintéticos de toque): abre depois de ~500 ms; mover > 8 px cancela
  const touch = async (type, p) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
  await touch('touchStart', c1); await sleep(300);
  record('toque longo não abre antes de 500 ms', !(await menuOpen()));
  await sleep(450);
  record('toque longo abre depois de ~500 ms', await menuOpen());
  await touch('touchEnd', c1); await sleep(100);
  await key('Escape'); await ev('__m.closeContextMenu(), true');
  await touch('touchStart', c1); await touch('touchMove', { x: c1.x + 20, y: c1.y }); await sleep(700);
  record('toque longo com movimento > 8 px não abre', !(await menuOpen()));
  await touch('touchEnd', c1);

  // Mensagem com Desfazer
  await ev(`(async () => { const u = await import('/experiments/script-studio/undo-toast.js'); window.__u = u; window.__ul = [];
    u.showUndo({ text: 'a.evls fechado.', undoLabel: 'Desfazer', onUndo: () => __ul.push('1') }); return true; })()`);
  record('mensagem Desfazer: texto em role=status e botão', await ev("!!document.querySelector('.s-undo [role=status]') && document.querySelector('.s-undo-btn').textContent === 'Desfazer' && document.querySelector('.s-undo').textContent.includes('a.evls fechado.')"));
  await ev("__u.showUndo({ text: 'b fechado.', undoLabel: 'Desfazer', onUndo: () => __ul.push('2') }), true");
  record('nova mensagem substitui a anterior (uma pendente)', (await ev("document.querySelectorAll('.s-undo').length")) === 1);
  await ev("document.querySelector('.s-undo-btn').click(), true");
  record('botão Desfazer chama só o onUndo da pendente e some', JSON.stringify(await ev('__ul')) === '["2"]' && !(await ev("!!document.querySelector('.s-undo')")));
  await ev("__u.showUndo({ text: 'c', onUndo: () => __ul.push('3'), ms: 300 }), true");
  await sleep(500);
  record('expira sozinha', !(await ev("!!document.querySelector('.s-undo')")));

  const csp = await ev('JSON.stringify(window.__csp)');
  record('sem violações de CSP', csp === '[]', csp);
  const errs = events.filter((e) => /error/i.test(e.level || e.type || '') && !/favicon/.test(JSON.stringify(e)));
  record('sem erros no console', errs.length === 0, JSON.stringify(errs).slice(0, 300));
  return results;
}
