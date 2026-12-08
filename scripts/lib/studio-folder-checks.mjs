// Verificações da coluna da pasta do computador do EEVL Scripts (lista, menu de contexto, renomear/duplicar/excluir no disco, efeitos
// nas abas, atualização automática, reabrir a última pasta guardada no IndexedDB) em Chrome real. O File System Access é SIMULADO na página (pasta em memória com
// entries, getFileHandle, removeEntry, resolve, createWritable e, opcionalmente, move). Chamado por check-script-studio-browser.mjs
// (--only-files). Ferramenta de desenvolvimento; não faz parte de `npm test`.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FAKE_FSA = `(() => {
  class H { constructor(dir, name, data) { this.kind = 'file'; this.name = name; this.dir = dir; this.data = data; }
    async getFile() { return new File([this.data], this.name, { type: 'text/plain' }); }
    async createWritable() { const h = this; let buf = ''; return { async write(x) { buf += typeof x === 'string' ? x : await x.text(); }, async close() { h.data = buf; }, async abort() {} }; }
    async isSameEntry(o) { return o === this; } }
  class D { constructor(name) { this.kind = 'directory'; this.name = name; this.map = new Map(); }
    async queryPermission() { return 'granted'; } async requestPermission() { return 'granted'; }
    async *entries() { for (const [n, h] of [...this.map]) yield [n, h]; }
    async getFileHandle(n, o) { if (!this.map.has(n)) { if (!(o && o.create)) throw new DOMException('x', 'NotFoundError'); this.map.set(n, new H(this, n, '')); } return this.map.get(n); }
    async removeEntry(n) { if (!this.map.delete(n)) throw new DOMException('x', 'NotFoundError'); }
    async resolve(h) { return h.dir === this && this.map.get(h.name) === h ? [h.name] : null; }
    put(n, data) { const h = new H(this, n, data); this.map.set(n, h); return h; } }
  const dir = new D('proj'), other = new D('fora');
  dir.put('a.evls', 'a = 1;\\n'); dir.put('b.m', 'b = 2;\\n'); dir.put('notas.pdf', '%PDF');
  window.__dir = dir; window.__other = other; window.__saveTo = 'dir'; window.__saveName = 'novo.evls'; window.__log = [];
  window.__useMove = (on) => { if (on) H.prototype.move = async function (n) { if (this.dir.map.has(n)) throw new DOMException('x', 'InvalidModificationError'); this.dir.map.delete(this.name); this.name = n; this.dir.map.set(n, this); window.__log.push('move'); }; else delete H.prototype.move; };
  window.__useMove(true);
  window.__files = (d) => [...(d || dir).map.keys()];
  Object.defineProperty(window, 'showDirectoryPicker', { value: async () => dir, configurable: true, writable: true });
  Object.defineProperty(window, 'showSaveFilePicker', { value: async () => { const d = window.__saveTo === 'dir' ? dir : other; return d.put(window.__saveName, ''); }, configurable: true, writable: true });
  Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true, writable: true });
})();`;

export async function runFolderChecks({ cdp, events, base, shot, projectOnly=false }) {
  const results = [];
  const record = (name, ok, detail = '') => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? '' : String(detail) });
  const test = async (name, fn) => { try { const r = await fn(); record(name, r === undefined || r === true, r); } catch (e) { record(name, false, (e && e.message) || e); } };
  const fileCmd = (id) => ev(`(() => { document.getElementById('files-menu-btn').click(); document.querySelector('.s-ctx [data-id="${id}"]').click(); return true; })()`); // comando do menu ⋯ Arquivo
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 6000) => {
    const t0 = Date.now();
    for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(80); }
  };
  const diskNames = () => ev("[...document.querySelectorAll('#folder-disk li')].map((l) => l.textContent.replace('●', '').replace(/^[·▧]\s*/, '').trim())");
  const tabs = () => ev("[...document.querySelectorAll('#filetabs .s-ftab')].map((t) => ({ name: t.querySelector('.s-ftab-name').textContent, sel: t.getAttribute('aria-selected') === 'true', mod: !!t.querySelector('.s-ftab-mod') }))");
  const status = () => ev("document.getElementById('files-status').textContent");
  const ctx = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'sem elemento'; const r = el.getBoundingClientRect(); const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5, button: 2 }); el.dispatchEvent(e); return e.defaultPrevented; })()`);
  const menu = () => ev("(() => { const m = document.querySelector('.s-ctx'); return m ? { title: m.querySelector('.s-ctx-title')?.textContent, items: [...m.querySelectorAll('[role=menuitem]')].map((i) => ({ id: i.dataset.id, label: i.querySelector('.s-ctx-label')?.textContent, dis: i.getAttribute('aria-disabled') === 'true' })) } : null; })()");
  const pick = (id) => ev(`document.querySelector('.s-ctx [data-id=${JSON.stringify(id).slice(1, -1)}]').click(), true`);
  const rowSel = (name) => `#folder-disk button[data-name="${name}"]`;

  const { identifier: firstScript } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});
    window.__confirm=true;window.__prompt=null;window.__asked=[];window.confirm=function(m){window.__asked.push(m);return window.__confirm;};window.prompt=function(m,d){return window.__prompt===null?d:window.__prompt;};${FAKE_FSA}` });
  events.length = 0;
  const url = `${base}/experiments/script-studio/index.html`;
  await cdp('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,local_storage' });
  await cdp('Page.navigate', { url });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('pasta: a página monta', false, 'não montou'); return results; }

  if(!projectOnly){
  await test('Abrir pasta lista os arquivos; formatos não editáveis usam o menu da árvore', async () => {
    await ev("document.getElementById('folder-pick').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk li').length === 3"))) return JSON.stringify(await diskNames());
    const pdf = await ev("(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('#folder-disk [data-path=\"notas.pdf\"]').dispatchEvent(e); return [e.defaultPrevented, [...document.querySelectorAll('.s-ctx [data-id]')].map(b=>b.dataset.id)]; })()");
    const ok=pdf[0]===true && pdf[1].join() === 'download,duplicate,rename,delete';
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");
    return ok ? true : JSON.stringify(pdf);
  });

  await test('botão direito num arquivo: título = nome; Abrir, Renomear…, Duplicar, separador, Excluir do disco…', async () => {
    const prevented = await ctx(rowSel('a.evls'));
    const m = await menu();
    const sep = await ev("!!document.querySelector('.s-ctx [role=separator]')");
    if (shot) await shot('menu-pasta-disco');
    const ok = prevented === true && m && m.title === 'a.evls' && m.items.map((i) => i.label).join('|') === 'Abrir|Renomear…|Duplicar|Excluir do disco…' && sep;
    return ok ? true : JSON.stringify({ prevented, m, sep });
  });

  await test('Abrir (menu) abre o arquivo numa aba ligada à pasta; Esc volta o foco ao item', async () => {
    await pick('open');
    if (!(await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'a.evls')"))) return 'aba não abriu';
    await ctx(rowSel('b.m')); for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(150);
    const f = await ev("document.activeElement && document.activeElement.dataset.name");
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('a.evls'))}).getAttribute('aria-current')`);
    return f === 'b.m' && cur === 'true' ? true : JSON.stringify({ f: String(f), cur });
  });

  await test('Renomear no disco com move(): arquivo e aba aberta passam ao novo nome, sem virar modificada', async () => {
    await ev("window.__prompt = 'zeta', window.__log = [], true");
    await ctx(rowSel('a.evls')); await pick('rename');
    if (!(await waitFor("window.__files().includes('zeta.evls')"))) return JSON.stringify(await ev('window.__files()'));
    await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('zeta.evls'))");
    const t = await tabs();
    const files = await ev('window.__files()');
    const log = await ev('window.__log');
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('zeta.evls'))}).getAttribute('aria-current')`);
    const ok = !files.includes('a.evls') && log.join() === 'move' && t.some((x) => x.name === 'zeta.evls' && x.sel && !x.mod) && cur === 'true' && /zeta/.test(await status());
    return ok ? true : JSON.stringify({ files, log, t, cur });
  });

  await test('Renomear sem move() (cópia + removeEntry) preserva o conteúdo e atualiza a aba', async () => {
    await ev("window.__useMove(false), window.__prompt = 'copia', window.__log = [], true");
    await ctx(rowSel('zeta.evls')); await pick('rename');
    if (!(await waitFor("window.__files().includes('copia.evls')"))) return JSON.stringify(await ev('window.__files()'));
    const files = await ev('window.__files()');
    const data = await ev("window.__dir.map.get('copia.evls').data");
    await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'copia.evls')");
    const t = await tabs();
    return !files.includes('zeta.evls') && data === 'a = 1;\n' && t.some((x) => x.name === 'copia.evls' && !x.mod) ? true : JSON.stringify({ files, data, t });
  });

  await test('Renomear para nome já existente, inválido, ou só mudando a caixa sem move() é recusado; o disco não muda', async () => {
    const before = JSON.stringify(await ev('window.__files()'));
    const out = [];
    for (const n of ['b.m', 'x/y']) { await ev(`window.__prompt = ${JSON.stringify(n)}, true`); await ctx(rowSel('copia.evls')); await pick('rename'); await sleep(250); out.push(await status()); }
    await ev("window.__prompt = 'COPIA.evls', true"); await ctx(rowSel('copia.evls')); await pick('rename'); await sleep(300); out.push(await status());
    const after = JSON.stringify(await ev('window.__files()'));
    await ev('window.__prompt = null, true');
    return before === after && /b\.m/.test(out[0]) && /\//.test(out[1]) && /disco/.test(out[2]) ? true : JSON.stringify({ before, after, out });
  });

  await test('Excluir do disco pede confirmação (cancelar não apaga); confirmar apaga, desliga a aba e a marca modificada', async () => {
    await ev("window.__useMove(true), window.__confirm = false, window.__asked = [], true");
    await ctx(rowSel('copia.evls')); await pick('delete');
    await sleep(250);
    const kept = (await ev('window.__files()')).includes('copia.evls');
    await ev('window.__confirm = true, true');
    await ctx(rowSel('copia.evls')); await pick('delete');
    if (!(await waitFor("!window.__files().includes('copia.evls')"))) return 'não apagou';
    await waitFor("![...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('copia.evls'))");
    const asked = await ev('window.__asked');
    const t = await tabs();
    const detached = await ev("(async () => { await new Promise((r) => setTimeout(r, 100)); return !document.querySelector('#folder-disk [aria-current=true]'); })()");
    const st = await status();
    const ok = kept && /Excluir permanentemente copia\.evls do disco\? Esta ação não pode ser desfeita\./.test(asked.join('')) && t.some((x) => x.name === 'copia.evls' && x.mod) && detached && /excluído/.test(st);
    return ok ? true : JSON.stringify({ kept, asked, t, detached, st });
  });

  await test('Salvar como dentro da pasta lista o arquivo novo e liga a aba; fora da pasta não lista', async () => {
    await ev("window.__saveTo = 'dir', window.__saveName = 'gravado.evls', true");
    await fileCmd('saveas');
    if (!(await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('gravado.evls'))"))) return 'lista não atualizou: ' + JSON.stringify(await diskNames());
    const cur = await ev(`document.querySelector(${JSON.stringify(rowSel('gravado.evls'))}).getAttribute('aria-current')`);
    await ev("window.__saveTo = 'other', window.__saveName = 'longe.evls', true");
    await fileCmd('saveas');
    await waitFor("window.__files(window.__other).includes('longe.evls')");
    await sleep(300);
    const names = await diskNames();
    const cur2 = await ev("!!document.querySelector('#folder-disk [aria-current=true]')");
    return cur === 'true' && !names.some((n) => n.includes('longe')) && cur2 === false ? true : JSON.stringify({ cur, names, cur2 });
  });

  await test('voltar o foco relê a pasta, no máximo uma vez a cada 2 s', async () => {
    await sleep(2200);
    await ev("window.__dir.put('externo1.evls', 'e'), true");
    await ev("window.dispatchEvent(new Event('focus')), true");
    const first = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('externo1.evls'))", 3000);
    await ev("window.__dir.put('externo2.evls', 'e'), true");
    await ev("window.dispatchEvent(new Event('focus')), true");
    await sleep(500);
    const early = (await diskNames()).some((n) => n.includes('externo2'));
    await sleep(1800);
    await ev("window.dispatchEvent(new Event('focus')), true");
    const later = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('externo2.evls'))", 3000);
    return first && !early && later ? true : JSON.stringify({ first, early, later });
  });

  const mouseTo = async (sel) => { const r = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] }); await sleep(120); };
  const actVisible = (sel) => ev(`(() => { const g = document.querySelector(${JSON.stringify(sel)}).closest('li').querySelector('.s-fact'); return !!g && getComputedStyle(g).display !== 'none'; })()`);

  await test('botões de ação por item: irmãos do botão do item (não dentro dele), também em formatos não editáveis, aria-label com o nome', async () => {
    const info = await ev(`(() => [...document.querySelectorAll('#folder-disk li')].map((li) => ({ n: li.querySelector('.s-fitem').textContent.replace('●', '').replace(/^[·▧]\s*/, '').trim(), inside: li.querySelectorAll('.s-fitem button').length, labels: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.getAttribute('aria-label')), tabs: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.tabIndex), tips: [...li.querySelectorAll('.s-fact-btn')].map((b) => b.dataset.tip) })))()`);
    const b = info.find((x) => x.n === 'b.m');
    const pdf = info.find((x) => x.n === 'notas.pdf');
    const ok = b && b.inside === 0 && b.labels.join('|') === 'Renomear b.m|Duplicar b.m|Excluir b.m do disco' && b.tabs.every((t) => t === -1) && b.tips.join('|') === 'Renomear|Duplicar|Excluir do disco' && pdf && pdf.labels.join('|') === 'Renomear notas.pdf|Duplicar notas.pdf|Excluir notas.pdf do disco';
    return ok ? true : JSON.stringify(info);
  });

  await test('ações rápidas aparecem somente ao passar o mouse conforme o CSS atual; seleção e foco usam menu de contexto', async () => {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 400 }); await sleep(120);
    await ev('document.activeElement && document.activeElement.blur(), true');
    const hidden = !(await actVisible(rowSel('b.m')));
    await mouseTo(rowSel('b.m'));
    const hover = await actVisible(rowSel('b.m'));
    if (shot) { await shot('pasta-botoes-hover'); await ev("document.documentElement.dataset.theme = 'dark', true"); await sleep(150); await shot('pasta-botoes-hover-escuro'); await ev("document.documentElement.dataset.theme = 'light', true"); }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 400 }); await sleep(120);
    await ev(`document.querySelector(${JSON.stringify(rowSel('b.m'))}).click(), true`);
    await waitFor(`document.querySelector(${JSON.stringify(rowSel('b.m'))}).getAttribute('aria-current') === 'true'`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 400 }); await sleep(120);
    const current = await actVisible('#folder-disk [aria-current=true]');
    await ev(`document.querySelector(${JSON.stringify(rowSel('b.m'))}).focus(), true`); await sleep(100);
    const focus = await actVisible(rowSel('b.m'));
    await ev('document.activeElement.blur(), true');
    return hidden && hover && !current && !focus ? true : JSON.stringify({ hidden, hover, current, focus });
  });

  await test('Duplicar (botão): grava "b - cópia.m" com o conteúdo do disco, nunca sobrescreve ("b - cópia 2.m"), abre a cópia e atualiza a lista', async () => {
    const click = (n) => ev(`document.querySelector('#folder-disk [aria-label="Duplicar ${n}"]').click(), true`);
    await click('b.m');
    if (!(await waitFor("window.__files().includes('b - cópia.m')"))) return JSON.stringify(await ev('window.__files()'));
    await waitFor("[...document.querySelectorAll('#filetabs .s-ftab-name')].some((n) => n.textContent === 'b - cópia.m')");
    await click('b.m');
    if (!(await waitFor("window.__files().includes('b - cópia 2.m')"))) return JSON.stringify(await ev('window.__files()'));
    const data = await ev("window.__dir.map.get('b - cópia.m').data + '|' + window.__dir.map.get('b - cópia 2.m').data + '|' + window.__dir.map.get('b.m').data");
    const listed = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('b - cópia 2.m'))");
    const t = await tabs();
    return data === 'b = 2;\n|b = 2;\n|b = 2;\n' && listed && t.some((x) => x.name === 'b - cópia 2.m' && x.sel && !x.mod) ? true : JSON.stringify({ data, listed, t });
  });

  await test('Duplicar pelo menu de contexto do arquivo faz o mesmo (terceira cópia)', async () => {
    await ctx(rowSel('b.m')); await pick('duplicate');
    return (await waitFor("window.__files().includes('b - cópia 3.m')")) ? true : JSON.stringify(await ev('window.__files()'));
  });

  await test('lixeira (botão) usa a mesma confirmação do menu; cancelar não apaga, confirmar apaga', async () => {
    await ev("window.__confirm = false, window.__asked = [], true");
    await ev(`document.querySelector('#folder-disk [aria-label="Excluir b - cópia 3.m do disco"]').click(), true`);
    await sleep(250);
    const kept = (await ev('window.__files()')).includes('b - cópia 3.m');
    await ev('window.__confirm = true, true');
    await ev(`document.querySelector('#folder-disk [aria-label="Excluir b - cópia 3.m do disco"]').click(), true`);
    const gone = await waitFor("!window.__files().includes('b - cópia 3.m')");
    const asked = await ev('window.__asked.join("|")');
    return kept && gone && /Excluir permanentemente b - cópia 3\.m do disco\?/.test(asked) ? true : JSON.stringify({ kept, gone, asked });
  });

  await test('lápis (botão) renomeia no disco', async () => {
    await ev("window.__prompt = 'bb', true");
    await ev(`document.querySelector('#folder-disk [aria-label="Renomear b - cópia 2.m"]').click(), true`);
    const ok = await waitFor("window.__files().includes('bb.m')");
    await ev('window.__prompt = null, true');
    return ok ? true : JSON.stringify(await ev('window.__files()'));
  });

  // ---- Arquivos de dados do script (readmatrix/writematrix...): pasta simulada -> Worker -> pasta ----
  // Válidas depois da mesclagem com a parte RT (as funções de dados): puladas se `readmatrix` não está no registro.
  const haveDataFns = await ev("import('/assets/js/script/runtime/registry.js').then((m) => !!(m.lookup('readmatrix') && m.lookup('writematrix')), () => false)");
  const dataTest = async (name, fn) => { if (!haveDataFns) { results.push({ name, status: 'SKIP', detail: 'readmatrix ainda não está no registro' }); return; } await test(name, fn); };
  const cmdRun = async (line, wait = 'Concluído|Done|Listo|concluído') => {
    await ev(`(() => { const c = document.getElementById('cmd'); c.value = ${JSON.stringify(line)}; document.getElementById('cmd-run').click(); return true; })()`);
    await sleep(150);
    await waitFor("!document.getElementById('cmd').disabled", 15000);
    await sleep(150);
  };
  const consoleText = () => ev("document.getElementById('console').textContent");
  await dataTest('Script lê dados.csv da pasta aberta e grava saida.csv na pasta: aviso "gravado na pasta" e lista atualizada', async () => {
    await ev("window.__dir.put('dados.csv', '1,2,3\\n4,5,6\\n'), document.getElementById('folder-refresh').click(), true");
    await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('dados.csv'))");
    await cmdRun("A = readmatrix('dados.csv'); writematrix(A * 2, 'saida.csv'); disp(sum(A(:)))");
    const ok = await waitFor("window.__files().includes('saida.csv')");
    const data = await ev("window.__dir.map.get('saida.csv') && window.__dir.map.get('saida.csv').data");
    await waitFor("/saida\\.csv gravado na pasta/.test(document.getElementById('files-status').textContent)");
    const msg = await status();
    const listed = await waitFor("[...document.querySelectorAll('#folder-disk li')].some((l) => l.textContent.includes('saida.csv'))");
    const con = await consoleText();
    return ok && /^2,4,6\r?\n8,10,12\r?\n?$/.test(data) && /saida\.csv gravado na pasta/.test(msg) && listed && /21/.test(con) ? true : JSON.stringify({ ok, data, msg, listed, con: con.slice(-200) });
  });
  await dataTest('Arquivo inexistente: erro "não encontrado na pasta aberta"; nome com "/" ou ".." é recusado', async () => {
    await cmdRun("B = readmatrix('nao_existe.csv');");
    const c1 = await consoleText();
    await cmdRun("B = readmatrix('sub/dados.csv');");
    const c2 = await consoleText();
    return /Arquivo 'nao_existe\.csv' não encontrado na pasta aberta/.test(c1) && /Nome de arquivo inválido/.test(c2) ? true : JSON.stringify({ c1: c1.slice(-300), c2: c2.slice(-300) });
  });
  await dataTest('Nome não literal: envia os arquivos da pasta e avisa; o script lê normalmente', async () => {
    await cmdRun("n = 'dados'; B = readmatrix([n '.csv']); disp(size(B))");
    const con = await consoleText();
    const msg = await status();
    return /2\s+3/.test(con.slice(-120)) && /não literal/.test(msg) ? true : JSON.stringify({ con: con.slice(-200), msg });
  });
  await dataTest('Sem pasta aberta: erro "Nenhuma pasta aberta" ao ler; gravar baixa o arquivo (download) com aviso', async () => {
    await ev("window.__dl = [], HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); }, true");
    await cdp('Page.navigate', { url });
    if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) return 'página não montou';
    await ev("window.__dl = [], HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); }, true");
    await cmdRun("C = readmatrix('dados.csv');");
    const c1 = await consoleText();
    await cmdRun("writematrix([1 2; 3 4], 'baixado.csv');");
    const dl = await waitFor("window.__dl.length > 0");
    const names = await ev('window.__dl');
    const msg = await waitFor("/baixado/.test(document.getElementById('files-status').textContent)");
    return /Nenhuma pasta aberta/.test(c1) && dl && names.join() === 'baixado.csv' && msg ? true : JSON.stringify({ c1: c1.slice(-200), names, msg });
  });


  }else{
    await ev("document.getElementById('folder-pick').click(),true");
    if(!await waitFor("document.querySelectorAll('#folder-disk li').length===3")){record('Abrir pasta',false,'pasta não abriu');return results;}
  }
  await test('Projeto recursivo: conflitos reservados e duplicados, recuperação e depuração entre abas',async()=>{
    const SH="document.getElementById('cm-host').shadowRoot";
    const sel=path=>'#folder-disk [data-path="'+path+'"]';
    const button=path=>ev('document.querySelector('+JSON.stringify(sel(path))+').click(),true');
    const selected=name=>waitFor('[...document.querySelectorAll("#filetabs .s-ftab[aria-selected=true] .s-ftab-name")].some(n=>n.textContent==='+JSON.stringify(name)+')');
    await ev(String.raw`(()=>{const root=window.__dir;const sub=new root.constructor('lib');root.map.set('lib',sub);sub.put('calc.m','function y=calc(x)\ny=x+1;\ny=y*2;\nend');sub.put('duplicate.m','x=1;');root.put('duplicate.evls','x=2;');root.put('sin.m','x=1;');root.put('entry.m','x=3;\ny=calc(x);\ndisp(y);');document.getElementById('folder-refresh').click();return true;})()`);
    if(!await waitFor("!!document.querySelector('#folder-disk [data-path=lib]')"))return 'subpasta não listada';
    const rootConflict=path=>ev('(()=>{const b=document.querySelector('+JSON.stringify('#folder-disk [data-name="'+path+'"]')+');return !!b&&b.classList.contains("s-fitem-conflict")&&b.getAttribute("aria-disabled")==="true"&&!!b.dataset.tip;})()');
    if(!await rootConflict('sin.m')||!await rootConflict('duplicate.evls'))return 'conflito de raiz não indicado antes de expandir';
    await button('lib');
    if(!await waitFor('!!document.querySelector('+JSON.stringify(sel('lib/duplicate.m'))+')'))return 'subpasta não expandiu';
    const nested=await ev('(()=>{const b=document.querySelector('+JSON.stringify(sel('lib/duplicate.m'))+');return b.classList.contains("s-fitem-conflict")&&b.getAttribute("aria-disabled")==="true"&&!!b.dataset.tip;})()');
    if(!nested)return 'conflito de subpasta não indicado';
    const before=JSON.stringify(await tabs());await button('lib/duplicate.m');await sleep(150);
    if(before!==JSON.stringify(await tabs()))return 'arquivo conflitante abriu';
    // Remove one conflicting name as an external filesystem change, then refresh.
    await ev("window.__dir.map.delete('duplicate.evls');document.getElementById('folder-refresh').click();true");
    if(!await waitFor('!document.querySelector('+JSON.stringify(sel('lib/duplicate.m'))+').classList.contains("s-fitem-conflict")'))return 'conflito não desapareceu';
    await button('lib/duplicate.m');if(!await selected('duplicate.m'))return 'arquivo recuperado não abriu';
    await ev("document.querySelector('#folder-disk [data-name=\"entry.m\"]').click(),true");if(!await selected('entry.m'))return 'entrada não abriu';
    await sleep(250);
    const point=await ev('(()=>{const sh='+SH+';const l=sh.querySelectorAll(".cm-line")[1].getBoundingClientRect();const g=sh.querySelector(".cm-bp-gutter").getBoundingClientRect();return {x:g.x+g.width/2,y:l.y+l.height/2};})()');
    for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    await sleep(150);await ev("document.getElementById('run').click(),true");
    const paused=()=>waitFor("!document.getElementById('continue').disabled",10000);
    try{
      if(!await paused())return 'não pausou no chamador';
      await ev("document.getElementById('step-into').click(),true");
      if(!await selected('calc.m')||!await paused())return 'Step Into não abriu a função externa';
      const marked=await ev('(()=>{const sh='+SH+';return [...sh.querySelectorAll(".cm-line")].findIndex(l=>l.classList.contains("cm-cur-line"))+1;})()');
      if(marked!==2)return 'linha externa marcada: '+marked;
      await ev("document.getElementById('step-out').click(),true");
      if(!await selected('entry.m')||!await paused())return 'Step Out não retornou ao chamador';
      await ev("document.getElementById('continue').click(),true");
      if(!await waitFor("!document.getElementById('run').disabled",10000))return 'execução não terminou';
      return /8/.test(await ev("document.getElementById('console').textContent"))?true:'resultado incorreto';
    }finally{await ev("if(!document.getElementById('stop').disabled)document.getElementById('stop').click();true");}
  });

  if(projectOnly){await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:firstScript});return results;}
  const csp = await ev('window.__csp');
  record('pasta: 0 violações da CSP', !csp.length, JSON.stringify(csp));

  // ---- Fase 2: reabrir a última pasta. Aqui as pastas são REAIS (OPFS: handles de verdade, clonáveis para o IndexedDB, que
  // sobrevivem a recarregar); só queryPermission/requestPermission são simulados, para forçar "granted", "prompt" e "denied".
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: firstScript });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');window.__csp=[];document.addEventListener('securitypolicyviolation',function(e){window.__csp.push(e.effectiveDirective+' '+e.blockedURI);});
    (() => { const P = FileSystemHandle.prototype;
      Object.defineProperty(P, 'queryPermission', { value: async () => localStorage.getItem('__perm') || 'granted', configurable: true, writable: true });
      Object.defineProperty(P, 'requestPermission', { value: async () => { localStorage.setItem('__calls', String(+(localStorage.getItem('__calls') || 0) + 1)); return localStorage.getItem('__req') || 'granted'; }, configurable: true, writable: true });
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(localStorage.getItem('__pick') || 'eevl-check-proj', { create: true });
      window.showOpenFilePicker = undefined;
      window.showSaveFilePicker = async () => { throw new DOMException('sem seletor', 'AbortError'); }; // com handle ligado o Salvar nem chama o seletor
    })();` });
  await cdp('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,local_storage,file_systems' });
  const reload = async () => { await cdp('Page.navigate', { url }); await sleep(150); return waitFor("document.body.dataset.ready === '1'", 20000); };
  const setLs = (o) => ev(`(${JSON.stringify(o)}, Object.entries(${JSON.stringify(o)}).forEach(([k, v]) => localStorage.setItem(k, v)), true)`);
  const seed = (dir, files) => ev(`(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(${JSON.stringify(dir)}, { create: true }); for (const [n, t] of Object.entries(${JSON.stringify(files)})) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); } return true; })()`);
  const view = () => ev(`(() => { const g = (id) => document.getElementById(id); return { collapsed: g('layout').classList.contains('folder-collapsed'), title: g('folder-title').textContent, pick: g('folder-pick').getAttribute('aria-label'), big: g('folder-pick-big').hidden ? null : g('folder-pick-big').textContent.trim(), other: g('folder-other').hidden ? null : g('folder-other').textContent.trim(), refresh: !g('folder-refresh').hidden, note: g('folder-disk-note').textContent, files: [...document.querySelectorAll('#folder-disk .s-fitem')].map((b) => b.dataset.name || b.textContent), cur: [...document.querySelectorAll('#folder-disk [aria-current=true]')].map((b) => b.dataset.name), msg: g('files-status').textContent }; })()`);
  const idbHas = () => ev(`new Promise((res) => { const r = indexedDB.open('eevl-studio-folder:' + new URL('../../', location.href).pathname); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('handles')) { res(false); return; } const q = db.transaction('handles').objectStore('handles').get('last'); q.onsuccess = () => res(q.result ? q.result.name : null); q.onerror = () => res('erro'); }; r.onerror = () => res('erro'); })`);

  await test('guardar a pasta: depois de Abrir pasta o handle (real) fica no IndexedDB; a primeira visita começa recolhida e abrir expande', async () => {
    if (!(await reload())) return 'não montou';
    await seed('eevl-check-proj', { 'a.evls': 'a = 1;\n', 'b.m': 'b = 2;\n' });
    const v0 = await view();
    await ev("document.getElementById('folder-pick').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk .s-fitem').length === 2"))) return JSON.stringify(await view());
    await ev("document.querySelector('#folder-disk [data-name=\"a.evls\"]').click(), true");
    await ev("document.querySelector('#folder-disk [data-name=\"b.m\"]').click(), true");
    await waitFor("document.querySelectorAll('#filetabs .s-ftab').length === 3");
    await sleep(400);
    const stored = await idbHas();
    const v1 = await view();
    return v0.collapsed && v0.big === 'Abrir pasta' && !v1.collapsed && v1.title === 'Pasta: eevl-check-proj' && stored === 'eevl-check-proj' ? true : JSON.stringify({ v0, v1, stored });
  });

  await test('recarregar com permissão concedida reabre direto: coluna expandida, lista, título e abas limpas religadas (pelo conteúdo igual); aba cujo arquivo mudou no disco não', async () => {
    await seed('eevl-check-proj', { 'b.m': 'b = 99;\n' }); // b.m mudou fora do EEVL Scripts: a aba b.m (sem alterações) NÃO pode ser religada
    await sleep(300);
    if (!(await reload())) return 'não montou';
    const v = await view();
    const linked = await ev("(async () => { await new Promise((r) => setTimeout(r, 150)); return [...document.querySelectorAll('#filetabs .s-ftab')].map((t) => t.querySelector('.s-ftab-name').textContent); })()");
    // a.evls é a aba ativa? a ativa é a última aberta (b.m): o destaque vale para a aba ativa ligada
    await ev("[...document.querySelectorAll('#filetabs .s-ftab')].find((t) => t.querySelector('.s-ftab-name').textContent === 'a.evls').click(), true");
    await waitFor("document.querySelector('.s-ftab[aria-selected=true] .s-ftab-name').textContent === 'a.evls'");
    const curA = await ev("document.querySelector('#folder-disk [data-name=\"a.evls\"]').getAttribute('aria-current')");
    await ev("[...document.querySelectorAll('#filetabs .s-ftab')].find((t) => t.querySelector('.s-ftab-name').textContent === 'b.m').click(), true");
    await waitFor("document.querySelector('.s-ftab[aria-selected=true] .s-ftab-name').textContent === 'b.m'");
    const curB = await ev("document.querySelector('#folder-disk [data-name=\"b.m\"]').getAttribute('aria-current')");
    if (shot) await shot('com-pasta-reaberta');
    const calls = await ev("localStorage.getItem('__calls')");
    return !v.collapsed && v.title === 'Pasta: eevl-check-proj' && v.files.join() === 'a.evls,b.m' && v.refresh && v.big === null && linked.includes('a.evls') && curA === 'true' && curB === 'false' && calls === null && /religada/.test(v.msg) ? true : JSON.stringify({ v, linked, curA, curB, calls });
  });

  await test('Salvar na aba religada grava no arquivo da pasta (o vínculo funciona de verdade)', async () => {
    await ev("[...document.querySelectorAll('#filetabs .s-ftab')].find((t) => t.querySelector('.s-ftab-name').textContent === 'a.evls').click(), true");
    await waitFor("document.querySelector('.s-ftab[aria-selected=true] .s-ftab-name').textContent === 'a.evls'");
    await ev(`(async () => { const { EditorView } = await import('/assets/vendor/codemirror/index.js'); const sh = document.getElementById('cm-host').shadowRoot; const v = EditorView.findFromDOM(sh.querySelector('.cm-editor')); v.dispatch({ changes: { from: v.state.doc.length, insert: 'c = 3;\\n' } }); return true; })()`);
    await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true })), true");
    const txt = await waitFor(`(async () => { const t = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('eevl-check-proj')).getFileHandle('a.evls')).getFile(); const x = await t.text(); return /c = 3/.test(x) ? x : false; })()`);
    return txt ? true : 'o arquivo da pasta não recebeu o texto: ' + JSON.stringify({ st: await status(), t: await tabs(), doc: await ev(`document.getElementById('cm-host').shadowRoot.querySelector('.cm-content').textContent`) });
  });

  await test('sem permissão concedida (prompt): coluna recolhida, faixa com "Reabrir <nome>"; expandida mostra o botão grande e "Abrir outra pasta…"; requestPermission só roda no clique', async () => {
    await setLs({ __perm: 'prompt', __req: 'granted' });
    if (!(await reload())) return 'não montou';
    const v0 = await view();
    const calls0 = await ev("localStorage.getItem('__calls')");
    const tabsBefore = await ev("document.querySelectorAll('#filetabs .s-ftab').length");
    if (shot) await shot('estado-reabrir-recolhida');
    await ev("document.getElementById('folder-toggle').click(), true");
    await sleep(250);
    const v1 = await view();
    if (shot) await shot('estado-reabrir');
    const tipOk = await ev("/permissão/.test(document.getElementById('folder-pick-big').dataset.tip)");
    const ok0 = v0.collapsed && v0.pick === 'Reabrir eevl-check-proj' && v0.title === 'Pasta' && calls0 === null;
    const ok1 = !v1.collapsed && v1.big === 'Reabrir eevl-check-proj' && v1.other === 'Abrir outra pasta…' && !v1.refresh && /eevl-check-proj/.test(v1.note) && v1.files.length === 0 && tipOk;
    if (!(ok0 && ok1)) return JSON.stringify({ v0, v1, calls0 });
    await ev("document.getElementById('folder-pick-big').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk .s-fitem').length === 2"))) return JSON.stringify(await view());
    const v2 = await view();
    const calls = await ev("localStorage.getItem('__calls')");
    return v2.title === 'Pasta: eevl-check-proj' && v2.big === null && v2.other === null && calls === '1' && tabsBefore >= 2 ? true : JSON.stringify({ v2, calls });
  });

  await test('Reabrir pela faixa recolhida (mesmo critério) pede permissão, expande e lista', async () => {
    await setLs({ __perm: 'prompt', __req: 'granted', __calls: '0' });
    if (!(await reload())) return 'não montou';
    const v0 = await view();
    await ev("document.getElementById('folder-pick').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk .s-fitem').length === 2"))) return JSON.stringify(await view());
    const v1 = await view();
    return v0.collapsed && v0.pick === 'Reabrir eevl-check-proj' && !v1.collapsed && v1.title === 'Pasta: eevl-check-proj' ? true : JSON.stringify({ v0, v1 });
  });

  await test('permissão negada em Reabrir: mensagem, esquece a pasta (some do IndexedDB) e volta a "Abrir pasta"', async () => {
    await setLs({ __perm: 'prompt', __req: 'denied', __calls: '0' });
    if (!(await reload())) return 'não montou';
    await ev("document.getElementById('folder-toggle').click(), true");
    await sleep(200);
    await ev("document.getElementById('folder-pick-big').click(), true");
    if (!(await waitFor("document.getElementById('folder-pick-big').textContent.trim() === 'Abrir pasta'"))) return JSON.stringify(await view());
    const v = await view();
    await sleep(300);
    const stored = await idbHas();
    if (shot) await shot('estado-negado');
    return /negada/.test(v.note) && /negada/.test(v.msg) && v.other === null && v.title === 'Pasta' && stored === null ? true : JSON.stringify({ v, stored });
  });

  await test('pasta guardada que não existe mais: mensagem e volta a "Abrir pasta"', async () => {
    await setLs({ __perm: 'granted', __req: 'granted', __pick: 'eevl-check-gone' });
    if (!(await reload())) return 'não montou';
    await seed('eevl-check-gone', { 'x.evls': 'x = 1;\n' });
    await ev("document.getElementById('folder-pick').click(), true");
    if (!(await waitFor("document.querySelectorAll('#folder-disk .s-fitem').length === 1"))) return JSON.stringify(await view());
    await sleep(300);
    await ev("(async () => (await navigator.storage.getDirectory()).removeEntry('eevl-check-gone', { recursive: true }))()");
    if (!(await reload())) return 'não montou';
    const v = await view();
    await sleep(300);
    const stored = await idbHas();
    return /não existe mais/.test(v.note) && /eevl-check-gone/.test(v.note) && v.big === 'Abrir pasta' && v.files.length === 0 && stored === null ? true : JSON.stringify({ v, stored });
  });

  await test('Abrir outra pasta… substitui a guardada: depois de recarregar abre a nova', async () => {
    await setLs({ __perm: 'granted', __pick: 'eevl-check-proj' });
    await seed('eevl-check-proj', { 'a.evls': 'a = 1;\n', 'b.m': 'b = 2;\n' });
    await ev("document.getElementById('folder-pick').click(), true"); // faixa/cabeçalho: Abrir pasta
    if (!(await waitFor("document.getElementById('folder-title').textContent === 'Pasta: eevl-check-proj'"))) return JSON.stringify(await view());
    await sleep(300);
    await setLs({ __perm: 'prompt', __pick: 'eevl-check-other' });
    await seed('eevl-check-other', { 'z.evls': 'z = 1;\n' });
    if (!(await reload())) return 'não montou';
    await ev("document.getElementById('folder-toggle').click(), true");
    await sleep(200);
    const v0 = await view();
    await ev("document.getElementById('folder-other').click(), true"); // o seletor devolve eevl-check-other
    if (!(await waitFor("document.getElementById('folder-title').textContent === 'Pasta: eevl-check-other'"))) return JSON.stringify(await view());
    await sleep(300);
    await setLs({ __perm: 'granted' });
    if (!(await reload())) return 'não montou';
    const v1 = await view();
    return v0.other === 'Abrir outra pasta…' && v1.title === 'Pasta: eevl-check-other' && v1.files.join() === 'z.evls' ? true : JSON.stringify({ v0, v1 });
  });

  const csp2 = await ev('window.__csp');
  record('pasta (reabrir): 0 violações da CSP', !csp2.length, JSON.stringify(csp2));
  return results;
}
