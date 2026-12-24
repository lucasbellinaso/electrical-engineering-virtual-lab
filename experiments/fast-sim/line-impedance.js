// Impedância da linha: o fio agrupado (ABC, ou as fases de um ramal) de uma Região SEP configurado como R + jX. Sem valor o fio é o conector comum (ligação ideal). Com valor, o trecho recebe em série o componente `line` no
// modelo `impedance` (insertSeries, editor/commands.js), que a simulação temporal, o fluxo de potência e o texto EVLM já tratam; a janela só pede os números. Só o trecho clicado muda: numa
// derivação cada ramo é um fio próprio.
import {parseEngineeringQuantity} from '../../assets/js/engineering-notation.js?v=1.1.183';
import {EditorError} from '../../assets/js/editor/document.js?v=1.1.183';
import {parseBundleDomain} from '../../assets/js/editor/conductors.js?v=1.1.183';
import {PHASE_SETS} from '../../assets/js/editor/phase-sets.js?v=1.1.183';
import {groupsOf} from '../../assets/js/editor/port-profile.js?v=1.1.183';
import {lineMatrices} from '../../assets/js/editor/line-parameters.js?v=1.1.183';
import {resolveDropTarget} from '../../assets/js/editor/regions.js?v=1.1.183';
import {createRegionTools} from '../../assets/js/editor/view/region-interaction.js?v=1.1.183';

export const IMPEDANCE_FIELDS = Object.freeze(['R1t', 'X1t', 'R0t', 'X0t']);
const PINS = Object.freeze(['P', 'Q']);
const NUMBER = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/**
 * Textos digitados -> parâmetros do componente: `{ok:true, params, empty}` (`empty`: tudo vazio ou zero, o fio fica como está) ou `{ok:false, field?, key}`. `unit`: 'Ω', 'pu' ou '%'. Em Ω vale também a notação
 * de engenharia e uma expressão com variáveis do modelo; em pu e %, só número. Vírgula decimal é aceita. As regras entre sequências são as de lineMatrices.
 */
export function readImpedance(raw, unit = 'Ω') {
  const params = {}, numeric = {};
  for (const k of IMPEDANCE_FIELDS) {
    const text = String(raw[k] ?? '').trim();
    if (!text) { params[k] = ''; numeric[k] = ''; continue; }
    const plain = /^\d*,\d+$/.test(text) ? text.replace(',', '.') : text;
    let v = NUMBER.test(plain) ? Number(plain) : NaN;
    if (unit === 'Ω') {
      if (!Number.isFinite(v)) { try { v = parseEngineeringQuantity(plain, 'Ω'); } catch { v = NaN; } }
      if (Number.isFinite(v) ? v < 0 : !/[A-Za-z_]/.test(plain) || /(pu|%)$/i.test(plain)) return {ok: false, field: k, key: 'limp.badValue'};
      params[k] = Number.isFinite(v) ? String(v) : plain; numeric[k] = Number.isFinite(v) ? v : null;
    } else {
      if (!Number.isFinite(v)) return {ok: false, field: k, key: 'limp.badValue'};
      params[k] = v === 0 ? '0' : `${plain}${unit}`; numeric[k] = v;
    }
  }
  if (Object.values(numeric).includes(null)) return {ok: true, params, empty: false};   // expressão: conferida ao simular
  try { lineMatrices({model: 'impedance', ...numeric}); } catch { return {ok: false, key: 'limp.badSequence'}; }
  return {ok: true, params, empty: Object.values(numeric).every((v) => v === '' || v === 0)};
}

/** O componente é a impedância posta num fio agrupado? */
const isImpedance = (c) => c?.type === 'line' && c.params?.lineModel === 'impedance' && c.params?.view === 'uni';

/** Ponto no meio do comprimento da polilinha. */
function middle(pts) {
  const len = pts.slice(1).map((b, i) => Math.abs(b.x - pts[i].x) + Math.abs(b.y - pts[i].y));
  let rest = len.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < len.length; i++) { if (rest <= len[i] && len[i] > 0) { const f = rest / len[i]; return {x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f}; } rest -= len[i]; }
  return pts[0];
}

/**
 * `opts`: {doc, stack, tr, say, el, atRoot():boolean, refuse():boolean (modelo protegido), reportOf(region) (bases), onInserted(id), onEdit(id)}.
 * Devolve {target(wireId), open(wireId), restore(componentId), panel(comp, api)}.
 */
export function createLineImpedance({doc, stack, tr, say, el, atRoot, refuse, reportOf, onInserted, onEdit = onInserted}) {
  const tools = createRegionTools(doc, stack);
  /** `{ok:true, region, wireId}` para um fio que aceita impedância; `{ok:false, reason}` para um fio elétrico da região que não aceita (fase solta, conjunto com neutro); null nos demais. */
  function target(wireId) {
    if (!atRoot() || !doc.state.wires.some((w) => w.id === wireId)) return null;
    const list = tools.regions();
    if (!list.length) return null;
    const drop = resolveDropTarget(list, middle(doc.wirePoints(wireId)));
    if (drop.status === 'none' || drop.status === 'ambiguous') return null;
    const region = list.find((r) => r.id === drop.id), net = doc.nets().find((n) => n.wires.includes(wireId));
    if (!region || !net) return null;
    const set = net.kind === 'bundle' ? parseBundleDomain(net.domain) : null;
    if (set?.identified && PHASE_SETS.includes(set.set)) return {ok: true, region, net, wireId, phases: set.set};
    const electrical = set?.identified || net.ports.some((p) => { const q = doc.ports(p.componentId).find((x) => x.id === p.portId); return q?.kind === 'electrical' && q.domain === 'electrical'; });
    return electrical ? {ok: false, reason: 'limp.onlyGrouped'} : null;
  }
  /** Base da zona do fio (`{Vb, Zb}`), ou null sem base declarada. */
  function baseOf({region, net}) {
    const report = reportOf(region);
    if (!report?.declared) return null;
    for (const p of net.ports) {
      const c = doc.getComponent(p.componentId), side = c && groupsOf(c.type, c.params).find((g) => g.group === p.portId);
      for (const pin of side?.pins ?? []) { const b = report.pins.get(`${c.id}.${pin}`); if (b?.Vb > 0) return {Vb: b.Vb, Zb: b.Vb ** 2 / region.Sbase}; }
    }
    return null;
  }
  const refusal = (e) => { if (!(e instanceof EditorError)) throw e; say(e.code === 'series-no-room' ? tr('limp.noRoom') : e.message); };

  /** Impedância já posta no mesmo trecho: a que está numa das pontas deste fio (ela é só um traço, então o clique ao lado dela é na mesma linha). */
  function existing(wireId) {
    const w = doc.state.wires.find((x) => x.id === wireId);
    return [w?.from, w?.to].map((e) => e?.componentId && doc.getComponent(e.componentId)).find(isImpedance)?.id ?? null;
  }

  /** Abre a janela do trecho; se ele já tem impedância, abre a edição dela. Devolve false se o fio não aceita impedância (com o motivo na linha de status, quando há um). */
  function open(wireId) {
    const t = target(wireId);
    if (!t) return false;
    if (!t.ok) { say(tr(t.reason)); return true; }
    const placed = existing(wireId);
    if (placed) { onEdit(placed); return true; }
    if (refuse()) return true;
    const base = baseOf(t), num = (v, d = 5) => String(Number(v.toPrecision(d)));
    const dialog = el('dialog', {class: 'ce-win fs-limp', 'aria-labelledby': 'limp-title'}), form = el('form', {novalidate: true}), body = el('div', {class: 'ce-win-body'}), foot = el('div', {class: 'ce-win-foot'});
    const head = el('div', {class: 'ce-win-head'}); head.append(el('h2', {id: 'limp-title'}, tr('limp.title')));
    body.append(el('p', {class: 'fs-limp-help'}, tr('limp.help')));
    const inputs = {}, unit = el('select', {id: 'limp-unit'});
    for (const u of ['Ω', 'pu', '%']) { const o = el('option', {value: u, disabled: u !== 'Ω' && !base}, u); unit.append(o); }
    const row = (id, label, control) => { const r = el('div', {class: 'eev-field'}); r.append(el('label', {for: id}, label), control); return r; };
    const field = (k) => { inputs[k] = el('input', {type: 'text', id: `limp-${k}`, inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': 'limp-error'}); return row(`limp-${k}`, tr(`limp.${k}`), inputs[k]); };
    const zero = el('details', {class: 'fs-limp-zero'}); zero.append(el('summary', {}, tr('limp.zero')), field('R0t'), field('X0t'), el('p', {class: 'fs-limp-help'}, tr('limp.zeroHint')));
    const error = el('p', {id: 'limp-error', class: 'fs-limp-error', role: 'alert'});
    body.append(field('R1t'), field('X1t'), row('limp-unit', tr('limp.unit'), unit),
      el('p', {class: 'fs-limp-help', id: 'limp-base'}, base ? tr('limp.base', {Vb: num(base.Vb / 1e3), Zb: num(base.Zb), f: num(t.region.fNom)}) : tr('limp.noBase', {f: num(t.region.fNom)})), zero, error);
    const cancel = el('button', {type: 'button', class: 'ce-btn'}, tr('limp.cancel')), ok = el('button', {type: 'submit', class: 'ce-btn ce-primary'}, tr('limp.apply'));
    foot.append(cancel, ok); form.append(body, foot); dialog.append(head, form);
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = readImpedance(Object.fromEntries(IMPEDANCE_FIELDS.map((k) => [k, inputs[k].value])), unit.value);
      for (const k of IMPEDANCE_FIELDS) inputs[k].removeAttribute('aria-invalid');
      if (!r.ok) {
        error.textContent = tr(r.key);
        const bad = inputs[r.field ?? 'X1t'];
        if (r.field ? /0t$/.test(r.field) : true) zero.open = true;
        if (r.field) bad.setAttribute('aria-invalid', 'true');
        bad.focus(); return;
      }
      dialog.close();
      if (r.empty) { say(tr('limp.ideal')); return; }
      insert(t, r.params);
    });
    document.body.append(dialog); dialog.showModal(); inputs.R1t.focus();
    return true;
  }
  /** Põe a impedância no trecho e a associa à região, num único passo de desfazer. Devolve o id do componente ou undefined. */
  function insert({wireId, region, phases = 'ABC'}, params) {
    try {
      const id = stack.transaction(tr('limp.title'), (s) => {
        const cid = s.insertSeries(wireId, {type: 'line', params: {view: 'uni', lineModel: 'impedance', fX: String(region.fNom), ...(phases === 'ABC' ? {} : {phases}), ...params}, ports: PINS});
        const [p, q] = PINS.map((k) => doc.ports(cid).find((x) => x.id === k).position);
        tools.assertInserted('line', tools.assignOnInsert(s, cid, {x: (p.x + q.x) / 2, y: (p.y + q.y) / 2}));
        return cid;
      });
      say(tr('limp.done', {id})); onInserted(id);
      return id;
    } catch (e) { refusal(e); return undefined; }
  }
  /** Volta ao conector comum. */
  function restore(id) {
    if (refuse()) return;
    try { stack.bypassSeries(id, PINS); say(tr('limp.ideal')); } catch (e) { refusal(e); }
  }
  /** Inspetor da impedância posta num fio: botão que a retira e refaz o fio. */
  function panel(comp, {h}) {
    if (!isImpedance(comp)) return null;
    const b = h('button', {type: 'button', class: 'eev-btn', 'data-field': 'line-ideal', text: tr('limp.restore')});
    b.addEventListener('click', () => restore(comp.id));
    return b;
  }
  return {target, open, insert, restore, panel};
}
