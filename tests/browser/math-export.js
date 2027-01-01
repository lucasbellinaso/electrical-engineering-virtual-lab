import {renderLatexSvg,appendLatexSvg} from '../../assets/js/graphics/latex-svg.js';
import {svgToPng} from '../../assets/js/graphics/image-export.js';
const checks=[];
async function test(name,fn){try{await fn();checks.push({name,passed:true});}catch(e){checks.push({name,passed:false,error:String(e.stack||e)});}}
function assert(x,m){if(!x)throw Error(m);}
await test('Greek, indices, fractions, roots, integrals and matrices export as outlines',async()=>{
 for(const expr of ['x^2+y_0','\\omega_n=\\sqrt{k/m}','\\frac{1}{Ls+R}','\\int_0^\\infty e^{-t}\\,dt','\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}','\\mathbf{A}\\hat{x}\\leq\\alpha']){
  const r=await renderLatexSvg(expr,{fontSize:24});const d=new DOMParser().parseFromString(r.svg,'image/svg+xml');
  assert(!d.querySelector('parsererror,foreignObject,image,text,style'),'not portable: '+expr);
  assert(d.querySelectorAll('path[d]').length>0,'no glyph paths: '+expr);assert(r.width>1&&r.height>1&&Number.isFinite(r.baseline),'invalid bounds');
  const png=await svgToPng(r.svg,{width:r.width,height:r.height,dpi:300});
  const b=new Uint8Array(await png.arrayBuffer());assert(b[0]===137&&b.length>100,'invalid PNG');
  const bitmap=await createImageBitmap(png),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;assert(pixels.some((v,i)=>i%4===3&&v>100),'blank raster');
 }
});
// KaTeX gives the size of this drawing in a style attribute, which the policy of this page blocks, as the one of the Lecture.
await test('The arrow of a vector keeps its size without inline styles',async()=>{
 const letter=await renderLatexSvg('F',{fontSize:100}),r=await renderLatexSvg('\\vec{F}',{fontSize:100});
 const arrow=new DOMParser().parseFromString(r.svg,'image/svg+xml').querySelector('svg > svg'),[width,height]=['width','height'].map(name=>Number(arrow?.getAttribute(name)));
 assert(width>letter.width*.3&&width<letter.width*1.5&&height>0,'arrow '+[width,height]+' over a letter of '+letter.width);
 assert(arrow.querySelector('path[d]'),'arrow without a path');assert(!new DOMParser().parseFromString(r.svg,'image/svg+xml').querySelector('[style]'),'style in the exported SVG');
});
await test('Position, rotate, and compose independent annotations',async()=>{
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('width','300');svg.setAttribute('height','160');svg.setAttribute('viewBox','0 0 300 160');
 const a=await appendLatexSvg(svg,'\\frac{V_o}{V_i}',{x:150,y:80,anchor:'middle',rotation:-20,color:'#123456'});
 assert(a.element.getAttribute('transform').includes('rotate(-20)'),'rotation missing');
 await appendLatexSvg(svg,'\\tau',{x:240,y:120});assert(svg.children.length===2,'annotation composition');
 const png=await svgToPng(new XMLSerializer().serializeToString(svg),{width:300,height:160,dpi:600,background:'#fff'});const b=new DataView(await png.arrayBuffer());assert(b.getUint32(16)===1875&&b.getUint32(20)===1000,'PNG size');
 document.body.append(svg);
});
await test('Invalid LaTeX rejected and no CSP violations',async()=>{
 let rejected=false;try{await renderLatexSvg('\\notARealCommand');}catch{rejected=true;}assert(rejected,'invalid expression accepted');assert(!window.__csp?.length,'CSP violation '+window.__csp);
});
await test('Scientific figure composition with mixed math and shapes',async()=>{
 const {resolveFigureStyle,figureSize}=await import('../../assets/js/graphics/figure-styles.js');
 const {exportScientificFigure}=await import('../../assets/js/graphics/scientific-export.js');
 const style=resolveFigureStyle('ieee'),size=figureSize(style);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const frame={figure:{x:0,y:0,width:size.width,height:size.height}};
 const annotations=[{id:'label',type:'text',text:'Voltage $v_o$ (V)',points:[{x:.1,y:.7}]},{id:'arrow',type:'arrow',points:[{x:.2,y:.5},{x:.5,y:.2}]}];
 const out=await exportScientificFigure(svg,{style,frame,annotations});
 const text=await out.text(),parsed=new DOMParser().parseFromString(text,'image/svg+xml');
 assert(!parsed.querySelector('parsererror,foreignObject,image'),'not portable');
 assert(parsed.querySelectorAll('[data-annotation-id]').length===2,'annotations missing');
 assert(parsed.documentElement.getAttribute('width')===style.widthMm+'mm','physical width');
 const png=await exportScientificFigure(svg,{style,frame,annotations,format:'png'});
 const b=new DataView(await png.arrayBuffer());assert(b.getUint32(16)===1980&&b.getUint32(20)===1500,'IEEE pixel dimensions');
});
await test('Existing SVG text slots render mixed math and export outlines',async()=>{
 const {figureText}=await import('../../assets/js/graphics/figure-text.js');
 const {outlineFigureSvg}=await import('../../assets/js/graphics/figure-math-dom.js');
 const label=figureText('Voltage $v_o$ (V)');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><text x="150" y="50" text-anchor="middle" font-size="16" fill="#000000">'+label+'</text></svg>';
 const out=await outlineFigureSvg(svg),parsed=new DOMParser().parseFromString(out,'image/svg+xml');
 assert(!parsed.querySelector('parsererror,foreignObject,text'),'not outlined');assert(parsed.querySelector('path[d]'),'missing math path');
});
window.__workerChecks=checks;
