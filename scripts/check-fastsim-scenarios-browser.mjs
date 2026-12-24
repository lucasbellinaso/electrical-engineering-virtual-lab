// Real-browser check of the Scenarios tab of FastSim (docs/FAST-SIM.md, "Cenários"): the values of the Model tab saved as a scenario, another one opened, a change
// that would be lost, the chosen ones simulated, each with its result, compared and saved, a protected model, the .evlm and the phone.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-scenarios-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model painel
  parameters
    G = param(10, label='Tensão')
    n = param(1, structural=true)
    L = param(2)
  end
  netlist
    S = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=G)
    for k = 1:n
      R(k) = resistor(p=x, n=gnd, R=L)
    end
  end
  probes
    vx = probe(net=V.p)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
  \`\`\`evls post
  plot(t, vx); title(scenario);
  writematrix([t vx], [scenario '_script.csv']);
  \`\`\`
end
`;
const click = (sel) => ev(`(()=>{const b=document.querySelector(${J(sel)});if(!b||b.disabled)throw new Error('no button '+${J(sel)});b.click();return true})()`);
const cell = (name) => `[...document.querySelectorAll('#pane-model .fs-table tr')].find(r=>r.querySelector('[data-col=name]')?.value===${J(name)}).querySelector('td [data-col=value]')`;
const type = (sel, v) => ev(`(()=>{const i=${sel};i.value=${J(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
const values = () => ev(`(()=>{const m=${T}.buildModel();return [...['G','n','L'].map(k=>Number(m.parameters[k].value)),m.simulation.tStop]})()`);
const cards = () => ev("(()=>[...document.querySelectorAll('.fs-scn')].map(c=>[c.dataset.name,c.querySelector('.fs-scn-badge')?.dataset.kind??'',c.querySelector('.fs-scn-values')?.textContent??'']))()");
const settle = () => sleep(80), status = () => ev("document.querySelector('#run-status').textContent");
const addAs = async (label) => { await type("document.querySelector('#scn-label')", label); await click('#scn-add'); await settle(); };
const open = async (name) => { await click(`.fs-scn[data-name=${name}] [data-act=open]`); await settle(); };
try {
  await size(1366, 850);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{};window.__saved=[];const u=URL.createObjectURL;URL.createObjectURL=(b)=>{const r=u(b);if(b?.type?.startsWith('text/csv'))b.text().then(t=>{window.__blobs??={};window.__blobs[r]=t});return r};HTMLAnchorElement.prototype.click=new Proxy(HTMLAnchorElement.prototype.click,{apply(f,a,x){if(a.download)window.__saved.push([a.download,a.href]);else Reflect.apply(f,a,x)}});"});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev(`${T}.openModelText(${J(MODEL)},'painel.evlm')`); await click('#tab-scenarios');
  assert.match(await ev("document.querySelector('#pane-scenarios').textContent"), /Nenhum cenário ainda/);

  // from the values of the Model tab: the first holds nothing, a second one brings what changed to both
  await addAs('Sol'); assert.deepEqual(await cards(), [['sol', 'open', '']]);
  await type(cell('G'), '4'); await type(cell('n'), '2'); await settle(); await addAs('Sombra, duas cargas');
  let c = await cards();
  assert.deepEqual(c.map((x) => x.slice(0, 2)), [['sol', ''], ['sombra_duas_cargas', 'open']]);
  assert.match(c[0][2], /G10.*n1/); assert.match(c[1][2], /G4.*n2/);
  await shot('dois');
  await open('sol'); assert.deepEqual(await values(), [10, 1, 2, 1e-3]); assert.equal((await cards())[0][1], 'open');
  // a parameter of no scenario is common: opening another keeps it
  await type(cell('L'), '5'); await settle(); assert.match(await ev("document.querySelector('.fs-scn-note').textContent"), /^L: não faz parte/);
  await open('sombra_duas_cargas'); assert.deepEqual(await values(), [4, 2, 5, 1e-3]);
  // a change that would be lost is said first
  await type(cell('G'), '6'); await settle(); assert.equal((await cards())[1][1], 'changed');
  await click('.fs-scn[data-name=sol] [data-act=open]'); await settle();
  assert.match(await ev("document.querySelector('.fs-scn-lose').textContent"), /não estão em nenhum cenário/); assert.equal((await values())[0], 6, 'nothing is lost yet'); await shot('aviso');
  await click('[data-act=cancel]'); await settle(); await click('.fs-scn[data-name=sombra_duas_cargas] [data-act=update]'); await settle();
  assert.match((await cards())[1][2], /G6/); await open('sol'); assert.equal((await values())[0], 10);
  console.log('PASS  saved from the Model tab, opened, shared values kept, a change not lost');

  // a new name, the CSV box or a removal between a change and saving it do not lose what the other scenarios had
  await ev(`${T}.openModelText(${J(MODEL.replace('model painel', 'model dois'))},'dois.evlm')`); await settle(); await addAs('Base'); await type(cell('L'), '20'); await settle();
  await click('.fs-scn[data-name=base] .fs-scn-save input'); await settle(); await ev(`(${T}.scenarioActions.rename('base','Primeiro'),true)`); await settle();
  assert.match(await ev("document.querySelector('.fs-scn-note').textContent"), /^L: não faz parte/); await addAs('Duplo');
  await open('base'); assert.equal((await values())[2], 2); await open('duplo'); assert.equal((await values())[2], 20);
  await ev("[...document.querySelectorAll('#doc-tabs [role=tab]')].find(t=>/painel/.test(t.textContent)).click()"); await settle(); assert.deepEqual((await cards()).map((x) => x[0]), ['sol', 'sombra_duas_cargas']);

  // the text, and nothing of the circuit in it changed
  const text = await ev(`${T}.modelEvlmText()`);
  assert.match(text, /sombra_duas_cargas = scenario\(label='Sombra, duas cargas', values=\{G: 6, n: 2\}\)/); assert.match(text, /R\(k\) = resistor/);

  // each scenario with its circuit, its result and its files
  await click('.fs-scn[data-name=sol] .fs-scn-save input'); await settle();
  const marks = () => ev("Object.fromEntries([...document.querySelectorAll('.fs-scn[data-scenario]')].map(c=>[c.dataset.name,c.querySelector('[data-result]').dataset.result+(c.querySelector('[data-shown]')?'*':'')]))");
  const last = () => ev("window.__fastSimLastResult?.signals.vx?.at(-1)??null"), figure = () => ev(`${T}.figures.snapshot().figures.map(f=>[f.spec.sgtitle??'',f.spec.axes[0].title,f.spec.axes[0].traces[0].y.at(-1)])`);
  assert.deepEqual(await marks(), {sol: 'none', sombra_duas_cargas: 'none'}); assert.match(await ev("document.querySelector('#scn-run').textContent"), /Simular selecionados \(2\)/);
  // stopped: nothing is kept
  await click('#scn-run'); await wait(() => ev("!document.querySelector('#stop-sim').hidden"), 'running'); await click('#stop-sim'); await sleep(400); await open('sol'); await ev('(window.__saved.length=0,true)');
  await click('#scn-run'); await wait(async () => /cenários simulados|Não terminaram/.test(await status()), 'the scenarios ran', 40000); assert.match(await status(), /2 cenários simulados/); await settle();
  // each scenario brings its result back, without running and without going to Compare
  assert.deepEqual(await marks(), {sol: 'done*', sombra_duas_cargas: 'done'}); assert.equal(await last(), 10); assert.equal((await values())[0], 10, 'the open one stays open'); await shot('simulados');
  assert.equal(await ev("document.querySelector('#wtab-cmp').getAttribute('aria-selected')"), 'false'); assert.equal(await ev(`${T}.savedRuns.list().length`), 0);
  await open('sombra_duas_cargas'); assert.equal(await last(), 6); assert.deepEqual((await figure()).map((f) => f[2]), [6]); assert.deepEqual(await marks(), {sol: 'done', sombra_duas_cargas: 'done*'}); assert.equal(await ev(`${T}.scenarioState().running`), false);
  await open('sol'); assert.equal(await last(), 10); assert.equal((await figure())[0][0], '', 'not said to be old');
  const saved = await ev('window.__saved.map(([n,h])=>[n,window.__blobs[h]])');
  assert.deepEqual(saved.map((x) => x[0]).sort(), ['painel-sol.csv', 'sol_script.csv', 'sombra_duas_cargas_script.csv']);
  assert.match(saved.find((x) => x[0] === 'painel-sol.csv')[1], /^t,vx\n0,10\n/);
  // where a component is does not make a result old; a value of the circuit does, and going back to it does not
  await ev(`(${T}.stack.moveComponents(['V'],20,0),true)`); await settle(); assert.deepEqual(await marks(), {sol: 'done*', sombra_duas_cargas: 'done'});
  await type(cell('L'), '8'); await settle(); assert.deepEqual(await marks(), {sol: 'old*', sombra_duas_cargas: 'old'}); await open('sombra_duas_cargas'); assert.equal(await last(), 6); assert.match((await figure())[0][0], /anterior|antig|desatual/i); await shot('desatualizado');
  await type(cell('L'), '5'); await settle(); await open('sol'); assert.deepEqual(await marks(), {sol: 'done*', sombra_duas_cargas: 'done'});
  // only the chosen ones, and one by its play
  await ev(`(${T}.scnResults.clear(),true)`); await click('.fs-scn[data-name=sol] [data-act=select]'); await settle(); assert.match(await ev("document.querySelector('#scn-run').textContent"), /\(1\)/);
  await click('#scn-run'); await wait(async () => /1 cenário simulado/.test(await status()), 'one ran', 40000); await settle(); assert.deepEqual(await marks(), {sol: 'none', sombra_duas_cargas: 'done*'}); assert.deepEqual((await values()).slice(0, 2), [6, 2]);
  await click('.fs-scn[data-name=sol] [data-act=run]'); await wait(async () => /concluída/.test(await status()), 'by its play'); await settle(); assert.deepEqual(await marks(), {sol: 'done*', sombra_duas_cargas: 'done'}); assert.equal(await last(), 10);
  // the menu: compare on request, and the files
  const menu = async (name, id) => { await ev(`document.querySelector('.fs-scn[data-name=${name}]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:300}))`); await wait(() => ev("!!document.querySelector('.ce-ctx')"), 'menu'); if (id) await click(`.ce-ctx [data-id=${id}]`); };
  await click('.fs-scn[data-name=sol] [data-act=select]'); await settle(); await menu('sol'); await shot('menu'); await click('.ce-ctx [data-id=compare]');
  assert.equal(await ev("document.querySelector('#wtab-cmp').getAttribute('aria-selected')"), 'true'); await sleep(400); await shot('comparar');
  const runs = await ev(`${T}.savedRuns.list().map(r=>[r.name,r.series.find(s=>s.label==='vx').y.at(-1)])`); assert.deepEqual(Object.fromEntries(runs), {'Sombra, duas cargas': 6, Sol: 10});
  assert.match(await ev("document.querySelector('.fs-cmp-figs').textContent"), /Sombra, duas cargas.*Sol|Sol.*Sombra, duas cargas/, 'both curves in the figure of the script');
  const downloads = () => ev("window.__files.map(([n,b])=>[n,b])");
  await ev("(()=>{window.__files=[];const make=URL.createObjectURL,kept=new Map();URL.createObjectURL=(b)=>{const u=make(b);kept.set(u,b);return u};HTMLAnchorElement.prototype.click=function(){const n=this.download;kept.get(this.href).arrayBuffer().then(b=>{window.__files.push([n,btoa(String.fromCharCode(...new Uint8Array(b)))])})};return true})()");
  await menu('sol', 'save-csv'); await wait(async () => (await downloads()).length === 1, 'zip of the signals');
  await menu('sol', 'save-figures'); await wait(async () => (await downloads()).length === 2, 'the figure', 20000);
  const [[zipName, zip], [pngName, png]] = await downloads(), bytes = Buffer.from(zip, 'base64').toString('latin1');
  assert.equal(zipName, 'Sol.zip'); assert.match(bytes, /^PK\x03\x04[^]*Sol\/sinais\.csvt,[^\n]*vx/); assert.match(bytes, /Sol\/sol_script\.csv/); assert.match(bytes, /Sol\/origem\.txt/); assert.equal(pngName, 'Sol - figura-1.png'); assert.equal(Buffer.from(png, 'base64').subarray(1, 4).toString(), 'PNG');
  // in a folder: one for each scenario, and nothing that is there is written over (the folder of the page stands for the one the person chooses)
  await ev("(async()=>{const r=await navigator.storage.getDirectory();window.__dir=await r.getDirectoryHandle('teste-'+Date.now(),{create:true});await window.__dir.getDirectoryHandle('Sol',{create:true});window.showDirectoryPicker=async()=>window.__dir;return true})()"); await click('#tab-model'); await click('#tab-scenarios'); await settle();
  await click('[data-act=save-results]'); await wait(async () => /Salvo em/.test(await status()), 'folder', 30000);
  const tree = await ev("(async()=>{const o={};for await(const [n,d] of window.__dir.entries()){o[n]=[];for await(const k of d.keys())o[n].push(k);o[n].sort()}return o})()");
  assert.deepEqual(tree, {Sol: [], 'Sol (2)': ['figura-1.png', 'figura-1.svg', 'origem.txt', 'sinais.csv', 'sol_script.csv'], 'Sombra, duas cargas': ['figura-1.png', 'figura-1.svg', 'origem.txt', 'sinais.csv', 'sombra_duas_cargas_script.csv']});
  assert.match(await ev("(async()=>(await (await (await window.__dir.getDirectoryHandle('Sombra, duas cargas')).getFileHandle('origem.txt')).getFile()).text())()"), /^Modelo: .*\r\nSimulado com o EEVL: 1\.0\.0, \d{4}-\d\d-\d\d\r\nCenário: Sombra, duas cargas\r\nValores: .*n = 2/);
  assert.deepEqual(await values(), [10, 1, 5, 1e-3], 'the model is as it was');
  // a value changed after the run: what is saved still says the values of the run, and that it is from before
  const ranG = await ev(`${T}.scnResults.get('sol').origin.rows.at(-1)[1]`); await type(cell('G'), '7'); await settle(); assert.deepEqual((await values())[0], 7);
  await ev("(window.__files.length=0,delete window.showDirectoryPicker,window.showDirectoryPicker=undefined,true)"); await click('#tab-model'); await click('#tab-scenarios'); await settle(); await menu('sol', 'save-csv'); await wait(async () => (await downloads()).length === 1, 'saved after the change');
  const late = Buffer.from((await downloads())[0][1], 'base64').toString('utf8'); assert.match(ranG, /G = 10\b/); assert.ok(late.includes(`Valores: ${ranG}`)); assert.doesNotMatch(late, /G = 7\b/);
  await type(cell('G'), '10'); await settle(); await ev("(window.showDirectoryPicker=async()=>window.__dir,true)");
  // the same samples as when it runs alone
  const alone = async () => { await ev(`${T}.runSimulation()`); await wait(async () => /concluída/.test(await status()), 'run'); return ev('Array.from(window.__fastSimLastResult.signals.vx??[]).join()'); };
  const together = await ev(`(()=>{const r=${T}.scnResults.get('sombra_duas_cargas').msg;return Array.from(r.signals.vx).join()})()`);
  await open('sombra_duas_cargas'); assert.equal(await alone(), together);
  assert.equal(await ev(`${T}.doc.state.components.filter(c=>c.type==='resistor').length`), 2, 'a structural parameter draws its circuit');
  await open('sol');
  // one that cannot run does not stop the others, and Stop ends them all
  await type(cell('G'), '3'); await settle(); await addAs('Impossível'); await ev(`(${T}.model.scenarios.at(-1).values.n=0.5,${T}.openScenario('sol'))`); await settle();
  await click('#scn-run'); await wait(async () => /cenários simulados/.test(await status()), 'the others ran', 40000);
  assert.match(await status(), /2 cenários simulados.*Não terminaram: Impossível/);
  await click('.fs-scn[data-name=impossivel] [data-act=remove]'); await settle(); await click('.fs-scn[data-name=impossivel] [data-act=remove]'); await settle();
  await click('#scn-run'); await click('#stop-sim').catch(() => {}); await sleep(600);
  assert.equal(await ev("document.querySelector('#run-sim').disabled"), false); assert.equal(await ev(`${T}.scenarioState().running`), false);
  console.log('PASS  each scenario with its result, the chosen ones simulated, compared and saved; the CSV of a scenario and the files of the output script');

  // rename, stop varying, delete in two steps, undo by reading the file again
  await click('.fs-scn[data-name=sol] [data-act=rename]'); await type("document.querySelector('.fs-scn[data-name=sol] input[type=text]')", 'Sol pleno');
  await settle(); await ev("document.querySelector('[data-act=rename-text]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))"); await settle(); assert.equal(await ev("document.querySelector('.fs-scn[data-name=sol] [data-act=open]').textContent"), 'Sol pleno');
  await click('[data-act=release][data-key=n]'); await settle(); assert.ok((await cards()).every((x) => !/n\d/.test(x[2])));
  await click('.fs-scn[data-name=sombra_duas_cargas] [data-act=remove]'); await settle(); assert.equal((await cards()).length, 2); await click('.fs-scn[data-name=sombra_duas_cargas] [data-act=remove]'); await settle(); assert.equal((await cards()).length, 1);
  // a file where a scenario leaves out what another sets: the value is the one written in the model, not the one of the scenario opened before
  const PART = MODEL.replace('model painel', 'model parcial').replace('  netlist', "  scenarios\n    sol = scenario(label='Sol', values={G: 10})\n    longo = scenario(label='Longo', values={L: 9}, tStop=2e-3)\n  end\n  netlist");
  await ev(`${T}.openModelText(${J(PART)},'parcial.evlm')`); await settle();
  const SOL = [10, 1, 2, 1e-3], LONGO = [10, 1, 9, 2e-3], ends = () => ev(`Object.fromEntries(['sol','longo'].map(n=>[n,Number(${T}.scnResults.get(n).msg.t.at(-1).toPrecision(6))]))`);
  for (const first of ['sol', 'longo']) {
    await open(first); assert.deepEqual(await values(), first === 'sol' ? SOL : LONGO); await open('longo'); assert.deepEqual(await values(), LONGO); await open('sol'); assert.deepEqual(await values(), SOL); await open(first);
    await click('#scn-run'); await wait(async () => /2 cenários simulados/.test(await status()), 'from ' + first, 40000); assert.deepEqual(await ends(), {sol: 1e-3, longo: 2e-3}); assert.deepEqual(await values(), first === 'sol' ? SOL : LONGO);
    await ev(`(${T}.scnResults.clear(),true)`); await click('#tab-scenarios'); await ev("(document.querySelector('#run-status').textContent='',true)");
  }
  const kept2 = await ev(`${T}.modelEvlmText()`); await ev(`${T}.openModelText(${J(kept2)},'parcial2.evlm')`); await settle(); assert.deepEqual(await values(), LONGO); await open('sol'); assert.deepEqual(await values(), SOL);
  // the file a block reads, chosen by scenario
  const FILES = `evlm 1
model perfis
  netlist
    FF1 = from_file(y=u, file='sol.csv', fileData='0 10;1 10')
    PU = probe(u=u, name='u')
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
  await ev(`${T}.openModelText(${J(FILES)},'perfis.evlm')`); await settle(); await ev(`(${T}.view.selectComponents(['FF1']),${T}.view.inspector.show('FF1'),true)`); await settle();
  await click('[data-act=several]'); await settle();
  const file = () => ev("document.querySelector('select[aria-label=\"Arquivo lido\"]')?.value??null"), give = async (name, text) => { await ev(`(()=>{const i=document.querySelector('[data-act=add-file]').parentElement.querySelector('input[type=file]'),d=new DataTransfer();d.items.add(new File([${J('')}+${J('PLACE')}],${J('NAME')}));i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`.replace(J('PLACE'), J(text)).replace(J('NAME'), J(name))); await sleep(250); };
  assert.equal(await file(), 'sol.csv'); await click('#tab-scenarios'); await addAs('Dia de sol');
  await give('dia nublado.csv', 't;G\n0;2,5\n1;2,5\n'); assert.equal(await file(), 'dia_nublado.csv'); await shot('arquivos'); await addAs('Dia nublado');
  assert.deepEqual((await cards()).map((x) => x[2]), ['arquivo_FF1sol.csv', 'arquivo_FF1dia_nublado.csv']);
  await click('[data-act=drop-file]'); await settle(); assert.equal(await file(), 'dia_nublado.csv', 'a file of a scenario stays'); 
  await click('#scn-run'); await wait(async () => /2 cenários simulados/.test(await status()), 'files', 40000);
  assert.deepEqual(await ev(`Object.fromEntries(['dia_de_sol','dia_nublado'].map(n=>[n,${T}.scnResults.get(n).msg.signals.u.at(-1)]))`), {dia_de_sol: 10, dia_nublado: 2.5});
  const withCsv = await ev(`${T}.modelEvlmText()`); assert.match(withCsv, /```csv file=dia_nublado\.csv\n\s*0,2\.5\n\s*1,2\.5\n/); assert.match(withCsv, /file=arquivo_FF1/); assert.ok(!/fileData/.test(withCsv));
  await ev(`${T}.openModelText(${J('TEXT')},'perfis2.evlm')`.replace(J('TEXT'), J(withCsv).replace(/\$/g, '$$$$'))); await settle(); await click('#tab-scenarios'); await open('dia_de_sol'); assert.equal(await alone().then(() => ev("window.__fastSimLastResult.signals.u.at(-1)")).catch(() => null), 10);
  // a SEP region in RMS goes to another solver, which this button does not have yet: said before the results on screen are taken out
  const RMS = MODEL.replace('model painel', 'model rms').replace('  netlist\n', `  scenarios
    a = scenario(label='A', values={G: 1})
    b = scenario(label='B', values={G: 2})
  end
  netlist
    EQ = equivalent_grid(as=sa, bs=sb, cs=sc, n=gnd, Vn=13800, Scc=500e6, xr=10)
`).replace('  simulation', `  drawings
    SEP1 = sep_region(members=['EQ'], mode='rms', analysis='rms-dynamics', representation='positive', S_base=10e6, rms_t_stop=1, x=0, y=0)
  end
  simulation`);
  await ev(`${T}.openModelText(${J(RMS)},'rms.evlm')`); await settle(); await open('a'); await click('#scn-run'); await settle();
  assert.match(await status(), /região SEP em RMS/); assert.equal(await ev(`${T}.scenarioState().running`), false); assert.equal(await ev(`${T}.scnResults.size`), 0);
  // tabs: each project has its own
  await ev(`${T}.openModelText(${J(MODEL.replace('model painel', 'model outro'))},'outro.evlm')`); await settle(); assert.deepEqual(await cards(), []);
  await ev("document.querySelectorAll('#doc-tabs [role=tab]')[0].click()"); await settle(); assert.deepEqual((await cards()).map((x) => x[0]), ['sol']);
  console.log('PASS  rename, stop varying, delete, and a list for each project');

  // what a scenario reproduces, the checks that count in it, and the comparison with the data of the paper
  const PAPER = MODEL.replace('model painel', 'model artigo').replace('  netlist\n', `  scenarios
    f6 = scenario(label='Degrau', values={G: 10}, shows=['Fig. 6', 'Tabela 5'])
    f7 = scenario(label='Rampa', values={G: 4}, shows=['Fig. 7'])
  end
  checks
    c6 = match(vx, reference='fig6.csv', abs=0.1, scenario='f6', label='Fig. 6')
    c7 = match(vx, reference='fig6.csv', abs=0.1, scenario='f7', label='Fig. 7')
    pico = peak(vx, max=20)
  end
  netlist
`).replace('  ```evls post', '  ```csv file=fig6.csv\n  t,vx\n  0,10\n  1e-3,10.05\n  ```\n  ```evls post');
  await ev(`${T}.openModelText(${J(PAPER)},'artigo.evlm')`); await settle(); await click('#scn-run'); await wait(async () => /2 cenários simulados/.test(await status()), 'paper', 40000); await settle();
  const card = (n) => ev(`document.querySelector('.fs-scn[data-name=${n}]').textContent`), tabs = () => ev("[...document.querySelectorAll('.s-fig-tab')].map(b=>b.textContent)");
  assert.match(await card('f6'), /Reproduz: Fig\. 6, Tabela 5/); assert.match(await card('f6'), /verificações: 2 de 2/); assert.match(await card('f7'), /verificações: 1 de 2/); assert.equal(await ev("document.querySelector('.fs-scn[data-name=f7] [data-checks]').dataset.checks"), 'bad');
  await open('f6'); assert.deepEqual(await tabs(), ['Figura 1', 'Figura R1']); await ev("[...document.querySelectorAll('.s-fig-tab')].at(-1).click()"); await sleep(400); await shot('referencia');
  console.log('PASS  what each scenario reproduces, its checks and the figure of the comparison');

  // protected: the reader opens and runs the author's scenarios, and changes none
  await ev(`${T}.openModelText(${J(text)},'painel.evlm',null,null,{kind:'link',origin:'https://example.org/painel.evlm'})`); await settle();
  assert.equal(await ev("!!document.querySelector('#scn-add, [data-act=remove], [data-act=rename], .fs-scn .fs-scn-save input')"), false);
  await open('sombra_duas_cargas'); assert.deepEqual((await values()).slice(0, 2), [6, 2]); assert.equal(await ev(`${cell('G')}.readOnly`), true);
  await ev(`(${T}.scenarioActions.add('x'),${T}.scenarioActions.remove('sol'),true)`); assert.equal((await cards()).length, 2);
  await click('#scn-run'); await wait(async () => /cenários simulados|Não terminaram/.test(await status()), 'protected run', 40000); assert.match(await status(), /2 cenários simulados/);
  await shot('protegido');
  // a value the author left free and no scenario sets: changed after a scenario of the author is opened, neither the model nor any of the runs is the original
  const FREE = MODEL.replace("G = param(10, label='Tensão')", "G = param(10, label='Tensão', open=true)").replace('L = param(2)', 'L = param(2, open=true)').replace('  netlist', "  scenarios\n    sol = scenario(label='Sol', values={G: 10})\n    sombra = scenario(label='Sombra', values={G: 4})\n  end\n  netlist");
  const state = async (want) => wait(async () => (await ev("document.querySelector('.fs-lock-state').dataset.state")) === want, 'state ' + want), origins = () => ev(`['sol','sombra'].map(n=>${T}.scnResults.get(n).origin).map(o=>[o.states.join(),o.rows.at(-1)[1]])`);
  await ev(`${T}.openModelText(${J(FREE)},'livre.evlm',null,null,{kind:'link',origin:'https://example.org/livre.evlm'})`); await settle(); await state('original'); await open('sombra'); await state('original');
  const both = async () => { await ev("(document.querySelector('#run-status').textContent='',true)"); await click('#scn-run'); await wait(async () => /2 cenários simulados/.test(await status()), 'both', 40000); return origins(); };
  for (const [o, G] of (await both()).map((x, i) => [x, [10, 4][i]])) { assert.equal(o[0], 'original'); assert.match(o[1], new RegExp(`G = ${G}\\b.*L = 2\\b`)); }
  await ev("document.querySelector('#tab-model').click()"); await type(cell('L'), '5'); await settle(); await state('modified'); await click('#tab-scenarios'); await settle(); await open('sol'); await state('modified');
  for (const [o, G] of (await both()).map((x, i) => [x, [10, 4][i]])) { assert.equal(o[0], 'modified'); assert.match(o[1], new RegExp(`G = ${G}\\b.*L = 5\\b`)); }
  await ev("document.querySelector('#lock-restore').click()"); await settle(); await state('original'); await click('#tab-scenarios'); await settle();
  for (const l of ['en', 'es']) { await ev(`(()=>{const s=document.querySelector('#language');s.value=${J(l)};s.dispatchEvent(new Event('change'));return true})()`); await settle(); assert.equal(await ev("/scn\\.|undefined/.test(document.querySelector('#pane-scenarios').textContent)"), false); }
  await size(390, 780, true); await sleep(200);
  assert.ok(await ev("[...document.querySelectorAll('[data-tabs=edit] [role=tab]')].length===5"));
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  protected model, languages and no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
