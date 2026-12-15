// Shared icon selector for simulation types; the select remains the host's value adapter.
import {strokeIcon} from './icons.js?v=1.1.183';
import {formatEngineeringQuantity} from '../engineering-notation.js?v=1.1.183';

/** Human-readable summary; values remain in the units and notation supplied by the host. */
export function formatSimulationSummary({type, end, source, start, stop, step, points, unit, continuous} = {}) {
  const value = x => String(x ?? '').trim() || '—';
  const quantity = formatEngineeringQuantity;
  if (type === 'ac') return `f: ${quantity(start,'Hz')} → ${quantity(end,'Hz')}`;
  if (type === 'tran') return continuous ? 't = ∞' : `t ≤ ${quantity(end,'s')}`;
  if (type === 'dc') {
    const interval = `${value(source)}: ${quantity(start,unit)} → ${quantity(stop,unit)}`;
    return step !== undefined ? `${interval} · Δ ${quantity(step,unit)}` : points !== undefined ? `${interval} · N=${value(points)}` : interval;
  }
  return 'OP';
}

/** Place a shared, live summary beside Run; hosts supply their own simulation state. */
export function mountSimulationSummary(play, {root, read, config}) {
  const element = document.createElement('span'); element.className = 'ce-sim-summary';
  const controls = document.createElement('div'); controls.className = 'ce-sim-controls';
  const toolbar = play.parentElement; play.before(controls);
  if (config && config.parentElement === toolbar) controls.append(config);
  controls.append(play, element);
  for (const id of ['pause-sim','stop-sim','run-progress']) {
    const extra=toolbar.querySelector(`#${id}`); if(extra && extra.parentElement===toolbar)controls.append(extra);
  }
  const refresh = () => { const text = formatSimulationSummary(read()); element.textContent = text; element.title = text; };
  root.addEventListener('input',refresh); root.addEventListener('change',refresh); refresh();
  return {refresh, destroy() { root.removeEventListener('input',refresh); root.removeEventListener('change',refresh); while(controls.firstChild) { if(controls.firstChild===element) element.remove(); else controls.before(controls.firstChild); } controls.remove(); }};
}

/** `unavailable`: optional `{type: () => tooltip}`; those types stay visible but aria-disabled (not selectable) and show the tooltip. */
export function mountSimulationTypes(select, {label = () => '', unavailable = {}} = {}) {
  const group = document.createElement('div'); group.className = 'ce-sim-types'; group.setAttribute('role', 'group');
  const buttons = new Map();
  for (const type of ['op', 'dc', 'ac', 'tran']) {
    const option = [...select.options].find((entry) => entry.value === type); if (!option) continue;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'ce-btn ce-icon-btn'; button.dataset.simType = type;
    button.append(strokeIcon('sim-' + type, {className:'ce-icon'}));
    button.addEventListener('click', () => { if (select.disabled || unavailable[type] || select.value === type) return; select.value = type; select.dispatchEvent(new Event('change', {bubbles:true})); });
    group.append(button); buttons.set(type, {button, option});
  }
  select.hidden = true; select.after(group);
  function refresh() {
    group.setAttribute('aria-label', label());
    for (const [type,{button,option}] of buttons) { const name=option.textContent; const tip=unavailable[type]?.(); const off=!!tip; button.title=off?`${name}: ${tip}`:name; button.setAttribute('aria-label',off?`${name}: ${tip}`:name); button.setAttribute('aria-pressed',String(select.value===type)); button.disabled=select.disabled; button.toggleAttribute('aria-disabled',off); if(off)button.setAttribute('aria-disabled','true'); button.classList.toggle('is-unavailable',off); }
  }
  select.addEventListener('change', refresh); refresh();
  return {refresh, destroy() { select.removeEventListener('change',refresh); group.remove(); select.hidden=false; }};
}
