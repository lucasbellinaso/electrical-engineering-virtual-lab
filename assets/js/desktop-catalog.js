// EEVL Desktop: the portal of the site becomes the Launcher when it runs from the installed package (desktop/).
// Each card says whether its application is installed on this computer (it opens from the disk, without a network) or
// only online (it opens the site in a separate window and needs a connection), and the links open the application in a
// window of its own. On the web and in the PWA this module is never loaded (assets/js/app.js checks the desktop host).
import {t, formatNumber, language} from './i18n.js';

const sizeText = bytes => `${new Intl.NumberFormat(language, {maximumFractionDigits: 1}).format(bytes / 1048576)} MB`;

/**
 * Attach the desktop states to the catalogue rendered by assets/js/app.js.
 * `host` is window.eevlDesktop; `catalog` is data/simulators.json; `siteRoot` the root of the package.
 */
export async function attachDesktopCatalog({host = globalThis.eevlDesktop, catalog, siteRoot, root = document} = {}) {
  if (host?.host !== 'electron' || typeof host.catalog !== 'function') return null;
  // Inside EEVL Desktop the page to download it has no use (and is not in the installed package).
  for (const link of root.querySelectorAll('a[data-desktop-download]')) link.hidden = true;
  const {apps} = await host.catalog();
  const idOf = new Map();
  for (const s of catalog) if (apps[s.id]) idOf.set(new URL(s.path, siteRoot).href, s.id);
  const idOfLink = a => { try { const u = new URL(a.href); u.search = ''; u.hash = ''; return idOf.get(u.href) ?? null; } catch { return null; } };
  const annotate = () => {
    for (const card of root.querySelectorAll('.sim-card')) {
      const link = card.querySelector('.open-link'), id = link && idOfLink(link);
      if (!id) continue;
      const app = apps[id], local = app.state === 'local';
      card.dataset.desktopId = id;
      card.dataset.desktopState = app.state;
      let badge = card.querySelector('.desktop-state');
      if (!badge) { badge = document.createElement('span'); badge.className = 'desktop-state'; card.querySelector('.card-tags')?.append(badge); }
      badge.textContent = local ? `${t('desktopLocal')}${app.bytes ? ` · ${sizeText(app.bytes)}` : ''}` : t('desktopOnline');
      badge.title = t(local ? 'desktopLocalHelp' : 'desktopOnlineHelp');
      link.firstChild.textContent = `${t(local ? 'desktopOpenLocal' : 'desktopOpenOnline')} `;
      link.title = badge.title;
    }
  };
  // Every link of the portal to an application (card, image, recent list, featured) opens it in a window of its own.
  root.addEventListener('click', event => {
    const a = event.target.closest?.('a[href]'), id = a && idOfLink(a);
    if (!id) return;
    event.preventDefault();
    (apps[id].state === 'local' ? host.openApp(id) : host.openOnline(id)).catch(error => console.warn('Desktop:', error));
  }, true);
  for (const target of root.querySelectorAll('#simulators')) new MutationObserver(annotate).observe(target, {childList: true});
  root.addEventListener('languagechange', annotate);
  annotate();
  const updates = host.updates ? attachDesktopUpdates({host, root}) : null;
  const agents = host.agents ? attachDesktopAgents({host, root}) : null;
  if (typeof host.chat?.toggle === 'function') {
    const chat = root.createElement('button');
    chat.type = 'button';
    chat.className = 'text-button desktop-chat-open';
    chat.id = 'desktop-chat-open';
    const name = () => { chat.textContent = t('desktopChatOpen'); };
    name();
    root.addEventListener('languagechange', name);
    chat.addEventListener('click', () => host.chat.toggle());
    (root.querySelector('#desktop-updates') ?? root.querySelector('main') ?? root.body).append(' ', chat);
  }
  return {apps, annotate, updates, agents, count: formatNumber(Object.values(apps).filter(a => a.state === 'local').length)};
}

/**
 * Updates (D6): one line at the end of the Launcher. Nothing is looked up until the person presses the button; the host
 * checks the signed release, downloads only what changed and installs it for the next start (desktop/src/online.mjs).
 */
export function attachDesktopUpdates({host = globalThis.eevlDesktop, root = document} = {}) {
  const line = root.createElement('p');
  line.className = 'desktop-updates';
  line.id = 'desktop-updates';
  const status = root.createElement('span');
  status.setAttribute('role', 'status');
  const button = root.createElement('button');
  button.type = 'button';
  button.className = 'text-button';
  line.append(button, ' ', status);
  (root.querySelector('main') ?? root.body).append(line);
  let step = 'check', last = null;
  const show = (text, next, label) => { status.textContent = text; step = next; button.hidden = !next; if (label) button.textContent = t(label); line.dataset.state = next ?? 'idle'; };
  const describe = found => {
    line.dataset.found = found.state;
    if (found.state === 'current') return show(t('desktopUpdatesCurrent', {version: found.version}), 'check', 'desktopUpdatesCheck');
    if (found.state === 'pinned') return show(t('desktopUpdatesPinned', {pin: found.pin}), 'check', 'desktopUpdatesCheck');
    if (found.state === 'disabled') return show(t({policy: 'desktopUpdatesOff', 'no-trust': 'desktopUpdatesNoTrust', development: 'desktopUpdatesDevelopment'}[found.reason] ?? 'desktopUpdatesOff'), null);
    if (found.state === 'error') return show(t('desktopUpdatesError', {message: found.message}), 'check', 'desktopUpdatesCheck');
    const extra = found.runtimeChanged ? ` ${t('desktopUpdatesRuntime')}` : '';
    if (!found.writable) return show(t('desktopUpdatesManaged', {version: found.version}) + extra, 'check', 'desktopUpdatesCheck');
    return show(t('desktopUpdatesAvailable', {version: found.version, size: sizeText(found.bytes)}) + extra, 'apply', 'desktopUpdatesApply');
  };
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (step === 'check') { show(t('desktopUpdatesChecking'), step); last = await host.updates.check(); describe(last); }
      else if (step === 'apply') {
        show(t('desktopUpdatesApplying'), step);
        const done = await host.updates.apply();
        line.dataset.found = done.ok ? 'installed' : 'error';
        if (done.ok) show(t('desktopUpdatesDone', {version: done.version}), 'restart', 'desktopUpdatesRestart');
        else show(t('desktopUpdatesError', {message: done.message}), 'check', 'desktopUpdatesCheck');
      } else if (step === 'restart') await host.updates.restart();
    } catch (error) { show(t('desktopUpdatesError', {message: error.message}), 'check', 'desktopUpdatesCheck'); }
    finally { button.disabled = false; }
  });
  root.addEventListener('languagechange', () => { if (last && step !== 'restart') describe(last); else if (step === 'check' && !last) button.textContent = t('desktopUpdatesCheck'); });
  show('', 'check', 'desktopUpdatesCheck');
  return {line, button, status};
}

/**
 * AI agents (D7): whether agents of this computer (Claude Code, Codex and other MCP clients) may use the installed
 * applications, and how an agent starts EEVL (desktop/src/mcp.mjs). Off until the person turns it on; running scripts and
 * simulations is a second choice. The host keeps the choice in the person's profile; the administrators can turn it off.
 */
export function attachDesktopAgents({host = globalThis.eevlDesktop, root = document} = {}) {
  const box = root.createElement('section');
  box.className = 'desktop-agents';
  box.id = 'desktop-agents';
  box.innerHTML = '<h3></h3><p class="desktop-agents-text"></p><label><input type="checkbox" name="enabled"> <span></span></label><br>'
    + '<label><input type="checkbox" name="run"> <span></span></label><p role="status"></p>'
    + '<details><summary></summary><p class="desktop-agents-how"></p><pre class="desktop-agents-claude"></pre><pre class="desktop-agents-json"></pre></details>';
  (root.querySelector('main') ?? root.body).append(box);
  const [enabled, run] = ['enabled', 'run'].map(name => box.querySelector(`input[name=${name}]`));
  const status = box.querySelector('[role=status]');
  let state = null;
  const render = () => {
    box.querySelector('h3').textContent = t('desktopAgentsTitle');
    box.querySelector('.desktop-agents-text').textContent = t('desktopAgentsText');
    enabled.nextElementSibling.textContent = t('desktopAgentsEnable');
    run.nextElementSibling.textContent = t('desktopAgentsRun');
    box.querySelector('summary').textContent = t('desktopAgentsHow');
    box.querySelector('.desktop-agents-how').textContent = t('desktopAgentsHowText');
    if (!state) return;
    enabled.checked = state.enabled; run.checked = state.run;
    enabled.disabled = state.policyOff; run.disabled = state.policyOff || !state.enabled;
    box.dataset.state = state.policyOff ? 'policy-off' : state.run ? 'run' : state.enabled ? 'read' : 'off';
    status.textContent = t(state.policyOff ? 'desktopAgentsPolicyOff' : state.run ? 'desktopAgentsOnRun' : state.enabled ? 'desktopAgentsOnRead' : 'desktopAgentsOff');
    box.querySelector('.desktop-agents-claude').textContent = state.config?.claudeCode ?? '';
    box.querySelector('.desktop-agents-json').textContent = state.config?.json ?? '';
  };
  const save = async () => {
    enabled.disabled = run.disabled = true;
    try { state = {...state, ...await host.agents.set({enabled: enabled.checked, run: enabled.checked && run.checked})}; }
    catch (error) { status.textContent = t('desktopAgentsError', {message: error.message}); }
    render();
  };
  enabled.addEventListener('change', save);
  run.addEventListener('change', save);
  root.addEventListener('languagechange', render);
  render();
  host.agents.get().then(value => { state = value; render(); }).catch(error => { status.textContent = t('desktopAgentsError', {message: error.message}); });
  return {box, enabled, run, status};
}
