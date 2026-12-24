// Modelo de arquivos (abas) do EEVL Scripts, sem DOM e sem CodeMirror. Usado por app.js e testado em Node
// (tests/script-studio-files.test.mjs). Guarda só dados serializáveis (nome, texto, texto salvo, breakpoints, cursor);
// o que a página anexa em runtime (EditorState, handle de arquivo) fica em `tab.rt` e nunca é serializado.
// Formato da sessão e decisões: docs/SCRIPT-EXECUTION.md ("Arquivos e abas").

import { validLink } from './research-core.js';
import { conflictingFile } from '../../assets/js/script/translate/protected-names.js';

export const APPLICATION = 'script-studio';
export const SESSION_SCHEMA = 1;
/** Extensões do EEVL Scripts: `.evls` (script), `.evlm` (modelo), `.m` (MATLAB/Octave) e `.txt`. */
export const EXTENSIONS = ['.evls', '.evlm', '.m', '.txt'];
export const DEFAULT_EXTENSION = '.evls';
export const LIMITS = Object.freeze({ maxTabs: 20, maxChars: 1_000_000, maxBytes: 1_000_000, maxName: 80, maxSessionChars: 2_000_000 });

const EXT_RE = /\.(evls|evlm|m|txt)$/i;
const BAD_NAME = /[\\/:*?"<>|\u0000-\u001f]/;

export class FilesError extends Error {
  constructor(code, params = {}) { super(code); this.name = 'FilesError'; this.code = code; this.params = params; }
}

/** Extensão (minúscula, com ponto) se for uma das conhecidas; senão ''. */
export function extensionOf(name) { const m = EXT_RE.exec(String(name)); return m ? `.${m[1].toLowerCase()}` : ''; }

/** Nome sem espaços nas pontas; erro: 'empty' | 'tooLong' | 'chars' | 'dots'. */
export function validateName(raw) {
  const name = String(raw ?? '').trim();
  if (!name) return { ok: false, error: 'empty' };
  if (name.length > LIMITS.maxName) return { ok: false, error: 'tooLong' };
  if (BAD_NAME.test(name)) return { ok: false, error: 'chars' };
  if (/^\.+$/.test(name) || name.startsWith('.')) return { ok: false, error: 'dots' };
  return { ok: true, name };
}

/** Garante uma extensão conhecida: sem ela, acrescenta `.evls` (`filtro` vira `filtro.evls`). */
export function withExtension(name) { return extensionOf(name) ? name : `${name}${DEFAULT_EXTENSION}`; }

/** Nome que não colide (sem diferenciar maiúsculas) com `taken`: `a.evls` → `a-2.evls`, `a-3.evls`... */
export function uniqueName(name, taken) {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const ext = extensionOf(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Bytes de um arquivo do computador → texto. UTF-8 estrito (sem BOM no texto), quebras de linha normalizadas para \n
 * (o editor também usa \n; ao salvar sai \n). Falhas: 'size', 'encoding' (não é UTF-8), 'binary' (há NUL).
 */
export function decodeFileBytes(buffer) {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (bytes.length > LIMITS.maxBytes) return { ok: false, error: 'size' };
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes); } catch { return { ok: false, error: 'encoding' }; }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('\u0000')) return { ok: false, error: 'binary' };
  text = text.replace(/\r\n?/g, '\n');
  if (text.length > LIMITS.maxChars) return { ok: false, error: 'size' };
  return { ok: true, text };
}

const cleanLines = (lines) => [...new Set((Array.isArray(lines) ? lines : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 10_000_000))].sort((a, b) => a - b);

/** Conjunto de abas. `state` aceita o resultado de `parseSession` (ou nada, para um conjunto vazio). */
export function createTabs(state = {}) {
  const tabs = (state.tabs || []).map((t) => ({ ...t, rt: {} }));
  let active = state.active ?? (tabs[0] ? tabs[0].id : null);
  let nextId = state.nextId || (tabs.reduce((m, t) => Math.max(m, t.id), 0) + 1);
  const find = (id) => tabs.find((t) => t.id === id);
  const names = (except) => tabs.filter((t) => t.id !== except).map((t) => t.name);

  const api = {
    tabs,
    get active() { return find(active) || null; },
    get activeId() { return active; },
    get(id) { return find(id) || null; },
    /** Acrescenta e ativa uma aba. `saved: false` marca como modificada (texto novo que ainda não existe em arquivo). */
    add({ name, text = '', saved = true, breakpoints = [], cursor = 0 } = {}) {
      if (tabs.length >= LIMITS.maxTabs) throw new FilesError('tooManyTabs', { max: LIMITS.maxTabs });
      if (text.length > LIMITS.maxChars) throw new FilesError('size', { name });
      const v = validateName(name);
      if (!v.ok) throw new FilesError('badName', { reason: v.error });
      if (conflictingFile(withExtension(v.name))) throw new FilesError('badName', {reason:'protected'});
      const tab = { id: nextId++, name: uniqueName(withExtension(v.name), names()), text, savedText: saved ? text : null, breakpoints: cleanLines(breakpoints), cursor, rt: {} };
      tabs.push(tab);
      active = tab.id;
      return tab;
    },
    activate(id) { if (find(id)) active = id; return api.active; },
    /** A aba `delta` posições adiante (cíclico); null se não há abas. */
    neighbor(delta, from = active) {
      if (!tabs.length) return null;
      const i = Math.max(0, tabs.findIndex((t) => t.id === from));
      return tabs[(i + delta + tabs.length * Math.abs(delta)) % tabs.length];
    },
    /** Fecha a aba; a vizinha à direita (ou, sendo a última, à esquerda) vira a ativa. */
    close(id) {
      const i = tabs.findIndex((t) => t.id === id);
      if (i < 0) return null;
      const [closed] = tabs.splice(i, 1);
      if (active === id) active = tabs.length ? tabs[Math.min(i, tabs.length - 1)].id : null;
      return closed;
    },
    /** Move a aba para a posição `toIndex` (limitada ao intervalo válido); a aba ativa não muda. false se nada mudou. */
    move(id, toIndex) {
      const i = tabs.findIndex((t) => t.id === id);
      if (i < 0 || !Number.isFinite(toIndex)) return false;
      const to = Math.min(Math.max(Math.trunc(toIndex), 0), tabs.length - 1);
      if (to === i) return false;
      const [t] = tabs.splice(i, 1);
      tabs.splice(to, 0, t);
      return true;
    },
    /**
     * Reinsere uma aba fechada (desfazer de fechar) na posição `index`, com o mesmo id (nunca reaproveitado: nextId só cresce).
     * Não restaura histórico nem breakpoints. Erros: 'tooManyTabs', 'badName'; id já em uso → 'duplicateId'. O nome ganha sufixo se colidir.
     */
    insert({ id, name, text = '', savedText = text, cursor = 0, rt = {}, link = null, analysisOf = null }, index = tabs.length, { activate = false } = {}) {
      if (tabs.length >= LIMITS.maxTabs) throw new FilesError('tooManyTabs', { max: LIMITS.maxTabs });
      if (find(id)) throw new FilesError('duplicateId');
      const v = validateName(name);
      if (!v.ok) throw new FilesError('badName', { reason: v.error });
      const tab = { id, name: uniqueName(v.name, names()), text, savedText, breakpoints: [], cursor: Math.min(Math.max(cursor | 0, 0), text.length), rt: { ...rt, state: null }, ...(link ? { link } : {}), ...(analysisOf ? { analysisOf } : {}) };
      tabs.splice(Math.min(Math.max(index, 0), tabs.length), 0, tab);
      if (id >= nextId) nextId = id + 1;
      if (activate) active = id;
      return tab;
    },
    /** Renomeia. O nome ganha `.evls` se não tiver extensão conhecida; colisão com outra aba é erro ('duplicate'). */
    rename(id, raw) {
      const tab = find(id);
      if (!tab) return { ok: false, error: 'missing' };
      const v = validateName(raw);
      if (!v.ok) return v;
      const name = withExtension(v.name);
      if (conflictingFile(name)) return {ok:false,error:'protected',name};
      if (names(id).some((n) => n.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate', name };
      tab.name = name;
      return { ok: true, name };
    },
    setText(id, text) { const t = find(id); if (t) t.text = text; },
    isModified(id) { const t = find(id); return !!t && t.savedText !== t.text; },
    modified() { return tabs.filter((t) => t.savedText !== t.text); },
    markSaved(id) { const t = find(id); if (t) t.savedText = t.text; },
    /** Texto de um arquivo aberto do computador: abre numa aba nova (com nome único), sem modificação. */
    open(name, text) { return api.add({ name, text, saved: true }); },
    serialize() {
      const data = {
        active,
        nextId,
        tabs: tabs.map((t) => {
          const o = { id: t.id, name: t.name, text: t.text, breakpoints: t.breakpoints, cursor: t.cursor };
          if (t.link) o.link = t.link; // script de link: continua protegido depois de recarregar
          if (t.analysisOf) o.analysisOf = t.analysisOf;
          if (t.savedText !== t.text) o.savedText = t.savedText; // ausente = igual ao texto (não duplica o conteúdo)
          return o;
        }),
      };
      const text = JSON.stringify({ application: APPLICATION, kind: 'session', schemaVersion: SESSION_SCHEMA, data });
      if (text.length > LIMITS.maxSessionChars) throw new FilesError('sessionTooLarge');
      return text;
    },
  };
  return api;
}

/** Valida e normaliza uma sessão guardada. Lança `FilesError('invalidSession', {detail})` se algo não confere. */
export function parseSession(text) {
  const bad = (detail) => new FilesError('invalidSession', { detail });
  if (typeof text !== 'string' || text.length > LIMITS.maxSessionChars) throw bad('size');
  let root;
  try { root = JSON.parse(text); } catch { throw bad('json'); }
  if (!root || root.application !== APPLICATION || root.kind !== 'session') throw bad('application');
  if (root.schemaVersion !== SESSION_SCHEMA) throw bad('version');
  const d = root.data;
  if (!d || typeof d !== 'object' || !Array.isArray(d.tabs) || d.tabs.length < 1 || d.tabs.length > LIMITS.maxTabs) throw bad('tabs');
  const ids = new Set();
  const lower = new Set();
  const tabs = d.tabs.map((t) => {
    if (!t || typeof t !== 'object' || !Number.isInteger(t.id) || t.id < 1 || ids.has(t.id)) throw bad('id');
    if (typeof t.text !== 'string' || t.text.length > LIMITS.maxChars) throw bad('text');
    const v = validateName(t.name);
    if (!v.ok || lower.has(v.name.toLowerCase())) throw bad('name');
    if (t.savedText !== undefined && t.savedText !== null && (typeof t.savedText !== 'string' || t.savedText.length > LIMITS.maxChars)) throw bad('savedText');
    ids.add(t.id);
    lower.add(v.name.toLowerCase());
    const cursor = Number.isInteger(t.cursor) ? Math.min(Math.max(t.cursor, 0), t.text.length) : 0;
    return { id: t.id, name: v.name, text: t.text, savedText: t.savedText === undefined ? t.text : t.savedText, breakpoints: cleanLines(t.breakpoints), cursor, ...(validLink(t.link) ? { link: validLink(t.link) } : {}), ...(Number.isInteger(t.analysisOf) ? { analysisOf: t.analysisOf } : {}) };
  });
  const maxId = Math.max(...ids);
  return { tabs, active: ids.has(d.active) ? d.active : tabs[0].id, nextId: Number.isInteger(d.nextId) && d.nextId > maxId ? d.nextId : maxId + 1 };
}
