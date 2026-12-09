// Shared icon selector for simulation types; the select remains the host's value adapter.
import {strokeIcon} from './icons.js?v=1.1.178';

export function mountSimulationTypes(select, {label = () => ''} = {}) {
  const group = document.createElement('div'); group.className = 'ce-sim-types'; group.setAttribute('role', 'group');
  const buttons = new Map();
  for (const type of ['op', 'dc', 'ac', 'tran']) {
    const option = [...select.options].find((entry) => entry.value === type); if (!option) continue;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'ce-btn ce-icon-btn'; button.dataset.simType = type;
    button.append(strokeIcon('sim-' + type, {className:'ce-icon'}));
    button.addEventListener('click', () => { if (select.disabled || select.value === type) return; select.value = type; select.dispatchEvent(new Event('change', {bubbles:true})); });
    group.append(button); buttons.set(type, {button, option});
  }
  select.hidden = true; select.after(group);
  function refresh() {
    group.setAttribute('aria-label', label());
    for (const [type,{button,option}] of buttons) { const name=option.textContent; button.title=name; button.setAttribute('aria-label',name); button.setAttribute('aria-pressed',String(select.value===type)); button.disabled=select.disabled; }
  }
  select.addEventListener('change', refresh); refresh();
  return {refresh, destroy() { select.removeEventListener('change',refresh); group.remove(); select.hidden=false; }};
}
