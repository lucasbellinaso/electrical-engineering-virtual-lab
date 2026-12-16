/** Validated, bounded SPICE behavioral voltage expression with analytic node derivatives.
 * No JavaScript is generated or executed. Node names are case-insensitive and `0` is ground.
 * At IF/comparison, LIMIT and MIN/MAX boundaries the selected branch supplies the derivative
 * (MIN/MAX on a tie take the first argument); the derivative at a discontinuity is not a claim
 * of differentiability there. Math functions (SQRT, trigonometric and hyperbolic, EXP, LN, LOG10,
 * ATAN2) throw RangeError for arguments outside their domain, for undefined derivatives and for
 * non-finite results; they never return NaN.
 * evaluateSmallSignal (small-signal AC only; evaluate, used by Newton, is unchanged) also reports the branch boundaries met
 * at the point and whether the expression is differentiable there (docs/NONLINEAR-DC.md, "AC de fontes comportamentais").
 */
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';

export const MAX_BEHAVIORAL_EXPRESSION_LENGTH=32768;
const MAX_LENGTH=MAX_BEHAVIORAL_EXPRESSION_LENGTH, MAX_DEPTH=128, MAX_AST_DEPTH=512, MAX_NODES=128;
const finite=(x,what)=>{if(typeof x!=='number'||!Number.isFinite(x))throw new RangeError(`${what} must be finite`);return x;};
const hasDerivative=m=>[...m.values()].some(v=>v!==0);
const COMPARISONS=new Set(['>','<','>=','<=','=','==','!=']);
const compareValues=(op,a,b)=>op==='>'?+(a>b):op==='<'?+(a<b):op==='>='?+(a>=b):op==='<='?+(a<=b):op==='!='?+(a!==b):+(a===b);
const undefinedDerivative=(name,at)=>new RangeError(`${name} derivative is undefined at ${at}`);
const numberPattern=/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z]*/i;
const identPattern=/^[a-z_][a-z0-9_.$]*/i;
const nodePattern=/^[a-z0-9_.$:+-]+$/i;
const funcs={
  if:3,limit:3,uplim:3,dnlim:3,pwr:2,abs:1,sgn:1,eevl_ir:1,
  log:1,sqrt:1,sin:1,cos:1,tan:1,asin:1,acos:1,atan:1,sinh:1,cosh:1,tanh:1,exp:1,ln:1,log10:1,
  atan2:2,min:2,max:2,
};
/** One-argument math functions: `f(x)` is the value and `d(x,y)` the derivative of f at x, with y=f(x).
 * `d` runs only when an input node derivative is nonzero, so a constant argument never hits a singular derivative.
 */
const UNARY={
  sqrt:{
    f:x=>{if(x<0)throw new RangeError('sqrt argument must be >= 0');return Math.sqrt(x);},
    d:(x,y)=>{if(x===0)throw undefinedDerivative('sqrt',0);return 1/(2*y);},
  },
  sin:{f:Math.sin,d:x=>Math.cos(x)},
  cos:{f:Math.cos,d:x=>-Math.sin(x)},
  tan:{f:Math.tan,d:x=>1/(Math.cos(x)*Math.cos(x))},
  asin:{
    f:x=>{if(!(x>=-1&&x<=1))throw new RangeError('asin argument must be in [-1, 1]');return Math.asin(x);},
    d:x=>{const s=1-x*x;if(!(s>0))throw undefinedDerivative('asin',x);return 1/Math.sqrt(s);},
  },
  acos:{
    f:x=>{if(!(x>=-1&&x<=1))throw new RangeError('acos argument must be in [-1, 1]');return Math.acos(x);},
    d:x=>{const s=1-x*x;if(!(s>0))throw undefinedDerivative('acos',x);return -1/Math.sqrt(s);},
  },
  atan:{f:Math.atan,d:x=>1/(1+x*x)},
  sinh:{f:Math.sinh,d:x=>Math.cosh(x)},
  cosh:{f:Math.cosh,d:x=>Math.sinh(x)},
  tanh:{f:Math.tanh,d:(x,y)=>1-y*y},
  exp:{f:Math.exp,d:(x,y)=>y},
  ln:{
    f:x=>{if(!(x>0))throw new RangeError('ln argument must be > 0');return Math.log(x);},
    d:x=>1/x,
  },
  log10:{
    f:x=>{if(!(x>0))throw new RangeError('log10 argument must be > 0');return Math.log10(x);},
    d:x=>1/(x*Math.LN10),
  },
};

/** Parse a restricted expression. `parameters` are compile-time constants, not node voltages. */
export function parseBehavioralExpression(source,{temperatureC=27,parameters={}}={}){
  if(typeof source!=='string')throw new TypeError('Behavioral expression must be a string');
  finite(temperatureC,'temperatureC');
  let s=source.trim();
  if(s.startsWith('{')&&s.endsWith('}'))s=s.slice(1,-1).trim();
  if(!s||s.length>MAX_LENGTH)throw new RangeError('Behavioral expression length is invalid');
  const scope=new Map();
  const entries=parameters instanceof Map?parameters.entries():Object.entries(parameters);
  for(const [key,value] of entries){
    if(typeof key!=='string'||!identPattern.test(key)||identPattern.exec(key)[0]!==key)throw new SyntaxError('Invalid parameter name');
    const name=key.toLowerCase();
    if(name==='temp')throw new SyntaxError('TEMP is reserved');
    if(scope.has(name))throw new SyntaxError(`Duplicate parameter ${key}`);
    scope.set(name,finite(value,`Parameter ${key}`));
  }
  const nodes=new Set();let pos=0,depth=0;
  const ws=()=>{while(/\s/.test(s[pos]??'')&&pos<s.length)pos++;};
  const fail=message=>{throw new SyntaxError(`${message} at position ${pos}`);};
  const take=token=>{ws();if(s.startsWith(token,pos)){pos+=token.length;return true;}return false;};
  const descend=fn=>{if(++depth>MAX_DEPTH)throw new RangeError('Expression nesting limit exceeded');try{return fn();}finally{depth--;}};
  const voltageNode=()=>{
    ws();const start=pos;
    while(pos<s.length&&s[pos]!==','&&s[pos]!==')')pos++;
    const n=s.slice(start,pos).trim().toLowerCase();
    if(!n||!nodePattern.test(n))fail('Invalid voltage node');
    if(n!=='0'){nodes.add(n);if(nodes.size>MAX_NODES)throw new RangeError('Too many voltage nodes');}
    return n;
  };
  const primary=()=>descend(()=>{
    ws();
    if(take('(')){const n=expression();if(!take(')'))fail('Expected )');return n;}
    const num=numberPattern.exec(s.slice(pos));
    if(num){pos+=num[0].length;return {type:'const',value:finite(parseNumber(num[0]),'Number')};}
    const id=identPattern.exec(s.slice(pos));if(!id)fail('Expected number, parameter or function');
    pos+=id[0].length;const name=id[0].toLowerCase();
    if(take('(')){
      if(name==='v'){
        const a=voltageNode(),b=take(',')?voltageNode():'0';if(!take(')'))fail('Expected )');
        return {type:'voltage',a,b};
      }
      if(name==='table'){
        const args=[];if(!take(')')){do{args.push(expression());}while(take(','));if(!take(')'))fail('Expected )');}
        if(args.length<5||args.length%2!==1)fail('TABLE expects an input and at least two x/y pairs');
        if(args.length>129)fail('TABLE exceeds 64 x/y pairs');
        return {type:'table',args};
      }
      if(!Object.hasOwn(funcs,name))fail(`Unsupported function ${name}`);
      const args=[];if(!take(')')){do{args.push(expression());}while(take(','));if(!take(')'))fail('Expected )');}
      if(args.length!==funcs[name])fail(`${name} expects ${funcs[name]} arguments`);
      return {type:'call',name,args};
    }
    if(name==='temp')return {type:'const',value:temperatureC,ref:'temp'};
    if(scope.has(name))return {type:'const',value:scope.get(name),ref:'param',name};
    if(name==='time')fail('TIME is not supported: behavioral expressions depend only on node voltages, parameters and TEMP');
    fail(`Unknown parameter ${name}`);
  });
  const unary=()=>descend(()=>{for(const op of ['+','-','!'])if(take(op))return {type:'unary',op,arg:unary()};return power();});
  const power=()=>{let n=primary();if(take('**')||take('^'))n={type:'binary',op:'^',left:n,right:unary()};return n;};
  const binary=(next,ops)=>{let n=next();for(;;){ws();let op=null;for(const test of ops)if(s.startsWith(test,pos)){op=test;break;}if(!op)break;pos+=op.length;n={type:'binary',op,left:n,right:next()};}return n;};
  const product=()=>binary(unary,['*','/']);
  const sum=()=>binary(product,['+','-']);
  const compare=()=>binary(sum,['>=','<=','==','!=','>','<','=']);
  const and=()=>binary(compare,['&']);
  const expression=()=>binary(and,['|']);
  const root=expression();ws();if(pos!==s.length)fail('Unexpected token');
  // Left-associated arithmetic can be deep without parentheses. Bound AST
  // traversal independently of source length to avoid runtime stack overflow.
  const pending=[[root,1]];
  while(pending.length){
    const [node,level]=pending.pop();if(level>MAX_AST_DEPTH)throw new RangeError('Expression AST depth limit exceeded');
    for(const child of [node.arg,node.left,node.right,...(node.args??[])])if(child)pending.push([child,level+1]);
  }
  const nodeList=Object.freeze([...nodes]);
  const make=(value,derivatives=new Map())=>({value:finite(value,'Expression result'),derivatives});
  const combine=(a,b,ka,kb)=>{
    const d=new Map();for(const [k,v] of a.derivatives)d.set(k,ka*v);
    for(const [k,v] of b.derivatives)d.set(k,(d.get(k)??0)+kb*v);
    for(const v of d.values())finite(v,'Expression derivative');return d;
  };
  // `side` (small-signal exploration only, PWR at |x| = 0): the sign of x assumed on one side of the kink; 0 = the usual rule.
  const pow=(a,b,absolute,side=0)=>{
    const x=absolute?Math.abs(a.value):a.value,y=b.value,value=Math.pow(x,y);
    finite(value,'Power result');
    let dx=0,dy=0;
    if([...a.derivatives.values()].some(v=>v!==0)){
      if(side){if(x===0){if(y===0||y>1)dx=0;else if(y===1)dx=side;else throw new RangeError('Power derivative is undefined');}else dx=y*Math.pow(x,y-1)*side;}
      else if(x===0){if(y===0||y>1)dx=0;else if(y===1)dx=absolute?0:1;else throw new RangeError('Power derivative is undefined');}
      else dx=y*Math.pow(x,y-1)*(absolute?Math.sign(a.value):1);
    }
    if([...b.derivatives.values()].some(v=>v!==0)){if(x<=0)throw new RangeError('Power exponent derivative is undefined');dy=value*Math.log(x);}
    return make(value,combine(a,b,dx,dy));
  };
  const applyUnary=(name,a)=>{
    const {f,d}=UNARY[name],value=finite(f(a.value),'Expression result');
    return make(value,combine(a,make(0),hasDerivative(a.derivatives)?d(a.value,value):0,0));
  };
  // `sheet` (small-signal exploration only): ±1 adds ±2π, the value on the other side of the branch cut (y = 0, x < 0).
  const atan2=(y,x,sheet=0)=>{
    if(y.value===0&&x.value===0)throw new RangeError('atan2(0,0) is undefined');
    const angle=Math.atan2(y.value,x.value),value=finite(sheet?angle+2*Math.PI*sheet:angle,'Expression result');
    if(!hasDerivative(y.derivatives)&&!hasDerivative(x.derivatives))return make(value);
    const r2=x.value*x.value+y.value*y.value;
    if(!(r2>0&&Number.isFinite(r2)))throw new RangeError('atan2 derivative is not representable for these arguments');
    return make(value,combine(y,x,x.value/r2,-y.value/r2));
  };
  const minMax=(name,a,b,forced)=>{
    const takeA=forced??(name==='min'?a.value<=b.value:a.value>=b.value),s=takeA?a:b;
    return make(s.value,s.derivatives);
  };
  // Stable identity of the AST nodes, used to name branch decisions across the evaluations of evaluateSmallSignal.
  const nodeIds=new WeakMap();let nextNodeId=0;
  const decisionKey=(node,slot)=>{if(!nodeIds.has(node))nodeIds.set(node,nextNodeId++);return `${nodeIds.get(node)}:${slot}`;};
  function evaluate(voltageFn){return evaluateWith(voltageFn,null);}
  /* `ctx` is null for evaluate() (the Newton path: exactly the code below with every decision taken by the usual rule) and
   * set only by evaluateSmallSignal: each branch decision then calls ctx.pick(key, rule, alternatives|null, info), which may
   * return another outcome of that decision. A decision is ON A BOUNDARY (alternatives listed) when the quantity it tests
   * depends structurally on a node voltage and is within ctx.abstol + ctx.reltol*scale of its threshold. */
  function evaluateWith(voltageFn,ctx){
    if(typeof voltageFn!=='function')throw new TypeError('voltageFn must be a function');
    const dep=x=>x.derivatives.size>0;
    const near=(d,scale)=>Math.abs(d)<=ctx.abstol+ctx.reltol*scale;
    const sensed=(...xs)=>[...new Set(xs.flatMap(x=>[...x.derivatives.keys()]))];
    const pick=(node,slot,rule,alternatives,info)=>ctx.pick(decisionKey(node,slot),rule,alternatives,info);
    // truth of an operand of IF / & / | / !: on a boundary when it is a voltage-dependent number within abstol of 0
    const truth=(node,slot,x,origin)=>{
      const rule=x.value!==0;if(!ctx)return rule;
      return pick(node,slot,rule,dep(x)&&near(x.value,0)?[rule,!rule]:null,{origin,value:x.value,threshold:0,distance:x.value,scale:0,nodes:sensed(x)});
    };
    const cached=new Map(),read=n=>{
      if(n==='0')return 0;
      if(!cached.has(n))cached.set(n,finite(voltageFn(n),`Voltage ${n}`));
      return cached.get(n);
    };
    const ev=n=>{
      if(n.type==='const')return make(n.value);
      if(n.type==='voltage'){
        const d=new Map();if(n.a!=='0')d.set(n.a,1);if(n.b!=='0')d.set(n.b,(d.get(n.b)??0)-1);
        return make(read(n.a)-read(n.b),d);
      }
      if(n.type==='unary'){
        const a=ev(n.arg);if(n.op==='!')return make(truth(n,'not',a,'!')?0:1);
        return make(n.op==='-'?-a.value:a.value,combine(a,make(0),n.op==='-'?-1:1,0));
      }
      if(n.type==='call'){
        // The inner voltage is an instantaneous resistor-current probe in DC
        // and transient; LTspice treats that current as quasi-static in AC.
        // Preserve its operating-point value but suppress only its AC derivative.
        if(n.name==='eevl_ir'){const a=ev(n.args[0]);return ctx?make(a.value):a;}
        if(n.name==='if'){const a=ev(n.args[0]);return ev(n.args[truth(n,'if',a,'if')?1:2]);}
        if(n.name==='uplim'||n.name==='dnlim'){
          const [x,y,z]=n.args.map(ev),up=n.name==='uplim';
          if(z.value<0)throw new RangeError(`${n.name} transition width must be nonnegative`);
          if(z.value===0){
            // A voltage-dependent width at the boundary has no open domain of
            // validity around the operating point, so its Jacobian is undefined.
            if(z.derivatives.size)throw new RangeError(`${n.name} zero transition width must be independent of node voltages`);
            const name=up?'min':'max';if(!ctx)return minMax(name,x,y);
            const rule=up?x.value<=y.value:x.value>=y.value,d=x.value-y.value,scale=Math.max(Math.abs(x.value),Math.abs(y.value));
            const takeX=pick(n,'hard-limit',rule,(dep(x)||dep(y))&&near(d,scale)?[rule,!rule]:null,{origin:n.name,value:x.value,threshold:y.value,distance:d,scale,nodes:sensed(x,y)});
            return minMax(name,x,y,takeX);
          }
          const delta=up?y.value-x.value:x.value-y.value;
          if(delta>=z.value)return x;
          // The installed LTspice 26.2.1.3 uses an exponential shoulder.
          // The derivatives include a voltage-dependent limit and width.
          const t=delta/z.value-1,e=Math.exp(t),dz=e===0?0:(up?1:-1)*e*t;
          const xy=make(0,combine(x,y,e,1-e));
          return make(y.value+(up?-1:1)*z.value*e,combine(xy,z,1,dz));
        }
        if(n.name==='pwr'){
          const a=ev(n.args[0]),b=ev(n.args[1]);if(!ctx)return pow(a,b,true);
          const side=pick(n,'pwr',0,dep(a)&&near(a.value,0)?[0,-1,1]:null,{origin:'pwr',value:a.value,threshold:0,distance:a.value,scale:0,nodes:sensed(a)});
          return pow(a,b,true,side);
        }
        if(n.name==='abs'||n.name==='sgn'){
          const a=ev(n.args[0]);
          if(!ctx){
            if(n.name==='sgn')return make(Math.sign(a.value));
            return make(Math.abs(a.value),combine(a,make(0),Math.sign(a.value),0));
          }
          const rule=Math.sign(a.value),on=dep(a)&&near(a.value,0);
          const s=pick(n,n.name,rule,on?(n.name==='sgn'?[rule,-1,0,1]:[rule,-1,1]):null,{origin:n.name,value:a.value,threshold:0,distance:a.value,scale:0,nodes:sensed(a)});
          if(n.name==='sgn')return make(s);
          return make(Math.abs(a.value),combine(a,make(0),s,0));
        }
        if(n.name==='log')return applyUnary('ln',ev(n.args[0]));
        if(Object.hasOwn(UNARY,n.name))return applyUnary(n.name,ev(n.args[0]));
        if(n.name==='atan2'){
          const y=ev(n.args[0]),x=ev(n.args[1]);if(!ctx)return atan2(y,x);
          const on=dep(y)&&x.value<0&&near(y.value,Math.abs(x.value)),angle=Math.atan2(y.value,x.value);
          const sheet=pick(n,'atan2',0,on?[0,angle>0?-1:1]:null,{origin:'atan2',value:y.value,threshold:0,other:x.value,distance:x.value<0?y.value:Infinity,scale:Math.abs(x.value),nodes:sensed(y)});
          return atan2(y,x,sheet);
        }
        if(n.name==='min'||n.name==='max'){
          const a=ev(n.args[0]),b=ev(n.args[1]);if(!ctx)return minMax(n.name,a,b);
          const rule=n.name==='min'?a.value<=b.value:a.value>=b.value,d=a.value-b.value,scale=Math.max(Math.abs(a.value),Math.abs(b.value));
          const takeA=pick(n,n.name,rule,(dep(a)||dep(b))&&near(d,scale)?[rule,!rule]:null,{origin:n.name,value:a.value,threshold:b.value,distance:d,scale,nodes:sensed(a,b)});
          return minMax(n.name,a,b,takeA);
        }
        const args=n.args.map(ev),middle=[...args].sort((a,b)=>a.value-b.value)[1];   // LIMIT: the middle of the three
        if(!ctx)return middle;
        const rule=args.indexOf(middle),tied=args.map((x,i)=>i).filter(i=>near(args[i].value-middle.value,Math.max(Math.abs(args[i].value),Math.abs(middle.value))));
        const others=args.filter((x,i)=>i!==rule),closest=others.reduce((m,x)=>Math.abs(x.value-middle.value)<Math.abs(m.value-middle.value)?x:m);
        const on=tied.length>1&&tied.some(i=>dep(args[i]));
        const k=pick(n,'limit',rule,on?tied:null,{origin:'limit',value:middle.value,threshold:closest.value,distance:middle.value-closest.value,scale:Math.max(Math.abs(middle.value),Math.abs(closest.value)),nodes:sensed(...args)});
        return args[k];
      }
      if(n.type==='table'){
        const x=ev(n.args[0]),points=[];
        for(let i=1;i<n.args.length;i+=2){
          const px=ev(n.args[i]),py=ev(n.args[i+1]);
          if(px.derivatives.size)throw new SyntaxError('TABLE x breakpoints must be constants');
          if(points.length&&!(px.value>points.at(-1)[0]))throw new RangeError('TABLE x breakpoints must be strictly increasing');
          points.push([px.value,py]);
        }
        const m=points.length,segment=k=>{
          // LTspice treats voltage-dependent ordinates as quasi-static in AC:
          // preserve their OP values while suppressing their AC derivatives.
          if(k===0)return ctx?make(points[0][1].value):points[0][1];
          if(k===m)return ctx?make(points.at(-1)[1].value):points.at(-1)[1];
          const [x0,y0]=points[k-1],[x1,y1]=points[k],t=(x.value-x0)/(x1-x0),slope=(y1.value-y0.value)/(x1-x0);
          const partial=combine(x,ctx?make(0):y0,slope,ctx?0:1-t);
          return make(y0.value+t*(y1.value-y0.value),combine(make(0,partial),ctx?make(0):y1,1,ctx?0:t));
        };
        let rule=0;if(x.value<=points[0][0])rule=0;else if(x.value>=points.at(-1)[0])rule=m;else{rule=1;while(rule<m&&x.value>points[rule][0])rule++;}
        if(!ctx)return segment(rule);
        let j=0;for(let i=1;i<m;i++)if(Math.abs(x.value-points[i][0])<Math.abs(x.value-points[j][0]))j=i;
        const d=x.value-points[j][0],scale=Math.max(Math.abs(x.value),Math.abs(points[j][0]));
        const alternatives=dep(x)&&near(d,scale)?[...new Set([rule,j,j+1])]:null;
        return segment(pick(n,'table',rule,alternatives,{origin:'table',value:x.value,threshold:points[j][0],distance:d,scale,nodes:sensed(x)}));
      }
      const a=ev(n.left);
      if(n.op==='&'&&!truth(n,'left',a,'&'))return make(0);
      if(n.op==='|'&&truth(n,'left',a,'|'))return make(1);
      const b=ev(n.right);
      if(n.op==='&'||n.op==='|')return make(+truth(n,'right',b,n.op));
      if(ctx&&COMPARISONS.has(n.op)){
        const rule=compareValues(n.op,a.value,b.value),d=a.value-b.value,scale=Math.max(Math.abs(a.value),Math.abs(b.value));
        return make(pick(n,'compare',rule,(dep(a)||dep(b))&&near(d,scale)?[rule,1-rule]:null,{origin:n.op,value:a.value,threshold:b.value,distance:d,scale,nodes:sensed(a,b)}));
      }
      switch(n.op){
        case '+':return make(a.value+b.value,combine(a,b,1,1));
        case '-':return make(a.value-b.value,combine(a,b,1,-1));
        case '*':return make(a.value*b.value,combine(a,b,b.value,a.value));
        case '/':if(b.value===0)throw new RangeError('Division by zero');return make(a.value/b.value,combine(a,b,1/b.value,-a.value/(b.value*b.value)));
        case '^':return pow(a,b,false);
        case '>':return make(+(a.value>b.value));case '<':return make(+(a.value<b.value));
        case '>=':return make(+(a.value>=b.value));case '<=':return make(+(a.value<=b.value));
        case '=':case '==':return make(+(a.value===b.value));case '!=':return make(+(a.value!==b.value));
        case '&':return make(+(b.value!==0));case '|':return make(+(b.value!==0));
        default:throw new Error('Invalid expression node');
      }
    };
    const result=ev(root);for(const node of nodeList)if(!result.derivatives.has(node))result.derivatives.set(node,0);
    return result;
  }
  /**
   * Value and node derivatives at a point, with the branch boundaries met on the way (small-signal AC). Not used by Newton.
   * A decision (comparison, truth of an IF/&/|/! operand, MIN/MAX, LIMIT, TABLE segment, ABS/SGN/PWR sign, ATAN2 branch cut)
   * is ON A BOUNDARY when the quantity it tests depends on a node voltage and |distance to the threshold| <= abstol + reltol*scale
   * (scale = the larger magnitude of the two compared values; 0 for a test against 0). The expression is then evaluated for every
   * combination of the outcomes of the boundary decisions reachable from the point (each new boundary met under an alternative
   * outcome is explored too, up to maxEvaluations). The expression is differentiable at the point when every combination gives
   * the same value and the same derivatives as the usual rule (within the same tolerances): a boundary whose outcome does not
   * change the result (e.g. an AND input on its threshold while another input is false) is reported but harmless. Combinations
   * that cannot happen together are explored as well, so the test may only err towards "not differentiable".
   * @param {(node:string)=>number} voltageFn
   * @param {{reltol?:number,abstol?:number,maxEvaluations?:number}} [options] defaults 1e-9, 1e-12, 1024
   * @returns {{value:number,derivatives:Map<string,number>,onBoundary:boolean,differentiable:boolean,
   *   boundaries:{origin:string,value:number,threshold:number,distance:number,scale:number,nodes:string[],alternatives:number}[],
   *   conflict:null|{boundaries:object[],value?:number,derivatives?:object,error?:string},nearest:null|object,evaluations:number,truncated:boolean}}
   */
  function evaluateSmallSignal(voltageFn,{reltol=1e-9,abstol=1e-12,maxEvaluations=1024}={}){
    for(const [k,v] of [['reltol',reltol],['abstol',abstol]])if(typeof v!=='number'||!(v>=0)||!Number.isFinite(v))throw new RangeError(`${k} must be a finite number >= 0`);
    if(!Number.isInteger(maxEvaluations)||maxEvaluations<1)throw new RangeError('maxEvaluations must be an integer >= 1');
    const boundaries=new Map(),queue=[{fixed:new Map(),changed:[]}];
    let base=null,nearest=null,evaluations=0,truncated=false,conflict=null;
    const close=(a,b)=>Math.abs(a-b)<=abstol+reltol*Math.max(Math.abs(a),Math.abs(b));
    while(queue.length&&!conflict){
      if(evaluations>=maxEvaluations){truncated=true;break;}
      const {fixed,changed}=queue.shift(),made=[];evaluations++;
      const ctx={reltol,abstol,pick(key,rule,alternatives,info){
        if(!base&&Number.isFinite(info.distance)&&(!nearest||Math.abs(info.distance)<Math.abs(nearest.distance)))nearest=info;
        if(fixed.has(key)){const c=fixed.get(key);made.push([key,c]);return c;}
        if(alternatives){
          if(!boundaries.has(key))boundaries.set(key,{...info,alternatives:alternatives.length});
          for(const alt of alternatives)if(alt!==rule)queue.push({fixed:new Map([...fixed,...made,[key,alt]]),changed:[...changed,key]});
          made.push([key,rule]);
        }
        return rule;
      }};
      let r;
      try{r=evaluateWith(voltageFn,ctx);}
      catch(err){
        if(!base||!(err instanceof RangeError))throw err;
        conflict={keys:changed,error:err.message};break;
      }
      if(!base){base=r;continue;}
      const keys=new Set([...base.derivatives.keys(),...r.derivatives.keys()]);
      if(!close(r.value,base.value)||[...keys].some(k=>!close(r.derivatives.get(k)??0,base.derivatives.get(k)??0)))
        conflict={keys:changed,value:r.value,derivatives:Object.fromEntries(r.derivatives)};
    }
    const list=[...boundaries.values()];
    if(conflict){const {keys,...rest}=conflict;conflict={boundaries:keys.map(k=>boundaries.get(k)),...rest};}
    return {value:base.value,derivatives:base.derivatives,onBoundary:list.length>0,differentiable:!conflict&&!truncated,boundaries:list,conflict,nearest,evaluations,truncated};
  }
  return Object.freeze({nodes:nodeList,ast:deepFreeze(root),evaluate,evaluateSmallSignal});
}
/** The syntax tree returned as `ast` (read-only; used by exporters such as netlist-dialect.js). Node types:
 * {type:'const',value,ref?:'temp'|'param',name?} (TEMP and parameters are folded to their value; `ref` records the origin),
 * {type:'voltage',a,b} (lower-case nodes, b='0' when absent), {type:'unary',op:'+'|'-'|'!',arg},
 * {type:'binary',op,left,right} with op in + - * / ^ (also written **) > < >= <= = == != & |,
 * {type:'call',name,args} (lower-case name) and {type:'table',args:[x,x1,y1,...]}.
 */
function deepFreeze(n){
  for(const v of Object.values(n))if(v&&typeof v==='object')deepFreeze(v);
  return Object.freeze(n);
}

/* ---------- voltage references (no evaluation): used to map node names of an expression ---------- */
const identStartPattern=/[a-z_]/i, identCharPattern=/[a-z0-9_.$]/i;
/**
 * Voltage references `V(a)` / `V(a,b)` of an expression, in order of appearance (repeats and the ground `0`
 * included). The scan follows the lexing of parseBehavioralExpression: numbers (with SPICE suffixes) and
 * identifiers are consumed whole, so `2v(a)` or `xv(a)` are not references. Each argument is
 * {text, node, start, end}: `text` as written, `node` lower-cased, offsets into `source`.
 * The expression itself is not validated here; callers that rewrite it validate the result.
 * @param {string} source expression without the surrounding braces
 * @returns {{a:{text:string,node:string,start:number,end:number}, b:object|null}[]}
 */
export function voltageReferences(source){
  if(typeof source!=='string')throw new TypeError('Behavioral expression must be a string');
  if(source.length>MAX_LENGTH)throw new RangeError('Behavioral expression length is invalid');
  const s=source,refs=[];let i=0;
  while(i<s.length){
    const c=s[i];
    if(/[0-9.]/.test(c)){const m=numberPattern.exec(s.slice(i));i+=m?m[0].length:1;continue;}
    if(!identStartPattern.test(c)){i++;continue;}
    let j=i+1;while(j<s.length&&identCharPattern.test(s[j]))j++;
    const name=s.slice(i,j);i=j;
    if(name.toLowerCase()!=='v')continue;
    let k=j;while(k<s.length&&/\s/.test(s[k]))k++;
    if(s[k]!=='(')continue;
    k++;
    const arg=()=>{
      const st=k;while(k<s.length&&s[k]!==','&&s[k]!==')')k++;
      const raw=s.slice(st,k),lead=raw.length-raw.trimStart().length,text=raw.trim();
      return {text,node:text.toLowerCase(),start:st+lead,end:st+lead+text.length};
    };
    const a=arg();let b=null;
    if(s[k]===','){k++;b=arg();}
    if(s[k]===')')k++;
    refs.push({a,b});i=k;
  }
  return refs;
}
/**
 * Rename the voltage nodes of an expression: `rename(node, text)` receives each argument of every V(...)
 * (lower-cased node and the text as written, ground `0` included) and returns the node name to write.
 * Everything else is kept character for character. The result is validated with parseBehavioralExpression
 * (a SyntaxError/RangeError propagates), so a rename never yields an expression the solver would refuse.
 * @param {string} source expression without the surrounding braces
 * @param {(node:string, text:string)=>string} rename
 * @returns {string}
 */
export function renameVoltageNodes(source,rename){
  if(typeof rename!=='function')throw new TypeError('rename must be a function');
  let out='',at=0;
  for(const {a,b} of voltageReferences(source))for(const arg of b?[a,b]:[a]){
    const name=rename(arg.node,arg.text);
    if(typeof name!=='string'||!nodePattern.test(name))throw new RangeError(`Invalid voltage node "${name}"`);
    out+=source.slice(at,arg.start)+name;at=arg.end;
  }
  out+=source.slice(at);
  parseBehavioralExpression(out);
  return out;
}
