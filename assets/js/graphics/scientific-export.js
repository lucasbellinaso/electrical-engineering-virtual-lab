import {renderFigureAnnotations} from './figure-annotations.js';
import {figureSize} from './figure-styles.js';
import {svgToPng} from './image-export.js';
// Compose a trusted renderer-produced SVG with permanent figure annotations.
// The renderer must use the same frame/viewBox; physical output size is independent of UI size.
export async function exportScientificFigure(svg,{style,annotations=[],frame,format='svg'}={}){
 if(!style||!['svg','png'].includes(format)||!frame)throw Error('Invalid scientific export');
 const size=figureSize(style),doc=svg.ownerDocument,copy=svg.cloneNode(true),r=frame.figure;
 if(!r||![r.x,r.y,r.width,r.height].every(Number.isFinite)||r.width<=0||r.height<=0)throw Error('Invalid figure bounds');
 copy.setAttribute('viewBox',[r.x,r.y,r.width,r.height].join(' '));copy.setAttribute('width',style.widthMm+'mm');copy.setAttribute('height',style.heightMm+'mm');copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
 await renderFigureAnnotations(copy,annotations,frame);
 if(copy.querySelector('foreignObject'))throw Error('Scientific SVG cannot contain foreignObject');
 const source=new doc.defaultView.XMLSerializer().serializeToString(copy);
 return format==='svg'?new Blob([source],{type:'image/svg+xml'}):svgToPng(source,{...size,background:style.background,document:doc});
}
