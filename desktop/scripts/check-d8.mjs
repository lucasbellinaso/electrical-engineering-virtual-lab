// Check of EEVL Desktop D8 in the real Electron runtime, with the network of the machine removed and servers of this
// machine standing for the providers: the AI chat beside the Launcher and beside an application. With a model of this
// computer (OpenAI-compatible, as Ollama serves it): the message goes with the context the person chose; a tool that only
// reads runs at once, a tool that runs code waits for the person (approved: it runs and its result goes back; refused:
// the model is told); the person can stop a request; nothing else reaches the network. With Anthropic's API (its address
// replaced by the check): the key goes in its header and the answer comes back. Without the system's secure storage
// (Linux without a keyring, as here) the key is refused and written nowhere.
// Usage (the loopback interface up, as for check-d2.mjs): xvfb-run -a node desktop/scripts/check-d8.mjs [--expect-no-network]
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attachPage, launch, networkReachable, readReport, repo, sleep} from './lib/harness.mjs';

const expectNoNetwork = process.argv.includes('--expect-no-network');
const results = [];
const pass = (name, detail = '') => { results.push({name, ok: true, detail}); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const work = await mkdtemp(join(tmpdir(), 'eevl-desktop-d8-'));
const summary = {date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, checks: results};
const KEY = 'sk-check-d8-0123456789abcdef';

// A provider of this machine: answers from a script, records what it received.
const received = [];
let script = [], delay = 0;
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  received.push({path: req.url, headers: req.headers, body: JSON.parse(body || '{}')});
  let next = script.shift() ?? {text: 'ok'};
  if (typeof next === 'function') next = next(JSON.parse(body || '{}'));
  if (delay) await sleep(delay);
  res.setHeader('content-type', 'application/json');
  if (next.huge) {   // an answer larger than the limit, in chunks, with no content-length and multibyte text
    for (let i = 0; i < 6 && !res.destroyed; i++) { res.write('ç'.repeat(512 * 1024)); await sleep(20); }
    return res.end();
  }
  if (req.url.endsWith('/v1/messages')) {
    res.end(JSON.stringify({id: 'msg', type: 'message', role: 'assistant', stop_reason: next.call ? 'tool_use' : 'end_turn',
      content: [...(next.text ? [{type: 'text', text: next.text}] : []), ...(next.call ? [{type: 'tool_use', id: 'toolu_1', name: next.call.name, input: next.call.input}] : [])]}));
  } else {
    res.end(JSON.stringify({choices: [{finish_reason: next.call ? 'tool_calls' : 'stop', message: {role: 'assistant', content: next.text ?? null,
      ...(next.call ? {tool_calls: [{id: `call_${received.length}`, type: 'function', function: {name: next.call.name, arguments: JSON.stringify(next.call.input)}}]} : {})}}]}));
  }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

let app;
const profile = join(work, 'profile'), reportFile = join(work, 'report.jsonl');
async function openChat(page, how = 'eevlDesktop.chat.toggle()') {
  await page.ev(`${how}; true`);
  const chat = await attachPage(app, url => url.startsWith('file://') && url.endsWith('/chat/chat.html'), 'chat panel');
  await chat.wait("document.body.dataset.ready === '1'", 'chat ready');
  return chat;
}
const sendText = (chat, text) => chat.ev(`document.querySelector('#text').value = ${JSON.stringify(text)}; document.querySelector('#send').click(); true`);
const idle = chat => chat.wait("document.querySelector('#stop').hidden && !document.querySelector('.msg.waiting')", 'chat idle', 60000);
const messages = chat => chat.ev("[...document.querySelectorAll('#messages .msg')].map(m => m.className.replace('msg ', '') + ': ' + m.textContent)");
try {
  summary.network = (await networkReachable()) ? 'reachable' : 'unreachable';
  if (expectNoNetwork) assert.equal(summary.network, 'unreachable', 'the machine can still reach the internet: run inside `unshare -n`');

  // --- a model of this computer; the chat beside the Launcher
  await mkdir(profile, {recursive: true});
  await writeFile(join(profile, 'ai.json'), JSON.stringify({provider: 'local', model: 'check-model', url: `${base}/v1`}));
  app = launch({profile, reportFile});
  const launcher = await attachPage(app, url => url.startsWith('eevl://local/index.html'), 'Launcher');
  await launcher.wait("!!document.querySelector('#desktop-chat-open')", 'chat button in the Launcher');
  const chat = await openChat(launcher, "document.querySelector('#desktop-chat-open').click()");
  await chat.wait("document.querySelector('#disclosure').textContent.length > 0", "disclosure line");
  assert.equal(await chat.ev("getComputedStyle(document.querySelector('#settings')).display"), 'none', 'settings closed once a provider is configured');
  assert.match(await chat.ev("document.querySelector('#disclosure').textContent"), new RegExp(`127\\.0\\.0\\.1:${server.address().port}`));
  script = [
    {call: {name: 'evlm_catalog', input: {category: 'sources'}}},
    {text: 'Vou calcular.', call: {name: 'script-studio_run', input: {code: 'disp(6*7)'}}},
    {text: 'O resultado é 42.'},
  ];
  await sendText(chat, 'Quanto é 6*7? Use o EEVL.');
  await chat.wait("!!document.querySelector('.card .approve')", 'approval card');
  assert.equal(received.length, 2, 'the read tool ran without asking and its result went back');
  assert.match(JSON.stringify(received[1].body.messages.at(-1)), /evlm\.catalog/);
  await chat.ev("document.querySelector('.card .approve').click(); true");
  await idle(chat);
  const shown = await messages(chat);
  assert.ok(shown.some(m => m === 'assistant: O resultado é 42.'), shown.join('\n'));
  const first = received[0].body;
  assert.equal(first.model, 'check-model');
  assert.ok(first.tools.some(t => t.function.name === 'script-studio_run'), 'the tools of AI Connection are offered');
  assert.match(first.messages.at(-1).content, /EEVL Launcher/, 'the application open, as the person chose');
  assert.match(first.messages.at(-1).content, /Quanto é 6\*7/);
  assert.equal(received[0].headers.authorization, undefined, 'a local model gets no key');
  assert.match(received[2].body.messages.at(-1).content, /"console":"\s*42\\n"/, 'the approved run went back with its result');
  pass('local model, tools and approval', 'context as chosen; the read tool ran at once; the script waited for the person, ran (42) and its result went back; the answer shows');

  // --- refused run; no application name; a file given with the message; stop
  script = [{call: {name: 'script-studio_run', input: {code: 'disp(1)'}}}, {text: 'Entendido.'}];
  await chat.ev("document.querySelector('#include-app').click(); true");
  assert.doesNotMatch(await chat.ev("document.querySelector('#disclosure').textContent"), /nome do aplicativo|application's name|nombre/);
  const before = received.length;
  await chat.ev(`eevlChat.state().then(s => eevlChat.send({text: 'Resuma o arquivo.', includeApp: false, files: [{name: 'dados.csv', text: 't,v\\n0,1\\n1,2'}], destination: s.destination})).catch(() => {}); true`);
  await chat.wait("!!document.querySelector('.card .reject')", 'second approval card');
  await chat.ev("document.querySelector('.card .reject').click(); true");
  for (let i = 0; i < 100 && received.length < before + 2; i++) await sleep(100);
  const sent = received[before].body.messages.at(-1).content;
  assert.doesNotMatch(sent, /EEVL Launcher/, 'no application name when the person unticks it');
  assert.match(sent, /<file name="dados.csv">\nt,v\n0,1\n1,2\n<\/file>/);
  assert.match(JSON.stringify(received[before + 1].body.messages.at(-1)), /did not approve/);
  delay = 4000;
  script = [{text: 'tarde demais'}];
  await sendText(chat, 'Espere.');
  await chat.wait("!document.querySelector('#stop').hidden", 'stop button');
  await chat.ev("document.querySelector('#stop').click(); true");
  await idle(chat);
  assert.ok((await messages(chat)).at(-1).startsWith('error: '), 'stopped');
  delay = 0;
  pass('refused, context and stop', 'a refused run is reported to the model; without the application name when unticked; a file given goes inside the message; the person stopped a request');

  // --- the chat beside an application: its name; the header button
  await launcher.ev("document.querySelector('.sim-card[data-desktop-id=fast-sim] .open-link').click(); true");
  const fast = await attachPage(app, url => url.startsWith('eevl://local/experiments/fast-sim/index.html'), 'FastSim');
  await fast.wait("!!document.querySelector('.desktop-chat-button')", 'chat button in the FastSim header', 60000);
  // The panel opened here is the one that did not exist before: the target list is not in creation order.
  const targetsBefore = new Set((await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.url.endsWith('/chat/chat.html')).map(t => t.targetId));
  await fast.ev("document.querySelector('.desktop-chat-button').click(); true");
  let fastChat;
  for (let i = 0; i < 100 && !fastChat; i++) {
    const targets = (await app.cdp.send('Target.getTargets')).targetInfos.filter(t => t.url.endsWith('/chat/chat.html'));
    fastChat = targets.find(t => !targetsBefore.has(t.targetId));
    if (!fastChat) await sleep(100);
  }
  assert.ok(fastChat, 'a chat panel beside FastSim');
  const {sessionId} = await app.cdp.send('Target.attachToTarget', {targetId: fastChat.targetId, flatten: true});
  let state;
  for (let i = 0; i < 100 && !state?.app; i++) {
    const r = await app.cdp.send('Runtime.evaluate', {expression: "typeof eevlChat === 'object' ? eevlChat.state() : null", awaitPromise: true, returnByValue: true}, sessionId);
    state = r.result?.value;
    if (!state?.app) await sleep(100);
  }
  assert.equal(state.app.id, 'fast-sim');
  // The open model: read with the person's approval, changed after they saw the differences, one step of FastSim's undo.
  const evF = async expression => (await app.cdp.send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}, sessionId)).result?.value;
  const waitF = async (expression, what) => { for (let i = 0; i < 300; i++) { if (await evF(expression)) return; await sleep(100); } throw Error(`${what}: timed out`); };
  await waitF("document.body.dataset.ready === '1'", 'FastSim chat ready');
  await fast.wait("document.documentElement.dataset.ready === '1' && typeof window.eevlFastSim === 'object'", 'FastSim ready with its model API', 60000);
  const modelBefore = await fast.ev('window.eevlFastSim.getModelText().text');
  assert.match(modelBefore, /tStop=0\.1,/);
  script = [
    {call: {name: 'fastsim_model_read', input: {}}},
    body => {
      const read = JSON.parse(body.messages.at(-1).content);
      return {text: 'Vou mudar o tempo de simulação.', call: {name: 'fastsim_model_apply', input: {text: read.text.replace('tStop=0.1,', 'tStop=0.25,'), summary: 'tStop de 0,1 s para 0,25 s'}}};
    },
    {text: 'Pronto: tStop = 0,25 s.'},
  ];
  const sentBefore = received.length;
  await evF("document.querySelector('#text').value = 'Aumente o tempo de simulação para 0,25 s.'; document.querySelector('#send').click(); true");
  await waitF("!!document.querySelector('.card .approve')", 'read approval');
  assert.equal(received.length, sentBefore + 1, 'the model is not read before the person approves');
  assert.match(await evF("document.querySelector('.card p').textContent"), /FastSim/);
  await evF("document.querySelector('.card .approve').click(); true");
  await waitF("document.querySelectorAll('.card').length === 2 && !!document.querySelectorAll('.card')[1].querySelector('.approve')", 'apply approval');
  assert.match(JSON.parse(received[sentBefore + 1].body.messages.at(-1).content).text, /tStop=0\.1,/, 'the approved read sent the model');
  const diff = await evF("document.querySelectorAll('.card')[1].querySelector('pre').textContent");
  assert.match(diff, /^- +tStop=0\.1,$/m);
  assert.match(diff, /^\+ +tStop=0\.25,$/m);
  assert.equal(await fast.ev('window.eevlFastSim.getModelText().text'), modelBefore, 'nothing changes before the person approves');
  await evF("document.querySelectorAll('.card')[1].querySelector('.approve').click(); true");
  await waitF("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent.startsWith('Pronto'))", 'answer after the change');
  assert.match(await fast.ev('window.eevlFastSim.getModelText().text'), /tStop=0\.25,/, 'the model on the screen changed');
  assert.match(received.at(-1).body.messages.at(-1).content, /"ok":true/);
  pass('beside an application', `the header button of FastSim opens a panel of its own that knows the application (${state.app.name}); the open model is read only after the person approves, the change is shown as its differences (- tStop=0.1, + tStop=0.25) and applied to the screen only after approval`);

  // --- a change is applied only onto the text the person reviewed; a refused text changes nothing; a draft is kept
  const now1 = await fast.ev('window.eevlFastSim.getModelText().text');
  script = [{call: {name: 'fastsim_model_apply', input: {text: now1.replace('tStop=0.25,', 'tStop=0.5,'), summary: 'tStop 0,5 s'}}}, {text: 'Feito.'}];
  const cardsNow = await evF("document.querySelectorAll('.card').length");
  await evF("document.querySelector('#text').value = 'Mude para 0,5 s.'; document.querySelector('#send').click(); true");
  await waitF(`document.querySelectorAll('.card').length === ${cardsNow + 1} && !![...document.querySelectorAll('.card')].at(-1).querySelector('.approve')`, 'apply card');
  // Meanwhile the person changes the model on the screen (another value of tStop).
  assert.equal((await fast.ev(`window.eevlFastSim.applyModelText(${JSON.stringify(now1.replace('tStop=0.25,', 'tStop=0.3,'))})`)).ok, true);
  await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('.approve').click(); true");
  await waitF(`document.querySelectorAll('.card').length === ${cardsNow + 2} && !![...document.querySelectorAll('.card')].at(-1).querySelector('.approve')`, 'a new card for the model as it is now');
  assert.ok((await evF("[...document.querySelectorAll('#messages .msg.info')].map(m => m.textContent)")).some(t => /mudou|changed|cambió/.test(t)), 'the person is told the model changed');
  assert.match(await fast.ev('window.eevlFastSim.getModelText().text'), /tStop=0\.3,/, 'nothing applied over the person\'s change');
  const diff2 = await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('pre').textContent");
  assert.match(diff2, /^- +tStop=0\.3,$/m, 'the differences are now against the model on the screen');
  assert.match(diff2, /^\+ +tStop=0\.5,$/m);
  await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('.approve').click(); true");
  await waitF("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Feito.')", 'answer after the second card');
  assert.match(await fast.ev('window.eevlFastSim.getModelText().text'), /tStop=0\.5,/);
  // The same text is not the same model: changed and changed back while the card waits, the text on the screen is the
  // one reviewed but its revision is not, so nothing is applied and the differences are shown again.
  const now2 = await fast.ev('window.eevlFastSim.getModelText().text');
  script = [{call: {name: 'fastsim_model_apply', input: {text: now2.replace('tStop=0.5,', 'tStop=0.7,'), summary: 'tStop 0,7 s'}}}, {text: 'Certo.'}];
  const cardsBack = await evF("document.querySelectorAll('.card').length");
  await evF("document.querySelector('#text').value = 'Mude para 0,7 s.'; document.querySelector('#send').click(); true");
  await waitF(`document.querySelectorAll('.card').length === ${cardsBack + 1} && !![...document.querySelectorAll('.card')].at(-1).querySelector('.approve')`, 'apply card (same text later)');
  assert.equal((await fast.ev(`window.eevlFastSim.applyModelText(${JSON.stringify(now2.replace('tStop=0.5,', 'tStop=0.52,'))})`)).ok, true);
  assert.equal((await fast.ev(`window.eevlFastSim.applyModelText(${JSON.stringify(now2)})`)).ok, true);
  assert.equal(await fast.ev('window.eevlFastSim.getModelText().text'), now2, 'the text on the screen is again the one reviewed');
  await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('.approve').click(); true");
  await waitF(`document.querySelectorAll('.card').length === ${cardsBack + 2} && !![...document.querySelectorAll('.card')].at(-1).querySelector('.approve')`, 'a new card for another revision with the same text');
  assert.equal(await fast.ev('window.eevlFastSim.getModelText().text'), now2, 'nothing applied onto another revision');
  await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('.approve').click(); true");
  await waitF("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Certo.')", 'answer after the card of the new revision');
  assert.match(await fast.ev('window.eevlFastSim.getModelText().text'), /tStop=0\.7,/);
  // A text the model check refuses: approved, then refused by FastSim, and nothing changes.
  const good = await fast.ev('window.eevlFastSim.getModelText().text');
  const textTab = () => fast.ev("(h => (h.shadowRoot ?? h).querySelector('.cm-content, textarea')?.[h.shadowRoot ? 'textContent' : 'value'] ?? null)(document.querySelector('#text-host'))");
  const tabBefore = await textTab();
  script = [{call: {name: 'fastsim_model_apply', input: {text: good.replace(/\nend\s*$/, '\n  broken = (\nend\n'), summary: 'texto quebrado'}}}, {text: 'Não deu.'}];
  const cardsBad = await evF("document.querySelectorAll('.card').length");
  await evF("document.querySelector('#text').value = 'Tente um texto inválido.'; document.querySelector('#send').click(); true");
  await waitF(`document.querySelectorAll('.card').length === ${cardsBad + 1}`, 'card of the broken text');
  await evF("[...document.querySelectorAll('.card')].at(-1).querySelector('.approve').click(); true");
  await waitF("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Não deu.')", 'answer after the refusal');
  assert.match(received.at(-1).body.messages.at(-1).content, /"ok":false,"message":"line \d+/, 'FastSim refused it and the model was told why');
  assert.equal(await fast.ev('window.eevlFastSim.getModelText().text'), good, 'the model is as it was');
  assert.equal(await textTab(), tabBefore, 'the Text tab is as it was');
  // A draft in the Text tab is never replaced.
  assert.ok(tabBefore && tabBefore.includes('tStop'), 'the Text tab holds the model text');
  // The person types in the Text tab (a draft not applied): keys through the browser, as a person would.
  await fast.ev("document.querySelector('#tab-model')?.click(); true");
  const focused = await fast.ev(`(() => { const h = document.querySelector('#text-host'), el = (h.shadowRoot ?? h).querySelector('.cm-content, textarea');
    if (!el) return 'no editor'; el.focus(); return (h.shadowRoot ? h.shadowRoot.activeElement === el : document.activeElement === el) ? 'focused' : 'not focused'; })()`);
  assert.equal(focused, 'focused', 'the Text tab editor takes the keyboard');
  await fast.send('Input.insertText', {text: '% rascunho da pessoa '});
  const drafted = (await textTab())?.includes('rascunho da pessoa') ? 'typed' : 'not typed';
  assert.equal(drafted, 'typed');
  {
    const refusedDraft = await fast.ev(`window.eevlFastSim.applyModelText(${JSON.stringify(good.replace('tStop=0.7,', 'tStop=0.6,'))}, {base: ${JSON.stringify(good)}})`);
    assert.equal(refusedDraft.code, 'draft', JSON.stringify(refusedDraft));
    assert.match(await textTab(), /rascunho da pessoa/);
  }
  // A change too large to show whole gets no card.
  const cardsHuge = await evF("document.querySelectorAll('.card').length");
  const huge = Array.from({length: 4000}, (_, i) => `% linha nova ${i}`).join('\n') + '\n' + good.split('\n').map(l => l ? l + ' ' : l).join('\n');
  script = [{call: {name: 'fastsim_model_apply', input: {text: huge, summary: 'tudo diferente'}}}, {text: 'Grande demais.'}];
  await evF("document.querySelector('#text').value = 'Reescreva tudo.'; document.querySelector('#send').click(); true");
  await waitF("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Grande demais.')", 'answer after the large change');
  assert.equal(await evF("document.querySelectorAll('.card').length"), cardsHuge, 'no card for a change too large to show whole');
  assert.match(JSON.stringify(received.at(-1).body.messages.at(-1)), /too large to show the person in full/);
  pass('change bound to what was reviewed', `the model changed on the screen while the card waited: nothing applied, a new card with the differences against it, applied after approval; changed and changed back to the same text: another revision, a new card; a text FastSim refuses left the model and the Text tab as they were; a draft typed in the Text tab was not replaced; a change too large to show whole got no card`);

  // --- where messages go: the destination shown, every panel told of a change, a conversation moved only by the person
  const inFast = async expression => (await app.cdp.send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}, sessionId)).result?.value;
  const oldDestination = (await chat.ev('eevlChat.state()')).destination;
  await inFast(`eevlChat.saveSettings({provider: 'local', model: 'check-model-2', url: ${JSON.stringify(`${base}/v1`)}}).then(() => true)`);
  await chat.wait("[...document.querySelectorAll('#messages .msg.info')].some(m => /check-model-2|127\\.0\\.0\\.1/.test(m.textContent) && /mudaram|changed|cambió/.test(m.textContent))", 'the other panel was told');
  assert.match(await chat.ev("document.querySelector('#provider').textContent"), /check-model-2/, 'the Launcher panel shows the new model');
  let count0 = received.length;
  const stale = await chat.ev(`eevlChat.send({text: 'x', includeApp: false, destination: ${JSON.stringify(oldDestination)}}).then(() => 'sent', e => e.message)`);
  assert.match(stale, /destination-changed/, 'a message with the destination shown before the change is refused');
  assert.equal(received.length, count0, 'nothing was sent');
  script = [{text: 'Com todo o histórico.'}];
  await sendText(chat, 'Continue com o novo modelo.');
  await chat.wait("!!document.querySelector('.card.history .transfer')", 'the choice about the conversation so far');
  assert.equal(received.length, count0, 'nothing sent before the person chooses');
  assert.match(await chat.ev("document.querySelector('.card.history p').textContent"), /local · check-model-2 · http:\/\/127\.0\.0\.1:\d+\/v1\b/, 'the card names the provider, the model and the whole address');
  // While the card for B is open, the other panel changes to C (another model on the same host): the card goes, the
  // message comes back to the box, nothing reaches C, and a transfer bound to B is refused.
  const destinationB = (await chat.ev('eevlChat.state()')).destination;
  await chat.ev("document.querySelector('#text').value = 'outro rascunho'; true");   // typed while the card waits
  await inFast(`eevlChat.saveSettings({provider: 'local', model: 'check-model-3', url: ${JSON.stringify(`${base}/v1`)}}).then(() => true)`);
  await chat.wait("!document.querySelector('.card.history') && document.querySelector('#provider').textContent.includes('check-model-3')", 'the card of B taken away');
  assert.equal(await chat.ev("document.querySelector('#text').value"), 'Continue com o novo modelo.\n\noutro rascunho', 'the message is back in the box, before the draft typed meanwhile');
  await chat.ev("document.querySelector('#text').value = 'Continue com o novo modelo.'; true");
  const toB = await chat.ev(`eevlChat.send({text: 'x', includeApp: false, transfer: true, destination: ${JSON.stringify(destinationB)}}).then(() => 'sent', e => e.message)`);
  assert.match(toB, /destination-changed/, 'a transfer agreed for B is not sent to C');
  assert.equal(received.length, count0, 'nothing reached C');
  // The same model on the same host under another path (another account, say): another destination, named by its path.
  await inFast(`eevlChat.saveSettings({provider: 'local', model: 'check-model-2', url: ${JSON.stringify(`${base}/team-b/v1`)}}).then(() => true)`);
  await chat.wait("document.querySelector('#provider').textContent.includes('check-model-2')", 'B under another path');
  await chat.ev("document.querySelector('#send').click(); true");
  await chat.wait("!!document.querySelector('.card.history .transfer')", 'the choice for the other path');
  assert.match(await chat.ev("document.querySelector('.card.history p').textContent"), /check-model-2 · http:\/\/127\.0\.0\.1:\d+\/team-b\/v1\b/, 'the path is shown');
  assert.notEqual((await chat.ev('eevlChat.state()')).destination, destinationB, 'another path is another destination');
  assert.equal(received.length, count0, 'nothing sent to the other path');
  await inFast(`eevlChat.saveSettings({provider: 'local', model: 'check-model-2', url: ${JSON.stringify(`${base}/v1`)}}).then(() => true)`);
  await chat.wait("!document.querySelector('.card.history')", 'the card for the other path taken away');
  for (let i = 0; i < 100 && (await chat.ev('eevlChat.state()')).destination !== destinationB; i++) await sleep(100);
  assert.equal((await chat.ev('eevlChat.state()')).destination, destinationB, 'back to B');
  await chat.ev("document.querySelector('#text').value = 'Continue com o novo modelo.'; true");
  await chat.ev("document.querySelector('#send').click(); true");
  await chat.wait("!!document.querySelector('.card.history .transfer')", 'the choice about the conversation so far, for B again');
  assert.equal(received.length, count0, 'still nothing sent before the person chooses');
  await chat.ev("document.querySelector('.card.history .transfer').click(); true");
  await chat.wait("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Com todo o histórico.')", 'the answer with the whole conversation');
  await idle(chat);
  assert.equal(received[count0].body.model, 'check-model-2');
  assert.match(JSON.stringify(received[count0].body.messages), /Quanto é 6\*7/, 'moved with the earlier messages, as the person chose');
  await chat.ev(`eevlChat.saveSettings({provider: 'local', model: 'check-model', url: ${JSON.stringify(`${base}/v1`)}}).then(() => true)`);
  await chat.wait("document.querySelector('#provider').textContent.includes('check-model') && !document.querySelector('#provider').textContent.includes('check-model-2')", 'back to the first model');
  count0 = received.length;
  script = [{text: 'Conversa nova.'}];
  await sendText(chat, 'Só esta pergunta.');
  await chat.wait("!!document.querySelector('.card.history .new')", 'the choice again');
  await chat.ev("document.querySelector('.card.history .new').click(); true");
  await chat.wait("[...document.querySelectorAll('#messages .msg.assistant')].some(m => m.textContent === 'Conversa nova.')", 'the answer in the new conversation');
  await idle(chat);
  const fresh = received[count0].body.messages.filter(m => m.role === 'user');
  assert.equal(fresh.length, 1, 'a new conversation: only this message');
  assert.match(fresh[0].content, /Só esta pergunta/);
  assert.ok((await readReport(reportFile)).some(e => e.type === 'chat-transfer'));
  pass('destination and history', 'a change made in one panel reached the other; a message with the destination shown before it was refused; a card to send the conversation to B went away when the settings changed to C (another model on the same host), and nothing reached C; a conversation went to the new model only after the person chose to send it all, or started anew');

  // --- what the person approves is all of it; a run too large to review is not offered; an answer too large is cut off
  const longCode = Array.from({length: 300}, (_, i) => `% line ${i} of a long script to review in full`).join('\n') + '\ndisp(1)';
  script = [{call: {name: 'script-studio_run', input: {code: longCode}}}, {text: 'ok'}];
  await sendText(chat, 'Rode o script longo.');
  await chat.wait("!!document.querySelector('.card:not(.history) .reject')", 'approval of a long script');
  const shownInput = await chat.ev("[...document.querySelectorAll('.card pre.input')].at(-1).textContent");
  assert.equal(shownInput, JSON.stringify({code: longCode}, null, 2), `the whole input is shown (${shownInput.length} characters), not a prefix`);
  await chat.ev("[...document.querySelectorAll('.card .reject')].at(-1).click(); true");
  await idle(chat);
  count0 = received.length;
  script = [{call: {name: 'script-studio_run', input: {code: 'x'.repeat(600 * 1024)}}}, {text: 'ok'}];
  const cards = await chat.ev("document.querySelectorAll('.card .approve').length");
  await sendText(chat, 'Rode o script enorme.');
  await idle(chat);
  assert.equal(await chat.ev("document.querySelectorAll('.card .approve').length"), cards, 'no approval card for an input too large to review');
  assert.ok((await messages(chat)).some(m => /error: .*script-studio_run.*(grande|large)/.test(m)), (await messages(chat)).slice(-3).join('\n'));
  assert.match(JSON.stringify(received[count0 + 1].body.messages.at(-1)), /cannot be reviewed/);
  script = [{huge: true}];
  await sendText(chat, 'Resposta grande.');
  await idle(chat);
  assert.match((await messages(chat)).at(-1), /too large/);
  pass('full review and limits', `a ${longCode.length}-character script shown whole in the approval card; a 600 KiB run not offered and the model told; an answer of 3 million 2-byte characters (6 MiB) in chunks without content-length cancelled at the 4 MiB byte limit`);

  // --- no secure storage here: the key is refused and written nowhere
  await chat.ev("document.querySelector('#settings').hidden = false; document.querySelector('#provider-select').value = 'anthropic'; document.querySelector('#provider-select').dispatchEvent(new Event('change')); true");
  assert.equal(await chat.ev("document.querySelector('#key').disabled"), true);
  const refused = await chat.ev(`eevlChat.saveKey('anthropic', ${JSON.stringify(KEY)}).then(() => 'kept', e => e.message)`);
  assert.match(refused, /no secure storage/);
  const files = await readdir(profile, {recursive: true});
  assert.ok(!files.includes('ai-keys.json'));
  let leaked = false;
  for (const f of files) { const bytes = await readFile(join(profile, f)).catch(() => null); if (bytes?.includes(KEY)) leaked = true; }
  assert.equal(leaked, false, 'the key is nowhere in the profile');
  pass('no secure storage', 'the key field is disabled with the reason, saving is refused, and the key is in no file of the profile');

  // --- nothing else reached the network
  const events = await readReport(reportFile);
  assert.deepEqual(events.filter(e => e.type === 'blocked'), [], 'no request from the pages');
  assert.ok(events.filter(e => e.type === 'ai-request').every(e => e.host === `127.0.0.1:${server.address().port}`));
  app.child.kill(); await app.exited;
  pass('network', `only the configured address received requests (${events.filter(e => e.type === 'ai-request').length}); no page reached the network`);

  // --- Anthropic's API (address replaced by the check; a key held in memory by the check)
  await writeFile(join(profile, 'ai.json'), JSON.stringify({provider: 'anthropic', model: 'claude-check'}));
  app = launch({profile, reportFile: join(work, 'anthropic.jsonl'), env: {EEVL_DESKTOP_TEST_AI_BASE: base, EEVL_DESKTOP_TEST_AI_KEY: KEY}});
  const launcher2 = await attachPage(app, url => url.startsWith('eevl://local/index.html'), 'Launcher');
  await launcher2.wait("!!document.querySelector('#desktop-chat-open')", 'chat button');
  const chat2 = await openChat(launcher2);
  script = [{call: {name: 'eevl_apps', input: {}}}, {text: 'Há FastSim instalado.'}];
  const count = received.length;
  await chat2.wait("!document.querySelector('#send').disabled", 'send enabled with the key of the check');
  await sendText(chat2, 'Quais aplicativos estão instalados?');
  for (let i = 0; i < 300 && !(await messages(chat2)).some(m => m.startsWith('assistant: ') || m.startsWith('error: ')); i++) await sleep(100);
  const call1 = received[count], call2 = received[count + 1];
  assert.equal(call1.path, '/v1/messages');
  assert.equal(call1.headers['x-api-key'], KEY);
  assert.equal(call1.headers['anthropic-version'], '2023-06-01');
  assert.equal(call1.body.model, 'claude-check');
  assert.ok(call1.body.tools.some(t => t.name === 'eevl_apps' && t.input_schema));
  assert.equal(call2.body.messages.at(-1).content[0].type, 'tool_result');
  assert.match(call2.body.messages.at(-1).content[0].content, /fast-sim/);
  assert.ok((await messages(chat2)).includes('assistant: Há FastSim instalado.'));
  pass('Anthropic API', 'x-api-key and anthropic-version headers, tools with input_schema, tool_use answered with tool_result, the answer shows');
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = String(error.stack ?? error);
  console.error(`FAIL  ${error.stack ?? error}`);
  if (app) console.error(app.log().split('\n').filter(l => !/dbus|NODE_OPTION/.test(l)).slice(-20).join('\n'));
} finally {
  app?.child.kill();
  server.close();
  await mkdir(join(repo, 'artifacts/desktop'), {recursive: true});
  await writeFile(join(repo, 'artifacts/desktop/d8-report.json'), JSON.stringify(summary, null, 2) + '\n');
  await rm(work, {recursive: true, force: true}).catch(() => {});
}
console.log(summary.ok ? '\nD8: ok. Report: artifacts/desktop/d8-report.json' : '\nD8: FAILED');
process.exit(summary.ok ? 0 : 1);
