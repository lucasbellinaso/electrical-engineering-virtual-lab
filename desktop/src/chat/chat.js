// AI chat panel of EEVL Desktop (D8): the person's conversation with the provider they configured. Text only (no HTML
// from the model or the tools is ever rendered). What goes with a message is shown before it is sent; tools that run code
// wait for the person's approval here. desktop/src/main.mjs does the requests, keeps the key and runs the tools.
const chat = globalThis.eevlChat;
const TEXT = {
  en: {title: 'AI chat', localShort: 'Local model', settings: 'Settings', clear: 'Clear the conversation', close: 'Close', provider: 'Provider', none: 'None', local: 'Model of this computer (OpenAI-compatible, e.g. Ollama)',
    model: 'Model', url: 'Address of the local model', save: 'Save', key: 'API key', saveKey: 'Keep the key', forgetKey: 'Forget the key',
    keySaved: 'Key kept in the system\'s secure storage.', keyMissing: 'No key kept for this provider.', keyForgotten: 'Key forgotten.',
    noSecure: 'This computer has no secure storage for keys (on Linux: a keyring such as GNOME Keyring or KWallet). The key is not kept, in plain text or otherwise; a model of this computer works without a key.',
    costNote: 'A provider charges for the use of its API, and a subscription to its chat does not include the API. Without a network only a model of this computer works.',
    dataNote: 'Only what you write, what you choose to add below and the results of the EEVL tools go to the provider. Nothing is sent by itself; the conversation is not saved.',
    attach: 'Attach a file', send: 'Send', stop: 'Stop', includeApp: 'Say which application is open ({name})', sends: 'Sent to {host}: your message{extra}.', sendsApp: ', the application\'s name', sendsFiles: ', {count} file(s) ({size})',
    configure: 'Choose a provider and a model in the settings (⚙) to start.', needKey: 'Keep an API key for {provider} in the settings (⚙).',
    approve: 'Run', reject: 'Do not run', approval: 'The assistant asks to run {tool}. The result goes to {host}.', approveRead: 'Send the model', approvalRead: 'The assistant asks to read the model open in FastSim. Its text goes to {host}.', approveApply: 'Apply', approvalApply: 'The assistant proposes to change the model open in FastSim: {summary} (+{added} −{removed} lines). Ctrl+Z in FastSim takes it back.', modelChanged: 'The model in FastSim changed while you reviewed: nothing was applied, and the differences with the model as it is now are shown again.', approved: 'Approved: {tool}', rejected: 'Not run: {tool}',
    running: 'Running {tool}…', toolOk: '{tool}: result', toolError: '{tool}: error', waiting: 'Waiting for the answer…', cancelled: 'Stopped.', rounds: 'Too many tool calls for one message: stopped.',
    settingsChanged: 'The settings changed: your next message goes to {host}.', destinationChanged: 'The settings changed before sending: check where it goes and send again.', historyCard: 'This conversation so far ({count} messages, with the files and tool results in it) went to {old}. Your next message would send all of it to {host}.', historyNew: 'Start a new conversation', historyTransfer: 'Send all of it to {host}', tooLarge: '{tool} was not run: its input is too large to review here ({size}).',
    fileError: 'The file could not be attached ({reason}).', cleared: 'Conversation cleared.', error: 'Error: {message}'},
  'pt-BR': {title: 'Chat de IA', localShort: 'Modelo local', settings: 'Configurações', clear: 'Limpar a conversa', close: 'Fechar', provider: 'Provedor', none: 'Nenhum', local: 'Modelo deste computador (compatível com OpenAI, ex.: Ollama)',
    model: 'Modelo', url: 'Endereço do modelo local', save: 'Salvar', key: 'Chave da API', saveKey: 'Guardar a chave', forgetKey: 'Esquecer a chave',
    keySaved: 'Chave guardada no armazenamento seguro do sistema.', keyMissing: 'Nenhuma chave guardada para este provedor.', keyForgotten: 'Chave esquecida.',
    noSecure: 'Este computador não tem armazenamento seguro para chaves (no Linux: um chaveiro como o GNOME Keyring ou o KWallet). A chave não é guardada, nem em texto puro nem de outro jeito; um modelo deste computador funciona sem chave.',
    costNote: 'O provedor cobra pelo uso da API, e a assinatura do chat dele não inclui a API. Sem rede, só um modelo deste computador funciona.',
    dataNote: 'Só vai ao provedor o que você escreve, o que você escolhe adicionar abaixo e os resultados das ferramentas do EEVL. Nada é enviado sozinho; a conversa não é salva.',
    attach: 'Anexar arquivo', send: 'Enviar', stop: 'Parar', includeApp: 'Dizer qual aplicativo está aberto ({name})', sends: 'Vai para {host}: sua mensagem{extra}.', sendsApp: ', o nome do aplicativo', sendsFiles: ', {count} arquivo(s) ({size})',
    configure: 'Escolha um provedor e um modelo nas configurações (⚙) para começar.', needKey: 'Guarde uma chave da API do {provider} nas configurações (⚙).',
    approve: 'Executar', reject: 'Não executar', approval: 'O assistente pede para executar {tool}. O resultado vai para {host}.', approveRead: 'Enviar o modelo', approvalRead: 'O assistente pede para ler o modelo aberto no FastSim. O texto dele vai para {host}.', approveApply: 'Aplicar', approvalApply: 'O assistente propõe mudar o modelo aberto no FastSim: {summary} (+{added} −{removed} linhas). Ctrl+Z no FastSim desfaz.', modelChanged: 'O modelo no FastSim mudou enquanto você conferia: nada foi aplicado, e as diferenças com o modelo como está agora aparecem de novo.', approved: 'Aprovado: {tool}', rejected: 'Não executado: {tool}',
    running: 'Executando {tool}…', toolOk: '{tool}: resultado', toolError: '{tool}: erro', waiting: 'Aguardando a resposta…', cancelled: 'Interrompido.', rounds: 'Chamadas de ferramenta demais para uma mensagem: interrompido.',
    settingsChanged: 'As configurações mudaram: sua próxima mensagem vai para {host}.', destinationChanged: 'As configurações mudaram antes do envio: confira para onde vai e envie de novo.', historyCard: 'Esta conversa até aqui ({count} mensagens, com os arquivos e resultados de ferramentas) foi para {old}. Sua próxima mensagem mandaria tudo isso para {host}.', historyNew: 'Começar uma conversa nova', historyTransfer: 'Mandar tudo para {host}', tooLarge: '{tool} não foi executado: a entrada é grande demais para conferir aqui ({size}).',
    fileError: 'Não foi possível anexar o arquivo ({reason}).', cleared: 'Conversa limpa.', error: 'Erro: {message}'},
  es: {title: 'Chat de IA', localShort: 'Modelo local', settings: 'Configuración', clear: 'Borrar la conversación', close: 'Cerrar', provider: 'Proveedor', none: 'Ninguno', local: 'Modelo de esta computadora (compatible con OpenAI, p. ej. Ollama)',
    model: 'Modelo', url: 'Dirección del modelo local', save: 'Guardar', key: 'Clave de la API', saveKey: 'Guardar la clave', forgetKey: 'Olvidar la clave',
    keySaved: 'Clave guardada en el almacenamiento seguro del sistema.', keyMissing: 'No hay clave guardada para este proveedor.', keyForgotten: 'Clave olvidada.',
    noSecure: 'Esta computadora no tiene almacenamiento seguro para claves (en Linux: un llavero como GNOME Keyring o KWallet). La clave no se guarda, ni en texto plano ni de otro modo; un modelo de esta computadora funciona sin clave.',
    costNote: 'El proveedor cobra por el uso de su API, y la suscripción a su chat no incluye la API. Sin red, solo funciona un modelo de esta computadora.',
    dataNote: 'Solo va al proveedor lo que usted escribe, lo que elige agregar abajo y los resultados de las herramientas del EEVL. Nada se envía solo; la conversación no se guarda.',
    attach: 'Adjuntar archivo', send: 'Enviar', stop: 'Detener', includeApp: 'Decir qué aplicación está abierta ({name})', sends: 'Va a {host}: su mensaje{extra}.', sendsApp: ', el nombre de la aplicación', sendsFiles: ', {count} archivo(s) ({size})',
    configure: 'Elija un proveedor y un modelo en la configuración (⚙) para empezar.', needKey: 'Guarde una clave de la API de {provider} en la configuración (⚙).',
    approve: 'Ejecutar', reject: 'No ejecutar', approval: 'El asistente pide ejecutar {tool}. El resultado va a {host}.', approveRead: 'Enviar el modelo', approvalRead: 'El asistente pide leer el modelo abierto en FastSim. Su texto va a {host}.', approveApply: 'Aplicar', approvalApply: 'El asistente propone cambiar el modelo abierto en FastSim: {summary} (+{added} −{removed} líneas). Ctrl+Z en FastSim lo deshace.', modelChanged: 'El modelo en FastSim cambió mientras usted revisaba: no se aplicó nada, y las diferencias con el modelo actual se muestran de nuevo.', approved: 'Aprobado: {tool}', rejected: 'No ejecutado: {tool}',
    running: 'Ejecutando {tool}…', toolOk: '{tool}: resultado', toolError: '{tool}: error', waiting: 'Esperando la respuesta…', cancelled: 'Detenido.', rounds: 'Demasiadas llamadas a herramientas para un mensaje: detenido.',
    settingsChanged: 'La configuración cambió: su próximo mensaje va a {host}.', destinationChanged: 'La configuración cambió antes del envío: revise a dónde va y envíe de nuevo.', historyCard: 'Esta conversación hasta ahora ({count} mensajes, con los archivos y resultados de herramientas) fue a {old}. Su próximo mensaje enviaría todo eso a {host}.', historyNew: 'Empezar una conversación nueva', historyTransfer: 'Enviar todo a {host}', tooLarge: '{tool} no se ejecutó: su entrada es demasiado grande para revisarla aquí ({size}).',
    fileError: 'No se pudo adjuntar el archivo ({reason}).', cleared: 'Conversación borrada.', error: 'Error: {message}'},
};
let dict = TEXT.en, state = null, files = [], busy = false;
const $ = id => document.getElementById(id);
const tx = (key, values = {}) => (dict[key] ?? TEXT.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
const size = bytes => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
const scroll = () => { const m = $('messages'); m.scrollTop = m.scrollHeight; };
function line(kind, text) {
  const div = document.createElement('div');
  div.className = `msg ${kind}`;
  div.textContent = text;
  $('messages').append(div);
  scroll();
  return div;
}
function translate() {
  document.documentElement.lang = state?.lang ?? 'en';
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = tx(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-aria]')) { el.setAttribute('aria-label', tx(el.dataset.tAria)); el.title = tx(el.dataset.tAria); }
}
function ready() {
  const s = state.settings;
  const needsKey = s.provider && state.providers[s.provider].key && !state.hasKey[s.provider];
  $('provider').textContent = s.provider ? `${s.provider === 'local' ? tx('localShort') : state.providers[s.provider].name} · ${s.model}` : '';
  $('include-app-label').textContent = tx('includeApp', {name: state.app.name});
  $('send').disabled = busy || !s.provider || needsKey;
  $('stop').hidden = !busy;
  $('attach').disabled = busy;
  const extra = ($('include-app').checked ? tx('sendsApp') : '') + (files.length ? tx('sendsFiles', {count: files.length, size: size(files.reduce((n, f) => n + f.size, 0))}) : '');
  $('disclosure').textContent = s.provider ? tx('sends', {host: address(state.destination), extra}) : '';
  return {needsKey};
}
function showSettings() {
  const s = state.settings;
  $('provider-select').value = s.provider ?? '';
  $('model').value = s.model ?? '';
  $('url').value = s.url ?? '';
  keyRow();
}
function keyRow() {
  const provider = $('provider-select').value;
  $('url-row').hidden = provider !== 'local';
  const takesKey = !!provider && state.providers[provider]?.key;
  $('key-row').hidden = !takesKey;
  if (!takesKey) return;
  $('key').disabled = $('save-key').disabled = !state.secure;
  $('key-status').textContent = !state.secure ? tx('noSecure') : state.hasKey[provider] ? tx('keySaved') : tx('keyMissing');
}
function files_() {
  const box = $('files');
  box.replaceChildren(...files.map((f, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = `${f.name} · ${size(f.size)}`;
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', f.name);
    remove.addEventListener('click', () => { files.splice(i, 1); files_(); ready(); });
    chip.append(remove);
    return chip;
  }));
}
async function refresh() {
  state = await chat.state();
  dict = TEXT[state.lang] ?? TEXT[String(state.lang).split('-')[0]] ?? (String(state.lang).startsWith('pt') ? TEXT['pt-BR'] : TEXT.en);
  translate();
  showSettings();
  const {needsKey} = ready();
  return {needsKey};
}

chat.onEvent(message => {
  document.querySelector('.msg.waiting')?.remove();
  if (message.type === 'assistant') line('assistant', message.text);
  else if (message.type === 'approval') {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.tool = message.tool;
    const p = document.createElement('p');
    const apply = message.kind === 'fastsim.model.apply', read = message.kind === 'fastsim.model.read';
    p.textContent = apply ? tx('approvalApply', {summary: String(message.input.summary ?? '').slice(0, 300), added: message.diff.added, removed: message.diff.removed})
      : read ? tx('approvalRead', {host: message.destination ? address(message.destination) : message.host ?? state.host}) : tx('approval', {tool: message.title ?? message.tool, host: message.destination ? address(message.destination) : message.host ?? state.host});
    const pre = document.createElement('pre');
    pre.className = apply ? 'diff' : 'input';
    // All of it: the box scrolls, nothing is cut (a change too large to show whole never gets a card).
    pre.textContent = apply ? message.diff.text : read ? '' : message.inputText ?? JSON.stringify(message.input, null, 2);
    if (read) pre.hidden = true;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const yes = document.createElement('button'), no = document.createElement('button');
    yes.type = no.type = 'button'; yes.className = 'primary approve'; no.className = 'reject';
    yes.textContent = tx(apply ? 'approveApply' : read ? 'approveRead' : 'approve'); no.textContent = tx('reject');
    const decide = answer => { chat.approve(message.id, answer); actions.remove(); p.textContent = tx(answer ? 'approved' : 'rejected', {tool: message.title ?? message.tool}); };
    yes.addEventListener('click', () => decide(true));
    no.addEventListener('click', () => decide(false));
    actions.append(no, yes);
    card.append(p, pre, actions);
    $('messages').append(card);
    scroll();
  } else if (message.type === 'running') line('info', tx('running', {tool: message.tool}));
  else if (message.type === 'too-large') line('error', tx('tooLarge', {tool: message.tool, size: size(message.bytes)}));
  else if (message.type === 'changed') line('info', tx('modelChanged'));
  else if (message.type === 'settings-changed') refresh().then(() => {
    // A history card shown for the old destination no longer holds: it goes, and its message returns to the box.
    for (const card of document.querySelectorAll('.card.history')) if (card.dataset.destination !== (state.destination ?? '')) { card.restore?.(); card.remove(); }
    line('info', state.settings.provider ? tx('settingsChanged', {host: address(state.destination)}) : tx('configure'));
  });
  else if (message.type === 'tool') {
    const details = document.createElement('details');
    details.className = 'tool';
    const summary = document.createElement('summary');
    summary.textContent = tx(message.ok ? 'toolOk' : 'toolError', {tool: message.tool});
    const pre = document.createElement('pre');
    pre.textContent = message.result;
    details.append(summary, pre);
    $('messages').append(details);
    line('info waiting', tx('waiting'));
  } else if (message.type === 'error') line('error', message.code === 'rounds' ? tx('rounds') : /cancelled|cleared/.test(message.message ?? '') ? tx('cancelled') : tx('error', {message: message.message}));
});

$('settings-button').addEventListener('click', () => { $('settings').hidden = !$('settings').hidden; });
$('provider-select').addEventListener('change', keyRow);
$('save-settings').addEventListener('click', async () => {
  const provider = $('provider-select').value || null;
  try { await chat.saveSettings({provider, model: $('model').value, url: $('url').value || undefined}); await refresh(); }
  catch (error) { line('error', tx('error', {message: reason(error)})); }
});
$('save-key').addEventListener('click', async () => {
  const provider = $('provider-select').value;
  try { await chat.saveKey(provider, $('key').value); $('key').value = ''; await refresh(); }
  catch (error) { $('key').value = ''; $('key-status').textContent = tx('error', {message: String(error.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}); }
});
$('forget-key').addEventListener('click', async () => { await chat.forgetKey($('provider-select').value); await refresh(); $('key-status').textContent = tx('keyForgotten'); });
$('clear').addEventListener('click', async () => { await chat.clear(); $('messages').replaceChildren(); line('info', tx('cleared')); });
$('close').addEventListener('click', () => chat.close());
$('include-app').addEventListener('change', ready);
$('attach').addEventListener('click', async () => {
  const file = await chat.pickFile();
  if (!file) return;
  if (file.error) { line('error', tx('fileError', {reason: file.error})); return; }
  files.push(file);
  files_(); ready();
});
$('stop').addEventListener('click', () => chat.cancel());
const reason = error => String(error.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
// A destination as the person reads it: provider, model and the whole address (scheme, host, port and path, never a
// user name, password or query), since one host can serve other models and other paths can be other accounts.
const address = destination => { try { const u = new URL(JSON.parse(destination)[2]); return `${u.protocol}//${u.host}${u.pathname.replace(/\/$/, '')}`; } catch { return '?'; } };
const where = destination => { try { const [provider, model] = JSON.parse(destination); return `${provider} · ${model || '?'} · ${address(destination)}`; } catch { return '?'; } };
async function send({transfer = false, text: again = null, files: againFiles = null, destination = null} = {}) {
  const text = again ?? $('text').value.trim();
  if (!text || busy) return;
  const sent = againFiles ?? files;
  busy = true; ready();
  const echo = line('user', text + (sent.length ? `\n📎 ${sent.map(f => f.name).join(', ')}` : ''));
  line('info waiting', tx('waiting'));
  // The destination this panel shows goes with the message: the host refuses to send it anywhere else.
  const message = {text, includeApp: $('include-app').checked, files: sent.map(({name, text: content}) => ({name, text: content})), destination: destination ?? state.destination, transfer};
  $('text').value = ''; files = []; files_();
  try { await chat.send(message); }
  catch (error) {
    document.querySelector('.msg.waiting')?.remove();
    const why = reason(error);
    if (/destination-changed/.test(why)) {
      echo.remove(); $('text').value = text; files = sent; files_();
      await refresh();
      line('error', tx('destinationChanged'));
    } else if (/history-destination/.test(why)) {
      echo.remove();
      await refresh();
      historyCard(text, sent);
    } else line('error', tx('error', {message: why}));
  }
  finally { busy = false; document.querySelector('.msg.waiting')?.remove(); ready(); $('text').focus(); }
}
// The conversation so far was with another destination: nothing goes until the person chooses.
// The card is bound to the destination it shows: choosing "send all of it" sends to that one only (the host refuses any
// other), and a change of the settings takes the card away, with the message back in the box.
function historyCard(text, sent) {
  const shown = state.destination;
  const card = document.createElement('div');
  card.className = 'card history';
  card.dataset.destination = shown ?? '';
  // The message goes back to the box without losing what the person may have typed since: the draft stays after it.
  card.restore = () => {
    const now = $('text').value;
    if (now !== text && !now.startsWith(`${text}\n\n`)) $('text').value = now.trim() ? `${text}\n\n${now}` : text;
    // A file is the same only with the same name and the same text: two different files with one name both stay.
    files = [...files, ...sent.filter(f => !files.some(g => g.name === f.name && g.text === f.text))]; files_();
  };
  const p = document.createElement('p');
  p.textContent = tx('historyCard', {count: state.history, old: state.historyDestination ? where(state.historyDestination) : state.historyHost ?? '?', host: where(shown)});
  const actions = document.createElement('div');
  actions.className = 'actions';
  const fresh = document.createElement('button'), move = document.createElement('button');
  fresh.type = move.type = 'button'; fresh.className = 'primary new'; move.className = 'transfer';
  fresh.textContent = tx('historyNew'); move.textContent = tx('historyTransfer', {host: where(shown)});
  fresh.addEventListener('click', async () => { card.remove(); await chat.clear(); $('messages').replaceChildren(); line('info', tx('cleared')); await refresh(); send({text, files: sent, destination: shown}); });
  move.addEventListener('click', () => { card.remove(); send({text, files: sent, transfer: true, destination: shown}); });
  actions.append(move, fresh);
  card.append(p, actions);
  $('messages').append(card);
  scroll();
}
$('send').addEventListener('click', () => send());
$('text').addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); send(); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape') chat.close(); });

const {needsKey} = await refresh();
if (!state.settings.provider) { line('info', tx('configure')); $('settings').hidden = false; }
else if (needsKey) { line('info', tx('needKey', {provider: state.providers[state.settings.provider].name})); $('settings').hidden = false; }
$('text').focus();
document.body.dataset.ready = '1';   // listeners attached, state read (the checks wait for it)
