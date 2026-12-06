// Language-independent source provenance for text assembled from multiple files.
// Pieces retain the original offset; synthetic separators have no source.
export const sourcePiece=(text,file,offset=0,original=text)=>({text,file,offset,original});
export function sliceSourcePiece(piece,start,end){
  return {...piece,text:piece.text.slice(start,end),offset:piece.offset+start};
}
export function joinSourcePieces(pieces){
  const lines=[null];let generatedLine=1;
  const cache=new Map();
  for(const piece of pieces){
    let originalLine=1;
    if(piece.file!==null){
      let starts=cache.get(piece.original);
      if(!starts){starts=[0];for(let i=0;i<piece.original.length;i++)if(piece.original[i]==='\n')starts.push(i+1);cache.set(piece.original,starts);}
      let lo=0,hi=starts.length;while(lo+1<hi){const mid=(lo+hi)>>1;if(starts[mid]<=piece.offset)lo=mid;else hi=mid;}originalLine=lo+1;
    }
    for(const part of piece.text.split(/(?<=\n)/)){
      if(piece.file!==null&&part.trim()&&!lines[generatedLine])lines[generatedLine]={file:piece.file,line:originalLine};
      if(part.endsWith('\n')){generatedLine++;originalLine++;lines.push(null);}
    }
  }
  return {source:pieces.map(p=>p.text).join(''),lines};
}
export function sourceLocation(lines,line){
  return Number.isInteger(line)&&lines?.[line]?lines[line]:null;
}
// Resolve each requested breakpoint in its own file; never slide into another file.
export function resolveSourceBreakpoints(lines,executable,requests){
  const result=[];
  for(const req of requests){
    const file=typeof req==='number'?'':req?.file,line=typeof req==='number'?req:req?.line;
    if(typeof file!=='string'||!Number.isInteger(line)||line<1)continue;
    let best=Infinity,generated=[];
    for(const n of executable||[]){
      const loc=lines?sourceLocation(lines,n):{file:'',line:n};
      if(loc?.file!==file||loc.line<line)continue;
      if(loc.line<best){best=loc.line;generated=[];}
      if(loc.line===best)generated.push(n);
    }
    result.push({file,line,resolved:Number.isFinite(best)?best:null,generated});
  }
  return result;
}
export function mapSourceBreakpoints(lines,executable,requests){
  if(!lines)return requests.filter(n=>typeof n==='number');
  return [...new Set(resolveSourceBreakpoints(lines,executable,requests).flatMap(r=>r.generated))];
}
