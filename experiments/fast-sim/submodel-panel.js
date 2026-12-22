// "Submodels" section of the Model tab of FastSim (docs/FAST-SIM.md section 3): list of the model's submodels with open / rename / delete, creation of an
// empty submodel or from the current selection, and (inside a submodel) the external layout editor: symbol title and side / order of every port.
// Pure DOM wiring: the page (app.js) owns the model and the editor and supplies the callbacks. No innerHTML.
import {listSubPorts} from '../../assets/js/fastsim/submodel.js';

const el = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const SIDES = ['l', 'r', 't', 'b'];

/**
 * @param {{host:HTMLElement, tr:Function, getSubs:()=>Record<string,object>, getPath:()=>string[], getContext:()=>object, getDiagram:()=>object,
 *   actions:{create:(key)=>void, fromSelection:(key)=>void, open:(key)=>void, openSelected:()=>void, rename:(from,to)=>void, remove:(key)=>void, toLibrary:(key)=>void, users:(key)=>string[]}}} o
 */
export function createSubmodelPanel({host, tr, getSubs, getPath, getContext, getDiagram, actions, isLocked = () => false}) {
  const wrap = el('section', {class: 'fs-sec fs-subs', 'aria-labelledby': 'fs-sec-subs'});
  const h = el('h3', {id: 'fs-sec-subs'}), hint = el('p', {class: 'ce-hint'});
  const nameRow = el('div', {class: 'fs-field'}), nameLabel = el('label', {for: 'fs-sub-name'});
  const nameInput = el('input', {id: 'fs-sub-name', type: 'text', autocomplete: 'off', spellcheck: 'false'});
  nameRow.append(nameLabel, nameInput);
  const bar = el('div', {class: 'fs-subbar'});
  const mkBtn = (id, fn) => { const b = el('button', {type: 'button', class: 'ce-btn', id}); b.addEventListener('click', fn); bar.append(b); return b; };
  const key = () => nameInput.value.trim();
  const bNew = mkBtn('fs-sub-new', () => actions.create(key()));
  const bSel = mkBtn('fs-sub-from-sel', () => actions.fromSelection(key()));
  const bOpenSel = mkBtn('fs-sub-open-sel', () => actions.openSelected());
  const list = el('ul', {class: 'fs-sublist'});
  const msg = el('p', {class: 'fs-err', role: 'alert', hidden: true});
  const ext = el('div', {class: 'fs-ext'});
  wrap.append(h, hint, nameRow, bar, msg, list, ext);
  host.prepend(wrap);

  const error = (text) => { msg.textContent = text ?? ''; msg.hidden = !text; };
  function renderList() {
    const locked = isLocked();
    for (const x of [nameRow, bNew, bSel]) x.hidden = locked;
    list.replaceChildren();
    const subs = Object.keys(getSubs());
    if (!subs.length) { list.append(el('li', {class: 'fs-none'}, tr('sub.none'))); return; }
    for (const k of subs) {
      const li = el('li', {'data-key': k}), users = actions.users(k);
      li.append(el('span', {class: 'fs-subkey'}, k), el('span', {class: 'ce-hint'}, users.length ? tr('sub.usedBy', {users: users.map((u) => u || tr('sub.rootModel')).join(', ')}) : tr('sub.unused')));
      const open = el('button', {type: 'button', class: 'ce-btn', 'data-act': 'open', 'aria-label': tr('sub.openNamed', {name: k})}, tr('sub.open'));
      open.addEventListener('click', () => actions.open(k));
      const ren = el('button', {type: 'button', class: 'ce-btn', 'data-act': 'rename', 'aria-label': tr('sub.renameNamed', {name: k}), title: tr('sub.renameTip')}, tr('sub.rename'));
      ren.addEventListener('click', () => actions.rename(k, key()));
      const del = el('button', {type: 'button', class: 'ce-btn', 'data-act': 'delete', 'aria-label': tr('sub.deleteNamed', {name: k})}, tr('sub.delete'));
      del.addEventListener('click', () => actions.remove(k));
      const lib = el('button', {type: 'button', class: 'ce-btn', 'data-act': 'library', 'aria-label': tr('lib.addNamed', {name: k})}, tr('lib.addTo'));
      lib.addEventListener('click', () => actions.toLibrary(k));
      ren.hidden = del.hidden = locked;
      li.append(open, ren, lib, del);
      list.append(li);
    }
  }
  let extSig = '';
  /** External layout (only inside a submodel): symbol label and, per port component of the internal diagram, side and order. */
  function renderExternal(force = false) {
    const path = getPath();
    if (!path.length) { ext.replaceChildren(); ext.hidden = true; extSig = ''; return; }
    ext.hidden = false;
    const c = getContext(), {ports} = listSubPorts({diagram: getDiagram()});
    const locked = isLocked(), sig = `${locked}|` + path.join('/') + '|' + ports.map((p) => `${p.name}:${p.dir}`).join(',');
    if (!force && sig === extSig) return;
    extSig = sig;
    c.external = {ports: [...(c.external?.ports ?? [])], symbol: {...(c.external?.symbol ?? {})}};
    ext.replaceChildren();
    ext.append(el('h4', {}, tr('sub.external')), el('p', {class: 'ce-hint'}, tr('sub.externalHint')));
    const lf = el('div', {class: 'fs-field'}), ll = el('label', {for: 'fs-ext-label'}, tr('sub.symbolLabel')), li = el('input', {id: 'fs-ext-label', type: 'text', autocomplete: 'off'});
    li.value = c.external.symbol.label ?? ''; li.readOnly = locked;
    li.addEventListener('input', () => { c.external.symbol = {...c.external.symbol, label: li.value}; });
    lf.append(ll, li); ext.append(lf);
    if (!ports.length) { ext.append(el('p', {class: 'ce-hint'}, tr('sub.noPorts'))); return; }
    const table = el('table', {class: 'fs-table fs-exttable'}), head = el('thead'), hr = el('tr');
    for (const k of ['sub.extPort', 'sub.extSide', 'sub.extOrder']) hr.append(el('th', {scope: 'col'}, tr(k)));
    head.append(hr); table.append(head);
    const body = el('tbody');
    const entry = (name) => { let e = c.external.ports.find((p) => p.id === name); if (!e) { e = {id: name}; c.external.ports.push(e); } return e; };
    ports.forEach((p, i) => {
      const e = c.external.ports.find((x) => x.id === p.name), row = el('tr', {'data-port': p.name});
      const side = el('select', {'aria-label': `${tr('sub.extSide')} ${p.name}`, 'data-col': 'side'});
      const dflt = p.dir === 'in' ? 'l' : p.dir === 'out' ? 'r' : 'l';
      for (const s of SIDES) side.append(el('option', {value: s}, tr('sub.side.' + s)));
      side.value = SIDES.includes(e?.side) ? e.side : dflt;
      side.addEventListener('change', () => { entry(p.name).side = side.value; });
      const order = el('input', {type: 'text', inputmode: 'numeric', 'aria-label': `${tr('sub.extOrder')} ${p.name}`, 'data-col': 'order'});
      order.value = String(Number.isFinite(e?.order) ? e.order : i);
      order.addEventListener('input', () => { const v = Number(order.value); if (order.value.trim() !== '' && Number.isFinite(v)) { const en = entry(p.name); en.order = v; en.side ??= side.value; } });
      side.disabled = order.disabled = locked;
      const tdName = el('td', {}, `${p.name} (${p.dir})`), tdSide = el('td'), tdOrder = el('td');
      tdSide.append(side); tdOrder.append(order); row.append(tdName, tdSide, tdOrder); body.append(row);
    });
    table.append(body); ext.append(table);
  }
  function refreshLabels() {
    h.textContent = tr('sub.title'); hint.textContent = tr('sub.hint'); nameLabel.textContent = tr('sub.nameLabel');
    bNew.textContent = tr('sub.create'); bSel.textContent = tr('sub.fromSel'); bOpenSel.textContent = tr('sub.openSelected');
    renderList(); renderExternal(true);
  }
  const refresh = () => { renderList(); renderExternal(); };
  refreshLabels();
  return {refresh, refreshLabels, error, renderExternal, setName: (v) => { nameInput.value = v; }, get name() { return key(); }};
}
