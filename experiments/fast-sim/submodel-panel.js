// "Submodels" section of the Model tab of FastSim (docs/FAST-SIM.md section 3): list of the model's submodels with open / rename / delete, creation of an
// empty submodel or from the current selection, and (inside a submodel) the external layout editor: symbol title, size and side / order of every port.
// Pure DOM wiring: the page (app.js) owns the model and the editor and supplies the callbacks. No innerHTML.
import {listSubPorts} from '../../assets/js/fastsim/submodel.js';
import {frameSize, glyphRoom} from '../../assets/js/evlm/symbol-edit.js?v=1.1.183';
import {checkSepProfile, normalizeSepProfile, SEP_PROFILE_ANALYSES, SEP_PROFILE_REPRESENTATIONS} from '../../assets/js/editor/sep-profile.js?v=1.1.183';

const el = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const SIDES = ['l', 'r', 't', 'b'];

/**
 * @param {{host:HTMLElement, tr:Function, getSubs:()=>Record<string,object>, getPath:()=>string[], getContext:()=>object, getDiagram:()=>object,
 *   actions:{sepChanged?:()=>void, create:(key)=>void, fromSelection:(key)=>void, open:(key)=>void, openSelected:()=>void, rename:(from,to)=>void, remove:(key)=>void, toLibrary:(key)=>void, users:(key)=>string[]}}} o
 */
export function createSubmodelPanel({host, tr, getSubs, getPath, getContext, getDiagram, actions, isLocked = () => false, getSymbol = () => null, setExternal = () => {}}) {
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
  let extSig = '', sepStatus = null;
  /** Perfil SEP declarado (docs/SEP-REGION-CANVAS.md, "Perfil SEP declarado"): análises e representações de região em que o componente pode ser usado; a declaração é conferida contra as peças do diagrama. */
  function renderSep(c, locked) {
    const box = el('fieldset', {class: 'fs-sep-profile', 'data-sep-profile': ''}), legend = el('legend', {}, tr('sub.sep.title'));
    box.append(legend, el('p', {class: 'ce-hint'}, tr('sub.sep.hint')));
    const cur = normalizeSepProfile(c.sep) ?? {analyses: [], representations: []};
    const group = (kind, all) => {
      const row = el('div', {class: 'fs-sep-group', role: 'group', 'aria-label': tr('sub.sep.' + kind)});
      row.append(el('span', {class: 'ce-hint'}, tr('sub.sep.' + kind)));
      for (const v of all) {
        const id = `fs-sep-${kind}-${v}`, lab = el('label', {for: id, class: 'fs-sep-opt'}), cb = el('input', {type: 'checkbox', id, 'data-sep-kind': kind, value: v});
        cb.checked = cur[kind].includes(v); cb.disabled = locked;
        cb.addEventListener('change', () => {
          const next = {analyses: [...box.querySelectorAll('[data-sep-kind=analyses]:checked')].map((x) => x.value), representations: [...box.querySelectorAll('[data-sep-kind=representations]:checked')].map((x) => x.value)};
          if (next.analyses.length || next.representations.length) c.sep = next; else delete c.sep;
          updateSepStatus(); actions.sepChanged?.();
        });
        lab.append(cb, document.createTextNode(' ' + tr('opt.sep_region.' + v))); row.append(lab);
      }
      return row;
    };
    sepStatus = el('p', {class: 'fs-sep-status', role: 'status', 'data-sep-status': ''});
    box.append(group('analyses', SEP_PROFILE_ANALYSES), group('representations', SEP_PROFILE_REPRESENTATIONS), sepStatus);
    ext.append(box); updateSepStatus();
  }
  function updateSepStatus() {
    if (!sepStatus || !sepStatus.isConnected) return;
    const c = getContext(), r = checkSepProfile({diagram: getDiagram(), sep: c.sep}, getSubs());
    let text, state;
    if (r.ok) { text = tr('sub.sep.ok'); state = 'ok'; }
    else if (r.issues[0]?.code === 'sep-profile-none') { text = tr('sub.sep.none'); state = 'none'; }
    else if (r.issues[0]?.code === 'sep-profile-empty') { text = tr('sub.sep.empty'); state = 'error'; }
    else if (r.issues[0]?.code === 'sep-profile-topology') { const first = r.issues[0]; text = tr('sub.sep.topology', {analysis: tr('opt.sep_region.' + first.analysis), reason: tr('sub.sep.topo.' + first.reason)}); state = 'error'; }
    else {
      const first = r.issues[0], names = [...new Set(r.issues.map((i) => i.type).filter(Boolean))].join(', ');
      text = tr('sub.sep.fail', {piece: first.type ?? '', analysis: first.analysis ? tr('opt.sep_region.' + first.analysis) : '', names}); state = 'error';
    }
    sepStatus.textContent = text; sepStatus.dataset.state = state;
  }
  /**
   * External layout (only inside a submodel): title and size of the symbol and, per port component of the internal diagram, side and order. In the symbol
   * view it shows and changes what the Canvas holds (`getSymbol`), so its changes are undone there; in the circuit it changes the submodel itself.
   */
  function renderExternal(force = false) {
    const path = getPath();
    if (!path.length) { ext.replaceChildren(); ext.hidden = true; extSig = ''; return; }
    ext.hidden = false;
    const c = getContext(), {ports} = listSubPorts({diagram: getDiagram()}), locked = isLocked(), drawn = getSymbol();
    const signature = () => { const now = getSymbol(); return `${locked}|` + path.join('/') + '|' + ports.map((p) => `${p.name}:${p.dir}`).join(',') + (now ? JSON.stringify([now.ports, now.label, now.width, now.height]) : ''); };
    if (!force && signature() === extSig) return;
    extSig = signature();
    if (!drawn) c.external = {ports: [...(c.external?.ports ?? [])], symbol: {...(c.external?.symbol ?? {})}};
    const list = structuredClone(drawn ? drawn.ports : c.external.ports), look = {...(drawn ?? c.external.symbol)};
    /** `patch`: {ports} or a field of the symbol (undefined = automatic). */
    const change = (raw) => {
      const patch = raw.ports ? raw : glyphRoom(raw, c.external?.symbol?.drawings ?? []);   // a size never leaves a glyph's corner outside the frame
      for (const k of ['width', 'height']) if (k in patch && patch[k] !== raw[k]) { const i = ext.querySelector('#fs-ext-' + k); if (i) i.value = patch[k] ?? ''; }
      if (!drawn) { if (patch.ports) c.external.ports = patch.ports; else { c.external.symbol = {...c.external.symbol, ...patch}; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete c.external.symbol[k]; } }
      setExternal(patch); extSig = signature();   // what was just typed is not drawn again under the cursor
    };
    ext.replaceChildren();
    ext.append(el('h4', {}, tr('sub.external')), el('p', {class: 'ce-hint'}, tr('sub.externalHint')));
    const lf = el('div', {class: 'fs-field'}), ll = el('label', {for: 'fs-ext-label'}, tr('sub.symbolLabel')), li = el('input', {id: 'fs-ext-label', type: 'text', autocomplete: 'off'});
    li.value = look.label ?? ''; li.readOnly = locked;
    li.addEventListener(drawn ? 'change' : 'input', () => change({label: li.value}));   // in the symbol view, one step to undo and not one per key
    lf.append(ll, li); ext.append(lf);
    for (const k of ['width', 'height']) {
      const f = el('div', {class: 'fs-field'}), input = el('input', {id: 'fs-ext-' + k, type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: tr('sub.sizeAuto')});
      input.value = look[k] ?? ''; input.readOnly = locked;
      input.addEventListener('change', () => { const v = frameSize(input.value.trim()); input.value = v ?? ''; change({[k]: v ?? undefined}); });
      f.append(el('label', {for: 'fs-ext-' + k}, tr('sub.symbol.' + k)), input); ext.append(f);
    }
    renderSep(c, locked);
    if (!ports.length) { ext.append(el('p', {class: 'ce-hint'}, tr('sub.noPorts'))); return; }
    const table = el('table', {class: 'fs-table fs-exttable'}), head = el('thead'), hr = el('tr');
    for (const k of ['sub.extPort', 'sub.extSide', 'sub.extOrder']) hr.append(el('th', {scope: 'col'}, tr(k)));
    head.append(hr); table.append(head);
    const body = el('tbody');
    const entry = (name) => { let e = list.find((p) => p.id === name); if (!e) { e = {id: name}; list.push(e); } return e; };
    const save = () => change({ports: structuredClone(list)});
    ports.forEach((p, i) => {
      const e = list.find((x) => x.id === p.name), row = el('tr', {'data-port': p.name});
      const side = el('select', {'aria-label': `${tr('sub.extSide')} ${p.name}`, 'data-col': 'side'});
      const dflt = p.dir === 'in' ? 'l' : p.dir === 'out' ? 'r' : 'l';
      for (const s of SIDES) side.append(el('option', {value: s}, tr('sub.side.' + s)));
      side.value = SIDES.includes(e?.side) ? e.side : dflt;
      side.addEventListener('change', () => { entry(p.name).side = side.value; save(); });
      const order = el('input', {type: 'text', inputmode: 'numeric', 'aria-label': `${tr('sub.extOrder')} ${p.name}`, 'data-col': 'order'});
      order.value = String(Number.isFinite(e?.order) ? e.order : i);
      order.addEventListener('input', () => { const v = Number(order.value); if (order.value.trim() !== '' && Number.isFinite(v)) { const en = entry(p.name); en.order = v; en.side ??= side.value; save(); } });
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
  const refresh = () => { renderList(); renderExternal(); updateSepStatus(); };
  refreshLabels();
  return {refresh, refreshLabels, error, renderExternal, setName: (v) => { nameInput.value = v; }, get name() { return key(); }};
}
