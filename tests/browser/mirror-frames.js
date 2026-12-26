// A frame of the same origin, as an application inside a slide: the mirror follows a control changed in it, follows it again
// after each reload, and forgets the old pages and the removed frame. Used by scripts/check-lecture-presenter-browser.mjs.
import { createMirrorCapture } from '../../assets/js/presenter/mirror.js';

const capture = createMirrorCapture({ source: window });
const host = document.getElementById('host');
const loaded = frame => new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
const page = n => `<!doctype html><html><body><h1>Page ${n}</h1><input id="level" value="${n}"></body></html>`;
/** What the copy of the frame shows: its heading and the value of its control. */
function copied() {
  const find = (nodes, test) => { for (const node of nodes || []) { if (test(node)) return node; const inner = find(node.children, test) || find(node.shadow?.tree, test); if (inner) return inner; } return null; };
  const { tree } = capture.capture();
  const frame = find(tree, node => node.attrs?.['data-mirror-frame'] === '');
  const heading = find(frame?.shadow?.tree, node => node.tag === 'h1');
  const input = find(frame?.shadow?.tree, node => node.tag === 'input');
  return { heading: heading?.children.map(child => child.text).join('') ?? null, value: input?.value ?? null };
}
// Timers, not animation frames: the page may be behind the projection window, where animation frames do not run.
async function settle() { await new Promise(resolve => setTimeout(resolve, 60)); }

window.__mirrorFrames = {
  async run() {
    const steps = [];
    const frame = document.createElement('iframe');
    frame.width = 320; frame.height = 160;
    const first = loaded(frame); frame.srcdoc = page(1); host.append(frame); await first;
    steps.push({ step: 'open', ...copied(), ...capture.watching() });
    // A control changed by the teacher.
    const input = frame.contentDocument.getElementById('level');
    input.value = '42'; input.dispatchEvent(new Event('input', { bubbles: true })); await settle();
    steps.push({ step: 'typed', ...copied(), ...capture.watching() });
    // Reloads: each one is followed, and the old page is no longer listened to.
    for (let n = 2; n <= 6; n++) {
      const next = loaded(frame); frame.srcdoc = page(n); await next; await settle();
      steps.push({ step: `reload ${n}`, ...copied(), ...capture.watching() });
    }
    const after = frame.contentDocument.getElementById('level');
    after.value = '7'; after.dispatchEvent(new Event('input', { bubbles: true })); await settle();
    steps.push({ step: 'typed after reloads', ...copied(), ...capture.watching() });
    // The frame leaves (another slide): nothing of it is kept.
    frame.remove(); await settle();
    steps.push({ step: 'removed', ...copied(), ...capture.watching() });
    capture.destroy();
    steps.push({ step: 'destroyed', ...capture.watching() });
    return steps;
  },
};
document.documentElement.dataset.ready = '1';
