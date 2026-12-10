import {runCircuitAnalysis} from './analysis-core.js';
self.addEventListener('message',event=>{
  const {id,payload}=event.data??{};
  try{self.postMessage({id,result:runCircuitAnalysis(payload)});}
  catch(error){self.postMessage({id,error:{code:error?.code??'circuit-error',message:String(error?.message??error),lineNumber:error?.lineNumber??null,...(error?.details&&typeof error.details==='object'?{details:structuredClone(error.details)}:{})}});}
});
