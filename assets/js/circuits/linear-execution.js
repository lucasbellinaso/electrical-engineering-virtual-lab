import {createWorkerTaskManager} from '../workers/task-manager.js';
/** Reuse the bounded shared lane; caller owns input/AbortSignal and results. */
export function createLinearCircuitExecution({timeoutMs=30000,maxQueue=2}={}){
  return createWorkerTaskManager({timeoutMs,maxQueue,
    createWorker:()=>new Worker(new URL('./linear-worker.js',import.meta.url),{type:'module'}),
    decode:(data,id)=>{
      if(data?.id!==id)return null;
      if(data.error)return {type:'error',error:Object.assign(new Error(data.error.message),{code:data.error.code,lineNumber:data.error.lineNumber})};
      return {type:'result',result:data.result};
    }
  });
}
