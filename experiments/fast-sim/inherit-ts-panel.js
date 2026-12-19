// Caixa "Herdar" à direita do campo Ts no inspetor do Fast Sim (todo bloco que pode ser discreto, menos o amostrador e o arquivo de sinais).
// Marcada, grava Ts = -1 (a convenção do Simulink; o motor resolve o período em fastsim/inherit-ts.js) e o campo passa a mostrar, só para leitura,
// o Ts herdado e, abaixo, fₛ e ωₛ, com o bloco de onde o período veio. O valor mostrado é a estimativa do editor (inherit-ts-estimate.js): com
// expressões que dependem de scripts aparece "definido ao simular". Desmarcada, volta ao Ts escrito antes (ou ao padrão do bloco).
import {isInheritTs, INHERIT_TS} from '../../assets/js/fastsim/inherit-ts.js';
import {rateReadout} from '../../assets/js/fastsim/sample-rate.js';

const NO_INHERIT = new Set(['sampler', 'from_file']);
/** Último Ts escrito à mão em cada bloco desta sessão, para desmarcar a caixa sem perder o valor. */
const lastTyped = new Map();
const fmt = (v) => String(Number(v.toPrecision(6)));

/**
 * Texto do Ts herdado de um bloco: {value, hint, error}.
 * @param {object|undefined} r  entrada de estimateInheritedTs para o bloco
 * @param {(key:string, params?:object)=>string} t
 */
export function inheritedText(r, t) {
  if (!r || r.unknown || (r.from === undefined && r.error === undefined)) return {value: t('inherit.atRun'), hint: r?.from && r.from !== '?' ? t('inherit.from', {id: r.from}) : '', error: false};
  if (r.error) {
    const key = r.error === 'continuous' ? (/^__wm/.test(String(r.from)) ? 'inherit.errElectrical' : 'inherit.errContinuous') : r.error === 'const' ? 'inherit.errConst' : 'inherit.errLoop';
    return {value: '—', hint: t(key, {n: (r.input ?? 0) + 1, id: r.from ?? ''}), error: true};
  }
  const rate = rateReadout(String(r.Ts));
  return {value: `${fmt(r.Ts)} s`, hint: `${rate ? `fₛ = ${rate.fs}   ·   ωₛ = ${rate.ws}   ·   ` : ''}${t('inherit.from', {id: r.from})}`, error: false};
}

/**
 * Põe a caixa ao lado do campo Ts (gancho `extraPanel` do inspetor; não devolve painel próprio).
 * @param {{id:string, type:string, params:object}} comp
 * @param {{h:Function, t:Function, get:Function, set:Function, apply:Function, fieldLine:Function}} api
 * @param {{estimate:(comp:object)=>object|undefined, defaultTs:(type:string)=>string}} opts
 */
export function attachInheritTs(comp, {h, t, set, apply, fieldLine}, {estimate, defaultTs}) {
  if (NO_INHERIT.has(comp.type)) return null;
  const line = fieldLine('Ts');
  const input = line?.querySelector('[data-param="Ts"]');
  if (!input) return null;
  const id = `eev-inherit-${comp.id}`;
  const box = h('input', {type: 'checkbox', id, class: 'eev-inherit-box', 'data-field': 'inherit-Ts', title: t('inherit.title')});
  const wrap = h('span', {class: 'eev-inherit'}, box, h('label', {for: id, text: t('inherit.box'), title: t('inherit.title')}));
  const shown = h('input', {type: 'text', readonly: true, tabindex: '-1', class: 'eev-inherit-value', 'aria-label': t('inherit.value'), 'aria-describedby': id + '-hint'});
  const hint = h('p', {id: id + '-hint', class: 'eev-field-hint eev-field-computed eev-inherit-hint', 'aria-live': 'polite'});
  input.after(shown, wrap);
  const row = line.parentElement, computed = row?.querySelector('.eev-field-computed');   // under the field, where fₛ and ωₛ of a written Ts appear
  if (computed) computed.after(hint); else line.after(hint);
  const sync = () => {
    const on = isInheritTs(input.value);
    box.checked = on; input.hidden = on; shown.hidden = !on; hint.hidden = !on;
    const show = line.querySelector('.eev-show-param'); if (show) show.hidden = on;   // the canvas never writes the stored -1 (hideParams of the renderer)
    if (!on) return;
    let r; try { r = estimate(comp); } catch { r = undefined; }
    const txt = inheritedText(r, t);
    shown.value = txt.value; hint.textContent = txt.hint; hint.hidden = !txt.hint;
    hint.classList.toggle('eev-inherit-error', txt.error);
  };
  if (!isInheritTs(input.value) && String(input.value).trim() !== '') lastTyped.set(comp.id, input.value);
  box.addEventListener('change', () => {
    if (box.checked) {
      if (!isInheritTs(input.value) && String(input.value).trim() !== '') lastTyped.set(comp.id, input.value);
      set('Ts', String(INHERIT_TS));
    } else set('Ts', lastTyped.get(comp.id) ?? defaultTs(comp.type) ?? '1e-4');
    sync();
    apply();   // a caixa é uma escolha: vale na hora, como os outros controles de escolha do inspetor
  });
  sync();
  return null;
}
