// Inspector panel of the "Subcircuito SPICE" block (analog-subckt-block.js): a table with one row per pin of the subcircuit, where the
// side of the box (left / right / bottom) of each pin is chosen. The pin names come from the `.subckt` header and are not edited here.
// Used through the inspector's `extraPanel` hook ({h, t, get, set, apply, subscribe}); the table writes the `pins` field as if it were typed.
import {parsePins, pinsText, SUBCKT_SIDES} from '../../assets/js/editor/domains/analog-subckt-block.js?v=1.1.183';

/** extraPanel(comp, api) -> element | null (only for the block). `t(key)`: translations `inspector.subcktPins`, `inspector.subcktSide.l|r|b`, `inspector.subcktPinsHint`. */
export function subcktPinsPanel(comp, {h, t, get, set, apply}) {
  if (comp.type !== 'spice_subckt') return null;
  const parsed = parsePins(String(get('pins') ?? comp.params.pins ?? ''));
  if (!parsed.pins) return null;
  const pins = parsed.pins;
  const rows = pins.map((p, i) => {
    const sel = h('select', {class: 'eev-input', 'data-pin-side': p.name, 'aria-label': `${p.name}: ${t('inspector.subcktPins')}`});
    for (const side of SUBCKT_SIDES) { const o = h('option', {value: side, text: t('inspector.subcktSide.' + side)}); if (side === p.side) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => {
      const next = pins.map((q, j) => ({name: q.name, side: j === i ? sel.value : q.side}));
      if (next.filter((q) => q.side === 'b').length > 1) { sel.value = p.side; return; }   // one bottom pin only
      p.side = sel.value; set('pins', pinsText(next)); apply?.();   // applied at once: the symbol and its pins change on the canvas
    });
    return h('tr', {}, h('th', {scope: 'row', text: p.name}), h('td', {}, sel));
  });
  return h('div', {class: 'eev-field eev-subckt-pins'}, h('p', {class: 'eev-field-hint', text: t('inspector.subcktPinsHint')}), h('table', {class: 'eev-pin-table'}, h('tbody', {}, ...rows)));
}
