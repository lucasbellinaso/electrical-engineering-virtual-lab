// Accept parsed JSON so adapters work in Node and browser.
export function scipyRootCases(data) {
  const residuals={cos_menos_x:([x])=>[Math.cos(x)-x],raiz_de_2:([x])=>[x*x-2],
    rosenbrock_sistema:([x,y])=>[10*(y-x*x),1-x]};
  return data.problemas.filter(p=>Object.hasOwn(residuals,p.id)).map(p=>({
    id:p.id,x0:[...p.x0],expected:[...p.expected],residual:residuals[p.id],
    provenance:{...data.meta,fixture:'tests/fixtures/core-solvers.json'}}));
}
export function octaveDiscretizationCases(data) {
  return data.cases.map((c,i)=>({id:'octave-discretization-'+i,
    input:{num:[...c.num],den:[...c.den],T:c.T,T2:c.T2,method:c.method,Wc:c.Wc},
    expected:{numd:[...c.numd],dend:[...c.dend],numr:[...c.numr],denr:[...c.denr]},
    provenance:{generator:data.generator,octave:data.octave,control:data.control,fixture:'tests/fixtures/discretization-octave.json'}}));
}
