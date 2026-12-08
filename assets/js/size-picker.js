// Shared, symbol-only font-size picker for the EEVL Scripts and annotation text.
let pickerId=0;
export function createSizePicker({button, options, value, label, onChange, preserveFocus = false}) {
  const document=button.ownerDocument, window=document.defaultView;
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('focusable','false');
  path.setAttribute('d','M2 4h12M8 4v16M15 11h7m-3.5 0v9'); svg.append(path);
  button.replaceChildren(svg); button.classList.add('s-size-trigger'); button.setAttribute('aria-haspopup','menu'); button.setAttribute('aria-expanded','false');
  const menu=document.createElement('div'); menu.className='s-size-options'; menu.id=`size-options-${++pickerId}`; button.setAttribute('aria-controls',menu.id); menu.setAttribute('role','menu'); menu.hidden=true; document.body.append(menu);
  const optionLabel=o=>typeof o.label==='function'?o.label():o.label;
  const buttons=options.map((o,i)=>{
    const b=document.createElement('button'); b.type='button'; b.textContent='T'; b.style.fontSize=`${16+i*8}px`; b.dataset.sizeValue=String(o.value); b.setAttribute('role','menuitemradio'); b.tabIndex=-1;
    b.addEventListener('pointerdown',e=>{if(preserveFocus)e.preventDefault();});
    b.addEventListener('click',()=>{value=o.value;update();onChange(value);close(!preserveFocus);}); menu.append(b); return b;
  });
  function update(){const title=typeof label==='function'?label():label,selected=options.find(o=>o.value===value)||options[0];button.title=`${title}: ${optionLabel(selected)}`;button.setAttribute('aria-label',button.title);menu.setAttribute('aria-label',title);button.dataset.textSize=String(value);buttons.forEach((b,i)=>{b.title=optionLabel(options[i]);b.setAttribute('aria-label',b.title);b.setAttribute('aria-checked',String(options[i].value===value));});}
  function close(focus=false){menu.hidden=true;button.setAttribute('aria-expanded','false');if(focus)button.focus();}
  function open(keyboard=false){menu.hidden=false;button.setAttribute('aria-expanded','true');const r=button.getBoundingClientRect(),m=menu.getBoundingClientRect();menu.style.left=`${Math.max(8,Math.min(r.left,window.innerWidth-m.width-8))}px`;menu.style.top=`${Math.max(8,Math.min(r.bottom+6,window.innerHeight-m.height-8))}px`;if(keyboard)buttons[Math.max(0,options.findIndex(o=>o.value===value))].focus();}
  const toggle=e=>{if(menu.hidden)open(e.detail===0&&(!preserveFocus||!document.activeElement?.isContentEditable));else close();};
  const down=e=>{if(preserveFocus)e.preventDefault();};
  const keys=e=>{if((e.key==='Enter'||e.key===' ')&&buttons.includes(e.target)){e.preventDefault();e.stopPropagation();e.target.click();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();if(menu.hidden)open(true);else{const i=buttons.indexOf(document.activeElement),n=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length;buttons[n].focus();}}};
  const outside=e=>{if(!button.contains(e.target)&&!menu.contains(e.target))close();};
  const resize=()=>close();
  button.addEventListener('click',toggle);button.addEventListener('pointerdown',down);button.addEventListener('keydown',keys);menu.addEventListener('keydown',keys);document.addEventListener('pointerdown',outside);window.addEventListener('resize',resize);update();
  return {setValue(next){value=next;update();},close,destroy(){close();menu.remove();button.removeEventListener('click',toggle);button.removeEventListener('pointerdown',down);button.removeEventListener('keydown',keys);document.removeEventListener('pointerdown',outside);window.removeEventListener('resize',resize);}};
}
