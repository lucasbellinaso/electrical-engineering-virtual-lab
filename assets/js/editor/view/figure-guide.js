import {strokeIcon} from '../../ui/icons.js?v=1.1.172';
import {FIGURE_PRESETS, UNITS_PER_MM, figureBox, rulerStep} from './figure-guide-geometry.js?v=1.1.172';
import {exportCanvas} from './canvas-export.js?v=1.1.172';

const NS = 'http://www.w3.org/2000/svg';
const TEXT = {
  'pt-BR': {title:'Área de desenho', rulers:'Mostrar réguas e áreas de desenho', single:'IEEE — uma coluna', double:'IEEE — duas colunas', custom:'Personalizado…', add:'Adicionar área de desenho', drag:'Mover área de desenho', remove:'Excluir área de desenho', width:'Largura máxima (mm)', height:'Altura máxima (mm)', apply:'Aplicar', cancel:'Cancelar', settings:'Tamanho personalizado'},
  en: {title:'Drawing area', rulers:'Show rulers and drawing areas', single:'IEEE — single column', double:'IEEE — double column', custom:'Custom…', add:'Add drawing area', drag:'Move drawing area', remove:'Delete drawing area', width:'Maximum width (mm)', height:'Maximum height (mm)', apply:'Apply', cancel:'Cancel', settings:'Custom size'},
  es: {title:'Área de dibujo', rulers:'Mostrar reglas y áreas de dibujo', single:'IEEE — una columna', double:'IEEE — dos columnas', custom:'Personalizado…', add:'Añadir área de dibujo', drag:'Mover área de dibujo', remove:'Eliminar área de dibujo', width:'Anchura máxima (mm)', height:'Altura máxima (mm)', apply:'Aplicar', cancel:'Cancelar', settings:'Tamaño personalizado'},
};
const node = (name, attrs = {}) => { const el = document.createElementNS(NS, name); for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, String(value)); return el; };

/** Independent view overlay. Areas never modify the document or its exported SVG. */
export function mountFigureGuide({view, getLang = () => 'en', getName = () => 'canvas', onError = console.error}) {
  const host = view.svg.parentElement;
  const overlay = node('svg', {class:'canvas-figure-guide', 'aria-hidden':'true'}); host.append(overlay);
  const panel = document.createElement('div'); panel.className = 'canvas-guide-settings'; panel.hidden = true;
  panel.setAttribute('role','dialog'); panel.setAttribute('aria-modal','false');
  panel.innerHTML = '<div class="canvas-guide-settings-title"><strong></strong><button type="button" data-action="cancel">×</button></div><label><span></span><input type="number" data-field="width" min="1" max="2000" step="0.1"></label><label><span></span><input type="number" data-field="height" min="1" max="2000" step="0.1"></label><div class="canvas-guide-settings-actions"><button class="ce-btn" type="button" data-action="apply"></button><button class="ce-btn" type="button" data-action="cancel"></button></div>';
  document.body.append(panel);
  const widthInput=panel.querySelector('[data-field="width"]'), heightInput=panel.querySelector('[data-field="height"]');
  const context = document.createElement('div'); context.className = 'canvas-guide-context'; context.hidden = true;
  const removeButton = document.createElement('button'); removeButton.type = 'button'; removeButton.className = 'ce-btn'; removeButton.append(strokeIcon('clear', {className:'ce-icon'}), document.createElement('span'));
  const svgButton = document.createElement('button'); svgButton.type='button'; svgButton.className='ce-btn'; svgButton.dataset.export='svg';
  const pngButton = document.createElement('button'); pngButton.type='button'; pngButton.className='ce-btn'; pngButton.dataset.export='png';
  context.append(svgButton,pngButton,removeButton); document.body.append(context);
  const pngPanel = document.createElement('div'); pngPanel.className='canvas-guide-settings canvas-guide-png'; pngPanel.hidden=true; pngPanel.setAttribute('role','dialog'); pngPanel.setAttribute('aria-modal','false');
  pngPanel.innerHTML='<div class="canvas-guide-settings-title"><strong></strong><button type="button" data-action="cancel">×</button></div><label><span></span><select data-field="dpi"><option value="300">300 DPI</option><option value="600">600 DPI</option><option value="1200">1200 DPI</option></select></label><div class="canvas-guide-settings-actions"><button class="ce-btn" type="button" data-action="save"></button><button class="ce-btn" type="button" data-action="cancel"></button></div>';
  document.body.append(pngPanel); let exportArea = null;
  const areas = []; let selected = null, contextArea = null, nextId = 1, visible = false, dragging = null, panelDrag = null;
  let custom = {width:88.9,height:216}, pendingWorld = null;
  const grid = () => view.getGridSize?.() || 10;
  const snap = (n) => Math.round(n / grid()) * grid();
  const t = () => TEXT[getLang()] ?? TEXT.en;
  function labels() {
    const words = t();
    panel.setAttribute('aria-label',words.settings); panel.querySelector('strong').textContent = words.settings;
    widthInput.parentElement.querySelector('span').textContent = words.width; heightInput.parentElement.querySelector('span').textContent = words.height;
    panel.querySelector('[data-action="apply"]').textContent = words.apply;
    for (const el of panel.querySelectorAll('[data-action="cancel"]')) { el.setAttribute('aria-label',words.cancel); if (el.textContent !== '×') el.textContent = words.cancel; }
    removeButton.querySelector('span').textContent = words.remove;
    const extra = ({'pt-BR':{svg:'Exportar área em SVG',png:'Exportar área em PNG',dpi:'Resolução',save:'Salvar',empty:'Não há conteúdo visível dentro da área.',limit:'A imagem excede o limite de tamanho do PNG.'},en:{svg:'Export area as SVG',png:'Export area as PNG',dpi:'Resolution',save:'Save',empty:'There is no visible content inside the area.',limit:'The image exceeds the PNG size limit.'},es:{svg:'Exportar área en SVG',png:'Exportar área en PNG',dpi:'Resolución',save:'Guardar',empty:'No hay contenido visible dentro del área.',limit:'La imagen supera el límite de tamaño del PNG.'}})[getLang()] ?? {svg:'Export area as SVG',png:'Export area as PNG',dpi:'Resolution',save:'Save',empty:'There is no visible content inside the area.',limit:'The image exceeds the PNG size limit.'};
    svgButton.textContent=extra.svg; pngButton.textContent=extra.png; pngPanel.setAttribute('aria-label',extra.png); pngPanel.querySelector('strong').textContent=extra.png; pngPanel.querySelector('label span').textContent=extra.dpi; pngPanel.querySelector('[data-action="save"]').textContent=extra.save;
    for (const button of pngPanel.querySelectorAll('[data-action="cancel"]')) {button.setAttribute('aria-label',words.cancel); if(button.textContent!=='×')button.textContent=words.cancel;}
    for (const area of areas) { area.handle.title = `${words.drag} ${area.id}`; area.handle.setAttribute('aria-label', `${words.drag} ${area.id}`); }
  }
  function setVisible(value) { visible = value; render(); }
  function selectArea(area) { selected = area; for (const a of areas) a.handle.classList.toggle('is-selected', a === area); render(); }
  function removeArea(area) {
    const index = areas.indexOf(area); if (index < 0) return;
    area.handle.remove(); areas.splice(index,1); context.hidden = true; contextArea = null;
    selected = areas[Math.min(index,areas.length-1)] ?? null; selectArea(selected); view.svg.focus({preventScroll:true});
  }
  function addArea(template, preset, world = null) {
    const vb = view.getViewBox(), previous = selected && figureBox(selected);
    const x = world?.x ?? (previous ? selected.x + Math.ceil(previous.w / grid()) * grid() + grid() : vb.x + vb.w * .15);
    const y = world?.y ?? (previous ? selected.y : vb.y + vb.h * .15);
    const area = {id:nextId++, x:snap(x), y:snap(y), width:template.width, height:template.height, preset};
    const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'canvas-figure-handle'; host.append(handle); area.handle = handle;
    handle.addEventListener('pointerdown', (event) => { if (event.button !== 0) return; context.hidden = true; selectArea(area); dragging = {area,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,x:area.x,y:area.y}; handle.setPointerCapture(event.pointerId); event.preventDefault(); });
    handle.addEventListener('focus', () => selectArea(area));
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); removeArea(area); return; }
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]; if (!d) return;
      event.preventDefault(); event.stopPropagation(); area.x+=d[0]*grid(); area.y+=d[1]*grid(); selectArea(area);
    });
    handle.addEventListener('contextmenu', (event) => { event.preventDefault(); event.stopPropagation(); selectArea(area); contextArea=area; context.hidden=false; context.style.left=`${Math.max(0,Math.min(event.clientX, window.innerWidth-210))}px`; context.style.top=`${Math.max(0,Math.min(event.clientY, window.innerHeight-context.offsetHeight))}px`; svgButton.focus({preventScroll:true}); });
    areas.push(area); selectArea(area); labels(); setVisible(true);
  }
  function render() {
    const vb=view.getViewBox(), sr=view.svg.getBoundingClientRect(), hr=host.getBoundingClientRect();
    const sx=sr.width/vb.w, sy=sr.height/vb.h, ox=sr.left-hr.left, oy=sr.top-hr.top;
    const x=(world)=>ox+(world-vb.x)*sx, y=(world)=>oy+(world-vb.y)*sy;
    overlay.setAttribute('viewBox',`0 0 ${hr.width||1} ${hr.height||1}`); overlay.replaceChildren();
    for (const area of areas) {
      const box=figureBox(area); area.handle.hidden=!visible;
      if (visible) { overlay.append(node('rect',{class:'canvas-guide-boundary',x:x(box.x),y:y(box.y),width:box.w*sx,height:box.h*sy})); area.handle.style.left=`${x(box.x)}px`; area.handle.style.top=`${y(box.y)}px`; }
    }
    if (!visible) return;
    overlay.append(node('rect',{class:'canvas-guide-ruler',x:ox,y:oy,width:sr.width,height:24}),node('rect',{class:'canvas-guide-ruler',x:ox,y:oy,width:32,height:sr.height}));
    for (const axis of ['x','y']) {
      const scale=(axis==='x'?sx:sy)*UNITS_PER_MM, origin=selected?.[axis] ?? 0;
      const start=axis==='x'?vb.x:vb.y, end=start+(axis==='x'?vb.w:vb.h), step=rulerStep(scale);
      const first=Math.ceil((start-origin)/UNITS_PER_MM/step)*step;
      for (let mm=first,count=0;origin+mm*UNITS_PER_MM<=end && count<500;mm+=step,count++) {
        const p=axis==='x'?x(origin+mm*UNITS_PER_MM):y(origin+mm*UNITS_PER_MM);
        const line=axis==='x'?{x1:p,y1:oy+18,x2:p,y2:oy+24}:{x1:ox+26,y1:p,x2:ox+32,y2:p};
        overlay.append(node('line',{class:'canvas-guide-tick',...line}));
        const text=node('text',{class:'canvas-guide-number',x:axis==='x'?p+2:ox+2,y:axis==='x'?oy+13:p-2}); text.textContent=String(mm); overlay.append(text);
      }
    }
    const unit=node('text',{class:'canvas-guide-number',x:ox+3,y:oy+13}); unit.textContent='mm'; overlay.append(unit);
  }
  const showSettings=()=>{widthInput.value=custom.width; heightInput.value=custom.height; panel.hidden=false; widthInput.focus();};
  panel.querySelector('[data-action="apply"]').addEventListener('click',()=>{ if (!widthInput.reportValidity() || !heightInput.reportValidity()) return; custom={width:Number(widthInput.value),height:Number(heightInput.value)}; panel.hidden=true; if(pendingWorld){addArea(custom,'custom',pendingWorld);pendingWorld=null;} view.svg.focus({preventScroll:true}); });
  for (const button of panel.querySelectorAll('[data-action="cancel"]')) button.addEventListener('click',()=>{panel.hidden=true;pendingWorld=null;view.svg.focus({preventScroll:true});});
  const title = panel.querySelector('.canvas-guide-settings-title');
  title.addEventListener('pointerdown',(event)=>{if(event.button!==0 || event.target.closest('button')) return; const r=panel.getBoundingClientRect(); panel.style.transform='none'; panel.style.left=`${r.left}px`; panel.style.top=`${r.top}px`; panelDrag={x:event.clientX,y:event.clientY,left:r.left,top:r.top}; title.setPointerCapture(event.pointerId); event.preventDefault();});
  title.addEventListener('pointermove',(event)=>{if(!panelDrag)return;panel.style.left=`${Math.max(0,Math.min(window.innerWidth-panel.offsetWidth,panelDrag.left+event.clientX-panelDrag.x))}px`;panel.style.top=`${Math.max(0,Math.min(window.innerHeight-panel.offsetHeight,panelDrag.top+event.clientY-panelDrag.y))}px`;});
  title.addEventListener('pointerup',()=>{panelDrag=null;}); title.addEventListener('pointercancel',()=>{panelDrag=null;});
  panel.addEventListener('keydown',(event)=>{if(event.key==='Escape'){event.stopPropagation();panel.querySelector('[data-action="cancel"]').click();}});
  removeButton.addEventListener('click',()=>{if(contextArea) removeArea(contextArea);});
  async function saveArea(format, area, dpi=300) {
    try { const ok=await exportCanvas(view,{format,area:figureBox(area),dpi,name:getName(),onClipped:()=>onError(new Error(({'pt-BR':'A figura foi exportada com conteúdo cortado nos limites da área.',es:'La figura se exportó con contenido recortado en los límites del área.'})[getLang()] ?? 'The figure was exported with content clipped at the area boundary.'))}); if(!ok) onError(new Error(({'pt-BR':'Não há conteúdo visível dentro da área.',es:'No hay contenido visible dentro del área.'})[getLang()] ?? 'There is no visible content inside the area.')); }
    catch(error) { if(error.message==='PNG_SIZE_LIMIT') onError(new Error(({'pt-BR':'A imagem excede o limite de tamanho do PNG.',es:'La imagen supera el límite de tamaño del PNG.'})[getLang()] ?? 'The image exceeds the PNG size limit.')); else onError(error); }
  }
  svgButton.addEventListener('click',()=>{const area=contextArea;context.hidden=true;if(area) void saveArea('svg',area);});
  pngButton.addEventListener('click',()=>{if(!contextArea)return;exportArea={...contextArea};context.hidden=true;pngPanel.hidden=false;pngPanel.querySelector('select').focus();});
  pngPanel.querySelector('[data-action="save"]').addEventListener('click',()=>{const area=exportArea,dpi=Number(pngPanel.querySelector('select').value);pngPanel.hidden=true;if(area) void saveArea('png',area,dpi);});
  for(const button of pngPanel.querySelectorAll('[data-action="cancel"]'))button.addEventListener('click',()=>{pngPanel.hidden=true;selected?.handle.focus({preventScroll:true});});
  pngPanel.addEventListener('keydown',(event)=>{if(event.key==='Escape'){event.stopPropagation();pngPanel.querySelector('[data-action="cancel"]').click();}});
  const pngTitle=pngPanel.querySelector('.canvas-guide-settings-title'); let pngDrag=null;
  pngTitle.addEventListener('pointerdown',(event)=>{if(event.button!==0||event.target.closest('button'))return;const r=pngPanel.getBoundingClientRect();pngPanel.style.transform='none';pngPanel.style.left=`${r.left}px`;pngPanel.style.top=`${r.top}px`;pngDrag={x:event.clientX,y:event.clientY,left:r.left,top:r.top};pngTitle.setPointerCapture(event.pointerId);event.preventDefault();});
  pngTitle.addEventListener('pointermove',(event)=>{if(!pngDrag)return;pngPanel.style.left=`${Math.max(0,Math.min(window.innerWidth-pngPanel.offsetWidth,pngDrag.left+event.clientX-pngDrag.x))}px`;pngPanel.style.top=`${Math.max(0,Math.min(window.innerHeight-pngPanel.offsetHeight,pngDrag.top+event.clientY-pngDrag.y))}px`;});
  pngTitle.addEventListener('pointerup',()=>{pngDrag=null;});pngTitle.addEventListener('pointercancel',()=>{pngDrag=null;});
  const dismiss = (event)=>{if (!context.hidden && !context.contains(event.target) && !event.target.closest?.('.canvas-figure-handle')) context.hidden=true;};
  const escape = (event)=>{if(event.key==='Escape'&&!context.hidden){context.hidden=true;selected?.handle.focus({preventScroll:true});}};
  const moveArea = (event)=>{if(!dragging || event.pointerId!==dragging.pointerId)return; const vb=view.getViewBox(),rect=view.svg.getBoundingClientRect(); dragging.area.x=snap(dragging.x+(event.clientX-dragging.clientX)*vb.w/rect.width); dragging.area.y=snap(dragging.y+(event.clientY-dragging.clientY)*vb.h/rect.height); render();};
  const endArea = (event)=>{if(!dragging || event.pointerId!==dragging.pointerId)return; const area=dragging.area; dragging=null; area.handle.focus({preventScroll:true});};
  window.addEventListener('pointermove',moveArea); window.addEventListener('pointerup',endArea); window.addEventListener('pointercancel',endArea);
  document.addEventListener('pointerdown',dismiss); document.addEventListener('keydown',escape);
  const unregister = view.addContextMenuProvider?.(({kind,world})=>{
    const lang=getLang(), words=({'pt-BR':{ruler:'Mostrar régua',add:'Adicionar área de desenho',export:'Exportar figura',custom:'Personalizado…'},es:{ruler:'Mostrar regla',add:'Añadir área de dibujo',export:'Exportar figura',custom:'Personalizado…'}})[lang] ?? {ruler:'Show ruler',add:'Add drawing area',export:'Export figure',custom:'Custom…'};
    if(kind==='canvas') return [{id:'guide-ruler',label:words.ruler,checked:visible,run:()=>setVisible(!visible)},{id:'guide-add',label:words.add,children:[{id:'guide-single',label:t().single,run:()=>addArea(FIGURE_PRESETS.ieeeSingle,'ieeeSingle',world)},{id:'guide-double',label:t().double,run:()=>addArea(FIGURE_PRESETS.ieeeDouble,'ieeeDouble',world)},{id:'guide-custom',label:words.custom,run:()=>{pendingWorld=world;showSettings();}}]}];
    return [{id:'selection-export',label:words.export,children:['png','svg'].map(format=>({id:'selection-export-'+format,label:format.toUpperCase(),run:async()=>{try{await exportCanvas(view,{format,selection:true,name:getName()});}catch(error){onError(error);}}}))}];
  });
  const observer=new MutationObserver(render); observer.observe(view.svg,{attributes:true,attributeFilter:['viewBox']});
  const resize=typeof ResizeObserver==='function'?new ResizeObserver(render):null; resize?.observe(host);
  labels(); render();
  return {
    refreshLabels:labels,
    capture() { return {visible,custom:{...custom},selected:areas.indexOf(selected),areas:areas.map(({x,y,width,height,preset})=>({x,y,width,height,preset}))}; },
    restore(snapshot) {
      context.hidden=true;contextArea=null;dragging=null;pendingWorld=null;panel.hidden=true;pngPanel.hidden=true;
      for(const area of areas)area.handle.remove();areas.length=0;selected=null;nextId=1;
      custom=snapshot?.custom ? {...snapshot.custom} : {width:88.9,height:216};
      for(const area of snapshot?.areas ?? [])addArea(area,area.preset,{x:area.x,y:area.y});
      selectArea(areas[snapshot?.selected] ?? areas.at(-1) ?? null);setVisible(Boolean(snapshot?.visible));
    },
    destroy(){unregister?.();observer.disconnect();resize?.disconnect();document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);window.removeEventListener('pointermove',moveArea);window.removeEventListener('pointerup',endArea);window.removeEventListener('pointercancel',endArea);overlay.remove();for(const area of areas) area.handle.remove();panel.remove();pngPanel.remove();context.remove();}
  };
}
