import {initialize} from '../../../assets/js/common.js';
import {language} from '../../../assets/js/i18n.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import {functions,solve,gradientArrow} from './model.js';
import {encodeProject,decodeProject,saveProject,createProjectSaveGuard} from '../../../assets/js/project-files.js';
import {createSessionStore} from '../../../assets/js/project-sessions.js';
import {newRecoveryKey,packRecovery,listRecoveries} from '../../../assets/js/project-recovery.js';
const $=id=>document.getElementById(id), plot=$('plot');
let dictionary={},result=null,index=0,view='2d',timer=null;
let projectHandle=null,projectSaved=null;
const saveGuard=createProjectSaveGuard();
const tr=key=>dictionary[language]?.[key]??dictionary.en?.[key]??key;
const num=x=>Number.isFinite(x)?new Intl.NumberFormat('en',{useGrouping:false,maximumSignificantDigits:6}).format(x):'\u2014';
const latex=(node,text,display=false)=>katex.render(text,node,{displayMode:display,throwOnError:false});
const equations={p:String.raw`\mathbf{p}_k=-H_k\nabla f(\mathbf{x}_k)`,update:String.raw`\mathbf{x}_{k+1}=\mathbf{x}_k+\alpha_k\mathbf{p}_k`,wolfe:String.raw`f(\mathbf{x}_k+\alpha_k\mathbf{p}_k)\le f(\mathbf{x}_k)+c_1\alpha_k\nabla f_k^T\mathbf{p}_k,\quad |\nabla f_{k+1}^T\mathbf{p}_k|\le c_2|\nabla f_k^T\mathbf{p}_k|`,bfgs:String.raw`H_{k+1}=(I-\rho_k s_k y_k^T)H_k(I-\rho_k y_k s_k^T)+\rho_k s_k s_k^T,\quad s_k=x_{k+1}-x_k,\;y_k=\nabla f_{k+1}-\nabla f_k,\;\rho_k=1/(y_k^T s_k)`};
function translate(){document.querySelectorAll('[data-m]').forEach(e=>e.textContent=tr(e.dataset.m));document.querySelectorAll('[data-option]').forEach(e=>e.textContent=tr(e.dataset.option));document.querySelectorAll('[data-math]').forEach(e=>latex(e,e.dataset.math));document.querySelectorAll('[data-equation]').forEach(e=>latex(e,equations[e.dataset.equation],true));$('play').textContent=tr(timer?'pause':'play');if(result)render();}
function stop(){if(timer){clearInterval(timer);timer=null;}$('play').textContent=tr('play');}
function run(){stop();const id=$('function').value,spec=functions[id],initial=spec.dimension===1?[Number($('x0').value)]:[Number($('x0').value),Number($('y0').value)];try{if([$('x0'),...(spec.dimension===2?[$('y0')]:[]),$('tol'),$('maxIter'),$('maxEval')].some(e=>!e.checkValidity()||e.value.trim()===''))throw Error('invalid');result=solve(id,initial,{tol:Number($('tol').value),maxIter:Number($('maxIter').value),maxEval:Number($('maxEval').value)});index=0;$('error').textContent='';render();}catch(e){console.error(e);$('error').textContent=tr('invalid');}}
function choose(id){const spec=functions[id];$('x0').value=spec.initial[0];$('y0').value=spec.initial[1]??0;$('y-label').hidden=spec.dimension===1;$('view3d').disabled=spec.dimension===1;if(spec.dimension===1)view='2d';run();}
function render(){if(!result)return;const spec=functions[$('function').value],h=result.history,indexSafe=Math.min(index,h.length-1);index=indexSafe;const item=h[index];$('summary').textContent=`${tr('iteration')} ${index} / ${h.length-1} \u00b7 ${tr(result.status)} \u00b7 ${tr('evaluations')}: ${result.evaluations}`;$('next').disabled=index>=h.length-1; $('view2d').setAttribute('aria-pressed',view==='2d');$('view3d').setAttribute('aria-pressed',view==='3d');latex($('equation'),spec.latex,true);$('global-minimum').textContent=tr('globalMinima')+': '+spec.minima.map(point=>'('+point.map(num).join(', ')+')').join('  |  ')+(spec===functions.himmelblau?' - '+tr('himmelblauMinima'):'');$('local-minima').hidden=!spec.localMinima;$('local-minima').textContent=spec.localMinima?tr('localMinima'):'';const d=$('step-detail');d.replaceChildren();const title=document.createElement('h3');title.textContent=tr('selected')+' '+index;d.append(title);const detail=document.createElement('div');d.append(detail);const val=v=>Number.isFinite(v)?Number(v.toPrecision(5)).toString():'\\text{--}';latex(detail,String.raw`\mathbf{x}=${item.x.map(val).join(',\;')},\quad f=${val(item.fun)},\quad \|\nabla f\|_\infty=${val(Math.max(...(item.gradient??[NaN]).map(Math.abs)))}` ,true);
 if(item.gradient){const gradDetail=document.createElement('div');d.append(gradDetail);latex(gradDetail,String.raw`\nabla f(\mathbf{x}_{${index}})=(${item.gradient.map(val).join(',\;')})`,true);}
 if(item.direction){const extra=document.createElement('div');d.append(extra);latex(extra,String.raw`\mathbf{p}_{${index-1}}=(${item.direction.map(val).join(',\;')}),\quad \alpha_{${index-1}}=${val(item.stepSize)}`,true);}
 const body=$('history');body.replaceChildren();h.forEach((step,i)=>{const row=document.createElement('tr');if(i===index)row.className='selected';row.tabIndex=0;row.setAttribute('aria-label',`${tr('iteration')} ${i}`);const vals=[i,step.x.map(num).join(', '),num(step.fun),step.gradient?num(Math.max(...step.gradient.map(Math.abs))):'\u2014',step.stepSize==null?'\u2014':num(step.stepSize),step.evaluations];for(const v of vals){const cell=document.createElement('td');cell.textContent=v;row.append(cell);}row.addEventListener('click',()=>{stop();index=i;render();});row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();row.click();}});body.append(row);});draw(spec,h.slice(0,index+1));}
function draw(spec,steps){const [lo,hi]=spec.range,n=81,axis=Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1)),path=steps.map(s=>s.x),z=steps.map(s=>s.fun);let traces,layout={margin:{l:55,r:20,t:20,b:50},showlegend:false,uirevision:'minimum-'+$('function').value+'-'+view};if(spec.dimension===1){const values=axis.map(x=>spec.fn([x]));traces=[{x:axis,y:values,mode:'lines',line:{color:'#1469aa'}},{x:path.map(x=>x[0]),y:z,mode:'lines+markers',line:{color:'#d97706'},marker:{size:8}}];layout.xaxis={range:[lo,hi],title:{text:'x'}};layout.yaxis={range:[Math.min(...values)-1,Math.max(...values)*1.05+1],title:{text:'f(x)'}};}else{const grid=axis.map(y=>axis.map(x=>spec.fn([x,y])));if(view==='2d'){traces=[{x:axis,y:axis,z:grid,type:'contour',colorscale:'Blues',contours:{coloring:'heatmap'},showscale:false},{x:path.map(v=>v[0]),y:path.map(v=>v[1]),mode:'lines+markers',line:{color:'#d97706',width:3},marker:{size:8}}];layout.xaxis={range:[lo,hi],title:{text:'x'}};layout.yaxis={range:[lo,hi],title:{text:'y'},scaleanchor:'x'};}else{traces=[{x:axis,y:axis,z:grid,type:'surface',colorscale:'Blues',showscale:false,opacity:0.85},{x:path.map(v=>v[0]),y:path.map(v=>v[1]),z,mode:'lines+markers',type:'scatter3d',line:{color:'#d97706',width:6},marker:{size:4,color:'#d97706'}}];layout.scene={xaxis:{range:[lo,hi],title:{text:'x'}},yaxis:{range:[lo,hi],title:{text:'y'}},zaxis:{title:{text:'f(x,y)'}}};}}
 if(spec.localMinima){const points=spec.localMinima;if(view==='3d')traces.push({type:'scatter3d',mode:'markers',x:points.map(p=>p[0]),y:points.map(p=>p[1]),z:points.map(p=>spec.fn(p)),marker:{size:5,color:'#b42318',symbol:'circle'},hoverinfo:'skip'});else traces.push({mode:'markers',x:points.map(p=>p[0]),y:points.map(p=>p[1]),marker:{size:9,color:'#b42318',symbol:'x'},hoverinfo:'skip'});}
 const minima=spec.minima; if(spec.dimension===2&&view==='3d') traces.push({type:'scatter3d',mode:'markers',x:minima.map(p=>p[0]),y:minima.map(p=>p[1]),z:minima.map(p=>spec.fn(p)),marker:{size:7,color:'#16805d',symbol:'diamond'},hoverinfo:'skip'}); else traces.push({mode:'markers',x:minima.map(p=>p[0]),y:minima.map(p=>spec.dimension===1?spec.fn(p):p[1]),marker:{size:13,color:'#16805d',symbol:'star',line:{color:'#ffffff',width:1}},hoverinfo:'skip'});
 const current=steps[steps.length-1], arrow=gradientArrow(current.gradient,spec.range);
 if(arrow){
  const startX=current.x[0], startY=spec.dimension===1?current.fun:current.x[1], endX=startX+arrow[0], endY=spec.dimension===1?startY:startY+arrow[1];
  if(spec.dimension===2&&view==='3d'){
   traces.push({type:'scatter3d',mode:'lines',x:[startX,endX],y:[startY,endY],z:[current.fun,current.fun],line:{color:'#b52e83',width:8},hoverinfo:'skip'});
   traces.push({type:'cone',x:[endX],y:[endY],z:[current.fun],u:[arrow[0]],v:[arrow[1]],w:[0],anchor:'tip',sizemode:'absolute',sizeref:(hi-lo)*0.05,colorscale:[[0,'#b52e83'],[1,'#b52e83']],showscale:false,hoverinfo:'skip'});
  } else layout.annotations=[{xref:'x',yref:'y',axref:'x',ayref:'y',x:endX,y:endY,ax:startX,ay:startY,text:'',showarrow:true,arrowhead:3,arrowsize:1.4,arrowwidth:3,arrowcolor:'#b52e83'}];
 }
 const selected=path[path.length-1]; if(spec.dimension===2&&view==='3d') traces.push({type:'scatter3d',mode:'markers',x:[selected[0]],y:[selected[1]],z:[z[z.length-1]],marker:{size:8,color:'#c2410c'},hoverinfo:'skip'}); else traces.push({mode:'markers',x:[selected[0]],y:[spec.dimension===1?z[z.length-1]:selected[1]],marker:{size:14,color:'#c2410c',line:{color:'#ffffff',width:2}},hoverinfo:'skip'});
 Plotly.react(plot,traces,layout,{responsive:true,displaylogo:false}).then(()=>{plot.removeAllListeners('plotly_click');if(view==='2d')plot.on('plotly_click',event=>{const pt=event.points?.[0];if(!pt||!Number.isFinite(pt.x))return;$('x0').value=pt.x;if(spec.dimension===2&&Number.isFinite(pt.y))$('y0').value=pt.y;projectChanged();run();});});}
$('function').addEventListener('change',e=>{choose(e.target.value);projectChanged();});$('run').addEventListener('click',run);$('view2d').addEventListener('click',()=>{view='2d';render();});$('view3d').addEventListener('click',()=>{view='3d';render();});$('reset').addEventListener('click',()=>{stop();index=0;render();});$('next').addEventListener('click',()=>{stop();index=Math.min(index+1,result.history.length-1);render();});$('play').addEventListener('click',()=>{if(timer){stop();return;}if(index>=result.history.length-1)index=0;timer=setInterval(()=>{if(index>=result.history.length-1){stop();return;}index++;render();},700);$('play').textContent=tr('pause');});document.addEventListener('languagechange',()=>{if(dictionary.en)translate();});
const recovery=document.createElement('div');recovery.hidden=true;recovery.innerHTML='<p data-m="projectRecovery"></p><label><span data-m="projectRecoverySelect"></span><select id="project-recovery-select"></select></label><div class="actions"><button class="button" type="button" id="project-restore" data-m="projectRestore"></button><button class="button" type="button" id="project-dismiss" data-m="projectDismiss"></button></div>';$('project-status').after(recovery);
const storageStatus=document.createElement('p');storageStatus.setAttribute('role','status');recovery.after(storageStatus);
let store=null,recoveries=[],recoveryPending=true,storageFailed=false,sessionTimer=null,sessionQueue=Promise.resolve();
const sessionKey='minimum-search',ownKey=newRecoveryKey(sessionKey);
const projectFields=['function','x0','y0','tol','maxIter','maxEval'];
const projectData=()=>Object.fromEntries(projectFields.map(id=>[id,id==='function'?$(id).value:Number($(id).value)]));
const validProject=data=>Object.keys(data).length===projectFields.length&&projectFields.every(id=>Object.hasOwn(data,id))&&Object.hasOwn(functions,data.function)&&['x0','y0','tol','maxIter','maxEval'].every(id=>typeof data[id]==='number'&&Number.isFinite(data[id]))&&data.tol>=1e-14&&data.tol<=1&&Number.isInteger(data.maxIter)&&data.maxIter>=1&&data.maxIter<=1000&&Number.isInteger(data.maxEval)&&data.maxEval>=1&&data.maxEval<=10000;
const projectSnapshot=()=>JSON.stringify(projectFields.map(id=>$(id).value));
const projectDirty=()=>projectSaved!==null&&projectSnapshot()!==projectSaved;
function queueSession(action){sessionQueue=sessionQueue.then(action).catch(()=>{storageFailed=true;storageStatus.textContent=tr('projectStorageError');});return sessionQueue;}
function scheduleSession(){
 clearTimeout(sessionTimer);if(recoveryPending||!store||storageFailed)return;
 sessionTimer=setTimeout(()=>{
  if(!projectDirty()){queueSession(()=>store.remove(ownKey));return;}
  if(projectFields.some(id=>!$(id).checkValidity()||$(id).value.trim()==='')||!validProject(projectData()))return;
  const text=encodeProject(sessionKey,projectData());queueSession(()=>store.write(ownKey,packRecovery(text)));
 },400);
}
function projectChanged(){$('project-status').textContent=projectDirty()?tr('projectUnsaved'):'';scheduleSession();}
for(const id of projectFields)$(id).addEventListener('input',projectChanged);
window.addEventListener('beforeunload',event=>{if(projectDirty()){event.preventDefault();event.returnValue='';}});
async function saveConfiguration(saveAs){
 let token;try{if(projectFields.some(id=>!$(id).checkValidity()||$(id).value.trim()==='')||!validProject(projectData()))throw Error('invalid');
  const snapshot=projectSnapshot(),text=encodeProject('minimum-search',projectData());
  token=saveGuard.begin();const handle=await saveProject(text,'minimum-search.json',saveAs?null:projectHandle);if(!saveGuard.isCurrent(token))return;
  projectHandle=handle;projectSaved=snapshot;$('project-status').textContent=projectDirty()?tr('projectUnsaved'):tr(handle?'projectSaved':'projectDownloaded');scheduleSession();
 }catch(error){if((token===undefined||saveGuard.isCurrent(token))&&error.name!=='AbortError')$('project-status').textContent=tr('projectError');}
}
$('project-save').addEventListener('click',()=>saveConfiguration(false));
$('project-save-as').addEventListener('click',()=>saveConfiguration(true));
async function openConfiguration(file,handle=null){if(!file)return;try{
 if(file.size>2_000_000)throw Error('size');const data=decodeProject(await file.text(),'minimum-search',validProject);
 saveGuard.invalidate();$('function').value=data.function;choose(data.function);for(const id of projectFields)$(id).value=data[id];run();projectHandle=handle;projectSaved=projectSnapshot();$('project-status').textContent=tr('projectOpened');scheduleSession();
 }catch{$('project-status').textContent=tr('projectError');}}
$('project-open').addEventListener('click',async()=>{
 if(projectDirty()&&!confirm(tr('projectDiscard')))return;
 if(typeof window.showOpenFilePicker==='function')try{const [handle]=await window.showOpenFilePicker({types:[{description:'JSON',accept:{'application/json':['.json']}}],multiple:false});await openConfiguration(await handle.getFile(),handle);}catch(error){if(error.name!=='AbortError')$('project-status').textContent=tr('projectError');}
 else{$('project-file').value='';$('project-file').click();}
});
$('project-file').addEventListener('change',event=>openConfiguration(event.target.files?.[0]));
$('project-restore').addEventListener('click',()=>{
 if(projectDirty()&&!confirm(tr('projectDiscard')))return;
 const selected=recoveries[Number($('project-recovery-select').value)];let data;try{data=decodeProject(selected.text,sessionKey,validProject);}catch{$('project-status').textContent=tr('projectRecoveryInvalid');return;}
 saveGuard.invalidate();$('function').value=data.function;choose(data.function);for(const id of projectFields)$(id).value=data[id];run();projectHandle=null;
 // A recovered snapshot is still unsaved, even if it matches the initial defaults.
 projectSaved='recovered';recovery.hidden=true;recoveryPending=false;$('project-status').textContent=tr('projectRecovered');
 queueSession(()=>store.write(ownKey,packRecovery(encodeProject(sessionKey,data))));
});
$('project-dismiss').addEventListener('click',()=>{const selected=recoveries[Number($('project-recovery-select').value)];queueSession(()=>store.remove(selected.key)).then(()=>{recoveries=recoveries.filter(x=>x.key!==selected.key);showRecoveries();if(!recoveries.length){recoveryPending=false;scheduleSession();}});});
function showRecoveries(){const select=$('project-recovery-select');select.replaceChildren();for(const [i,item] of recoveries.entries()){const option=document.createElement('option');option.value=String(i);option.textContent=item.updatedAt?new Intl.DateTimeFormat(language,{dateStyle:'short',timeStyle:'medium'}).format(item.updatedAt)+' · '+item.key.slice(-6):tr('projectRecoveryOlder');select.append(option);}recovery.hidden=!recoveries.length;}
async function initializeRecovery(){
 try{store=createSessionStore(window.indexedDB,'eevl-project-sessions:'+new URL('../../../',import.meta.url).pathname);recoveries=await listRecoveries(store,sessionKey);
  if(recoveries.length){showRecoveries();recoveryPending=false;scheduleSession();return;}
  recoveryPending=false;scheduleSession();
 }catch(error){recoveryPending=false;storageFailed=true;storageStatus.textContent=tr('projectStorageError');console.warn('Session recovery:',error);}
}
try{const response=await fetch(new URL('./locales.json',import.meta.url));if(!response.ok)throw Error('locales');dictionary=await response.json();await initialize();$('function').value='rosenbrock';translate();choose('rosenbrock');projectSaved=projectSnapshot();initializeRecovery();}catch(error){console.error(error);$('error').textContent='Unable to load / N\u00e3o foi poss\u00edvel carregar.';}
