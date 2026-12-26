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
};
document.documentElement.dataset.ready = '1';
