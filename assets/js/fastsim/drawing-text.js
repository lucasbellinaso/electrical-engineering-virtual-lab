// Text form of the canvas drawings and notes in the `drawings` section of a text model (docs/FAST-SIM-TEXT.md, "Desenhos e notas").
// One object per line, in the style of the netlist and of `layout`:
//   DRW1 = box(fill='#aabbcc', behind=true) at (20, 40)
//   DRW2 = pen(points=[0 0; 3.5 -2; 10 4]) at (0, 0) rot 90 mirror
//   TXT1 = note(text=['Quote: "50%"'; '$\frac{1}{2}$'], size=20) at (140, 200)
// The function name is the drawing kind (pen, highlight, line, arrow, box, circle, image) or `note`. Only parameters that differ from the
// descriptor's default are written. Values: numbers, true/false, quoted text ('...' with '' for a quote, or "..." with ""), `points` as a
// matrix of x y rows, and a note's `text` as one quoted string or a column of lines ['line 1'; 'line 2'] (no escapes: LaTeX stays as written).
// Pure module: no DOM, no registry; the caller validates the component (fromJSON) and reports errors with the offsets returned here.
import { DRAWING_KINDS, DRAWING_NOTE_TYPE, DRAWING_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor } from '../editor/drawing.js?v=1.1.183';

const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*/;
const descriptorOf = (type) => (type === DRAWING_NOTE_TYPE ? canvasNoteDescriptor : canvasDrawingDescriptor);
const fmt = (v) => String(v);
const quote = (s) => `'${String(s).split("'").join("''")}'`;

/** Default parameters of a drawing (`kind` given) or of a note (`kind` = 'note'). */
export function drawingDefaults(kind) {
  const type = kind === 'note' ? DRAWING_NOTE_TYPE : DRAWING_TYPE;
  const params = Object.fromEntries(Object.entries(descriptorOf(type).params).map(([k, p]) => [k, p.default]));
  if (type === DRAWING_TYPE) params.kind = kind;
  return params;
}

function valueText(key, value, type) {
  if (key === 'points' && type === DRAWING_TYPE) {
    let pts = null; try { pts = JSON.parse(value); } catch { /* written as text below */ }
    if (Array.isArray(pts) && pts.length && pts.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) return `[${pts.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join('; ')}]`;
  }
  if (typeof value === 'number') return fmt(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const s = String(value);
  return s.includes('\n') ? `[${s.split('\n').map(quote).join('; ')}]` : quote(s);
}

/** One line (without indentation) for a `drawing` or `note` component of the editor document. */
export function printDrawingLine(c) {
  const type = c.type, kind = type === DRAWING_NOTE_TYPE ? 'note' : c.params?.kind;
  const defaults = drawingDefaults(kind), args = [];
  for (const key of Object.keys(descriptorOf(type).params)) {
    if (key === 'kind' || !(key in (c.params ?? {}))) continue;
    const v = c.params[key];
    if (v === defaults[key]) continue;
    args.push(`${key}=${valueText(key, v, type)}`);
  }
  const pos = c.position ?? { x: 0, y: 0 };
  return `${c.id} = ${kind}(${args.join(', ')}) at (${fmt(pos.x)}, ${fmt(pos.y)})${c.rotation ? ` rot ${fmt(c.rotation)}` : ''}${c.mirror ? ' mirror' : ''}`;
}

/**
 * Reads one drawing line (`text` = the line, from its first character to before the newline; a trailing `% comment` is allowed).
 * Returns {component} (an editor component with every parameter, defaults filled) or {error: {from, to, param?}} with offsets in `text`.
 */
export function parseDrawingLine(text) {
  const s = String(text);
  let i = 0;
  const fail = (from, to = from + 1, param) => ({ error: { from, to: Math.max(to, from + 1), ...(param ? { param } : {}) } });
  const blank = () => { while (s[i] === ' ' || s[i] === '\t') i++; };
  const word = () => { const m = IDENT.exec(s.slice(i)); if (!m) return ''; i += m[0].length; return m[0]; };
  const num = () => { const m = NUM.exec(s.slice(i)); if (!m) return null; i += m[0].length; return Number(m[0]); };
  const str = () => {
    const q = s[i]; if (q !== "'" && q !== '"') return null;
    let j = i + 1, out = '';
    for (;;) {
      if (j >= s.length || s[j] === '\n') return null;
      if (s[j] === q) { if (s[j + 1] === q) { out += q; j += 2; continue; } j++; break; }
      out += s[j++];
    }
    i = j; return out;
  };
  blank();
  const idAt = i, id = word();
  if (!id) return fail(idAt);
  blank(); if (s[i] !== '=') return fail(i); i++; blank();
  const kindAt = i, kind = word();
  if (kind !== 'note' && !DRAWING_KINDS.includes(kind)) return fail(kindAt, i);
  const type = kind === 'note' ? DRAWING_NOTE_TYPE : DRAWING_TYPE, spec = descriptorOf(type).params;
  const params = drawingDefaults(kind);
  blank(); if (s[i] !== '(') return fail(i); i++;
  const seen = new Set();
  for (;;) {
    blank();
    if (s[i] === ')') { i++; break; }
    const keyAt = i, key = word();
    if (!key || key === 'kind' || !(key in spec) || seen.has(key)) return fail(keyAt, i, key || undefined);
    seen.add(key);
    blank(); if (s[i] !== '=') return fail(i, i + 1, key); i++; blank();
    const valAt = i, p = spec[key];
    let value;
    if (s[i] === '[') {
      i++; const rows = [];
      for (;;) {
        blank();
        if (s[i] === ']') { i++; break; }
        if (rows.length) { if (s[i] !== ';') return fail(i, i + 1, key); i++; blank(); }
        if (key === 'points') {
          const x = num(); blank(); if (s[i] === ',') { i++; blank(); }
          const y = num();
          if (x === null || y === null) return fail(valAt, i, key);
          rows.push({ x, y });
        } else {
          const t = str(); if (t === null) return fail(valAt, i + 1, key);
          rows.push(t);
        }
      }
      if (key === 'points' && type === DRAWING_TYPE) value = JSON.stringify(rows);
      else if (p.type === 'string' && rows.every((r) => typeof r === 'string')) value = rows.join('\n');
      else return fail(valAt, i, key);
    } else if (s[i] === "'" || s[i] === '"') {
      value = str();
      if (value === null || p.type === 'number' || p.type === 'boolean') return fail(valAt, i + 1, key);
    } else {
      const w = /^(true|false)\b/.exec(s.slice(i));
      if (w) { i += w[0].length; value = w[1] === 'true'; if (p.type !== 'boolean') return fail(valAt, i, key); }
      else { value = num(); if (value === null || p.type !== 'number') return fail(valAt, Math.max(i, valAt + 1), key); }
    }
    params[key] = value;
    blank();
    if (s[i] === ',') { i++; continue; }
    if (s[i] !== ')') return fail(i);
  }
  blank();
  const atAt = i;
  if (word() !== 'at') return fail(atAt, i);
  blank(); if (s[i] !== '(') return fail(i); i++; blank();
  const x = num(); blank(); if (x === null || s[i] !== ',') return fail(i); i++; blank();
  const y = num(); blank(); if (y === null || s[i] !== ')') return fail(i); i++;
  let rotation = 0, mirror = false;
  for (;;) {
    blank();
    const at = i, w = word();
    if (!w) break;
    if (w === 'rot') { blank(); const r = num(); if (r === null) return fail(at, i); rotation = r; }
    else if (w === 'mirror') mirror = true;
    else return fail(at, i);
  }
  blank();
  if (s[i] === ';') { i++; blank(); }
  if (i < s.length && s[i] !== '%' && s[i] !== '\n' && s[i] !== '\r') return fail(i, s.length);
  return { component: { id, type, domainId: 'fastsim', position: { x, y }, rotation, mirror, params } };
}
