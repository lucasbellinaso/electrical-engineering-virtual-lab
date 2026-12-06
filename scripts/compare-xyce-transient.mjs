#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import {performance} from 'node:perf_hooks';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const [netlistPath,referencePath,...flags]=process.argv.slice(2);
const stripXyceOptions=flags.includes('--strip-xyce-options');
const includePaths=[];let invalidFlag;
for(let i=0;i<flags.length;i++){
  if(flags[i]==='--strip-xyce-options')continue;
  if(flags[i]==='--include'&&flags[i+1]&&!flags[i+1].startsWith('--')){includePaths.push(flags[++i]);continue;}
  invalidFlag=flags[i];break;
}
if(!netlistPath||!referencePath){
  console.error('Usage: node scripts/compare-xyce-transient.mjs <netlist.cir> <xyce-output.prn> [--strip-xyce-options] [--include <model-file> ...]');
  process.exitCode=2;
}else if(invalidFlag){
  console.error(`Unknown or incomplete option: ${invalidFlag}`);process.exitCode=2;
}else{
  const read=path=>readFileSync(path,'utf8'),hash=text=>createHash('sha256').update(text).digest('hex');
  const sourceNetlist=read(netlistPath),netlist=stripXyceOptions?sourceNetlist.replace(/^\s*\.options\b[^\r\n]*(?:\r?\n|$)/gim,''):sourceNetlist,source=read(referencePath),lines=source.trim().split(/\r?\n/),headers=lines[0].trim().split(/\s+/);
  const files=Object.create(null),includedFiles=[];
  for(const path of includePaths){
    const name=basename(path),key=name.toLowerCase();
    if(Object.keys(files).some(existing=>existing.toLowerCase()===key))throw new Error(`Duplicate include basename: ${name}`);
    files[name]=read(path);includedFiles.push({name,sha256:hash(files[name])});
  }
  const columns=headers.slice(2),rows=lines.slice(1).filter(line=>/^\s*\d/.test(line)).map(line=>line.trim().split(/\s+/).slice(1).map(Number));
  if(rows.some(row=>row.length!==headers.length-1||row.some(value=>!Number.isFinite(value))))throw new Error('Malformed Xyce .prn output');
  const started=performance.now(),out=runCircuitAnalysis({kind:'tran',netlist,files}),elapsedMs=performance.now()-started;
  if(!out.result.converged)throw new Error(`EEVL transient did not converge: ${out.result.reason}`);
  const interpolate=(t,values)=>{
    const time=out.result.time;if(t<time[0]||t>time.at(-1))throw new RangeError('Reference time is outside EEVL output');
    let lo=0,hi=time.length-1;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(time[mid]<=t)lo=mid;else hi=mid;}
    const weight=(t-time[lo])/(time[hi]-time[lo]);
    return values[lo]*(1-weight)+values[hi]*weight;
  };
  const time=out.result.time,commonRows=rows.filter(row=>row[0]>=time[0]&&row[0]<=time.at(-1));
  if(commonRows.length<2)throw new RangeError('Xyce and EEVL outputs have fewer than two shared time samples');
  const normalize=value=>value.toLowerCase().replace(/[{}\s]/g,'');
  const comparisons=columns.map((header,index)=>{
    const expression=header.replace(/^\{(.*)\}$/,'$1'),trace=out.print?.find(item=>normalize(item.expression)===normalize(expression));
    if(!trace)throw new Error(`EEVL did not return requested .print expression ${header}`);
    let squared=0,maximum=0,sumX=0,sumY=0,sumXX=0,sumYY=0,sumXY=0;
    for(const row of commonRows){
      const x=interpolate(row[0],trace.values),y=row[index+1],difference=x-y;
      squared+=difference*difference;maximum=Math.max(maximum,Math.abs(difference));
      sumX+=x;sumY+=y;sumXX+=x*x;sumYY+=y*y;sumXY+=x*y;
    }
    const n=commonRows.length,rmse=Math.sqrt(squared/n),rmsReference=Math.sqrt(sumYY/n);
    const correlation=(n*sumXY-sumX*sumY)/Math.sqrt((n*sumXX-sumX*sumX)*(n*sumYY-sumY*sumY));
    const eevlFinal=interpolate(commonRows.at(-1)[0],trace.values),xyceFinal=commonRows.at(-1)[index+1];
    return {expression,points:n,rmseV:rmse,maxAbsV:maximum,similarityPercent:100*(1-rmse/rmsReference),correlation,
      eevlFinal,xyceFinal,finalDifferenceV:eevlFinal-xyceFinal};
  });
  console.log(JSON.stringify({converged:out.result.converged,elapsedMs,timePointsEEVL:out.result.time.length,timePointsXyce:rows.length,commonTimePoints:commonRows.length,
    accepted:out.result.stats.accepted,rejected:out.result.stats.rejected,newtonFailures:out.result.stats.newtonFailures,
    sourceNetlistSha256:hash(sourceNetlist),eevlNetlistSha256:hash(netlist),xyceOutputSha256:hash(source),includedFiles,adaptations:stripXyceOptions?['removed .options cards from EEVL input only']:[],comparisons},null,2));
}
