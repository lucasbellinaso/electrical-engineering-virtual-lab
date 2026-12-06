/**
 * Bumped on every write of any {@link Resistor.conductance} (issue #890).
 * Stamp programs cache conductances in typed arrays and refill them only when
 * this changes, so the per-iteration kernel never chases device objects.
 */
let conductanceRevision = 0;
/** Current {@link conductanceRevision}: unchanged means no resistor conductance was written. */
export function resistorConductanceRevision() {
    return conductanceRevision;
}
export class Resistor {
    name;
    nodes;
    branchIndex;
    branches;
    isNonlinear = false;
    /** Effective DC resistance after temperature, `SCALE` and `M`. */
    resistance = 0;
    conductanceValue = 0;
    /** Effective AC conductance (ngspice RESacConduct) when `ac=` is given. */
    acConductance;
    nominalResistance;
    temperature = 27;
    modelWarnings;
    parameters;
    constructor(name, nodes, resistance, branchIndex, parameters = {}) {
        this.name = name;
        this.nodes = nodes;
        this.branchIndex = branchIndex;
        // Own copy: `.sens` perturbs the instance M and SCALE in place.
        this.parameters = { ...parameters };
        this.branches = branchIndex === undefined ? [] : [branchIndex];
        this.nominalResistance = resistance;
        if (parameters.warnings?.length)
            this.modelWarnings = parameters.warnings;
        this.applyTemperature();
    }
    /** Effective DC conductance, ngspice RESconduct = M / (R * factor * SCALE). */
    get conductance() {
        return this.conductanceValue;
    }
    set conductance(value) {
        this.conductanceValue = value;
        conductanceRevision++;
    }
    /** False when the instance sets `noisy=0`. */
    get noisy() {
        return this.parameters.noisy ?? true;
    }
    get flickerCoefficient() {
        return this.parameters.flickerCoefficient ?? 0;
    }
    get flickerExponent() {
        return this.parameters.flickerExponent ?? 1;
    }
    get flickerFrequencyExponent() {
        return this.parameters.flickerFrequencyExponent ?? 1;
    }
    get effectiveNoiseArea() {
        return this.parameters.effectiveNoiseArea ?? 1;
    }
    get hasAcResistance() {
        return this.parameters.acResistance !== undefined;
    }
    setParameter(value) {
        this.nominalResistance = value;
        this.applyTemperature();
    }
    getParameter() {
        return this.nominalResistance;
    }
    /** Instance parallel multiplier `M` (ngspice RESm). */
    get multiplier() {
        return this.parameters.multiplier ?? 1;
    }
    setMultiplier(value) {
        this.parameters.multiplier = value;
        this.applyTemperature();
    }
    /** Instance `SCALE` factor (ngspice RESscale). */
    get scale() {
        return this.parameters.scale ?? 1;
    }
    setScale(value) {
        this.parameters.scale = value;
        this.applyTemperature();
    }
    /** Set the circuit temperature (°C); an instance `TEMP` still overrides it. */
    setTemperature(value) {
        this.temperature = value;
        this.applyTemperature();
    }
    /** The circuit temperature (ngspice CKTtemp) in °C, ignoring instance `TEMP`/`DTEMP`. */
    getCircuitTemperature() {
        return this.temperature;
    }
    /**
     * Instance temperature in °C (ngspice REStemp + RESdtemp, restemp.c): the
     * instance `TEMP` if given, else the circuit temperature plus `DTEMP`. It
     * sets both the TC1/TC2/TCE resistance and the thermal noise (resnoise.c).
     */
    getTemperature() {
        const { temperature, deltaTemperature = 0 } = this.parameters;
        return temperature ?? this.temperature + deltaTemperature;
    }
    // ngspice-47 restemp.c RESupdate_conduct.
    applyTemperature() {
        const { tc1 = 0, tc2 = 0, tce, tnom = 27, multiplier = 1, scale = 1, acResistance } = this.parameters;
        const delta = this.getTemperature() - tnom;
        const factor = tce !== undefined
            ? Math.pow(1.01, tce * delta)
            : ((tc2 * delta) + tc1) * delta + 1;
        this.resistance = this.nominalResistance * factor * scale / multiplier;
        this.conductance = multiplier / (this.nominalResistance * factor * scale);
        this.acConductance = acResistance === undefined
            ? undefined
            : multiplier / (acResistance * factor * scale);
    }
    stamp(ctx) {
        this.stampWith(ctx, this.resistance, this.conductance);
    }
    /** AC, noise and pole-zero stamp: ngspice RESacload/RESpzLoad use the AC conductance. */
    stampSmallSignal(ctx) {
        if (this.acConductance === undefined) {
            this.stamp(ctx);
            return;
        }
        this.stampWith(ctx, 1 / this.acConductance, this.acConductance);
    }
    stampWith(ctx, resistance, g) {
        const [n1, n2] = this.nodes;
        if (this.branchIndex !== undefined) {
            const bi = ctx.numNodes + this.branchIndex;
            // Branch form: KCL includes I, while V(1) - V(2) = R * I.
            // Unlike a conductance stamp, this remains finite and exact at R = 0.
            if (n1 >= 0)
                ctx.stampG(n1, bi, 1);
            if (n2 >= 0)
                ctx.stampG(n2, bi, -1);
            if (n1 >= 0)
                ctx.stampG(bi, n1, 1);
            if (n2 >= 0)
                ctx.stampG(bi, n2, -1);
            ctx.stampG(bi, bi, -resistance);
            return;
        }
        if (n1 >= 0)
            ctx.stampG(n1, n1, g);
        if (n2 >= 0)
            ctx.stampG(n2, n2, g);
        if (n1 >= 0 && n2 >= 0) {
            ctx.stampG(n1, n2, -g);
            ctx.stampG(n2, n1, -g);
        }
    }
}
