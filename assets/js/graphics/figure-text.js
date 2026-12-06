// Transport for SVG renderers that would otherwise interpret dollar-delimited strings themselves.
// Pure module. The source is still stored verbatim in the figure spec.
const sep='\u2063',prefix=sep+sep,dollar='\uff04';
export function figureText(value,mode='auto'){
 if(typeof value!=='string'||!value)return value;
 if(mode==='none')return value.includes('$')?prefix+'p'+sep+value.replaceAll('$',dollar):value;
 if(mode==='latex')return prefix+'l'+sep+value.replaceAll('$',dollar);
 let count=0;for(let i=0;i<value.length;i++){if(value[i]==='\\'&&value[i+1]==='$'){i++;continue;}if(value[i]==='$')count++;}
 if(count&&count%2===0)return prefix+'m'+sep+value.replaceAll('$',dollar);
 if(value.includes('$'))return prefix+'p'+sep+value.replaceAll('\\$','$').replaceAll('$',dollar);
 return value;
}
export function decodeFigureText(value){
 if(typeof value!=='string'||!value.startsWith(prefix)||value[3]!==sep)return null;
 const mode={p:'plain',l:'latex',m:'mixed'}[value[2]];
 return mode?{mode,value:value.slice(4).replaceAll(dollar,'$')}:null;
}

// Shared, pure identifier formatting for Workspace and figure labels.
const greekNames=new Set(['alpha','beta','gamma','delta','epsilon','theta','lambda','mu','nu','xi','pi','rho','sigma','tau','phi','psi','omega','Gamma','Delta','Theta','Lambda','Xi','Pi','Sigma','Phi','Psi','Omega']);
export function automaticVariableLatex(name,value){
 if(typeof name!=='string')return null;
 const parts=name.split('_');
 const token=x=>greekNames.has(x)?'\\'+x:/^[\p{L}\p{N}]+$/u.test(x)?x:null;
 const base=token(parts.shift());if(!base||parts.some(x=>!token(x)))return null;
 const matrix=value&&value.rows>1&&value.cols>1;
 return (matrix?'\\mathbf{'+base+'}':base)+(parts.length?'_{'+parts.map(token).join('\\,')+'}':'');
}
export function resolveVariableLatex(name,value,mode='auto',custom){
 if(custom==='none')return null;
 if(custom&&custom!=='auto')return custom;
 return mode==='none'?null:automaticVariableLatex(name,value);
}

// Use a single math expression for coordinate/value labels, with plain fallback.
export function coordinateMath(trace,key,fallback,value,separator=': '){
 const latex=trace?.[key+'Display'];
 return latex?figureText(latex+'\\mathrel{'+(separator.includes('=')?'=':':')+'}'+value,'latex'):fallback+separator+value;
}
