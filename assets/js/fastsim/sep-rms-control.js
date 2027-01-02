/**
 * Controladores desenhados fora da região na dinâmica RMS (docs/SEP-RMS-CONTROL.md): os blocos de sinal ligados à máquina por sensores e atuadores
 * viram UM controlador de sistema do motor RMS, cujos estados entram no vetor integrado e são resolvidos junto com a rede (Tustin ou ode45).
 *
 *   sensores:  `voltmeter` (p numa barra da região, n na referência) = tensão de fase RMS da barra (V);  `speed_sensor` (p no eixo) = velocidade mecânica (rad/s)
 *   atuadores: `vcontrolled` (p, n = pinos de campo `f`, `fn`) = tensão de campo (V, ganho × u);  `shaft_torque` (p no eixo) = torque na máquina (N·m, ganho × u)
 *   blocos:    constant, step, gain, sum, saturation, integrator (sem limites), tf (sem polo na origem)
 * A inicialização pede o regime: as saídas dos atuadores iguais ao que o fluxo exige e as entradas dos integradores nulas; senão, diagnóstico com os valores.
 * @module fastsim/sep-rms-control
 */
import { tf2ss } from '../core/control.js';
import { msolve } from '../core/matrix.js';
import { isEngineBlock, createBlockRunner } from './sep-rms-blocks.js';

/** Blocos de sinal que a RMS sabe resolver. */
export const RMS_CONTROL_BLOCKS = Object.freeze(['constant', 'step', 'gain', 'sum', 'saturation', 'integrator', 'tf']);
const SENSORS = ['voltmeter', 'speed_sensor'], ACTUATORS = ['vcontrolled', 'shaft_torque'];
/** Tipos que a região deixa fora sem os tratar como circuito: terra, rótulos, sondas, anotações. */
/** Grandezas que a fonte shunt entrega ao controle (pu do sistema; ângulos em rad): tensão da barra em fasor e em módulo/ângulo, corrente injetada na rede (fasor e componentes ativa/reativa
 *  no eixo da tensão: Ip, Iq com Iq > 0 injetando Q) e potências. Comandos: corrente da fonte (kind current) em (ire, iim) no referencial da rede ou (ip, iq) no da tensão;
 *  fem (kind voltage) em (ere, eim) ou (ed, eq). */
export const INV_MEASURES = Object.freeze(['vre', 'vim', 'vmag', 'vang', 'itre', 'itim', 'ipt', 'iqt', 'P', 'Q']);
export const INV_COMMANDS = Object.freeze({ current: [['ire', 'iim'], ['ip', 'iq']], voltage: [['ere', 'eim'], ['ed', 'eq']] });
const IGNORED = new Set(['ground', 'mech_ground', 'label', 'port', 'vgnd', 'probe', 'drawing', 'note', 'sep_region']);   // mech_ground: eixo da máquina (a RMS não tem o eixo mecânico)
/** Valor escalar finito de um parâmetro (vazio = `d`); vetor ou valor inválido = null. */
const scalar = (v, d) => { if (v === undefined || v === null || v === '') return d === undefined ? null : d; const a = Array.isArray(v) ? v.flat(Infinity) : [Number(v)]; return a.length === 1 && Number.isFinite(a[0]) ? a[0] : null; };
const toArr = (v) => (Array.isArray(v) ? v.flat(Infinity) : [Number(v)]);
const num = (v, d = 0) => (v === undefined || v === null || v === '' ? d : Number(v));
const sumInputs = (c) => Object.keys(c.ports).filter((k) => /^u\d+$/.test(k)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

/**
 * @param {object[]} comps componentes achatados do modelo (todos, dentro e fora da região)
 * @param {object} net saída de `regionFlowNetwork` (`node(x, pino)`, `buses`, `members`)
 * @param {Map<string,object>} machines por id do componente: `{shaft, f, fn, W, wm, Maf, Rf, Vphase, S, bus}` (redes dos pinos `shaft`, `f`, `fn`; W em rad/s elétricos, wm em rad/s mecânicos, Vphase em V, S em VA)
 * @param {{others?:Set<string>}} [scope] `others`: ids dos componentes das outras regiões do modelo; o que é só delas não é assunto desta região, e cada grupo de sinais
 *   (blocos ligados entre si) pertence à região cujas máquinas os sensores e atuadores dele tocam
 * @returns {{controller: object|null, diagnostics: object[], handled: Set<string>}}
 */
export function compileRmsControl(comps, net, machines, scope = {}) {   // scope.dt: passo da RMS (período do motor de blocos)
  const diagnostics = [], handled = new Set(), say = (code, details = {}) => diagnostics.push({ code, severity: 'error', ...details });
  const members = new Set(net.members.map((m) => m.id)), others = scope.others ?? new Set();
  const isEng = (type) => isEngineBlock(type, !!scope.scriptHost);   // com host de funções, os blocos script rodam no motor de blocos
  const isCtl = (c) => RMS_CONTROL_BLOCKS.includes(c.type) || SENSORS.includes(c.type) || ACTUATORS.includes(c.type) || isEng(c.type);
  /* grupos de sinais: blocos, sensores e atuadores ligados pelas mesmas redes de sinal; o grupo é desta região se algum sensor/atuador toca uma máquina dela */
  const entries = [...machines.entries()];
  const touches = (c) => {
    const p = net.node(c, 'p'), n = net.node(c, 'n');
    if (c.type === 'speed_sensor') return entries.some(([, v]) => v.shaft !== undefined && v.shaft === p);
    if (c.type === 'voltmeter') { const bus = net.buses.find((b) => b.live && b.nets[0] === p); return !!bus && entries.some(([, v]) => v.bus === bus.id); }
    if (c.type === 'vcontrolled') return entries.some(([, v]) => v.f !== null && v.f === p && v.fn === n);
    return entries.some(([, v]) => v.shaft !== undefined && v.shaft === p);   // shaft_torque
  };
  const ctl = comps.filter(isCtl), parent = new Map(ctl.map((c) => [c.id, c.id]));
  const root = (id) => { while (parent.get(id) !== id) id = parent.get(id); return id; };
  const byNet = new Map(), signalNets = (c) => (c.type === 'voltmeter' ? [c.ports.v] : c.type === 'speed_sensor' ? [c.ports.w] : c.type === 'vcontrolled' || c.type === 'shaft_torque' ? [c.ports.u] : Object.values(c.ports ?? {}).filter((v) => typeof v === 'string'));
  for (const c of ctl) for (const n of signalNets(c)) { if (byNet.has(n)) parent.set(root(c.id), root(byNet.get(n))); else byNet.set(n, c.id); }
  /* fontes shunt comandadas (docs/SEP-RMS-INVERTER.md): os sinais de cada uma são redes com nome `<id>_<sinal>`; o grupo que usa uma delas é desta região */
  const inverters = Array.isArray(scope.inverters) ? scope.inverters : [];
  /* rede de sinal de cada grandeza: o pino ligado por fio (componente desenhado) ou, na configuração em texto, o nome `<id>_<sinal>` */
  const netOf = (q, k) => (q.ports ? q.ports[k] : `${q.id}_${k}`);
  const sigsOf = (q) => [...INV_MEASURES, ...(q.kind === 'meter' ? [] : INV_COMMANDS[q.kind].flat())];
  const invNetSet = new Set(inverters.flatMap((q) => sigsOf(q).map((k) => netOf(q, k)).filter((n) => typeof n === 'string' && n !== '')));
  const invRoots = new Set(ctl.filter((c) => signalNets(c).some((n) => invNetSet.has(n))).map((c) => root(c.id)));
  const mine = new Set([...ctl.filter((c) => (SENSORS.includes(c.type) || ACTUATORS.includes(c.type)) && touches(c)).map((c) => root(c.id)), ...invRoots]);
  const groups = new Map();   // grupo de sinais -> componentes (para o modelo conferir que algum grupo não ficou sem região)
  for (const c of ctl) { const r = root(c.id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(c.id); }
  const groupInfo = { all: [...groups.values()].map((ids) => ids.slice().sort()), owned: [...mine].map((r) => groups.get(r).slice().sort()) };
  let engineController = null;
  const failed = () => diagnostics.some((d) => d.severity === 'error');
  const done = (controller) => ({ controller, engine: engineController, controllers: [controller, engineController].filter(Boolean), diagnostics, handled, groups: groupInfo });
  /* grupo que só comanda chaves ou cargas da região (entradas `g` e `theta`): o estado vem do fluxo (comando constante) ou do próprio tempo da chave, não da dinâmica */
  const switchNets = new Set(net.members.filter((m) => ['switch', 'switch_nc', 'cpl_ac3', 'cpl_ac1'].includes(m.type)).flatMap((m) => [m.ports.g, m.ports.theta]).filter((n) => n !== undefined));   // comando de chave (g) e ângulo interno de carga (theta)
  const switchOnly = new Set(ctl.filter((c) => signalNets(c).some((n) => switchNets.has(n))).map((c) => root(c.id)).filter((r) => !mine.has(r)));
  const foreign = (c) => (!!scope.multi && !mine.has(root(c.id))) || switchOnly.has(root(c.id));   // grupo de outra região ou só de chaves: não é lido aqui
  /* grupo com algum bloco que a RMS não compila: roda inteiro no motor de blocos do FastSim (acoplamento amostrado, sep-rms-blocks.js) */
  const engineRoots = new Set([...ctl.filter((c) => !foreign(c) && isEng(c.type) && !RMS_CONTROL_BLOCKS.includes(c.type) && !SENSORS.includes(c.type) && !ACTUATORS.includes(c.type)).map((c) => root(c.id)), ...invRoots]);
  const eng = (c) => engineRoots.has(root(c.id));
  const engBlocks = comps.filter((c) => isEng(c.type) && !SENSORS.includes(c.type) && !ACTUATORS.includes(c.type) && !foreign(c) && eng(c));
  const blocks = comps.filter((c) => RMS_CONTROL_BLOCKS.includes(c.type) && !foreign(c) && !eng(c));
  const sensors = comps.filter((c) => SENSORS.includes(c.type) && !foreign(c)), actuators = comps.filter((c) => ACTUATORS.includes(c.type) && !foreign(c));
  for (const c of comps) {
    if (isCtl(c)) continue;
    if (members.has(c.id) || others.has(c.id)) continue;   // elétrico da região (ou de outra região do modelo)
    if (IGNORED.has(c.type)) continue;
    if (c.type === 'vdc' && [...machines.values()].some((m) => m.f && m.f === c.ports.p)) continue;   // fonte do campo da síncrona: a RMS usa a Efd do fluxo
    say('rms-control-unsupported', { component: c.id, type: c.type });
  }
  const used = sensors.length + actuators.length + blocks.length + engBlocks.length;
  if (!used || failed()) return done(null);

  /* sinais: rede -> produtor */
  const producer = new Map();
  const produce = (netName, node) => { if (producer.has(netName)) say('rms-control-two-drivers', { component: node.id, net: netName }); else producer.set(netName, node); };
  const sensor = [], actuator = [], sensorE = [], actuatorE = [];
  for (const c of sensors) {
    const p = net.node(c, 'p'), n = net.node(c, 'n');
    if (c.type === 'speed_sensor') {
      const m = [...machines.entries()].find(([, v]) => v.shaft !== undefined && v.shaft === p);
      if (!m) { say('rms-control-sensor', { component: c.id, reason: 'shaft' }); continue; }
      const s = { id: c.id, kind: 'speed', machine: m[0], out: c.ports.w }; if (eng(c)) sensorE.push(s); else { sensor.push(s); produce(s.out, s); }
    } else {
      const bus = net.buses.find((b) => b.live && b.nets[0] === p), mach = bus && [...machines.entries()].find(([, v]) => v.bus === bus.id);
      if (!bus || n !== null) { say('rms-control-sensor', { component: c.id, reason: bus ? 'line-to-line' : 'bus' }); continue; }
      if (!mach) { say('rms-control-sensor', { component: c.id, reason: 'machine-bus' }); continue; }
      const s = { id: c.id, kind: 'voltage', machine: mach[0], out: c.ports.v }; if (eng(c)) sensorE.push(s); else { sensor.push(s); produce(s.out, s); }
    }
    handled.add(c.id);
  }
  for (const c of actuators) {
    const p = net.node(c, 'p'), n = c.type === 'vcontrolled' ? net.node(c, 'n') : undefined;
    const m = [...machines.entries()].find(([, v]) => (c.type === 'vcontrolled' ? v.f !== null && v.f === p && v.fn === n : v.shaft !== undefined && v.shaft === p));
    if (!m) { say('rms-control-actuator', { component: c.id }); continue; }
    if (c.type === 'vcontrolled' && String(c.params.symbolStyle ?? 'pin') !== 'pin') { say('rms-control-actuator', { component: c.id, reason: 'signal-name' }); continue; }
    (eng(c) ? actuatorE : actuator).push({ id: c.id, kind: c.type === 'vcontrolled' ? 'field' : 'torque', machine: m[0], gain: num(c.params.gain, 1), inp: [c.ports.u] });
    handled.add(c.id);
  }
  /* fontes shunt: sensores e atuadores virtuais, só dos sinais que algum bloco do grupo usa */
  const usedNets = new Set(engBlocks.flatMap((c) => Object.values(c.ports ?? {}).filter((v) => typeof v === 'string')));
  for (const q of inverters) {
    for (const k of INV_MEASURES) if (usedNets.has(netOf(q, k))) sensorE.push({ id: `${q.id}.${k}`, out: netOf(q, k), kind: 'inv', inv: q.id, sig: k });
    if (q.kind === 'meter') continue;
    const all = INV_COMMANDS[q.kind], frames = q.frame ? [all[q.frame === 'voltage' ? 1 : 0]].filter((f) => f.some((k) => usedNets.has(netOf(q, k)))) : all.filter((f) => f.some((k) => usedNets.has(netOf(q, k))));
    if (frames.length > 1) say('rms-control-inverter', { component: q.id, reason: 'frame' });
    for (const f of frames.slice(0, 1)) {
      if (!f.every((k) => usedNets.has(netOf(q, k)))) { say('rms-control-inverter', { component: q.id, reason: 'pair' }); continue; }
      f.forEach((k) => actuatorE.push({ id: `${q.id}.${k}`, kind: 'inv', inv: q.id, sig: k, frame: f[0], invKind: q.kind, gain: 1, inp: [netOf(q, k)], machine: undefined }));
    }
  }
  const taken = new Set();
  for (const a of [...actuator, ...actuatorE].filter((x) => x.kind !== 'inv')) { const key = a.machine + ':' + a.kind; if (taken.has(key)) say('rms-control-two-actuators', { component: a.id, machine: a.machine, kind: a.kind }); taken.add(key); }
  /* conversões de unidade entre o comando do atuador e o que a RMS espera (campo: V de fase do enrolamento -> pu da fem; torque: N·m -> pu) */
  /* fonte shunt: medidas e comandos reais a partir dos fasores complexos (pu do sistema; o referencial dq é o do ângulo da tensão da última amostra) */
  const cmul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }), rot = (z, th) => cmul(z, { re: Math.cos(th), im: Math.sin(th) });
  /* referencial da rede (docs/SEP-RMS-INVERTER.md, decisão 1): o motor entrega fasores no referencial em que a fonte de referência da ilha está no seu `phase` (φ); medidas e comandos
     em (re, im) são no referencial da ilha, com o zero nessa fonte: as medidas giram de −φ e os comandos de +φ (o eixo da tensão não muda) */
  const invPhase = new Map(inverters.map((q) => [q.id, Number(q.phase) || 0]));
  const local = (id, z) => { const f = invPhase.get(id) ?? 0; return f ? rot(z, -f) : z; }, network = (id, z) => { const f = invPhase.get(id) ?? 0; return f ? rot(z, f) : z; };
  const invValue = (q, m) => {
    const V = local(q.inv, m.V), I = local(q.inv, m.I), th = Math.atan2(V.im, V.re), it = rot(I, -th);
    return { vre: V.re, vim: V.im, vmag: Math.hypot(V.re, V.im), vang: th, itre: I.re, itim: I.im, ipt: it.re, iqt: -it.im, P: m.S.re, Q: m.S.im }[q.sig];
  };
  const invY = (m) => m.y ?? { re: 0, im: 0 };
  const invExpected = (a, m) => {
    const V = local(a.inv, m.V), th = Math.atan2(V.im, V.re), y = invY(m);
    let w = local(a.inv, m.cmd);   // corrente da fonte
    if (a.invKind === 'voltage') { const d = y.re * y.re + y.im * y.im; w = cmul(w, { re: y.re / d, im: -y.im / d }); }   // fem = I/Y
    if (a.frame === 'ire' || a.frame === 'ere') return a.sig === a.frame ? w.re : w.im;
    const r = rot(w, -th);
    return a.invKind === 'current' ? (a.sig === 'ip' ? r.re : -r.im) : (a.sig === 'ed' ? r.re : r.im);
  };
  /** Corrente da fonte (complexa, pu, no referencial do motor) que os dois comandos do atuador pedem. */
  const invInject = (first, vals, m) => {
    const V = local(first.inv, m.V), th = Math.atan2(V.im, V.re), y = invY(m);
    let w;
    if (first.invKind === 'current') w = first.frame === 'ire' ? { re: vals[0], im: vals[1] } : rot({ re: vals[0], im: -vals[1] }, th);
    else { const e = first.frame === 'ere' ? { re: vals[0], im: vals[1] } : rot({ re: vals[0], im: vals[1] }, th); w = cmul(e, y); }
    return network(first.inv, w);
  };
  const expectedCmd = (a, meas) => { if (a.kind === 'inv') return invExpected(a, meas[a.inv]); const v = machines.get(a.machine), m = meas[a.machine]; return a.kind === 'field' ? (m.eq ?? m.emf) * v.Vphase * v.Rf * Math.SQRT2 / (v.W * v.Maf) : m.pm * v.S / (v.wm * (1 + m.speed)); };
  const commandOut = (a, cmd, meas) => { if (a.kind === 'inv') return cmd; const v = machines.get(a.machine); return a.kind === 'field' ? (v.W * v.Maf * cmd / (v.Rf * Math.SQRT2)) / v.Vphase : cmd * v.wm * (1 + meas[a.machine].speed) / v.S; };
  /* grupos com blocos fora do conjunto compilado: motor de blocos do FastSim no passo da RMS, acoplamento amostrado (sep-rms-blocks.js) */
  if (engBlocks.length || sensorE.length || actuatorE.length) {
    const dt = scope.dt;
    if (!actuatorE.length) say('rms-control-no-actuator');
    else if (!(dt > 0)) say('rms-control-engine', { reason: 'step' });
    else if (!failed()) {
      const made = createBlockRunner(engBlocks, sensorE.map((q) => ({ id: q.id, out: q.out })), actuatorE.map((q) => ({ id: q.id, inp: q.inp[0] })), dt, scope.scriptHost ?? null);
      if (made.vector?.length) for (const id of made.vector) say('rms-control-vector', { component: id });
      else if (!made.runner) say('rms-control-engine', { component: made.component ?? engBlocks[0]?.id ?? actuatorE[0]?.id, reason: made.errors.join('; ') });
      else {
        const hold = { efd: {}, pm: {} }, injHold = {}, ids = [...new Set([...sensorE, ...actuatorE].filter((q) => q.kind !== 'inv').map((q) => q.machine))], invIds = [...new Set([...sensorE, ...actuatorE].filter((q) => q.kind === 'inv').map((q) => q.inv))];
        const values = (meas) => sensorE.map((q) => { if (q.kind === 'inv') return invValue(q, meas[q.inv]); const v = machines.get(q.machine), m = meas[q.machine]; return q.kind === 'voltage' ? m.vt * v.Vphase : v.wm * (1 + m.speed); });
        const apply = (cmd, meas, gained = false) => {
          actuatorE.forEach((a, i) => { if (a.kind !== 'inv') hold[a.kind === 'field' ? 'efd' : 'pm'][a.machine] = commandOut(a, gained ? cmd[i] : a.gain * cmd[i], meas); });
          for (const id of invIds) { const idx = actuatorE.map((a, i) => (a.kind === 'inv' && a.inv === id ? i : -1)).filter((i) => i >= 0); if (idx.length) injHold[id] = invInject(actuatorE[idx[0]], idx.map((i) => cmd[i]), meas[id]); }
        };
        const sample = (t, k, meas) => { const cmd = made.runner.tick(t, k, values(meas)); apply(cmd, meas); return cmd; };
        // fontes shunt comandadas por blocos contínuos: rede e controle são resolvidos juntos no mesmo instante (implícito, a parte algébrica responde na hora; o estado dos blocos
        // avança no passo do controlador). Com bloco de período próprio (amostrador, retentor, filtro discreto) ou com máquina no mesmo grupo, vale o acoplamento amostrado.
        const commandedIds = invIds.filter((id) => actuatorE.some((a) => a.kind === 'inv' && a.inv === id));   // fontes que o controle comanda (as outras só são medidas)
        const implicit = commandedIds.length > 0 && scope.implicit !== false && !made.runner.discrete();
        const machineSide = ids.length > 0;
        if (!implicit || machineSide) diagnostics.push({ code: 'rms-control-sampled', severity: 'warning', dt, components: engBlocks.map((b) => b.id).join(', ') });
        const injectOf = (cmd, meas) => {
          const out = {};
          for (const id of invIds) { const idx = actuatorE.map((a, i) => (a.kind === 'inv' && a.inv === id ? i : -1)).filter((i) => i >= 0); if (idx.length) out[id] = invInject(actuatorE[idx[0]], idx.map((i) => cmd[i]), meas[id]); }
          return out;
        };
        engineController = {
          id: 'rms-control-blocks', type: 'system', machines: ids, inverters: invIds, controlled: commandedIds, dt, implicit,
          /** Regime: o motor roda parado nas medidas iniciais até as saídas assentarem; elas têm de igualar o que o fluxo exige. */
          init(meas) {
            const expect = actuatorE.map((a) => expectedCmd(a, meas));
            let cmd = null, still = 0;
            const memory = made.runner.memory(), every = made.runner.period(), need = Math.max(10, (memory + 2) * every), limit = 4000 + 4 * need;
            // a fila de um atraso de N amostras com período de `every` passos só prova o regime depois de (N + 2)·every passos iguais
            try {
              for (let j = 0; j < limit && still < need; j++) {
                const next = made.runner.tick(0, j, values(meas)).map((v, i) => actuatorE[i].gain * v);
                still = cmd && next.every((v, i) => Math.abs(v - cmd[i]) <= 1e-10 * (1 + Math.abs(v))) ? still + 1 : 0;
                cmd = next;
              }
            } catch (e) { say('rms-control-engine', { component: actuatorE[0].id, reason: String(e.message ?? e) }); return null; }
            // a saída parada não prova o regime: uma não linearidade (zona morta, saturação) pode esconder um estado que ainda evolui; os estados também têm de estar parados
            if (still >= need) {
              // um estado que só decai (um transitório da partida ainda no fim, como o da PLL) assenta em algumas rodadas; um que deriva (integrador atrás de saturação) não
              let before = made.runner.snapshot(), moving = true;
              for (let round = 0; round < 12 && moving; round++) {
                let last = cmd;
                // estados e saídas são vigiados em TODA a janela da rodada (não só nas pontas): uma oscilação interna periódica pode voltar ao mesmo valor na ponta e ainda assim não ser regime
                if (before.some(Number.isNaN) || !cmd.every(Number.isFinite)) { say('rms-control-engine', { component: actuatorE[0].id, reason: 'estado ou saída não finito no começo da prova de regime (regime não provado)' }); return null; }
                const lo = before.slice(), hi = before.slice(), outLo = cmd.slice(), outHi = cmd.slice();
                try {
                  for (let j = 0; j < need; j++) {
                    last = made.runner.tick(0, limit + round * need + j, values(meas)).map((v, i) => actuatorE[i].gain * v);
                    const now = made.runner.snapshot();
                    if (now.length !== before.length) break;
                    // estado NaN (passa batido pelas comparações < e >) ou saída não finita nunca prova regime; estados podem guardar ±Infinity como marcadores de mínimo/máximo, por isso só NaN é vetado neles
                    if (now.some(Number.isNaN) || !last.every(Number.isFinite)) { say('rms-control-engine', { component: actuatorE[0].id, reason: 'estado ou saída não finito durante a prova de regime (regime não provado)' }); return null; }
                    now.forEach((v, i) => { if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; });
                    last.forEach((v, i) => { if (v < outLo[i]) outLo[i] = v; if (v > outHi[i]) outHi[i] = v; });
                  }
                } catch (e) { say('rms-control-engine', { component: actuatorE[0].id, reason: String(e.message ?? e) }); return null; }
                const after = made.runner.snapshot();
                // saídas e estados têm de ficar parados juntos: um estado oculto que atravessa uma zona morta muda a saída, e é a saída do fim que vale como condição inicial
                const wide = (a, b) => a.some((v, i) => v !== b[i] && !(Number.isFinite(v) && Number.isFinite(b[i]) && Math.abs(b[i] - v) <= 1e-9 * (1 + Math.abs(b[i]))));   // ±Infinity só vale como marcador igual; diferença com não finito é movimento
                moving = after.length !== before.length || wide(lo, hi) || wide(outLo, outHi);
                before = after; cmd = last;
              }
              if (moving) { say('rms-control-engine', { component: actuatorE[0].id, reason: 'há estados internos que ainda evoluem (um integrador atrás de zona morta ou saturação, por exemplo): regime não provado' }); return null; }
            }
            if (still < need) { say('rms-control-engine', { component: actuatorE[0].id, reason: `as saídas não assentaram em ${limit} passos (regime não provado)` }); return null; }
            const bad = cmd.findIndex((v, i) => !(Math.abs(v - expect[i]) <= 1e-6 * (1 + Math.abs(expect[i]))));
            if (bad >= 0) { say('rms-control-init-command', { component: actuatorE[bad].id, value: cmd[bad], expected: expect[bad], unit: actuatorE[bad].kind === 'inv' ? 'pu' : actuatorE[bad].kind === 'field' ? 'V' : 'N·m' }); return null; }
            apply(cmd, meas, true);
            if (implicit) { made.runner.defer(true); made.runner.begin(2); }   // a partir daqui o estado dos blocos avança no início do passo seguinte
            return [];
          },
          derive: () => ({ dx: [], efd: hold.efd, pm: hold.pm }),
          inject: () => injHold,
          tick: (t, meas) => { sample(t, Math.round(t / dt), meas); },
          /** Acoplamento implícito: início do instante de amostragem t (aplica o estado adiado do passo anterior). */
          begin: (t) => made.runner.begin(Math.round(t / dt)),
          /** Comandos das fontes com a medida `meas` do instante t (sem avançar estado): a rede os usa dentro da própria solução. */
          peek: (t, meas) => injectOf(made.runner.peek(t, values(meas)), meas),
        };
      }
    }
  }
  if (!blocks.length && !sensor.length && !actuator.length) return done(null);
  /* blocos */
  const nodes = [];
  for (const c of blocks) {
    const node = { id: c.id, type: c.type, c };
    if (c.type === 'constant') { const v = scalar(c.params.value); if (v === null) { say('rms-control-vector', { component: c.id }); continue; } node.value = [v]; node.out = c.ports.y; }
    else if (c.type === 'step') { const b = scalar(c.params.before, 0), a = scalar(c.params.after, 1); if (b === null || a === null) { say('rms-control-vector', { component: c.id }); continue; } Object.assign(node, { t0: num(c.params.t0), before: b, after: a, out: c.ports.y }); }
    else if (c.type === 'gain') { const K = c.params.K; if (Array.isArray(K) && toArr(K).length !== 1) { say('rms-control-vector', { component: c.id }); continue; } Object.assign(node, { k: toArr(K)[0], inp: [c.ports.u], out: c.ports.y }); }
    else if (c.type === 'sum') {
      const signs = String(c.params.signs ?? '++'), ins = sumInputs(c);
      if (c.params.over === 'elements' || signs.length !== ins.length) { say('rms-control-vector', { component: c.id }); continue; }
      Object.assign(node, { signs: [...signs].map((s) => (s === '-' ? -1 : 1)), inp: ins.map((k) => c.ports[k]), out: c.ports.y });
    } else if (c.type === 'saturation') {
      const lo = toArr(c.params.lower ?? -Infinity), hi = toArr(c.params.upper ?? Infinity);
      if (lo.length !== 1 || hi.length !== 1) { say('rms-control-vector', { component: c.id }); continue; }
      Object.assign(node, { lo: lo[0], hi: hi[0], inp: [c.ports.u], out: c.ports.y });
    } else if (c.type === 'integrator') {
      if (Number.isFinite(c.params.lower) || Number.isFinite(c.params.upper)) { say('rms-control-limits', { component: c.id }); continue; }
      Object.assign(node, { ki: num(c.params.ki, 1), inp: [c.ports.u], out: c.ports.y, n: 1 });
    } else if (c.type === 'tf') {
      let ss;
      try { ss = tf2ss(toArr(c.params.num), toArr(c.params.den)); } catch (e) { say('rms-control-tf', { component: c.id, reason: e.message }); continue; }
      let dc; try { const AB = ss.n ? msolve(ss.A, ss.B) : []; dc = ss.D - (ss.n ? ss.C[0].reduce((q, cj, j) => q + cj * AB[j][0], 0) : 0); } catch { say('rms-control-tf-origin', { component: c.id }); continue; }
      Object.assign(node, { ss, dc, inp: [c.ports.u], out: c.ports.y, n: ss.n });
    }
    if (node.out !== undefined) { produce(node.out, node); nodes.push(node); handled.add(c.id); }
  }
  for (const c of [...blocks]) if (!handled.has(c.id) && !diagnostics.some((d) => d.component === c.id)) say('rms-control-unsupported', { component: c.id, type: c.type });
  if (failed()) return done(null);
  if (!actuator.length) { say('rms-control-no-actuator'); return done(null); }
  for (const node of [...nodes, ...actuator]) for (const n of node.inp ?? []) if (!producer.has(n)) say('rms-control-open-input', { component: node.id, net: n });
  if (failed()) return done(null);

  /* estados */
  let nx = 0;
  for (const node of nodes) if (node.n) { node.off = nx; nx += node.n; }
  const integrators = nodes.filter((n) => n.type === 'integrator');

  /** Avalia o grafo: `mode` 'dc' (integradores em `z`, tf no regime) ou 'dyn' (estados `x`). Devolve valores por rede, derivadas e comandos. */
  function evaluate(t, x, sens, mode, z = []) {
    const value = new Map(), stack = new Set(), dx = new Array(nx).fill(0);
    const get = (netName) => {
      if (value.has(netName)) return value.get(netName);
      const node = producer.get(netName);
      if (stack.has(node.id)) { const e = new Error(node.id); e.code = 'loop'; throw e; }
      stack.add(node.id);
      let y;
      if (node.kind === 'speed') y = sens[node.machine].omega;
      else if (node.kind === 'voltage') y = sens[node.machine].vt;
      else if (node.type === 'constant') y = node.value[0];
      else if (node.type === 'step') y = t < node.t0 ? node.before : node.after;
      else if (node.type === 'gain') y = node.k * get(node.inp[0]);
      else if (node.type === 'sum') y = node.inp.reduce((s, n, i) => s + node.signs[i] * get(n), 0);
      else if (node.type === 'saturation') y = Math.min(node.hi, Math.max(node.lo, get(node.inp[0])));
      else if (node.type === 'integrator') y = mode === 'dc' ? z[integrators.indexOf(node)] : x[node.off];
      else { // tf
        const u = node.ss.D !== 0 || mode === 'dc' ? get(node.inp[0]) : null;
        y = mode === 'dc' ? node.dc * u : node.ss.C[0].reduce((s, cj, j) => s + cj * x[node.off + j], 0) + node.ss.D * (u ?? 0);
      }
      stack.delete(node.id); value.set(netName, y); return y;
    };
    for (const node of nodes) {   // derivadas
      if (node.type === 'integrator') dx[node.off] = node.ki * get(node.inp[0]);
      else if (node.type === 'tf' && node.n) {
        const u = get(node.inp[0]), { A, B } = node.ss;
        for (let i = 0; i < node.n; i++) dx[node.off + i] = A[i].reduce((s, a, j) => s + a * x[node.off + j], 0) + B[i][0] * u;
      }
    }
    const cmd = actuator.map((a) => a.gain * get(a.inp[0]));
    return { dx, cmd, value, get };
  }
  const sensorsOf = (meas) => Object.fromEntries([...machines.entries()].map(([id, v]) => { const m = meas[id]; return [id, { vt: m.vt * v.Vphase, omega: v.wm * (1 + m.speed) }]; }));
  const safe = (fn) => { try { return fn(); } catch (e) { if (e.code === 'loop') { say('rms-control-loop', { component: e.message }); return null; } throw e; } };

  const controller = {
    id: 'rms-control', type: 'system', machines: [...machines.keys()],
    breaks: nodes.filter((n) => n.type === 'step').map((n) => n.t0),   // o degrau é descontinuidade: o motor para nele (sem antecipar o comando novo)
    /** Estado inicial do regime: a saída de cada integrador resolve os comandos que o fluxo exige. */
    init(meas) {
      const sens = sensorsOf(meas), expect = actuator.map((a) => expectedCmd(a, meas));
      const N = integrators.length, resid = (z) => { const r = safe(() => evaluate(0, new Array(nx).fill(0), sens, 'dc', z)); return r && r.cmd.map((c, i) => c - expect[i]); };
      let z = new Array(N).fill(0), r = resid(z);
      if (!r) return null;
      if (N && N !== actuator.length) { say('rms-control-init-count', { count: N, actuators: actuator.length }); return null; }
      for (let it = 0; N && it < 30 && Math.max(...r.map(Math.abs)) > 1e-12 * (1 + Math.max(...expect.map(Math.abs))); it++) {
        const J = r.map(() => new Array(N).fill(0));
        for (let j = 0; j < N; j++) { const h = 1e-6 * (1 + Math.abs(z[j])), zp = z.slice(); zp[j] += h; const rp = resid(zp); r.forEach((_, i) => { J[i][j] = (rp[i] - r[i]) / h; }); }
        let d; try { d = msolve(J, r.map((v) => [v])).map((q) => q[0]); } catch { say('rms-control-init-singular'); return null; }
        z = z.map((v, i) => v - d[i]); r = resid(z);
      }
      const bad = r.findIndex((v, i) => Math.abs(v) > 1e-6 * (1 + Math.abs(expect[i])));
      if (bad >= 0) { say('rms-control-init-command', { component: actuator[bad].id, value: expect[bad] + r[bad], expected: expect[bad], unit: actuator[bad].kind === 'field' ? 'V' : 'N·m' }); return null; }
      // estados: integradores = z; tf = regime da entrada
      const x = new Array(nx).fill(0), full = safe(() => evaluate(0, x, sens, 'dc', z));
      if (!full) return null;
      for (const node of nodes) {
        if (node.type === 'integrator') x[node.off] = z[integrators.indexOf(node)];
        else if (node.type === 'tf' && node.n) { const u = full.get(node.inp[0]), s = msolve(node.ss.A, node.ss.B.map((b) => [-b[0] * u])); s.forEach((q, i) => { x[node.off + i] = q[0]; }); }
      }
      const e0 = safe(() => evaluate(0, x, sens, 'dyn'));
      if (!e0) return null;
      const scale = 1 + Math.max(...Object.values(sens).flatMap((q) => [Math.abs(q.vt), Math.abs(q.omega)]));
      for (const node of integrators) { const q = e0.dx[node.off] / node.ki; if (Math.abs(q) > 1e-6 * scale) { say('rms-control-reference', { component: node.id, value: q }); return null; } }
      return x;
    },
    derive(t, x, meas) {
      const e = evaluate(t, x, sensorsOf(meas), 'dyn'), efd = {}, pm = {};
      actuator.forEach((a, i) => { (a.kind === 'field' ? efd : pm)[a.machine] = commandOut(a, e.cmd[i], meas); });
      return { dx: e.dx, efd, pm };
    },
  };
  return done(controller);
}
