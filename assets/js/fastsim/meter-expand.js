// Expansão dos medidores da categoria "Medidas elétricas" antes de compilar o modelo (docs/FAST-SIM.md, "Medidas elétricas").
//  - medidor de potência e separador de potências (power_meter, power_split) elétricos (pinos ip, in, vp, vn): um amperímetro em série, um voltímetro em paralelo e o bloco de sinais (v, i);
//  - medidor de harmônicas (harmonic_meter) com `input` = voltage (pinos p, n: voltímetro) ou current (p, n em série: amperímetro): o bloco de sinal (u).
// O solver não muda. Todas as saídas do bloco são registradas como sinais `<medidor>_<saída>` (as que não têm pino ficam só como sinais, no Workspace).
// Módulo puro, sem DOM.
import { powerMeterInput, harmonicMeterInput, METER_OUTPUTS } from './measure-pins.js';

const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');
const NAMES = { power_meter: 'medidor de potência', power_split: 'separador de potências', harmonic_meter: 'medidor de harmônicas' };

/**
 * Modelo achatado -> modelo achatado com os medidores expandidos, ou null se não há nenhum.
 * Uma entrada elétrica com pino sem ligação fica como está (a validação aponta a porta não conectada).
 * @param {{components:object[], nets?:object[]}} flat
 */
export function expandPowerMeters(flat, warnings = []) {
  if (!flat.components.some((c) => METER_OUTPUTS[c.type])) return null;
  const used = new Set(flat.components.map((c) => c.id));
  const names = new Set(flat.components.filter((c) => c.type === 'probe').map((c) => String(c.params?.name ?? '')));
  const extra = [];
  const add = (comp) => { if (used.has(comp.id)) return; used.add(comp.id); extra.push(comp); };
  const comps = flat.components.map((c) => {
    if (!METER_OUTPUTS[c.type]) return c;
    const tag = safe(c.id), ports = {}, hm = c.type === 'harmonic_meter';
    let input;
    if (hm) input = harmonicMeterInput(c.params);
    else input = c.params?.input !== undefined ? powerMeterInput(c.params) : (c.ports.v !== undefined || c.ports.i !== undefined ? 'signals' : 'electrical');
    const miss = (keys) => { const m = keys.filter((k) => c.ports[k] === undefined); if (m.length) warnings.push(`${NAMES[c.type]} ${c.id}: pino(s) ${m.join(', ')} não conectado(s)`); return m.length > 0; };
    if (hm && input !== 'signal') {
      if (miss(['p', 'n'])) return c;
      if (input === 'voltage') add({ id: `__wmvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: c.ports.p, n: c.ports.n, v: `__wm_u_${tag}` } });
      else add({ id: `__wmam_${tag}`, type: 'ammeter', params: {}, ports: { p: c.ports.p, n: c.ports.n, i: `__wm_u_${tag}` } });
      ports.u = `__wm_u_${tag}`;
    } else if (hm) {
      if (c.ports.u !== undefined) ports.u = c.ports.u;
    } else if (input === 'electrical') {
      if (miss(['ip', 'in', 'vp', 'vn'])) return c;
      add({ id: `__wmam_${tag}`, type: 'ammeter', params: {}, ports: { p: c.ports.ip, n: c.ports.in, i: `__wm_i_${tag}` } });
      add({ id: `__wmvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: c.ports.vp, n: c.ports.vn, v: `__wm_v_${tag}` } });
      ports.v = `__wm_v_${tag}`; ports.i = `__wm_i_${tag}`;
    } else {
      if (c.ports.v !== undefined) ports.v = c.ports.v;
      if (c.ports.i !== undefined) ports.i = c.ports.i;
    }
    if (hm && c.ports.f1 !== undefined) ports.f1 = c.ports.f1;
    const params = { ...c.params, ...(hm ? { input: 'signal' } : { input: 'signals' }), __all: 1 };
    for (const id of METER_OUTPUTS[c.type](params, true)) {
      const net = c.ports[id] ?? `__wm_${tag}_${id}`, name = `${c.id}_${id}`;
      ports[id] = net;
      if (!names.has(name)) { names.add(name); add({ id: `__wmpr_${tag}_${safe(id)}`, type: 'probe', params: { name }, ports: { u: net } }); }
    }
    return { ...c, params, ports };
  });
  const nets = [...(flat.nets ?? [])], known = new Set(nets.map((n) => n.id));
  for (const c of [...comps, ...extra]) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { ...flat, components: [...comps, ...extra], nets };
}
