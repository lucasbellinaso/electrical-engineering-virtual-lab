// Varredura estática dos textos pt-BR de `badArgument` no código-fonte do runtime: devolve as chaves ({1}, {2}... no lugar
// das expressões `${...}`) que o catálogo de detalhes (assets/js/script/messages/details.js) precisa cobrir.
// Usado por tests/script-messages.test.mjs e por quem regenerar a tabela. Não executa o código varrido.
import fs from 'node:fs';
import path from 'node:path';

function skipString(s, i) {
  const q = s[i];
  let j = i + 1;
  if (q === '`') {
    while (j < s.length && s[j] !== '`') {
      if (s[j] === '\\') j += 2;
      else if (s[j] === '$' && s[j + 1] === '{') { j = skipBalanced(s, j + 1); }
      else j += 1;
    }
    return j + 1;
  }
  while (j < s.length && s[j] !== q) { if (s[j] === '\\') j += 1; j += 1; }
  return j + 1;
}

// i aponta para '{' ou '(' ou '['; devolve o índice depois do fecho correspondente.
function skipBalanced(s, i) {
  let d = 0;
  let j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === "'" || c === '"' || c === '`') { j = skipString(s, j); continue; }
    if (c === '(' || c === '{' || c === '[') d += 1;
    else if (c === ')' || c === '}' || c === ']') { d -= 1; if (d === 0) return j + 1; }
    j += 1;
  }
  return j;
}

/** Valor de um literal de texto (aspas simples, duplas ou template) com `${...}` virando {1}, {2}...; null se não for literal puro. */
export function literalKey(src) {
  const t = src.trim();
  const q = t[0];
  if (!(q === "'" || q === '"' || q === '`')) return null;
  if (skipString(t, 0) !== t.length) return null;
  const body = t.slice(1, -1);
  let out = '';
  let n = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') {
      const nx = body[i + 1];
      i += 1;
      out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx; // as escapes usadas no código: \\, \', \", \n
      continue;
    }
    if (q === '`' && c === '$' && body[i + 1] === '{') {
      const end = skipBalanced(body, i + 1);
      n += 1;
      out += `{${n}}`;
      i = end - 1;
      continue;
    }
    out += c;
  }
  return out;
}

function splitArgs(s, from) { // s[from-1] é '('; devolve os argumentos de nível superior
  const args = [];
  let start = from;
  let j = from;
  let d = 0;
  while (j < s.length) {
    const c = s[j];
    if (c === "'" || c === '"' || c === '`') { j = skipString(s, j); continue; }
    if (c === '(' || c === '{' || c === '[') d += 1;
    else if (c === ')' || c === '}' || c === ']') {
      if (d === 0) { args.push(s.slice(start, j)); return args; }
      d -= 1;
    } else if (c === ',' && d === 0) { args.push(s.slice(start, j)); start = j + 1; }
    j += 1;
  }
  return args;
}

/** Chaves pt-BR dos detalhes de `bad(nome, 'texto')`, `detail: 'texto'` e valores padrão `why = 'texto'` em um arquivo. */
export function scanDetails(source) {
  const keys = new Set();
  let m;
  const callRe = /\bbad\(/g;
  while ((m = callRe.exec(source))) {
    const args = splitArgs(source, m.index + m[0].length);
    if (args.length >= 2) {
      const k = literalKey(args[1]);
      if (k) keys.add(k);
    }
  }
  const propRe = /\bdetail:\s*/g;
  while ((m = propRe.exec(source))) {
    const rest = source.slice(m.index + m[0].length);
    if (/^['"`]/.test(rest)) { const e = skipString(rest, 0); const k = literalKey(rest.slice(0, e)); if (k) keys.add(k); }
  }
  const whyRe = /\bwhy = /g;
  while ((m = whyRe.exec(source))) {
    const rest = source.slice(m.index + m[0].length);
    if (/^['"`]/.test(rest)) { const e = skipString(rest, 0); const k = literalKey(rest.slice(0, e)); if (k) keys.add(k); }
  }
  const whyCall = /\bmustReal\([^,()]+,\s*'[^']*',\s*('(?:[^'\\]|\\.)*')\)/g;
  while ((m = whyCall.exec(source))) { const k = literalKey(m[1]); if (k) keys.add(k); }
  return keys;
}

export function scanRuntimeDetails(root) {
  const keys = new Set();
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (p.endsWith('.js') && !p.endsWith('errors.js') && !p.endsWith('help-forms.js') && !p.includes('/translate/validate.js')) {
        for (const k of scanDetails(fs.readFileSync(p, 'utf8'))) keys.add(k);
      }
    }
  };
  walk(root);
  return keys;
}
