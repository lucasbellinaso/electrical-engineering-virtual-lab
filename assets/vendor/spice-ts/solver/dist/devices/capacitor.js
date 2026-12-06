/**
 * Bumped on every write of any {@link Capacitor.capacitance} (issue #890).
 * Stamp programs cache capacitances in typed arrays and refill them only when
 * this changes, so the per-iteration kernel never chases device objects.
 */
let capacitanceRevision = 0;
/** Current {@link capacitanceRevision}: unchanged means no capacitor capacitance was written. */
export function capacitorCapacitanceRevision() {
    return capacitanceRevision;
}
export class Capacitor {
    name;
    nodes;
    ic;
    unitCapacitance;
    multiplier;
    scale;
    branches = [];
    isNonlinear = false;
    capacitanceValue = 0;
    constructor(name, nodes, capacitance, ic, 
    /** One element's capacitance before the instance m (ngspice CAPcapac). */
    unitCapacitance = capacitance, 
    /** Instance parallel multiplier `m` (ngspice CAPm), already folded into `capacitance`. */
    multiplier = 1, 
    /** Instance `SCALE` factor (ngspice CAPscale), already folded into both values. */
    scale = 1) {
        this.name = name;
        this.nodes = nodes;
        this.ic = ic;
        this.unitCapacitance = unitCapacitance;
        this.multiplier = multiplier;
        this.scale = scale;
        this.capacitance = capacitance;
    }
    get capacitance() {
        return this.capacitanceValue;
    }
    set capacitance(value) {
        this.capacitanceValue = value;
        capacitanceRevision++;
    }
    setParameter(value) {
        this.capacitance = value;
    }
    getParameter() {
        return this.capacitance;
    }
    stamp(_ctx) {
        // Capacitor has no DC conductance (open circuit at DC)
    }
    stampDynamic(ctx) {
        const [n1, n2] = this.nodes;
        const c = this.capacitance;
        if (n1 >= 0)
            ctx.stampC(n1, n1, c);
        if (n2 >= 0)
            ctx.stampC(n2, n2, c);
        if (n1 >= 0 && n2 >= 0) {
            ctx.stampC(n1, n2, -c);
            ctx.stampC(n2, n1, -c);
        }
    }
}
