// EEVL adapter of selected, pinned SciencePlots style data (MIT; see vendor/scienceplots).
// All physical sizes are mm or pt, never dependent on viewport size.
const mm=inches=>inches*25.4;
export const ptToPx=pt=>pt*96/72;
const base={widthMm:mm(3.5),heightMm:mm(2.625),dpi:300,fontPt:10,fontFamily:'serif',labelPt:10,tickPt:10,legendPt:10,linePt:1,axisPt:.5,gridPt:.5,tickLengthPt:3,minorTickLengthPt:1.5,tickWidthPt:.5,minorTicks:true,mirrorTicks:true,tickDirection:'in',grid:false,legendFrame:false,background:'#ffffff',ink:'#000000',marginMm:1.27,markerPt:4,palette:['#0C5DA5','#00B945','#FF9500','#FF2C00','#845B97','#474747','#9e9e9e'],dashes:['solid']};
const ieee={widthMm:mm(3.3),heightMm:mm(2.5),dpi:600,fontPt:8,labelPt:8,tickPt:8,legendPt:8,fontFamily:'Times, serif',palette:['#000000','#ff0000','#0000ff','#008000'],dashes:['solid','dash','dot','dashdot']};
const presets={science:{},ieee,'ieee-single':ieee,'ieee-double':{...ieee,widthMm:183},nature:{widthMm:mm(3.3),heightMm:mm(2.5),fontPt:7,labelPt:7,tickPt:7,legendPt:7,fontFamily:'Arial, sans-serif',markerPt:3},notebook:{widthMm:mm(8),heightMm:mm(6),fontPt:16,labelPt:16,tickPt:16,legendPt:16,fontFamily:'sans-serif',linePt:2,axisPt:1,gridPt:1,tickLengthPt:6,minorTickLengthPt:3,tickWidthPt:1},thesis:{widthMm:150,heightMm:95,fontPt:11,labelPt:11,tickPt:10,legendPt:10},presentation:{widthMm:240,heightMm:140,fontPt:18,labelPt:18,tickPt:16,legendPt:16,linePt:2,fontFamily:'sans-serif'},bright:{palette:['#4477AA','#EE6677','#228833','#CCBB44','#66CCEE','#AA3377','#BBBBBB']},'high-contrast':{palette:['#004488','#DDAA33','#BB5566']},muted:{palette:['#CC6677','#332288','#DDCC77','#117733','#88CCEE','#882255','#44AA99','#999933','#AA4499','#DDDDDD']},vibrant:{palette:['#EE7733','#0077BB','#33BBEE','#EE3377','#CC3311','#009988','#BBBBBB']},grid:{grid:true,legendFrame:true},monochrome:{palette:['#000000'],dashes:['solid','dash','dot','dashdot']}};
export const figureStyleNames=Object.freeze(Object.keys(presets));
const positive=['widthMm','heightMm','dpi','fontPt','labelPt','tickPt','legendPt','linePt','axisPt','gridPt','tickLengthPt','minorTickLengthPt','tickWidthPt','markerPt'];
const hex=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
export function resolveFigureStyle(names=['science'],overrides={}){
 if(typeof names==='string')names=[names];
 if(!Array.isArray(names)||names.some(n=>!Object.hasOwn(presets,n))||!overrides||Object.keys(overrides).some(k=>!Object.hasOwn(base,k)))throw Error('Unknown figure style or property');
 const s={...base,...Object.assign({},...names.map(n=>presets[n])),...overrides};
 if(positive.some(k=>!Number.isFinite(s[k])||s[k]<=0)||!Number.isFinite(s.marginMm)||s.marginMm<0||s.marginMm*2>=Math.min(s.widthMm,s.heightMm)||!hex(s.background)||!hex(s.ink)||!Array.isArray(s.palette)||!s.palette.length||!s.palette.every(hex)||!Array.isArray(s.dashes)||!s.dashes.length||!s.dashes.every(d=>['solid','dash','dot','dashdot'].includes(d))||!['in','out','both'].includes(s.tickDirection)||['minorTicks','mirrorTicks','grid','legendFrame'].some(k=>typeof s[k]!=='boolean')||typeof s.fontFamily!=='string'||!s.fontFamily.trim()||s.fontFamily.length>200)throw Error('Invalid figure style');
 return {...s,palette:[...s.palette],dashes:[...s.dashes]};
}
export function figureSize(style){return {width:style.widthMm*96/25.4,height:style.heightMm*96/25.4,dpi:style.dpi};}
export function seriesAppearance(style,index){if(!Number.isSafeInteger(index)||index<0)throw Error('Invalid series index');return {color:style.palette[index%style.palette.length],dash:style.dashes[index%style.dashes.length],width:ptToPx(style.linePt)};}
export function plotlyStyle(style){
 const axis={showline:true,mirror:style.mirrorTicks?'ticks':false,ticks:style.tickDirection==='in'?'inside':'outside',ticklen:ptToPx(style.tickLengthPt),tickwidth:ptToPx(style.tickWidthPt),linewidth:ptToPx(style.axisPt),showgrid:style.grid,gridwidth:ptToPx(style.gridPt),tickfont:{size:ptToPx(style.tickPt)},title:{font:{size:ptToPx(style.labelPt)}},...(style.minorTicks?{minor:{ticks:'inside',ticklen:ptToPx(style.minorTickLengthPt),tickwidth:ptToPx(style.tickWidthPt)}}:{})};
 return {font:{family:style.fontFamily,size:ptToPx(style.fontPt),color:style.ink},paper_bgcolor:style.background,plot_bgcolor:style.background,colorway:[...style.palette],xaxis:structuredClone(axis),yaxis:structuredClone(axis),legend:{font:{size:ptToPx(style.legendPt)},borderwidth:style.legendFrame?ptToPx(style.axisPt):0}};
}
