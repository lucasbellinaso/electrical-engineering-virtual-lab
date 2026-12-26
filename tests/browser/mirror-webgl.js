// Two WebGL canvases drawn on every frame: one without preserveDrawingBuffer (as most WebGL libraries create it), one with it
// (as Plotly does). The passive mirror must give the pixels of both. Used by scripts/check-lecture-presenter-apps-browser.mjs.
import { createMirrorCapture, encodeCanvas } from '../../assets/js/presenter/mirror.js';

const paint = (id, preserveDrawingBuffer, color) => {
  const canvas = document.getElementById(id), gl = canvas.getContext('webgl', { preserveDrawingBuffer });
  if (!gl) return false;
  const frame = () => { gl.clearColor(...color, 1); gl.clear(gl.COLOR_BUFFER_BIT); requestAnimationFrame(frame); };
  frame();
  return true;
};
const webgl = paint('gl', false, [1, 0, 0]) && paint('kept', true, [0, 0, 1]);
const capture = createMirrorCapture({ source: window });
/** Colour at the middle of the picture that the mirror gives for a canvas: [r, g, b, a], or null. */
async function middle(src) {
  if (!src) return null;
  const image = new Image();
  image.src = src;
  await image.decode();
  const probe = document.createElement('canvas');
  probe.width = image.naturalWidth; probe.height = image.naturalHeight;
  const context = probe.getContext('2d');
  context.drawImage(image, 0, 0);
  return [...context.getImageData(probe.width >> 1, probe.height >> 1, 1, 1).data];
}
window.__mirrorWebgl = {
  webgl,
  direct: () => middle(encodeCanvas(document.getElementById('gl'))),
  async pictures() {
    const { tree } = capture.capture();
    const find = id => tree.find(node => node.attrs?.id === id)?.attrs.src ?? '';
    return { gl: await middle(find('gl')), kept: await middle(find('kept')) };
  },
  /**
   * WebGL canvases removed and created again faster than the canvases are compared (as slides with applications come and go),
   * then nobody looking at the copy and somebody again: streams follow the canvases of the copy, never pile up.
   */
  async lifecycle() {
    const steps = [], host = document.body;
    const settle = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 30)));
    let canvas = null;
    for (let n = 0; n < 12; n++) {
      canvas?.remove();
      canvas = document.createElement('canvas'); canvas.width = 80; canvas.height = 45; canvas.id = 'churn';
      host.append(canvas);
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: false });
      const draw = () => { if (!canvas.isConnected || canvas.dataset.n !== String(n)) return; gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); requestAnimationFrame(draw); };
      canvas.dataset.n = String(n); draw();
      await settle(); capture.capture();
      steps.push({ step: `canvas ${n}`, streams: capture.watching().streams });
    }
    canvas.remove(); await settle(); capture.capture();
    steps.push({ step: 'removed', streams: capture.watching().streams });
    capture.pause();
    steps.push({ step: 'paused', streams: capture.watching().streams });
    // Back: the canvases that are still on the page get their stream again with the next capture.
    for (let i = 0; i < 40; i++) {
      await settle();
      const { gl } = await this.pictures();
      if (gl && gl[0] > 200 && gl[1] < 60 && gl[2] < 60) break;
    }
    steps.push({ step: 'resumed', streams: capture.watching().streams, gl: (await this.pictures()).gl });
    return steps;
  },
};
document.documentElement.dataset.ready = '1';
