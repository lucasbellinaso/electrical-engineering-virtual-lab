// Ações sobre os itens da árvore de pastas (renomear, duplicar, excluir), iguais em EEVL Scripts, FastSim e EEVL Spice.
// Infraestrutura compartilhada: não conhece formatos nem aplicativos. O painel passa o item (de listVisibleDirectory), o idioma e os
// ganchos; este módulo faz a pergunta (prompt/confirm), chama assets/js/project-directory.js e devolve a mensagem de resultado.
// Os textos são deste módulo (pt-BR, en, es) para que os três aplicativos digam exatamente o mesmo.
import {validLeaf, renameDirectoryEntry, duplicateDirectoryFile, removeDirectoryEntry, createDirectoryActionIcons, downloadFile, imageMime} from '../project-directory.js?v=1.1.183';

const TEXT = {
  'pt-BR': {preview: 'Visualizar', close: 'Fechar', open: 'Abrir', download: 'Baixar', downloadErr: 'Não foi possível baixar {name}.', rename: 'Renomear', renameTip: 'Renomear', duplicate: 'Duplicar', duplicateTip: 'Duplicar', del: 'Excluir', delTip: 'Excluir do disco', renamePrompt: 'Novo nome no disco:', copyWord: 'cópia',
    renamed: '{name} renomeado para {to} no disco.', renameErr: 'Não foi possível renomear {name} no disco.', dirRenameErr: 'Não foi possível renomear {name}. O navegador pode não permitir renomear pastas não vazias.',
    invalid: 'Nome inválido: {to}.', ext: 'O arquivo precisa terminar em {ext}.',
    duplicated: '{name} criado no disco.', duplicateErr: 'Não foi possível duplicar {name} no disco.',
    deleteFile: 'Excluir permanentemente {name} do disco? Esta ação não pode ser desfeita.', deleteDir: 'Excluir permanentemente a pasta {name} e TODOS os seus arquivos e subpastas? Não é possível desfazer.',
    deleted: '{name} excluído do disco.', deleteErr: 'Não foi possível excluir {name} do disco.'},
  en: {preview: 'Preview', close: 'Close', open: 'Open', download: 'Download', downloadErr: 'Could not download {name}.', rename: 'Rename', renameTip: 'Rename', duplicate: 'Duplicate', duplicateTip: 'Duplicate', del: 'Delete', delTip: 'Delete from disk', renamePrompt: 'New name on disk:', copyWord: 'copy',
    renamed: '{name} renamed to {to} on disk.', renameErr: 'Could not rename {name} on disk.', dirRenameErr: 'Could not rename {name}. The browser may not support renaming nonempty folders.',
    invalid: 'Invalid name: {to}.', ext: 'The file name must end in {ext}.',
    duplicated: '{name} created on disk.', duplicateErr: 'Could not duplicate {name} on disk.',
    deleteFile: 'Permanently delete {name} from disk? This cannot be undone.', deleteDir: 'Permanently delete the folder {name} and ALL its files and subfolders? This cannot be undone.',
    deleted: '{name} deleted from disk.', deleteErr: 'Could not delete {name} from disk.'},
  es: {preview: 'Vista previa', close: 'Cerrar', open: 'Abrir', download: 'Descargar', downloadErr: 'No se pudo descargar {name}.', rename: 'Renombrar', renameTip: 'Renombrar', duplicate: 'Duplicar', duplicateTip: 'Duplicar', del: 'Eliminar', delTip: 'Eliminar del disco', renamePrompt: 'Nuevo nombre en el disco:', copyWord: 'copia',
    renamed: '{name} renombrado a {to} en el disco.', renameErr: 'No se pudo renombrar {name} en el disco.', dirRenameErr: 'No se pudo renombrar {name}. Puede que el navegador no permita renombrar carpetas no vacías.',
    invalid: 'Nombre no válido: {to}.', ext: 'El archivo debe terminar en {ext}.',
    duplicated: '{name} creado en el disco.', duplicateErr: 'No se pudo duplicar {name} en el disco.',
    deleteFile: '¿Eliminar permanentemente {name} del disco? Esta acción no se puede deshacer.', deleteDir: '¿Eliminar permanentemente la carpeta {name} y TODOS sus archivos y subcarpetas? No se puede deshacer.',
    deleted: '{name} eliminado del disco.', deleteErr: 'No se pudo eliminar {name} del disco.'},
};
export const folderActionText = (lang, key, params = {}) => String((TEXT[lang] ?? TEXT[String(lang).split('-')[0]] ?? TEXT.en)[key] ?? TEXT.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');

/**
 * @param {{kind:'file'|'directory',name:string,path:string,handle:object,parent:object}} entry item de listVisibleDirectory
 * @param {{lang?:string, accepted?:(name:string)=>boolean, extension?:string, say?:(text:string, isError:boolean)=>void,
 *   open?:(entry:object)=>void (item "Abrir" do menu), refresh?:()=>any, onRenamed?:(entry:object, newName:string)=>void, onDeleted?:(entry:object)=>void, onDuplicated?:(entry:object, name:string)=>void,
 *   preview?:(entry:object)=>void (item e ícone "Visualizar" nas imagens), prompt?:Function, confirm?:Function}} ctx
 *   accepted/extension: arquivos só podem ganhar nomes que o aplicativo abre (sem extensão digitada, mantém a atual).
 */
export function folderEntryOps(entry, ctx = {}) {
  const txt = (key, p) => folderActionText(ctx.lang ?? 'en', key, p), say = ctx.say ?? (() => {});
  const isDir = entry.kind === 'directory';
  async function rename() {
    const ask = ctx.prompt ?? globalThis.prompt?.bind(globalThis); if (!ask) return false;
    const raw = ask(txt('renamePrompt'), entry.name); if (raw === null || raw === undefined) return false;
    let to = String(raw).trim();
    if (!isDir && to && !/\.[A-Za-z0-9]+$/.test(to)) to += /\.[A-Za-z0-9]+$/.exec(entry.name)?.[0] ?? '';
    if (!validLeaf(to)) { say(txt('invalid', {to: raw.trim()}), true); return false; }
    if (!isDir && ctx.accepted && !ctx.accepted(to)) { say(txt('ext', {ext: ctx.extension ?? ''}), true); return false; }
    if (to === entry.name) return false;
    try { await renameDirectoryEntry(entry, to); } catch { say(txt(isDir ? 'dirRenameErr' : 'renameErr', {name: entry.name}), true); return false; }
    ctx.onRenamed?.(entry, to); await ctx.refresh?.(); say(txt('renamed', {name: entry.name, to}), false); return true;
  }
  async function duplicate() {
    if (isDir) return false;
    let r; try { r = await duplicateDirectoryFile(entry, txt('copyWord')); } catch { say(txt('duplicateErr', {name: entry.name}), true); return false; }
    ctx.onDuplicated?.(entry, r.name); await ctx.refresh?.(); say(txt('duplicated', {name: r.name}), false); return true;
  }
  async function remove() {
    const ok = ctx.confirm ?? globalThis.confirm?.bind(globalThis); if (!ok) return false;
    if (!ok(txt(isDir ? 'deleteDir' : 'deleteFile', {name: entry.path}))) return false;
    try { await removeDirectoryEntry(entry, {recursive: isDir}); } catch { say(txt('deleteErr', {name: entry.name}), true); return false; }
    ctx.onDeleted?.(entry); await ctx.refresh?.(); say(txt('deleted', {name: entry.name}), false); return true;
  }
  async function download() {
    try { downloadFile(entry.name, await entry.handle.getFile()); return true; } catch { say(txt('downloadErr', {name: entry.name}), true); return false; }
  }
  return {rename, duplicate, remove, download};
}

const previews = (entry, ctx) => !!ctx.preview && entry.kind === 'file' && !!imageMime(entry.name);

/** Itens do menu de contexto (assets/js/ui/context-menu.js) para um item da árvore. */
export function folderEntryMenu(entry, ctx = {}) {
  const txt = (key) => folderActionText(ctx.lang ?? 'en', key), ops = folderEntryOps(entry, ctx);
  return [
    ...(previews(entry, ctx) ? [{id: 'preview', label: txt('preview'), run: () => ctx.preview(entry)}] : []),
    ...(entry.kind === 'file' && ctx.open ? [{id: 'open', label: txt('open'), run: () => ctx.open(entry)}] : []),
    ...(entry.kind === 'file' ? [{id: 'download', label: txt('download'), run: ops.download}] : []),
    {id: 'rename', label: txt('rename'), run: ops.rename},
    ...(entry.kind === 'file' ? [{id: 'duplicate', label: txt('duplicate'), run: ops.duplicate}] : []),
    {id: 'delete', label: txt('del'), run: ops.remove},
  ];
}

/** Ícones que aparecem ao passar o mouse sobre a linha (mesmo componente do EEVL Scripts). */
export function folderEntryActionIcons(entry, ctx = {}) {
  const ops = folderEntryOps(entry, ctx), txt = (key) => folderActionText(ctx.lang ?? 'en', key);
  const actions = [
    ...(previews(entry, ctx) ? [{icon: 'i-preview', label: 'preview', tip: 'preview', name: entry.name, onClick: () => ctx.preview(entry)}] : []),
    {icon: 'i-rename', label: 'rename', tip: 'renameTip', name: entry.name, onClick: ops.rename},
    ...(entry.kind === 'file' ? [{icon: 'i-copy', label: 'duplicate', tip: 'duplicateTip', name: entry.name, onClick: ops.duplicate}] : []),
    {icon: 'i-trash', label: 'del', tip: 'delTip', name: entry.name, danger: true, onClick: ops.remove},
  ];
  return createDirectoryActionIcons(actions, {translate: (key, p) => (key === 'tip' ? '' : (p?.name ? `${txt(key)} ${p.name}` : txt(key)))});
}
