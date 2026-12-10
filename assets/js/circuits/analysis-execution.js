import {createWorkerTaskManager} from '../workers/task-manager.js';
/** Bounded shared lane for op/ac/tran; the caller owns the request ({kind,netlist,options}) and any AbortSignal. */
export function createCircuitAnalysisExecution({timeoutMs=30000,maxQueue=2}={}){
  return createWorkerTaskManager({timeoutMs,maxQueue,
    createWorker:()=>new Worker(new URL('./analysis-worker.js',import.meta.url),{type:'module'}),
    decode:(data,id)=>{
      if(data?.id!==id)return null;
      if(data.error)return {type:'error',error:Object.assign(new Error(data.error.message),{code:data.error.code,lineNumber:data.error.lineNumber,...(data.error.details?{details:data.error.details}:{})})};
      return {type:'result',result:data.result};
    }
  });
}
