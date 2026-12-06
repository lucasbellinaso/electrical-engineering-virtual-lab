// A thin fixture contract shared by Node and Chromium validation drivers.
import {LINEAR_XYCE_CASES,eevlNetlist,xyceNetlist,runEEVL,parseXyceCSV,commonRows,validateLinearOutput} from './xyce-linear.mjs';

export async function loadXyceCases(mode='linear') {
  let cases;
  if(mode==='gummel-poon'){
    ({GUMMEL_POON_XYCE_CASES:cases}=await import('./xyce-gummel-poon.mjs'));
  }else if(mode==='main-components'){
    ({MAIN_COMPONENT_XYCE_CASES:cases}=await import('./xyce-main-components.mjs'));
  }else if(mode==='extended'||mode===true){
    cases=(await Promise.all([
      import('./xyce-extended-dc.mjs'),import('./xyce-extended-dependent.mjs'),import('./xyce-extended-waveforms.mjs')
    ])).flatMap(m=>m.EXTENDED_DC_CASES??m.EXTENDED_DEPENDENT_CASES??m.EXTENDED_WAVEFORM_CASES);
  }else if(mode==='linear'||mode===false){
    cases=LINEAR_XYCE_CASES.map(c=>({id:c.id,kind:c.kind,
      metadata:{absoluteTolerance:c.absoluteTolerance,relativeTolerance:c.relativeTolerance},
      eevlNetlist:eevlNetlist(c),xyceNetlist:xyceNetlist(c),
      runEEVL:()=>runEEVL(c),parseXyceCSV:text=>parseXyceCSV(text,c),
      commonRows:output=>commonRows(output,c),validate:output=>validateLinearOutput(output,c)}));
  }else{
    throw new RangeError('Unknown Xyce fixture suite: '+mode);
  }
  if(!cases.length||new Set(cases.map(c=>c.id)).size!==cases.length)throw new Error('Empty or duplicate Xyce fixture suite');
  for(const c of cases){
    if(!/^[a-z0-9][a-z0-9.-]*$/.test(c.id)||!['op','dc','ac','tran'].includes(c.kind)||
      typeof c.eevlNetlist!=='string'||typeof c.xyceNetlist!=='string'||
      ['runEEVL','parseXyceCSV','validate'].some(k=>typeof c[k]!=='function'))throw new TypeError('Invalid Xyce fixture contract: '+c.id);
  }
  return cases;
}
export function comparisonRows(c,output){return c.commonRows?c.commonRows(output):output.rows;}
export function compareXyceRows(c,a,b){
  const left=comparisonRows(c,a),right=comparisonRows(c,b);
  if(!left.length||left.length!==right.length)throw new Error('Cross-engine grid length mismatch: '+c.id);
  const differences=left[0].values.map(()=>0);
  for(let i=0;i<left.length;i++){
    const x=left[i],y=right[i];
    if(!Number.isFinite(x.x)||!Number.isFinite(y.x)||Math.abs(x.x-y.x)>1e-7*Math.max(Math.abs(x.x),Math.abs(y.x),1e-12))throw new Error('Cross-engine grid mismatch: '+c.id);
    if(x.values.length!==differences.length||y.values.length!==differences.length||![...x.values,...y.values].every(Number.isFinite))throw new Error('Cross-engine channel mismatch: '+c.id);
    for(let j=0;j<differences.length;j++)differences[j]=Math.max(differences[j],Math.abs(x.values[j]-y.values[j]));
  }
  return {id:c.id,points:left.length,maximumDifference:Math.max(...differences),channelMaximumDifferences:differences};
}
