self.onmessage=async ({data})=>{try{const {instance}=await WebAssembly.instantiate(data,{});self.postMessage(instance.exports.step(1.25));}catch(e){self.postMessage({error:String(e)});}};
