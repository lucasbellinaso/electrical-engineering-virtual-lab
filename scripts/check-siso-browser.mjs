// Verificação do SISO integrado no navegador (Chrome/Edge headless via DevTools):
// 1. regressão de interface: para cada exemplo, as métricas exibidas pelo app integrado
//    coincidem com as do arquivo original fornecido (servido com Plotly local);
// 2. API window.siso: leitura, alteração, validação sem efeito colateral e link "#c=".
// Uso: node scripts/check-siso-browser.mjs   (CHROME=/caminho/do/navegador opcional)
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const ORIGINAL = '/Control Systems/SisoApp - projeto de controladores.html';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
const missing = [];
const server = http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path === '/favicon.ico') { res.writeHead(204).end(); return; }
    const file = resolve(root, '.' + path), rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403).end(); return; }
    let body = await readFile(path.endsWith('/') ? join(file, 'index.html') : file);
    // O original usa Plotly por CDN; a verificação o serve com a mesma versão local, sem rede.
    // Também recebe a proteção de inicialização aprovada pelo autor (renderRows antes da planta),
    // a mesma da integração anterior; sem ela o original para com TypeError ao abrir.
    if (path === ORIGINAL) body = Buffer.from(body.toString('utf8')
      .replace('https://cdn.plot.ly/plotly-2.35.2.min.js', '/assets/vendor/plotly-2.35.2.min.js')
      .replace("function renderRows() {\n", "function renderRows() {\n  if (!P) return;\n"));
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { missing.push(req.url); res.writeHead(404).end(); }
});
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const freePort = async () => { const s = net.createServer(); const p = await listen(s); await new Promise((r) => s.close(r)); return p; };
const port = await listen(server), debugPort = await freePort();
const profile = await mkdtemp(join(tmpdir(), 'eevl-siso-'));
const browser = process.env.CHROME || '/usr/bin/google-chrome';
const chrome = spawn(browser, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--disable-dev-shm-usage', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const json = async (p, o) => { const r = await fetch(`http://127.0.0.1:${debugPort}${p}`, o); if (!r.ok) throw new Error(`DevTools ${r.status}`); return r.json(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(url) {
  let t;
  for (let i = 0; i < 100; i++) { try { t = await json(`/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' }); break; } catch { await sleep(100); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0; const pending = new Map(), errors = [];
  const front = async () => { await fetch(`http://127.0.0.1:${debugPort}/json/activate/${t.id}`); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { ok, fail } = pending.get(m.id); pending.delete(m.id); m.error ? fail(new Error(m.error.message)) : ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const n = ++id; pending.set(n, { ok, fail }); ws.send(JSON.stringify({ id: n, method, params })); });
  // Abas em segundo plano não recebem requestAnimationFrame, de que o app depende: traz a aba à frente.
  const ev = async (expression) => { await front(); const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  // O SISO segue o idioma do EEVL (desde 19/12/2026 roda direto, com a camada de tradução): as comparações são em pt-BR.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}" });
  await cdp('Page.navigate', { url });
  const until = async (expr, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await ev(expr)) return; } catch { /* ainda carregando */ } await sleep(50); } throw new Error('tempo esgotado: ' + expr); };
  return { ev, cdp, until, errors, close: () => ws.close() };
}

const results = [];
async function check(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', `${name}: ${e.message}`]); } }
const assert = (c, m) => { if (!c) throw new Error(m); };
const base = `http://127.0.0.1:${port}`;
const metricsReady = `document.querySelectorAll('#metrics .metric').length > 0 && !!document.querySelector('#plotBode .main-svg')`;
// Seleciona um exemplo e aguarda dois quadros de animação (o cálculo roda em requestAnimationFrame).
const readOut = `const m={};for(const d of document.querySelectorAll('#metrics .metric'))m[d.querySelector('.lbl').textContent]=d.querySelector('b').textContent;return {m, rest:document.getElementById('infoCL').innerText};`;
// Original: escolhe o exemplo de planta e devolve os campos da planta e as saídas. Integrado: aplica os mesmos
// campos pela API (o integrado trocou o seletor de planta pelo menu de exemplos completos).
const pickPreset = (i) => `(async()=>{const s=document.getElementById('preset');s.value='${i}';s.dispatchEvent(new Event('change'));for(let k=0;k<3;k++)await new Promise(r=>requestAnimationFrame(r));const plant={};for(const [id,key] of [['domain','domain'],['Ts','Ts'],['pnum','num'],['pden','den'],['pdelay','delay'],['pade','pade'],['fnum','fnum'],['fden','fden']])plant[key]=document.getElementById(id).value;${readOut.replace('return {m,', 'return {plant, m,')}})()`;
const applyPlant = (plant) => `(async()=>{const s=window.siso; s.reset(); const p=${JSON.stringify('PLANT')}; s.setPlant(JSON.parse(p)); for(let k=0;k<3;k++)await new Promise(r=>requestAnimationFrame(r)); ${readOut}})()`;

try {
  const ref = await open(base + encodeURI(ORIGINAL)), app = await open(`${base}/simulators/control-systems/siso/index.html`);
  await ref.until(metricsReady); await app.until(metricsReady);

  await check('métricas, polos e código MATLAB iguais ao original em todos os exemplos', async () => {
    // Os exemplos do original vêm primeiro; os acrescentados depois (por exemplo, o buck paramétrico) não têm referência.
    const n = await ref.ev(`document.querySelectorAll('#preset option').length - 1`);   // exemplos de planta do original
    assert(n >= 10, `exemplos: ${n}`);
    for (let i = 0; i < n; i++) {
      const b = await ref.ev(pickPreset(i));
      const plant = { ...b.plant, Ts: Number(b.plant.Ts), pade: Number(b.plant.pade) };
      const a = await app.ev(applyPlant().replace('"PLANT"', JSON.stringify(JSON.stringify(plant))));
      // Métricas novas do integrado (tipo, constantes de erro) não existem no original.
      for (const [k, v] of Object.entries(b.m)) {
        // O integrado acrescenta o aviso "não acomodou" ao erro lido antes da acomodação.
        const got = (a.m[k] ?? '').replace(/ ?não acomodou$/, '');
        assert(got === v, `exemplo ${i}, ${k}: integrado "${a.m[k]}", original "${v}"`);
      }
      assert(a.rest === b.rest, `exemplo ${i}: polos ou código diferentes\n${a.rest}\n---\n${b.rest}`);
    }
  });

  await check('API window.siso: resultados coerentes com a tela', async () => {
    const r = await app.ev(`(()=>{const r=window.siso.reset();return {r, m:document.getElementById('metrics').innerText};})()`);
    assert(r.r.ok && r.r.stability === 'stable', JSON.stringify(r.r.messages));
    assert(r.m.includes(r.r.margins.phaseDeg.toFixed(1) + '°'), `margem de fase ${r.r.margins.phaseDeg} ausente em ${r.m}`);
    assert(Math.abs(r.r.step.finalValue - 1) < 0.02, `valor final ${r.r.step.finalValue}`);
    const st = await app.ev(`(()=>{const r=window.siso.setPlant({num:'1', den:'s(0.5s + 1)'});return {t:r.steadyState, txt:document.getElementById('infoErr').innerText, m:document.getElementById('metrics').innerText};})()`);
    // Controlador padrão (integrador e zero real) com motor CC (um integrador): tipo 2.
    assert(st.t.type === 2 && st.t.errors?.ramp === 0, JSON.stringify(st.t));
    assert(st.txt.includes('N = 2') && st.m.includes('Tipo do sistema'), st.txt);
  });

  await check('API: alterar planta, ganho e fatores; erros não alteram o estado', async () => {
    const out = await app.ev(`(()=>{
      const s=window.siso; s.reset();
      const a=s.setPlant({num:'1', den:'s(0.5s + 1)'});
      const b=s.setController({rows:[{type:'integrator'}]}); const g=s.setGain(2);
      const f=s.addFactor({type:'real zero', w:4}); const cfg=s.getConfig();
      let err=''; try { s.setPlant({domain:'x'}); } catch(e) { err=e.name; }
      const same=JSON.stringify(s.getConfig())===JSON.stringify(cfg);
      const shown=document.getElementById('pden').value, gainShown=document.getElementById('klin').value;
      const series=s.getResults({series:true, maxPoints:200});
      return {a:a.plant.den, g:g.gain.linear, rows:f.controller.zeros.length, err, same, shown, gainShown, n:series.stepResponse.t.length, json:JSON.stringify(series).length};
    })()`);
    assert(JSON.stringify(out.a) === JSON.stringify([0.5, 1, 0]), `den ${out.a}`);
    assert(Math.abs(out.g - 2) < 1e-12 && out.gainShown === '2', `ganho ${out.g} / ${out.gainShown}`);
    assert(out.rows === 1, 'zero do controlador');
    assert(out.err === 'TypeError' && out.same, 'erro deve ser TypeError e não alterar a configuração');
    assert(out.shown === 's(0.5s + 1)', `campo da planta: ${out.shown}`);
    assert(out.n <= 201 && out.json > 0, `séries: ${out.n}`);
  });

  await check('ganho K entra uma única vez: polos de malha fechada e G_c exibido', async () => {
    // G_c = 2·(s + 1)/s e G_p = 1/(s² + s + 1): 1 + G_c·G_p = 0 ⇒ s³ + s² + 3s + 2 = 0.
    const r = await app.ev(`(()=>{const s=window.siso; s.reset(); s.setPlant({num:'1', den:'s^2 + s + 1'});
      s.setController({rows:[{type:'integrator'},{type:'real zero', w:1}]}); const out=s.setGain(2);
      return {cl:out.closedLoopPoles, gc:out.controller, txt:document.getElementById('ctrlTF').innerText, info:document.getElementById('infoGc').innerText};})()`);
    const char = (x) => { let re = 1, im = 0; const [a, b] = x; const mul = (c, d) => { [re, im] = [re * c - im * d, re * d + im * c]; };
      // avalia s³ + s² + 3s + 2 por Horner
      let pr = 1, pi = 0; for (const c of [1, 3, 2]) { [pr, pi] = [pr * a - pi * b + c, pr * b + pi * a]; } return Math.hypot(pr, pi); };
    assert(r.cl.length === 3 && r.cl.every((x) => char(x) < 1e-9), JSON.stringify(r.cl));
    assert(JSON.stringify(r.gc.num) === '[2,2]' && JSON.stringify(r.gc.den) === '[1,0]', JSON.stringify(r.gc));
    assert(!r.txt.includes('·K') && !r.info.includes('·K'), r.txt + ' | ' + r.info);
  });

  await check('planta paramétrica: família, pior caso, gráficos e validação', async () => {
    const r = await app.ev(`(()=>{const s=window.siso; s.reset();
      // G = k/(s(T s + 1)) com k e T variando; vértices: 4 plantas
      let out = s.setConfig({plant:{num:'k', den:'s(T s + 1)'}, params:{rows:[{name:'k',nom:1,min:0.5,max:2},{name:'T',nom:0.5,min:0.2,max:1}], family:{mode:'vertices'}},
        ctrl:{rows:[{type:'real zero', w:1},{type:'real pole', w:10}], kdb:0, sign:1}});
      const fam = out.family, nominalPm = out.margins.phaseDeg;
      const metrics = document.getElementById('metrics').innerText, info = document.getElementById('famInfo').innerText;
      const traces = ['plotBode','plotRL','plotStep'].map(id => document.getElementById(id).data.filter(d => /família/.test(d.name||'')).length);
      const grid = s.setFamily({mode:'grid', n:3}).family.count;
      const mc = s.setFamily({mode:'montecarlo', count:20, seed:7}); const mc2 = s.setFamily({mode:'montecarlo', count:20, seed:7});
      let err=''; try { s.setParameters([{name:'s',nom:1,min:0,max:2}]); } catch(e) { err=e.name; }
      const rowsShown = document.querySelectorAll('#paramRows tr').length;
      return {fam, nominalPm, metrics, info, traces, grid, mcSame: JSON.stringify(mc.family.members.map(m=>m.values))===JSON.stringify(mc2.family.members.map(m=>m.values)), mcCount: mc.family.count, err, rowsShown};})()`);
    assert(r.fam && r.fam.count === 4, JSON.stringify(r.fam && r.fam.count));
    // pior margem de fase: a menor entre as plantas; a nominal está entre elas
    const pms = r.fam.members.map((m) => m.phaseDeg);
    assert(Math.abs(r.fam.worst.phaseDeg - Math.min(...pms)) < 1e-9 && r.fam.worst.phaseDeg <= r.nominalPm, JSON.stringify(r.fam.worst));
    assert(/pior:/.test(r.metrics) && /família: \d+ de 4/.test(r.metrics), r.metrics);
    assert(/Família: 4 planta/.test(r.info), r.info);
    assert(JSON.stringify(r.traces) === '[2,1,1]', JSON.stringify(r.traces));   // Bode: módulo e fase
    assert(r.grid === 9 && r.mcCount === 20 && r.mcSame, JSON.stringify(r));
    assert(r.err === 'TypeError' && r.rowsShown === 4, `${r.err} ${r.rowsShown}`);
  });

  await check('interação: arrastar zero no lugar das raízes e no Bode, clicar no lugar para K e arrastar o ganho', async () => {
    const mouse = async (type, x, y) => app.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const dragTo = async (a, b) => { await mouse('mousePressed', a.x, a.y); for (let k = 1; k <= 5; k++) await mouse('mouseMoved', a.x + (b.x - a.x) * k / 5, a.y + (b.y - a.y) * k / 5); await mouse('mouseReleased', b.x, b.y); await app.ev('new Promise(r=>setTimeout(r,200))'); };
    const px = (id, xv, yv, xn = 'xaxis', yn = 'yaxis') => app.ev(`(()=>{const gd=document.getElementById('${id}');gd.scrollIntoView({block:'center'});const L=gd._fullLayout,r=gd.getBoundingClientRect();return {x:r.left+L.${xn}._offset+L.${xn}.l2p(${xv}),y:r.top+L.${yn}._offset+L.${yn}.l2p(${yv})};})()`);
    await app.ev(`(()=>{const s=window.siso; s.reset(); s.setConfig({funit:'rad', plant:{num:'1', den:'s^2 + s + 1'}, ctrl:{rows:[{type:'integrator'},{type:'real zero', w:1}], kdb:0, sign:1}}); return new Promise(r=>setTimeout(r,300));})()`);
    // 1) zero em s = −1 arrastado até s = −3 no lugar das raízes
    const a = await px('plotRL', -1, 0), b = await px('plotRL', -3, 0);
    await dragTo(a, b);
    const w1 = await app.ev('window.siso.getConfig().ctrl.rows[1].w');
    assert(Math.abs(w1 - 3) < 0.15, `zero após arraste no lugar das raízes: ${w1}`);
    // 2) clique sobre um ponto do lugar escolhe o K desse ponto
    const loc = await app.ev(`(()=>{const gd=document.getElementById('plotRL'), L=gd._fullLayout, tr=gd.data.find(d=>d.name==='lugar das raízes');
      const inR=(v,r)=>v>Math.min(...r)&&v<Math.max(...r); const i=tr.x.findIndex((x,k)=>tr.customdata[k]>5&&tr.customdata[k]<15&&inR(x,L.xaxis.range)&&inR(tr.y[k],L.yaxis.range)&&Math.abs(tr.y[k])>0.2);
      return {x:tr.x[i], y:tr.y[i], k:tr.customdata[i]};})()`);
    const c = await px('plotRL', loc.x, loc.y);
    await mouse('mousePressed', c.x, c.y); await mouse('mouseReleased', c.x, c.y); await app.ev('new Promise(r=>setTimeout(r,200))');
    const kdb = await app.ev('window.siso.getConfig().ctrl.kdb');
    assert(Math.abs(kdb - loc.k) < 0.05, `K pelo clique: ${kdb} dB, esperado perto de ${loc.k} dB`);
    // 3) zero no Bode (fase) arrastado de ω = 3 para ω = 10 rad/s
    const ph = await app.ev(`(()=>{const tr=document.getElementById('plotBode').data.find(d=>d.name==='T (malha aberta)'&&d.yaxis==='y2'); let i=0,b=Infinity; tr.x.forEach((x,k)=>{const d=Math.abs(Math.log10(x)-Math.log10(${w1}));if(d<b){b=d;i=k;}}); return tr.y[i];})()`);
    const d0 = await px('plotBode', Math.log10(w1), ph, 'xaxis2', 'yaxis2'), d1 = { x: (await px('plotBode', 1, ph, 'xaxis2', 'yaxis2')).x, y: d0.y };
    await dragTo(d0, d1);
    const w2 = await app.ev('window.siso.getConfig().ctrl.rows[1].w');
    assert(Math.abs(Math.log10(w2) - 1) < 0.03, `zero após arraste no Bode: ${w2}`);
    // 4) curva de módulo de T arrastada 10 dB para cima: ganho +10 dB
    const k0 = await app.ev('window.siso.getConfig().ctrl.kdb');
    const mg = await app.ev(`(()=>{const tr=document.getElementById('plotBode').data.find(d=>d.name==='T (malha aberta)'&&d.yaxis==='y'); const i=Math.floor(tr.x.length*0.3); return {lx:Math.log10(tr.x[i]), db:tr.y[i]};})()`);
    const g0 = await px('plotBode', mg.lx, mg.db), g1 = await px('plotBode', mg.lx, mg.db + 10);
    await dragTo(g0, g1);
    const k1 = await app.ev('window.siso.getConfig().ctrl.kdb');
    assert(Math.abs(k1 - k0 - 10) < 0.3, `ganho: ${k0} → ${k1}`);
  });

  await check('exemplos do topo: todos carregam, com malha fechada estável; ?example= abre um exemplo', async () => {
    const r = await app.ev(`(async()=>{const btn=document.getElementById('btnExamples'); const out=[];
      const n=document.querySelectorAll('#exMenu button').length;
      for(let i=0;i<n;i++){ btn.click(); document.querySelectorAll('#exMenu button')[i].click(); for(let k=0;k<3;k++)await new Promise(r=>requestAnimationFrame(r));
        const res=window.siso.getResults(); out.push({name:document.querySelectorAll('#exMenu button')[i].firstChild.textContent, ok:res.ok, st:res.stability, pm:res.margins.phaseDeg}); }
      return out;})()`);
    assert(r.length >= 10, `exemplos: ${r.length}`);
    for (const e of r) assert(e.ok && e.st === 'stable' && (e.pm === null || e.pm > 20), `${e.name}: ${JSON.stringify(e)}`);
    // endereço antigo (app.html) redireciona para index.html mantendo ?example=
    const other = await open(`${base}/simulators/control-systems/siso/app.html?example=dc-motor-lead`); await other.until(metricsReady);
    const den = await other.ev(`window.siso.getConfig().plant.den`);
    assert(den === 's(0.5s + 1)', den);
    other.close();
  });

  await check('Nyquist e Nichols sob demanda, painel lateral ajustável e lugar das raízes sem WebGL', async () => {
    const r = await app.ev(`(async()=>{const card=document.getElementById('cardNyq'); const hidden0=card.hidden;
      document.getElementById('btnNyq').click(); for(let k=0;k<3;k++)await new Promise(r=>requestAnimationFrame(r));
      const nyq=document.getElementById('plotNyq').data.map(d=>d.name), nic=document.getElementById('plotNic').data.map(d=>d.name);
      // ponto crítico e curva: o primeiro ponto da curva de Nyquist vale T(jω) na menor frequência do Bode
      const tr=document.getElementById('plotNyq').data.find(d=>d.name==='T, ω > 0');
      document.getElementById('btnNyq').click();
      const aside=document.querySelector('aside'), w0=aside.getBoundingClientRect().width, sp=document.getElementById('splitter');
      sp.focus(); for(let k=0;k<3;k++) sp.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
      const w1=aside.getBoundingClientRect().width;
      const rlType=document.getElementById('plotRL').data.find(d=>d.name==='lugar das raízes').type;
      return {hidden0, hidden1:card.hidden, nyq, nic, n:tr.x.length, w0, w1, rlType, webgl:/WebGL/.test(document.getElementById('plotRL').innerText)};})()`);
    assert(r.hidden0 && r.hidden1, 'cartão de Nyquist deve começar e terminar oculto');
    assert(r.nyq.includes('ponto crítico −1') && r.nyq.includes('T, ω < 0') && r.nic.includes('T'), JSON.stringify(r));
    assert(Math.abs(r.w1 - r.w0 - 60) < 2, `largura do painel: ${r.w0} → ${r.w1}`);
    assert(r.rlType === 'scatter' && !r.webgl, `sem WebGL o lugar usa SVG: ${r.rlType}`);
  });

  await check('link #c= da configuração atual reabre a mesma configuração', async () => {
    const { url, cfg } = await app.ev(`(async()=>{navigator.clipboard.writeText=async()=>{};window.siso.setPlant({den:'(s + 1)^3'});document.getElementById('btnLink').click();await new Promise(r=>setTimeout(r,100));return {url:location.href, cfg:window.siso.getConfig()};})()`);
    assert(url.includes('#c='), 'link sem configuração');
    const other = await open(url); await other.until(metricsReady);
    const cfg2 = await other.ev('window.siso.getConfig()');
    assert(JSON.stringify(cfg2) === JSON.stringify(cfg), 'configuração diferente após abrir o link');
    other.close();
  });

  await check('forma paralela PID, margens mínimas da família e abrir o código no EEVL Scripts', async () => {
    const r = await app.ev(`(async()=>{
      window.siso.loadConfig(window.siso.getConfig());
      window.siso.setConfig({params:{rows:[{name:'k',nom:1.5,min:1,max:2},{name:'a',nom:2,min:1,max:3}], family:{mode:'vertices'}}, plant:{domain:'c', num:'k', den:'(s + a)(s + 2)', delay:'0'}});
      window.siso.setController({rows:[{type:'integrator',en:true},{type:'real zero',w:1,en:true},{type:'real zero',w:3,en:true},{type:'real pole',w:20,en:true}]});
      await new Promise(r=>setTimeout(r,300));
      const res = window.siso.getResults();
      let opened=''; window.open=(u)=>{opened=u; return null;};
      document.getElementById('openS').click();
      return {pid:res.pid, worst:res.family&&res.family.worst, fam:document.getElementById('infoFam').innerText,
        tiles:[...document.querySelectorAll('#metrics .lbl')].map(x=>x.textContent), mtext:document.getElementById('metrics').innerText, pidTxt:document.getElementById('infoPid').innerText,
        code:document.getElementById('codeS').textContent, opened};})()`);
    assert(r.pid && r.pid.form === 'PID' && r.pid.Tf > 0, `pid: ${JSON.stringify(r.pid)}`);
    assert(/mínima: .*°/.test(r.mtext) && /mínima: /.test(r.mtext.split('Margem de ganho')[1] || ''), `métricas: ${r.mtext}`);
    assert(/Margem de fase mínima: .*°/.test(r.fam) && /k = /.test(r.fam), `família: ${r.fam}`);
    assert(/Kp = .*Ki = .*Kd = .*Tf = /.test(r.code) && /for k = 1:4/.test(r.code) && /\[PmMin, iPm\] = min\(Pmf\)/.test(r.code), 'código sem PID ou família');
    assert(/experiments\/scripts\/index\.html\?import=[a-z0-9]+$/.test(r.opened), `url: ${r.opened}`);
    const sc = await open(r.opened);
    await sc.until(`document.body.dataset.ready === '1'`, 30000);
    const got = await sc.ev(`(()=>{const host=document.querySelector('.s-cm-host'); const t=(host&&host.shadowRoot||document).querySelector('.cm-content') || host; return {txt: t ? t.innerText : document.querySelector('textarea')?.value, url: location.href,
      tabs:[...document.querySelectorAll('[role=tab]')].map(x=>x.textContent.trim()), msg: document.getElementById('announce')?.textContent || ''};})()`);
    assert(got.txt && got.txt.includes('Kp = ') && got.tabs.some((x) => x.includes('projeto_SISO')), `o EEVL Scripts não abriu o código: ${JSON.stringify(got).slice(0, 400)}`);
    assert(!got.url.includes('import='), 'import= continua na URL');
    sc.close();
  });

  await check('controles de arquivo presentes e configuração inválida não é salva', async () => {
    const r = await app.ev(`(()=>{const b=[...document.querySelectorAll('#projectBox [data-project]')].map(x=>x.dataset.project);
      const el=document.getElementById('Ts'); el.value=''; el.dispatchEvent(new Event('change'));
      let err=''; try { window.siso.getConfig(); } catch(e) { err=e.name; }
      el.value='0.1'; el.dispatchEvent(new Event('change'));
      return {b, err, txt:document.querySelector('#projectBox [data-project=save]').textContent};})()`);
    for (const k of ['new', 'open', 'save', 'saveAs']) assert(r.b.includes(k), `botão ${k}`);
    assert(r.err === 'TypeError', 'Ts vazio deveria invalidar a configuração');
    assert(r.txt === 'Salvar', `texto: ${r.txt}`);
  });

  // A tradução já se repetiu a cada quadro, com um núcleo do processador ocupado na página parada.
  await check('página parada não refaz a tradução, nos três idiomas', async () => {
    for (const lang of ['en', 'es', 'pt-BR']) {
      await app.ev(`(() => { const x = document.querySelector('#language'); x.value = '${lang}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await sleep(1500);
      const changes = await app.ev(`new Promise(done => {
        let count = 0;
        const observer = new MutationObserver(list => { count += list.length; });
        observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(() => { observer.disconnect(); done(count); }, 1000);
      })`);
      assert(await app.ev('document.documentElement.lang') === lang, `idioma ${lang}`);
      assert(changes === 0, `${lang}: ${changes} alterações em 1 s`);
    }
  });

  await check('sem erros no console', async () => { assert(!app.errors.length && !missing.length, [...app.errors, ...missing].join('\n')); });
  ref.close(); app.close();
} finally {
  chrome.kill(); server.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
for (const [s, n] of results) console.log(`${s}  ${n}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
