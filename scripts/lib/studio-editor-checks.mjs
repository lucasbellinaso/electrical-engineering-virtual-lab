// Verificações do editor CodeMirror do Script Studio em Chrome real (Chrome DevTools Protocol), usadas por
// scripts/check-script-studio-browser.mjs. Abre experiments/script-studio/index.html (CSP por <meta>), dirige o editor
// com eventos de teclado/mouse reais (Input.dispatchKeyEvent, Input.insertText) e confere o DOM do ShadowRoot.
// Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const KEYS = {
  Enter: { code: 'Enter', vk: 13, text: '\r' }, Tab: { code: 'Tab', vk: 9 }, Escape: { code: 'Escape', vk: 27 },
  F1: { code: 'F1', vk: 112 }, Backspace: { code: 'Backspace', vk: 8 }, ArrowDown: { code: 'ArrowDown', vk: 40 },
  ArrowRight: { code: 'ArrowRight', vk: 39 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 },
};
const letter = (ch) => ({ code: `Key${ch.toUpperCase()}`, vk: ch.toUpperCase().charCodeAt(0) });

export async function runEditorChecks({ cdp, events, base, lang = 'en', theme = 'light' }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, e && e.message || e); } };

  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const SH = "document.getElementById('cm-host').shadowRoot";
  const key = async (name, mods = 0) => {
    const k = KEYS[name] || letter(name);
    const base_ = { key: KEYS[name] ? name : name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: mods };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base_, ...(k.text && !mods ? { text: k.text } : {}) });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base_ });
    await sleep(40);
  };
  const type = async (text) => { await cdp('Input.insertText', { text }); await sleep(60); };
  const focus = () => ev(`${SH}.querySelector('.cm-content').focus(), true`);
  // Controle direto do EditorView (mesma instância de módulo do app: o import dinâmico usa a mesma URL).
  const withView = (body) => ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js');
    const view = EditorView.findFromDOM(${SH}.querySelector('.cm-editor')); ${body} })()`);
  const setDoc = (text, anchor) => withView(`view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: ${anchor === undefined ? `${JSON.stringify(text)}.length` : anchor} } }); view.focus(); return true;`);
  const getDoc = () => withView('return view.state.doc.toString();');
  const consoleText = () => ev("document.getElementById('console').textContent");
  const waitFor = async (expr, ms = 8000) => {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await ev(expr); } catch { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };
  const runAndWait = async (how) => {
    await ev("document.getElementById('console').textContent = ''; document.getElementById('clc') ; true");
    if (how === 'button') await ev("document.getElementById('run').click(), true");
    else await key('Enter', MOD.ctrl);
    return waitFor("!document.getElementById('run').disabled && /\\S/.test(document.getElementById('console').textContent)", 15000);
  };

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI+' '+(e.sample||''));});` });
  events.length = 0;
  const url = `${base}/experiments/script-studio/index.html`;
  await cdp('Page.navigate', { url });
  const mounted = await waitFor(`document.body.dataset.ready === '1' && !!(${SH} && ${SH}.querySelector('.cm-content'))`, 20000);

  await test('o editor CodeMirror monta no ShadowRoot (sem violações da CSP, sem erros de página)', async () => {
    if (!mounted) return 'o editor não montou';
    const csp = await ev('window.__csp');
    const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/favicon/.test(e.params.entry.url || '')));
    const hidden = await ev("document.getElementById('editor').hidden && document.getElementById('gutter').hidden && !document.getElementById('cm-host').hidden");
    if (csp.length) return `violações da CSP: ${JSON.stringify(csp)}`;
    if (errs.length) return `erros: ${errs.map((e) => e.params.entry?.text || e.params.exceptionDetails?.text).join('; ')}`;
    return hidden ? true : 'textarea de reserva visível com o CodeMirror ativo';
  });
  if (!mounted) return results;

  await test('texto inicial (exemplo) sem erros de sintaxe e com números de linha', async () => {
    const n = await ev(`${SH}.querySelectorAll('.cm-lineNumbers .cm-gutterElement').length`);
    await sleep(900);
    const bad = await ev(`${SH}.querySelectorAll('.cm-lintRange-error').length`);
    return n > 10 && bad === 0 ? true : `linhas=${n}, erros de lint=${bad}`;
  });

  await test('acessibilidade: rótulo do editor e do tabHint (aria-label/aria-description), sem armadilha de foco', async () => {
    const a = await ev(`(() => { const c = ${SH}.querySelector('.cm-content'); return [c.getAttribute('aria-label'), c.getAttribute('aria-description'), c.getAttribute('role'), c.getAttribute('aria-multiline')]; })()`);
    const want = { en: 'Script source code', 'pt-BR': 'Código do script', es: 'Código del script' }[lang];
    return a[0] === want && /Esc/.test(a[1]) && a[2] === 'textbox' && a[3] === 'true' ? true : JSON.stringify(a);
  });

  await test('digitar + Ctrl+Enter executa e escreve a saída esperada no console', async () => {
    await focus();
    await key('a', MOD.ctrl);
    await key('Backspace');
    await type('real r = 2;');
    await key('Enter');
    await type('τ = 2*π*r');
    const doc = await getDoc();
    if (doc !== 'real r = 2;\nτ = 2*π*r') return `texto digitado: ${JSON.stringify(doc)}`;
    const ok = await runAndWait('key');
    const out = await consoleText();
    return ok && /τ = 12\.566/.test(out) ? true : `saída: ${JSON.stringify(out)}`;
  });

  await test('o botão Run executa o texto do CodeMirror (variáveis no workspace)', async () => {
    await setDoc('velocidade = 3*4');
    const ok = await runAndWait('button');
    const out = await consoleText();
    const ws = await ev("document.getElementById('ws-body').textContent");
    return ok && /velocidade = 12/.test(out) && /velocidade/.test(ws) ? true : `saída: ${JSON.stringify(out)}`;
  });

  await test('destaque de sintaxe: real/varsize (declaração), π (constante), grego como identificador, palavra-chave, comentário', async () => {
    await setDoc('real x = 3;\nvarsize real v = [1 2];\nτ = π;\nfor k = 1:3\nend\ny = real(z);\n% nota\n%% section\n');
    await sleep(150);
    const colors = await ev(`(() => {
      const out = {}; const root = ${SH};
      for (const sp of root.querySelectorAll('.cm-line span')) { const t = sp.textContent; if (!(t in out)) out[t] = getComputedStyle(sp).color; }
      const lines = [...root.querySelectorAll('.cm-line')];
      const colorOf = (li, txt) => { const s = [...lines[li].querySelectorAll('span')].find((x) => x.textContent === txt); return s ? getComputedStyle(s).color : null; };
      return { decl: colorOf(0, 'real'), varsize: colorOf(1, 'varsize'), realDecl2: colorOf(1, 'real'), pi: colorOf(2, 'π'), tau: colorOf(2, 'τ'), kw: colorOf(3, 'for'), fnReal: colorOf(5, 'real'), comment: colorOf(6, '% nota'), section: colorOf(7, '%% section'), xvar: colorOf(0, 'x') };
    })()`);
    const typeC = 'rgb(11, 110, 79)';
    const checks = [
      ['real (declaração)', colors.decl === typeC], ['varsize', colors.varsize === typeC], ['varsize real', colors.realDecl2 === typeC],
      ['π constante', colors.pi === 'rgb(161, 83, 10)'], ['for', colors.kw === 'rgb(123, 63, 158)'],
      ['real(z) é função, não declaração', colors.fnReal !== typeC && colors.fnReal !== null],
      ['τ identificador (cor de variável)', colors.tau === null || (colors.tau !== typeC && colors.tau !== colors.kw)],
      ['comentário', colors.comment === 'rgb(0, 128, 0)'],
      ['seção', colors.section === 'rgb(0, 128, 0)'],
    ];
    const previousTheme = await ev('document.documentElement.dataset.theme');
    await ev("document.documentElement.dataset.theme = 'dark', true");
    const dark = await ev(`[...${SH}.querySelectorAll('.cm-line span')].filter(s => s.textContent.startsWith('%')).map(s => getComputedStyle(s).color)`);
    await ev(`document.documentElement.dataset.theme = ${JSON.stringify(previousTheme)}, true`);
    checks.push(['comentário e seção no escuro', dark.length === 2 && dark.every(c => c === 'rgb(119, 201, 122)')]);
    const bad = checks.filter((c) => !c[1]).map((c) => c[0]);
    return bad.length ? `falhou: ${bad.join(', ')} ${JSON.stringify(colors)}` : true;
  });

  await test('autocompletar: oferece uma função do registro (com a primeira forma como detalhe)', async () => {
    await setDoc('');
    await focus();
    await type('lins');
    const found = await waitFor(`[...${SH}.querySelectorAll('.cm-tooltip-autocomplete li')].some((li) => /linspace/.test(li.textContent))`, 4000);
    const li = await ev(`(() => { const x = [...${SH}.querySelectorAll('.cm-tooltip-autocomplete li')].find((l) => /linspace/.test(l.textContent)); return x ? x.textContent : ''; })()`);
    await key('Escape');
    return found && /=\s*linspace\(/.test(li) ? true : `lista: ${JSON.stringify(li)}`;
  });

  await test('autocompletar: variáveis do workspace atual e Enter/Tab aceitam', async () => {
    await setDoc('');
    await focus();
    await type('veloc');
    const found = await waitFor(`[...${SH}.querySelectorAll('.cm-tooltip-autocomplete li')].some((li) => /velocidade/.test(li.textContent))`, 4000);
    await sleep(200); // o CodeMirror ignora Enter/Tab nos primeiros 75 ms da lista (interactionDelay)
    await key('Enter');
    const doc = await getDoc();
    return found && doc === 'velocidade' ? true : `achou=${found} doc=${JSON.stringify(doc)}`;
  });

  await test('letras gregas: \\alp + Tab insere α; \\b + Enter NÃO aceita (A\\b continua A\\b)', async () => {
    await setDoc('');
    await focus();
    await type('\\alp');
    const open = await waitFor(`[...${SH}.querySelectorAll('.cm-tooltip-autocomplete li')].some((li) => /\\\\alpha/.test(li.textContent))`, 4000);
    await sleep(200);
    await key('Tab');
    const d1 = await getDoc();
    await setDoc('');
    await focus();
    await type('A\\b');
    await waitFor(`!!${SH}.querySelector('.cm-tooltip-autocomplete')`, 3000);
    await sleep(200);
    await key('Enter');
    const d2 = await getDoc();
    return open && d1 === 'α' && d2 === 'A\\b\n' ? true : `d1=${JSON.stringify(d1)} d2=${JSON.stringify(d2)} aberto=${open}`;
  });

  await test('paleta de letras gregas (botão π) insere no CodeMirror e devolve o foco ao editor', async () => {
    await setDoc('');
    await ev("document.getElementById('greek-editor').click(), true");
    await sleep(100);
    await ev("document.querySelector('#pal-lower .s-letter[data-ch=\"β\"]').click(), true");
    await sleep(100);
    const doc = await getDoc();
    const inEditor = await ev(`document.activeElement === document.getElementById('cm-host') && !!${SH}.activeElement`);
    await ev("document.getElementById('greek-editor').setAttribute('aria-expanded','false'), document.getElementById('greek-palette').hidden = true, true");
    return doc === 'β' && inEditor ? true : `doc=${JSON.stringify(doc)} foco=${inEditor}`;
  });

  await test('Esc com a paleta de letras aberta fecha só a paleta (o foco fica no editor)', async () => {
    await setDoc('x', 1);
    await ev("document.getElementById('greek-editor').click(), true");
    await sleep(100);
    const open = await ev("!document.getElementById('greek-palette').hidden");
    await focus();
    await key('Escape');
    const st = await ev(`({ palette: !document.getElementById('greek-palette').hidden, inEditor: document.activeElement === document.getElementById('cm-host') && !!${SH}.activeElement })`);
    return open && !st.palette && st.inEditor ? true : JSON.stringify({ open, st });
  });

  await test('lint ao vivo: erro de sintaxe marcado na linha certa (linha 2), com debounce', async () => {
    await setDoc('x = 1;\ny = (2 +;\nz = 3;\n');
    const before = await ev(`${SH}.querySelectorAll('.cm-lintRange-error').length`); // ainda não rodou (debounce)
    const found = await waitFor(`${SH}.querySelectorAll('.cm-lintRange-error').length > 0`, 4000);
    const lineIdx = await ev(`(() => { const r = ${SH}.querySelector('.cm-lintRange-error'); const line = r.closest('.cm-line'); return [...${SH}.querySelectorAll('.cm-line')].indexOf(line) + 1; })()`);
    const gutter = await ev(`!!${SH}.querySelector('.cm-lint-marker-error')`);
    return found && lineIdx === 2 && gutter ? true : `achou=${found} linha=${lineIdx} margem=${gutter} antes=${before}`;
  });

  await test('Run com erro de execução marca a linha do erro (decoração de linha e margem)', async () => {
    await setDoc('a = 1;\nb = naoexiste(2);\nc = 3;\n');
    await runAndWait('key');
    await waitFor(`!!${SH}.querySelector('.cm-err-line')`, 4000);
    const info = await ev(`(() => { const l = ${SH}.querySelector('.cm-err-line'); const g = ${SH}.querySelector('.cm-err-ln'); return [[...${SH}.querySelectorAll('.cm-line')].indexOf(l) + 1, !!g, document.getElementById('console').textContent]; })()`);
    return info[0] === 2 && info[1] ? true : JSON.stringify(info);
  });

  await test('ajuda sob o cursor: F1 mostra doc, formas e link help.html#sin; F1 de novo abre a página; Esc fecha', async () => {
    await setDoc('y = sin(1);', 6);
    await focus();
    await key('F1');
    const shown = await waitFor(`!!${SH}.querySelector('.s-help')`, 3000);
    const info = await ev(`(() => { const h = ${SH}.querySelector('.s-help'); if (!h) return null; const a = h.querySelector('a'); return { text: h.textContent, href: a && a.getAttribute('href'), target: a && a.target }; })()`);
    await key('Escape');
    const closed = await ev(`!${SH}.querySelector('.s-help')`);
    const stillFocused = await ev(`document.activeElement === document.getElementById('cm-host')`);
    return shown && info && /sin/.test(info.text) && /seno|Seno|Sine/.test(info.text) && /y = sin\(x\)/.test(info.text) && info.href === 'help.html#sin' && info.target === '_blank' && closed && stillFocused ? true : JSON.stringify({ shown, info, closed, stillFocused });
  });

  await test('botão ?: clique real mostra ajuda da função, segundo clique abre documentação; sem função abre índice', async () => {
    const clickHelp = async () => {
      const p = await ev(`(() => { const r = document.getElementById('help-cursor').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 });
    };
    await ev('window.__helpOpened = []; window.__helpOpen = window.open; window.open = (url) => { window.__helpOpened.push(url); return null; }; true');
    try {
      await setDoc('y = sin(1);', 6);
      await clickHelp();
      const shown = await waitFor(`!!${SH}.querySelector('.s-help a[href="help.html#sin"]')`, 3000);
      const first = await ev(`({ opened: window.__helpOpened.length, focused: document.activeElement.id === 'cm-host', text: (${SH}.querySelector('.s-help') || {}).textContent || '' })`);
      await clickHelp();
      await setDoc('y = 42;', 6);
      await clickHelp();
      const opened = await ev('window.__helpOpened');
      return shown && first.opened === 0 && first.focused && /y = sin\(x\)/.test(first.text)
        && JSON.stringify(opened) === JSON.stringify(['help.html#sin', 'help.html'])
        ? true : JSON.stringify({ shown, first, opened });
    } finally {
      await ev('window.open = window.__helpOpen; delete window.__helpOpen; delete window.__helpOpened; true');
    }
  });

  await test('Ctrl+Shift+clique abre a ajuda da palavra clicada', async () => {
    await setDoc('z = cos(0);');
    const rect = await ev(`(() => { const sp = [...${SH}.querySelectorAll('.cm-line span')].find((s) => s.textContent === 'cos'); const r = sp.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const m = { x: rect.x, y: rect.y, button: 'left', clickCount: 1, modifiers: MOD.ctrl | MOD.shift };
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...m });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...m });
    const shown = await waitFor(`!!${SH}.querySelector('.s-help')`, 3000);
    const text = await ev(`(${SH}.querySelector('.s-help') || {}).textContent || ''`);
    await key('Escape');
    return shown && /cos/.test(text) ? true : `texto=${JSON.stringify(text)}`;
  });

  await test('Tab recua 4 espaços; Shift+Tab desfaz; desfazer/refazer (Ctrl+Z / Ctrl+Y)', async () => {
    await setDoc('');
    await focus();
    await key('Tab');
    const t1 = await getDoc();
    await key('Tab', MOD.shift);
    const t2 = await getDoc();
    await setDoc('');
    await focus();
    await type('abc');
    await key('z', MOD.ctrl);
    const u = await getDoc();
    await key('y', MOD.ctrl);
    const r = await getDoc();
    return t1 === '    ' && t2 === '' && u !== 'abc' && r === 'abc' ? true : JSON.stringify({ t1, t2, u, r });
  });

  await test('indentação: Enter depois de `if` recua; digitar `end` volta à margem', async () => {
    await setDoc('');
    await focus();
    await type('if x');
    await key('Enter');
    await type('y = 1');
    await key('Enter');
    await type('end');
    const doc = await getDoc();
    return doc === 'if x\n    y = 1\nend' ? true : JSON.stringify(doc);
  });

  await test('busca (Ctrl+F) abre o painel no editor; seleção múltipla (Ctrl+D)', async () => {
    await setDoc('ab ab ab', 0);
    await focus();
    await key('f', MOD.ctrl);
    const panel = await waitFor(`!!${SH}.querySelector('.cm-search input[name=search]')`, 3000);
    await key('Escape');
    await focus();
    await setDoc('ab ab ab', 1);
    await key('d', MOD.ctrl);
    await key('d', MOD.ctrl);
    const n = await withView('return view.state.selection.ranges.length;');
    return panel && n === 2 ? true : `painel=${panel} cursores=${n}`;
  });

  await test('Esc sai do editor (o foco vai para a barra do editor, não fica preso)', async () => {
    await setDoc('x = 1', 5);
    await focus();
    await key('Escape');
    const st = await ev(`({ active: document.activeElement && document.activeElement.id, inShadow: !!${SH}.activeElement })`);
    return st.active === 'greek-editor' && !st.inShadow ? true : JSON.stringify(st);
  });

  await test('tema: claro/escuro do site muda cores do editor sem recriá-lo (e volta)', async () => {
    const read = () => ev(`(() => { const ed = ${SH}.querySelector('.cm-editor'); const c = ${SH}.querySelector('.cm-content'); return { ink: getComputedStyle(c).color, bg: getComputedStyle(ed).backgroundColor, kw: (() => { const s = [...${SH}.querySelectorAll('.cm-line span')].find((x) => x.textContent === 'for'); return s && getComputedStyle(s).color; })(), same: ed === ${SH}.querySelector('.cm-editor') }; })()`);
    await setDoc('for k = 1:2\nend\n');
    await sleep(120);
    const light = await read();
    await ev("document.documentElement.dataset.theme = 'dark', true");
    await sleep(250);
    const dark = await read();
    await ev("document.documentElement.dataset.theme = 'light', true");
    await sleep(250);
    const back = await read();
    const okLight = light.ink === 'rgb(23, 47, 67)' && light.bg === 'rgb(255, 255, 255)';
    const okDark = dark.ink === 'rgb(231, 240, 245)' && dark.bg === 'rgb(22, 39, 51)' && dark.kw === 'rgb(215, 166, 255)';
    return okLight && okDark && back.ink === light.ink && back.bg === light.bg ? true : JSON.stringify({ light, dark, back });
  });

  await test('idioma: trocar para es muda o rótulo do editor e as frases do CodeMirror (painel de busca)', async () => {
    await ev("(() => { const s = document.getElementById('language'); s.value = 'es'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
    await sleep(300);
    const label = await ev(`${SH}.querySelector('.cm-content').getAttribute('aria-label')`);
    await setDoc('abc', 0);
    await focus();
    await key('f', MOD.ctrl);
    await waitFor(`!!${SH}.querySelector('.cm-search')`, 3000);
    const ph = await ev(`${SH}.querySelector('.cm-search input[name=search]').getAttribute('placeholder')`);
    await key('Escape');
    return label === 'Código del script' && ph === 'Buscar' ? true : `rótulo=${label} busca=${ph}`;
  });

  await test('sem violações de CSP durante todo o uso do editor', async () => {
    const csp = await ev('window.__csp');
    return csp.length === 0 ? true : JSON.stringify(csp);
  });

  // ---- reserva: o import do CodeMirror falha -> <textarea> ----
  await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: ['*/vendor/codemirror/index.js'] });
  events.length = 0;
  await cdp('Page.navigate', { url });
  await waitFor("!document.getElementById('editor').hidden", 20000);
  await test('reserva: se o CodeMirror não carrega, volta ao <textarea> (com aviso) e Run continua funcionando', async () => {
    const st = await ev("({ ta: !document.getElementById('editor').hidden, cmHidden: document.getElementById('cm-host').hidden, helpBtn: !document.getElementById('help-cursor').hidden && document.getElementById('help-cursor').getBoundingClientRect().width > 0 })");
    const warned = events.some((e) => (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'warning' && /CodeMirror/.test(JSON.stringify(e.params.args))));
    await ev("(() => { const t = document.getElementById('editor'); t.value = 'q = 6*7'; t.dispatchEvent(new Event('input')); return true; })()");
    await ev("document.getElementById('run').click(), true");
    const ok = await waitFor("/q = 42/.test(document.getElementById('console').textContent)", 15000);
    return st.ta && st.cmHidden && st.helpBtn && warned && ok ? true : JSON.stringify({ st, warned, ok });
  });
  await cdp('Network.setBlockedURLs', { urls: [] });
  return results;
}
