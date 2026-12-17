/** Research-only motor-speed extrapolation; returns source for a disposable engine copy. */
export function makeEngineVariant(source,mode){
 if(mode==='held')return source;
 if(mode!=='extrapolate')throw Error('invalid experimental mode');
 const target='const wmOf = (k) => (M ? ym[M.motors[k].wOut] : 0);';
 const replacement=`const wmSlope = new Float64Array(motors.length), wmBefore = new Float64Array(motors.length); let wmEpoch=0; const wmOf = (k,t=c.t) => M ? ym[M.motors[k].wOut] + wmSlope[k]*Math.max(0,Math.min(dtm,t-wmEpoch)) : 0;`;
 const replacements=[
  [target,replacement],
  ['motor.emf(mo.st, wmOf(k), c.prevDt)','motor.emf(mo.st, wmOf(k,tm), c.prevDt)'],
  ['motor.predictEmf(mo.st, mo.i, wmOf(k), dt, mo.future)','motor.predictEmf(mo.st, mo.i, wmOf(k,c.t+dt/2), dt, mo.future)'],
 ];
 for(const [a,b] of replacements){if(!source.includes(a))throw Error('engine hook changed: '+a);source=source.replace(a,b);}
 const flux='mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m), dt)';
 if(!source.includes(flux))throw Error('flux hook changed');source=source.replaceAll(flux,'mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m,c.t+dt/2), dt)');
 const stage='      st.m.step(xm, um, null, ym);';
 if(!source.includes(stage))throw Error('mechanical hook changed');
 source=source.replace(stage,`      for(let j=0;j<motors.length;j++) wmBefore[j]=ym[M.motors[j].wOut];\n${stage}\n      for(let j=0;j<motors.length;j++) wmSlope[j]=(ym[M.motors[j].wOut]-wmBefore[j])/dtm; wmEpoch=k*baseDt;`);
 return source;
}
