/**
 * Conditioned subsystems (C8, docs/FAST-SIM.md): the blocks of a subsystem with `enable` and/or `trigger` run only when the gates above them allow.
 *
 * `enable` (C8a): the block runs while every enable signal above it is on (> 0.5). Off, it does not run and does not advance its state: its outputs keep
 * the last value they had while on (`outputs=hold`) or read 0 (`outputs=reset`), and its state is kept (`states=hold`) or goes back to its initial
 * condition (`states=reset`). The suspended period is not integrated again: the sample instants stay on the grid of the clock.
 *
 * `trigger` (C8b): the block runs once, at the step where the trigger signal has an accepted edge (`rising`, `falling` or `both`; the edge is seen on the
 * step grid, so two edges inside one step count once), and at the first step when `runAtStart` is set (a level already high at the start does not fire
 * otherwise). Between triggers the outputs are held and the block does not advance. With `enable` too, a trigger that comes while it is off is discarded
 * (no queue): the edge is still watched, so the first step after it is on does not see an old edge. Outputs are written in the same step, for the consumers.
 *
 * A block with its own sample period inside a triggered subsystem (C8c) takes the trigger as its clock: it samples once at each accepted edge, whatever the
 * period `Ts` it carries (the `Ts` is the period its equations use: the one of the origin of the trigger, or the number written).
 *
 * The wrapper keeps the contract of the block (same functions, the events only while running), so the engine, the edge localization and the
 * schedule read it as any other block. No DOM, no engine state.
 * @module fastsim/enable-gate
 */

/** Shared state of one trigger signal: its level at the end of the last committed step (undefined before the first step). */
export const newTrigger = () => ({ prev: undefined });

const edgeOf = (edge, prev, now) => {
  const was = prev > 0.5, is = now > 0.5;
  return edge === 'both' ? was !== is : edge === 'falling' ? was && !is : !was && is;
};

/**
 * @param {object} B       the block type of BLOCKS
 * @param {{gate:{sig:number, kind?:string, outputs?:string, states?:string, edge?:string, runAtStart?:boolean}[]}} pb  the plan block
 * @param {Float64Array[]} outs  the output signals of the block
 * @param {Float64Array[]} sigs  all the signals of the run
 * @param {(state:object)=>void} reinit  puts a state back to its initial condition
 * @param {Map<string,object>} triggers  the shared trigger states, by signal and rule (the engine commits them once per step: commitTriggers)
 */
export function gateBlock(B, pb, outs, sigs, reinit, triggers = new Map()) {
  const gates = pb.gate.map((g) => {
    const s = sigs[g.sig];
    if (g.kind !== 'trigger') return { s, outputs: g.outputs, states: g.states };
    const key = `${g.sig}|${g.edge}|${g.runAtStart}`;
    if (!triggers.has(key)) triggers.set(key, newTrigger());
    return { s, trigger: triggers.get(key), edge: g.edge ?? 'rising', runAtStart: !!g.runAtStart };
  });
  const enables = gates.filter((g) => !g.trigger), trigs = gates.filter((g) => g.trigger);
  const held = outs.map((o) => new Float64Array(o.length));
  const down = () => enables.filter((g) => !(g.s[0] > 0.5));   // the enable gates that are off now
  /** An accepted edge at this step on every trigger above the block, from the level committed at the end of the last step (the first step: only runAtStart). */
  const fires = (c) => c?.onGrid !== false && trigs.every((g) => (g.trigger.prev === undefined ? g.runAtStart : edgeOf(g.edge, g.trigger.prev, g.s[0])));
  const W = { ...B };
  // a gated block is not pure: the prediction and localization paths would evaluate it ahead in shadow buffers, with the gates read from the real signals
  delete W.pure; delete W.breaks; delete W.extrap;
  // `held` is the committed value: it is taken when the step is accepted (update), never in a provisional evaluation (dry pass, stage of a multi-stage rule, look-ahead)
  W.output = (state, ins, o, c) => {
    const off = down();
    if (!off.length && (!trigs.length || fires(c))) { if (state?.clock?.trig) state.clock.due = true; B.output(state, ins, o, c); return; }
    const zero = off.some((g) => g.outputs === 'reset');
    for (let i = 0; i < o.length; i++) { if (zero) o[i].fill(0); else o[i].set(held[i]); }
  };
  W.update = (state, ins, c) => {
    const off = down();
    if (!off.length && (!trigs.length || fires(c))) { if (state?.clock?.trig) state.clock.due = true; B.update?.(state, ins, c); for (let i = 0; i < outs.length; i++) held[i].set(outs[i]); return; }
    if (off.some((g) => g.states === 'reset')) reinit(state);
  };
  if (B.events) W.events = (state, samples, c, emit) => { if (!down().length && (!trigs.length || fires(c))) B.events(state, samples, c, emit); };
  return W;
}

/** Called by the engine once per committed step, after the updates: the level of each trigger signal becomes the reference of the next step. */
export function commitTriggers(triggers, sigs) {
  for (const [key, t] of triggers) t.prev = sigs[Number(key.split('|')[0])][0];
}
