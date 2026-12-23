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
  if (gateOn && p.mos) return { igbt: i * i * rce, diode: 0 };   // MOSFET: com o gate ligado o canal conduz i < 0 (network.js, IGBTD sem reverseBlock): perda i²·rce
  // IGBT convencional: o canal bloqueia a corrente reversa e o diodo antiparalelo a conduz nos dois estados do gate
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
  const { Vref = 1, Iref = 1 } = p, b = (kind === 'on' ? p.bOn : kind === 'off' ? p.bOff : p.bRr) ?? 1;   // current exponent of each energy (default 1)
  return E * (Math.abs(v) / Vref) * (b === 1 ? Math.abs(i) / Iref : (Math.abs(i) / Iref) ** b);
}

/* ------------------- IGBT/MOSFET: dependência da temperatura de junção ------------------- */

/** Largura relativa do bin de quantização de Ron e Vf (1 %): Ron só muda a rede (e o cache de topologias) em múltiplos dela. */
export const THERMAL_BIN = 0.01;

/**
 * Parâmetros do dispositivo na temperatura de junção `Tj` (°C), linear em ΔT = Tj − Tref (docs/FAST-SIM.md seção 8):
 *   Ron(Tj) = Ron (1 + αR ΔT)  (também rce e rf),  Vce0(Tj) = Vce0 + kVce0 ΔT,  Vf(Tj) = Vf + kVf ΔT,  E(Tj) = E (1 + αE ΔT)  (Eon, Eoff, Err).
 * Os fatores da rede (Ron e Vf) são quantizados em bins relativos de `THERMAL_BIN`: `rBin = round(αR ΔT / bin)`, `vBin = round((Vf(Tj)/Vf − 1)/bin)`,
 * `fR = 1 + bin·rBin` (≥ 0,1), e os parâmetros de perda usam os mesmos fatores quantizados (consistência com a dissipação na rede); Vce0 e E usam o valor exato.
 * (`alphaRf`, `alphaEon`, `alphaEoff`, `alphaErr`, when present, are the coefficients of rf and of each energy on its own; `alphaE` is added to the three)
 * @param {{alphaR?:number, alphaRf?:number, kVce0?:number, kVf?:number, alphaE?:number, alphaEon?:number, alphaEoff?:number, alphaErr?:number, Tref?:number}} th  coeficientes (padrão 0 ⇒ sem dependência) e Tref (°C, padrão 25)
 * @param {object} p0  parâmetros nominais `{Vce0, rce, Vf, rf, Eon, Eoff, Err, Vref, Iref, ...}`  @param {number} Tj
 * @returns {{rBin:number, vBin:number, fR:number, p:object}}
 */
export function thermalParams(th, p0, Tj) {
  const dT = Tj - (th.Tref ?? 25);
  const rBin = Math.max(Math.round((th.alphaR ?? 0) * dT / THERMAL_BIN), Math.ceil(-0.9 / THERMAL_BIN));
  const fR = 1 + THERMAL_BIN * rBin;
  const vfT = Math.max(0, p0.Vf + (th.kVf ?? 0) * dT);
  const vBin = p0.Vf > 0 ? Math.max(Math.round((vfT / p0.Vf - 1) / THERMAL_BIN), -Math.floor(1 / THERMAL_BIN)) : 0;
  const fE = Math.max(0, 1 + (th.alphaE ?? 0) * dT), fEk = (a) => Math.max(0, 1 + ((th.alphaE ?? 0) + (a ?? 0)) * dT);
  const fRf = th.alphaRf === undefined ? fR : Math.max(0.1, 1 + th.alphaRf * dT);   // diode resistance (losses only): its own coefficient when there is one
  return {
    rBin, vBin, fR,
    p: { ...p0, Vce0: Math.max(0, (p0.Vce0 ?? 0) + (th.kVce0 ?? 0) * dT), rce: p0.rce * fR, rf: p0.rf * fRf, Vf: p0.Vf * (1 + THERMAL_BIN * vBin), Eon: p0.Eon * fEk(th.alphaEon), Eoff: p0.Eoff * fEk(th.alphaEoff), Err: p0.Err * fEk(th.alphaErr) },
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
 * Perdas no ferro (opcional, `Rc` > 0 Ω por fase): resistência equivalente em paralelo ao ramo de magnetização (forma "L" padrão do circuito equivalente),
 * isto é, entre as tensões do entreferro e a estrela. Estrutura por fase: terminal → Rs → Ls (dispersão do estator) → nó G; de G à estrela: Rc ∥ ramo
 * da máquina "pura" (Rs = 0, Ls = 0), cujo equivalente de Thévenin é R' = (Lm/Lrr)² Rr, L' = Lm Lr/Lrr (σ·Lss com Ls = 0) e a mesma fonte `e`.
 * A corrente do ramo da máquina i_m (não a do terminal) alimenta ψr e o torque; o fluxo e a fem não mudam de forma. Potência no ferro
 * Pfe = Σ_fases v_G²/Rc (v_G = tensão do entreferro); balanço: P_terminal = P_cobre + Pfe + Te ω_m + dW/dt. Sem `Rc` (0) vale o modelo acima.
 * Hipóteses: linear (sem saturação), Rc constante (sem dependência da frequência/fluxo), sequência zero ignorada (estrela isolada; a rede usa `rpar`
 * nos indutores para o nó de estrela flutuante). Fluxo ψr integrado por passo com i_s e we constantes (exato).
 * @param {{Rs:number, Rr:number, Ls:number, Lr:number, Lm:number, p:number, Rc?:number}} params
 */
export function createInductionMotor(params) {
  const { Rs, Rr, Ls, Lr, Lm, p } = params, Rc = params.Rc ?? 0;
  for (const [k, v] of Object.entries({ Rs, Rr, Ls, Lr, Lm, p })) {
    if (typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) throw new Error(`createInductionMotor: ${k} deve ser > 0`);
  }
  if (!Number.isInteger(p)) throw new Error('createInductionMotor: p (pares de polos) deve ser inteiro');
  if (typeof Rc !== 'number' || !Number.isFinite(Rc) || Rc < 0) throw new Error('createInductionMotor: Rc deve ser >= 0 (0 = sem perdas no ferro)');
  const Lss = Ls + Lm, Lrr = Lr + Lm;
  const sigma = 1 - (Lm * Lm) / (Lss * Lrr);
  const k = Lm / Lrr;
  const Req = Rs + k * k * Rr;
  const Leq = sigma * Lss;
  const a = Rr / Lrr;          // 1/τr
  const b = Lm * Rr / Lrr;     // ganho de i_s sobre ψr

  const clarke = (i) => [(2 / 3) * (i[0] - 0.5 * i[1] - 0.5 * i[2]), (i[1] - i[2]) / S3];

  return {
    params: { ...params }, Lss, Lrr, sigma, Req, Leq, Rc,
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
        if (Rc > 0) {   // terminal → Rs → Ls → G; G → estrela: Rc ∥ (R' → L' → e)
          const n0 = `${prefix}_s${ph}`, g = `${prefix}_g${ph}`;
          out.push({ id: `${prefix}_Rs${ph}`, kind: 'R', a: nodes[ph], b: n0, value: Rs });
          out.push({ id: `${prefix}_S${ph}`, kind: 'L', a: n0, b: g, value: Ls, i0: 0, rpar });
          out.push({ id: `${prefix}_Rc${ph}`, kind: 'R', a: g, b: star, value: Rc });
          out.push({ id: `${prefix}_R${ph}`, kind: 'R', a: g, b: n1, value: k * k * Rr });
          out.push({ id: `${prefix}_L${ph}`, kind: 'L', a: n1, b: n2, value: Lm * Lr / Lrr, i0: 0, rpar });
          out.push({ id: `${prefix}_E${ph}`, kind: 'V', a: n2, b: star, input: inputIndexBase + k2, gain: 1 });
          continue;
        }
        out.push({ id: `${prefix}_R${ph}`, kind: 'R', a: nodes[ph], b: n1, value: Req });
        out.push({ id: `${prefix}_L${ph}`, kind: 'L', a: n1, b: n2, value: Leq, i0: 0, rpar });
        out.push({ id: `${prefix}_E${ph}`, kind: 'V', a: n2, b: star, input: inputIndexBase + k2, gain: 1 });
      }
      return out;
    },
    /** Elementos cuja corrente é a do terminal (só com Rc > 0; `currentElements`, padrão `${prefix}_L<fase>`, é a do ramo da máquina). */
    terminalElements: Rc > 0 ? (prefix) => ['a', 'b', 'c'].map((ph) => `${prefix}_S${ph}`) : undefined,
    /** Tensões do entreferro (nós G − estrela) para Pfe = Σ v²/Rc; só com Rc > 0. */
    ironLoss: Rc > 0 ? { Rc, nodes: (prefix) => ['a', 'b', 'c'].map((ph) => ({ a: `${prefix}_g${ph}`, b: `${prefix}_n` })) } : undefined,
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
    predictEmf(state, iabc, wm, h, future) {
      const [da, db] = this.derivatives(state, iabc, wm);
      future.psia = state.psia + h * da;
      future.psib = state.psib + h * db;
      return this.emf(future, wm);
    },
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
 * Máquina síncrona de ímãs permanentes, em coordenadas de fase, com saliência opcional (Ld ≠ Lq) e perdas no ferro opcionais (Rc).
 * Ângulo elétrico θe = p θm + θ0 (estado, integrado com a velocidade mecânica); Park invariante em amplitude, eixo d no fluxo do ímã:
 *   id = (2/3) Σ i_k cos(θe − φ_k),  iq = −(2/3) Σ i_k sen(θe − φ_k),  φ = [0, 2π/3, −2π/3],  ωe = p ω_m
 * **Polos lisos (Ld = Lq = Ls):** v_k = Rs i_k + Ls di_k/dt + e_k, e_k = −λ ωe sen(θe − φ_k), Te = 1,5 p λ iq (potência: Σ e_k i_k = Te ω_m).
 * **Saliência:** ψ_d = Ld id + λ, ψ_q = Lq iq; v_d = Rs id + dψ_d/dt − ωe ψ_q, v_q = Rs iq + dψ_q/dt + ωe ψ_d;
 *   Te = 1,5 p [λ iq + (Ld − Lq) id iq]  (torque de relutância). Em αβ (Clarke invariante em amplitude, ψ = ψα + jψβ, i = iα + j iβ):
 *   ψ = L0 i + ΔL e^{j2θe} conj(i) + λ e^{jθe},   L0 = (Ld + Lq)/2,  ΔL = (Ld − Lq)/2.
 * "Tensão atrás da indutância média": a rede usa L0 por fase (constante, como nos polos lisos) e o termo de saliência entra como fonte de tensão
 *   e_sal = dψ_sal/dt = ΔL e^{j2θe} [ j 2ωe conj(i) + conj(di/dt) ]
 * calculada com a corrente do fim do passo anterior (atraso de um passo, como a fem do motor de indução) e di/dt ≈ (i_k − i_{k−1})/h (diferença para trás).
 * Estabilidade do acoplamento explícito (documentada em docs/FAST-SIM.md seção 8): o termo em di/dt dá a recorrência i_{k+1} − i_k = (…) − r (i_k − i_{k−1}), r = ΔL/L0,
 * de raízes 1 e −r, com |r| < 1 sempre (Ld, Lq > 0): estável para qualquer dt. O termo rotacional j 2ωe ΔL conj(i) é um acoplamento explícito (Euler direto num giro),
 * que amplifica por passo |1 + j x| com x = 2ωe r h e é amortecido por Rs: estável se h < Rs/(2 L0 ωe² r²) (aprox.; para r = 0 não há limite).
 * Perdas no ferro (opcional, `Rc` > 0 Ω por fase): resistência em paralelo ao ramo (L0 + fem), isto é, entre o nó depois de Rs (G) e a estrela (a "tensão do
 * entreferro" e = v − Rs i_s, que inclui a queda indutiva); Pfe = Σ v_G²/Rc, i_s = i_m + v_G/Rc. Torque e fluxo usam a corrente i_m do ramo da máquina.
 * **Campo externo** (`field = {Rf, Lf, Maf}`, máquina síncrona de rotor bobinado; `lambda` do ímã pode somar-se): o enrolamento de campo, no eixo d, tem resistência Rf, indutância
 *   própria Lf e indutância mútua de pico Maf com cada fase (Park invariante em amplitude: ψf = Lf if + 1,5 Maf id; ψ_k = … + Maf if cos(θe − φ_k)). O fluxo do ímã passa a
 *   λ_ef = λ + Maf if, de modo que as equações dq e o torque são as do ímã com λ → λ_ef (Te = 1,5 p [λ_ef iq + (Ld − Lq) id iq]) e aparecem as fem de transformação:
 *   no estator, e_k = −λ_ef ωe sen(θe − φ_k) + Maf (dif/dt) cos(θe − φ_k); no campo, e_f = 1,5 Maf did/dt (somada a Rf if + Lf dif/dt).
 *   **Na simulação** as fem da máquina com campo não usam derivadas atrasadas: `linkage(θ)` dá o fluxo que a rede não representa, N(θ)·i + Λ(θ), com i = [ia, ib, ic, if], e o motor de simulação acha a fem média do passo pela lei de
 *   Faraday, com as correntes do fim do passo (engine.js, `coupledEmf`). Com derivadas atrasadas a máquina divergia em polos salientes (Lq < 1,5 Maf²/Lf) e com capacitância nos terminais (cabo, linha π), pois o atraso é uma resistência
 *   negativa na ressonância. `emf` serve só para as saídas em t = 0.
 *   Em `emf` as derivadas são diferenças para trás, como a saliência. e_f usa did/dt da corrente de eixo d (e não a soma das di_k/dt mais o termo de
 *   rotação 1,5 Maf ωe iq, que se cancelam em regime e deixariam um erro de fase ωe·h): em regime senoidal equilibrado id é constante e e_f = 0 sem erro de passo. A criação exige
 *   κ² = 1,5 Maf²/(Ld Lf) < 1 (condição física de matriz de indutâncias definida positiva).
 * Hipóteses: sem saturação (Ld, Lq, Maf constantes), fluxo do ímã/campo senoidal, sem enrolamentos amortecedores, Rc constante; sequência zero ignorada (estrela isolada; `rpar` nos indutores).
 * @param {{Rs:number, Ls?:number, Ld?:number, Lq?:number, lambda:number, p:number, theta0?:number, Rc?:number, field?:{Rf:number, Lf:number, Maf:number}}} params
 *   `Ld`/`Lq` ausentes ou 0 valem `Ls`; se só um é dado, o outro vale `Ls`.
 */
export function createPmsm(params) {
  const { Rs, p } = params, lambda = params.lambda ?? 0, theta0 = params.theta0 ?? 0, Rc = params.Rc ?? 0, field = params.field ?? null;
  const Ld = params.Ld > 0 ? params.Ld : params.Ls, Lq = params.Lq > 0 ? params.Lq : params.Ls;
  for (const [n, v] of Object.entries({ Rs, p, Ld, Lq })) if (typeof v !== 'number' || !(v > 0)) throw new Error(`createPmsm: ${n === 'Ld' || n === 'Lq' ? `${n} (ou Ls)` : n} deve ser > 0`);
  if (!Number.isInteger(p)) throw new Error('createPmsm: p (pares de polos) deve ser inteiro');
  if (typeof lambda !== 'number' || !Number.isFinite(lambda)) throw new Error('createPmsm: lambda inválido');
  if (typeof Rc !== 'number' || !Number.isFinite(Rc) || Rc < 0) throw new Error('createPmsm: Rc deve ser >= 0 (0 = sem perdas no ferro)');
  if (field) {
    for (const [n, v] of Object.entries({ Rf: field.Rf, Lf: field.Lf })) if (typeof v !== 'number' || !(v > 0)) throw new Error(`createPmsm: ${n} do campo deve ser > 0`);
    if (typeof field.Maf !== 'number' || !Number.isFinite(field.Maf)) throw new Error('createPmsm: Maf inválido');
    if (!(1.5 * field.Maf * field.Maf < Ld * field.Lf)) throw new Error(`createPmsm: indutâncias incoerentes: 1,5·Maf² (${(1.5 * field.Maf * field.Maf).toPrecision(3)}) deve ser menor que Ld·Lf (${(Ld * field.Lf).toPrecision(3)})`);
  }
  const Maf = field ? field.Maf : 0;
  const L0 = 0.5 * (Ld + Lq), dL = 0.5 * (Ld - Lq), salient = dL !== 0;
  const PH = [0, 2 * Math.PI / 3, -2 * Math.PI / 3];
  const clarke = (i) => [(2 / 3) * (i[0] - 0.5 * i[1] - 0.5 * i[2]), (i[1] - i[2]) / S3];
  return {
    params: { ...params }, nph: 3, Ld, Lq, L0, dL, Rc, hasField: !!field,
    /** O motor avança θe (stepFlux) antes de calcular o torque: θe do fim do passo, como as correntes (reduz o erro de fase ωe·dt do torque). */
    lateTorque: true,
    initialState() { return { theta: theta0, ia: 0, ib: 0, dia: 0, dib: 0, idp: 0, did: 0, if: 0, dif: 0 }; },
    electricalElements(prefix, nodes, inputIndexBase, opts = {}) {
      const rpar = opts.rpar ?? 1e6, star = `${prefix}_n`, out = [];
      ['a', 'b', 'c'].forEach((ph, k) => {
        const n1 = `${prefix}_r${ph}`, n2 = `${prefix}_l${ph}`;
        out.push({ id: `${prefix}_R${ph}`, kind: 'R', a: nodes[ph], b: n1, value: Rs });
        if (Rc > 0) out.push({ id: `${prefix}_Rc${ph}`, kind: 'R', a: n1, b: star, value: Rc });
        out.push({ id: `${prefix}_L${ph}`, kind: 'L', a: n1, b: n2, value: L0, i0: 0, rpar });
        out.push({ id: `${prefix}_E${ph}`, kind: 'V', a: n2, b: star, input: inputIndexBase + k, gain: 1 });
      });
      if (field) {   // campo: Rf + Lf em série com a fem induzida (entrada 3), entre nodes.f e nodes.fn
        out.push({ id: `${prefix}_Rf`, kind: 'R', a: nodes.f, b: `${prefix}_rf`, value: field.Rf });
        out.push({ id: `${prefix}_Lf`, kind: 'L', a: `${prefix}_rf`, b: `${prefix}_lf`, value: field.Lf, i0: 0, rpar });
        out.push({ id: `${prefix}_Ef`, kind: 'V', a: `${prefix}_lf`, b: nodes.fn, input: inputIndexBase + 3, gain: 1 });
      }
      return out;
    },
    currentElements(prefix) { return [...['a', 'b', 'c'].map((ph) => `${prefix}_L${ph}`), ...(field ? [`${prefix}_Lf`] : [])]; },
    /** Elementos cuja corrente é a do terminal (só com Rc > 0: a corrente do terminal passa por Rs). */
    terminalElements: Rc > 0 ? (prefix) => [...['a', 'b', 'c'].map((ph) => `${prefix}_R${ph}`), ...(field ? [`${prefix}_Lf`] : [])] : undefined,
    ironLoss: Rc > 0 ? { Rc, nodes: (prefix) => ['a', 'b', 'c'].map((ph) => ({ a: `${prefix}_r${ph}`, b: `${prefix}_n` })) } : undefined,
    /** fem das fases para o passo seguinte, mantida constante nele: ângulo no ponto médio do passo, θe + ωe h/2 (`h` = passo elétrico; 0 se omitido). */
    emf(state, wm, h = 0) {
      const we = p * wm, th = state.theta + 0.5 * we * h, lam = lambda + Maf * state.if;
      const e = PH.map((f) => -lam * we * Math.sin(th - f) + (field ? Maf * state.dif * Math.cos(th - f) : 0));
      if (field) e.push(1.5 * Maf * state.did);   // fem induzida no campo pela corrente de eixo d do estator (derivada atrasada)
      if (!salient) return e;
      // e_sal = ΔL e^{j2θ} (j 2ωe conj(i) + conj(di/dt)),  w = wr + j wi
      const wr = 2 * we * state.ib + state.dia, wi = 2 * we * state.ia - state.dib;
      const c2 = Math.cos(2 * th), s2 = Math.sin(2 * th);
      const ea = dL * (c2 * wr - s2 * wi), eb = dL * (c2 * wi + s2 * wr);
      const out = [e[0] + ea, e[1] - 0.5 * ea + (S3 / 2) * eb, e[2] - 0.5 * ea - (S3 / 2) * eb];
      return field ? [...out, e[3]] : out;
    },
    /**
     * Fluxo concatenado que a rede não representa (nela ficam L0 por fase e Lf): `N` (4×4, por linhas) e `L` (4), com fluxo = N·[ia, ib, ic, if] + L no ângulo elétrico `th`. Só com campo externo.
     */
    linkage: field ? (th, N, L) => {
      const c2 = dL * Math.cos(2 * th), s2 = dL * Math.sin(2 * th);
      for (let k = 0; k < 3; k++) {
        const pa = Math.cos(PH[k]), pb = Math.sin(PH[k]), m = Math.cos(th - PH[k]);
        for (let j = 0; j < 3; j++) { const ca = (2 / 3) * Math.cos(PH[j]), cb = (2 / 3) * Math.sin(PH[j]); N[4 * k + j] = pa * (c2 * ca + s2 * cb) + pb * (s2 * ca - c2 * cb); }
        N[4 * k + 3] = Maf * m; N[12 + k] = Maf * m; L[k] = lambda * m;
      }
      N[15] = 0; L[3] = 0;
    } : undefined,
    /** θe ← θe + p ω_m h (ω_m constante no passo; exato), mantido em [0, 2π); guarda i e di/dt (diferença para trás) para a fem de saliência. */
    stepFlux(state, i, wm, h) {
      const t = (state.theta + p * wm * h) % (2 * Math.PI); state.theta = t < 0 ? t + 2 * Math.PI : t;
      if (salient) { const [ia, ib] = clarke(i); state.dia = (ia - state.ia) / h; state.dib = (ib - state.ib) / h; state.ia = ia; state.ib = ib; }
      if (field) {
        let id = 0; for (let k = 0; k < 3; k++) id += (2 / 3) * i[k] * Math.cos(state.theta - PH[k]);
        state.did = (id - state.idp) / h; state.idp = id;
        state.dif = (i[3] - state.if) / h; state.if = i[3];
      }
      return state;
    },
    torque(state, i) {
      let iq = 0, id = 0;
      for (let k = 0; k < 3; k++) { iq -= (2 / 3) * i[k] * Math.sin(state.theta - PH[k]); id += (2 / 3) * i[k] * Math.cos(state.theta - PH[k]); }
      return 1.5 * p * ((lambda + (field ? Maf * i[3] : 0)) * iq + (Ld - Lq) * id * iq);
    },
    angle(state) { return state.theta; },
  };
}
