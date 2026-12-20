// Link project scripts in the caller scope and external functions before validated translation.
import { sourcePiece, sliceSourcePiece, joinSourcePieces } from '../../source-map.js';
import { parse } from '../parser.js';
import { executableStem, conflictingFile, protectedFunctionName } from './protected-names.js';
import { makeScriptError } from './support.js';

function children(node) {
  return Object.entries(node || {}).filter(([k,v])=>k!=='loc' && k!=='nameLoc' && v && typeof v==='object').flatMap(([,v])=>Array.isArray(v)?v:[v]);
}
export function linkExternalFiles(source, files, knownVariables = [], externalFunctionNames = new Set(), provenance = null) {
  const candidates=new Map(),included=new Map(),active=new Set(),parsedFiles=new Map();
  for(const [filename,text] of Object.entries(files || {})){
    const leaf=filename.split('/').pop(),stem=executableStem(leaf);
    if(!stem||conflictingFile(leaf)||typeof text!=='string')continue;
    if(!candidates.has(stem))candidates.set(stem,[]);
    candidates.get(stem).push({filename,text});
  }
  if(!candidates.size)return source;
  const fail=detail=>{throw makeScriptError('internalError',{detail});};
  function get(name){
    const group=candidates.get(name);
    if(group.length!==1)fail('Ambiguous source file: '+name);
    if(!parsedFiles.has(name)){
      const {filename,text}=group[0],parsed=parse(text);
      parsedFiles.set(name,{filename,text,ast:parsed.ok?parsed.ast:null});
    }
    const result=parsedFiles.get(name);
    if(!result.ast)fail('Invalid source file: '+result.filename);
    return result;
  }
  // Reserve accessible function names even if the entry script never invokes them.
  for(const [name,group] of candidates){
    if(group.length!==1)continue;
    const {filename,text}=group[0],parsed=parse(text);
    if(!parsed.ok)continue;
    parsedFiles.set(name,{filename,text,ast:parsed.ast});
    if(!parsed.ast.body.length && parsed.ast.functions.length)externalFunctionNames.add(name);
  }
  // Generated names must not be expressible by any identifier already present in the project.
  const occupied=new Set((String(source)+'\n'+Object.values(files||{}).filter(v=>typeof v==='string').join('\n')).match(/[\p{L}_][\p{L}\p{N}_]*/gu)||[]);
  for(const name of [...candidates.keys(),...knownVariables])occupied.add(name);
  let privateSerial=0;
  const scriptHelpers=new Map(), returnMarkers=new Set();
  function freshPrivate(){let name;do{name='eevlPrivateFn_'+(++privateSerial);}while(occupied.has(name)||protectedFunctionName(name));occupied.add(name);return name;}
  let expandedBytes=0;
  function expand(text,known,depth=0,inheritedLocal=new Set(),isScript=false,file=''){
    if(depth>32)fail('External script recursion limit');
    expandedBytes+=text.length;
    if(expandedBytes>2_000_000)fail('Linked source exceeds size limit');
    const parsed=parse(text,{knownVariables:[...known]});
    if(!parsed.ok)return [sourcePiece(text,file)];
    const ast=parsed.ast,local=new Set([...inheritedLocal,...ast.functions.map(f=>f.name)]),replacements=[];
    const piece=sourcePiece(text,file),privateNames=new Map();
    const replaceName=(loc,name)=>replacements.push([loc.start,loc.end,[sourcePiece(name,file,loc.start,text)]]);
    if(file){
      const names=new Set();
      for(const fn of ast.functions){
        if(names.has(fn.name))fail('Duplicate function in '+file+': '+fn.name);
        names.add(fn.name);
        if(protectedFunctionName(fn.name))throw makeScriptError('protectedName',{name:fn.name});
      }
      let namesForFile=scriptHelpers.get(file);
      if(!namesForFile){namesForFile=new Map();for(const fn of ast.functions.slice(isScript?0:1))namesForFile.set(fn.name,freshPrivate());scriptHelpers.set(file,namesForFile);}
      for(const fn of ast.functions.slice(isScript?0:1)){const name=namesForFile.get(fn.name);privateNames.set(fn.name,name);replaceName(fn.nameLoc,name);}
    }
    const checkPrivateBinding=name=>{if(privateNames.has(name))throw makeScriptError('protectedName',{name});};
    const marker=isScript?freshPrivate():null;
    if(marker)returnMarkers.add(marker);
    let inScriptBody=isScript;
    function include(name,scope){
      if(!candidates.has(name)||local.has(name)||scope.has(name)||included.has(name))return;
      const f=get(name);
      if(f.ast.body.length||!f.ast.functions.length)return;
      if(f.ast.functions[0].name!==name)fail('Function name must match filename: '+name);
      included.set(name,[]);
      included.set(name,expand(f.text,new Set(),depth+1,new Set(),false,f.filename));
    }
    function expression(n,scope){
      if(!n||typeof n!=='object')return;
      if(n.type==='AnonFn'){
        for(const p of n.params)if(!p.ignored)checkPrivateBinding(p.name);
        const inner=new Set([...scope,...n.params.filter(p=>!p.ignored).map(p=>p.name)]);
        expression(n.body,inner);return;
      }
      if(n.type==='Ident'||n.type==='FuncHandle'){
        if(privateNames.has(n.name)&&!scope.has(n.name)){
          const start=n.loc.start+(n.type==='FuncHandle'?1:0);
          // Handles may contain whitespace after @; locate the exact identifier.
          const at=text.indexOf(n.name,start);
          if(at<start||at+n.name.length>n.loc.end)fail('Invalid private function reference');
          replaceName({start:at,end:at+n.name.length},privateNames.get(n.name));
        }else include(n.name,scope);
      }
      for(const child of children(n))expression(child,scope);
    }
    function bind(n,scope){
      if(n?.type==='Ident'){checkPrivateBinding(n.name);scope.add(n.name);}
      else if(n?.type==='CallOrIndex'&&n.callee?.type==='Ident'){
        for(const arg of n.args)expression(arg,scope);
        checkPrivateBinding(n.callee.name);scope.add(n.callee.name);
      }else if(n?.type==='Field'||n?.type==='CallOrIndex'){ // campo de estrutura: r.a = v, s(k).a = v
        let c=n;
        while(c&&(c.type==='Field'||c.type==='CallOrIndex')){if(c.type==='CallOrIndex')for(const arg of c.args)expression(arg,scope);c=c.type==='Field'?c.object:c.callee;}
        if(c?.type==='Ident'){checkPrivateBinding(c.name);scope.add(c.name);}
      }
    }
    function block(body,scope){
      for(const s of body||[]){
        const e=s.expression;
        if(s.type==='ExprStmt'&&e?.type==='Ident'&&!scope.has(e.name)&&!local.has(e.name)&&candidates.has(e.name)){
          const f=get(e.name);
          if(f.ast.body.length||!f.ast.functions.length){
            if(active.has(e.name))fail('Recursive external script: '+e.name);
            active.add(e.name);
            const body=expand(f.text,scope,depth+1,local,true,f.filename);
            active.delete(e.name);
            replacements.push([s.loc.start,s.loc.end,[sourcePiece('\n',null),...body,sourcePiece('\n',null)]]);
            continue;
          }
        }
        switch(s.type){
          case 'Return':
            if(inScriptBody)replacements.push([s.loc.start,s.loc.end,[sourcePiece(marker+';\n',file,s.loc.start,text)]]);
            break;
          case 'Assign':expression(s.value,scope);for(const t of s.targets)bind(t,scope);break;
          case 'Decl':for(const d of s.declarators){expression(d.init,scope);checkPrivateBinding(d.name);scope.add(d.name);}break;
          case 'If':
            expression(s.condition,scope);block(s.body,scope);
            for(const ei of s.elseifs){expression(ei.condition,scope);block(ei.body,scope);}
            block(s.elseBody,scope);break;
          case 'While':expression(s.condition,scope);block(s.body,scope);break;
          case 'For':case 'Parfor':
            expression(s.iterable,scope);expression(s.workers,scope);bind(s.variable,scope);block(s.body,scope);break;
          case 'Switch':
            expression(s.subject,scope);for(const c of s.cases){for(const v of c.values)expression(v,scope);block(c.body,scope);}
            block(s.otherwise?.body,scope);break;
          default:expression(s,scope);
        }
      }
    }
    block(ast.body,known);
    inScriptBody=false;
    for(const fn of ast.functions){
      const params=[...fn.params,...fn.outputs].filter(p=>!p.ignored).map(p=>p.name);
      for(const name of params)checkPrivateBinding(name);
      const scope=new Set(params);
      for(const b of fn.argumentBlocks||[])expression(b,scope);
      block(fn.body,scope);
    }
    function renderRange(start,end){
      const pieces=[];let cursor=start;
      for(const [a,b,value] of replacements.filter(([a,b])=>a>=start&&b<=end).sort((x,y)=>x[0]-y[0])){pieces.push(sliceSourcePiece(piece,cursor,a),...value);cursor=b;}
      pieces.push(sliceSourcePiece(piece,cursor,end));return pieces;
    }
    if(!isScript)return renderRange(0,text.length);
    const end=ast.functions[0]?.loc.start??text.length;
    const key='script:'+file;
    if(ast.functions.length&&!included.has(key))included.set(key,renderRange(end,text.length));
    // A synthetic loop provides a structured exit without introducing caller variables.
    // Its unique condition is replaced by a compiler-only block after parsing.
    return [sourcePiece('while '+marker+'\n',null),...renderRange(0,end),sourcePiece('\nbreak;\nend\n',null)];
  }
  const main=expand(String(source),new Set(knownVariables));
  const linked=joinSourcePieces([...main,...[...included.values()].flatMap(p=>[sourcePiece('\n',null),...p])]);
  if(provenance){provenance.lines=linked.lines;provenance.returnMarkers=returnMarkers;}
  return linked.source;
}
