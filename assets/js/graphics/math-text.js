import {appendLatexSvg} from './latex-svg.js';
// Mixed text has explicit $...$ math; \$ is a literal dollar. No HTML is interpreted.
export function splitMathText(value,mode='mixed'){
 if(typeof value!=='string'||value.length>10000||!['plain','latex','mixed'].includes(mode))throw Error('Invalid math text');
 // Interpreter 'latex' (MATLAB style): text that already carries $...$ delimiters is mixed text; without any it is one math expression.
 if(mode==='latex'&&/(^|[^\\])\$/.test(value))mode='mixed';
 if(mode!=='mixed')return [{kind:mode,value}];
 const parts=[];let buf='',math=false;
 for(let i=0;i<value.length;i++){
  const c=value[i];if(c==='\\'&&value[i+1]==='$'){buf+=math?'\\$':'$';i++;continue;}
  if(c==='$'){if(buf)parts.push({kind:math?'latex':'plain',value:buf});buf='';math=!math;}else buf+=c;
 }
 if(math)throw Error('Unclosed math delimiter');if(buf||!parts.length)parts.push({kind:'plain',value:buf});return parts;
}
const esc=s=>s.replace(/[\\{}$%&#_^~]/g,c=>({'\\':'\\textbackslash{}','{':'\\{','}':'\\}','$':'\\$','%':'\\%','&':'\\&','#':'\\#','_':'\\_','^':'\\textasciicircum{}','~':'\\textasciitilde{}'}[c]));
export function mathTextLatex(value,mode='mixed'){return splitMathText(value,mode).map(p=>p.kind==='latex'?'{'+p.value+'}':'\\text{'+esc(p.value)+'}').join('');}
export async function appendMathText(target,value,{mode='mixed',...opts}={}){
 if(!value)return null;
 return appendLatexSvg(target,mathTextLatex(value,mode),opts);
}
