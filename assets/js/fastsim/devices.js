/**
 * Modelos auxiliares de dispositivos do simulador rápido (docs/FAST-SIM.md, seção 8).
 * @module fastsim/devices
 */

/* ------------------------------ IGBT: perdas ------------------------------ */

/**
 * Perda de condução instantânea (W) para a corrente i (A). i >= 0 passa pelo IGBT (c→e), i < 0 pelo diodo.
 * IGBT: p = i (Vce0 + rce i); diodo: p = |i| (Vf + rf |i|).
 * Gate ligado e i < 0 (MOSFET ou IGBT): a rede IGBTD conduz pelo canal (Ron nos dois sentidos, diodo fora), então a perda é i²·rce
 * (MOSFET: Vce0 = 0, rce = Ron). Gate desligado: o diodo (Vf, rf) conduz i < 0. Ver docs/FAST-SIM.md seção 8.
 * @param {number} i @param {{Vce0?:number, rce?:number, Vf?:number, rf?:number, mos?:boolean}} [p] @param {boolean} [gateOn]
 * @returns {{igbt:number, diode:number}}
 */
export function igbtConductionLoss(i, p = {}, gateOn = false) {
  const { Vce0 = 0, rce = 0, Vf = 0, rf = 0 } = p;
  if (i >= 0) return { igbt: i * (Vce0 + rce * i), diode: 0 };
  if (gateOn) return { igbt: i * i * rce, diode: 0 };   // com o gate ligado a rede conduz i < 0 pelo canal Ron (network.js, IGBTD): perda i²·rce, também no IGBT
  const a = -i;
  return { igbt: 0, diode: a * (Vf + rf * a) };
}

/**
 * Energia de comutação (J) escalada linearmente: E = E_kind (|v|/Vref)(|i|/Iref).
 * @param {'on'|'off'|'rr'} kind  Eon, Eoff ou Err (recuperação reversa do diodo)
 * @param {number} v tensão bloqueada (V) @param {number} i corrente comutada (A)
 * @param {{Eon?:number, Eoff?:number, Err?:number, Vref?:number, Iref?:number}} p
 */
export function switchingEnergy(kind, v, i, p) {
  const E = kind === 'on' ? p.Eon : kind === 'off' ? p.Eoff : kind === 'rr' ? p.Err : undefined;
  if (E === undefined) { if (kind !== 'on' && kind !== 'off' && kind !== 'rr') throw new Error(`switchingEnergy: tipo '${kind}' inválido`); return 0; }
  const { Vref = 1, Iref = 1 } = p;
  return E * (Math.abs(v) / Vref) * (Math.abs(i) / Iref);
}

/* ------------------- IGBT/MOSFET: dependência da temperatura de junção ------------------- */

/** Largura relativa do bin de quantização de Ron e Vf (1 %): Ron só muda a rede (e o cache de topologias) em múltiplos dela. */
export const THERMAL_BIN = 0.01;

/**
 * Parâmetros do dispositivo na temperatura de junção `Tj` (°C), linear em ΔT = Tj − Tref (docs/FAST-SIM.md seção 8):
 *   Ron(Tj) = Ron (1 + αR ΔT)  (também rce e rf),  Vce0(Tj) = Vce0 + kVce0 ΔT,  Vf(Tj) = Vf + kVf ΔT,  E(Tj) = E (1 + αE ΔT)  (Eon, Eoff, Err).
 * Os fatores da rede (Ron e Vf) são quantizados em bins relativos de `THERMAL_BIN`: `rBin = round(αR ΔT / bin)`, `vBin = round((Vf(Tj)/Vf − 1)/bin)`,
 * `fR = 1 + bin·rBin` (≥ 0,1), e os parâmetros de perda usam os mesmos fatores quantizados (consistência com a dissipação na rede); Vce0 e E usam o valor exato.
 * @param {{alphaR?:number, kVce0?:number, kVf?:number, alphaE?:number, Tref?:number}} th  coeficientes (padrão 0 ⇒ sem dependência) e Tref (°C, padrão 25)
 * @param {object} p0  parâmetros nominais `{Vce0, rce, Vf, rf, Eon, Eoff, Err, Vref, Iref, ...}`  @param {number} Tj
 * @returns {{rBin:number, vBin:number, fR:number, p:object}}
 */
export function thermalParams(th, p0, Tj) {
  const dT = Tj - (th.Tref ?? 25);
  const rBin = Math.max(Math.round((th.alphaR ?? 0) * dT / THERMAL_BIN), Math.ceil(-0.9 / THERMAL_BIN));
  const fR = 1 + THERMAL_BIN * rBin;
  const vfT = Math.max(0, p0.Vf + (th.kVf ?? 0) * dT);
  const vBin = p0.Vf > 0 ? Math.max(Math.round((vfT / p0.Vf - 1) / THERMAL_BIN), -Math.floor(1 / THERMAL_BIN)) : 0;
  const fE = Math.max(0, 1 + (th.alphaE ?? 0) * dT);
  return {
    rBin, vBin, fR,
    p: { ...p0, Vce0: Math.max(0, (p0.Vce0 ?? 0) + (th.kVce0 ?? 0) * dT), rce: p0.rce * fR, rf: p0.rf * fR, Vf: p0.Vf * (1 + THERMAL_BIN * vBin), Eon: p0.Eon * fE, Eoff: p0.Eoff * fE, Err: p0.Err * fE },
  };
}

/* ------------------------- Motor de indução (αβ) ------------------------- */

const S3 = Math.sqrt(3);

/**
 * Motor de indução trifásico, modelo "tensão atrás da indutância transitória" no referencial estacionário αβ
 * (Clarke invariante em amplitude: x_α = 2/3 (a − b/2 − c/2), x_β = (b − c)/√3).
 *
 * Com Lss = Ls+Lm, Lrr = Lr+Lm, σ = 1 − Lm²/(Lss·Lrr), ψr = fluxo rotórico (complexo ψα+jψβ), we = p·ω_mec:
 *   v_s = R_eq i_s + L_eq di_s/dt + e,   R_eq = Rs + (Lm/Lrr)² Rr,   L_eq = σ Lss
 *   e = (Lm/Lrr)(−(Rr/Lrr) + j we) ψr
 *   dψr/dt = −(Rr/Lrr) ψr + j we ψr + (Lm Rr/Lrr) i_s
 *   Te = 1,5 p (Lm/Lrr)(ψα iβ − ψβ iα)
 * Hipóteses: linear (sem saturação), sem perdas no ferro, sequência zero ignorada (estrela isolada; a rede usa `rpar`
 * nos indutores para o nó de estrela flutuante). Fluxo ψr integrado por passo com i_s e we constantes (exato).
 * @param {{Rs:number, Rr:number, Ls:number, Lr:number, Lm:number, p:number}} params
 */
export function createInductionMotor(params) {
  const { Rs, Rr, Ls, Lr, Lm, p } = params;
  for (const [k, v] of Object.entries({ Rs, Rr, Ls, Lr, Lm, p })) {
    if (typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) throw new Error(`createInductionMotor: ${k} deve ser > 0`);
  }
  const Lss = Ls + Lm, Lrr = Lr + Lm;
  const sigma = 1 - (Lm * Lm) / (Lss * Lrr);
  const k = Lm / Lrr;
  const Req = Rs + k * k * Rr;
  const Leq = sigma * Lss;
  const a = Rr / Lrr;          // 1/τr
  const b = Lm * Rr / Lrr;     // ganho de i_s sobre ψr

  const clarke = (i) => [(2 / 3) * (i[0] - 0.5 * i[1] - 0.5 * i[2]), (i[1] - i[2]) / S3];

  return {
    params: { ...params }, Lss, Lrr, sigma, Req, Leq,
    /** @returns {{psia:number, psib:number}} fluxo rotórico nulo */
    initialState() { return { psia: 0, psib: 0 }; },
    /**
     * Elementos de rede: 3 ramos R–L–V em série de a/b/c ao nó de estrela `${prefix}_n`. As fontes V (ids
     * `${prefix}_Ea/b/c`) são entradas inputIndexBase..+2, devendo receber `emf(state, wm)`. Correntes de fase:
     * elementos `${prefix}_La/b/c` (sonda 'i'). `rpar` (padrão 1e6 Ω) nos L fixa a soma de correntes do nó flutuante.
     * @param {string} prefix @param {{a:string,b:string,c:string}} nodes @param {number} inputIndexBase
     * @param {{rpar?:number}} [opts]
     */
    electricalElements(prefix, nodes, inputIndexBase, opts = {}) {
      const rpar = opts.rpar ?? 1e6, star = `${prefix}_n`, out = [];
      for (const [k2, ph] of ['a', 'b', 'c'].entries()) {
        const n1 = `${prefix}_r${ph}`, n2 = `${prefix}_l${ph}`;
        out.push({ id: `${prefix}_R${ph}`, kind: 'R', a: nodes[ph], b: n1, value: Req });
        out.push({ id: `${prefix}_L${ph}`, kind: 'L', a: n1, b: n2, value: Leq, i0: 0, rpar });
        out.push({ id: `${prefix}_E${ph}`, kind: 'V', a: n2, b: star, input: inputIndexBase + k2, gain: 1 });
      }
      return out;
    },
    /** Força contraeletromotriz [ea,eb,ec] (V) para o fluxo e a velocidade mecânica wm (rad/s). */
    emf(state, wm) {
      const we = p * wm;
      const ea = k * (-a * state.psia - we * state.psib);
      const eb = k * (-a * state.psib + we * state.psia);
      return [ea, -0.5 * ea + (S3 / 2) * eb, -0.5 * ea - (S3 / 2) * eb];
    },
    /** dψr/dt = [dψα, dψβ] para correntes iabc e wm. */
    derivatives(state, iabc, wm) {
      const [ia, ib] = clarke(iabc), we = p * wm;
      return [-a * state.psia - we * state.psib + b * ia, -a * state.psib + we * state.psia + b * ib];
    },
    /** Integra ψr por h (exato com i_s e we constantes; atualiza `state` in place). */
    stepFlux(state, iabc, wm, h) {
      const [ia, ib] = clarke(iabc), we = p * wm;
      // ψ(h) = E ψ0 + b (E − 1)/λ i, λ = −a + j we, E = e^{λh}
      const m = Math.exp(-a * h), c = Math.cos(we * h), s = Math.sin(we * h);
      const Er = m * c, Ei = m * s;
      const den = a * a + we * we;                       // |λ|²
      // (E−1)/λ = (E−1) conj(λ)/|λ|², conj(λ) = −a − j we
      const nr = Er - 1, ni = Ei;
      const gr = (nr * -a + ni * we) / den, gi = (ni * -a - nr * we) / den;
      const pa = state.psia, pb = state.psib;
      state.psia = Er * pa - Ei * pb + b * (gr * ia - gi * ib);
      state.psib = Er * pb + Ei * pa + b * (gr * ib + gi * ia);
      return state;
    },
    /** Torque eletromagnético (N·m). */
    torque(state, iabc) {
      const [ia, ib] = clarke(iabc);
      return 1.5 * p * k * (state.psia * ib - state.psib * ia);
    },
  };
}

/* ------------------------------ Máquina CC ------------------------------ */

/**
 * Máquina CC de ímã permanente / excitação constante. Armadura: v = Ra i + La di/dt + e, e = k ω (V), Te = k i (N·m), mesma constante k
 * (V·s/rad = N·m/A, sem perdas mecânicas internas além de J e B do eixo). Mesma interface das máquinas trifásicas (`nph` = 1 fase).
 * @param {{Ra:number, La:number, k:number}} params
 */
export function createDcMachine(params) {
  const { Ra, La, k } = params;
  for (const [n, v] of Object.entries({ Ra, La })) if (typeof v !== 'number' || !(v > 0)) throw new Error(`createDcMachine: ${n} deve ser > 0`);
  if (typeof k !== 'number' || !Number.isFinite(k)) throw new Error('createDcMachine: k inválido');
  return {
    params: { ...params }, nph: 1,
    initialState() { return {}; },
    /** Ramo R–L–V em série entre `nodes.a` e `nodes.b`; fonte V (`${prefix}_E`) = entrada inputIndexBase (receber emf). Corrente: `${prefix}_L`. */
    electricalElements(prefix, nodes, inputIndexBase) {
      const n1 = `${prefix}_r`, n2 = `${prefix}_l`;
      return [
        { id: `${prefix}_R`, kind: 'R', a: nodes.a, b: n1, value: Ra },
        { id: `${prefix}_L`, kind: 'L', a: n1, b: n2, value: La, i0: 0 },
        { id: `${prefix}_E`, kind: 'V', a: n2, b: nodes.b, input: inputIndexBase, gain: 1 },
      ];
    },
    currentElements(prefix) { return [`${prefix}_L`]; },
    emf(state, wm) { return [k * wm]; },
    stepFlux() {},
    torque(state, i) { return k * i[0]; },
  };
}

/* ------------------------------ PMSM ------------------------------ */

/**
 * Máquina síncrona de ímãs permanentes (polos lisos: Ld = Lq = Ls, fluxo dos ímãs λ senoidal, sem amortecimento nem saturação), em coordenadas
 * de fase. Por fase: v_k = Rs i_k + Ls di_k/dt + e_k, com ângulo elétrico θe = p θm + θ0 (estado, integrado com a velocidade mecânica):
 *   e_k = −λ ωe sen(θe − φ_k),  φ = [0, 2π/3, −2π/3],  ωe = p ω_m
 *   Te = 1,5 p λ iq,  iq = −(2/3) Σ i_k sen(θe − φ_k)   (Park invariante em amplitude, eixo d no fluxo do ímã; id = (2/3) Σ i_k cos(θe − φ_k))
 * (potência: Σ e_k i_k = 1,5 λ ωe iq = Te ω_m). Sequência zero ignorada (estrela isolada; `rpar` nos indutores).
 * @param {{Rs:number, Ls:number, lambda:number, p:number, theta0?:number}} params
 */
export function createPmsm(params) {
  const { Rs, Ls, lambda, p } = params, theta0 = params.theta0 ?? 0;
  for (const [n, v] of Object.entries({ Rs, Ls, p })) if (typeof v !== 'number' || !(v > 0)) throw new Error(`createPmsm: ${n} deve ser > 0`);
  if (typeof lambda !== 'number' || !Number.isFinite(lambda)) throw new Error('createPmsm: lambda inválido');
  const PH = [0, 2 * Math.PI / 3, -2 * Math.PI / 3];
  return {
    params: { ...params }, nph: 3,
    initialState() { return { theta: theta0 }; },
    electricalElements(prefix, nodes, inputIndexBase, opts = {}) {
      const rpar = opts.rpar ?? 1e6, star = `${prefix}_n`, out = [];
      ['a', 'b', 'c'].forEach((ph, k) => {
        const n1 = `${prefix}_r${ph}`, n2 = `${prefix}_l${ph}`;
        out.push({ id: `${prefix}_R${ph}`, kind: 'R', a: nodes[ph], b: n1, value: Rs });
        out.push({ id: `${prefix}_L${ph}`, kind: 'L', a: n1, b: n2, value: Ls, i0: 0, rpar });
        out.push({ id: `${prefix}_E${ph}`, kind: 'V', a: n2, b: star, input: inputIndexBase + k, gain: 1 });
      });
      return out;
    },
    currentElements(prefix) { return ['a', 'b', 'c'].map((ph) => `${prefix}_L${ph}`); },
    emf(state, wm) { const we = p * wm; return PH.map((f) => -lambda * we * Math.sin(state.theta - f)); },
    /** θe ← θe + p ω_m h (ω_m constante no passo; exato), mantido em [0, 2π). */
    stepFlux(state, i, wm, h) { const t = (state.theta + p * wm * h) % (2 * Math.PI); state.theta = t < 0 ? t + 2 * Math.PI : t; return state; },
    torque(state, i) { let iq = 0; for (let k = 0; k < 3; k++) iq -= (2 / 3) * i[k] * Math.sin(state.theta - PH[k]); return 1.5 * p * lambda * iq; },
    angle(state) { return state.theta; },
  };
}
