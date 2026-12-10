// SVG nodes of a shared meter drawing (editor/meter-symbols.js) for the symbol renderers of EEVL Spice and Fast Sim.
// No innerHTML: nodes are created with createElementNS and text goes through textContent. Strokes take the component colour
// (stroke: currentColor from the editor CSS); filled marks (polarity dot, connection points, signal pin) use fill currentColor.
// Every text is drawn upright at its turned anchor point, aligned by labelAnchor (editor/upright-text.js).
import {uprightTransform, labelAnchor} from '../upright-text.js?v=1.1.183';
import {textAnchorAt} from '../meter-symbols.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const TAGS = new Set(['path', 'circle', 'rect', 'ellipse', 'polygon', 'line']);
const mk = (doc, tag, attrs) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== undefined) n.setAttribute(k, String(v)); return n; };

/**
 * Appends the strokes and texts of `geo` ({strokes, texts}) to `g`, in the local frame of `component` (rotation / mirror are applied by
 * the view on the outer group). Returns `g`. Texts carry data-role (letter, name, plus, minus) and strokes data-role (polarity, point,
 * signal-pin, body) for tests and styling.
 */
export function appendMeterDrawing(g, component, geo, doc = document) {
  for (const s of geo.strokes) {
    if (!TAGS.has(s.tag)) throw new TypeError('Unsupported meter element: ' + s.tag);
    const n = mk(doc, s.tag, s.attrs);
    if (s.role) n.setAttribute('data-role', s.role);
    g.appendChild(n);
  }
  for (const t of geo.texts) {
    if (!t.text) continue;
    const {anchor, baseline} = labelAnchor(component, t.prefer), at = textAnchorAt(t, component.rotation ?? 0, !!component.mirror);
    const n = mk(doc, 'text', {x: 0, y: 0, 'text-anchor': anchor, 'dominant-baseline': baseline, 'font-size': t.size, 'font-weight': t.weight ?? 600,
      ...(t.italic ? {'font-style': 'italic'} : {}), fill: 'currentColor', stroke: 'none', transform: uprightTransform(component, at.x, at.y), 'data-role': t.role});
    if (t.lead) {   // upright prefix (the gain of a controlled source, 5·10 with the superscript 3), then one space
      const lead = mk(doc, 'tspan', {'font-style': 'normal', 'data-role': 'lead'});
      lead.textContent = t.lead + (t.leadExp ? '' : ' ');
      n.appendChild(lead);
      if (t.leadExp) {
        const sup = mk(doc, 'tspan', {'font-style': 'normal', 'font-size': Math.round(t.size * 0.75 * 10) / 10, 'baseline-shift': 'super', 'data-role': 'lead-exp'});
        sup.textContent = t.leadExp;
        n.appendChild(sup);
        n.appendChild(doc.createTextNode(' '));   // the shift ends with its tspan: the space and the signal are on the baseline
      }
    }
    n.appendChild(doc.createTextNode(t.text));
    if (t.sub) {
      const sub = mk(doc, 'tspan', {'font-size': Math.round(t.size * 0.75 * 10) / 10, 'baseline-shift': 'sub'});
      sub.textContent = t.sub;
      n.appendChild(sub);
    }
    g.appendChild(n);
  }
  return g;
}
