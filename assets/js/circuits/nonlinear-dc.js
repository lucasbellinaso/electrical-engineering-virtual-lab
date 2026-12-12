/**
 * Nonlinear DC operating point (diodes, level-1 MOSFETs, Ebers-Moll BJTs + R L V I + dependent sources) by damped Newton-Raphson on the MNA system.
 * Unknowns x = [node voltages; branch currents of V/L]. Linear part: G x = b (assembled once).
 * Each diode k (v = x_p - x_n, current i(v) from anode p to cathode n) is linearised at v0:
 *   i(v) ~ g v + Ieq,  g = di/dv(v0),  Ieq = i(v0) - g v0
 * and stamped as conductance g between p,n plus RHS b_p -= Ieq, b_n += Ieq. Newton: solve the
 * linearised system, then limit each junction voltage (limitJunction) before relinearising.
 * Convergence (iteration > 1, no limiting): |dx_i| <= tol_i + reltol |x_i|, tol = vntol (nodes) or abstol (branches).
 * Fallbacks (standard homotopies): gmin stepping (node-to-ground shunt 1e-2 ... 1e-12, then 0, warm
 * started) and source stepping (independent sources scaled s: 0 -> 1, adaptive step).
 * Behavioral E/G expressions undefined at the start (RangeError: SQRT/LN domain, undefined derivative, division by zero,
 * ATAN2(0,0), non-finite) stop that Newton run with reason 'behavioral-domain'. Only then a staged seed is built (behavioral
 * sources at their zero placeholders, then enabled as their expressions become defined) and the full Newton restarts from
 * it; the homotopies follow if needed. If nothing converges, a RangeError with code BEHAVIORAL_DOMAIN reports source, line,
 * function message and node voltages of the first and of the seed diagnostics. Converging circuits never take this path.
 * A MOSFET (drain d, gate g, source s; id from d to s) is linearised at (vgs0, vds0):
 *   id ~ gm vgs + gds vds + Ieq,  Ieq = id0 - gm vgs0 - gds vds0
 * and stamped on rows d (+) and s (-) with columns d (gds), g (gm), s (-(gm+gds)); RHS b_d -= Ieq, b_s += Ieq. vgs and vds of the next
 * iterate are step-limited (limitFetVoltage) before relinearising.
 * A BJT (collector c, base b, emitter e) is linearised at (vbe0, vbc0): each terminal current i_k (ic, ib, ie = -(ic+ib), entering the terminal)
 * is i_k0 + a_k,be dvbe + a_k,bc dvbc; with vbe = V_b - V_e and vbc = V_b - V_c row k gets +(a_be + a_bc) on column b, -a_be on e, -a_bc on c
 * and RHS -ieq_k, ieq_k = i_k0 - a_be vbe0 - a_bc vbc0. Both junction voltages are limited (limitJunction, on the NPN-equivalent voltage).
 * The sparsity pattern is fixed: diode and MOSFET stamp positions exist as structural entries via placeholder
 * cards (nonlinear-netlist.js), so numeric refactorisation reuses the symbolic analysis.
 */
import {switchEval} from './switch-model.js';
import {parseLinearNetlist,assembleParsedLinearNetlist,solveLinearDC,componentCurrent} from './linear-netlist.js';
import {parseNetlist} from './nonlinear-netlist.js';
import {parseBehavioralExpression} from './behavioral-expression.js';
import {diodeEval,junctionVcrit,limitJunction,limitDiodeVoltage,DIODE_DEFAULTS} from './diode-model.js';
import {mosfetEval,limitFetVoltage} from './mosfet-model.js';
import {bjtEval,bjtVcrit,bjtBaseResistance,BJT_DEFAULTS,bjtBiasInDomain,hasGummelPoon} from './bjt-model.js';
import {createSparseFactorization} from '../core/sparse.js';

export const NONLINEAR_DC_DEFAULTS=Object.freeze({reltol:1e-3,vntol:1e-6,abstol:1e-12,gmin:1e-12,maxIter:100,gminStepping:false,sourceStepping:false});
function normalizeOptions(o={}){
  if(o===null||typeof o!=='object')throw new TypeError('options must be an object');
  const r={...NONLINEAR_DC_DEFAULTS,...o};
  for(const k of ['reltol','vntol','abstol'])if(typeof r[k]!=='number'||!(r[k]>0)||!Number.isFinite(r[k]))throw new RangeError(`options.${k} must be a finite number > 0`);
  if(typeof r.gmin!=='number'||!(r.gmin>=0)||!Number.isFinite(r.gmin))throw new RangeError('options.gmin must be a finite number >= 0');
  if(!Number.isInteger(r.maxIter)||r.maxIter<1)throw new RangeError('options.maxIter must be an integer >= 1');
  r.gminStepping=Boolean(r.gminStepping);r.sourceStepping=Boolean(r.sourceStepping);
  return r;
}
const find=(G,col,row)=>{for(let p=G.colPtr[col];p<G.colPtr[col+1];p++)if(G.rowIndex[p]===row)return p;return -1;};

/**
 * @param {string|object} input netlist text or the result of parseNetlist
 * @param {{reltol?:number,vntol?:number,abstol?:number,gmin?:number,maxIter?:number,gminStepping?:boolean,sourceStepping?:boolean,firstLineIsTitle?:boolean}} [options]
 * @returns {{converged:boolean,reason:string,iterations:number,x:Float64Array,nodes:object[],nodeVoltages:object,branchCurrents:object,
 *   components:object[],diodes:{name:string,v:number,i:number,g:number}[],
 *   mosfets:{name:string,vgs:number,vds:number,id:number,gm:number,gds:number,region:string}[],
 *   bjts:{name:string,vbe:number,vbc:number,vce:number,ic:number,ib:number,ie:number,gm:number,region:string}[],residual:number,maxKclResidual:number,
 *   maxVoltageConstraintResidual:number,powerBalanceError:number,history:{iter:number,maxDx:number,limited:boolean,phase:string}[]}}
 */
export function solveNonlinearDC(input,options={}){
  const opt=normalizeOptions(options);
  const parsed=typeof input==='string'?parseNetlist(input,{firstLineIsTitle:options.firstLineIsTitle??true}):input;
  if(!parsed||typeof parsed.linearText!=='string'||!Array.isArray(parsed.diodes)||(parsed.mosfets!==undefined&&!Array.isArray(parsed.mosfets))||(parsed.bjts!==undefined&&!Array.isArray(parsed.bjts)))throw new TypeError('Expected netlist text or parseNetlist() result');
  // Zero-valued behavioral placeholders do not define the real DC topology;
  // their analytic Jacobian is assembled with the first Newton matrix below.
  if(!(parsed.behavioralSources?.length))solveLinearDC(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const linear=parseLinearNetlist(parsed.linearText,{firstLineIsTitle:parsed.firstLineIsTitle});
  const preliminaryBranches=linear.components.filter(c=>['V','L','E','H'].includes(c.type)).map(c=>c.name),preBranchIndex=new Map(preliminaryBranches.map((n,i)=>[n.toLowerCase(),i]));
  const preliminaryNodes=new Map(linear.nodes.map((n,i)=>[n.toLowerCase(),i])),preN=linear.nodes.length,structuralEntries=[];
  const behavioral=(parsed.behavioralSources??[]).map(source=>{
    const ast=parseBehavioralExpression(source.expression),p=preliminaryNodes.get(source.p)??-1,n=preliminaryNodes.get(source.n)??-1;
    const row=source.type==='E'?preN+preBranchIndex.get(source.name.toLowerCase()):-1;
    for(const node of ast.nodes){const col=preliminaryNodes.get(node);if(col===undefined)continue;if(source.type==='E')structuralEntries.push([row,col]);else{if(p>=0)structuralEntries.push([p,col]);if(n>=0)structuralEntries.push([n,col]);}}
    return {...source,ast,p,n,row};
  });
  const sys=assembleParsedLinearNetlist(linear,{structuralEntries});
  const N=sys.nodes.length,size=N+sys.branches.length,nodeIndex=new Map(sys.nodes.map((n,i)=>[n.toLowerCase(),i]));
  const G=sys.G,base=Float64Array.from(G.values),b=Float64Array.from(sys.b);
  let fact=null; // defer numeric factorization until behavioral Jacobians have been stamped
  const diodes=parsed.diodes.map(d=>{
    const p=nodeIndex.get(d.anode)??-1,n=nodeIndex.get(d.cathode)??-1;
    const bv=d.bv??0,ibv=d.ibv??DIODE_DEFAULTS.ibv,nbv=d.nbv??DIODE_DEFAULTS.nbv,par={diodeModel:d.diodeModel,vf:d.vf,ron:d.ron,vz:d.vz,Is:d.Is,n:d.n,isr:d.isr??0,nr:d.nr??DIODE_DEFAULTS.nr,Vt:DIODE_DEFAULTS.Vt,gmin:opt.gmin,bv,ibv,nbv};
    const k={name:d.name,p,n,par,nVt:d.n*DIODE_DEFAULTS.Vt,nBVt:nbv*DIODE_DEFAULTS.Vt,vcrit:junctionVcrit(d.Is,d.n,DIODE_DEFAULTS.Vt),bv,vcritRev:bv>0?junctionVcrit(ibv,nbv,DIODE_DEFAULTS.Vt):undefined,
      pp:p>=0?find(G,p,p):-1,nn:n>=0?find(G,n,n):-1,pn:p>=0&&n>=0?find(G,n,p):-1,np:p>=0&&n>=0?find(G,p,n):-1};
    // remove the 1 S placeholder resistor stamp from the linear base values
    if(k.pp>=0)base[k.pp]-=1;if(k.nn>=0)base[k.nn]-=1;if(k.pn>=0)base[k.pn]+=1;if(k.np>=0)base[k.np]+=1;
    return k;
  });
  const diag=Array.from({length:N},(_,i)=>find(G,i,i));
  // MOSFETs: remove the placeholder stamps (R__ds 1 S d-s, G__ gate 1 S: d,s <- g,s, optional R__ bulk 1 S b-s) from the linear base values.
  const idx=name=>nodeIndex.get(String(name).toLowerCase())??-1;
  const subtract=(row,col,v)=>{if(row>=0&&col>=0){const k=find(G,col,row);if(k>=0)base[k]-=v;}};
  const fets=(parsed.mosfets??[]).map(m=>{
    const d=idx(m.drain),g=idx(m.gate),s=idx(m.source),bk=idx(m.bulk);
    subtract(d,d,1);subtract(s,s,1);subtract(d,s,-1);subtract(s,d,-1);          // R__ds
    subtract(d,g,1);subtract(d,s,-1);subtract(s,g,-1);subtract(s,s,1);           // G__ gate: d,s <- (g - s)
    if(m.placeholders.bulk){subtract(bk,bk,1);subtract(s,s,1);subtract(bk,s,-1);subtract(s,bk,-1);}
    const at=(row,col)=>row>=0&&col>=0?find(G,col,row):-1;
    return {name:m.name,d,g,s,par:{type:m.type,vto:m.vto,kp:m.kp,lambda:m.lambda,w:m.w,l:m.l,fetModel:m.fetModel,labThreshold:m.labThreshold,labK:m.labK,gmin:opt.gmin},
      dd:at(d,d),dg:at(d,g),ds:at(d,s),sd:at(s,d),sg:at(s,g),ss:at(s,s)};
  });
  // BJTs: remove the three 1 S placeholder resistors (b-e, b-c, c-e) from the linear base values; remember all nine stamp positions.
  const bjtList=(parsed.bjts??[]).map(q=>{
    const c=idx(q.collector),bb=idx(q.base),e=idx(q.emitter),bx=idx(q.externalBase??q.base);
    for(const [a,b2] of [[bb,e],[bb,c],[c,e]]){if(a===b2)continue;subtract(a,a,1);subtract(b2,b2,1);subtract(a,b2,-1);subtract(b2,a,-1);}
    if(q.placeholders.rb){
      subtract(bx,bx,1);subtract(bb,bb,1);subtract(bx,bb,-1);subtract(bb,bx,-1);
      for(const ctl of [c,e]){subtract(bx,bb,1);subtract(bx,ctl,-1);subtract(bb,bb,-1);subtract(bb,ctl,1);}
    }
    const at=(row,col)=>row>=0&&col>=0?find(G,col,row):-1,nodes=[c,bb,e];
    return {name:q.name,c,b:bb,e,bx,par:{type:q.type,is:q.is,bf:q.bf,br:q.br,bjtModel:q.bjtModel,labTemperature:q.labTemperature,labVa:q.labVa,labIcbo:q.labIcbo,vaf:q.vaf??0,var:q.var??0,ikf:q.ikf??0,ikr:q.ikr??0,nf:q.nf??1,nr:q.nr??1,ise:q.ise??0,ne:q.ne??1,isc:q.isc??0,nc:q.nc??1,rb:q.rb??0,rbm:q.rbm??q.rb??0,irb:q.irb??0,gmin:opt.gmin},vcrit:bjtVcrit(q.is,BJT_DEFAULTS.vt*(q.nf??1)),
      pos:nodes.map(r=>nodes.map(col=>at(r,col))),rbPos:q.placeholders.rb?[bx,bb].map(r=>[bx,bb,c,e].map(col=>at(r,col))):null,sign:q.type==='pnp'?-1:1};
  });
  // Switches: remove the placeholders (R__ n+ n- 1 S, G__ n+ n- nc+ nc- 1 S) from the base values; the stamp positions of the 2x4 block are kept.
  const swList=(parsed.switches??[]).map(w=>{
    const p=idx(w.p),n=idx(w.n),cp=idx(w.cp),cn=idx(w.cn);
    subtract(p,p,1);subtract(n,n,1);subtract(p,n,-1);subtract(n,p,-1);
    subtract(p,cp,1);subtract(p,cn,-1);subtract(n,cp,-1);subtract(n,cn,1);
    const at=(row,col)=>row>=0&&col>=0?find(G,col,row):-1;
    return {name:w.name,p,n,cp,cn,par:{...w},pp:at(p,p),pn:at(p,n),np:at(n,p),nn:at(n,n),pcp:at(p,cp),pcn:at(p,cn),ncp:at(n,cp),ncn:at(n,cn)};
  });
  const behaviorals=behavioral.map(source=>({...source,p:idx(source.p===-1?'0':linear.nodes[source.p]),n:idx(source.n===-1?'0':linear.nodes[source.n])}));
  // Behavioral macromodels often have multiple nonlinear branches and fail a
  // zero-bias Newton start even when the operating point is well behaved.
  // Use the existing homotopy as a fallback by default for these sources;
  // callers can still explicitly disable it with `sourceStepping: false`.
  if(!Object.hasOwn(options,'sourceStepping'))opt.sourceStepping=behaviorals.length>0;
  // A RangeError of an expression (argument outside the domain, undefined derivative, division by zero, non-finite
  // result) is wrapped with the source, its card and the voltages it read, so that it is never reported without context.
  const domainError=(err,source,x,phase)=>{
    const voltages=Object.fromEntries(source.ast.nodes.map(n=>[n,volt(x,idx(n))]));
    const at=Object.entries(voltages).map(([n,v])=>`V(${n})=${v}`).join(', ');
    return Object.assign(new RangeError(`Behavioral source ${source.name} (line ${source.lineNumber}, VALUE={${source.expression}}) cannot be evaluated: ${err.message}${at?` (${at})`:''}`),
      {code:'BEHAVIORAL_DOMAIN',source:source.name,lineNumber:source.lineNumber,expression:source.expression,detail:err.message,voltages,phase,cause:err});
  };
  const evalSource=(source,x,phase)=>{
    try{return source.ast.evaluate(name=>{const i=idx(name);return i<0?0:x[i];});}
    catch(err){if(err instanceof RangeError)throw domainError(err,source,x,phase);throw err;}
  };
  // `active` (optional boolean per source) leaves a source at its zero-valued placeholder: E forces 0 V, G carries 0 A.
  const behaviorState=(x,active=null,phase='newton')=>behaviorals.flatMap((source,k)=>active&&!active[k]?[]:[{source,...evalSource(source,x,phase)}]);
  const volt=(x,i)=>i<0?0:x[i];
  const values=new Float64Array(base.length),rhs=new Float64Array(size);
  const history=[];let totalIter=0;

  function newton(x0,vs0,fs0,bs0,{scale=1,shunt=0,phase='newton',active=null}){
    let x=Float64Array.from(x0);const vs=Float64Array.from(vs0),fs=Float64Array.from(fs0),bs=Float64Array.from(bs0);
    for(let iter=1;iter<=opt.maxIter;iter++){
      totalIter++;
      values.set(base);for(let i=0;i<N;i++)if(diag[i]>=0)values[diag[i]]+=shunt;
      for(let i=0;i<size;i++)rhs[i]=b[i]*scale;
      diodes.forEach((d,k)=>{
        const e=diodeEval(vs[k],d.par),ieq=e.i-e.g*vs[k];
        if(d.pp>=0)values[d.pp]+=e.g;if(d.nn>=0)values[d.nn]+=e.g;if(d.pn>=0)values[d.pn]-=e.g;if(d.np>=0)values[d.np]-=e.g;
        if(d.p>=0)rhs[d.p]-=ieq;if(d.n>=0)rhs[d.n]+=ieq;
      });
      fets.forEach((f,k)=>{
        const e=mosfetEval(fs[2*k],fs[2*k+1],f.par),ieq=e.id-e.gm*fs[2*k]-e.gds*fs[2*k+1],gs=e.gm+e.gds;
        if(f.dd>=0)values[f.dd]+=e.gds;if(f.dg>=0)values[f.dg]+=e.gm;if(f.ds>=0)values[f.ds]-=gs;
        if(f.sd>=0)values[f.sd]-=e.gds;if(f.sg>=0)values[f.sg]-=e.gm;if(f.ss>=0)values[f.ss]+=gs;
        if(f.d>=0)rhs[f.d]-=ieq;if(f.s>=0)rhs[f.s]+=ieq;
      });
      swList.forEach(w=>{   // switch: i = g(vc) v, linearised at the previous iterate
        const v0=volt(x,w.p)-volt(x,w.n),vc0=volt(x,w.cp)-volt(x,w.cn),e=switchEval(vc0,w.par),gc=e.dg*v0,ieq=-gc*vc0;   // i0 - g v0 - gc vc0 with i0 = g v0
        if(w.pp>=0)values[w.pp]+=e.g;if(w.pn>=0)values[w.pn]-=e.g;if(w.np>=0)values[w.np]-=e.g;if(w.nn>=0)values[w.nn]+=e.g;
        if(w.pcp>=0)values[w.pcp]+=gc;if(w.pcn>=0)values[w.pcn]-=gc;if(w.ncp>=0)values[w.ncp]-=gc;if(w.ncn>=0)values[w.ncn]+=gc;
        if(w.p>=0)rhs[w.p]-=ieq;if(w.n>=0)rhs[w.n]+=ieq;
      });
      let state;
      try{state=behaviorState(x,active,phase);}
      catch(err){if(err.code!=='BEHAVIORAL_DOMAIN')throw err;history.push({iter:totalIter,maxDx:NaN,limited:false,phase,domainError:err.message});return {converged:false,reason:'behavioral-domain',domainError:err,x,vs,fs,bs};}
      for(const {source,value,derivatives} of state){
        let jv=0;for(const [node,g] of derivatives){const col=idx(node);if(col>=0)jv+=g*x[col];}
        if(source.type==='G'){
          const ieq=value-jv;
          for(const [node,g] of derivatives){const col=idx(node);if(col<0)continue;const a=source.p>=0?find(G,col,source.p):-1,b2=source.n>=0?find(G,col,source.n):-1;if(a>=0)values[a]+=g;if(b2>=0)values[b2]-=g;}
          if(source.p>=0)rhs[source.p]-=ieq;if(source.n>=0)rhs[source.n]+=ieq;
        }else{
          for(const [node,g] of derivatives){const col=idx(node),a=col>=0?find(G,col,source.row):-1;if(a>=0)values[a]-=g;}
          rhs[source.row]+=value-jv;
        }
      }
      bjtList.forEach((q,k)=>{
        const vbe=bs[2*k],vbc=bs[2*k+1],e=bjtEval(vbe,vbc,q.par);
        // terminal rows: c, b, e ; derivatives of (ic, ib, ie) wrt (vbe, vbc)
        const I=[e.ic,e.ib,e.ie],dBe=[e.dIcDvbe,e.dIbDvbe,-(e.dIcDvbe+e.dIbDvbe)],dBc=[e.dIcDvbc,e.dIbDvbc,-(e.dIcDvbc+e.dIbDvbc)];
        const nodes=[q.c,q.b,q.e];
        for(let r=0;r<3;r++){
          const ieq=I[r]-dBe[r]*vbe-dBc[r]*vbc,row=q.pos[r];
          // columns c, b, e:  vbe = Vb - Ve, vbc = Vb - Vc
          if(row[0]>=0)values[row[0]]+=-dBc[r];
          if(row[1]>=0)values[row[1]]+=dBe[r]+dBc[r];
          if(row[2]>=0)values[row[2]]+=-dBe[r];
          if(nodes[r]>=0)rhs[nodes[r]]-=ieq;
        }
        if(q.rbPos){
          const u=volt(x,q.bx)-volt(x,q.b),{r,dRdVbe,dRdVbc}=bjtBaseResistance(vbe,vbc,q.par),i=u/r,g=1/r,a=-u*dRdVbe/(r*r),b2=-u*dRdVbc/(r*r);
          const deriv=[g,-g+a+b2,-b2,-a],ieq=i-g*u-a*vbe-b2*vbc;
          for(let row=0;row<2;row++){
            for(let col=0;col<4;col++)if(q.rbPos[row][col]>=0)values[q.rbPos[row][col]]+=(row===0?1:-1)*deriv[col];
            const node=row===0?q.bx:q.b;if(node>=0)rhs[node]-=(row===0?1:-1)*ieq;
          }
        }
      });
      let xn;
      try{if(fact)fact.refactor(values);else fact=createSparseFactorization({...G,values});xn=fact.solve(rhs);}
      catch(err){return {converged:false,reason:/nonfinite|non-finite/i.test(err.message)?'non-finite':'singular',x,vs,fs,bs};}
      let limited=false,maxDx=0,ok=iter>1;
      const vsn=new Float64Array(vs.length);
      diodes.forEach((d,k)=>{
        const vNew=volt(xn,d.p)-volt(xn,d.n),lim=d.par.diodeModel==='simple'?{v:vNew,limited:false}:limitDiodeVoltage(vNew,vs[k],d);
        vsn[k]=lim.v;if(lim.limited)limited=true;
      });
      const fsn=new Float64Array(fs.length);
      fets.forEach((f,k)=>{
        const vgsNew=volt(xn,f.g)-volt(xn,f.s),vdsNew=volt(xn,f.d)-volt(xn,f.s);
        const a=limitFetVoltage(vgsNew,fs[2*k]),b2=limitFetVoltage(vdsNew,fs[2*k+1]);
        fsn[2*k]=a.v;fsn[2*k+1]=b2.v;if(a.limited||b2.limited)limited=true;
      });
      const bsn=new Float64Array(bs.length);
      bjtList.forEach((q,k)=>{
        const vbeNew=volt(xn,q.b)-volt(xn,q.e),vbcNew=volt(xn,q.b)-volt(xn,q.c),p=q.sign,nVt=BJT_DEFAULTS.vt;
        const a=limitJunction(p*vbeNew,p*bs[2*k],nVt,q.vcrit),b2=limitJunction(p*vbcNew,p*bs[2*k+1],nVt,q.vcrit);
        let be=p*a.v,bc=p*b2.v;
        if(hasGummelPoon(q.par)&&!bjtBiasInDomain(be,bc,q.par)){
          // Retain moves into the Early domain and damp only components
          // which consume its remaining positive margin. A voltage not in
          // this constraint (e.g. vbe with VAR disabled) must still advance.
          const oldBe=p*bs[2*k],oldBc=p*bs[2*k+1],dBe=p*be-oldBe,dBc=p*bc-oldBc;
          const af=q.par.vaf>0?1/q.par.vaf:0,ar=q.par.var>0?1/q.par.var:0;
          const available=1-af*oldBc-ar*oldBe-af*Math.min(dBc,0)-ar*Math.min(dBe,0);
          const outward=af*Math.max(dBc,0)+ar*Math.max(dBe,0);
          if(outward>=available&&outward>0){
            const factor=0.5*available/outward;
            be=p*(oldBe+(dBe<=0||ar===0?dBe:factor*dBe));
            bc=p*(oldBc+(dBc<=0||af===0?dBc:factor*dBc));
          }
          const targetBe=be,targetBc=bc;let factor=1;
          for(let j=0;j<60&&!bjtBiasInDomain(be,bc,q.par);j++){factor*=0.5;be=bs[2*k]+factor*(targetBe-bs[2*k]);bc=bs[2*k+1]+factor*(targetBc-bs[2*k+1]);}
          if(!bjtBiasInDomain(be,bc,q.par))throw Object.assign(new RangeError('BJT Newton could not retain the Gummel-Poon charge domain'),{code:'BJT_GP_DOMAIN'});
          limited=true;
        }
        bsn[2*k]=be;bsn[2*k+1]=bc;if(a.limited||b2.limited)limited=true;
      });
      for(let i=0;i<size;i++){
        const dx=Math.abs(xn[i]-x[i]);maxDx=Math.max(maxDx,dx);
        if(!(dx<=(i<N?opt.vntol:opt.abstol)+opt.reltol*Math.abs(xn[i])))ok=false;
      }
      history.push({iter:totalIter,maxDx,limited,phase});
      x=xn;vs.set(vsn);fs.set(fsn);bs.set(bsn);
      if(!Number.isFinite(maxDx))return {converged:false,reason:'non-finite',x,vs,fs,bs};
      if(ok&&!limited)return {converged:true,reason:'converged',x,vs,fs,bs};
    }
    return {converged:false,reason:'max-iterations',x,vs,fs,bs};
  }

  const zero=()=>[new Float64Array(size),new Float64Array(diodes.length),new Float64Array(2*fets.length),new Float64Array(2*bjtList.length)];
  // .nodeset: node voltages the first Newton iteration starts from (a hint: when it does not converge, the usual stepping starts from zero)
  const guess=()=>{const z=zero();for(const [n,v] of Object.entries(options.nodeset??{})){const k=nodeIndex.get(String(n).toLowerCase());if(k!==undefined&&Number.isFinite(v))z[0][k]=v;}return z;};
  // Behavioral domain errors (e.g. SQRT(V(x)) or 1/V(d) at the all-zero start) are recorded, never swallowed: a Newton run that
  // meets one stops with reason 'behavioral-domain', and if no strategy converges the first and the last diagnostics are thrown.
  const domainErrors=[];
  const note=res=>{if(res.domainError)domainErrors.push(res.domainError);return res;};
  let seedError=null;   // the diagnostic at the seed is the informative one (e.g. SQRT of a source held at -1 V, not of 0 V)
  // Staged seed, used only after the user's start (.nodeset or zeros) met a domain error, so circuits that already converge
  // are untouched: solve the circuit with every behavioral source at its zero placeholder, then enable the sources whose
  // expression (value and derivatives) is defined at that solution and solve again, until all are enabled or none can be
  // added. The final full Newton from the seed decides convergence with the usual tolerances; the seed is only a start.
  const seeded=()=>{
    let [x,vs,fs,bs]=guess(),active=behaviorals.map(()=>false);
    const definedAt=(source,x)=>{try{evalSource(source,x,'behavioral-seed');return true;}catch(err){if(err.code==='BEHAVIORAL_DOMAIN')return false;throw err;}};
    for(let round=0;round<=behaviorals.length;round++){
      fact=null;   // the factorization is rebuilt whenever the stamped Jacobian changes structure (sources enabled)
      const res=note(newton(x,vs,fs,bs,{phase:'behavioral-seed',active}));
      if(!res.converged)break;
      x=res.x;vs=res.vs;fs=res.fs;bs=res.bs;
      const next=behaviorals.map((source,k)=>active[k]||definedAt(source,x));
      if(next.every((v,k)=>v===active[k]))break;
      active=next;
      if(active.every(Boolean))break;
    }
    fact=null;
    const res=note(newton(x,vs,fs,bs,{phase:'behavioral-seed'}));
    if(res.domainError)seedError=res.domainError;
    return res;
  };
  let r=note(newton(...guess(),{}));
  if(!r.converged&&r.reason==='behavioral-domain')r=seeded();
  if(!r.converged&&opt.gminStepping){
    let [x,vs,fs,bs]=zero(),res;
    for(const shunt of [1e-2,1e-3,1e-4,1e-5,1e-6,1e-7,1e-8,1e-9,1e-10,1e-11,1e-12,0]){
      res=note(newton(x,vs,fs,bs,{shunt,phase:'gmin-stepping'}));
      if(!res.converged)break;
      x=res.x;vs=res.vs;fs=res.fs;bs=res.bs;
    }
    if(res.converged||!opt.sourceStepping)r=res;
  }
  if(!r.converged&&opt.sourceStepping){
    let [x,vs,fs,bs]=zero(),s=0,step=0.1,res={converged:true};
    for(let guard=0;guard<2000&&s<1;guard++){
      const target=Math.min(1,s+step);
      res=note(newton(x,vs,fs,bs,{scale:target,phase:'source-stepping'}));
      if(res.converged){s=target;x=res.x;vs=res.vs;fs=res.fs;bs=res.bs;step*=1.5;}
      else{step/=2;if(step<1e-6)break;}
    }
    r=s>=1?res:{...res,converged:false,reason:res.reason};
  }
  const throwDomain=last=>{
    const first=domainErrors[0]??last;
    const msg=last&&last!==first&&last.message!==first.message?`${last.message} (initial Newton start: ${first.message})`:first.message;
    throw Object.assign(new RangeError(`${msg}; no start strategy (automatic seed${opt.gminStepping?', gmin stepping':''}${opt.sourceStepping?', source stepping':''}) reached a point where the expression is defined`),
      {code:'BEHAVIORAL_DOMAIN',source:(last??first).source,lineNumber:(last??first).lineNumber,expression:(last??first).expression,detail:(last??first).detail,voltages:(last??first).voltages,diagnostics:domainErrors.map(e=>({phase:e.phase,source:e.source,lineNumber:e.lineNumber,detail:e.detail,voltages:e.voltages})),cause:first});
  };
  if(!r.converged&&r.reason==='behavioral-domain')throwDomain(seedError??r.domainError);

  // Final bookkeeping at the returned x (true nonlinear residual).
  const x=r.x,res=new Float64Array(size);
  for(let j=0;j<size;j++)for(let p=G.colPtr[j];p<G.colPtr[j+1];p++)res[G.rowIndex[p]]+=base[p]*x[j];
  for(let i=0;i<size;i++)res[i]-=b[i];
  const dres=diodes.map(d=>{
    const v=volt(x,d.p)-volt(x,d.n),e=diodeEval(v,d.par);
    if(d.p>=0)res[d.p]+=e.i;if(d.n>=0)res[d.n]-=e.i;
    return {name:d.name,v,i:e.i,g:e.g};
  });
  const fres=fets.map(f=>{
    const vgs=volt(x,f.g)-volt(x,f.s),vds=volt(x,f.d)-volt(x,f.s),e=mosfetEval(vgs,vds,f.par);
    if(f.d>=0)res[f.d]+=e.id;if(f.s>=0)res[f.s]-=e.id;
    return {name:f.name,vgs,vds,id:e.id,gm:e.gm,gds:e.gds,region:e.region};
  });
  const bres=bjtList.map(q=>{
    const vbe=volt(x,q.b)-volt(x,q.e),vbc=volt(x,q.b)-volt(x,q.c),e=bjtEval(vbe,vbc,q.par);
    if(q.c>=0)res[q.c]+=e.ic;if(q.b>=0)res[q.b]+=e.ib;if(q.e>=0)res[q.e]+=e.ie;
    if(q.rbPos){const i=(volt(x,q.bx)-volt(x,q.b))/bjtBaseResistance(vbe,vbc,q.par).r;if(q.bx>=0)res[q.bx]+=i;if(q.b>=0)res[q.b]-=i;}
    return {name:q.name,vbe,vbc,vce:vbe-vbc,ic:e.ic,ib:e.ib,ie:e.ie,gm:e.gm,region:e.region};
  });
  const sres=swList.map(w=>{
    const v=volt(x,w.p)-volt(x,w.n),vc=volt(x,w.cp)-volt(x,w.cn),e=switchEval(vc,w.par),i=e.g*v;
    if(w.p>=0)res[w.p]+=i;if(w.n>=0)res[w.n]-=i;
    return {name:w.name,v,vc,i,g:e.g,state:e.s};
  });
  const behavioralResults=behaviorState(x).map(({source,value,derivatives})=>{
    if(source.type==='G'){if(source.p>=0)res[source.p]+=value;if(source.n>=0)res[source.n]-=value;}
    else res[source.row]-=value;
    return {name:source.name,type:source.type,value,derivatives:Object.fromEntries(derivatives)};
  });
  let kcl=0,vc=0;for(let i=0;i<N;i++)kcl=Math.max(kcl,Math.abs(res[i]));for(let i=N;i<size;i++)vc=Math.max(vc,Math.abs(res[i]));
  const bIndex=new Map(sys.branches.map((n,i)=>[n,N+i])),V=name=>name==='0'?0:x[nodeIndex.get(String(name).toLowerCase())];
  let pbal=0;
  const components=parsed.components.map(c=>{
    const drop=V(c.from)-V(c.to);
    const behavioral=behavioralResults.find(s=>s.name.toLowerCase()===c.name.toLowerCase());
    const current=behavioral?.type==='G'?behavioral.value:componentCurrent(c,V,x,bIndex);
    pbal+=drop*current;return {...c,voltageDrop:drop,current,power:drop*current};
  });
  for(const d of dres)pbal+=d.v*d.i;
  for(const f of fres)pbal+=f.vds*f.id;
  for(const q of bres)pbal+=q.vce*q.ic+q.vbe*q.ib;
  for(const q of bjtList)if(q.rbPos){const v=volt(x,q.bx)-volt(x,q.b),r=bjtBaseResistance(volt(x,q.b)-volt(x,q.e),volt(x,q.b)-volt(x,q.c),q.par).r;pbal+=v*v/r;}
  for(const w of sres)pbal+=w.v*w.i;
  const nodeVoltages=Object.fromEntries([['0',0],...sys.nodes.map(n=>[n,V(n)])]);
  const branchCurrents=Object.fromEntries(sys.branches.map(n=>[n,x[bIndex.get(n)]]));
  const finite=[...x].every(Number.isFinite);
  return {converged:r.converged&&finite,reason:finite?r.reason:'non-finite',iterations:totalIter,x,
    nodes:[{name:'0',voltage:0},...sys.nodes.map(name=>({name,voltage:V(name)}))],nodeVoltages,branchCurrents,components,
    diodes:dres,mosfets:fres,bjts:bres,switches:sres,behavioralSources:behavioralResults,residual:kcl,maxKclResidual:kcl,maxVoltageConstraintResidual:vc,powerBalanceError:pbal,history,
    // only present when a start met a behavioral domain error (recovered by the seed or a homotopy): the diagnostics are kept visible
    ...(domainErrors.length?{behavioralDomainErrors:domainErrors.map(e=>({phase:e.phase,source:e.source,lineNumber:e.lineNumber,detail:e.detail,voltages:e.voltages}))}:{})};
}
