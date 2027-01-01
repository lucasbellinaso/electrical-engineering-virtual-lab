// From the model of PPTX2HTML to a lesson, for the trial: how much of a presentation becomes an object that the Lecture edits. No DOM here.
// `tools` are functions of the library: { segsToSvg, dataUrl(media), chart(item) → SVG or '' }. It returns { html, report }, with one line for each thing that is not as it was.
import { ommlToLatex } from './omml.js';

const WIDTH = 960, HEIGHT = 540, ORIGIN = [43, 38];
/** The frame of an object of the Lecture has a border of 2 px and a padding of 3 × 8 px: what is inside keeps its size when the frame is this much larger. */
const FRAME = [10, 5];
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
const INKS = { red: '#d32f2f', orange: '#d9680b', green: '#2e8b45', teal: '#00838f', blue: '#1e6fd0', purple: '#8e44ad', gray: '#777777', black: '#111111', white: '#ffffff' };
const FONTS = { arial: 'arial', helvetica: 'arial', calibri: 'calibri', verdana: 'verdana', 'trebuchet ms': 'trebuchet-ms', 'times new roman': 'times-new-roman', georgia: 'georgia', cambria: 'cambria', 'courier new': 'courier-new' };
const SHAPES = { rect: ['box', { 'corner-radius': 0 }], flowChartProcess: ['box', { 'corner-radius': 0 }], roundRect: ['box', { 'corner-radius': 'round' }], flowChartAlternateProcess: ['box', { 'corner-radius': 'round' }], flowChartTerminator: ['box', { 'corner-radius': 'full' }], ellipse: ['ellipse'], flowChartConnector: ['ellipse'],
  diamond: ['diamond'], flowChartDecision: ['diamond'], triangle: ['triangle'], rtTriangle: ['right-triangle'], parallelogram: ['parallelogram'], flowChartInputOutput: ['parallelogram'], trapezoid: ['trapezoid'],
  rightArrow: ['block-arrow'], leftArrow: ['block-arrow', { direction: 'left' }], upArrow: ['block-arrow', { direction: 'up' }], downArrow: ['block-arrow', { direction: 'down' }], leftRightArrow: ['double-arrow'], upDownArrow: ['double-arrow', { direction: 'down' }], quadArrow: ['quad-arrow'], chevron: ['chevron'] };
const LINES = new Set(['line', 'straightConnector1']);

const escaped = text => text.replace(/[&<>"]/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter]).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '');
const hex = colour => `#${['r', 'g', 'b'].map(key => Math.max(0, Math.min(255, Math.round(colour[key]))).toString(16).padStart(2, '0')).join('')}`;
const solid = fill => (fill?.type === 'solid' && fill.color.a > 0 ? hex(fill.color) : fill?.type === 'grad' && fill.stops.length ? hex(fill.stops[0].color) : null);
const parts = colour => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)), apart = (a, b) => Math.hypot(...parts(a).map((value, index) => value - parts(b)[index]));
const nearest = (value, list) => list.reduce((best, item) => (Math.abs(item - value) < Math.abs(best - value) ? item : best));
const attributes = values => Object.entries(values).filter(([, value]) => value !== null && value !== undefined && value !== false).map(([name, value]) => ` ${name}="${escaped(String(value))}"`).join('');
const most = list => { const counts = new Map(); for (const [key, weight] of list) counts.set(key, (counts.get(key) ?? 0) + weight); return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]; };
const shrunk = item => { const by = item.text?.body?.autofit?.fontScale ?? 1; return by === 1 ? item : { ...item, text: { ...item.text, paragraphs: item.text.paragraphs.map(paragraph => ({ ...paragraph, runs: paragraph.runs.map(run => ({ ...run, style: run.style && { ...run.style, size: run.style.size * by } })) })) } }; };
const textRuns = item => (item.text?.paragraphs ?? []).flatMap(({ runs }) => runs), hasText = item => textRuns(item).some(({ kind, text }) => kind === 'math' || (kind !== 'br' && text.trim()));

export function lessonFromPptx(deck, title, tools) {
  const scale = Math.min(WIDTH / deck.width, HEIGHT / deck.height), left = (WIDTH - deck.width * scale) / 2, top = (HEIGHT - deck.height * scale) / 2, points = 96 / 72 * scale;
  const report = [], ids = new Map(); let place = 0;
  const note = (code, detail = '') => report.push({ slide: place, code, detail });
  const id = kind => { ids.set(kind, (ids.get(kind) ?? 0) + 1); return `${kind}-${ids.get(kind)}`; };
  const round = value => Math.round(value * 100) / 100;
  const everything = list => list.flatMap(item => [item, ...everything(item.children ?? [])]);
  // What the whole presentation uses most is its theme here: then it is exact, and the teacher changes it in one place.
  const words = deck.slides.flatMap(slide => everything(slide.elements).filter(item => item.ph?.type !== 'title' && item.ph?.type !== 'ctrTitle').flatMap(textRuns)).filter(({ kind }) => kind !== 'br');
  const heads = deck.slides.flatMap(slide => slide.elements.filter(item => ['title', 'ctrTitle'].includes(item.ph?.type)).flatMap(textRuns)).filter(({ kind }) => kind !== 'br');
  const weigh = (runs, read) => most(runs.filter(({ kind }) => kind !== 'br').map(run => [read(run), run.text?.length ?? 0]).filter(([key]) => key));
  const theme = { background: weigh(deck.slides.map(slide => ({ text: 'x', back: solid(slide.background?.fill) })), ({ back }) => back) ?? '#ffffff', text: weigh(words, ({ style }) => solid(style?.fill)) ?? '#111111', heading: weigh(heads, ({ style }) => solid(style?.fill)) };

  const ink = (colour, usual) => {
    if (!colour || apart(colour, usual) < 12) return null;
    const [name, far] = Object.entries(INKS).map(([key, value]) => [key, apart(colour, value)]).reduce((best, item) => (item[1] < best[1] ? item : best));
    if (far > 40) note('cor', colour);
    return name;
  };
  const size = value => (value ? nearest(value * points, SIZES) : null);
  /** The usual style of a list of runs, that goes in the object; each run has only what is different. */
  const usualOf = (runs, colour) => ({ size: size(weigh(runs, ({ style }) => style?.size)), font: FONTS[weigh(runs, ({ style }) => style?.latin)?.toLowerCase()] ?? null, colour: weigh(runs, ({ style }) => solid(style?.fill)) ?? colour });
  function inline(runs, usual) {
    return runs.map(run => {
      if (run.kind === 'br') return '<br>';
      if (run.kind === 'math') {
        const { latex, lost } = ommlToLatex(run.node);
        if (lost.length) note('equação', lost.join(', '));
        return latex ? `<code data-math="inline">${escaped(latex)}</code>` : '';
      }
      if (!run.text) return '';
      let html = escaped(run.text.replace(/\v/g, ' ')); const { style = {}, link } = run, own = size(style.size);
      if (style.baseline) html = style.baseline < 0 ? `<sub>${html}</sub>` : `<sup>${html}</sup>`;
      if (style.strike && style.strike !== 'noStrike') html = `<s>${html}</s>`;
      if (style.underline && style.underline !== 'none' && !link) html = `<u>${html}</u>`;
      if (style.italic) html = `<em>${html}</em>`;
      if (style.bold) html = `<strong>${html}</strong>`;
      const font = FONTS[style.latin?.toLowerCase()] ?? null;
      const span = attributes({ 'data-font': font !== usual.font ? font : null, 'data-size': own && own !== usual.size ? own : null, 'data-color': link ? null : ink(solid(style.fill), usual.colour) });
      if (span) html = `<span${span}>${html}</span>`;
      if (link?.url) { if (/^https?:\/\//i.test(link.url)) html = `<a href="${escaped(link.url)}">${html}</a>`; else note('link', link.url); }
      return html;
    }).join('');
  }
  /** Paragraphs and lists. A level that jumps gets the ones between. */
  function blocks(paragraphs, usual) {
    let html = ''; const open = [];
    const close = depth => { while (open.length > depth) html += `</li></${open.pop()}>`; };
    for (const paragraph of paragraphs) {
      const align = { center: 'center', right: 'right', justify: 'justify', just: 'justify', ctr: 'center', r: 'right' }[paragraph.align], body = inline(paragraph.runs, usual), attrs = attributes({ 'data-align': align });
      const only = paragraph.runs.filter(run => run.kind === 'math' || run.text?.trim());
      if (paragraph.bullet && body) {
        const tag = paragraph.bullet.kind === 'num' ? 'ol' : 'ul', depth = Math.min(paragraph.lvl, open.length) + 1;
        if (open.length >= depth) { close(depth); if (open[depth - 1] === tag) html += '</li>'; else { close(depth - 1); } }
        if (open.length < depth) { html += `<${tag}>`; open.push(tag); }
        html += `<li${attrs}>${body}`;
        continue;
      }
      close(0);
      if (only.length === 1 && only[0].kind === 'math') html += `<p>${body.replace('data-math="inline"', 'data-math="display"')}</p>`;
      else html += `<p${attrs}>${body}</p>`;
    }
    close(0);
    return html.replace(/(?:<p[^>]*><\/p>)+$/, '') || '<p></p>';
  }
  const layoutOf = (box, layer) => ({ 'data-layout-x': round(box.x - ORIGIN[0]), 'data-layout-y': round(box.y - ORIGIN[1]), 'data-layout-width': Math.max(1, round(box.w)), 'data-layout-height': Math.max(1, round(box.h)), 'data-layout-layer': layer, 'data-layout-rotation': box.rot ? round(((box.rot % 360) + 360) % 360) : null });
  const framed = (box, [across, along] = FRAME) => ({ ...box, x: box.x - across, y: box.y - along, w: box.w + 2 * across, h: box.h + 2 * along });
  /** The text begins where it began: PowerPoint has margins of its own inside of the box. */
  const around = item => { const { lIns, tIns } = item.text.body; return framed(item.box, [FRAME[0] - lIns * item.scale, FRAME[1] - tIns * item.scale]); };
  const picture = (item, url, layer, group, extra = {}) => `<img${attributes({ id: id('imagem'), alt: item.descr ?? '', src: url, ...extra, 'data-group': group, ...layoutOf(framed(item.box), layer) })}>`;
  /** What has no shape here goes as a drawing: it is seen, moved and resized, and its lines are not edited. */
  function drawing(item, layer, group) {
    const line = item.line, paint = solid(item.fill) ?? 'none', stroke = solid(line?.fill) ?? 'none';
    const paths = (item.geom?.paths ?? []).map(path => `<path d="${tools.segsToSvg(path.segs)}" fill="${path.fill === 'none' ? 'none' : paint}" stroke="${path.stroke === false ? 'none' : stroke}" stroke-width="${line?.w ?? 1}"/>`).join('');
    const edge = (line?.w ?? 1) / 2 + 1, svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-edge} ${-edge} ${item.w + 2 * edge} ${item.h + 2 * edge}" width="${4 * (item.w + 2 * edge)}" height="${4 * (item.h + 2 * edge)}">${paths}</svg>`, more = edge * item.scale;
    return picture({ ...item, box: { ...item.box, x: item.box.x - more, y: item.box.y - more, w: item.box.w + 2 * more, h: item.box.h + 2 * more } }, `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`, layer, group);
  }
  /** One line of PowerPoint is 1.2 times the letter, and here it is 1.4 by default: without this the text does not fit in its box. */
  const spacing = item => { const { body, paragraphs } = item.text; return nearest(((paragraphs[0]?.lnSpc?.pct ?? 1) - (body.autofit?.lnSpcReduction ?? 0)) * 1.2, [1, 1.15, 1.5, 2]); };
  function textBox(item, layer, group) {
    const usual = usualOf(textRuns(item), theme.text);
    return `<div${attributes({ 'data-role': 'text', id: id('texto'), 'data-font': usual.font, 'data-size': usual.size, 'data-color': ink(usual.colour, theme.text), 'data-spacing': spacing(item), 'data-valign': { ctr: 'middle', b: 'bottom' }[item.text.body.anchor], 'data-group': group, ...layoutOf(around(item), layer) })}>${blocks(item.text.paragraphs, usual)}</div>`;
  }

  function object(item, layer, group) {
    const { box } = item, name = item.geom?.name;
    if (item.kind === 'pic') {
      const url = item.blip?.image && !item.blip.image.external ? tools.dataUrl(item.blip.image) : '';
      if (item.ole) note(/^Equation/.test(item.ole.progId) ? 'MathType' : 'objeto', item.ole.progId);
      if (!url || !/^data:image\/(?:png|jpeg|gif|webp|svg\+xml);/.test(url)) { note('imagem', item.blip?.image?.url ?? item.blip?.image?.mime ?? 'sem imagem'); return []; }
      if (item.flipH || item.flipV) note('espelho');
      const crop = item.blip.srcRect, cut = crop && [crop.l, crop.t, 1 - crop.l - crop.r, 1 - crop.t - crop.b].map(value => round(value * 100)), inside = cut && cut.every((value, index) => value >= (index > 1 ? 1 : 0)) && cut[0] + cut[2] <= 100.01 && cut[1] + cut[3] <= 100.01;
      if (crop && Object.values(crop).some(Boolean) && !inside) note('recorte');
      return [picture(item, url, layer, group, { 'data-crop': inside ? cut.join(' ') : '0 0 100 100' })];
    }
    if (item.kind === 'table') {
      const rows = item.table.rows.map(row => `<tr${attributes({ 'data-height': Math.max(1, Math.min(2000, round(row.h * item.scale))) })}>${row.cells.filter(cell => !cell.hMerge && !cell.vMerge).map(cell => {
        const runs = (cell.text?.paragraphs ?? []).flatMap(({ runs: own }) => own), usual = usualOf(runs, theme.text);
        return `<td${attributes({ colspan: cell.gridSpan > 1 ? cell.gridSpan : null, rowspan: cell.rowSpan > 1 ? cell.rowSpan : null, 'data-fill': solid(cell.fill), 'data-size': usual.size, 'data-valign': { t: 'top', b: 'bottom' }[cell.anchor] })}>${(cell.text?.paragraphs ?? []).map(({ runs: own }) => inline(own, { ...usual, colour: theme.text, font: null })).join('<br>')}</td>`;
      }).join('')}</tr>`).join('');
      return [`<table${attributes({ id: id('tabela'), 'data-group': group, ...layoutOf(framed(box), layer) })}><tbody>${rows}</tbody></table>`];
    }
    if (item.kind === 'chart') {
      const svg = tools.chart(item); note('gráfico');
      return svg ? [picture({ ...item, descr: item.descr || item.name }, svg, layer, group)] : [];
    }
    if (item.kind !== 'shape') { note('objeto', item.kind); return []; }
    const paint = solid(item.fill), stroke = solid(item.line?.fill), written = hasText(item);
    if (item.fill?.type === 'grad') note('degradê');
    if (['blip', 'patt', 'pattern'].includes(item.fill?.type)) note('preenchimento', item.fill.type);
    if (LINES.has(name) || (item.connector && /^bentConnector|^curvedConnector/.test(name ?? ''))) {
      if (!LINES.has(name)) note('conector', name);
      const thin = 16, flat = box.h < 1, tall = box.w < 1, [x, y] = [item.flipH, item.flipV];
      const direction = flat ? (x ? 'left' : 'right') : tall ? (y ? 'up' : 'down') : `${x ? 'left' : 'right'}-${y ? 'up' : 'down'}`, spread = flat ? { ...box, y: box.y - thin / 2, h: thin } : tall ? { ...box, x: box.x - thin / 2, w: thin } : box;
      const tip = end => (end && end.type !== 'none' ? { triangle: 'closed', stealth: 'closed', arrow: 'open', oval: 'dot', diamond: 'dot' }[end.type] ?? 'open' : 'none'), { head, tail } = item.line ?? {};
      if (box.rot) note('giro da linha');
      return [`<div${attributes({ id: id('linha'), 'data-shape': head || tail ? 'arrow' : 'line', 'data-direction': direction, 'data-stroke': stroke ?? theme.text, 'data-stroke-width': Math.max(1, Math.min(32, Math.round((item.line?.w ?? 1) * item.scale))), 'data-stroke-style': item.line?.dash && item.line.dash !== 'solid' ? (/dot/i.test(item.line.dash) ? 'dotted' : 'dashed') : null, 'data-arrow-start': head || tail ? tip(head) : null, 'data-arrow-end': head || tail ? tip(tail) : null, 'data-group': group, ...layoutOf({ ...spread, rot: 0 }, layer) })}></div>`];
    }
    if ((!paint && !stroke) || (!item.geom?.paths?.length)) return written ? [textBox(item, layer, group)] : [];
    const [shape, extra = {}] = SHAPES[name] ?? [], simple = item.text?.paragraphs.every(({ bullet }) => !bullet) ?? true;
    if (!shape) { note('forma', name ?? 'própria'); return [drawing(item, layer, group), ...(written ? [textBox(item, layer, group)] : [])]; }
    const radius = extra['corner-radius'] === 'full' ? Math.min(box.w, box.h) / 2 : extra['corner-radius'] === 'round' ? Math.min(box.w, box.h) * (Number(item.geom.adj?.adj ?? 16667) / 100000) : extra['corner-radius'];
    const usual = usualOf(textRuns(item), theme.text), label = written && simple ? item.text.paragraphs.map(({ runs }) => inline(runs, usual)).join('<br>') : '', align = item.text?.paragraphs[0]?.align;
    return [`<div${attributes({ id: id('forma'), 'data-shape': shape, 'data-direction': extra.direction, 'data-corner-radius': radius === undefined ? null : Math.min(256, Math.round(radius)), 'data-fill': paint ?? 'none', 'data-stroke': stroke ?? 'text', 'data-stroke-width': Math.max(1, Math.min(32, Math.round((item.line?.w ?? 1) * item.scale))), 'data-stroke-style': stroke ? null : 'none',
      'data-font': label ? usual.font : null, 'data-size': label ? usual.size : null, 'data-color': label ? ink(usual.colour, theme.text) : null, 'data-align': label && align && !['center', 'ctr'].includes(align) ? { l: 'left', r: 'right' }[align] ?? align : null, 'data-valign': label ? { t: 'top', b: 'bottom' }[item.text.body.anchor] : null, 'data-group': group, ...layoutOf(box, layer) })}>${label}</div>`, ...(written && !simple ? [textBox(item, layer, group)] : [])];
  }
  /** The groups of PowerPoint can be one inside another. Here the outer one is the group, and each item has its place in the slide. */
  function open(list, group, at) {
    return list.flatMap(item => {
      if (item.hidden) return [];
      const box = { x: at.x + item.x * at.scale, y: at.y + item.y * at.scale, w: item.w * at.scale, h: item.h * at.scale, rot: item.rot };
      if (item.kind !== 'group') return [{ ...shrunk(item), box, scale: at.scale, group }];
      if (item.rot || item.flipH || item.flipV) note('grupo girado');
      return open(item.children, group ?? id('grupo'), { x: box.x, y: box.y, scale: at.scale });
    });
  }

  const slides = deck.slides.map((slide, index) => {
    place = index + 1;
    const items = open(slide.elements, null, { x: left, y: top, scale }), head = items.find(item => ['title', 'ctrTitle'].includes(item.ph?.type) && hasText(item));
    // The title of a slide is a text of one line in the outline: the equation or picture that was in it goes as a text box.
    const plain = head && !textRuns(head).some(({ kind }) => kind === 'math'), usual = head && usualOf(textRuns(head), theme.heading ?? theme.text);
    const name = plain ? textRuns(head).map(({ kind, text }) => (kind === 'br' ? ' ' : text)).join('').replace(/\s+/g, ' ').trim() : '';
    const back = solid(slide.background?.fill); if (slide.background?.fill && slide.background.fill.type !== 'solid') note('fundo', slide.background.fill.type);
    // A title with a box of its own colour: the box stays behind, as a shape without text.
    const objects = items.filter(item => !(plain && item === head && !((solid(item.fill) || solid(item.line?.fill)) && item.geom?.paths?.length))).map(item => (plain && item === head ? { ...item, text: null } : item)).flatMap((item, layer) => object(item, 2 * layer + 1, item.group)), alone = [...objects.join('').matchAll(/data-group="([^"]+)"/g)].map(([, group]) => group), single = new Set(alone.filter(group => alone.indexOf(group) === alone.lastIndexOf(group)));
    const heading = plain ? `<h2${attributes({ 'data-font': usual.font, 'data-size': usual.size, 'data-align': { center: 'center', ctr: 'center', right: 'right', r: 'right' }[head.text.paragraphs[0].align], 'data-color': ink(usual.colour, theme.heading ?? theme.text), ...layoutOf({ ...head.box, rot: 0 }, 2 * items.indexOf(head) + 2) })}>${escaped(name)}</h2>` : '<h2 hidden></h2>';
    if (slide.timing) note('animação'); if (slide.transition) note('transição');
    return `<section${attributes({ 'data-layout': plain ? 'title-only' : 'blank', 'data-skip': slide.hidden ? 'true' : null, id: id('slide'), 'data-theme-background': back && back !== theme.background ? back : null })}>${heading}${objects.join('').replace(/ data-group="([^"]+)"/g, (all, group) => (single.has(group) ? '' : all))}${slide.notes?.trim() ? `<aside data-role="speaker-note" hidden id="${id('nota')}">${slide.notes.trim().split('\n').map(line => `<p>${escaped(line)}</p>`).join('')}</aside>` : ''}</section>`;
  });
  for (const part of deck.broken ?? []) report.push({ slide: null, code: 'arquivo', detail: part });
  // What the library could not read or stopped at a limit: without this line, a slide or a picture would be missing in silence.
  for (const { kind, message } of deck.diagnostics?.list() ?? []) report.push({ slide: null, code: ['error', 'missing'].includes(kind) ? 'arquivo' : 'biblioteca', detail: message });
  if (Math.abs(deck.width / deck.height - WIDTH / HEIGHT) > .01) report.push({ slide: null, code: 'proporção', detail: `${round(deck.width / deck.height)}` });
  const main = attributes({ 'data-eevl-lecture-version': 1, lang: 'pt-BR', 'data-theme-base': 'eevl-light', 'data-theme-background': theme.background, 'data-theme-text': theme.text, 'data-theme-heading': theme.heading ?? theme.text });
  return { html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escaped(title)}</title></head><body><main${main}><h1>${escaped(title)}</h1>${slides.join('\n')}</main></body></html>`, report };
}
