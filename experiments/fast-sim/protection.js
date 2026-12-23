// Protected mode of FastSim (docs/FAST-SIM.md, "Modo protegido"; docs/evlm/PESQUISA-REPRODUZIVEL.md, section 7): a model opened from a link, an
// example, or one its owner locked can be simulated and measured but not changed, except for what its author released with `open=true`.
// It avoids changes by mistake. It is not a secret nor a licence check: the .evlm stays a plain file anyone can edit elsewhere.
// `lock`: null (free) or {kind: 'example' | 'link' | 'own', text, name, origin, sha256, probes: [names of the author's probes]}.
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';

/** Whether the value of root parameter `name` can change: always in a free model; in a protected one, only when released. Inside a submodel, never. */
export const mayEditParam = (lock, model, path, name) => !lock || (!path.length && model.parameters?.[name]?.open === true);
/** Whether the run settings (time, step, integration...) can change. */
export const mayEditSimulation = (lock, model) => !lock || model.simulation?.open === true;
/** A probe of the author stays; the reader's own can go. */
export const mayRemoveProbe = (lock, name) => !lock || !lock.probes.includes(name);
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
  const text = document.createElement('span'), copy = button('lock-copy', onCopy), restore = button('lock-restore', onRestore), unlock = button('lock-unlock', onUnlock);
  host.className = 'fs-lock-bar'; host.setAttribute('role', 'region'); host.hidden = true;
  host.append(strokeIcon('lock', {className: 'ce-icon'}), text, copy, restore, unlock);
  let timer = 0;
  return {
    /** `released`: how many things the reader may change; `note`: what else the model says of itself. */
    show(lock, released, note = '') {
      host.hidden = !lock; if (!lock) return;
      host.setAttribute('aria-label', tr('lock.title'));
      text.textContent = `${tr('lock.' + lock.kind)} ${tr(released ? 'lock.released' : 'lock.nothing', {n: released})}${note ? ` ${note}` : ''}`;
      copy.textContent = tr('lock.copy'); copy.title = tr('lock.copyTip');
      restore.textContent = tr('lock.restore'); restore.title = tr('lock.restoreTip'); restore.hidden = lock.kind === 'own';
      unlock.textContent = tr('lock.unlock'); unlock.hidden = lock.kind !== 'own';
    },
    /** Calls the eye to the bar after a refused change. */
    flash() { host.classList.add('is-flash'); clearTimeout(timer); timer = setTimeout(() => host.classList.remove('is-flash'), 1200); },
  };
}
