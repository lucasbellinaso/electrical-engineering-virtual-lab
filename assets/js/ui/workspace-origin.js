// Shared pieces of "Show origin" in the Workspace menu (EEVL Spice and Fast Sim; the Highlight of Simulink): where a variable of the Workspace came from.
// Pure functions, no DOM. An origin is {kind:'script', role, from, to} (a definition in a script text), {kind:'component', id}, {kind:'net', netId}
// or {kind:'model', section, name} (a constant / parameter of the Fast Sim model); the apps resolve it into a selection or an editor position.

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Position of the first statement that defines `name` in a script text: `name = ...`, `name(i) = ...`, `[a, name] = ...` (not `==`),
 * lines of comments (`%`, `#`) skipped. Returns {from, to} (offsets of the identifier, `to` exclusive) or null.
 */
export function findDefinition(text, name) {
  const src = String(text ?? ''), id = escapeRe(name);
  if (!/^[A-Za-z_]\w*$/.test(String(name))) return null;
  const single = new RegExp(`^(\\s*)(${id})\\s*(?:\\([^=\\n]*\\)\\s*)?=(?!=)`);
  const multi = new RegExp(`^\\s*\\[([^\\]\\n]*)\\]\\s*=(?!=)`);
  let offset = 0;
  for (const line of src.split('\n')) {
    const start = offset; offset += line.length + 1;
    if (/^\s*[%#]/.test(line)) continue;
    const m = single.exec(line);
    if (m) return {from: start + m[1].length, to: start + m[1].length + name.length};
    const mm = multi.exec(line);
    if (mm) {
      const base = line.indexOf('[') + 1, re = new RegExp(`(^|[\\s,])(${id})(?=[\\s,]|$)`), k = re.exec(mm[1]);
      if (k) return {from: start + base + k.index + k[1].length, to: start + base + k.index + k[1].length + name.length};
    }
  }
  return null;
}

/** Origin of a variable defined in the script `role` ('init' | 'post'): {kind:'script', role, from, to} or null. */
export function scriptOrigin(role, text, name) {
  const r = findDefinition(text, name);
  return r ? {kind: 'script', role, ...r} : null;
}

/**
 * New view box that shows `bbox` ({x, y, w, h}) when it does not fit the current one (`vb`), keeping the zoom and centring the box;
 * null when it is already visible. A box larger than the view is centred as well.
 */
export function viewBoxToShow(vb, bbox, margin = 20) {
  if (!vb || !bbox) return null;
  const inside = bbox.x >= vb.x + margin && bbox.y >= vb.y + margin && bbox.x + bbox.w <= vb.x + vb.w - margin && bbox.y + bbox.h <= vb.y + vb.h - margin;
  if (inside) return null;
  return {...vb, x: bbox.x + bbox.w / 2 - vb.w / 2, y: bbox.y + bbox.h / 2 - vb.h / 2};
}

/** Union of the boxes of the components `ids` in a view scene ({components:[{id, bbox}]}); null when none is there. */
export function sceneBox(scene, ids) {
  const boxes = (scene?.components ?? []).filter((c) => ids.includes(c.id)).map((c) => c.bbox);
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}
