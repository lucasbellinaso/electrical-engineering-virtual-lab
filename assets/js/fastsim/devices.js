/**
 * Modelos auxiliares de dispositivos do simulador rápido (docs/FAST-SIM.md, seção 8).
 * @module fastsim/devices
 */

/* ------------------------------ IGBT: perdas ------------------------------ */

/**
 * Perda de condução instantânea (W) para a corrente i (A). i >= 0 passa pelo IGBT (c→e), i < 0 pelo diodo.
 * IGBT: p = i (Vce0 + rce i); diodo: p = |i| (Vf + rf |i|).
 * @param {number} i @param {{Vce0?:number, rce?:number, Vf?:number, rf?:number}} [p]
 * @returns {{igbt:number, diode:number}}
 */
export function igbtConductionLoss(i, p = {}) {
  const { Vce0 = 0, rce = 0, Vf = 0, rf = 0 } = p;
  if (i >= 0) return { igbt: i * (Vce0 + rce * i), diode: 0 };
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
