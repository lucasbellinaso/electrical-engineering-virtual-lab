/**
 * Motor de blocos do FastSim no passo da dinâmica RMS (docs/SEP-RMS-CONTROL.md): os grupos de sinais desenhados fora da região que usam blocos além dos que a RMS
 * compila (zona morta, atraso, tabela, comparador, …) rodam no motor de blocos do FastSim, com o passo da RMS como passo do motor.
 *
 * Acoplamento AMOSTRADO: a cada passo do motor o controlador lê os sensores (tensão e velocidade do fim do passo anterior da rede) e escreve os atuadores,
 * que ficam SEGURADOS (retentor de ordem zero) até o passo seguinte. Logo, a malha fechada tem um atraso de um passo em relação ao controlador compilado
 * (contínuo, resolvido junto com a rede); com o passo pequeno perto da menor constante de tempo do regulador, o resultado se aproxima do contínuo.
 * @module fastsim/sep-rms-blocks
 */
import { validateModel, compileModel, MODEL_FORMAT } from './model.js';
import { BLOCKS, sigLength } from './blocks.js';

/** Blocos que nunca rodam aqui: não são só sinais do controle (PWM e tempo de comutação, arquivos, scripts e código C pedem o motor completo). */
export const ENGINE_DENY = Object.freeze(new Set(['pwm', 'deadtime', 'gatedelay', 'carrier', 'acgen', 'to_file', 'from_file', 'script', 'nlss', 'simple_c', 'cpl_ac3_core', 'cpl_ac1_core', 'probe', 'scope', 'blackbox']));
/** Bloco de sinal do FastSim que o motor deste módulo executa. */
/** `scripts`: há um host de funções (scripts.functions), então o bloco `script` também roda aqui. */
export const isEngineBlock = (type, scripts = false) => !!BLOCKS[type] && (!ENGINE_DENY.has(type) || (scripts && type === 'script'));

/**
 * @param {object[]} blocks componentes de sinal do grupo (todos os blocos, inclusive os que a RMS também compila)
 * @param {{id:string,out:string}[]} sensors sensores: a rede `out` recebe o valor medido
 * @param {{id:string,inp:string}[]} actuators atuadores: a rede `inp` é o comando
 * @param {number} dt passo do motor (o da RMS)
 * @returns {{runner: {tick:(t:number,k:number,values:number[])=>number[], memory:()=>number, period:()=>number, snapshot:()=>number[]}|null, errors:string[], vector?:string[], component?:string}} `vector`: atuadores cujo sinal não é um real escalar
 */
export function createBlockRunner(blocks, sensors, actuators, dt, scriptHost = null) {
  const parts = [...blocks.map((b) => ({ id: b.id, type: b.type, params: b.params, ports: b.ports })),
    ...sensors.map((s) => ({ id: '__s_' + s.id, type: 'constant', params: { value: 0 }, ports: { y: s.out } })),
    ...actuators.map((a) => ({ id: '__a_' + a.id, type: 'probe', params: { name: '__a_' + a.id }, ports: { u: a.inp } }))];
  const chk = validateModel({ format: MODEL_FORMAT, version: 1, name: 'rms-blocos', netlist: { components: parts }, simulation: { dt, tStop: dt } });
  if (!chk.ok) return { runner: null, errors: chk.errors };
  let plan;
  try { plan = compileModel(chk.flat, scriptHost?.modelStates ? { states: scriptHost.modelStates } : {}, scriptHost ? { scriptHost } : {}); } catch (e) { return { runner: null, errors: [String(e.message ?? e)] }; }
  const wide = actuators.filter((a) => { const sg = plan.signals[plan.blocks.find((b) => b.id === '__a_' + a.id).inSig[0]]; return sg.width !== 1 || (sg.dtype ?? 'real') !== 'real'; }).map((a) => a.id);
  if (wide.length) return { runner: null, errors: ['sinal do atuador não é um real escalar: ' + wide.join(', ')], vector: wide };
  const sigs = plan.signals.map((s) => new Float64Array(sigLength(s.width, s.dtype)));
  const c = { t: 0, k: 0, dt, prevDt: dt, variable: false, dry: false };
  const inst = [];
  for (const b of plan.blocks) {
    const B = BLOCKS[b.type];
    let state;
    try { state = B.init(b.params, { id: b.id, dt, tStop: Infinity, clock: undefined, variable: false, inW: b.inW, outW: b.outW, inT: b.inT, outT: b.outT, scriptHost, S0: b.S0, A: b.A, warn: () => {} }); }
    catch (e) { return { runner: null, errors: [String(e.message ?? e)], component: b.id }; }
    if (state?.ms) return { runner: null, errors: [`o método ${state.ms} do integrador avança por estágios no motor completo do FastSim e não vale aqui; use tustin, euler ou preditivo`], component: b.id };
    inst.push({ B, state, ins: b.inSig.map((i) => sigs[i]), outs: b.outSig.map((i) => sigs[i]), type: b.type, id: b.id, pb: b });
  }
  const sensorSig = sensors.map((s) => inst.find((b) => b.id === '__s_' + s.id).outs[0]);
  const actuatorSig = actuators.map((a) => inst.find((b) => b.id === '__a_' + a.id).ins[0]);
  const run = inst.filter((b) => b.type !== 'probe' && !b.id.startsWith('__s_'));   // os sensores são escritos de fora
  const updaters = run.filter((b) => b.B.update);
  /** Quantos números os blocos guardam (filas de atraso, estados): num atraso de N amostras, N passos iguais não provam regime, N + 2 provam. */
  const memory = () => {
    const seen = new WeakSet(), count = (v) => {
      if (v === null || typeof v !== 'object' || seen.has(v)) return 0;
      seen.add(v);
      if (ArrayBuffer.isView(v)) return v.length;
      return (Array.isArray(v) ? v.length : 0) + Object.values(v).reduce((n, q) => n + count(q), 0);
    };
    return run.reduce((n, b) => n + count(b.state), 0);
  };
  /** Os números de estado dos blocos (conteúdo de vetores e valores fracionários): iguais em dois instantes = estados estacionários. Inteiros (contadores, índices) ficam de fora. */
  const snapshot = () => {
    const seen = new WeakSet(), out = [], walk = (v, d) => {
      if (typeof v === 'number') { if (Number.isFinite(v) && !Number.isInteger(v)) out.push(v); return; }
      if (v === null || typeof v !== 'object' || seen.has(v) || d > 6) return;
      seen.add(v);
      if (ArrayBuffer.isView(v)) { for (const q of v) out.push(q); return; }
      for (const q of Object.values(v)) walk(q, d + 1);
    };
    for (const b of run) walk(b.state, 0);
    return out;
  };
  /** Maior período de amostragem dos blocos, em passos do motor: a fila de um atraso só avança a cada `period` passos. */
  const period = () => run.reduce((n, b) => { let ts = 0; try { ts = Number(b.B.sampleTime?.(b.pb.params)) || 0; } catch { ts = 0; } return Math.max(n, Math.round(ts / dt) || 1); }, 1);
  return {
    errors: [],
    runner: {
      memory, period, snapshot,
      /** Um passo do motor: sensores -> saídas dos blocos na ordem do plano -> comandos dos atuadores (lidos antes de avançar o estado). */
      tick(t, k, values) {
        c.t = t; c.k = k;
        values.forEach((v, i) => { sensorSig[i][0] = v; });
        for (const b of run) b.B.output(b.state, b.ins, b.outs, c);
        const cmd = actuatorSig.map((s) => s[0]);
        for (const b of updaters) b.B.update(b.state, b.ins, c);
        return cmd;
      },
    },
  };
}
