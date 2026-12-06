export class Inductor {
    name;
    nodes;
    branchIndex;
    inductance;
    ic;
    unitInductance;
    multiplier;
    scale;
    branches;
    isNonlinear = false;
    constructor(name, nodes, branchIndex, inductance, ic, 
    /** One element's inductance before the instance m (ngspice INDinduct). */
    unitInductance = inductance, 
    /** Instance parallel multiplier `m` (ngspice INDm), already folded into `inductance`. */
    multiplier = 1, 
    /** Instance `SCALE` factor (ngspice INDscale), already folded into both values. */
    scale = 1) {
        this.name = name;
        this.nodes = nodes;
        this.branchIndex = branchIndex;
        this.inductance = inductance;
        this.ic = ic;
        this.unitInductance = unitInductance;
        this.multiplier = multiplier;
        this.scale = scale;
        this.branches = [branchIndex];
    }
    setParameter(value) {
        this.inductance = value;
    }
    getParameter() {
        return this.inductance;
    }
    stamp(ctx) {
        const [nPlus, nMinus] = this.nodes;
        const bi = ctx.numNodes + this.branchIndex;
        // KCL: branch current enters positive node, leaves negative
        if (nPlus >= 0)
            ctx.stampG(nPlus, bi, 1);
        if (nMinus >= 0)
            ctx.stampG(nMinus, bi, -1);
        // Branch equation: V(+) - V(-) = L * dI/dt
        // For DC (static stamp): V(+) - V(-) = 0 (short circuit)
        if (nPlus >= 0)
            ctx.stampG(bi, nPlus, 1);
        if (nMinus >= 0)
            ctx.stampG(bi, nMinus, -1);
    }
    stampDynamic(ctx) {
        const bi = ctx.numNodes + this.branchIndex;
        // Branch equation dynamic part: -L * dI/dt term
        ctx.stampC(bi, bi, -this.inductance);
    }
}
