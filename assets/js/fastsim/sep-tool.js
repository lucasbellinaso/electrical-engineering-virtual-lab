/** Bounded plain JSON tool for the shared SEP region adapter. No UI or Worker.
 * Used by the AI Connection Worker; no external files or executable input. */
import { runSepRegion } from './sep-region.js';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function fields(x,allowed){if(!object(x)||Object.keys(x).some(k=>!allowed.includes(k)))throw new TypeError('Invalid SEP tool fields');}
function bounded(x,max,name){if(!Number.isInteger(x)||x<1||x>max)throw new RangeError('Invalid '+name+' (maximum '+max+')');}
function flowOptions(o){
  fields(o,['method','tolerance','maxIter','accel','lineSearch']);
  if(o.maxIter!==undefined)bounded(o.maxIter,2000,'maxIter');
}
export function runSepTool(input){
  fields(input,['region','options']);
  const {region}=input,options={...(input.options??{})};
  if(!object(region)||!object(input.options??{}))throw new TypeError('Invalid SEP region/options');
  if(JSON.stringify(input).length>250000)throw new RangeError('SEP request exceeds 250000 characters');
  const rms=region.mode==='rms',three=region.representation==='abc'||region.representation==='012';
  if(!Array.isArray(region.buses)||!Array.isArray(region.branches))throw new TypeError('Expected buses and branches');
  bounded(region.buses.length,rms?30:three?40:100,'bus count');
  if(region.branches.length>(rms?60:200))throw new RangeError('Too many SEP branches');
  const loads=region.buses.reduce((n,b)=>n+(((b?.flow??b)?.loads)?.length??0),0);
  if(loads>120)throw new RangeError('Too many SEP loads (maximum 120)');
  if(region.mode==='flow')flowOptions(options);
  else if(rms){
    fields(options,['machines','tStop','maxStep','relTol','absTol','maxSteps','events','loadFlowOptions']);
    if(!Array.isArray(options.machines)||options.machines.length>20)throw new RangeError('Too many or missing RMS machines');
    if(options.events!==undefined&&(!Array.isArray(options.events)||options.events.length>32))throw new RangeError('Too many or invalid RMS events');
    options.maxSteps??=250;bounded(options.maxSteps,500,'maxSteps');
    if(options.loadFlowOptions!==undefined)flowOptions(options.loadFlowOptions);
  }else fields(options,[]);
  const result=runSepRegion(region,options);
  if(JSON.stringify(result).length>4000000)throw new RangeError('SEP result exceeds 4000000 characters; use a shorter run or smaller region');
  return {ok:result.result.converged!==false,...result};
}
