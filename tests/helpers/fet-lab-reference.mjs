/**
 * Exact, reviewable transform allowed on the immutable FET laboratory source:
 * only the SCORM 1.2 completion script (used when the same file is published in a
 * learning management system) is removed. Outside an LMS it finds no API and does
 * nothing; removing it keeps the site copy free of LMS calls.
 */
export const SCORM_START = '<script>\n/* SCORM 1.2: marca o recurso como concluído ao abrir */\n';
export const SCORM_END = '</script>\n';

export function integrateFetLab(original) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const start = SCORM_START.replaceAll('\n', eol), end = SCORM_END.replaceAll('\n', eol);
  if (original.split(start).length !== 2) throw new Error('FET SCORM anchor must be unique');
  const from = original.indexOf(start);
  const to = original.indexOf(end, from);
  if (to < 0) throw new Error('FET SCORM block must be closed');
  const block = original.slice(from, to + end.length);
  if (!/LMSInitialize/.test(block) || /<script/i.test(block.slice(start.length))) throw new Error('unexpected SCORM block');
  return original.slice(0, from) + original.slice(to + end.length);
}
