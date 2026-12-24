// Selectors of a style sheet that is only read, as in an imported page: the parts of a list and the weight of each one. No DOM here.

const OPENERS = { '"': '"', "'": "'", '[': ']', '(': ')' };
// A name can have escapes, as in .a\,b, and letters of any language.
const NAME = /(?:\\[0-9a-f]{1,6}\s?|\\[^\n]|[\w-]|[^\0-\x7f])+/iy;

/** Index after the string, the brackets or the parentheses that open at `at`. */
function after(text, at) {
  const close = OPENERS[text[at]];
  const literal = close === text[at];
  let index = at + 1;
  while (index < text.length && text[index] !== close) {
    if (text[index] === '\\') index += 2;
    else index = !literal && Object.hasOwn(OPENERS, text[index]) ? after(text, index) : index + 1;
  }
  return Math.min(index + 1, text.length);
}

/** The selectors of a list. A comma inside of a string, of brackets or of parentheses does not separate. */
export function splitSelectors(text) {
  const list = [];
  let start = 0;
  let at = 0;
  while (at < text.length) {
    if (text[at] === '\\') at += 2;
    else if (Object.hasOwn(OPENERS, text[at])) at = after(text, at);
    else {
      if (text[at] === ',') { list.push(text.slice(start, at)); start = at + 1; }
      at++;
    }
  }
  return [...list, text.slice(start)].map(item => item.trim()).filter(Boolean);
}

/** Specificity of one selector, as a number: ids, then classes, attributes and pseudo-classes, then elements. */
export function selectorWeight(selector) {
  let weight = 0;
  let at = 0;
  const name = () => {
    NAME.lastIndex = at;
    const found = NAME.exec(selector)?.[0] ?? '';
    at += found.length;
    return found;
  };
  while (at < selector.length) {
    const sign = selector[at];
    if (sign === '#' || sign === '.') {
      at++;
      if (name()) weight += sign === '#' ? 1e6 : 1e3;
    } else if (sign === '[') {
      weight += 1e3;
      at = after(selector, at);
    } else if (sign === ':') {
      const element = selector[at + 1] === ':';
      at += element ? 2 : 1;
      const kind = name().toLowerCase();
      const start = at;
      if (selector[at] === '(') at = after(selector, at);
      if (element) weight += 1;
      else if (['is', 'not', 'has', 'matches'].includes(kind)) weight += Math.max(0, ...splitSelectors(selector.slice(start + 1, at - 1)).map(selectorWeight));
      else if (kind !== 'where') weight += 1e3;
    } else if (name()) weight += 1;
    else at++;
  }
  return weight;
}

/** The style sheet without its @import rules. The address can have a semicolon, as in the ones of Google Fonts. */
export const withoutImports = css => css.replace(/@import\s*(?:url\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)]*)\s*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')[^;{}]*;?/gi, '');
