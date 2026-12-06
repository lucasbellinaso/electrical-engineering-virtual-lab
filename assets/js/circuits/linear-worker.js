import {solveLinearDC} from './linear-netlist.js';
self.addEventListener('message',event=>{
  const {id,payload}=event.data??{};
  try{self.postMessage({id,result:solveLinearDC(payload?.netlist,payload?.options)});}
  catch(error){self.postMessage({id,error:{code:error?.code??'circuit-error',message:String(error?.message??error),lineNumber:error?.lineNumber??null}});}
});
