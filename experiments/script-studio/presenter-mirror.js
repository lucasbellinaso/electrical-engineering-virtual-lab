// Studio-specific exclusions and content identity; DOM capture/rendering are shared.
import { createMirrorCapture as createCapture } from '../../assets/js/presenter/mirror.js?v=1.1.90';
export { applyMirror } from '../../assets/js/presenter/mirror.js?v=1.1.90';
export function createMirrorCapture() {
  return createCapture({
    exclude: node => !!node?.closest?.('#presenter-preview'),
    cursorHidden: () => !!document.getElementById('presenter-preview')?.open,
    getContext: root => [['folder-disk','filetabs','ws-body','stack-list','dbg-vars-body'].map(id => document.getElementById(id)?.textContent || ''), root.styles, root.dataset.active],
  });
}
