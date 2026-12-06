/**
 * Laço de simulação multitaxa (docs/FAST-SIM.md, seções 1 e 5).
 *
 * Por passo elétrico k (t = k·dt): (1) saídas dos blocos em ordem topológica; (2) registro (a cada `decimation`); (3) entradas das redes
 * (fontes no ponto médio t+dt/2, estados das chaves a partir dos sinais de porta) e atualização dos estados discretos dos blocos;
 * (4) passo exato da rede elétrica, sensores, fluxo/torque do motor, perdas dos IGBTs; (5) a cada `mechDecimation` passos, rede mecânica
 * com o torque médio; (6) a cada `thermalDecimation`, rede térmica com a potência média. Sensores devolvem o valor no fim do último passo
 * da sua rede (atraso de um passo da rede para os blocos).
 * @module fastsim/engine
 */
import { BLOCKS } from './blocks.js';
import { igbtConductionLoss, switchingEnergy } from './devices.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * @param {object} plan  saída de compileModel
 * @param {{scriptHost?:{call:Function}, onProgress?:(f:number)=>void, signal?:{aborted:boolean}}} [opts]
 * @returns {{t:Float64Array, signals:Record<string, Float64Array|Float64Array[]>, stats:object}}
 */
export function simulate(plan, { scriptHost, onProgress, signal } = {}) {
  const t0 = now();
  const { sim } = plan;
  const dt = sim.dt, N = Math.round(sim.tStop / dt), dec = Math.max(1, sim.decimation | 0);
  const mechDec = Math.max(1, sim.mechDecimation | 0), thDec = Math.max(1, sim.thermalDecimation | 0);
  const sigs = plan.signals.map((s) => new Float64Array(s.width));
  const c = { t: 0, k: 0, dt, dry: false };

  /* blocos */
  const inst = plan.blocks.map((b) => {
    const B = BLOCKS[b.type];
    const state = B.init(b.params, { id: b.id, dt, inW: b.inW, outW: b.outW, scriptHost, S0: b.S0 });
    return { B, state, ins: b.inSig.map((i) => sigs[i]), outs: b.outSig.map((i) => sigs[i]), type: b.type };
  }).filter((b) => b.type !== 'probe');
  const updaters = inst.filter((b) => b.B.update);

  /* redes */
  const E = plan.elec, M = plan.mech, T = plan.therm;
  const st = {};
  let xe, ue, ye, yePrev, sw, xm, um, ym, xt, ut, yt;
  if (E) {
    st.e = E.net.stepper(dt, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter });
    xe = E.net.x0(); ue = new Float64Array(E.net.nu); ye = new Float64Array(E.net.ny); yePrev = new Float64Array(E.net.ny);
    sw = new Uint8Array(E.net.switchIds.length);
  }
  const dtm = mechDec * dt, dtt = thDec * dt;
  if (M) { st.m = M.net.stepper(dtm, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter }); xm = M.net.x0(); um = new Float64Array(M.net.nu); ym = new Float64Array(M.net.ny); }
  if (T) { st.t = T.net.stepper(dtt, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter }); xt = T.net.x0(); ut = new Float64Array(T.net.nu); yt = new Float64Array(T.net.ny); }
  const motors = E ? E.motors.map((m) => ({ m, st: m.motor.initialState(), i: [0, 0, 0], te: 0 })) : [];
  const igbts = E ? E.igbts.map((q) => ({ q, e: 0, gPrev: 0, p: q.p, P: 0 })) : [];
  let teAcc = 0, teCount = 0;

  const evalSignals = () => { for (let i = 0; i < inst.length; i++) { const b = inst[i]; b.B.output(b.state, b.ins, b.outs, c); } };
  const fillElec = (t) => {
    const inp = E.inputs, tm = t + 0.5 * dt;
    for (let i = 0; i < inp.length; i++) {
      const s = inp[i];
      switch (s.kind) {
        case 'dc': ue[i] = s.value; break;
        case 'sine': ue[i] = s.amp * Math.sin(s.w * tm + s.ph) + s.off; break;
        case 'sig': ue[i] = sigs[s.sig][0]; break;
        default: break;
      }
    }
    for (let k = 0; k < motors.length; k++) {
      const mo = motors[k], e = mo.m.motor.emf(mo.st, wmOf(k));
      ue[mo.m.base] = e[0]; ue[mo.m.base + 1] = e[1]; ue[mo.m.base + 2] = e[2];
    }
    for (let k = 0; k < sw.length; k++) sw[k] = sigs[E.swSig[k]][0] > 0.5 ? 1 : 0;
  };
  const wmOf = (k) => (M ? ym[M.motors[k].wOut] : 0);
  const fillMech = () => {
    for (let i = 0; i < M.inputs.length; i++) {
      const s = M.inputs[i];
      um[i] = s.kind === 'dc' ? s.value : s.kind === 'sig' ? sigs[s.sig][0] : s.kind === 'motorTe' ? (teCount ? motors[s.m].teSum / teCount : 0) : 0;
    }
  };
  for (const mo of motors) mo.teSum = 0;
  const fillTherm = () => {
    for (let i = 0; i < T.inputs.length; i++) {
      const s = T.inputs[i];
      ut[i] = s.kind === 'dc' ? s.value : s.kind === 'ploss' ? igbts[s.q].P : 0;
    }
  };
  const readSensors = (list, y) => { for (let i = 0; i < list.length; i++) sigs[list[i].sig][0] = y[list[i].out]; };

  /* inicialização: passada seca para entradas em t=0 e saídas iniciais das redes */
  c.dry = true; c.k = 0; c.t = 0;
  evalSignals();
  c.dry = false;
  if (E) { fillElec(0); }
  if (M) { fillMech(); st.m.output(xm, um, ym); readSensors(M.sensors, ym); for (let k = 0; k < motors.length; k++) sigs[motors[k].m.wmSig][0] = ym[M.motors[k].wOut]; }
  if (T) { fillTherm(); st.t.output(xt, ut, yt); readSensors(T.sensors, yt); }
  if (E) { fillElec(0); st.e.output(xe, ue, ye, sw); readSensors(E.sensors, ye); yePrev.set(ye); for (let g = 0; g < igbts.length; g++) igbts[g].gPrev = sw[igbts[g].q.gate]; }

  /* registro */
  const nrec = Math.floor(N / dec) + 1;
  const tOut = new Float64Array(nrec);
  const recs = plan.records.map((r) => ({ r, arrs: Array.from({ length: r.width }, () => new Float64Array(nrec)) }));
  let nr = 0;

  const abortErr = () => Object.assign(new Error('simulação interrompida'), { code: 'FASTSIM_ABORTED' });
  const every = Math.max(1, Math.floor(N / 200));
  let lastProg = -1;
  for (let k = 0; k <= N; k++) {
    c.k = k; c.t = k * dt;
    if (k % 1024 === 0 && signal && signal.aborted) throw abortErr();
    if (onProgress && k % every === 0 && k !== lastProg) { lastProg = k; onProgress(k / N); }
    evalSignals();
    if (k % dec === 0) {
      tOut[nr] = c.t;
      for (let i = 0; i < recs.length; i++) { const { r, arrs } = recs[i], s = sigs[r.sig]; for (let j = 0; j < arrs.length; j++) arrs[j][nr] = s[j]; }
      nr++;
    }
    if (k === N) break;
    for (let i = 0; i < updaters.length; i++) { const b = updaters[i]; b.B.update(b.state, b.ins, c); }
    if (!E) continue;
    fillElec(c.t);
    yePrev.set(ye);
    st.e.step(xe, ue, sw, ye);
    readSensors(E.sensors, ye);
    // motores: torque e fluxo
    for (let m = 0; m < motors.length; m++) {
      const mo = motors[m], io = mo.m.iOut;
      mo.i[0] = ye[io[0]]; mo.i[1] = ye[io[1]]; mo.i[2] = ye[io[2]];
      const te = mo.m.motor.torque(mo.st, mo.i);
      mo.teSum += te; sigs[mo.m.teSig][0] = te;
      mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m), dt);
    }
    teCount++;
    // perdas dos IGBTs
    for (let g = 0; g < igbts.length; g++) {
      const q = igbts[g], i = ye[q.q.iOut], v = ye[q.q.vOut], ip = yePrev[q.q.iOut], vp = yePrev[q.q.vOut], gt = sw[q.q.gate];
      const cond = igbtConductionLoss(i, q.p);
      q.e += (cond.igbt + cond.diode) * dt;
      if (gt && !q.gPrev) { if (i > 0) q.e += switchingEnergy('on', vp, i, q.p); }
      else if (!gt && q.gPrev) { if (ip > 0) q.e += switchingEnergy('off', v, ip, q.p); }
      else if (ip < 0 && i > -1e-6 * q.p.Iref && !gt) q.e += switchingEnergy('rr', v, ip, q.p);
      q.gPrev = gt;
    }
    if (M && (k + 1) % mechDec === 0) {
      fillMech();
      st.m.step(xm, um, null, ym);
      readSensors(M.sensors, ym);
      for (let m = 0; m < motors.length; m++) { motors[m].teSum = 0; sigs[motors[m].m.wmSig][0] = ym[M.motors[m].wOut]; }
      teCount = 0;
    } else if (!M && (k + 1) % mechDec === 0) { teCount = 0; }
    if ((k + 1) % thDec === 0) {
      for (let g = 0; g < igbts.length; g++) { igbts[g].P = igbts[g].e / dtt; igbts[g].e = 0; sigs[igbts[g].q.plossSig][0] = igbts[g].P; }
      if (T) { fillTherm(); st.t.step(xt, ut, null, yt); readSensors(T.sensors, yt); }
    }
  }
  if (onProgress) onProgress(1);

  /* resultado */
  const signalsOut = {};
  const t = nr === nrec ? tOut : tOut.slice(0, nr);
  for (const { r, arrs } of recs) {
    const val = r.width === 1 ? arrs[0] : arrs;
    for (const n of r.names) signalsOut[n] = val;
  }
  let topologies = 0, hits = 0, misses = 0;
  for (const s of Object.values(st)) { const a = s.stats(); topologies += a.topologies; hits += a.cacheHits; misses += a.cacheMisses; }
  const scriptCalls = inst.reduce((a, b) => a + (b.type === 'script' ? b.state.calls : 0), 0);
  return { t, signals: signalsOut, stats: { steps: N, wallMs: now() - t0, topologies, cacheHits: hits, cacheMisses: misses, scriptCalls } };
}
