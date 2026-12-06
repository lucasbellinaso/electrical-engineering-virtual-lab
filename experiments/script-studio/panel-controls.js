// Desktop panel controls. Collapsing changes only presentation: the editor, command
// input, output and diagnostics retain their DOM and application state.
export function renderPanelToggle(button, minimized, name, tr, unread = false) {
  const label = tr(minimized ? 'panelRestore' : 'panelMinimize', { name });
  button.setAttribute('aria-expanded', String(!minimized));
  button.setAttribute('aria-label', unread ? `${label}. ${tr('consoleNewOutput')}` : label);
  button.dataset.tip = button.getAttribute('aria-label');
  button.querySelector('use').setAttribute('href', minimized ? '#i-panel-restore' : '#i-panel-minimize');
}

export function initPanelControls({ layout, tr, onResize = () => {} }) {
  const $ = id => document.getElementById(id);
  const mq = matchMedia('(min-width:821px)');
  const minimized = { editor: false, console: false };
  let unread = false;
  const problems = $('problems');
  const problemsHome = problems.parentElement;
  const buttons = { editor: $('editor-minimize'), console: $('console-minimize') };

  function paint() {
    for (const name of ['editor', 'console']) {
      const on = mq.matches && minimized[name];
      $(`panel-${name}`).classList.toggle('is-minimized', on);
      layout.classList.toggle(`${name}-minimized`, on);
      renderPanelToggle(buttons[name], on, tr(name === 'editor' ? 'navEditor' : 'consoleTitle'), tr, name === 'console' && on && unread);
    }
    // Problems stays independent of the minimized editor on desktop. The mobile
    // tab layout keeps its existing editor + Problems composition.
    if (mq.matches && problems.parentElement !== $('col-center')) $('col-center').insertBefore(problems, $('split-console'));
    else if (!mq.matches && problems.parentElement !== problemsHome) problemsHome.append(problems);
    const consoleParent = mq.matches && minimized.console ? $('cmd-form') : $('console-head');
    if (buttons.console.parentElement !== consoleParent) consoleParent.append(buttons.console);
    $('console-new-output').hidden = !(mq.matches && minimized.console && unread);
    $('split-console').tabIndex = mq.matches && (minimized.editor || minimized.console) ? -1 : 0;
    onResize();
  }
  function setMinimized(name, value) {
    if (!Object.hasOwn(minimized, name)) return;
    minimized[name] = !!value;
    if (name === 'console' && !value) unread = false;
    paint();
  }
  for (const name of ['editor', 'console']) buttons[name].addEventListener('click', () => {
    setMinimized(name, !minimized[name]);
    buttons[name].focus();
  });
  mq.addEventListener('change', paint);
  paint();
  return {
    setMinimized,
    refresh: paint,
    noteOutput() {
      if (!mq.matches || !minimized.console || unread) return;
      unread = true;
      paint();
    },
    clearOutput() { unread = false; paint(); },
  };
}
