// Reuse the same spec-to-Plotly normalization, colors and styles as the interactive view.
import {buildPlot} from '../../assets/js/ui/figures/figures-plot.js';
import {renderCartesianSvg} from '../../assets/js/graphics/cartesian-svg.js';
export function renderHeadlessFigure(request){
 if(request.format!=='svg')throw Error('Headless PNG is not implemented; export SVG or use the browser renderer');
 const {spec}=request;
 if(spec.axes.some(a=>a.dim3||a.polar||a.yright||a.equal||a.grid.minor||a.texts.length||a.traces.some(t=>!['line','stairs','scatter'].includes(t.kind))))throw Error('Unsupported headless figure; use the browser renderer');
 const normalized=buildPlot(spec);
 if(spec.plotStyle&&spec.plotStyle!=='default'||JSON.stringify(normalized,(key,value)=>key==='hovertemplate'?undefined:value).includes('\u2063\u2063'))throw Error('Scientific style or LaTeX requires the browser renderer');
 const svg=renderCartesianSvg(normalized,{background:request.background});
 return new Blob([svg],{type:'image/svg+xml'});
}
