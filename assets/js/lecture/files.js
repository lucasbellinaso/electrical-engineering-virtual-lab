// Files of a folder in a lesson: what each one becomes on the slide, and the link of an object to its file. No DOM here.
// The link is { from, path, hash }: `from` is 'folder' (a folder of the computer, whose name starts the path) or 'fast-sim' (a model that
// FastSim keeps in the browser). The content always goes in the lesson: the link only tells the editor where to look for a newer one.
import { validateFilePath } from '../virtual-files.js';
import { splitFields, splitLines } from '../script/runtime/delimited.js';
import { newLectureTable } from './table.js';

export const LECTURE_FILE_ORIGINS = Object.freeze(['folder', 'fast-sim']);
const KINDS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
  fastsim: ['evlm', 'json'],
  spice: ['cir', 'sp', 'spice', 'net', 'ckt', 'asc'],
  table: ['csv', 'tsv'],
  code: ['evls', 'm', 'txt', 'c', 'h', 'py', 'js'],
};
export const LECTURE_FILE_EXTENSIONS = Object.freeze(Object.values(KINDS).flat().map(extension => `.${extension}`));
export const LECTURE_FILE_LIMITS = Object.freeze({ rows: 30, columns: 12, characters: 20000 });

/** 'image', 'fastsim', 'spice', 'table', 'code' or null, from the name. */
export function lectureFileKind(name) {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return Object.keys(KINDS).find(kind => KINDS[kind].includes(extension)) ?? null;
}
export const isLectureSimulation = name => ['fastsim', 'spice'].includes(lectureFileKind(name));

/** Returns null or { name, message } for the first problem of a link. */
export function lectureFileProblem(file) {
  if (!file || typeof file !== 'object' || Object.keys(file).sort().join() !== 'from,hash,path') return { name: 'data-file', message: 'Um arquivo vinculado tem data-file, data-file-from e data-file-hash.' };
  if (!LECTURE_FILE_ORIGINS.includes(file.from)) return { name: 'data-file-from', message: `Use ${LECTURE_FILE_ORIGINS.join(' ou ')}.` };
  if (typeof file.hash !== 'string' || !/^[0-9a-f]{64}$/.test(file.hash)) return { name: 'data-file-hash', message: 'Informe o SHA-256 do arquivo, em hexadecimal.' };
  try { validateFilePath(file.path); } catch { return { name: 'data-file', message: 'Informe um caminho relativo, separado por barras.' }; }
  if (file.from === 'folder' && !file.path.includes('/')) return { name: 'data-file', message: 'O caminho começa pelo nome da pasta.' };
  return null;
}

/**
 * What the hash of a link is computed from: the bytes of the file and, when it reads other files, also their paths and texts.
 * `files`: { path: text }.
 */
export function lectureFileBytes(main, files = {}) {
  const read = Object.keys(files).sort().map(path => [path, files[path]]);
  if (!read.length) return new Uint8Array(main);
  const rest = new TextEncoder().encode(`\0${JSON.stringify(read)}`);
  const all = new Uint8Array(main.byteLength + rest.length);
  all.set(new Uint8Array(main));
  all.set(rest, main.byteLength);
  return all;
}

/** Table of a delimited text. The first row is the heading. The fields stay as they were written. */
export function lectureTableOfText(text) {
  const lines = splitLines(text.replaceAll('\0', '')).filter(line => line.trim());
  if (!lines.length) throw Object.assign(new Error(), { code: 'file-empty' });
  // The heading tells the separator. Without one there is a single column, and a comma below it is decimal.
  const delimiter = ['\t', ';', '|', ','].find(mark => splitFields(lines[0], mark).length > 1) ?? '\0';
  // The rows are counted before they are split: a large file is refused at once.
  const tooLarge = () => Object.assign(new Error(), { code: 'file-table-size' });
  if (lines.length > LECTURE_FILE_LIMITS.rows) throw tooLarge();
  const rows = lines.map(line => splitFields(line, delimiter));
  const columns = Math.max(...rows.map(({ length }) => length));
  if (columns > LECTURE_FILE_LIMITS.columns) throw tooLarge();
  const table = newLectureTable(rows.length, columns);
  table.children.flatMap(({ children }) => children).forEach((row, at) => row.children.forEach((cell, column) => {
    const field = rows[at][column];
    if (field) cell.children = [field];
  }));
  return table;
}

export function lectureCodeOfText(text) {
  if (!text.trim()) throw Object.assign(new Error(), { code: 'file-empty' });
  if (text.length > LECTURE_FILE_LIMITS.characters) throw Object.assign(new Error(), { code: 'file-code-size' });
  return { tag: 'pre', attrs: {}, children: [{ tag: 'code', attrs: {}, children: [text.replace(/^\uFEFF/, '').replaceAll('\0', '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')] }] };
}

const rowsOf = table => table.children.filter(({ tag }) => tag !== 'caption').flatMap(({ children }) => children);

/** The content of a linked object with what the file has now. What was chosen in the editor stays: description, crop, format of the table. */
export function refreshLectureContent(before, fresh) {
  if (before.tag !== fresh.tag) return fresh;
  if (before.tag === 'img') return { ...before, attrs: { ...before.attrs, src: fresh.attrs.src } };
  if (before.tag !== 'table') return { ...fresh, attrs: { ...before.attrs } };
  const [old, rows] = [rowsOf(before), rowsOf(fresh)];
  const { 'data-columns': widths, ...attrs } = before.attrs;
  const width = rows[0].children.length;
  // A table with joined cells no longer has the grid of the file: its cells take the format of new ones.
  const even = old.every(({ children }) => children.length === old[0].children.length && children.every(({ attrs: own }) => !own.colspan && !own.rowspan));
  if (even) rows.forEach((row, at) => {
    if (old[at]) row.attrs = { ...old[at].attrs };
    row.children.forEach((cell, column) => {
      const own = old[at]?.children[column] ?? (at ? old[1]?.children[column] : null);
      if (own) cell.attrs = { ...own.attrs, ...(cell.attrs.scope ? { scope: cell.attrs.scope } : {}) };
      if (own && cell.tag !== own.tag) { cell.tag = own.tag; if (own.tag === 'td') delete cell.attrs.scope; }
    });
  });
  return { ...fresh, attrs: { ...attrs, ...(widths && even && old[0].children.length === width ? { 'data-columns': widths } : {}) },
    children: [...before.children.filter(({ tag }) => tag === 'caption'), ...fresh.children] };
}
