// Research-only source transform. No production module or default is modified.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';

export function refineSource(source) {
  const replace = (from, to) => {
    if (source.split(from).length !== 2) throw Error(`research anchor changed: ${from.slice(0, 70)}`);
    source = source.replace(from, to);
  };
  replace('diodeSplit(mm, sample);', 'diodeSplit(mm, sample, t, u, start);');
  replace('    const locate = !!opts.locateDiodes && ndio > 0;', '    const locate = !!opts.locateDiodes && ndio > 0;\n    const researchStats = {trials:0,roots:0};');
  replace('stats() { return { topologies:', 'stats() { return { diodeRefinementTrials:researchStats.trials, diodeRefinementRoots:researchStats.roots, topologies:');
  replace('            if (m1 > 0) { mm = m1; detD = false; again = true; segSt.diodeSplits++; break; }', `            if (m1 === 0) {
              if (it >= maxSwitchIter) throw convergenceError('research zero-time batch', dt*start/nq);
              for (let k=0;k<ndio;k++) if(dForce[k]>=0) {diodeStates[k]=dForce[k];dForce[k]=-1;}
              if(sample) sample(dt*start/nq,false);
              continue;
            }
            if (m1 > 0) { mm = m1; detD = false; again = true; segSt.diodeSplits++; break; }`);
  // Use the same scalar propagator for accepted fractional intervals.
  replace('          if (mm === nq) { ad = t.Ad;', `          if (locate && nx===1 && mm!==nq) {
            xn[0]=scalarZoh(t,xs[0],u,h);
          } else {
          if (mm === nq) { ad = t.Ad;`);
  replace('          if (sample) sample(dt * (start + mm) / nq, true);', `          }
          if (sample) sample(dt * (start + mm) / nq, true);`);
  const begin = source.indexOf('    function diodeSplit(mm, sample) {');
  const end = source.indexOf('    /** Avança', begin);
  if (begin < 0 || end < 0) throw Error('diodeSplit research anchor changed');
  source = source.slice(0, begin) + `
    function scalarZoh(topology,x,u,h) {
      const a=topology.cont.A[0][0], row=topology.cont.B[0];
      let forcing=row[nu];
      for(let j=0;j<nu;j++) forcing+=row[j]*u[j];
      return Math.exp(a*h)*x+forcing*(a===0?h:Math.expm1(a*h)/a);
    }
    // Trial topology and initial continuous state remain fixed. No lookup,
    // hysteresis, hooks, losses or accepted-state writes inside root trials.
    function diodeSplit(mm, sample, topology, u, start) {
      const timeTol = opts.refineTimeTol ?? 1e-13;
      const maxIter = opts.refineMaxIter ?? 80;
      if (!(timeTol > 0 && Number.isFinite(timeTol)) || !Number.isInteger(maxIter) || maxIter < 1)
        throw new RangeError('invalid research refinement options');
      const roots = [];
      const trialX = new Float64Array(nx), trialY = new Float64Array(ny);
      const savedU = Array.from(u);
      const evalAt = (q, d, on, threshold) => {
        researchStats.trials++;
        if (sample) sample(dt * (start + q / 2) / nq, false);
        if (nx===1) {
          trialX[0]=scalarZoh(topology,xs[0],u,dt*q/nq);
        } else {
        let Ad = [], Bd = [];
        const cache = topology.trialCache ??= new Map();
        const hit = cache.get(q);
        if (hit) ({Ad,Bd}=hit);
        else {
          if (nx) ({Ad, Bd} = c2d(topology.cont.A, topology.cont.B, dt * q / nq));
          if (cache.size >= 64) cache.delete(cache.keys().next().value);
          cache.set(q,{Ad,Bd});
        }
        for (let i = 0; i < nx; i++) {
          let v = Bd[i][nu];
          for (let j = 0; j < nx; j++) v += Ad[i][j] * xs[j];
          for (let j = 0; j < nu; j++) v += Bd[i][j] * u[j];
          trialX[i] = v;
        }
        }
        if (sample) sample(dt * (start + q) / nq, true);
        evalRows(topology, trialX, u, trialY);
        return on ? threshold - d.sign * trialY[d.cur] : d.sign * trialY[d.volt] - threshold;
      };
      try {
        for (let k = 0; k < ndio; k++) {
          const d = dioOut[k], on = !!diodeStates[k];
          if (d.sw >= 0 && swNorm[d.sw] || !on && d.thy >= 0 && !gateThy[d.thy]) continue;
          const threshold = on ? d.ih : dvf[k], magTol = on ? tolI : tolV;
          let a = 0, b = mm;
          let ga = on ? threshold - d.sign*y0[d.cur] : d.sign*y0[d.volt] - threshold;
          let gb = on ? threshold - d.sign*y1[d.cur] : d.sign*y1[d.volt] - threshold;
          if (!(ga <= magTol && gb > magTol)) continue;
          // A tiny violation tolerated at the previous endpoint is already on
          // the outgoing side. Commit at this start, without a zero-length step.
          if (ga >= 0) { roots.push({k,a:0,b:0}); continue; }
          let converged = false, probe = NaN;
          for (let it = 0; it < maxIter; it++) {
            if ((b-a)*dt/nq <= timeTol && gb <= magTol) { converged = true; break; }
            let q = a - ga*(b-a)/(gb-ga);
            // Verify the other side of a near-root estimate, never infer it.
            if (probe > a && probe < b) q = probe;
            probe = NaN;
            if (it%4 === 3 || !(q>a && q<b)) q=(a+b)/2;
            if (!(q > a && q < b)) break;
            const g = evalAt(q, d, on, threshold);
            if (!Number.isFinite(g)) throw Error('nonfinite research diode guard');
            const delta = Math.min(timeTol*nq/dt*.45, .4*magTol*(b-a)/(gb-ga));
            if (Math.abs(g)<=magTol) probe=q+(g>0?-delta:delta);
            if (g > 0) { b = q; gb = g; } else { a = q; ga = g; }
          }
          if (!converged) {
            const error = new Error('research diode bracket failed: '+dioList[k].id);
            error.code = 'DIODE_REFINEMENT_FAILED';
            error.bracket = {a:dt*a/nq,b:dt*b/nq,ga,gb};
            throw error;
          }
          roots.push({k, a, b});
        }
      } finally { for (let j=0; j<u.length; j++) u[j]=savedU[j]; }
      if (!roots.length) return -1;
      researchStats.roots += roots.length;
      const best = Math.min(...roots.map(r=>r.b));
      // Group only overlapping uncertainty intervals at the earliest boundary.
      // Near-but-distinct roots remain separate (no arbitrary time hysteresis).
      for (const r of roots) if (r.a <= best && r.b >= best)
        dForce[r.k] = diodeStates[r.k] ? 0 : 1;
      return best;
    }
` + source.slice(end);
  replace('      itTot += settleBoundary(u, y1, dt * (start + mm) / nq);', `      // Commit the batch only after the shortened interval was recomputed.
      let committed = false;
      for (let k=0; k<ndio; k++) if (dForce[k]>=0) {
        diodeStates[k]=dForce[k]; dForce[k]=-1; committed=true;
      }
      if (committed) evalOut(lookup(), xn, u, y1);
      itTot += settleBoundary(u, y1, dt * (start + mm) / nq);`);
  return source;
}

export async function loadVariant() {
  const original = new URL('../../../assets/js/fastsim/network.js', import.meta.url);
  const temporary = new URL(`network-research-${randomUUID()}.js`, original);
  writeFileSync(temporary, refineSource(readFileSync(original, 'utf8')));
  try { return await import(pathToFileURL(fileURLToPath(temporary)).href); }
  finally { unlinkSync(temporary); }
}
