// Style sheets of a same-origin frame, rewritten to live inside the shadow root that stands for the frame in the passive mirror
// (mirror.js). In the copy there is no document for the frame: its <html> and <body> become two elements with the classes below,
// its viewport units refer to the size of the frame, and its media queries are decided now, by the frame's own window, because
// in the copy they would answer for the whole projection. No DOM is created here.
export const FRAME_HTML = 'mirror-frame-html';
export const FRAME_BODY = 'mirror-frame-body';
// What the browser gives a document by default: inherited values start again from their initial ones, the body has its margin.
export const FRAME_BASE_CSS = `.${FRAME_HTML}{all:initial;display:block;position:relative;width:100%;height:100%;overflow:hidden;color-scheme:inherit}.${FRAME_BODY}{display:block;margin:8px}`;

/** `html`, `:root` and `body` of the frame, as elements of the copy. */
export function rewriteFrameSelector(selector) {
  return String(selector)
    .replace(/:root(?![-\w])/g, `.${FRAME_HTML}`)
    .replace(/(^|[\s,>+~(])html(?![-\w])/g, `$1.${FRAME_HTML}`)
    .replace(/(^|[\s,>+~(])body(?![-\w])/g, `$1.${FRAME_BODY}`);
}

/** Viewport units become shares of the frame (custom properties on the copy of its <html>); addresses become absolute. */
export function rewriteFrameValues(css, base) {
  return String(css)
    .replace(/(-?(?:\d+\.?\d*|\.\d+))(?:d|s|l)?vh(?![-\w])/g, 'calc($1 * var(--mirror-frame-vh, 1vh))')
    .replace(/(-?(?:\d+\.?\d*|\.\d+))(?:d|s|l)?vw(?![-\w])/g, 'calc($1 * var(--mirror-frame-vw, 1vw))')
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, quote, address) => {
      if (/^(?:data:|#)/i.test(address) || !base) return all;
      try { return `url("${new URL(address, base).href}")`; } catch { return all; }
    });
}

const MEDIA = 4, STYLE = 1, SUPPORTS = 12;
/** Text of the rules for the copy. `matches(condition)` decides a media query in the frame's window. */
export function frameRulesCss(rules, { matches, base, states = css => css }) {
  let out = '';
  for (const rule of Array.from(rules || [])) {
    try {
      if (rule.type === MEDIA) {
        if (matches(rule.conditionText ?? rule.media?.mediaText ?? '')) out += frameRulesCss(rule.cssRules, { matches, base, states });
      } else if (rule.type === SUPPORTS) {
        out += `@supports ${rule.conditionText}{${frameRulesCss(rule.cssRules, { matches, base, states })}}\n`;
      } else if (rule.type === STYLE && !rule.cssRules?.length) {
        out += `${states(rewriteFrameSelector(rule.selectorText))}{${rewriteFrameValues(rule.style.cssText, base)}}\n`;
      } else if (rule.type === STYLE) {
        out += states(rewriteFrameValues(rewriteFrameSelector(rule.cssText), base)) + '\n';
      } else out += rewriteFrameValues(rule.cssText, base) + '\n';
    } catch { /* a rule that cannot be read is left out */ }
  }
  return out;
}
