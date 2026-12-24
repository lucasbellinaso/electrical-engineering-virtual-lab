// Protected mode of FastSim (docs/FAST-SIM.md, "Modo protegido"; docs/evlm/PESQUISA-REPRODUZIVEL.md, section 7): a model opened from a link, an
// example, or one its owner locked can be simulated and measured but not changed, except for what its author released with `open=true`.
// It avoids changes by mistake. It is not a secret nor a licence check: the .evlm stays a plain file anyone can edit elsewhere.
// `lock`: null (free) or {kind: 'example' | 'link' | 'own', text, name, origin, sha256, probes: [names of the author's probes]}.
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';
import {valuesSign} from './scenario-results.js';

/** Whether the value of root parameter `name` can change: always in a free model; in a protected one, only when released. Inside a submodel, never. */
export const mayEditParam = (lock, model, path, name) => !lock || (!path.length && model.parameters?.[name]?.open === true);
/** Whether the run settings (time, step, integration...) can change. */
export const mayEditSimulation = (lock, model) => !lock || model.simulation?.open === true;
/** A probe of the author stays; the reader's own can go. */
export const mayRemoveProbe = (lock, name) => !lock || !lock.probes.includes(name);
/**
 * What is on screen, against what was published: ['original'], or what the reader added or changed: 'probes', 'analysis', 'modified'. Only 'modified' may make the results other than
 * the published ones; 'unknown' when what was published is not at hand to compare. A scenario of the author is the original. It is the values of the model as published with the ones the scenario
 * sets, and never the values on screen: a change of what no scenario sets counts. `now`: {values, simulation (a text), scenarios: [{key: value} of each], probes, analysis}; `lock.base`: {values, simulation}. [] for a project of one's own.
 */
export function publicationState(lock, now) {
  if (!lock || lock.kind === 'own') return [];
  const out = [], {base} = lock;
  if (!base) out.push('unknown');   // a tab kept from before the page took this note: nothing to compare with, until Restore
  else if (base.simulation !== now.simulation || ![{}, ...now.scenarios].some((s) => valuesSign({...base.values, ...s}) === valuesSign(now.values))) out.push('modified');
  if (now.probes.some((n) => !lock.probes.includes(n))) out.push('probes');
  if (now.analysis) out.push('analysis');
  return out.length ? out : ['original'];
}
/** The text that goes with saved results: [label, value] lines, the empty ones left out. */
export const originText = (rows) => rows.filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => `${k}: ${String(v).replace(/\s*[\r\n]+\s*/g, ' ')}`).join('\r\n') + '\r\n';
/** Text of a copy: the origin goes in a comment after the `evlm` line, so the copy never passes for the original. */
export function copyText(text, lock, label) {
  if (lock?.kind !== 'link' || !lock.origin) return text;
  const note = `% ${label} ${lock.origin}${lock.sha256 ? ` sha256=${lock.sha256}` : ''}`.replace(/[\r\n]+/g, ' ');
  const m = /^\uFEFF?(?:\s|%[^\n]*\n)*evlm\b[^\n]*(?:\r?\n|$)/.exec(text);
  return m ? `${text.slice(0, m[0].length)}${m[0].endsWith('\n') ? '' : '\n'}${note}\n${text.slice(m[0].length)}` : text;
}

/** The bar under the project tabs: a padlock, what is protected, and the ways out. */
export function createLockBar({host, tr, onCopy, onRestore, onUnlock}) {
  const button = (id, run) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ce-btn'; b.id = id; b.addEventListener('click', run); return b; };
  const text = document.createElement('span'), state = document.createElement('strong'), link = document.createElement('a'), copy = button('lock-copy', onCopy), restore = button('lock-restore', onRestore), unlock = button('lock-unlock', onUnlock);
  host.className = 'fs-lock-bar'; host.setAttribute('role', 'region'); host.hidden = true;
  host.append(strokeIcon('lock', {className: 'ce-icon'}), state, text, link, copy, restore, unlock);
  state.className = 'fs-lock-state'; link.target = '_blank'; link.rel = 'noopener noreferrer';
  let timer = 0;
  return {
    /** `released`: how many things the reader may change; `note`: what else the model says of itself; `states`: publicationState; `version`: {text, href} of another version of EEVL. */
    show(lock, released, note = '', {states = [], version = null} = {}) {
      host.hidden = !lock; if (!lock) return;
      host.setAttribute('aria-label', tr('lock.title'));
      text.textContent = `${tr('lock.' + lock.kind)} ${tr(released ? 'lock.released' : 'lock.nothing', {n: released})}${note ? ` ${note}` : ''}`;
      state.hidden = !states.length; state.textContent = states.map((s) => tr(`state.${s}`)).join(' '); state.dataset.state = states.join(' ');
      link.hidden = !version; if (version) { link.textContent = version.text; link.href = version.href; } else link.removeAttribute('href');
      copy.textContent = tr('lock.copy'); copy.title = tr('lock.copyTip');
      restore.textContent = tr('lock.restore'); restore.title = tr('lock.restoreTip'); restore.hidden = lock.kind === 'own';
      unlock.textContent = tr('lock.unlock'); unlock.hidden = lock.kind !== 'own';
    },
    /** Calls the eye to the bar after a refused change. */
    flash() { host.classList.add('is-flash'); clearTimeout(timer); timer = setTimeout(() => host.classList.remove('is-flash'), 1200); },
  };
}
