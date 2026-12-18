// Expansão dos medidores da categoria "Medidas elétricas" antes de compilar o modelo (docs/FAST-SIM.md, "Medidas elétricas").
// O medidor de potência elétrico (pinos ip, in, vp, vn) vira um amperímetro em série, um voltímetro em paralelo e o bloco `power_meter` de sinais (v, i),
// sem alterar o solver. Todas as saídas do bloco são registradas como sinais `<medidor>_<saída>` (as que não têm pino ficam só como sinais, no Workspace).
// Módulo puro, sem DOM.
import { powerMeterInput, METER_OUTPUTS } from './measure-pins.js';

const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');

/**
 * Modelo achatado -> modelo achatado com os `power_meter` expandidos, ou null se não há nenhum.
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
    const input = c.params?.input !== undefined ? powerMeterInput(c.params) : (c.ports.v !== undefined || c.ports.i !== undefined ? 'signals' : 'electrical');
    const tag = safe(c.id), ports = {};
    if (input === 'electrical') {
      const missing = ['ip', 'in', 'vp', 'vn'].filter((k) => c.ports[k] === undefined);
      if (missing.length) { warnings.push(`${c.type === 'power_split' ? 'separador de potências' : 'medidor de potência'} ${c.id}: pino(s) ${missing.join(', ')} não conectado(s)`); return c; }
      add({ id: `__wmam_${tag}`, type: 'ammeter', params: {}, ports: { p: c.ports.ip, n: c.ports.in, i: `__wm_i_${tag}` } });
      add({ id: `__wmvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: c.ports.vp, n: c.ports.vn, v: `__wm_v_${tag}` } });
      ports.v = `__wm_v_${tag}`; ports.i = `__wm_i_${tag}`;
    } else {
      if (c.ports.v !== undefined) ports.v = c.ports.v;
      if (c.ports.i !== undefined) ports.i = c.ports.i;
    }
    const params = { ...c.params, input: 'signals', __all: 1 };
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
