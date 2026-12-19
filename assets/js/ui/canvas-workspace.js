import {strokeIcon} from './icons.js?v=1.1.183';
import {exportCanvas} from '../editor/view/canvas-export.js?v=1.1.183';
import {mountFigureGuide} from '../editor/view/figure-guide.js?v=1.1.183';
import {saveProject,createProjectSaveGuard} from '../project-files.js';

const canvasSaveGuards = new WeakMap();

const LABELS = {
  'pt-BR': {new:'Novo', all:'Tudo', selection:'Seleção', svg:'Exportar SVG', png:'Exportar PNG', save:'Salvar', discard:'Descartar', cancel:'Cancelar', close:'Salvar alterações em “{name}”?', image:'Inserir imagem', imageError:'Escolha uma imagem PNG, JPEG, WebP ou GIF de até 10 MB.'},
  en: {new:'New', all:'All', selection:'Selection', svg:'Export SVG', png:'Export PNG', save:'Save', discard:'Discard', cancel:'Cancel', close:'Save changes to “{name}”?', image:'Insert image', imageError:'Choose a PNG, JPEG, WebP or GIF image up to 10 MB.'},
  es: {new:'Nuevo', all:'Todo', selection:'Selección', svg:'Exportar SVG', png:'Exportar PNG', save:'Guardar', discard:'Descartar', cancel:'Cancelar', close:'¿Guardar los cambios en «{name}»?', image:'Insertar imagen', imageError:'Elige una imagen PNG, JPEG, WebP o GIF de hasta 10 MB.'},
};
export const workspaceLabels = (lang) => LABELS[lang] ?? LABELS.en;
const MENU_TEXT = {
  'pt-BR': {open:'Abrir…', exportFigure:'Exportar figura', all:'Tudo', selection:'Seleção', closeTab:'Fechar aba', saveAs:'Salvar como…', rename:'Renomear…', duplicate:'Duplicar', namePrompt:'Nome da aba:', saveAsPrompt:'Nome do arquivo:'},
  en: {open:'Open…', exportFigure:'Export figure', all:'All', selection:'Selection', closeTab:'Close tab', saveAs:'Save as…', rename:'Rename…', duplicate:'Duplicate', namePrompt:'Tab name:', saveAsPrompt:'File name:'},
  es: {open:'Abrir…', exportFigure:'Exportar figura', all:'Todo', selection:'Selección', closeTab:'Cerrar pestaña', saveAs:'Guardar como…', rename:'Renombrar…', duplicate:'Duplicar', namePrompt:'Nombre de la pestaña:', saveAsPrompt:'Nombre del archivo:'},
};

/** Save a tab through the shared picker, with a named download fallback. `text` may be a function of the file name written (see saveProject);
 *  `types` (optional) lists the picker's file types, the default being the one of `extension`. */
export async function saveCanvasProject({text, extension, mime, types = null, projectTabs, getLang, asNew = false, onError = console.error}) {
  const lang=getLang(), labels=MENU_TEXT[lang] ?? MENU_TEXT.en;
  const fallback=extension==='cir'?'circuit':'model';
  let stem=String(projectTabs.activeName || fallback).replace(/\.(cir|net|sp|txt|asc|json|evlm|eevl)$/i,'').replace(/[^\p{L}\p{N} ._-]+/gu,'').trim().slice(0,100) || fallback;
  if(asNew && typeof window.showSaveFilePicker!=='function') {
    const value=globalThis.prompt(labels.saveAsPrompt,stem+'.'+extension); if(value===null || value===undefined)return false;
    stem=String(value).replace(/\.(cir|net|sp|txt|asc|json|evlm|eevl)$/i,'').replace(/[^\p{L}\p{N} ._-]+/gu,'').trim().slice(0,100);
    if(!stem){onError(new Error(({'pt-BR':'Nome inválido.',es:'Nombre no válido.'})[lang] ?? 'Invalid name.'));return false;}
  }
  const tabId=projectTabs.activeId, revision=projectTabs.revision, generation=projectTabs.generation, previousName=projectTabs.activeName, name=stem+'.'+extension;
  let guards=canvasSaveGuards.get(projectTabs);if(!guards){guards=new Map();canvasSaveGuards.set(projectTabs,guards);}
  let guard=guards.get(tabId);if(!guard){guard=createProjectSaveGuard();guards.set(tabId,guard);}const token=guard.begin();
  try {
    const handle=await saveProject(text,name,asNew?null:projectTabs.fileHandle,{mime: mime+';charset=utf-8',types:types ?? [{description:extension.toUpperCase(),accept:{[mime]:['.'+extension]}}]});
    if(!guard.isCurrent(token) || projectTabs.activeId!==tabId || projectTabs.generation!==generation || projectTabs.activeName!==previousName)return false;
    projectTabs.setFileHandle(handle); if(projectTabs.activeName===previousName)projectTabs.setActiveName((handle?.name ?? name).replace(/\.[^.]+$/,''));
    if(projectTabs.revision!==revision)return false;
    projectTabs.markClean(); return true;
  } catch(error) { if(guard.isCurrent(token) && error?.name!=='AbortError')onError(error);return false; }
}

export function confirmCanvasClose(name, lang) {
  const labels = workspaceLabels(lang), dialog = document.createElement('dialog');
  dialog.className = 'canvas-close-dialog';
  const title = document.createElement('p'); title.textContent = labels.close.replace('{name}', name);
  dialog.append(title);
  return new Promise((resolve) => {
    for (const action of ['save','discard','cancel']) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ce-btn'; button.textContent = labels[action];
      button.addEventListener('click', () => dialog.close(action)); dialog.append(button);
    }
    dialog.addEventListener('close', () => { const result = dialog.returnValue || 'cancel'; dialog.remove(); resolve(result); }, {once:true});
    document.body.append(dialog); dialog.showModal();
  });
}

/** Host adapters provide file operations; presentation and export are shared. */
export function mountCanvasWorkspace({view, getLang, getName, onNew, onClose, onSaveAs, projectTabs, onError = console.error}) {
  const pop = document.getElementById('ce-menu-pop');
  const run = document.getElementById('menu-run-op');
  let newButton = document.getElementById('act-new');
  if (!newButton) {
    newButton = document.createElement('button'); newButton.id = 'act-new'; newButton.type = 'button';
    newButton.className = 'ce-btn ce-icon-btn'; newButton.dataset.icon = 'box'; newButton.dataset.m = 'tabs.new';
    newButton.append(strokeIcon('box', {className:'ce-icon'}));
    newButton.addEventListener('click', onNew);
  }
  const openButton = document.getElementById('act-open-file');
  for (const button of [newButton,openButton].filter(Boolean)) { button.hidden=true; pop.insertBefore(button, run); }
  const toolbar=document.querySelector('.ce-toolbar'), select=document.getElementById('tool-select'), menu=document.getElementById('ce-menu'), save=document.getElementById('act-save-file');
  toolbar.insertBefore(menu,select); toolbar.insertBefore(save,select);
  const title=document.createElement('strong');title.className='canvas-menu-title';pop.insertBefore(title,run);
  const menuItem=(action,shortcut='')=>{const button=document.createElement('button');button.type='button';button.className='ce-btn canvas-menu-item';button.append(document.createElement('span'));if(shortcut){const key=document.createElement('kbd');key.textContent=shortcut;button.append(key);}button.addEventListener('click',action);pop.insertBefore(button,run);return button;};
  const menuNew=menuItem(()=>newButton.click(),'Alt+N'), menuOpen=menuItem(()=>openButton.click(),'Ctrl+O'), menuSave=menuItem(()=>save.click(),'Ctrl+S');
  menuNew.dataset.menuAction='new';menuOpen.dataset.menuAction='open';menuSave.dataset.menuAction='save';
  menuSave.classList.add('canvas-menu-separator');
  const menuSaveAs=onSaveAs ? menuItem(()=>onSaveAs(),'Ctrl+Shift+S') : null;
  const menuRename=projectTabs ? menuItem(()=>{const text=MENU_TEXT[getLang()] ?? MENU_TEXT.en; const name=globalThis.prompt(text.namePrompt,projectTabs.activeName); if(name===null)return; const value=name.trim(); if(!value || /[\\/:*?"<>|]/.test(value)){onError(new Error(({'pt-BR':'Nome inválido.',es:'Nombre no válido.'})[getLang()] ?? 'Invalid name.'));return;} if(value===projectTabs.activeName)return; projectTabs.setActiveName(value);projectTabs.setFileHandle(null);projectTabs.markDirty();}) : null;
  const menuDuplicate=projectTabs ? menuItem(()=>{const result=projectTabs.duplicate();if(!result.ok)onError(new Error(result.message));}) : null;
  if(menuSaveAs)menuSaveAs.dataset.menuAction='save-as';
  if(menuRename){menuRename.dataset.menuAction='rename';menuRename.classList.add('canvas-menu-separator');}
  if(menuDuplicate)menuDuplicate.dataset.menuAction='duplicate';
  projectTabs?.setTabActions({
    labels:()=>({
      'pt-BR':{left:'Mover para a esquerda',right:'Mover para a direita',save:'Salvar',saveAs:'Salvar como…',rename:'Renomear…',duplicate:'Duplicar',close:'Fechar',closeOthers:'Fechar outras',middle:'botão do meio'},
      en:{left:'Move left',right:'Move right',save:'Save',saveAs:'Save as…',rename:'Rename…',duplicate:'Duplicate',close:'Close',closeOthers:'Close others',middle:'middle click'},
      es:{left:'Mover a la izquierda',right:'Mover a la derecha',save:'Guardar',saveAs:'Guardar como…',rename:'Renombrar…',duplicate:'Duplicar',close:'Cerrar',closeOthers:'Cerrar otras',middle:'botón central'},
    }[getLang()] ?? {left:'Move left',right:'Move right',save:'Save',saveAs:'Save as…',rename:'Rename…',duplicate:'Duplicate',close:'Close',closeOthers:'Close others',middle:'middle click'}),
    saveAs:onSaveAs,rename:()=>menuRename?.click(),duplicate:()=>menuDuplicate?.click(),onError,
  });
  document.getElementById('act-export-svg')?.remove();
  const exports = [];
  const section=document.createElement('details');section.className='canvas-export-row';
  const heading=document.createElement('summary');section.append(heading);
  for (const selection of [true,false]) {
    for (const format of ['png','svg']) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ce-btn';
      button.id = `export-${format}-${selection ? 'selection' : 'all'}`;
      button.addEventListener('click', async () => {
        try { await exportCanvas(view, {format, selection, name:getName()}); } catch (error) { onError(error); }
      });
      section.append(button);
      exports.push({button, format, selection});
    }
  }
  pop.insertBefore(section, run);
  const menuClose=onClose ? menuItem(onClose,'Alt+W') : null;
  if(menuClose)menuClose.dataset.menuAction='close';
  menuClose?.classList.add('canvas-menu-separator');
  window.addEventListener('keydown',(event)=>{if(event.defaultPrevented||event.repeat||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||document.querySelector('dialog[open]'))return;const key=event.key.toLowerCase();if(key==='n'){event.preventDefault();newButton.click();}else if(key==='w'&&onClose){event.preventDefault();onClose();}});
  const examples = document.getElementById('example-select');
  const guide = mountFigureGuide({view, getLang, getName, onError});
  projectTabs?.setAuxiliaryState?.({capture:guide.capture,restore:guide.restore});
  const prefs=document.getElementById('ce-prefs'), settings=document.createElement('div');settings.className='canvas-settings';
  const settingsButton=document.createElement('button');settingsButton.type='button';settingsButton.className='ce-btn ce-icon-btn';settingsButton.setAttribute('aria-expanded','false');settingsButton.setAttribute('aria-haspopup','dialog');settingsButton.append(strokeIcon('properties',{className:'ce-icon'}));
  const settingsPop=document.createElement('div');settingsPop.className='canvas-settings-pop';settingsPop.hidden=true;settingsPop.setAttribute('role','dialog');prefs.before(settings);settings.append(settingsButton,settingsPop);settingsPop.append(prefs);
  settingsButton.addEventListener('click',()=>{settingsPop.hidden=!settingsPop.hidden;settingsButton.setAttribute('aria-expanded',String(!settingsPop.hidden));});
  document.addEventListener('pointerdown',(event)=>{if(!settings.contains(event.target)){settingsPop.hidden=true;settingsButton.setAttribute('aria-expanded','false');}});
  settings.addEventListener('keydown',(event)=>{if(event.key==='Escape'&&!settingsPop.hidden){event.preventDefault();event.stopPropagation();settingsPop.hidden=true;settingsButton.setAttribute('aria-expanded','false');settingsButton.focus();}});
  document.querySelector('.ce-top').insertBefore(examples,settings);
  document.getElementById('act-example')?.setAttribute('hidden', '');
  const updateTitle=()=>{title.textContent=document.querySelector('.eev-tab[aria-selected="true"] .eev-tab-name')?.textContent || workspaceLabels(getLang()).new;};
  menu.querySelector('.ce-menu-btn').addEventListener('click',updateTitle);
  const update = () => {
    const labels = workspaceLabels(getLang());
    const text=MENU_TEXT[getLang()] ?? MENU_TEXT.en; menuNew.firstChild.textContent=labels.new;menuOpen.firstChild.textContent=text.open;menuSave.firstChild.textContent=labels.save;if(menuSaveAs)menuSaveAs.firstChild.textContent=text.saveAs;if(menuRename)menuRename.firstChild.textContent=text.rename;if(menuDuplicate)menuDuplicate.firstChild.textContent=text.duplicate;if(menuClose)menuClose.firstChild.textContent=text.closeTab;updateTitle(); const settingsLabel=({'pt-BR':'Configurações',es:'Configuración'})[getLang()] ?? 'Settings'; settingsButton.title=settingsLabel;settingsButton.setAttribute('aria-label',settingsLabel);settingsPop.setAttribute('aria-label',settingsLabel);
    guide.refreshLabels();
    newButton.setAttribute('aria-label', labels.new); newButton.title = labels.new;
    heading.textContent=text.exportFigure;
    for (const {button,format,selection} of exports) {
      button.textContent = text[selection?'selection':'all'] + ' ' + format.toUpperCase();
      button.setAttribute('aria-label', text[selection?'selection':'all'] + ' · ' + format.toUpperCase());
      button.disabled = selection && !view.getSelection().length;
    }
  };
  view.setClipboardImageHandler?.(async file=>{
    const id=projectTabs?.activeId, generation=projectTabs?.generation;
    try { await insertCanvasImage(view,file,getLang(),{center:true,isCurrent:()=>!projectTabs || (projectTabs.activeId===id && projectTabs.generation===generation)}); }
    catch(error) { onError(error); }
  });
  view.subscribeEditing(update); update();
  return {refreshLabels:update, captureGuides:guide.capture, restoreGuides:guide.restore};
}

export async function insertCanvasImage(view, file, lang, {center = false, isCurrent = () => true} = {}) {
  const labels=workspaceLabels(lang);
  if (file.size > 10 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw Error(labels.imageError);
  const source=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);
  });
  const image=new Image();image.src=source;await image.decode();
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) throw Error(labels.imageError);
  if (!isCurrent()) return false;
  const scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight));
  return !!view.addImage(source,image.naturalWidth*scale,image.naturalHeight*scale,{center});
}

export async function pickCanvasImage(view, lang) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/gif'; input.hidden = true;
  document.body.append(input);
  input.addEventListener('cancel', () => input.remove(), {once:true});
  input.addEventListener('change', async () => {
    try {
      const file = input.files?.[0]; if (!file) return;
      await insertCanvasImage(view,file,lang);
    } catch (error) { alert(error.message); }
    finally { input.remove(); }
  }, {once:true});
  input.click();
}
