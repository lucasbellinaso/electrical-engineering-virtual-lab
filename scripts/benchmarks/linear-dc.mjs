import {benchmark,summarize} from './runner.mjs';
import {aggregateReports} from './aggregate.mjs';
import {linearMetrics} from './metrics.mjs';
import {asDense} from './spice-lu.mjs';
import {PRESETS,solveNodalCircuit} from '../../simulators/electrical-circuits/nodal-analysis/model.js';
import {solveLinearDC} from '../../assets/js/circuits/linear-netlist.js';
const references={
  'two-node-current':[80/7,50/7],
  'wheatstone-bridge':[12,8,8,-1/15],
  'supernode-dc':[72/19,186/19,162/19,-39/19]
};
export async function compareLinearDC({environment={},memory=null,yieldBetweenTrials=null}={}){
  const reports=[];
  for(const [id,expected] of Object.entries(references)){
    const circuit=PRESETS.find(p=>p.id===id),netlist=['reference',...circuit.components.map(c=>`${c.id} ${c.from} ${c.to} ${c.value}`),'.op','.end'].join('\n');
    const candidates=[{id:'existing-nodal-dc',run:input=>solveNodalCircuit(input.circuit)},
      {id:'shared-linear-netlist',run:input=>solveLinearDC(input.netlist)}];
    if(yieldBetweenTrials)for(const c of candidates)c.cleanup=yieldBetweenTrials;
    const report=await benchmark({id:'linear-dc/'+id,metadata:{reference:'Independent rational solutions in docs/validation/nodal-analysis.md',expected,
      tolerances:{absolute:1e-9,backward:1e-12,kclAmperes:1e-10,powerWatts:1e-8},
      workloads:'End-to-end model workflows: legacy structured DTO versus new numeric text including parsing. Not an isolated solver comparison; no automatic migration decision.',
      pivotPolicy:'Legacy absTol 1e-12; new sparse fixed pivot floor <1e-18. Only ordinary nonsingular cases compared.'},
      makeInput:()=>structuredClone({circuit,netlist}),candidates,
      validate:(result,_input,{candidate})=>{
        const old=candidate==='existing-nodal-dc';
        const fixture=old?{A:result.matrix.A,B:result.matrix.b.map(v=>[v]),expected:expected.map(v=>[v]),complex:false}:
          asDense({n:result.system.G.rows,A:result.system.G,B:Array.from(result.system.b),expected});
        const x=Array.from(old?result.matrix.solution:result.system.solution,v=>[v]),m=linearMetrics(fixture,x);
        return {valid:m.absolute<=1e-9&&m.backwardError<=1e-12&&result.maxKclResidual<=1e-10&&Math.abs(result.powerBalanceError)<=1e-8,
          metrics:{...m,maxKclResidual:result.maxKclResidual,powerBalanceError:result.powerBalanceError}};
      }
    },{warmups:5,samples:30,environment,memory});
    for(const c of report.results)c.statistics.totalMs=summarize(c.trials.filter(t=>t.phase==='sample'&&t.valid).map(t=>t.prepareMs+t.runMs));
    reports.push(report);
  }
  return aggregateReports(reports);
}
