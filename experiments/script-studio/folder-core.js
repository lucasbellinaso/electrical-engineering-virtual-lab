// Lógica pura da lista de arquivos da pasta do computador (sem DOM, testada em Node: tests/script-studio-folder.test.mjs).
// Usada por app.js. Decisões e limites: docs/SCRIPT-EXECUTION.md ("Arquivos e abas" → pasta do computador).
import { conflictingFile } from '../../assets/js/script/translate/protected-names.js';
import { validateName, extensionOf } from './files-core.js';

/** Intervalo mínimo entre duas atualizações automáticas da lista (ao voltar o foco à janela). */
export const REFRESH_MIN_MS = 2000;

/**
 * Valida o nome de destino de um Renomear no disco. Regras do files-core (sem espaços nas pontas, sem / \ : * ? " < > |,
 * sem ponto inicial, até 80 caracteres). Sem extensão conhecida, mantém a do arquivo atual (o Studio só lista o que abre).
 * `taken` são os nomes existentes na pasta; o próprio arquivo não conta (trocar só maiúsculas/minúsculas é permitido).
 * Erros: 'empty' | 'tooLong' | 'chars' | 'dots' | 'exists' | 'same' (mesmo nome, nada a fazer).
 */
export function validateTarget(raw, current, taken) {
  const v = validateName(raw);
  if (!v.ok) return v;
  const name = extensionOf(v.name) ? v.name : `${v.name}${extensionOf(current) || '.evls'}`;
  if (conflictingFile(name)) return {ok:false,error:'protected',name};
  if (name.length > 80) return { ok: false, error: 'tooLong' };
  if (name === current) return { ok: false, error: 'same', name };
  const lower = name.toLowerCase();
  if ([...taken].some((n) => n !== current && n.toLowerCase() === lower)) return { ok: false, error: 'exists', name };
  return { ok: true, name };
}

/**
 * Como renomear no disco: 'move' quando o handle tem `move(nome)` (Chrome/Edge recentes); senão 'copy' (criar o novo, gravar e
 * apagar o original). Sem `move`, trocar só a caixa das letras não é seguro (em sistemas que ignoram a caixa o "novo" é o próprio
 * arquivo e apagar o original o perderia): 'unsupported'.
 */
export function renameStrategy(handle, from = '', to = '') {
  if (handle && typeof handle.move === 'function') return 'move';
  return from && to && from.toLowerCase() === to.toLowerCase() ? 'unsupported' : 'copy';
}

/**
 * Resultado de `dirHandle.resolve(handle)` → nome do arquivo na pasta, se ele está diretamente nela; senão null.
 * Arquivo em subpasta (caminho com mais de um nome) ou fora da pasta (null) não entra na lista nem liga a aba.
 */
export function folderNameOf(path) {
  return Array.isArray(path) && path.length === 1 && typeof path[0] === 'string' ? path[0] : null;
}

/** Se a pasta deve ser relida agora: há pasta, nenhum seletor/leitura em andamento e já passou o intervalo mínimo. */
export function shouldRefresh({ hasDir, busy, now, last, minMs = REFRESH_MIN_MS }) {
  return !!hasDir && !busy && (!last || now - last >= minMs);
}

/**
 * Nome de uma cópia: "<base> - cópia.<ext>"; se já existir, "<base> - cópia 2.<ext>", "- cópia 3"… (sem diferenciar maiúsculas).
 * `word` é a palavra traduzida ("cópia", "copy", "copia"). Nunca devolve um nome em `taken` e respeita o limite de 80 caracteres
 * (o que sobra de nome-base é cortado). Se o nome já é uma cópia ("x - cópia"), a nova é "x - cópia 2" em vez de empilhar sufixos.
 */
export function copyName(name, taken, word = 'cópia') {
  const str = String(name);
  const extLen = extensionOf(str).length;
  const ext = str.slice(str.length - extLen);
  let base = str.slice(0, str.length - extLen);
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  base = base.replace(new RegExp(`\\s-\\s${esc}(?:\\s\\d+)?$`, 'i'), '') || base;
  const used = new Set([...taken].map((n) => String(n).toLowerCase()));
  for (let i = 1; ; i++) {
    const suffix = ` - ${word}${i > 1 ? ` ${i}` : ''}${ext}`;
    const stem = base.slice(0, Math.max(1, 80 - suffix.length)).trimEnd() || base.slice(0, 1);
    const cand = `${stem}${suffix}`;
    if (!used.has(cand.toLowerCase())) return cand;
  }
}

// ---- Coluna da pasta: estados, reabertura da última pasta e religação das abas ----------------------------------------

/**
 * O que a coluna mostra. `canPick`: o navegador tem showDirectoryPicker (senão a coluna inteira some). `dirName`: nome da pasta
 * aberta (ou null). `savedName`: nome da última pasta guardada (ou null) quando nenhuma está aberta.
 * → { hidden, titleKey, showRefresh, primary: 'none' | 'pick' | 'reopen', showOther, headPick: 'pick' | 'reopen' }
 * `primary` é o botão grande do corpo; `headPick` é o botão de ícone do cabeçalho/faixa recolhida (mesmo critério).
 */
export function folderView({ canPick, dirName = null, savedName = null }) {
  if (!canPick) return { hidden: true, titleKey: 'folderTitle', showRefresh: false, primary: 'none', showOther: false, headPick: 'pick' };
  if (dirName) return { hidden: false, titleKey: 'folderTitleNamed', showRefresh: true, primary: 'none', showOther: false, headPick: 'pick' };
  if (savedName) return { hidden: false, titleKey: 'folderTitle', showRefresh: false, primary: 'reopen', showOther: true, headPick: 'reopen' };
  return { hidden: false, titleKey: 'folderTitle', showRefresh: false, primary: 'pick', showOther: false, headPick: 'pick' };
}

/** É um FileSystemDirectoryHandle utilizável (um valor lido do IndexedDB pode estar corrompido ou ser de outro tipo)? */
export const isDirHandle = (h) => !!h && typeof h === 'object' && h.kind === 'directory' && typeof h.name === 'string'
  && typeof h.entries === 'function' && typeof h.queryPermission === 'function' && typeof h.requestPermission === 'function';

/** Resultado de queryPermission → ação ao carregar a página: 'granted' reabre direto; qualquer outro pede um gesto ("Reabrir"). */
export const restoreAction = (state) => (state === 'granted' ? 'open' : 'ask');

/**
 * Uma aba restaurada do IndexedDB (sem vínculo com o disco) pode ser religada ao arquivo da pasta reaberta só se for seguro:
 * sem vínculo, sem alterações não salvas e com texto idêntico ao que está no disco (Salvar gravaria o mesmo conteúdo).
 */
export const canRelink = (tab, diskText) => !!tab && !tab.rt?.handle && tab.savedText === tab.text && typeof diskText === 'string' && tab.text === diskText;
