// Helpers de interface comuns aos simuladores de análise nodal (CC e CA).
// Somente DOM/SVG genéricos: não conhecem textos, modelos nem estado dos aplicativos.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Cria um elemento SVG com atributos. */
export function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Formatador numérico curto; `expFrom` é o módulo a partir do qual usa notação exponencial. */
export function makeFmt(expFrom) {
  return function fmt(num, digits = 4) {
    if (!Number.isFinite(num)) return '—';
    const abs = Math.abs(num);
    if (abs === 0) return '0';
    if (abs >= expFrom || abs < 1e-3) return num.toExponential(3);
    return Number(num.toFixed(digits)).toString();
  };
}

/** Próximo identificador livre `${type}${n}`. */
export function nextId(components, type) {
  const used = new Set(components.map(c => c.id));
  let idx = 1;
  while (used.has(`${type}${idx}`)) idx++;
  return `${type}${idx}`;
}

/** Preenche o seletor do número de nós com `options` ({value,label}). */
export function fillNodeCountSelect(select, options, nodeCount) {
  select.replaceChildren();
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = String(opt.value);
    o.textContent = opt.label;
    select.appendChild(o);
  }
  select.value = String(nodeCount);
}

/** Seletor de nó (terra + nós 1..nodeCount). */
export function buildNodeSelect(dict, nodeCount, selected, ariaLabel) {
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', ariaLabel);
  for (let n = 0; n <= nodeCount; n++) {
    const opt = document.createElement('option');
    opt.value = String(n);
    opt.textContent = n === 0 ? dict.gndOption : dict.nodeOption.replace('{n}', n);
    sel.appendChild(opt);
  }
  sel.value = String(Math.min(selected, nodeCount));
  return sel;
}

/** Baixa um Blob como arquivo. */
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/** Exporta um <svg> como arquivo .svg. */
export function exportSvgFile(svg, name) {
  download(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' }), name);
}

/** Rasteriza um <svg> (2×, fundo do tema) e baixa como PNG; `onError` em falha. */
export function exportPngFile(svg, name, onError) {
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  img.onload = () => {
    const box = svg.viewBox.baseVal;
    const canvas = document.createElement('canvas');
    canvas.width = 2 * box.width;
    canvas.height = Math.round(2 * box.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob(blob => (blob ? download(blob, name) : onError()), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); onError(); };
  img.src = url;
}
