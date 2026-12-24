// Painel "Bases e zonas" da Região SEP ativa (Etapa B3): fases, barra inicial, bases manuais, decisões de zona e a tabela de zonas com Vb, Zb e Ib.
// Só monta DOM e chama `ctx.setParam(nome, valor)`; o cálculo é de `region-bases-model.js` e cada edição é uma operação desfazível do documento.
// Nada depende só de cor: severidade e origem vêm em texto.
import {formatPinValue, BASE_PHASES} from '../regions.js?v=1.1.183';

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === false || v === null || v === undefined) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : String(v)); }
  n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return n;
};

/**
 * `ctx`: `{region, report, tr, setParam(name, value)}`. `region`: região normalizada; `report`: `basesReport(...)`. Reconstrói `container` por inteiro.
 * O valor da tensão é escrito na unidade de tensão da região (V ou kV); o documento guarda sempre volts.
 */
export function renderBasesPanel(container, ctx) {
  const {region, report, tr, setParam, busOf = () => null, busbars = []} = ctx;
  container.replaceChildren();
  if (!region) { container.append(h('p', {class: 'ce-hint', text: tr('bases.noregion')})); return; }
  const k = region.units?.voltage === 'V' ? 1 : 1e3, unit = k === 1 ? 'V' : 'kV';
  const base = region.base ?? {phases: 'three', anchor: '', points: [], decisions: []};
  const id = (s) => `${container.id || 'bases'}-${region.id}-${s}`;
  const select = (name, value, options, on, label) => {
    const s = h('select', {id: id(name), 'aria-label': label});
    for (const [v, t] of options) { const o = h('option', {value: v, text: t}); if (v === value) o.selected = true; s.append(o); }
    s.addEventListener('change', () => on(s.value));
    return s;
  };
  const number = (value, on, label) => {
    const i = h('input', {type: 'number', step: 'any', min: '0', value: value === null || value === undefined ? '' : Number(value / k), 'aria-label': label});
    i.addEventListener('change', () => { const v = Number(i.value); if (Number.isFinite(v) && v >= 0) on(v * k); else i.value = value === null ? '' : Number(value / k); });
    return i;
  };
  const row = (label, control) => h('label', {class: 'fs-bases-row'}, h('span', {text: label}), control);

  container.append(h('h3', {class: 'fs-bases-title', text: tr('bases.title').replace('{id}', region.id)}));
  container.append(row(tr('bases.phases'), select('phases', base.phases, BASE_PHASES.map((p) => [p, tr('bases.phases.' + p)]), (v) => setParam('phases', v), tr('bases.phases'))));
  container.append(row(`${tr('bases.vbase')} (${unit})`, number(region.Vbase ?? 0, (v) => setParam('V_base', v), tr('bases.vbase'))));
  const pinOptions = (current) => {
    const list = [...new Set([...(report?.choices ?? []), ...(current ? [current] : [])])].sort();
    return list.map((p) => [p, busOf(p) ? `${busOf(p)} · ${p}` : p]);   // a barra desenhada aparece pelo nome (BB1 · EQ1.a); o valor guardado continua sendo o pino
  };
  container.append(row(tr('bases.anchor'), select('anchor', base.anchor, [['', tr('bases.anchor.none')], ...pinOptions(base.anchor)], (v) => setParam('anchor', v), tr('bases.anchor'))));
  // a tensão-base inicial só vale na barra inicial: sem ela o campo não calcula nada, e isso precisa estar escrito
  if (!base.anchor && region.Vbase) container.append(h('p', {class: 'ce-hint', role: 'status', 'data-hint': 'vbase-no-anchor', text: tr('bases.vbase.noanchor')}));

  // barras desenhadas que não viraram opção (nada ligado a elas ou fora desta região): dizer, em vez de a barra simplesmente não aparecer
  const listed = new Set((report?.choices ?? []).map(busOf)), missing = busbars.filter((b) => !listed.has(b));
  if (missing.length) container.append(h('p', {class: 'ce-hint', role: 'status', 'data-hint': 'busbars-missing', text: tr('bases.busbars.missing').replace('{ids}', missing.join(', ')).replace('{id}', region.id)}));

  // listas editáveis: bases manuais e decisões de zona (pino + tensão de linha)
  const editor = (field, title, hint) => {
    const items = field === 'bases' ? base.points : base.decisions;
    const save = (next) => setParam(field, JSON.stringify(next.map(formatPinValue)));
    const box = h('fieldset', {class: 'fs-bases-list'}, h('legend', {text: title}), h('p', {class: 'ce-hint', text: hint}));
    items.forEach((it, i) => {
      const pin = select(`${field}-${i}`, it.pin, pinOptions(it.pin), (v) => save(items.map((x, j) => (j === i ? {...x, pin: v} : x))), tr('bases.pin'));
      const val = number(it.Vb, (v) => save(items.map((x, j) => (j === i ? {...x, Vb: v} : x))), `${tr('bases.value')} (${unit})`);
      const del = h('button', {type: 'button', class: 'ce-btn fs-mini', text: tr('bases.remove'), 'aria-label': `${tr('bases.remove')} ${it.pin}`});
      del.addEventListener('click', () => save(items.filter((_, j) => j !== i)));
      box.append(h('div', {class: 'fs-bases-item'}, pin, val, h('span', {text: unit}), del));
    });
    const add = h('button', {type: 'button', class: 'ce-btn fs-mini', text: tr('bases.add'), disabled: !(report?.choices?.length)});
    add.addEventListener('click', () => {
      const used = new Set(items.map((x) => x.pin)), pin = (report.choices.find((p) => !used.has(p)) ?? report.choices[0]), seed = report.pins?.get(pin)?.Vb ?? region.Vbase ?? 1e3;
      save([...items.filter((x) => x.pin !== pin), {pin, Vb: seed}]);
    });
    box.append(add);
    return box;
  };
  container.append(editor('bases', tr('bases.manual'), tr('bases.manual.hint')), editor('base_decisions', tr('bases.decisions'), tr('bases.decisions.hint')));

  // zonas
  if (!report?.declared) { container.append(h('p', {class: 'ce-hint', role: 'status', text: tr('bases.none')})); return; }
  const head = h('tr', {}, ...['zone', 'buses', 'vb', 'zb', 'ib', 'source'].map((c) => h('th', {scope: 'col', text: tr('bases.col.' + c)})));
  const body = report.zones.map((z) => h('tr', {'data-zone': z.id},
    h('th', {scope: 'row', text: z.id}), h('td', {text: z.buses.join(', ')}), h('td', {text: z.text.Vb}), h('td', {text: z.text.Zb}), h('td', {text: z.text.Ib}),
    h('td', {text: z.status === 'resolved' ? tr('bases.source.' + z.source) : tr('bases.status.unresolved')})));
  container.append(h('h4', {text: tr('bases.zones')}), h('table', {class: 'fs-bases-zones'}, h('thead', {}, head), h('tbody', {}, ...body)));
  if (report.messages.length) {
    container.append(h('ul', {class: 'fs-bases-messages', role: 'status'}, ...report.messages.map((m) => h('li', {'data-severity': m.severity},
      h('strong', {text: tr(m.severity === 'error' ? 'bases.error' : 'bases.warning') + ': '}), m.text))));
  }
  renderConversions(container, ctx, id);
}


/** Seção "Conversões para pu" (B4): registros de origem, estado de cada um e o formulário que aplica o parâmetro em SI e guarda a origem numa só operação. */
function renderConversions(container, ctx, id) {
  const {conversions, tr, actions} = ctx;
  if (!conversions || !actions) return;
  const box = h('fieldset', {class: 'fs-bases-list fs-conv'}, h('legend', {text: tr('conv.title')}), h('p', {class: 'ce-hint', text: tr('conv.hint')}));
  if (conversions.rows.length) {
    const head = h('tr', {}, ...['ref', 'origin', 'current', 'state', 'actions'].map((c) => h('th', {scope: 'col', text: tr('conv.col.' + c)})));
    const body = conversions.rows.map((r) => {
      const btn = (key, on, enabled = true) => { const b = h('button', {type: 'button', class: 'ce-btn fs-mini', text: tr('conv.' + key), disabled: !enabled, 'aria-label': `${tr('conv.' + key)} ${r.ref}`}); b.addEventListener('click', on); return b; };
      return h('tr', {'data-ref': r.ref, 'data-status': r.status},
        h('th', {scope: 'row', text: r.ref}), h('td', {text: r.origin}), h('td', {text: r.current === null ? '—' : String(r.current)}),
        h('td', {text: tr('conv.state.' + r.status) + (r.messages.length ? ` — ${r.messages.join(' ')}` : '')}),
        h('td', {}, btn('rebase', () => actions.rebase(r.index, 'physical'), r.status === 'base-changed'), btn('reinterpret', () => actions.rebase(r.index, 'reinterpret'), r.status === 'base-changed'), btn('remove', () => actions.remove(r.index))));
    });
    box.append(h('table', {class: 'fs-bases-zones fs-conv-table'}, h('thead', {}, head), h('tbody', {}, ...body)));
  } else box.append(h('p', {class: 'ce-hint', role: 'status', text: tr('conv.none')}));
  const usable = conversions.candidates.filter((c) => c.Vb !== null && c.Sb !== null);
  if (!conversions.candidates.length) { container.append(box); return; }
  const sel = h('select', {id: id('conv-target'), 'aria-label': tr('conv.target')});
  for (const c of conversions.candidates) sel.append(h('option', {value: c.id, text: `${c.id}.${c.param}`, disabled: c.Vb === null || c.Sb === null}));
  const value = h('input', {id: id('conv-value'), type: 'number', step: 'any', min: '0', 'aria-label': tr('conv.value')});
  const unit = h('select', {id: id('conv-unit'), 'aria-label': tr('conv.unit')}, h('option', {value: 'pu', text: 'pu'}), h('option', {value: '%', text: '%'}));
  const go = h('button', {type: 'button', class: 'ce-btn fs-mini', id: id('conv-apply'), text: tr('conv.apply'), disabled: !usable.length});
  go.addEventListener('click', () => { const v = Number(value.value); if (Number.isFinite(v) && v > 0) actions.register(sel.value, v, unit.value); else value.focus(); });
  box.append(h('div', {class: 'fs-bases-item'}, sel, value, unit, go));
  if (!usable.length) box.append(h('p', {class: 'ce-hint', text: tr('conv.nobase')}));
  container.append(box);
}
