// The equations of Office (OMML) as LaTeX, for the trial. A node is { name, attrs, children, text }, with the prefixes m: and a:. No DOM here.
// What is not known is not guessed: `lost` has its name, and who calls keeps the picture of the equation.
const SYMBOLS = { ...Object.fromEntries(Object.entries({ alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', partial: '∂', nabla: '∇', infty: '∞', pm: '±', mp: '∓', times: '×', cdot: '⋅', div: '÷', leq: '≤', geq: '≥', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', propto: '∝', to: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃', angle: '∠', perp: '⊥', parallel: '∥', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', hbar: 'ℏ', ell: 'ℓ', circ: '∘', oplus: '⊕', otimes: '⊗', ast: '∗', langle: '⟨', rangle: '⟩', sum: '∑', prod: '∏', int: '∫', oint: '∮', Re: 'ℜ', Im: 'ℑ', emptyset: '∅', ll: '≪', gg: '≫', oiint: '∯', oiiint: '∰', bullet: '∙' }).map(([name, symbol]) => [symbol, `\\${name}`])),
  '·': '\\cdot', µ: '\\mu', '−': '-', '′': "'", ' ': '\\;', ' ': '~', '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', $: '\\$', '&': '\\&', _: '\\_', '^': '\\hat{}', '~': '\\sim', '\\': '\\backslash', '°': '^{\\circ}', '²': '^{2}', '³': '^{3}', 'ℝ': '\\mathbb{R}', 'ℂ': '\\mathbb{C}', 'ℤ': '\\mathbb{Z}', 'ℕ': '\\mathbb{N}', 'ℒ': '\\mathcal{L}', 'ℱ': '\\mathcal{F}' };
const NAMES = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'arg', 'dim', 'ker', 'gcd']);
const BIG = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '∯': '\\oiint', '∰': '\\oiiint' };
const ACCENTS = { '̂': 'hat', '^': 'hat', '̃': 'tilde', '~': 'tilde', '̅': 'bar', '¯': 'bar', '̄': 'bar', '⃗': 'vec', '→': 'vec', '̇': 'dot', '̈': 'ddot', '⃛': 'dddot', '́': 'acute', '̀': 'grave', '̌': 'check', '̆': 'breve', '\u030a': 'mathring', '\u02d9': 'dot' };
const FENCES = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '∥': '\\|', '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil', '⟨': '\\langle', '⟩': '\\rangle', '〈': '\\langle', '〉': '\\rangle', '\u2329': '\\langle', '\u232a': '\\rangle', '\u3008': '\\langle', '\u3009': '\\rangle', '': '.' };

/** The italic letters of mathematics that PowerPoint writes are the common ones: 𝑎 is a. */
const plain = text => text.normalize('NFKD').normalize('NFC');
function words(text, lost) {
  let out = '';
  for (const letter of text) {
    const known = SYMBOLS[letter] ?? SYMBOLS[plain(letter)];
    if (known !== undefined) out += /^\\[a-zA-Z]+$/.test(known) ? `${known} ` : known;
    else if (/^[\x20-\x7e]$/.test(plain(letter))) out += plain(letter);
    else if (/^\p{L}$/u.test(letter)) out += `\\text{${letter}}`;
    else { lost.add(`U+${letter.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`); out += `\\text{${letter}}`; }
  }
  return out;
}

export function ommlToLatex(root) {
  const lost = new Set(), child = (node, name) => node?.children.find(item => item.name === `m:${name}`), flag = (properties, name) => { const found = child(properties, name); return !!found && !['0', 'off', 'false'].includes(found.attrs['m:val'] ?? found.attrs.val); };
  const value = (properties, name) => { const found = child(properties, name); return found ? found.attrs['m:val'] ?? found.attrs.val ?? '' : undefined; };
  const all = node => (node?.children ?? []).map(one).join('').replace(/\\([a-zA-Z]+) (?![a-zA-Z])/g, '\\$1').trim(), part = (node, name) => all(child(node, name));
  /** An empty box of the equation is seen as an empty square: there it has something to be filled. */
  function one(node) {
    const name = node.name.replace(/^m:/, ''), own = child(node, `${name}Pr`);
    switch (name) {
      case 'r': {
        const text = node.children.filter(item => item.name === 'm:t').map(item => item.text).join(''), kind = child(node, 'rPr'), style = value(kind, 'sty');
        if (flag(kind, 'nor')) return `\\text{${text.replace(/[\\{}$&#%_^~]/g, letter => SYMBOLS[letter])}}`;
        const body = NAMES.has(text.trim()) ? `\\${text.trim()} ` : words(text, lost), family = { 'double-struck': 'mathbb', script: 'mathcal', fraktur: 'mathfrak', monospace: 'mathtt', 'sans-serif': 'mathsf' }[value(kind, 'scr')];
        return family ? `\\${family}{${body}}` : style === 'b' ? `\\mathbf{${body}}` : style === 'bi' ? `\\boldsymbol{${body}}` : style === 'p' && /[A-Za-z]{2}/.test(text) && !NAMES.has(text.trim()) ? `\\mathrm{${body}}` : body;
      }
      case 'f': { const [top, bottom] = [part(node, 'num'), part(node, 'den')], type = value(own, 'type'); return type === 'noBar' ? `\\genfrac{}{}{0pt}{}{${top}}{${bottom}}` : type === 'lin' ? `{${top}}/{${bottom}}` : `\\frac{${top}}{${bottom}}`; }
      case 'rad': { const degree = flag(own, 'degHide') ? '' : part(node, 'deg'); return `\\sqrt${degree ? `[${degree}]` : ''}{${part(node, 'e')}}`; }
      case 'sSub': return `${base(node)}_{${part(node, 'sub')}}`;
      case 'sSup': return `${base(node)}^{${part(node, 'sup')}}`;
      case 'sSubSup': return `${base(node)}_{${part(node, 'sub')}}^{${part(node, 'sup')}}`;
      case 'sPre': return `{}_{${part(node, 'sub')}}^{${part(node, 'sup')}}${base(node)}`;
      case 'nary': {
        const char = value(own, 'chr') ?? '∫', sign = BIG[char]; if (!sign) lost.add(`nary ${char}`);
        const low = flag(own, 'subHide') ? '' : part(node, 'sub'), high = flag(own, 'supHide') ? '' : part(node, 'sup');
        return `${sign ?? words(char, lost)}${low ? `_{${low}}` : ''}${high ? `^{${high}}` : ''}${/^[A-Za-z]/.test(part(node, 'e')) && !low && !high ? ' ' : ''}${part(node, 'e')}`;
      }
      case 'd': {
        const fence = (which, other) => { const char = value(own, which) ?? other; if (FENCES[char] === undefined) lost.add(`d ${char}`); return FENCES[char] ?? '.'; }, items = node.children.filter(item => item.name === 'm:e').map(all), between = value(own, 'sepChr') ?? '|';
        const [left, right] = [fence('begChr', '('), fence('endChr', ')')], wide = text => (/^\\[a-z]+$/.test(text) ? `${text} ` : text);
        return `\\left${wide(left)}${items.join(between === '|' ? '\\middle|' : words(between, lost))}\\right${wide(right)}`;
      }
      case 'm': return `\\begin{matrix}${node.children.filter(item => item.name === 'm:mr').map(row => row.children.filter(item => item.name === 'm:e').map(all).join('&')).join('\\\\')}\\end{matrix}`;
      case 'eqArr': return `\\begin{aligned}${node.children.filter(item => item.name === 'm:e').map(all).join('\\\\')}\\end{aligned}`;
      case 'func': return `${part(node, 'fName')}${/\\[a-z]+$/.test(part(node, 'fName')) && /^[A-Za-z]/.test(part(node, 'e')) ? ' ' : ''}${part(node, 'e')}`;
      case 'acc': { const char = value(own, 'chr') ?? '̂', accent = ACCENTS[char]; if (!accent) lost.add(`acc ${char}`); return accent ? `\\${accent}{${part(node, 'e')}}` : part(node, 'e'); }
      case 'bar': return `\\${value(own, 'pos') === 'top' ? 'overline' : 'underline'}{${part(node, 'e')}}`;
      case 'limLow': return `${limit(node)}_{${part(node, 'lim')}}`;
      case 'limUpp': return `${limit(node)}^{${part(node, 'lim')}}`;
      case 'groupChr': { const char = value(own, 'chr') ?? '⏟', form = { '⏟': 'underbrace', '⏞': 'overbrace', '→': 'overrightarrow', '←': 'overleftarrow' }[char]; if (!form) lost.add(`groupChr ${char}`); return form ? `\\${form}{${part(node, 'e')}}` : part(node, 'e'); }
      case 'box': case 'phant': return part(node, 'e');
      case 'borderBox': return `\\boxed{${part(node, 'e')}}`;
      case 'oMath': case 'oMathPara': case 'e': case 'num': case 'den': case 'sub': case 'sup': case 'deg': case 'lim': case 'fName': return all(node);
      default:
        if (!/Pr$/.test(name) && node.name.startsWith('m:')) lost.add(name);
        return '';
    }
  }
  const base = node => { const text = part(node, 'e'); return /^(?:[A-Za-z0-9]|\\[A-Za-z]+)$/.test(text) ? text : `{${text}}`; };
  const limit = node => { const text = part(node, 'e'); return /^\\(?:lim|max|min|sup|inf|det)$/.test(text) ? text : `\\mathop{${text}}\\limits`; };
  const holder = root.name.startsWith('a14:') ? root.children : [root], latex = holder.map(one).join('').replace(/\\([a-zA-Z]+) (?![a-zA-Z])/g, '\\$1').trim();
  return { latex, lost: [...lost], display: holder.some(({ name }) => name === 'm:oMathPara') };
}
