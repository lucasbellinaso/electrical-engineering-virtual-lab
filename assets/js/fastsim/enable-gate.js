/**
 * Enabled subsystems (C8a, docs/FAST-SIM.md): the blocks of a subsystem with `enable` run only while every enable signal above them is on (> 0.5).
 * Off, the block does not run and does not advance its state: its outputs keep the last value they had while on (`outputs=hold`) or read 0
 * (`outputs=reset`), and its state is kept (`states=hold`) or goes back to its initial condition (`states=reset`). The suspended period is not
 * integrated again: the sample instants stay on the grid of the clock, so the block takes up its own clock when it is on again.
 * The wrapper keeps the contract of the block (same functions, the events only while on), so the engine, the edge localization and the
 * schedule read it as any other block. No DOM, no engine state.
 * @module fastsim/enable-gate
 */

/**
 * @param {object} B       the block type of BLOCKS
 * @param {{gate:{sig:number, outputs:string, states:string}[]}} pb  the plan block (`gate`: enable signals of its scope and of the scopes that hold it)
 * @param {Float64Array[]} outs  the output signals of the block
 * @param {Float64Array[]} sigs  all the signals of the run
 * @param {(state:object)=>void} reinit  puts a state back to its initial condition
 */
export function gateBlock(B, pb, outs, sigs, reinit) {
  const gates = pb.gate.map((g) => ({ s: sigs[g.sig], outputs: g.outputs, states: g.states }));
  const held = outs.map((o) => new Float64Array(o.length));
  const off = () => gates.filter((g) => !(g.s[0] > 0.5));   // the gates that are off now
  const W = { ...B };
  // a gated block is not pure: the prediction and localization paths would evaluate it ahead in shadow buffers, with the gate read from the real signals
  delete W.pure; delete W.breaks; delete W.extrap;
  // `held` is the committed value: it is taken when the step is accepted (update), never in a provisional evaluation (dry pass, stage of a multi-stage rule, look-ahead)
  W.output = (state, ins, o, c) => {
    const down = off();
    if (!down.length) { B.output(state, ins, o, c); return; }
    const zero = down.some((g) => g.outputs === 'reset');
    for (let i = 0; i < o.length; i++) { if (zero) o[i].fill(0); else o[i].set(held[i]); }
  };
  W.update = (state, ins, c) => {
    const down = off();
    if (!down.length) { B.update?.(state, ins, c); for (let i = 0; i < outs.length; i++) held[i].set(outs[i]); return; }
    if (down.some((g) => g.states === 'reset')) reinit(state);
  };
  if (B.events) W.events = (state, samples, c, emit) => { if (!off().length) B.events(state, samples, c, emit); };
  return W;
}
