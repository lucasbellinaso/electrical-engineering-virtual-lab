/**
 * Conditioned subsystems (C8, docs/FAST-SIM.md): the blocks of a subsystem with `enable` and/or `trigger` run only when the gates above them allow.
 *
 * `enable` (C8a): the block runs while every enable signal above it is on (> 0.5). Off, it does not run and does not advance its state. A level is
 * effectively off when its own enable or the enable of any level above it is off (the levels inside a disabled subsystem do not run either).
 * Outputs: the outermost level that is off decides what is seen (by every consumer that runs: they are all outside it): `outputs=reset` reads 0,
 * `outputs=hold` keeps the value the signal had at the last committed step in which that level was effectively on (0 if it never was).
 * States: every level with `states=reset` that is effectively off brings the states of all the blocks inside it (nested ones included) back to their
 * initial condition, so the block starts again from it when it is re-enabled; a level with `states=hold` does not touch them. The reset is done at the
 * end of each disabled step; since the block does not run meanwhile, it is the same as doing it at the re-enabling instant. A block with its own sample
 * period that was reset and is re-enabled between two of its ticks produces nothing until its next tick: the value seen meanwhile is the one the gate
 * showed at the last disabled step (held, or 0), and at the tick it runs from the initial state. So a discrete output (`outputs=hold` keeps the rate)
 * still changes only at its ticks. The suspended period is not integrated again: the sample instants stay on the grid of the clock.
 *
 * `trigger` (C8b): the block runs once, at the step where the trigger signal has an accepted edge (`rising`, `falling` or `both`; the edge is seen on the
 * step grid, so two edges inside one step count once), and at the first step when `runAtStart` is set (a level already high at the start does not fire
 * otherwise). Between triggers the outputs are held and the block does not advance. With `enable` too, a trigger that comes while it is off is discarded
 * (no queue): the edge is still watched, so the first step after it is on does not see an old edge. Outputs are written in the same step, for the consumers.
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
 * @param {((c:object)=>boolean)|null} [tick]  for a block with its own sample period: whether the step is one of its ticks (null: no own period)
 */
export function gateBlock(B, pb, outs, sigs, reinit, triggers = new Map(), tick = null) {
  const gates = pb.gate.map((g) => {
    const s = sigs[g.sig];
    if (g.kind !== 'trigger') return { s, outputs: g.outputs, states: g.states };
    const key = `${g.sig}|${g.edge}|${g.runAtStart}`;
    if (!triggers.has(key)) triggers.set(key, newTrigger());
    return { s, trigger: triggers.get(key), edge: g.edge ?? 'rising', runAtStart: !!g.runAtStart };
  });
  // the enable levels from the outermost to the innermost (pb.gate lists the scopes from the block's own one outwards)
  const enables = gates.filter((g) => !g.trigger).reverse(), trigs = gates.filter((g) => g.trigger);
  const held = outs.map((o) => new Float64Array(o.length));   // trigger: the output of the last execution
  // per enable level: the value of the signal at the last committed step in which that level was effectively on (it and every level above it on)
  for (const g of enables) g.held = outs.map((o) => new Float64Array(o.length));
  const seen = outs.map((o) => new Float64Array(o.length));   // the committed value of the last step
  let restarted = false;   // reset while off and, with its own period, not yet run at a tick since it was re-enabled
  const ticks = (c) => !c?.stage && tick(c);
  const outermostOff = () => { for (let i = 0; i < enables.length; i++) if (!(enables[i].s[0] > 0.5)) return i; return -1; };
  /** An accepted edge at this step on every trigger above the block, from the level committed at the end of the last step (the first step: only runAtStart). */
  const fires = (c) => c?.onGrid !== false && trigs.every((g) => (g.trigger.prev === undefined ? g.runAtStart : edgeOf(g.edge, g.trigger.prev, g.s[0])));
  const W = { ...B };
  // a gated block is not pure: the prediction and localization paths would evaluate it ahead in shadow buffers, with the gates read from the real signals
  delete W.pure; delete W.breaks; delete W.extrap;
  // the held values are the committed ones: taken when the step is accepted (update), never in a provisional evaluation (dry pass, stage of a multi-stage rule, look-ahead)
  W.output = (state, ins, o, c) => {
    const m = outermostOff();
    if (m < 0) {
      // reset and re-enabled between two of its ticks: nothing produced yet, the last value seen stays until the tick
      if (restarted && tick && !ticks(c)) { for (let i = 0; i < o.length; i++) o[i].set(seen[i]); return; }
      if (!trigs.length || fires(c)) { B.output(state, ins, o, c); return; }
      for (let i = 0; i < o.length; i++) o[i].set(held[i]);
      return;
    }
    const g = enables[m];
    for (let i = 0; i < o.length; i++) { if (g.outputs === 'reset') o[i].fill(0); else o[i].set(g.held[i]); }
  };
  W.update = (state, ins, c) => {
    const m = outermostOff(), on = m < 0 ? enables.length : m;
    if (m < 0 && (!trigs.length || fires(c))) { B.update?.(state, ins, c); for (let i = 0; i < outs.length; i++) held[i].set(outs[i]); }
    for (let j = 0; j < on; j++) for (let i = 0; i < outs.length; i++) enables[j].held[i].set(outs[i]);   // the committed value seen at this step
    for (let i = 0; i < outs.length; i++) seen[i].set(outs[i]);
    if (m >= 0 && enables.slice(m).some((g) => g.states === 'reset')) { reinit(state); restarted = true; }   // the levels from the outermost off one inwards are all effectively off
    else if (m < 0 && (!tick || ticks(c))) restarted = false;
  };
  const runs = (c) => outermostOff() < 0 && (!trigs.length || fires(c));
  if (B.events) W.events = (state, samples, c, emit) => { if (runs(c)) B.events(state, samples, c, emit); };
  return W;
}

/** Called by the engine once per committed step, after the updates: the level of each trigger signal becomes the reference of the next step. */
export function commitTriggers(triggers, sigs) {
  for (const [key, t] of triggers) t.prev = sigs[Number(key.split('|')[0])][0];
}
