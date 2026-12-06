// Pure notation policy; never infer physical meaning from a variable name or plot call.
const greek=Object.fromEntries([...('αβγδεζηθικλμνξοπρστυφχψωϑϕϵϱςΓΔΘΛΞΠΣΥΦΨΩ')].map((c,i)=>[c,['alpha','beta','gamma','delta','epsilon','zeta','eta','theta','iota','kappa','lambda','mu','nu','xi','o','pi','rho','sigma','tau','upsilon','phi','chi','psi','omega','vartheta','varphi','varepsilon','varrho','varsigma','Gamma','Delta','Theta','Lambda','Xi','Pi','Sigma','Upsilon','Phi','Psi','Omega'][i]]));
const letters=/^[A-Za-z\u0370-\u03ff\u1f00-\u1fff][A-Za-z0-9_\u0370-\u03ff\u1f00-\u1fff]*$/u;
const symbol=s=>[...s].map(c=>Object.hasOwn(greek,c)?(greek[c]==='o'?'o':'\\'+greek[c]+' '):c).join('').trimEnd();
export function isMatrixShape(shape=[1,1]){
 if(!Array.isArray(shape)||shape.length<1||shape.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Invalid variable dimensions');
 return shape.filter(n=>n>=2).length>=2;
}
export function identifierLatex(name,shape=[1,1],{latex}={}){
 if(typeof name!=='string'||!letters.test(name)||name.length>256)throw Error('Invalid mathematical identifier');
 const bold=isMatrixShape(shape);
 if(latex!==undefined){if(typeof latex!=='string'||!latex.trim()||latex.length>10000)throw Error('Invalid explicit LaTeX');return latex;}
 const [head,...subs]=name.split('_');
 // Greek letters must remain Greek; boldsymbol may render lowercase Greek italic in KaTeX.
 // Latin matrices use upright mathbf; Greek matrices use upright bold text where the font supports it.
 const root=bold?'\\mathbf{'+symbol(head)+'}':symbol(head);
 const sub=subs.map(s=>s?(/^[A-Za-z]{2,}$/.test(s)?'\\mathrm{'+s+'}':symbol(s)):'\\_').join('\\,');
 return root+(subs.length?'_{'+sub+'}':'');
}
export function createNotationRegistry(initial={}){
 const names=new Map();
 function set(name,latex){identifierLatex(name,[1,1],{latex});names.set(name,latex);}
 for(const [name,latex] of Object.entries(initial))set(name,latex);
 return {set,delete:name=>names.delete(name),clear:()=>names.clear(),get:(name,shape)=>identifierLatex(name,shape,{latex:names.get(name)}),snapshot:()=>Object.fromEntries(names)};
}
