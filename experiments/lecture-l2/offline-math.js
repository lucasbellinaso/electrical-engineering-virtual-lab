import { useEmbeddedLatexFonts } from '../../assets/js/graphics/latex-svg.js';

/** The single-file editor carries the math fonts, because file:// pages cannot fetch them. */
export function prepareOfflineMath(document) {
  const source = document.getElementById('lecture-math-fonts');
  if (!source) return;
  const files = Object.fromEntries(Object.entries(JSON.parse(source.textContent)).map(([name, base64]) =>
    [name, Uint8Array.from(atob(base64), character => character.charCodeAt(0)).buffer]));
  useEmbeddedLatexFonts(files, document);
}
