import { runSepTool } from './sep-tool.js';
self.onmessage=({data})=>{
  try{self.postMessage({result:runSepTool(data)});}
  catch(e){self.postMessage({error:String(e.message??e)});}
};
