// Origin of an EEVL Spice Workspace row (menu "Show origin"): the meter or probe that measured a signal, or the script that defined a variable. Pure, no DOM.
// Signal rows are named by the meters (`id`, or the signal name of a named meter), `V(id)` / `I(id)` / `P(id)` for the probes of a component, with `_mag` / `_phase` in AC.
import {scriptOrigin} from '../ui/workspace-origin.js?v=1.1.183';

/**
 * @param {string} name row name; @param {{group:string, meas?:boolean}} row ('script' | 'result' | 'final')
 * @param {{components?:object[], meters?:{id:string, signal?:string}[], scripts?:{init?:string, post?:string}}} ctx
 * @returns {{kind:'component', id:string}|{kind:'script', role:string, from:number, to:number}|null}
 */
export function spiceOrigin(name, row, {components = [], meters = [], scripts = {}} = {}) {
  if (row.group === 'script') return scriptOrigin('init', scripts.init, name);
  if (row.group === 'final') return scriptOrigin('post', scripts.post, name);
  if (row.meas) return null;   // a .meas value comes from the analysis directives, not from a component
  const base = String(name).replace(/_(mag|phase)$/, '');
  const lc = (s) => String(s).toLowerCase();
  const meter = meters.find((m) => m.signal === base || m.signal === name || lc(m.id) === lc(base));
  if (meter && components.some((c) => c.id === meter.id)) return {kind: 'component', id: meter.id};
  const probe = /^[VIP]\((.+)\)$/i.exec(base);
  if (probe) { const c = components.find((x) => lc(x.id) === lc(probe[1])); if (c) return {kind: 'component', id: c.id}; }
  return null;
}
