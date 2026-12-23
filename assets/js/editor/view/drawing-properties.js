import {COLORS} from '../../annotations/core.js?v=1.1.87';
import {DRAWING_FONT_FAMILIES} from '../drawing.js?v=1.1.183';
import {strokeIcon} from '../../ui/icons.js?v=1.1.183';

let inlineCount = 0;
const WORDS = {
  'pt-BR': {properties:'Propriedades do desenho', color:'Cor do traço', fill:'Preenchimento', opacity:'Transparência', opacityLevel:'Opacidade', none:'Sem preenchimento', style:'Estilo do traço', width:'Espessura', font:'Fonte', size:'Tamanho do texto', decrease:'Diminuir tamanho', increase:'Aumentar tamanho', solid:'Contínuo', dashed:'Tracejado', dotted:'Pontilhado', arrowStart:'Início da seta', arrowEnd:'Fim da seta', cornerRadius:'Cantos', open:'Aberta', closed:'Fechada', dot:'Ponto', noArrow:'Sem ponta'},
  en: {properties:'Drawing properties', color:'Stroke color', fill:'Fill', opacity:'Transparency', opacityLevel:'Opacity', none:'No fill', style:'Stroke style', width:'Thickness', font:'Font', size:'Text size', decrease:'Decrease size', increase:'Increase size', solid:'Solid', dashed:'Dashed', dotted:'Dotted', arrowStart:'Arrow start', arrowEnd:'Arrow end', cornerRadius:'Corners', open:'Open', closed:'Closed', dot:'Dot', noArrow:'No arrowhead'},
  es: {properties:'Propiedades del dibujo', color:'Color del trazo', fill:'Relleno', opacity:'Transparencia', opacityLevel:'Opacidad', none:'Sin relleno', style:'Estilo del trazo', width:'Grosor', font:'Fuente', size:'Tamaño del texto', decrease:'Reducir tamaño', increase:'Aumentar tamaño', solid:'Continuo', dashed:'Discontinuo', dotted:'Punteado', arrowStart:'Inicio de flecha', arrowEnd:'Final de flecha', cornerRadius:'Esquinas', open:'Abierta', closed:'Cerrada', dot:'Punto', noArrow:'Sin punta'},
};
const INK = {'pt-BR': 'do tema', en: 'of the theme', es: 'del tema'};
const FONTS = DRAWING_FONT_FAMILIES;
const SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72, 96];
const TEXT_WORDS = {
  'pt-BR': {color:'Cor do texto',format:'Formatação',align:'Alinhamento',bold:'Negrito',italic:'Itálico',underline:'Sublinhado',left:'Alinhar à esquerda',center:'Centralizar',right:'Alinhar à direita',justify:'Justificar'},
  en:{color:'Text color',format:'Formatting',align:'Alignment',bold:'Bold',italic:'Italic',underline:'Underline',left:'Align left',center:'Align center',right:'Align right',justify:'Justify'},
  es:{color:'Color del texto',format:'Formato',align:'Alineación',bold:'Negrita',italic:'Cursiva',underline:'Subrayado',left:'Alinear a la izquierda',center:'Centrar',right:'Alinear a la derecha',justify:'Justificar'},
};

/** Shared visual controls for the selected artwork or current drawing tool. */
export function mountDrawingProperties(panel, view, {openPanel, inline = false} = {}) {
  // inline: the same controls and the same state (view.getDrawingProperties / setDrawingProperties) as a compact row inside a toolbar,
  // shown only while an artwork item is selected; each submenu opens as a floating option panel next to its button.
  const container = document.createElement('div');
  container.className = 'eev-drawing-properties' + (inline ? ' is-inline' : '');
  if (inline) container.hidden = true;
  panel.append(container);
  const groupName = inline ? `canvas-drawing-property-inline-${++inlineCount}` : 'canvas-drawing-property';
  const placeOptions = (details) => {
    const options = details.querySelector('.eev-property-options'), r = details.getBoundingClientRect();
    options.style.top = options.style.bottom = '';
    const w = options.offsetWidth, h = options.offsetHeight, below = innerHeight - r.bottom;
    options.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`;
    if (below < h + 8 && r.top > below) options.style.bottom = `${innerHeight - r.top + 4}px`; else options.style.top = `${r.bottom + 4}px`;
  };
  // In the toolbar the row sits in the flow right after the flip button; when that would make the toolbar taller (narrow column) the canvas would jump under the
  // pointer while an item is being clicked or dragged, so the row floats under the toolbar instead (same place on screen, no reflow).
  const fit = () => {
    const host = container.parentElement;
    if (!inline || !host?.classList.contains('ce-toolbar')) return;
    container.classList.remove('is-floating');
    const wasHidden = container.hidden; container.hidden = true;
    const base = host.offsetHeight; container.hidden = false;
    if (host.offsetHeight > base + 1) container.classList.add('is-floating');
    container.hidden = wasHidden;
  };
  const closeInline = () => { for (const d of container.querySelectorAll('details[open]')) d.open = false; };
  let words = WORDS.en;
  let textWords = TEXT_WORDS.en;
  const fields = {};
  const field = (key) => {
    if (['color', 'fill', 'opacity', 'style', 'width', 'arrowStart', 'arrowEnd', 'cornerRadius'].includes(key)) {
      const el = document.createElement('details');
      el.className = 'eev-property-submenu'; el.dataset[inline ? 'inlineProperty' : 'property'] = key;   // inline copies use their own attribute so the menu's selectors stay unique
      el.name = groupName;
      if (inline) el.addEventListener('toggle', () => { if (el.open) placeOptions(el); });
      const summary = document.createElement('summary');
      const legend = document.createElement('span');
      const preview = document.createElement('span'); preview.className = 'eev-property-preview'; preview.setAttribute('aria-hidden', 'true');
      summary.append(legend, preview);
      const options = document.createElement('div'); options.className = 'eev-property-options';
      el.append(summary, options); container.append(el);
      fields[key] = {el, legend, preview};
      return options;
    }
    const el = document.createElement('fieldset'); const legend = document.createElement('legend');
    el.append(legend); container.append(el); fields[key] = {el, legend}; return el;
  };
  const palettes = {};
  for (const key of ['color', 'fill']) {
    const row = field(key), buttons = [];
    const colors = key === 'fill' ? ['none', ...COLORS] : ['currentColor', ...COLORS];   // currentColor: the ink of the theme, offered in the symbol view
    for (const color of colors) {
      const swatch = document.createElement('button'); swatch.type = 'button'; swatch.className = 'eev-drawing-swatch';
      swatch.dataset.value = color; swatch.style.setProperty('--swatch', color === 'none' ? 'transparent' : color);
      if (color === 'none') swatch.classList.add('is-none');
      swatch.addEventListener('click', () => view.setDrawingProperties({[key]: color}));
      row.append(swatch); buttons.push(swatch);
    }
    palettes[key] = buttons;
  }
  const opacityRow = field('opacity');
  const opacityButtons = [0.13, 0.25, 0.5, 1].map((value) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'eev-opacity-button'; button.dataset.value = String(value);
    const icon = document.createElement('span'); icon.className = 'eev-opacity-icon';
    const swatch = document.createElement('span'); swatch.style.opacity = String(value); icon.append(swatch);
    button.append(icon);
    button.addEventListener('click', () => view.setDrawingProperties({opacity:value}));
    opacityRow.append(button);
    return button;
  });
  const styles = field('style');
  const styleButtons = ['solid', 'dashed', 'dotted'].map((style) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'eev-drawing-line-button'; b.dataset.value = style;
    const line = document.createElement('span'); line.style.borderTopStyle = style; b.append(line);
    b.addEventListener('click', () => view.setDrawingProperties({strokeStyle:style})); styles.append(b); return b;
  });
  const noOutline = document.createElement('button');
  noOutline.type = 'button'; noOutline.className = 'eev-drawing-swatch is-none';
  noOutline.dataset.value = 'none';
  noOutline.addEventListener('click', () => view.setDrawingProperties({strokeStyle:'none'}));
  styles.prepend(noOutline);
  styleButtons.unshift(noOutline);
  const widths = field('width');
  const widthButtons = [1, 2, 4, 6].map((width) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'eev-drawing-line-button'; b.dataset.value = String(width);
    const line = document.createElement('span'); line.style.borderTopWidth = `${width}px`; b.append(line);
    b.addEventListener('click', () => view.setDrawingProperties({strokeWidth:width})); widths.append(b); return b;
  });
  const svgNS = 'http://www.w3.org/2000/svg';
  const sample = (key, value) => {
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 40 24'); svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('eev-property-sample');
    const shape = (tag, attrs) => { const el = document.createElementNS(svgNS, tag); for (const [name, val] of Object.entries(attrs)) el.setAttribute(name, val); svg.append(el); };
    if (key === 'cornerRadius') {
      shape('rect', {x:4, y:3, width:32, height:18, rx:Number(value) * 9 / 24, fill:'none', stroke:'currentColor', 'stroke-width':2});
    } else {
      shape('path', {d:'M 4 12 H 36', fill:'none', stroke:'currentColor', 'stroke-width':2});
      const start = key === 'arrowStart', x = start ? 4 : 36, inner = start ? 13 : 27;
      if (value === 'dot') shape('circle', {cx:x, cy:12, r:3.5, fill:'currentColor'});
      else if (value !== 'none') shape('path', {d:`M ${inner} 6 L ${x} 12 L ${inner} 18${value === 'closed' ? ' Z' : ''}`, fill:value === 'closed' ? 'currentColor' : 'none', stroke:'currentColor', 'stroke-width':2, 'stroke-linejoin':'round'});
    }
    return svg;
  };
  const optionButtons = {};
  for (const [key, values] of Object.entries({arrowStart:['none', 'open', 'closed', 'dot'], arrowEnd:['none', 'open', 'closed', 'dot'], cornerRadius:[0, 4, 8, 24]})) {
    const row = field(key);
    optionButtons[key] = values.map((value) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'eev-drawing-sample-button'; button.dataset.value = String(value);
      button.append(sample(key, value));
      button.addEventListener('click', () => view.setDrawingProperties({[key]:value})); row.append(button); return button;
    });
  }
  const font = document.createElement('select'); font.className = 'eev-drawing-select';
  for (const family of FONTS) { const opt = document.createElement('option'); opt.value = family; opt.textContent = family; opt.style.fontFamily = family; font.append(opt); }
  font.addEventListener('change', () => view.setDrawingProperties({fontFamily:font.value})); field('font').append(font);
  const size = document.createElement('select'); size.className = 'eev-drawing-select';
  for (const value of SIZES) { const opt = document.createElement('option'); opt.value = value; opt.textContent = value; size.append(opt); }
  size.addEventListener('change', () => view.setDrawingProperties({size:Number(size.value)}));
  const minus = document.createElement('button'), plus = document.createElement('button');
  for (const [b, sign] of [[minus, '−'], [plus, '+']]) { b.type = 'button'; b.className = 'eev-drawing-step'; b.textContent = sign; }
  const step = (direction) => { const current = Number(view.getDrawingProperties()?.size) || 16; const next = direction > 0 ? SIZES.find((n) => n > current) ?? 96 : [...SIZES].reverse().find((n) => n < current) ?? 8; view.setDrawingProperties({size:next}); };
  minus.addEventListener('click', () => step(-1)); plus.addEventListener('click', () => step(1)); field('size').append(minus, size, plus);
  const formatting = field('format'), alignment = field('align');
  const formatButtons = ['bold','italic','underline'].map((key) => {
    const button = document.createElement('button'); button.type='button'; button.className='eev-drawing-line-button';
    button.dataset.format = key; button.append(strokeIcon(key, {className:'ce-icon'}));
    button.addEventListener('click', () => view.setDrawingProperties({[key]: !view.getDrawingProperties()[key]}));
    formatting.append(button); return button;
  });
  const alignButtons = ['left','center','right','justify'].map((key) => {
    const button = document.createElement('button'); button.type='button'; button.className='eev-drawing-line-button';
    button.dataset.align = key; button.append(strokeIcon('align-' + key, {className:'ce-icon'}));
    button.addEventListener('click', () => view.setDrawingProperties({align:key}));
    alignment.append(button); return button;
  });
  for (const key of ['style','width','color','cornerRadius','fill','opacity','arrowStart','arrowEnd','font','size','format','align']) container.append(fields[key].el);
  const fontRequest = () => { openPanel?.(); font.focus(); font.scrollIntoView({block:'nearest'}); };
  if (!inline) view.svg.addEventListener('eev-artwork-font-request', fontRequest);
  const onResize = () => { closeInline(); if (!container.hidden) fit(); };
  const outside = (event) => { if (!container.contains(event.target)) closeInline(); };
  if (inline) {
    document.addEventListener('pointerdown', outside, true);
    container.addEventListener('keydown', (event) => { const open = container.querySelector('details[open]'); if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); open.open = false; open.querySelector('summary').focus(); } });
    addEventListener('resize', onResize);
  }
  const sync = () => {
    const state = view.getDrawingProperties?.() ?? {};
    if (inline) { const show = !!state.selected && state.kind !== 'image'; if (container.hidden === show) { container.hidden = !show; if (show) fit(); else closeInline(); } }
    const text = state.kind === 'text', image = state.kind === 'image';
    const shape = state.kind === 'box' || state.kind === 'circle';
    noOutline.hidden = !shape;
    fields.color.el.hidden = image;
    palettes.color[0].hidden = !view.hasArtworkBase?.();
    for (const key of ['style', 'width']) fields[key].el.hidden = text || image;
    fields.fill.el.hidden = !['box', 'circle'].includes(state.kind);
    fields.opacity.el.hidden = !['box', 'circle'].includes(state.kind);
    const opacityIcon = document.createElement('span');
    opacityIcon.className = 'eev-opacity-icon';
    const opacitySwatch = document.createElement('span');
    opacitySwatch.style.opacity = String(state.opacity ?? 1);
    opacityIcon.append(opacitySwatch);
    fields.opacity.preview.replaceChildren(opacityIcon);
    for (const button of opacityButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.value) === (state.opacity ?? 1)));
    for (const key of ['arrowStart', 'arrowEnd']) fields[key].el.hidden = state.kind !== 'arrow';
    fields.cornerRadius.el.hidden = state.kind !== 'box';
    for (const key of ['arrowStart', 'arrowEnd', 'cornerRadius']) {
      const value = state[key] ?? (key === 'arrowStart' ? 'none' : key === 'arrowEnd' ? 'open' : 8);
      fields[key].preview.replaceChildren(sample(key, value));
      for (const button of optionButtons[key]) button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
    }
    fields.font.el.hidden = !text; fields.size.el.hidden = !text;
    fields.format.el.hidden = !text; fields.align.el.hidden = !text;
    fields.color.legend.textContent = text ? textWords.color : words.color;
    fields.style.legend.textContent = shape ? ({'pt-BR':'Contorno',en:'Outline',es:'Contorno'}[currentLang] ?? 'Outline') : words.style;
    for (const button of palettes.color) {
      const label = `${text ? textWords.color : words.color} ${button.dataset.value === 'currentColor' ? INK[currentLang] ?? INK.en : button.dataset.value}`;
      button.title = label; button.setAttribute('aria-label', label);
    }
    for (const button of formatButtons) button.setAttribute('aria-pressed', String(!!state[button.dataset.format]));
    for (const button of alignButtons) button.setAttribute('aria-pressed', String((state.align ?? 'left') === button.dataset.align));
    for (const key of ['color', 'fill']) {
      const value = state[key] ?? 'none', preview = fields[key].preview;
      preview.className = 'eev-property-preview eev-property-color' + (value === 'none' ? ' is-none' : '');
      preview.style.backgroundColor = value === 'none' ? 'transparent' : value;
    }
    fields.style.preview.className = 'eev-property-preview eev-property-line';
    fields.style.preview.style.borderTopStyle = state.strokeStyle === 'none' ? 'none' : state.strokeStyle ?? 'solid';
    fields.style.preview.textContent = state.strokeStyle === 'none' ? '∅' : '';
    fields.width.preview.className = 'eev-property-preview eev-property-line';
    fields.width.preview.style.borderTopWidth = (state.strokeWidth ?? 3) + 'px';
    for (const [key, buttons] of Object.entries(palettes)) for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === state[key]));
    for (const b of styleButtons) b.setAttribute('aria-pressed', String(b.dataset.value === state.strokeStyle));
    for (const b of widthButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.value) === state.strokeWidth));
    if (state.fontFamily && FONTS.includes(state.fontFamily)) font.value = state.fontFamily;
    font.style.fontFamily = font.value;
    if (SIZES.includes(Number(state.size))) size.value = String(state.size);
    if (inline) for (const {el, legend} of Object.values(fields)) { const summary = el.querySelector(':scope > summary'); if (summary) summary.title = legend.textContent; }   // icon-only: the name shows on hover
  };
  const unsubscribe = view.subscribeEditing(sync);
  let currentLang = 'en';
  function refreshLabels(lang) {
    currentLang = lang;
    words = WORDS[lang] ?? WORDS.en;
    textWords = TEXT_WORDS[lang] ?? TEXT_WORDS.en;
    container.setAttribute('aria-label', words.properties); container.setAttribute('role', 'group');
    for (const [key, item] of Object.entries(fields)) item.legend.textContent = textWords[key] ?? words[key];
    for (const button of [...formatButtons, ...alignButtons]) { const label = textWords[button.dataset.format ?? button.dataset.align]; button.title=label; button.setAttribute('aria-label',label); }
    font.setAttribute('aria-label', words.font); size.setAttribute('aria-label', words.size);
    minus.setAttribute('aria-label', words.decrease); plus.setAttribute('aria-label', words.increase);
    for (const [key, buttons] of Object.entries(palettes)) for (const b of buttons) { const label = b.dataset.value === 'none' ? words.none : `${words[key]} ${b.dataset.value}`; b.title = label; b.setAttribute('aria-label', label); }
    for (const b of styleButtons) {
      b.title = b.dataset.value === 'none' ? ({'pt-BR':'Sem contorno',en:'No outline',es:'Sin contorno'}[lang] ?? 'No outline') : words[b.dataset.value];
      b.setAttribute('aria-label', b.title);
    }
    for (const b of widthButtons) { b.title = `${words.width} ${b.dataset.value}`; b.setAttribute('aria-label', b.title); }
    for (const button of opacityButtons) { button.title = `${words.opacity}: ${words.opacityLevel} ${Math.round(Number(button.dataset.value) * 100)}%`; button.setAttribute('aria-label', button.title); }
    for (const [key, buttons] of Object.entries(optionButtons)) for (const b of buttons) {
      const value = b.dataset.value; b.title = `${words[key]}: ${key === 'cornerRadius' ? value : value === 'none' ? words.noArrow : words[value]}`; b.setAttribute('aria-label', b.title);
    }
    sync();
  }
  refreshLabels('en'); sync();
  return {refreshLabels, refit() { if (!container.hidden) fit(); }, destroy() { unsubscribe?.(); view.svg.removeEventListener('eev-artwork-font-request', fontRequest); if (inline) { document.removeEventListener('pointerdown', outside, true); removeEventListener('resize', onResize); } container.remove(); }};
}
