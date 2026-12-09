import {strokeIcon} from './icons.js?v=1.1.152';
import {exportCanvas} from '../editor/view/canvas-export.js?v=1.1.152';

const LABELS = {
  'pt-BR': {new:'Novo', all:'Tudo', selection:'Seleção', svg:'Exportar SVG', png:'Exportar PNG', save:'Salvar', discard:'Descartar', cancel:'Cancelar', close:'Salvar alterações em “{name}”?', image:'Inserir imagem', imageError:'Escolha uma imagem PNG, JPEG, WebP ou GIF de até 10 MB.'},
  en: {new:'New', all:'All', selection:'Selection', svg:'Export SVG', png:'Export PNG', save:'Save', discard:'Discard', cancel:'Cancel', close:'Save changes to “{name}”?', image:'Insert image', imageError:'Choose a PNG, JPEG, WebP or GIF image up to 10 MB.'},
  es: {new:'Nuevo', all:'Todo', selection:'Selección', svg:'Exportar SVG', png:'Exportar PNG', save:'Guardar', discard:'Descartar', cancel:'Cancelar', close:'¿Guardar los cambios en «{name}»?', image:'Insertar imagen', imageError:'Elige una imagen PNG, JPEG, WebP o GIF de hasta 10 MB.'},
};
export const workspaceLabels = (lang) => LABELS[lang] ?? LABELS.en;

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
export function mountCanvasWorkspace({view, getLang, getName, onNew, onError = console.error}) {
  const pop = document.getElementById('ce-menu-pop');
  const run = document.getElementById('menu-run-op');
  let newButton = document.getElementById('act-new');
  if (!newButton) {
    newButton = document.createElement('button'); newButton.id = 'act-new'; newButton.type = 'button';
    newButton.className = 'ce-btn ce-icon-btn'; newButton.dataset.icon = 'box'; newButton.dataset.m = 'tabs.new';
    newButton.append(strokeIcon('box', {className:'ce-icon'}));
    newButton.addEventListener('click', onNew);
  }
  const files = [newButton, document.getElementById('act-open-file'), document.getElementById('act-save-file')].filter(Boolean);
  for (const button of files) pop.insertBefore(button, run);
  document.getElementById('act-export-svg')?.remove();
  const exports = [];
  for (const format of ['svg','png']) {
    const section = document.createElement('div'); section.className = 'canvas-export-row';
    const title = document.createElement('span'); section.append(title);
    for (const selection of [false,true]) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ce-btn';
      button.id = `export-${format}-${selection ? 'selection' : 'all'}`;
      button.addEventListener('click', async () => {
        try { await exportCanvas(view, {format, selection, name:getName()}); } catch (error) { onError(error); }
      });
      section.append(button);
      exports.push({title, button, format, selection});
    }
    pop.insertBefore(section, run);
  }
  const examples = document.getElementById('example-select');
  document.querySelector('.ce-top').insertBefore(examples, document.getElementById('ce-prefs'));
  document.getElementById('act-example')?.setAttribute('hidden', '');
  const update = () => {
    const labels = workspaceLabels(getLang());
    newButton.setAttribute('aria-label', labels.new); newButton.title = labels.new;
    for (const {title,button,format,selection} of exports) {
      title.textContent = labels[format]; button.textContent = labels[selection ? 'selection' : 'all'];
      button.setAttribute('aria-label', labels[format] + ' · ' + labels[selection ? 'selection' : 'all']);
      button.disabled = selection && !view.getSelection().length;
    }
  };
  view.subscribeEditing(update); update();
  return {refreshLabels:update};
}

export async function pickCanvasImage(view, lang) {
  const labels = workspaceLabels(lang);
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/gif'; input.hidden = true;
  document.body.append(input);
  input.addEventListener('cancel', () => input.remove(), {once:true});
  input.addEventListener('change', async () => {
    try {
      const file = input.files?.[0]; if (!file) return;
      if (file.size > 10 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw Error(labels.imageError);
      const source = await new Promise((resolve,reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file);
      });
      const image = new Image(); image.src = source; await image.decode();
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) throw Error(labels.imageError);
      const scale = Math.min(1, 320 / Math.max(image.naturalWidth,image.naturalHeight));
      view.addImage(source, image.naturalWidth * scale, image.naturalHeight * scale);
    } catch (error) { alert(error.message); }
    finally { input.remove(); }
  }, {once:true});
  input.click();
}
