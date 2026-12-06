import {runRequest} from './runner.js';
window.renderEEVL=async request=>{
 const envelope=await runRequest(request);
 const files=(envelope.result?.fileBundle?.files??[]).map(({content,...meta})=>({...meta,base64:content}));
 // Keep one copy of the binary payload in the browser-to-Node bridge.
 if(envelope.result)delete envelope.result.fileBundle;
 return {envelope,files};
};
