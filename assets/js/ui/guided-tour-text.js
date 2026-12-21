// Tutorial guiado: texto dos passos → nós DOM, sem innerHTML.
// Marcas: `$..$` matemática (renderizada por `renderMath`, KaTeX no app), `` `..` `` identificador/código (monoespaçado, nunca traduzido),
// `{ui:chave}` rótulo de controle do aplicativo (resolvido por `tr`, para acompanhar renomeações). `\$` é um cifrão literal.
// Compartilhado: não conhece nenhum aplicativo.

export class TourTextError extends Error {}

/** Divide em tokens {type:'text'|'code'|'math'|'ui', value}. Lança TourTextError para `$` ou crase não fechados e `{ui:` mal formado. */
export function tokenize(text) {
  const s = String(text ?? '');
  const out = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ type: 'text', value: buf }); buf = ''; } };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '$') { buf += '$'; i++; continue; }
    if (c === '$' || c === '`') {
      const j = s.indexOf(c, i + 1);
      if (j < 0) throw new TourTextError(`«${c}» não fechado em: ${s}`);
      const value = s.slice(i + 1, j);
      if (!value.trim()) throw new TourTextError(`«${c}${c}» vazio em: ${s}`);
      flush();
      out.push({ type: c === '$' ? 'math' : 'code', value });
      i = j;
      continue;
    }
    if (c === '{' && s.startsWith('{ui:', i)) {
      const j = s.indexOf('}', i);
      const key = j < 0 ? '' : s.slice(i + 4, j);
      if (!/^[A-Za-z0-9_.-]+$/.test(key)) throw new TourTextError(`{ui:…} mal formado em: ${s}`);
      flush();
      out.push({ type: 'ui', value: key });
      i = j;
      continue;
    }
    buf += c;
  }
  flush();
  return out;
}

/** Chaves `{ui:…}` usadas por um texto (para testar que existem no dicionário do aplicativo). */
export function uiKeys(text) { return tokenize(text).filter((t) => t.type === 'ui').map((t) => t.value); }

/** Trechos protegidos (`$..$` e `` `..` ``) na ordem: devem ser idênticos em todos os idiomas. */
export function protectedSpans(text) { return tokenize(text).filter((t) => t.type === 'math' || t.type === 'code').map((t) => `${t.type}:${t.value}`); }

/**
 * Cria os nós DOM do texto.
 * @param doc         `document` (ou compatível)
 * @param opts.tr     resolve rótulos `{ui:chave}`; sem `tr`, mostra a chave
 * @param opts.renderMath  `(tex, doc) => Node` (KaTeX por DOM, `trust:false`); sem ele, mostra o LaTeX em `code`
 */
export function renderText(text, doc, { tr = (k) => k, renderMath = null } = {}) {
  const frag = doc.createDocumentFragment();
  let tokens;
  try { tokens = tokenize(text); } catch { tokens = [{ type: 'text', value: String(text ?? '') }]; }
  for (const t of tokens) {
    if (t.type === 'text') frag.appendChild(doc.createTextNode(t.value));
    else if (t.type === 'code') { const e = doc.createElement('code'); e.textContent = t.value; frag.appendChild(e); }
    else if (t.type === 'ui') { const e = doc.createElement('strong'); e.className = 'gt-ui'; e.textContent = String(tr(t.value)); frag.appendChild(e); }
    else {
      let node = null;
      if (renderMath) { try { node = renderMath(t.value, doc); } catch { node = null; } }
      if (!node) { node = doc.createElement('code'); node.textContent = t.value; }
      frag.appendChild(node);
    }
  }
  return frag;
}
