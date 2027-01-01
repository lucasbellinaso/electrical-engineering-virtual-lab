// What each library finds in a file, in the same words, to be compared. A field that is missing was not in the model of the library.
// Slide: { hidden, background, notes, items }. Item: { kind, box: [x, y, w, h] in pixels, rot, flip, crop: [l, t, r, b], alt, paras, fill, line, arrow, cells, chart }.
// Paragraph: { level, align, runs: [{ text, bold, italic, underline, colour, size in points, base: -1 | 0 | 1, link, math }] }.
const hex = colour => (colour ? `#${['r', 'g', 'b'].map(key => Math.round(colour[key]).toString(16).padStart(2, '0')).join('')}` : undefined);
const hashed = colour => (typeof colour === 'string' ? `#${colour.replace('#', '').slice(0, 6).toLowerCase()}` : undefined);
const flat = (list, inside, dx = 0, dy = 0) => list.flatMap(item => (inside(item) ? flat(inside(item), inside, dx + (item.x ?? 0), dy + (item.y ?? 0)) : [{ ...item, x: (item.x ?? 0) + dx, y: (item.y ?? 0) + dy }]));

export const PROBES = {
  async pptx2html(library, bytes) {
    const deck = library.loadPresentation(new Uint8Array(bytes));
    const paras = text => text?.paragraphs.map(({ lvl, align, runs }) => ({ level: lvl, align, runs: runs.map(({ kind, text: own, style, link }) => ({
      text: kind === 'br' ? '\n' : own, bold: style?.bold, italic: style?.italic, underline: !!style?.underline && style.underline !== 'none', colour: hex(style?.fill?.color), size: style?.size, base: Math.sign(style?.baseline ?? 0), link: link?.href ?? link?.url ?? link?.target, math: kind === 'math' })) }));
    return deck.slides.map(({ hidden, background, notes, elements }) => ({ hidden, background: hex(background?.fill?.color), notes: notes ?? '', items: flat(elements, item => item.kind === 'group' && item.children).map(item => ({
      kind: item.kind === 'pic' ? 'image' : item.kind, box: [item.x, item.y, item.w, item.h], rot: item.rot, flip: item.flipH, alt: item.descr, crop: item.blip?.srcRect ? ['l', 't', 'r', 'b'].map(key => item.blip.srcRect[key]) : [0, 0, 0, 0],
      paras: paras(item.text), fill: hex(item.fill?.color), line: hex(item.line?.fill?.color), arrow: !!item.line?.tail,
      cells: item.table?.rows.flatMap(row => row.cells.map(cell => paras(cell.text)?.flatMap(({ runs }) => runs.map(({ text }) => text)).join('') ?? '')),
      chart: item.chart ? item.chart.series?.[0]?.val?.values ?? [] : undefined })) }));
  },
  async pptxjs(library, bytes) {
    const deck = new library.PresentationDocument(await library.loadPptx(bytes));
    return deck.slides().map(({ hidden }, index) => ({ hidden, notes: deck.getNotes(index), items: deck.getShapes(index).map(({ kind, bounds, rotation, paragraphs, fill }) => ({
      kind: kind === 'picture' ? 'image' : kind, box: bounds ? [bounds.x, bounds.y, bounds.width, bounds.height] : undefined, rot: rotation, fill: hashed(fill),
      paras: paragraphs?.map(({ level = 0, align, runs }) => ({ level, align, runs: runs.map(({ text, bold, italic, underline, color, size }) => ({ text, bold, italic, underline, colour: hashed(color), size })) })) })) }));
  },
  async 'ppt-parser'(library, bytes) {
    const { document: deck } = await library.pptxToJson(bytes, { mode: 'semantic' });
    return deck.slides.map(({ hidden, background, notes, elements }) => ({ hidden, background: hashed(typeof background === 'string' ? background : background?.color), notes: typeof notes === 'string' ? notes : notes?.text, items: flat(elements ?? [], item => item.type === 'group' && item.children).map(item => ({
      kind: { text: 'shape', connector: 'shape' }[item.type] ?? item.type, box: [item.x, item.y, item.width, item.height], rot: item.rotation ?? 0, flip: item.flipH, alt: item.descr, crop: ['l', 't', 'r', 'b'].map(key => item.crop?.[key] ?? 0),
      paras: item.paragraphs?.map(({ level = 0, align, runs = [] }) => ({ level, align, runs: runs.map(({ text, bold, italic, underline, color, fontSize, baseline = 0, href }) => ({ text, bold, italic, underline: !!underline, colour: hashed(color), size: fontSize, base: Math.sign(baseline), link: href })) })),
      fill: hashed(item.fill?.color ?? (typeof item.fill === 'string' ? item.fill : undefined)), line: hashed(item.line?.color), arrow: !!item.line?.endArrow, math: item.type === 'math', cells: item.rows?.flatMap(({ cells }) => cells.map(({ text }) => text)), chart: item.type === 'chart' ? item.series?.[0]?.values ?? item.data?.[0]?.values ?? [] : undefined })) }));
  },
  async 'pptx-renderer'(library, bytes) {
    // The formats stay as XML until the drawing: its model has the text, the place and the equations.
    const deck = library.buildPresentation(await library.parseZip(bytes, library.RECOMMENDED_ZIP_LIMITS)); library.materializeAllSlideNodes(deck);
    const plain = library.serializePresentation(deck);
    const read = (own, node) => ({ kind: node.nodeType === 'picture' ? 'image' : node.nodeType, x: node.position.x, y: node.position.y, box: [node.position.x, node.position.y, node.size.w, node.size.h], rot: node.rotation, flip: node.flipH, crop: own?.crop ? [own.crop.left, own.crop.top, own.crop.right, own.crop.bottom] : [0, 0, 0, 0],
      paras: node.textBody?.paragraphs.map(({ level, text }, index) => ({ level, runs: own?.textBody?.paragraphs[index]?.runs.map(run => ({ text: run.text, math: !!run.math })) ?? [{ text }] })), cells: node.rows?.flatMap(({ cells }) => cells.map(({ text }) => text)), chart: node.chartPath ? [] : undefined, children: node.children?.map(child => read(null, child)) });
    return plain.slides.map(({ hidden, nodes }, index) => ({ hidden: !!hidden, items: nodes.flatMap((node, place) => { const item = read(deck.slides[index].nodes[place], node); const open = one => one.children?.flatMap(open) ?? [one]; return open(item); }) }));
  },
  async 'pptx-to-html'(library, bytes) {
    // Only HTML comes out: what is a text or a picture is read back from it, without drawing anything.
    return (await library.pptxToHtml(bytes)).map(html => { const page = new DOMParser().parseFromString(html, 'text/html'); return { items: [{ kind: 'shape', paras: [{ runs: [{ text: page.body.textContent }] }] }, ...[...page.querySelectorAll('img')].map(() => ({ kind: 'image' }))] }; });
  },
  async 'pptx-viewer'(library, bytes) {
    const deck = await library.parsePPTX(await library.extractPPTX(bytes));
    return deck.slides.map(({ elements, notes, background }) => ({ notes, background: hashed(background?.color?.hex ?? background?.fill?.color?.hex), items: flat(elements.map(item => item), item => item.type === 'group' && item.children).map(item => ({
      kind: item.type === 'text' ? 'shape' : item.type, box: item.bounds ? [item.bounds.x, item.bounds.y, item.bounds.width, item.bounds.height] : undefined, rot: item.rotation ?? 0, alt: item.altText, crop: item.crop ? ['left', 'top', 'right', 'bottom'].map(key => item.crop[key] / 100) : [0, 0, 0, 0], fill: hashed(item.fill?.color?.hex), line: hashed(item.stroke?.color?.hex),
      paras: item.text?.paragraphs?.map(({ level, align, runs }) => ({ level, align, runs: runs.map(({ text, bold, italic, underline, color, fontSize, baseline = 0, link, hyperlink }) => ({ text, bold, italic, underline, colour: hashed(color?.hex), size: fontSize * .75, base: Math.sign(baseline), link: link ?? hyperlink })) })),
      cells: item.rows?.flatMap(({ cells }) => cells.map(cell => cell.text?.paragraphs?.flatMap(({ runs }) => runs.map(({ text }) => text)).join('') ?? '')), chart: item.type === 'chart' ? item.series?.[0]?.values ?? item.data?.series?.[0]?.values ?? [] : undefined })) }));
  },
};

const textOf = item => [...(item.paras ?? []).map(({ runs }) => runs.map(({ text }) => text ?? '').join('')), ...(item.cells ?? [])].join('\n');
export const slideText = ({ items }) => items.map(textOf).join('\n');

/** Each fact of the lessons of corpus.py that the model has right: { name: true | false }. */
export function facts(slides, { slides: expected, size: [width] }) {
  const [title, list, pictures, shapes, equations, mixed, hidden] = expected, runs = slide => slide.items.flatMap(({ paras = [] }) => paras.flatMap(para => para.runs.map(run => ({ ...run, align: para.align }))));
  const near = (a, b, most = 2) => Math.abs(a - b) <= most, unit = width / 720, inch = 96 * unit;
  const found = (slide, text) => slide.items.find(item => textOf(item).includes(text)), run = text => runs(slides[1]).find(item => item.text?.trim() === text);
  const images = slides[2].items.filter(({ kind }) => kind === 'image'), body = found(slides[1], 'Primeiro nível'), values = mixed.chart;
  const boxed = (text, [x, y, w, h]) => { const box = found(slides[3], text)?.box; return !!box && [x, y, w, h].every((value, index) => near(box[index], value * inch)); };
  const tests = {
    'texto com acentos': () => title.texts.every(text => slideText(slides[0]).includes(text)),
    'anotações': () => slides[0].notes?.trim() === title.notes,
    'posição herdada do layout': () => near(found(slides[1], 'Formatação').box[0], 48) && near(found(slides[1], 'Formatação').box[2], 864),
    'tamanho herdado do mestre': () => near(body.paras[0].runs[0].size, 32, .1) && near(body.paras[1].runs[0].size, 28, .1),
    'alinhamento herdado': () => ['center', 'ctr'].includes(found(slides[1], 'Formatação').paras[0].align),
    'níveis da lista': () => list.levels.every((level, index) => body.paras[index].level === level),
    'negrito, itálico, sublinhado': () => run('negrito').bold && run('itálico').italic && run('sublinhado').underline && !run('e')?.bold,
    'cor e tamanho próprios': () => run('vermelho 28').colour === list.colour && near(run('vermelho 28').size, 28, .1),
    'cor do tema': () => run('tema').colour === list.theme,
    'índice e expoente': () => { const twos = runs(slides[1]).filter(({ text }) => text === '2'); return twos.length === 2 && twos[0].base < 0 && twos[1].base > 0; },
    imagens: () => images.length === pictures.pictures && near(images[0].box[2], 384 * unit),
    'recorte da imagem': () => images.some(({ crop }) => crop?.every((value, index) => near(value, pictures.crop[index], .001))),
    'rotação e espelho': () => images.some(({ rot }) => near(rot, 30, .1)) && images.some(({ flip }) => flip),
    'descrição da imagem': () => images[0].alt === pictures.alt,
    'formas com texto': () => shapes.shapes.every(text => found(slides[3], text)),
    'preenchimento e contorno': () => found(slides[3], 'Entrada').fill === shapes.fill && found(slides[3], 'Entrada').line === shapes.line,
    'seta do conector': () => slides[3].items.some(({ arrow }) => arrow),
    'posição dentro de grupos': () => Object.entries(shapes.grouped).every(([text, box]) => boxed(text, box)),
    'equação com estrutura': () => runs(slides[4]).filter(({ math }) => math).length === equations.latex.length,
    'equação com estrutura, ao menos cinco de seis': () => runs(slides[4]).filter(({ math }) => math).length >= 5,
    'equação ao menos como texto ou figura': () => ['corte', 'raiz', 'integral', 'soma', 'matriz', 'vetor'].every(name => slideText(slides[4]).includes(name)),
    'células da tabela': () => mixed.cells.every(text => slides[5].items.some(({ cells }) => cells?.includes(text))),
    'valores do gráfico': () => slides[5].items.some(({ chart }) => values.every((value, index) => Number(chart?.[index]?.v ?? chart?.[index]?.value ?? chart?.[index]?.y ?? chart?.[index]) === value)),
    link: () => runs(slides[5]).some(item => String(item.link?.url ?? item.link).startsWith(mixed.link)),
    'slide oculto': () => slides[6].hidden === true && !slides[0].hidden,
    'fundo próprio': () => slides[6].background === hidden.background,
  };
  return Object.fromEntries(Object.entries(tests).map(([name, test]) => { try { return [name, !!test()]; } catch { return [name, false]; } }));
}
