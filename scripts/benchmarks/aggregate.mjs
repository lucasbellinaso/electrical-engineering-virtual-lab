import {markdownReport} from './runner.mjs';
export function aggregateReports(reports) {
  const flat=reports.flat();
  for(const r of flat)if(r?.schema!=='eevl-benchmark/1'||!Array.isArray(r.results))throw new TypeError('Invalid benchmark report');
  return {schema:'eevl-benchmark-collection/1',reports:flat,
    summary:{reports:flat.length,candidates:flat.reduce((n,r)=>n+r.results.length,0),ineligible:flat.reduce((n,r)=>n+r.results.filter(c=>!c.eligible).length,0)}};
}
export function collectionMarkdown(collection) {
  return '# Benchmark collection\n\n'+collection.reports.map((r,i)=>'## Run '+(i+1)+'\n\nEnvironment: '+JSON.stringify(r.environment).replace(/[\r\n]/g,' ')+'\n\n'+markdownReport(r)).join('\n');
}
