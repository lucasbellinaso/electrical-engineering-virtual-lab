// Opens the help page of a component from the inspector's Help button. Desktop: a new browser tab (the form stays as it is).
// Phone: a side panel over the editor with the same page in an <iframe> (same origin, `?embed=1`), so nothing typed in the form and
// not yet applied is lost; closing the panel returns to the form. No state beyond the panel's own elements.
const PHONE = '(max-width: 900px)';   // the editors' phone breakpoint (assets/js/ui/editor-mobile.js PHONE_QUERY)

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
};

let panel = null;
/** The panel closes on Escape or on its button; focus goes back to the control that opened it. */
function closePanel() {
  if (!panel) return;
  const {root, opener} = panel;
  root.remove(); panel = null;
  if (opener?.isConnected) opener.focus({preventScroll: true});
}

/**
 * openHelp(url, {t, opener?, phone?}) -> 'tab' | 'panel'. `url` is relative to the editor page. `t` translates `inspector.help` and `inspector.close`.
 * `phone` overrides the media query (tests).
 */
export function openHelp(url, {t, opener = document.activeElement, phone = matchMedia(PHONE).matches} = {}) {
  if (!phone) {
    const a = h('a', {href: url, target: '_blank', rel: 'noopener'});   // a real link click keeps the user gesture (window.open with noopener returns null)
    document.body.append(a); a.click(); a.remove();
    return 'tab';
  }
  const target = new URL(url, location.href);
  target.searchParams.set('embed', '1');
  if (panel) {   // already open: the same frame moves to the new component (a hash-only change, with no reload, when the page is the same)
    panel.root.querySelector('iframe').src = target.href;
    panel.opener = opener; panel.root.querySelector('.eev-help-x').focus();
    return 'panel';
  }
  const x = h('button', {type: 'button', class: 'eev-btn eev-help-x', 'aria-label': t('inspector.close'), title: t('inspector.close'), text: '×'});
  const frame = h('iframe', {class: 'eev-help-frame', title: t('inspector.help'), src: target.href});
  const root = h('aside', {class: 'eev-help-panel', 'aria-label': t('inspector.help')}, h('div', {class: 'eev-help-head'}, h('strong', {text: t('inspector.help')}), x), frame);
  x.addEventListener('click', closePanel);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel(); } });
  document.body.append(root);
  panel = {root, opener};
  x.focus();
  return 'panel';
}
export const closeHelp = closePanel;
