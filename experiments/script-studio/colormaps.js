// Script Studio · mapas de cores compartilhados (módulo PURO, sem DOM). Fonte ÚNICA dos mapas usados pelo 2-D (figures-plot.js: scatter com cor
// por valor e contornos) e pelo 3-D (figure-3d-core.js: surf, mesh, scatter3, colorbar). Quem precisar de um mapa importa daqui.
//
// Pontos de controle (t em [0, 1], cor) interpolados linearmente. O padrão 'parula' é uma APROXIMAÇÃO de 8 pontos do mapa do MATLAB
// (azul-arroxeado, azul, ciano, verde-água, verde, oliva, laranja-amarelo, amarelo): não reproduz os valores exatos do MATLAB.
// 'viridis' usa 9 pontos equidistantes (também a escala dos contornos 2-D); 'jet' é a aproximação por segmentos do MATLAB.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgbHex = (r, g, b) => `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;

const VIRIDIS = Object.freeze(['#440154', '#472d7b', '#3b528b', '#2c728e', '#21908d', '#27ad81', '#5cc863', '#aadc32', '#fde725']);
const STOPS = {
  parula: [[0, '#3e26a8'], [0.14, '#4852f4'], [0.3, '#2e87f7'], [0.43, '#12b1d6'], [0.57, '#37c897'], [0.71, '#a5be6b'], [0.86, '#fbbc41'], [1, '#f9fb15']],
  viridis: VIRIDIS.map((c, i, a) => [i / (a.length - 1), c]),
  gray: [[0, '#000000'], [1, '#ffffff']],
};
const jet = (t) => { // jet do MATLAB (aproximação por segmentos: azul-escuro → azul → ciano → amarelo → vermelho → vinho)
  const f = (v) => clamp(v, 0, 1);
  return rgbHex(255 * f(1.5 - Math.abs(4 * t - 3)), 255 * f(1.5 - Math.abs(4 * t - 2)), 255 * f(1.5 - Math.abs(4 * t - 1)));
};
export const COLORMAP_NAMES = Object.freeze(['parula', 'jet', 'gray', 'viridis']);
/** As 9 cores equidistantes do viridis (escala dos contornos 2-D). */
export const VIRIDIS_COLORS = VIRIDIS;

/** Cor (#rrggbb) do mapa `name` em t em [0, 1] (nome desconhecido: parula). */
export function colormapColor(name, t) {
  const x = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  if (name === 'jet') return jet(x);
  const st = STOPS[name] || STOPS.parula;
  let i = 0;
  while (i < st.length - 2 && x > st[i + 1][0]) i++;
  const [t0, c0] = st[i]; const [t1, c1] = st[i + 1];
  const f = t1 === t0 ? 0 : (x - t0) / (t1 - t0);
  const a = hexRgb(c0); const b = hexRgb(c1);
  return rgbHex(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
}
const tableCache = new Map();
/** Tabela de 256 cores (cache por nome). */
export function colormapTable(name) {
  const key = COLORMAP_NAMES.includes(name) ? name : 'parula';
  let t = tableCache.get(key);
  if (!t) { t = Array.from({ length: 256 }, (_, i) => colormapColor(key, i / 255)); tableCache.set(key, t); }
  return t;
}
/** Escala no formato do Plotly ([[t, cor], ...]) do mapa `name`, com os pontos de controle (jet: 9 amostras). */
export function colormapScale(name) {
  if (name === 'jet') return Array.from({ length: 9 }, (_, i) => [i / 8, jet(i / 8)]);
  return (STOPS[name] || STOPS.parula).map(([t, c]) => [t, c]);
}
