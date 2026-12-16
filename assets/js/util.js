// Utilitários genéricos e puros compartilhados (sem dependência de aplicativo).

const HTML_ENTITIES = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
const XML_ENTITIES = {...HTML_ENTITIES, "'": '&apos;'};

/** Escapa texto para HTML/atributos (apóstrofo como &#39;). */
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => HTML_ENTITIES[c]);

/** Escapa texto para SVG/XML serializado (apóstrofo como &apos;). */
export const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);

/** Limita `v` ao intervalo [a, b] (como o código local anterior: NaN passa inalterado). */
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Número com `digits` algarismos significativos, sem zeros finais nem 0.9000000000000001: String(Number(v.toPrecision(digits))). */
export const formatSig = (v, digits) => String(Number(v.toPrecision(digits)));

/** Baixa um Blob como arquivo e libera a URL depois de `revokeAfterMs`. */
export function downloadBlob(blob, name, revokeAfterMs = 1500) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
}
