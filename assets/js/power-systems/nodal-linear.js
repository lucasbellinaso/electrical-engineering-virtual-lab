/** Shared complex nodal elimination with completely specified ideal voltage
 * terminals and specified current injections at remaining terminals. */
import * as c from '../core/complex.js';
import { csolve } from '../core/cmatrix.js';
export function multiplyComplexVector(A,v){
  return A.map(row=>row.reduce((s,x,k)=>c.add(s,c.mul(x,v[k])),c.make()));
}
export function requireReferenceIslands(ids,edges,fixedBuses){
  const adj=ids.map(()=>[]);
  for(const {f,t} of edges){adj[f].push(t);adj[t].push(f);}
  const reached=new Set(fixedBuses),q=[...reached];
  for(let k=0;k<q.length;k++)for(const i of adj[q[k]])if(!reached.has(i)){reached.add(i);q.push(i);}
  if(reached.size!==ids.length)throw new RangeError('Island without fixed voltage: '+ids.filter((_,i)=>!reached.has(i)).join(', '));
}
export function solveFixedVoltages(Y,voltage,I,solverOptions){
  const V=voltage.slice(),known=[],free=[];
  V.forEach((v,i)=>(v===null?free:known).push(i));
  if(free.length){
    const rhs=free.map(i=>[known.reduce((r,j)=>c.sub(r,c.mul(Y[i][j],V[j])),I[i])]);
    const x=csolve(free.map(i=>free.map(j=>Y[i][j])),rhs,solverOptions);
    free.forEach((i,k)=>V[i]=x[k][0]);
  }
  const net=multiplyComplexVector(Y,V);
  return {V,net,residual:free.reduce((r,i)=>Math.max(r,c.abs(c.sub(net[i],I[i]))),0)};
}
