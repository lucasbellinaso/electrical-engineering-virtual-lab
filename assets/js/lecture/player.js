/**
 * Presentation engine for a lesson in the native HTML format.
 *
 * Its source is embedded in the saved file, so it must not use anything outside its own body.
 * `views` maps object ids to embedded components:
 *   { mount(container, { scale }) -> { resize({ scale }), unmount() }, snapshot() -> Node }
 * A view exists only while its slide is on stage. Its session must live outside of it.
 * `drawShape` is drawLectureShape with its parts: (element, width, height).
 * `cropImage` is cropLectureImage, and `mountApp` opens an EEVL application, or a part of a simulation (sim.js), in its element. `drawTable` is drawLectureTable: (table).
 * `reading` is lectureReading (reading.js), for the mode with the lesson as continuous text.
 * `questions` is lectureQuestionsSource, for the lesson that asks something: (document, lang, { id }) => { prepare, mount, button }.
 * `narrate` is lectureNarration (narration.js), for the lesson with narration.
 * snapshot() returns static content and must not start any computation.
 */
export function lecturePlayer(document, views = {}, drawShape = null, cropImage = null, mountApp = null, drawTable = null, reading = null, paintCode = null, questions = null, narrate = null) {
  const WIDTH = 960;
  const HEIGHT = 540;
  const NARROW = 640;
  const TEXTS = {
    pt: ['Slide anterior', 'Próximo slide', 'Ir para o slide', 'Tela cheia', 'Sair da tela cheia', 'Navegação da aula', 'Slide', 'de', 'Leitura', 'Slides', 'Ler a aula em texto corrido', 'Voltar aos slides', 'Nenhum slide disponível',
      'Mais opções', 'PDF dos slides', 'PDF da leitura', 'Na janela de impressão, escolha “Salvar como PDF”.', 'A impressão não abriu aqui. Abra o arquivo da aula direto no navegador e tente de novo.',
      'Preparando os simuladores para o PDF…', 'Cancelar', 'Sem imagem no PDF, só com o link:'],
    en: ['Previous slide', 'Next slide', 'Go to slide', 'Full screen', 'Exit full screen', 'Lesson navigation', 'Slide', 'of', 'Reading', 'Slides', 'Read the lesson as continuous text', 'Back to the slides', 'No slide available',
      'More options', 'PDF of the slides', 'PDF of the reading', 'In the print window, choose “Save as PDF”.', 'Printing did not open here. Open the file of the lesson directly in the browser and try again.',
      'Preparing the simulators for the PDF…', 'Cancel', 'Without a picture in the PDF, only the link:'],
    es: ['Diapositiva anterior', 'Diapositiva siguiente', 'Ir a la diapositiva', 'Pantalla completa', 'Salir de pantalla completa', 'Navegación de la lección', 'Diapositiva', 'de', 'Lectura', 'Diapositivas', 'Leer la clase como texto continuo', 'Volver a las diapositivas', 'Ninguna diapositiva disponible',
      'Más opciones', 'PDF de las diapositivas', 'PDF de la lectura', 'En la ventana de impresión, elija “Guardar como PDF”.', 'La impresión no se abrió aquí. Abra el archivo de la clase directamente en el navegador e inténtelo de nuevo.',
      'Preparando los simuladores para el PDF…', 'Cancelar', 'Sin imagen en el PDF, solo con el enlace:'],
  };
  const window = document.defaultView;
  const root = document.documentElement;
  const main = document.querySelector('main[data-eevl-lecture-version]');
  let all = Array.from(main?.children ?? []).filter(element => element.localName === 'section');
  if (!all.length) return null;
  // A hidden slide is only of the editor: who opens the lesson never sees it.
  let slides = all.filter(section => !section.hasAttribute('data-skip'));
  if (!slides.length) {
    // All of them hidden: an empty slide says so, and none of them is shown.
    for (const section of all) section.remove();
    const empty = document.createElement('section');
    empty.id = 'no-slide';
    const title = document.createElement('h2');
    title.textContent = (TEXTS[main.lang.split('-')[0]] ?? TEXTS.en)[12];
    empty.append(title);
    main.append(empty);
    all = slides = [empty];
  }
  // Slides and sections keep their numbers, which the references of the text have.
  const numbers = new Map(all.map((section, index) => [section, index + 1]));
  let count = 0;
  let waiting = null;
  for (const section of all) {
    if (section.dataset.section) {
      section.dataset.sectionNumber = String(++count);
      waiting = section;
    }
    if (!slides.includes(section)) {
      section.remove();
      continue;
    }
    // A section that starts at a hidden slide starts at the next one.
    if (waiting && waiting !== section && !section.dataset.section) {
      for (const name of ['section', 'sectionTitle', 'sectionNumber']) section.dataset[name] = waiting.dataset[name];
    }
    waiting = null;
  }
  /** Where the slide of this place in the file is shown, or the next one when it is hidden. */
  const placeOf = number => {
    const at = slides.findIndex(section => numbers.get(section) >= number);
    return at === -1 ? slides.length - 1 : at;
  };
  // The questions are read as they are in the file, before the drawings and the colors.
  // Who wants the grade of the lesson listens to this. The lesson itself does not show it. See docs/EEVL-LECTURE-SCORE.md.
  const tellResult = result => { if (result) main.dispatchEvent(new document.defaultView.CustomEvent('eevl-lecture-result', { detail: result })); };
  const quiz = questions?.(document, main.lang, { id: main.dataset.lessonId ?? null, graded: tellResult });
  const asked = quiz ? Array.from(main.querySelectorAll('[data-role="question"]'), quiz.prepare) : [];
  for (const element of main.querySelectorAll('pre[data-language]')) paintCode?.(element);
  const [previousText, nextText, goText, fullText, exitText, barText, slideText, ofText, readText, slidesText, readTitle, slidesTitle, , moreText, slidesPdf, readingPdf, paperText, noPaperText, stillText, cancelText, plainText] = TEXTS[main.lang.split('-')[0]] ?? TEXTS.en;

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  // Stage: the original elements are moved, not copied. The document order does not change.
  const layoutOf = element => {
    const [x, y, width, height, layer] = ['x', 'y', 'width', 'height', 'layer'].map(key =>
      element.hasAttribute(`data-layout-${key}`) ? Number(element.getAttribute(`data-layout-${key}`)) : NaN);
    const rotation = Number(element.getAttribute('data-layout-rotation')) || 0;
    return Number.isFinite(x + y + width + height + layer) ? { x, y, width, height, layer, rotation } : null;
  };
  const wrap = content => {
    const object = make('div', 'stage-object');
    const body = make('div', 'object-content');
    body.append(content);
    object.append(body);
    return object;
  };
  // The background image is in the file once. A slide with its own base theme does not take the one of the lesson.
  function backgroundOf(section) {
    const owner = section.hasAttribute('data-theme-image') || section.hasAttribute('data-theme-base') ? section : main;
    const image = document.getElementById(owner.getAttribute('data-theme-image') ?? '');
    return image?.matches('main > img[data-role="background"]') ? image.getAttribute('src') : null;
  }
  // Object coordinates start at the padding of the sheet when the slide has a layout, and below the title when it has not.
  const ORIGIN = { x: 43, y: 38 };
  function placeTitle(title, blocks) {
    const layout = layoutOf(title);
    if (!layout) return null;
    title.dataset.positioned = '';
    for (const [name, value] of [['left', ORIGIN.x + layout.x], ['top', ORIGIN.y + layout.y], ['width', layout.width], ['height', layout.height]]) {
      title.style.setProperty(name, `${value}px`);
    }
    title.style.setProperty('z-index', String(layout.layer));
    if (layout.rotation) title.style.setProperty('rotate', `${layout.rotation}deg`);
    // The natural space of the title stays in the flow, as with the objects.
    const ghost = make('div', 'title-ghost', title.textContent || '\u200b');
    ghost.setAttribute('aria-hidden', 'true');
    for (const name of ['data-font', 'data-size', 'data-color']) if (title.hasAttribute(name)) ghost.setAttribute(name, title.getAttribute(name));
    blocks.append(ghost);
    return layout;
  }
  const extent = ({ y, width, height, rotation }) => {
    const turn = rotation * Math.PI / 180;
    return y + (turn ? (height + Math.abs(width * Math.sin(turn)) + Math.abs(height * Math.cos(turn))) / 2 : height);
  };
  function prepare(section, index) {
    const [title, ...objects] = section.children;
    const frame = make('div', 'sheet-frame');
    const sheet = make('div', 'sheet');
    const blocks = make('div', 'blocks');
    title.classList.add('sheet-title');
    title.tabIndex = -1;
    const placed = placeTitle(title, blocks);
    // An empty title has no box on the slide.
    // With everything placed, nobody needs the natural space of the objects.
    const flow = !section.dataset.layout || objects.some(element => element.localName !== 'aside' && !element.hidden && element.dataset.show !== 'reading' && !layoutOf(element));
    let bottom = placed && !title.hidden ? extent(placed) : 0;
    let fixed = !!placed?.rotation;
    if (section.dataset.layout) sheet.dataset.layout = section.dataset.layout;
    const { numberSlides, numberCover } = main.dataset;
    if (numberSlides && !(numberCover && section.dataset.layout === 'cover')) sheet.dataset.slideNumber = numberSlides === 'n' ? String(numbers.get(section)) : `${numbers.get(section)}/${all.length}`;
    const items = [];
    for (const element of objects) {
      // Teacher notes and empty areas of the layout stay hidden, outside the stage.
      if (element.localName === 'aside' || element.hidden) continue;
      const slot = make('div', 'object-slot');
      const layout = layoutOf(element);
      // A shape is drawn over the slide and takes no space in the flow.
      const free = element.hasAttribute('data-shape');
      const ghost = layout && !free && flow ? element.cloneNode(true) : null;
      const object = wrap(element);
      const { show: mode } = element.dataset;
      if (mode === 'reading') {
        slot.dataset.show = mode;
        slot.style.setProperty('--order', objects.slice(0, objects.indexOf(element)).some(other => other.localName !== 'aside' && other.dataset.show !== mode) ? '9999' : '-1');
        slot.append(object);
        blocks.append(slot);
        continue;
      }
      if (Object.hasOwn(views, element.id)) object.dataset.lectureView = element.id;
      if (layout) {
        // An invisible copy keeps the natural space of a positioned object in the flow.
        if (ghost) {
          for (const node of [ghost, ...ghost.querySelectorAll('[id]')]) node.removeAttribute('id');
          // An application already running (kept by a host that wrote the lesson again) is copied as before it opened.
          for (const node of ghost.querySelectorAll('.app-frame, .app-status')) node.remove();
          for (const node of [ghost, ...ghost.querySelectorAll('[data-app-state]')]) node.removeAttribute('data-app-state');
          const space = wrap(ghost);
          space.classList.add('object-ghost');
          space.setAttribute('aria-hidden', 'true');
          slot.append(space);
        }
        object.dataset.positioned = '';
        for (const [name, value] of [['left', layout.x], ['top', layout.y], ['width', layout.width], ['height', layout.height]]) {
          object.style.setProperty(name, `${value}px`);
        }
        object.style.setProperty('z-index', String(layout.layer));
        object.style.setProperty('--width', `${layout.width}px`);
        if (layout.rotation) {
          object.style.setProperty('rotate', `${layout.rotation}deg`);
          fixed = true;
        }
        bottom = Math.max(bottom, extent(layout));
      }
      if (mode) (free ? object : slot).dataset.show = mode;
      items.push({ node: free ? object : slot, object, element, layout, free });
      if (free) {
        object.dataset.free = '';
        fixed = true;
        if (element.hasAttribute('aria-label') && !element.textContent.trim()) element.setAttribute('role', 'img');
        if (layout) drawShape?.(element, layout.width, layout.height);
        blocks.append(object);
        continue;
      }
      slot.append(object);
      blocks.append(slot);
    }
    blocks.style.setProperty('min-height', `${bottom}px`);
    const background = backgroundOf(section);
    if (background) sheet.style.setProperty('background-image', `url(${JSON.stringify(background)})`);
    sheet.append(title, blocks);
    frame.append(sheet);
    section.prepend(frame);
    const name = title.textContent.trim() || `${slideText} ${index + 1}`;
    // A slide without a title still takes the focus, with its number as the name.
    if (title.hidden) {
      sheet.tabIndex = -1;
      sheet.setAttribute('role', 'group');
      sheet.setAttribute('aria-label', name);
    }
    return { section, title, name, start: title.hidden ? sheet : title, frame, sheet, blocks, items, lists: [], drawings: [], groups: null, fixed };
  }

  /** The box that an object covers, in the units of the slide. A text box is usually larger than its text. */
  function covered({ object, element, free, layout }, origin) {
    const box = object.getBoundingClientRect();
    if (!box.width) return { x: 0, y: 0, width: 0, height: 0, ...layout };
    const parts = [];
    if (!free && !layout?.rotation && element.matches('[data-role="text"], blockquote, figure')) {
      for (const part of element.querySelectorAll('svg, img')) parts.push(part.getBoundingClientRect());
      const range = document.createRange();
      for (const walker = document.createTreeWalker(element, 4); walker.nextNode();) {
        range.selectNodeContents(walker.currentNode);
        parts.push(...range.getClientRects());
      }
    }
    const seen = parts.filter(({ width, height }) => width && height);
    // The markers of a list are on the left of its text. What overflows scrolls inside of the box.
    const limit = (side, pick, clamp) => seen.length && !(side === 'left' && element.querySelector('li')) ? clamp(box[side], pick(...seen.map(part => part[side]))) : box[side];
    const [left, top] = [limit('left', Math.min, Math.max), limit('top', Math.min, Math.max)];
    return {
      x: left - origin.left, y: top - origin.top,
      width: Math.max(1, limit('right', Math.max, Math.min) - left), height: Math.max(1, limit('bottom', Math.max, Math.min) - top),
    };
  }
  /** Gives a parent these children, in this order. One with an open application stays where it is: if it moved, its page would start again. */
  function fill(parent, children) {
    let next = null;
    for (const child of children.slice().reverse()) {
      if (child.parentNode !== parent || (child.nextSibling !== next && !child.querySelector('[data-app-state]'))) parent.insertBefore(child, next);
      next = child;
    }
  }
  /**
   * Puts the objects of each list in a holder. An application always has one, also alone, before it opens: the rest of its drawing comes
   * to it. Returns false, without a change, when an open application would have to leave its holder.
   */
  function hold(stage, lists, whole) {
    const { blocks, items } = stage;
    const alone = items.flatMap(({ element }, index) => element.matches('[data-app], [data-sim]') && !lists.some(list => list.includes(index)) ? [[index]] : []);
    const all = [...lists, ...alone];
    const own = all.map(list => [...new Set(list.map(index => items[index]).filter(({ element }) => element.hasAttribute('data-app-state')).map(({ node }) => node.closest('.holder')))]);
    if (own.some(({ length }) => length > 1) || new Set(own.flat()).size < own.flat().length) return false;
    stage.children ??= [...blocks.childNodes];
    const ghosts = whole ? stage.children.filter(child => child.matches('.title-ghost')) : [];
    const places = new Map();
    const holders = all.map((list, at) => {
      const holder = own[at][0] ?? make('div', 'holder');
      if (!own[at].length) holder.append(make('div', 'drawing-plane'));
      const children = [...(at < lists.length ? ghosts : []), ...list.map(index => items[index].node)];
      holder.classList.toggle('drawing', at < lists.length);
      fill(holder.firstElementChild, children);
      for (const child of children) places.set(child, holder);
      return holder;
    });
    fill(blocks, [...new Set(stage.children.map(child => places.get(child) ?? child))]);
    for (const holder of blocks.querySelectorAll(':scope > .holder')) if (!holders.includes(holder)) holder.remove();
    stage.drawings = holders.slice(0, lists.length).map(drawing => ({ drawing, plane: drawing.firstElementChild }));
    return true;
  }
  /** Order of the objects in the reading, and the ones that stay together as a drawing. On the slides these groups change nothing. */
  function arrange(stage, boxes) {
    const { items } = stage;
    const places = items.map(({ layout }) => layout);
    const order = [];
    reading.order(places).forEach((index, at) => { order[index] = at; });
    items.forEach(({ node }, index) => node.style.setProperty('--order', String(order[index])));
    const facts = items.map(({ element, layout, free }, index) => ({
      ...boxes[index], shape: free, turned: !!layout?.rotation, picture: element.matches('img, figure, [data-app], [data-sim]'), hidden: element.dataset.show === 'slides', group: element.dataset.group,
    }));
    // With an object in the flow, the place of each one depends on all the others.
    const whole = !places.every(Boolean);
    const lists = !whole ? reading.drawings(facts) : facts.some(({ shape, turned, hidden }) => !hidden && (shape || turned)) ? [items.map((_, index) => index)] : [];
    const groups = JSON.stringify(lists);
    if (groups !== stage.groups && hold(stage, lists, whole)) Object.assign(stage, { groups, lists });
    stage.lists.forEach((list, at) => {
      stage.drawings[at].drawing.style.setProperty('--order', String(Math.min(...list.map(index => order[index]))));
      const shown = facts.filter((fact, index) => !fact.hidden && list.includes(index));
      const [left, top] = ['x', 'y'].map(axis => Math.min(...shown.map(fact => fact[axis])) - 8);
      const [right, bottom] = [['x', 'width'], ['y', 'height']].map(([axis, size]) => Math.max(...shown.map(fact => fact[axis] + fact[size])) + 8);
      Object.assign(stage.drawings[at], { x: left, y: top, width: right - left, height: bottom - top });
    });
  }
  /** Measures these slides as they are presented, whatever is on the screen now, and groups their objects again. */
  function regroup(some) {
    const modes = ['data-lecture-reading', 'data-lecture-flow'].filter(name => root.hasAttribute(name));
    const scrolled = [main, ...some.map(({ section }) => section)].map(element => [element, element.scrollTop]);
    const states = some.map(({ section, sheet }) => ({ section, sheet, hidden: section.hidden, transform: sheet.style.getPropertyValue('transform') }));
    for (const name of modes) root.removeAttribute(name);
    for (const { section, sheet } of states) {
      section.hidden = false;
      sheet.style.removeProperty('transform');
    }
    const boxes = some.map(({ blocks, items }) => { const origin = blocks.getBoundingClientRect(); return items.map(item => covered(item, origin)); });
    for (const name of modes) root.setAttribute(name, '');
    for (const { section, sheet, hidden, transform } of states) {
      section.hidden = hidden;
      if (transform) sheet.style.setProperty('transform', transform);
    }
    some.forEach((stage, index) => arrange(stage, boxes[index]));
    for (const [element, top] of scrolled) element.scrollTop = top;
  }
  /** What the reading does with the title and the background of each slide. */
  function outline() {
    // A cover already has the title of the lesson.
    const cover = slides[0].dataset.layout === 'cover' && !stages[0].title.hidden;
    if (cover) main.dataset.cover = '';
    let last = cover ? '' : main.querySelector('h1').textContent.trim();
    for (const { section, title, frame, sheet } of stages) {
      if (section.dataset.section) {
        const start = make('p', 'reading-section', `${section.dataset.sectionNumber} · ${section.dataset.sectionTitle}`);
        start.setAttribute('role', 'heading');
        start.setAttribute('aria-level', '2');
        frame.before(start);
      }
      const text = title.hidden ? '' : title.textContent.trim();
      // The same subject goes on in the next slide.
      if (!text || text === last) section.dataset.continues = '';
      last = text || last;
      if (!sheet.style.backgroundImage) continue;
      // The image behind the slide is left out, unless the text can only be read over it.
      const { color, backgroundColor } = window.getComputedStyle(sheet);
      const [light, dark] = [color, backgroundColor].map(value => value.match(/[\d.]+/g).slice(0, 3).map(part => (part / 255) ** 2.2))
        .map(([r, g, b]) => .2126 * r + .7152 * g + .0722 * b + .05).sort((a, b) => b - a);
      if (light / dark < 3) section.dataset.backdrop = '';
    }
  }
  // Equations drawn by the editor. Without a drawing, for example after an external edit, the LaTeX stays visible.
  const drawings = new Map(Array.from(document.querySelector('template[data-eevl-lecture-math]')?.content.children ?? [],
    drawing => [`${drawing.dataset.math} ${drawing.getAttribute('aria-label')}`, drawing]));
  for (const element of main.querySelectorAll('code[data-math]')) {
    const drawing = drawings.get(`${element.dataset.math} ${element.textContent}`)?.cloneNode(true);
    if (!drawing) continue;
    drawing.style.setProperty('vertical-align', `-${drawing.dataset.depth}`);
    element.replaceChildren(drawing);
    element.dataset.drawn = '';
  }
  // A reference opened during the presentation must not replace it.
  for (const link of main.querySelectorAll('a[href^="http"]')) {
    link.target = '_blank';
    link.rel = 'noopener';
  }
  const stages = slides.map(prepare);
  for (const image of main.querySelectorAll('img[data-crop]')) cropImage?.(image);
  for (const table of main.querySelectorAll('table')) drawTable?.(table);
  if (quiz) { asked.forEach(question => quiz.mount(question)); tellResult(quiz.result()); }
  if (reading) {
    regroup(stages);
    outline();
  }

  const bar = make('nav', 'lecture-bar');
  bar.setAttribute('aria-label', barText);
  const button = (text, icon) => {
    const element = make('button', '', icon);
    element.type = 'button';
    element.title = text;
    element.setAttribute('aria-label', text);
    return element;
  };
  const previous = button(previousText, '←');
  const next = button(nextText, '→');
  const full = button(fullText, '⛶');
  previous.dataset.previous = '';
  next.dataset.next = '';
  full.dataset.fullscreen = '';
  const mode = button(readTitle, readText);
  mode.dataset.mode = '';
  mode.hidden = !reading;
  const choice = make('select');
  choice.setAttribute('aria-label', goText);
  let group = choice;
  stages.forEach(({ name, section }, index) => {
    if (section.dataset.section) {
      group = make('optgroup');
      group.label = `${section.dataset.sectionNumber} · ${section.dataset.sectionTitle}`;
      choice.append(group);
    }
    group.append(new window.Option(`${numbers.get(section)}. ${name}`, String(index)));
  });
  const name = make('span', 'lecture-name', main.querySelector('h1').textContent);
  name.setAttribute('aria-hidden', 'true');
  const position = make('span', 'lecture-position');
  position.setAttribute('aria-hidden', 'true');
  const announcement = make('span', 'lecture-announcement');
  announcement.setAttribute('role', 'status');
  // The next slide comes without the focus: a screen reader would talk over the narration.
  const speech = narrate?.(document, main.lang, slides, {
    advance: index => { if (!isReading && index === active) show(index + 1, { focus: false }); },
    complete(index, count, paced) {
      if (isReading) return;
      const { shown, steps } = stages[index];
      appear(index, count ?? steps.length);
      if (paced && stages[index].shown > shown) steps[stages[index].shown - 1].scrollIntoView({ block: 'nearest' });
    },
  });
  // What is used now and then. The full screen is also here where the bar has no room for it.
  const more = button(moreText, '⋯');
  const menu = make('div', 'lecture-menu');
  const [slidesPaper, readingPaper, wide] = [slidesPdf, readingPdf, fullText].map(text => {
    const item = make('button', '', text);
    item.type = 'button';
    return item;
  });
  const paperNote = make('p', '', paperText);
  paperNote.setAttribute('role', 'alert');
  wide.dataset.wide = '';
  menu.append(slidesPaper, ...(reading ? [readingPaper] : []), paperNote, wide);
  menu.hidden = true;
  more.dataset.more = '';
  more.setAttribute('aria-expanded', 'false');
  bar.append(name, ...(speech ? [speech.button] : []), previous, choice, position, next, ...(quiz ? [quiz.button] : []), mode, more, menu, full, announcement);
  main.after(...(speech ? [speech.strip] : []), bar);

  let active = -1;
  let scale = 1;
  let isReading = false;
  const mounted = new Map();
  // What appears one click at a time, slide by slide, in the order of the file.
  for (const stage of stages) {
    stage.shown = 0;
    // The same rule as lectureSteps (reading.js), which the times of the narration follow.
    stage.steps = stage.items.map(({ element }) => element).filter(element => element.hasAttribute('data-appear')).flatMap(element => {
      // A line without anything is no step. A list inside an item comes with it.
      const parts = element.dataset.appear !== 'items' ? []
        : Array.from(element.querySelectorAll(':scope > :is(p, h3, h4, h5), :scope > :is(ul, ol) > li')).filter(part => part.textContent.trim() || part.firstElementChild);
      // What has no lines comes whole.
      return parts.length ? parts : [element.closest('.stage-object')];
    });
  }
  const container = id => document.getElementById(id);
  const viewsOf = index => Object.keys(views).filter(id => slides[index].contains(container(id)));

  /** A table has the height of its rows, which is only known on the page: the slide grows with it. */
  function makeRoom({ sheet }) {
    const blocks = sheet.querySelector('.blocks');
    const ends = [...blocks.querySelectorAll('.stage-object[data-positioned] > .object-content > table')].map(({ parentNode: { parentNode: object } }) =>
      extent({ y: object.offsetTop, width: object.offsetWidth, height: object.offsetHeight, rotation: parseFloat(object.style.rotate) || 0 }));
    const bottom = Math.max(0, ...ends);
    if (bottom > parseFloat(blocks.style.minHeight)) blocks.style.setProperty('min-height', `${bottom}px`);
  }

  /** Drawings of the reading, in a column of this width. */
  function fitDrawings(room = null) {
    for (const { blocks, drawings } of stages) for (const { drawing, plane, x, y, width, height } of drawings) {
      const value = Math.min(1, (room ?? blocks.clientWidth) / width);
      drawing.style.setProperty('width', `${width * value}px`);
      drawing.style.setProperty('height', `${height * value}px`);
      plane.style.setProperty('transform', `scale(${value}) translate(${-x}px, ${-y}px)`);
    }
  }

  function fit() {
    if (isReading) { fitDrawings(); return; }
    const { section, frame, sheet, fixed } = stages[active];
    // Shapes point at places of the slide, and a rotated object needs its box: on a narrow screen it keeps its layout, and can be zoomed.
    const flow = window.innerWidth < NARROW && !fixed;
    root.toggleAttribute('data-lecture-flow', flow);
    if (!flow) makeRoom(stages[active]);
    const place = value => {
      sheet.style.setProperty('transform', `scale(${value})`);
      frame.style.setProperty('width', `${WIDTH * value}px`);
      frame.style.setProperty('height', `${sheet.offsetHeight * value}px`);
    };
    let value = 1;
    if (flow) {
      sheet.style.removeProperty('transform');
      frame.style.removeProperty('width');
      frame.style.removeProperty('height');
    } else {
      value = Math.min(section.offsetWidth / WIDTH, section.offsetHeight / HEIGHT) || 1;
      // A slightly tall slide shrinks, down to 80%, instead of scrolling.
      const whole = section.offsetHeight / sheet.offsetHeight;
      if (whole < value && whole >= value * .8) value = whole;
      place(value);
      // A tall slide scrolls. Leave room for a scrollbar that takes space.
      if (section.clientWidth < WIDTH * value) place(value = section.clientWidth / WIDTH);
    }
    if (value === scale) return;
    scale = value;
    for (const view of mounted.values()) view.resize?.({ scale });
  }

  function leave() {
    for (const [id, view] of mounted) {
      view.unmount();
      container(id).replaceChildren(views[id].snapshot());
    }
    mounted.clear();
  }

  function setHash(id) {
    // Some hosts, such as sandboxed frames, do not allow history changes.
    try { window.history.replaceState(null, '', `#${id}`); } catch { /* The address is optional. */ }
  }

  /** Shows the first `count` steps of a slide, and keeps the others waiting. */
  function appear(index, count) {
    const stage = stages[index];
    stage.shown = Math.max(0, Math.min(count, stage.steps.length));
    stage.steps.forEach((element, at) => element.toggleAttribute('data-lecture-waiting', at >= stage.shown));
    if (index !== active) return;
    previous.setAttribute('aria-disabled', String(index === 0 && !stage.shown));
    next.setAttribute('aria-disabled', String(index === stages.length - 1 && stage.shown === stage.steps.length));
  }
  /** How many things of the slide are shown after one more step, or null when the step is to another slide. Things of the same time in the narration go together. */
  function nearStep(way) {
    const { shown, steps } = stages[active], paced = speech?.near(way, shown, steps.length);
    if (paced !== undefined) return paced;
    return (way > 0 ? shown < steps.length : shown > 0) ? shown + way : null;
  }
  /**
   * One click forward or back: the next step of the slide, or else the next slide. Going back, a slide comes complete.
   * `options` go to `show` when the slide changes: a frame shown nowhere moves with `{ focus: false, hash: false }`.
   */
  function step(way, options = {}) {
    const stage = stages[active], count = isReading ? null : nearStep(way);
    if (count !== null) {
      appear(active, count);
      if (way > 0) stage.steps[stage.shown - 1].scrollIntoView({ block: 'nearest' });
      speech?.step(stage.shown, stage.steps.length);
      return;
    }
    const index = Math.max(0, Math.min(stages.length - 1, active + way));
    // Nothing further in this direction: showing the slide again would take back what has appeared.
    if (index !== active) show(index, { ...options, complete: way < 0 });
  }

  function mark(index) {
    active = index;
    choice.value = String(index);
    previous.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === stages.length - 1));
    position.textContent = `${numbers.get(slides[index])} / ${all.length}`;
    // For who follows the student from outside: scorm.js.
    main.dispatchEvent(new window.CustomEvent('eevl-lecture-slide', { detail: { id: slides[index].id, index, count: slides.length } }));
  }
  /** Element that takes the focus for a slide: the reading hides a title that is repeated. */
  function startOf({ start, sheet }) {
    if (start.getClientRects().length) return start;
    sheet.tabIndex = -1;
    return sheet;
  }

  // In the reading, the present slide is the one at the top of the window. One that was chosen stays until the text is scrolled:
  // near the end it may not reach the top, and a picture that arrives moves what is below it.
  let chosen = null;
  let touched = false;
  const pending = new Set();
  const isChosen = () => chosen !== null && (Math.abs(main.scrollTop - chosen) < 1 || (pending.size > 0 && !touched));
  function track() {
    if (!isReading || isChosen()) return;
    chosen = null;
    const line = main.getBoundingClientRect().top + 48;
    const last = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 2;
    const index = last ? slides.length - 1 : Math.max(0, slides.filter(slide => slide.getBoundingClientRect().top <= line).length - 1);
    if (index === active) return;
    mark(index);
    setHash(slides[index].id);
  }
  function scrollTo(index, focus) {
    mark(index);
    // The first slide starts at the title of the lesson.
    if (index) slides[index].scrollIntoView({ block: 'start' });
    else main.scrollTop = 0;
    chosen = main.scrollTop;
    touched = false;
    if (focus && !bar.contains(document.activeElement)) startOf(stages[index]).focus({ preventScroll: true });
  }

  const appsOf = parent => parent.querySelectorAll(':not(.object-ghost) > .object-content > :is([data-app], [data-sim])');
  const nearby = mountApp && window.IntersectionObserver ? new window.IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) if (isIntersecting && isReading) mountApp(target);
  }, { root: main, rootMargin: '200px' }) : null;

  /** Changes between the slides and the reading, at the same slide. */
  function setReading(value) {
    if (!reading || value === isReading) return;
    const index = Math.max(0, active);
    leave();
    isReading = value;
    root.toggleAttribute('data-lecture-reading', isReading);
    root.removeAttribute('data-lecture-flow');
    mode.textContent = isReading ? slidesText : readText;
    mode.title = isReading ? slidesTitle : readTitle;
    mode.setAttribute('aria-label', mode.title);
    speech?.leave(isReading);
    if (isReading) {
      for (const slide of slides) slide.hidden = false;
      main.tabIndex = -1;
      fitDrawings();
      scrollTo(index, false);
      for (const element of appsOf(main)) {
        if (nearby) nearby.observe(element);
        else mountApp?.(element);
      }
      // The keys that scroll need the focus in the text.
      if (!bar.contains(document.activeElement)) main.focus({ preventScroll: true });
      return;
    }
    nearby?.disconnect();
    main.removeAttribute('tabindex');
    main.scrollTop = 0;
    [active, scale] = [-1, 0];
    show(index);
  }

  function show(index, { focus = true, hash = true, complete = false } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= stages.length) return;
    if (isReading) {
      scrollTo(index, focus);
      if (hash) setHash(slides[index].id);
      return;
    }
    if (index === active) return;
    const inBar = bar.contains(document.activeElement);
    if (active >= 0) leave();
    mark(index);
    slides.forEach((slide, at) => { slide.hidden = at !== index; });
    slides[index].scrollTop = 0;
    // A slide starts with nothing of what waits for a click.
    appear(index, complete ? stages[index].steps.length : 0);
    fit();
    for (const id of viewsOf(index)) {
      container(id).replaceChildren();
      mounted.set(id, views[id].mount(container(id), { scale }));
    }
    // An application opens on the first visit and stays, so that it keeps what was done in it.
    for (const element of appsOf(slides[index])) mountApp?.(element);
    if (hash) setHash(slides[index].id);
    // The focused title is read out. When the focus stays in the bar, the status is.
    announcement.textContent = focus && inBar ? `${slideText} ${index + 1} ${ofText} ${stages.length}: ${stages[index].name}` : '';
    if (focus && !inBar) stages[index].start.focus({ preventScroll: true });
    speech?.visit(index);
  }

  /** Goes to a slide or to something in it. What the present mode does not have is replaced by its slide. */
  function go(id, focus = true) {
    const target = id && document.getElementById(id);
    const index = slides.findIndex(slide => slide.contains(target || null));
    if (index === -1) return;
    show(index, { focus: false, hash: false });
    // A link to something in the slide shows it, also when it waits for a click.
    if (target !== slides[index]) appear(index, stages[index].steps.length);
    if (!focus) return;
    const destination = target !== slides[index] && target.getClientRects().length ? target : startOf(stages[index]);
    if (!destination.hasAttribute('tabindex')) destination.tabIndex = -1;
    destination.focus({ preventScroll: isReading && destination !== target });
  }
  function follow(focus = true, { hash } = window.location) {
    let id;
    try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
    go(id, focus);
  }

  const LOCAL = 'input, select, textarea, [contenteditable], [tabindex="0"], [data-lecture-view], .lecture-menu';
  // Black or white screen, as in the presentation programs. Any key or click brings the slide back.
  let blank = null;
  function uncover() {
    blank.remove();
    blank = null;
  }
  function cover(color) {
    blank = make('div', 'lecture-blank');
    for (const [name, value] of [['position', 'fixed'], ['inset', '0'], ['z-index', '2147483647'], ['background', color]]) blank.style.setProperty(name, value);
    blank.addEventListener('click', uncover);
    // Only what is inside the element in full screen is shown.
    (document.fullscreenElement ?? document.body).append(blank);
  }
  // A slide number followed by Enter.
  let typed = '';
  let typedAt = 0;

  function onKey(event) {
    if (blank) {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      uncover();
      return;
    }
    // The reading scrolls as any page.
    if (isReading || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.(LOCAL)) return;
    const { key } = event;
    const letter = key.toLowerCase();
    if (/^[0-9]$/.test(key)) {
      typed = event.timeStamp - typedAt < 2000 ? typed + key : key;
      typedAt = event.timeStamp;
      return;
    }
    const number = event.timeStamp - typedAt < 2000 ? typed : '';
    typed = '';
    if (letter === 'b' || letter === 'w' || key === '.' || key === ',') {
      event.preventDefault();
      cover(letter === 'w' || key === ',' ? '#fff' : '#000');
      return;
    }
    if (event.shiftKey && key !== ' ') return;
    // Space and Enter press the control with the focus, unless a slide number was typed before.
    if ((key === ' ' || (key === 'Enter' && !number)) && event.target.closest?.('button, a, summary')) return;
    if (key === 'Enter' && number) {
      event.preventDefault();
      show(placeOf(Number(number)));
      return;
    }
    const page = key === 'PageDown' || key === 'ArrowDown' || key === 'Enter' || letter === 'n' || (key === ' ' && !event.shiftKey) ? 1
      : key === 'PageUp' || key === 'ArrowUp' || key === 'Backspace' || letter === 'p' || key === ' ' ? -1 : 0;
    const section = slides[active];
    const way = page || (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0);
    let index;
    if (way && nearStep(way) !== null) {
      event.preventDefault();
      step(way);
      return;
    }
    if (page) {
      // Presentation remotes send these keys. Read a tall slide to its end before changing it.
      const room = page > 0 ? section.scrollHeight - section.clientHeight - section.scrollTop : section.scrollTop;
      if (room > 2) section.scrollBy({ top: page * section.clientHeight * .85 });
      else index = active + page;
    } else if (way) index = active + way;
    else if (key === 'Home') index = 0;
    else if (key === 'End') index = stages.length - 1;
    else return;
    event.preventDefault();
    if (index !== active) show(index, { complete: way < 0 });
  }

  let touch = null;
  main.addEventListener('pointerdown', event => {
    if (isReading || event.pointerType !== 'touch') return;
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
    touch = event.isPrimary && !zoomed && !event.target.closest(LOCAL) ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  main.addEventListener('pointerup', event => {
    if (touch?.id !== event.pointerId) return;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  });
  main.addEventListener('pointercancel', () => { touch = null; });

  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  choice.addEventListener('change', () => show(Number(choice.value)));
  mode.addEventListener('click', () => setReading(!isReading));
  main.addEventListener('scroll', track, { passive: true });
  for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) main.addEventListener(type, () => { touched = true; }, { passive: true });
  // What listens to the whole page stops with destroy(), when a host writes the lesson again in the same page.
  const ending = new window.AbortController(), { signal } = ending;
  document.addEventListener('keydown', onKey, { signal });
  // The scroll of the reading can write another address before this event arrives.
  window.addEventListener('hashchange', ({ newURL }) => follow(true, new window.URL(newURL)), { signal });
  full.hidden = wide.hidden = !document.fullscreenEnabled;
  for (const item of [full, wide]) item.addEventListener('click', () => {
    openMenu(false);
    const change = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
    change.catch(() => { full.hidden = wide.hidden = true; });
  });
  document.addEventListener('fullscreenchange', () => {
    const text = document.fullscreenElement ? exitText : fullText;
    full.title = wide.textContent = text;
    full.setAttribute('aria-label', text);
  }, { signal });

  function openMenu(value) {
    if (value === !menu.hidden) return;
    menu.hidden = !value;
    more.setAttribute('aria-expanded', String(value));
    if (value) {
      paperNote.textContent = paperText;
      slidesPaper.focus({ preventScroll: true });
    } else if (menu.contains(document.activeElement) || document.activeElement === document.body) more.focus({ preventScroll: true });
  }
  more.addEventListener('click', () => openMenu(menu.hidden));
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    openMenu(false);
    more.focus({ preventScroll: true });
  });
  bar.addEventListener('focusout', ({ relatedTarget }) => { if (relatedTarget && !menu.contains(relatedTarget) && relatedTarget !== more) openMenu(false); });
  document.addEventListener('pointerdown', ({ target }) => { if (!menu.hidden && !menu.contains(target) && target !== more) openMenu(false); }, { signal });

  /**
   * The lesson as a PDF, by the print window of the browser: `slides`, one page for each, or `reading`, running text in A4, whatever is on
   * the screen. The questions come without answers. The screen comes back as it was. False when the place of the lesson does not let it print, and null when the reader gives up.
   */
  let exporting = null;
  let pictures = null;
  let plain = [];
  const patience = time => new Promise(resolve => { window.setTimeout(resolve, time); });
  /** What the reader sees until the print window closes: { stopped, a promise for Cancel or Escape; ready(), without Cancel; remove() }. */
  function drawCurtain() {
    const element = make('div', 'lecture-curtain'), note = make('p', '', stillText), stop = make('button', '', cancelText);
    const before = document.activeElement;
    note.setAttribute('role', 'status');
    stop.type = 'button';
    element.append(note, stop);
    document.body.append(element);
    stop.focus({ preventScroll: true });
    return {
      stopped: new Promise(resolve => {
        stop.addEventListener('click', resolve);
        // The keys do not move the lesson below.
        element.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') resolve(); });
      }),
      ready() { note.textContent = paperText; stop.remove(); },
      remove() {
        element.remove();
        if (before?.isConnected) before.focus({ preventScroll: true });
      },
    };
  }

  /**
   * A still picture of each application, as it is now, by asking the application in its frame (lesson-picture.js): Map of the element to
   * its image. All the slides are laid out, one over the other, below a curtain, because a frame out of sight has no size and draws nothing.
   * One that was never opened opens now, with what the teacher or the other parts of its simulation have, and closes in the end. The
   * one that does not answer is printed by the browser, and without a frame only its link is. Null when the reader gives up.
   */
  async function takePictures(elements, curtain) {
    let given = false;
    const stopped = curtain.stopped.then(() => { given = true; return null; });
    const flow = root.hasAttribute('data-lecture-flow'), read = isReading, hidden = slides.map(slide => slide.hidden);
    const [top, offset] = [main.scrollTop, slides[active].scrollTop];
    isReading = false;
    root.removeAttribute('data-lecture-reading');
    root.removeAttribute('data-lecture-flow');
    root.dataset.lectureStill = '';
    for (const stage of stages) {
      stage.section.hidden = false;
      makeRoom(stage);
      const value = Math.min(1, main.clientWidth / WIDTH, main.clientHeight / stage.sheet.offsetHeight) || 1;
      stage.sheet.style.setProperty('transform', `scale(${value})`);
    }
    // What opens here leaves in the end, and one that had failed keeps its notice.
    const opened = elements.filter(element => !['open', 'loading'].includes(element.dataset.appState))
      .map(element => ({ element, state: element.dataset.appState, status: element.querySelector(':scope > .app-status') }));
    for (const { element } of opened) mountApp(element);
    const found = new Map();
    const ask = async element => {
      const from = Date.now();
      while (!given && element.dataset.appState === 'loading' && Date.now() - from < 60000) await patience(100);
      const frame = element.querySelector(':scope > .app-frame');
      if (given || element.dataset.appState !== 'open' || !frame) return;
      const id = `p${Math.random().toString(36).slice(2)}`;
      let listen = null;
      const answer = await new Promise(resolve => {
        let timer = window.setTimeout(() => resolve(null), 3000);
        listen = ({ source, data }) => {
          if (source !== frame.contentWindow || data?.type !== 'eevl-lesson-picture' || data.id !== id) return;
          window.clearTimeout(timer);
          if (data.svg === undefined) { timer = window.setTimeout(() => resolve(null), 20000); return; }
          resolve(data);
        };
        window.addEventListener('message', listen);
        void stopped.then(() => resolve(null));
        frame.contentWindow.postMessage({ type: 'eevl-lesson-picture', id }, '*');
      });
      window.removeEventListener('message', listen);
      const { svg, width, height } = answer ?? {};
      if (given || typeof svg !== 'string' || !svg.startsWith('<svg') || svg.length > 16000000 || ![width, height].every(size => Number.isFinite(size) && size > 0 && size < 20000)) return;
      const image = make('img', 'app-picture');
      image.alt = element.querySelector('a')?.textContent ?? '';
      image.width = Math.round(width);
      image.height = Math.round(height);
      // As an image, it runs nothing and loads nothing, whatever it has.
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      try { await image.decode(); } catch { return; }
      if (image.naturalWidth) found.set(element, image);
    };
    await Promise.race([Promise.all(elements.map(ask)), stopped]);
    if (!given) plain = elements.filter(element => !found.has(element) && element.dataset.appState !== 'open').map(element => element.querySelector('a')?.textContent ?? '');
    const undo = () => {
      for (const { element, state, status } of opened) {
        element.eevlCloseApp?.();
        if (state !== 'failed') continue;
        if (status) element.append(status);
        element.dataset.appState = state;
      }
    };
    delete root.dataset.lectureStill;
    isReading = read;
    root.toggleAttribute('data-lecture-reading', read);
    root.toggleAttribute('data-lecture-flow', flow);
    slides.forEach((slide, index) => { slide.hidden = hidden[index]; });
    if (!read) { scale = 0; fit(); }
    main.scrollTop = top;
    slides[active].scrollTop = offset;
    if (given) undo();
    return given ? null : { found, undo };
  }

  async function exportPaper(kind) {
    if (exporting) return false;
    plain = [];
    const wanted = kind === 'reading' && !!reading;
    const task = exporting = { started: false, end: null, ended: null };
    task.ended = new Promise(resolve => { task.end = resolve; });
    speech?.rest();
    const applications = mountApp ? Array.from(appsOf(main)).filter(element => element.closest('[data-show]')?.dataset.show !== (wanted ? 'slides' : 'reading')) : [];
    const curtain = applications.length ? drawCurtain() : null;
    // What is not there yet: an image, a font, or the options that a script calculates. An image that does not come leaves its description.
    const images = Array.from(main.querySelectorAll('img')).filter(image => !image.complete);
    await Promise.race([Promise.all([quiz?.settled(), document.fonts?.ready, ...images.map(image => image.decode().catch(() => {}))]), patience(10000)]);
    if (curtain) {
      pictures = await takePictures(applications, curtain);
      if (!pictures) {
        curtain.remove();
        exporting = null;
        return null;
      }
      curtain.ready();
    }
    const flow = root.hasAttribute('data-lecture-flow'), [was, top, title, offset] = [isReading, main.scrollTop, document.title, slides[active].scrollTop];
    const hidden = slides.map(slide => slide.hidden);
    const set = value => {
      isReading = value;
      root.toggleAttribute('data-lecture-reading', value);
    };
    set(wanted);
    if (wanted) {
      root.removeAttribute('data-lecture-flow');
      for (const slide of slides) slide.hidden = false;
    }
    // The name that the browser suggests for the file.
    document.title = `${title} - ${(wanted ? readText : slidesText).toLowerCase()}`;
    window.print();
    // Some browsers open the window later, and tell nothing when it is not allowed.
    for (let wait = 0; !task.started && wait < 20; wait += 1) await patience(50);
    if (task.started) await task.ended;
    document.title = title;
    set(was);
    slides.forEach((slide, index) => { slide.hidden = hidden[index]; });
    root.toggleAttribute('data-lecture-flow', flow);
    if (was) fitDrawings();
    else {
      scale = 0;
      fit();
    }
    main.scrollTop = top;
    slides[active].scrollTop = offset;
    pictures?.undo();
    pictures = null;
    curtain?.remove();
    exporting = null;
    return task.started;
  }
  for (const [item, kind] of [[slidesPaper, 'slides'], [readingPaper, 'reading']]) item.addEventListener('click', async () => {
    openMenu(false);
    const printed = await exportPaper(kind);
    if (printed === null || (printed && !plain.length)) return;
    openMenu(true);
    paperNote.textContent = printed ? `${plainText} ${plain.join(', ')}` : noPaperText;
  });

  // The live view stays mounted while its snapshot is printed in its place.
  let printing = null;
  function endPrint() {
    if (!printing) return;
    const { copies, focused } = printing;
    printing = null;
    if (isReading) fitDrawings();
    for (const copy of copies) copy.remove();
    for (const element of main.querySelectorAll('[data-lecture-live]')) element.removeAttribute('data-lecture-live');
    for (const element of main.querySelectorAll('[data-app-still]')) element.removeAttribute('data-app-still');
    if (focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    exporting?.end();
  }
  window.addEventListener('afterprint', endPrint, { signal });
  window.addEventListener('beforeprint', () => {
    endPrint();
    // Sessions may have changed since a slide was left: print the current state of every view.
    const copies = [];
    printing = { copies, focused: document.activeElement };
    if (exporting) {
      exporting.started = true;
      for (const [question, copy] of quiz?.papers() ?? []) {
        copy.dataset.lectureCopy = '';
        question.dataset.lectureLive = '';
        question.after(copy);
        copies.push(copy);
      }
      for (const [element, image] of pictures?.found ?? []) {
        element.dataset.appStill = '';
        element.append(image);
        copies.push(image);
      }
    }
    for (const id of Object.keys(views)) {
      const place = container(id);
      if (!place) continue;
      const snapshot = views[id].snapshot();
      if (!mounted.has(id)) {
        place.replaceChildren(snapshot);
        continue;
      }
      const copy = place.cloneNode(false);
      copy.removeAttribute('id');
      copy.dataset.lectureCopy = '';
      copy.append(snapshot);
      place.dataset.lectureLive = '';
      place.after(copy);
      copies.push(copy);
    }
    if (isReading) {
      // Pages of text, in the column of a sheet of A4.
      for (const { sheet } of stages) sheet.style.setProperty('--lecture-print', '1');
      fitDrawings(640);
      return;
    }
    root.dataset.lectureMeasure = '';
    // One page per slide, down to half size. The measure needs all slides in the 960 px layout.
    const flow = root.hasAttribute('data-lecture-flow');
    root.removeAttribute('data-lecture-flow');
    for (const stage of stages) {
      const { section, sheet } = stage;
      const { hidden } = section;
      section.hidden = false;
      makeRoom(stage);
      const size = Math.min(1, (HEIGHT - 1) / sheet.offsetHeight);
      sheet.style.setProperty('--lecture-print', String(Math.max(.5, size)));
      section.toggleAttribute('data-lecture-page', size >= .5);
      section.hidden = hidden;
    }
    root.toggleAttribute('data-lecture-flow', flow);
    root.removeAttribute('data-lecture-measure');
  }, { signal });

  root.dataset.lecturePlayer = '';
  for (const id of Object.keys(views)) container(id)?.replaceChildren(views[id].snapshot());
  follow(false);
  if (active === -1) show(0, { focus: false, hash: false });
  // aula.html?mode=reading opens in the reading.
  if (new window.URLSearchParams(window.location.search).get('mode') === 'reading') { setReading(true); follow(); }
  // The size of an image, and so of its drawing, is only known when it arrives.
  const late = new Map();
  function measureLate() {
    const focused = document.activeElement;
    const keep = isChosen();
    const top = slides[active].getBoundingClientRect().top;
    regroup([...new Set(late.values())]);
    fit();
    // What is being read stays in its place.
    if (isReading && keep) scrollTo(active, false);
    else if (isReading) main.scrollTop += slides[active].getBoundingClientRect().top - top;
    if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
    for (const image of late.keys()) pending.delete(image);
    late.clear();
  }
  if (reading) for (const stage of stages) for (const image of stage.blocks.querySelectorAll('img')) {
    if (image.complete) continue;
    pending.add(image);
    for (const type of ['load', 'error']) image.addEventListener(type, () => {
      if (!late.size) window.requestAnimationFrame(measureLate);
      late.set(image, stage);
    }, { once: true });
  }
  const observer = new window.ResizeObserver(fit), reaches = [];
  observer.observe(main);
  for (const { sheet, section } of stages) {
    observer.observe(sheet);
    // Positioned objects can scroll. Make them reachable by keyboard only when they do.
    const reach = new window.ResizeObserver(entries => {
      for (const { target } of entries) {
        if (section.hidden) continue;
        if (target.scrollHeight > target.clientHeight + 1 || target.scrollWidth > target.clientWidth + 1) target.tabIndex = 0;
        else target.removeAttribute('tabindex');
      }
    });
    for (const body of sheet.querySelectorAll('[data-positioned] > .object-content')) reach.observe(body);
    reaches.push(reach);
  }
  /** Stops listening to the page and leaves the views, before a host writes the lesson again in the same page. */
  function destroy() {
    ending.abort();
    observer.disconnect();
    nearby?.disconnect();
    for (const reach of reaches) reach.disconnect();
    if (blank) uncover();
    leave();
    speech?.destroy();
  }
  return { show, step, placeOf, go, setReading, exportPaper, destroy, /** Names of the applications that the last PDF has only as a link. */ get plain() { return plain; }, get reading() { return isReading; }, get index() { return active; }, get number() { return numbers.get(slides[active]); }, get scale() { return scale; } };
}
