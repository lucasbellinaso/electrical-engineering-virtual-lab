// Visualizador de tabelas do Workspace do EEVL Scripts em Chrome real (scripts/check-script-studio-browser.mjs --only-table-view;
// docs/PROPOSTA-SCRIPTS-TABLE.md, etapa E): botão no Workspace, grade virtual (só a janela visível no DOM), rolagem, ordenação da
// vista sem mudar a tabela, tabela grande demais (só o esquema), Stop que restaura o snapshot e clear com o visualizador aberto.
// Imprime as medições de abertura, rolagem, ordenação e memória (performance.memory) com 500, 10 mil e 240 mil linhas.
import { createStudioHarness, sleep } from './studio-harness.mjs';

export async function runTableViewChecks({ cdp, events, base }) {
  const { results, record, test, ev, consoleText } = createStudioHarness({ cdp });
  const waitFor = async (expr, ms = 10000) => {
    const t0 = Date.now();
    for (;;) { let v; try { v = await ev(expr); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) return false; await sleep(80); }
  };
  const idle = () => waitFor("!document.getElementById('run').disabled", 60000);
  const typeCmd = async (line) => {
    await idle();
    await ev(`(() => { const c = document.getElementById('cmd'); c.value = ${JSON.stringify(line)}; document.getElementById('cmd-form').requestSubmit(); return true; })()`);
    await sleep(80);
    await idle();
    await sleep(150);
  };
  const frames = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))';
  const heap = 'performance.memory ? performance.memory.usedJSHeapSize : 0';
  const state = () => ev(`(() => { const d = document.querySelector('.s-tv'); if (!d) return null; const rows = [...d.querySelectorAll('.s-tv-body .s-tv-row')];
    return { open: d.open, rows: rows.length, first: rows[0] ? [...rows[0].children].map((c) => c.textContent) : null, note: d.querySelector('.s-tv-note').textContent,
      size: d.querySelector('.s-tv-size').textContent, heads: [...d.querySelectorAll('.s-tv-header [role=columnheader]')].map((h) => [h.querySelector('.s-tv-name')?.textContent ?? h.textContent, h.getAttribute('aria-sort')]) }; })()`);
  const openTable = (name) => ev(`(async () => { const b = document.querySelector('#ws-body tr[data-name="${name}"] .s-ws-open'); if (!b) return null;
    const h0 = ${heap}; const t0 = performance.now(); b.click(); await ${frames}; return { ms: performance.now() - t0, heap: (${heap}) - h0 }; })()`);
  const closeView = () => ev("(document.querySelector('.s-tv')?.open && document.querySelector('.s-tv').close(), true)");
  const measures = [];

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('eevl-language','pt-BR');localStorage.setItem('eevl-theme','light');" });
  events.length = 0;
  await cdp('Page.navigate', { url: `${base}/experiments/scripts/index.html` });
  if (!(await waitFor("document.body.dataset.ready === '1'", 20000))) { record('a página monta', false, 'não montou'); return results; }

  for (const n of [500, 10000, 240000]) {
    await test(`${n} linhas: abrir, rolar e ordenar com só a janela visível no DOM`, async () => {
      await closeView();
      await typeCmd(`T = table((1:${n})', sin((1:${n})'), cos((1:${n})'), mod((1:${n})', 7), 'VariableNames', {'k', 's', 'c', 'm'})`);
      if (!(await waitFor('!!document.querySelector(\'#ws-body tr[data-name="T"] .s-ws-open\')', 10000))) return 'sem botão de abrir no Workspace';
      const open = await openTable('T');
      const st = await state();
      if (!st?.open || st.rows < 1 || st.rows > 80) return JSON.stringify({ open, st });
      if (st.first[0] !== '1' || st.first[1] !== '1') return `primeira linha ${JSON.stringify(st.first)}`;
      const scroll = await ev(`(async () => { const s = document.querySelector('.s-tv-scroll'); const t0 = performance.now(); let ok = true;
        for (let k = 1; k <= 20; k++) { s.scrollTop = (s.scrollHeight - s.clientHeight) * k / 20; await ${frames}; }
        const ms = (performance.now() - t0) / 20; const rows = document.querySelectorAll('.s-tv-body .s-tv-row');
        return { ms, rows: rows.length, last: rows[rows.length - 1].firstElementChild.textContent }; })()`);
      if (scroll.rows > 80 || scroll.last !== String(n)) return `rolagem ${JSON.stringify(scroll)}`;
      const sort = await ev(`(async () => { const s = document.querySelector('.s-tv-scroll'); s.scrollTop = 0; await ${frames};
        const b = [...document.querySelectorAll('.s-tv-header button.s-tv-name')].find((x) => x.textContent.startsWith('s'));
        const t0 = performance.now(); b.click(); await ${frames}; const ms = performance.now() - t0;
        const row = [...document.querySelector('.s-tv-body .s-tv-row').children].map((c) => c.textContent); return { ms, row }; })()`);
      measures.push(`${n} linhas: abrir ${open.ms.toFixed(1)} ms, rolar ${scroll.ms.toFixed(1)} ms por salto (dois quadros), ordenar ${sort.ms.toFixed(1)} ms, heap +${(open.heap / 1e6).toFixed(1)} MB`);
      const st2 = await state();
      if (st2.heads.find((h) => h[0].startsWith('s'))?.[1] !== 'ascending') return `cabeçalho ${JSON.stringify(st2.heads)}`;
      // a primeira linha da vista é o menor seno da tabela (perto de -1; '-9.9999e-01' com 500 linhas)
      if (!(Number(sort.row[2]) < -0.99)) return `menor seno ${JSON.stringify(sort.row)}`;
      await closeView();
      await typeCmd('disp(T{1, 2} == sin(1))');
      return (await consoleText()).trimEnd().endsWith('1') ? true : 'a tabela mudou com a ordenação da vista';
    });
  }

  await test('tabela grande demais para o Workspace mostra o esquema e como ver as linhas', async () => {
    await closeView();
    await typeCmd("G = table(zeros(600000, 1), true(600000, 1), 'VariableNames', {'a', 'b'})");
    if (!(await waitFor('!!document.querySelector(\'#ws-body tr[data-name="G"] .s-ws-open\')', 10000))) return 'sem botão';
    await openTable('G');
    const st = await state();
    await closeView();
    return st.open && st.rows === 0 && /head\(G, k\)/.test(st.note) && st.heads.length === 3 && st.size.includes('600000') ? true : JSON.stringify(st);
  });

  await test('Stop restaura o Workspace e o visualizador mostra a tabela de antes', async () => {
    await closeView();
    await typeCmd("R = table((1:3)', 'VariableNames', {'x'})");
    await ev(`(() => { const c = document.getElementById('cmd'); c.value = "R = table([7; 7], 'VariableNames', {'x'}); k = 0; while true, k = k + 1; end"; document.getElementById('cmd-form').requestSubmit(); return true; })()`);
    if (!(await waitFor("document.getElementById('stop').disabled === false", 5000))) return 'não começou';
    await sleep(400);
    await ev("document.getElementById('stop').click(), true");
    await idle();
    await sleep(300);
    const h0 = Date.now();
    await openTable('R');
    const st = await state();
    await closeView();
    return st.open && st.rows === 3 && st.first[1] === '1' ? true : JSON.stringify({ st, ms: Date.now() - h0 });
  });

  await test('com o visualizador aberto, uma nova execução atualiza a vista e clear avisa que a tabela sumiu', async () => {
    await typeCmd("Q = table([3; 1; 2], 'VariableNames', {'v'})");
    await openTable('Q');
    await typeCmd("Q = table([9; 8], 'VariableNames', {'v'})");
    const a = await state();
    await typeCmd('clear Q');
    const b = await state();
    await closeView();
    return a.rows === 2 && a.first[1] === '9' && /não existe mais/.test(b.note) && b.rows === 0 ? true : JSON.stringify({ a, b });
  });

  const errors = events.filter((e) => e.method === 'Runtime.exceptionThrown');
  record('sem exceções na página', errors.length === 0, errors.map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).join(' | '));
  for (const m of measures) console.log(`  medição: ${m}`);
  return results;
}
