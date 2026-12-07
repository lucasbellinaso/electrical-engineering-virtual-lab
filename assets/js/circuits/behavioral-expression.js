/** Validated, bounded SPICE behavioral voltage expression with analytic node derivatives.
 * No JavaScript is generated or executed. Node names are case-insensitive and `0` is ground.
 * At IF/comparison and LIMIT boundaries the selected branch supplies the derivative; the
 * derivative at a discontinuity is not a claim of differentiability there.
 */
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';

const MAX_LENGTH=4096, MAX_DEPTH=128, MAX_NODES=128;
const finite=(x,what)=>{if(typeof x!=='number'||!Number.isFinite(x))throw new RangeError(`${what} must be finite`);return x;};
const numberPattern=/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z]*/i;
const identPattern=/^[a-z_][a-z0-9_.$]*/i;
const nodePattern=/^[a-z0-9_.$:+-]+$/i;
const funcs={if:3,limit:3,pwr:2,abs:1,sgn:1};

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
    if(name==='temp')return {type:'const',value:temperatureC};
    if(scope.has(name))return {type:'const',value:scope.get(name)};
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
  const nodeList=Object.freeze([...nodes]);
  const make=(value,derivatives=new Map())=>({value:finite(value,'Expression result'),derivatives});
  const combine=(a,b,ka,kb)=>{
    const d=new Map();for(const [k,v] of a.derivatives)d.set(k,ka*v);
    for(const [k,v] of b.derivatives)d.set(k,(d.get(k)??0)+kb*v);
    for(const v of d.values())finite(v,'Expression derivative');return d;
  };
  const pow=(a,b,absolute)=>{
    const x=absolute?Math.abs(a.value):a.value,y=b.value,value=Math.pow(x,y);
    finite(value,'Power result');
    let dx=0,dy=0;
    if([...a.derivatives.values()].some(v=>v!==0)){
      if(x===0){if(y===0||y>1)dx=0;else if(y===1)dx=absolute?0:1;else throw new RangeError('Power derivative is undefined');}
      else dx=y*Math.pow(x,y-1)*(absolute?Math.sign(a.value):1);
    }
    if([...b.derivatives.values()].some(v=>v!==0)){if(x<=0)throw new RangeError('Power exponent derivative is undefined');dy=value*Math.log(x);}
    return make(value,combine(a,b,dx,dy));
  };
  function evaluate(voltageFn){
    if(typeof voltageFn!=='function')throw new TypeError('voltageFn must be a function');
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
        const a=ev(n.arg);if(n.op==='!')return make(a.value===0?1:0);
        return make(n.op==='-'?-a.value:a.value,combine(a,make(0),n.op==='-'?-1:1,0));
      }
      if(n.type==='call'){
        if(n.name==='if'){const a=ev(n.args[0]);return ev(n.args[a.value!==0?1:2]);}
        if(n.name==='pwr')return pow(ev(n.args[0]),ev(n.args[1]),true);
        if(n.name==='abs'||n.name==='sgn'){
          const a=ev(n.args[0]);
          if(n.name==='sgn')return make(Math.sign(a.value));
          return make(Math.abs(a.value),combine(a,make(0),Math.sign(a.value),0));
        }
        const middle=n.args.map(ev).sort((a,b)=>a.value-b.value)[1];
        return middle;
      }
      if(n.type==='table'){
        const x=ev(n.args[0]),points=[];
        for(let i=1;i<n.args.length;i+=2){
          const px=ev(n.args[i]),py=ev(n.args[i+1]);
          if(px.derivatives.size||py.derivatives.size)throw new SyntaxError('TABLE breakpoints and values must be constants');
          if(points.length&&!(px.value>points.at(-1)[0]))throw new RangeError('TABLE x breakpoints must be strictly increasing');
          points.push([px.value,py.value]);
        }
        if(x.value<=points[0][0])return make(points[0][1]);
        if(x.value>=points.at(-1)[0])return make(points.at(-1)[1]);
        let i=1;while(i<points.length&&x.value>points[i][0])i++;
        const [x0,y0]=points[i-1],[x1,y1]=points[i],slope=(y1-y0)/(x1-x0);
        return make(y0+(x.value-x0)*slope,combine(x,make(0),slope,0));
      }
      const a=ev(n.left);
      if(n.op==='&'&&a.value===0)return make(0);
      if(n.op==='|'&&a.value!==0)return make(1);
      const b=ev(n.right);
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
  return Object.freeze({nodes:nodeList,evaluate});
}
