/**
 * Presentation engine for a lesson in the native HTML format.
 *
 * Its source is embedded in the saved file, so it must not use anything outside its own body.
 * `views` maps object ids to embedded components:
 *   { mount(container, { scale }) -> { resize({ scale }), unmount() }, snapshot() -> Node }
 * A view exists only while its slide is on stage. Its session must live outside of it.
 * `drawShape` is drawLectureShape with its parts: (element, width, height).
 * `cropImage` is cropLectureImage, and `mountApp` opens an EEVL application in its element. `drawTable` is drawLectureTable: (table).
 * snapshot() returns static content and must not start any computation.
 */
export function lecturePlayer(document, views = {}, drawShape = null, cropImage = null, mountApp = null, drawTable = null) {
  const WIDTH = 960;
  const HEIGHT = 540;
  const NARROW = 640;
  const TEXTS = {
    pt: ['Slide anterior', 'Próximo slide', 'Ir para o slide', 'Tela cheia', 'Sair da tela cheia', 'Navegação da aula', 'Slide', 'de'],
    en: ['Previous slide', 'Next slide', 'Go to slide', 'Full screen', 'Exit full screen', 'Lesson navigation', 'Slide', 'of'],
    es: ['Diapositiva anterior', 'Diapositiva siguiente', 'Ir a la diapositiva', 'Pantalla completa', 'Salir de pantalla completa', 'Navegación de la lección', 'Diapositiva', 'de'],
  };
  const window = document.defaultView;
  const root = document.documentElement;
  const main = document.querySelector('main[data-eevl-lecture-version]');
  const slides = Array.from(main?.children ?? []).filter(element => element.localName === 'section');
  if (!slides.length) return null;
  const [previousText, nextText, goText, fullText, exitText, barText, slideText, ofText] = TEXTS[main.lang.split('-')[0]] ?? TEXTS.en;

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
    for (const name of ['data-font', 'data-size']) if (title.hasAttribute(name)) ghost.setAttribute(name, title.getAttribute(name));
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
    const flow = !section.dataset.layout || objects.some(element => element.localName !== 'aside' && !element.hidden && !layoutOf(element));
    let bottom = placed && !title.hidden ? extent(placed) : 0;
    let fixed = !!placed?.rotation;
    if (section.dataset.layout) sheet.dataset.layout = section.dataset.layout;
    const { numberSlides, numberCover } = main.dataset;
    if (numberSlides && !(numberCover && section.dataset.layout === 'cover')) sheet.dataset.slideNumber = numberSlides === 'n' ? String(index + 1) : `${index + 1}/${slides.length}`;
    for (const element of objects) {
      // Teacher notes and empty areas of the layout stay hidden, outside the stage.
      if (element.localName === 'aside' || element.hidden) continue;
      const slot = make('div', 'object-slot');
      const layout = layoutOf(element);
      // A shape is drawn over the slide and takes no space in the flow.
      const free = element.hasAttribute('data-shape');
      const ghost = layout && !free && flow ? element.cloneNode(true) : null;
      const object = wrap(element);
      if (Object.hasOwn(views, element.id)) object.dataset.lectureView = element.id;
      if (layout) {
        // An invisible copy keeps the natural space of a positioned object in the flow.
        if (ghost) {
          for (const node of [ghost, ...ghost.querySelectorAll('[id]')]) node.removeAttribute('id');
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
        if (layout.rotation) {
          object.style.setProperty('rotate', `${layout.rotation}deg`);
          fixed = true;
        }
        bottom = Math.max(bottom, extent(layout));
      }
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
    return { section, name, start: title.hidden ? sheet : title, frame, sheet, fixed };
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
  const choice = make('select');
  choice.setAttribute('aria-label', goText);
  let group = choice;
  let sections = 0;
  stages.forEach(({ name, section }, index) => {
    if (section.dataset.section) {
      group = make('optgroup');
      group.label = `${++sections} · ${section.dataset.sectionTitle}`;
      choice.append(group);
    }
    group.append(new window.Option(`${index + 1}. ${name}`, String(index)));
  });
  const name = make('span', 'lecture-name', main.querySelector('h1').textContent);
  name.setAttribute('aria-hidden', 'true');
  const position = make('span', 'lecture-position');
  position.setAttribute('aria-hidden', 'true');
  const announcement = make('span', 'lecture-announcement');
  announcement.setAttribute('role', 'status');
  bar.append(name, previous, choice, position, next, full, announcement);
  main.after(bar);

  let active = -1;
  let scale = 1;
  const mounted = new Map();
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

  function fit() {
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

  function show(index, { focus = true, hash = true } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= stages.length || index === active) return;
    const inBar = bar.contains(document.activeElement);
    if (active >= 0) leave();
    active = index;
    slides.forEach((slide, at) => { slide.hidden = at !== index; });
    slides[index].scrollTop = 0;
    fit();
    for (const id of viewsOf(index)) {
      container(id).replaceChildren();
      mounted.set(id, views[id].mount(container(id), { scale }));
    }
    // An application opens on the first visit and stays, so that it keeps what was done in it.
    for (const element of slides[index].querySelectorAll(':not(.object-ghost) > .object-content > [data-app]')) mountApp?.(element);
    choice.value = String(index);
    previous.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === stages.length - 1));
    position.textContent = `${index + 1} / ${stages.length}`;
    if (hash) setHash(slides[index].id);
    // The focused title is read out. When the focus stays in the bar, the status is.
    announcement.textContent = focus && inBar ? `${slideText} ${index + 1} ${ofText} ${stages.length}: ${stages[index].name}` : '';
    if (focus && !inBar) stages[index].start.focus({ preventScroll: true });
  }

  function follow(focus = true) {
    let id;
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
    const target = id && document.getElementById(id);
    const index = slides.findIndex(slide => slide.contains(target || null));
    if (index === -1) return;
    show(index, { focus: false, hash: false });
    if (!focus) return;
    const destination = target === slides[index] ? stages[index].start : target;
    if (!destination.hasAttribute('tabindex')) destination.tabIndex = -1;
    destination.focus();
  }

  const LOCAL = 'input, select, textarea, [contenteditable], [tabindex="0"], [data-lecture-view]';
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
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.(LOCAL)) return;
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
      show(Math.max(0, Math.min(Number(number), stages.length) - 1));
      return;
    }
    const page = key === 'PageDown' || key === 'ArrowDown' || key === 'Enter' || letter === 'n' || (key === ' ' && !event.shiftKey) ? 1
      : key === 'PageUp' || key === 'ArrowUp' || key === 'Backspace' || letter === 'p' || key === ' ' ? -1 : 0;
    const section = slides[active];
    let index;
    if (page) {
      // Presentation remotes send these keys. Read a tall slide to its end before changing it.
      const room = page > 0 ? section.scrollHeight - section.clientHeight - section.scrollTop : section.scrollTop;
      if (room > 2) section.scrollBy({ top: page * section.clientHeight * .85 });
      else index = active + page;
    } else if (key === 'ArrowRight') index = active + 1;
    else if (key === 'ArrowLeft') index = active - 1;
    else if (key === 'Home') index = 0;
    else if (key === 'End') index = stages.length - 1;
    else return;
    event.preventDefault();
    if (index !== undefined) show(index);
  }

  let touch = null;
  main.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') return;
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
    touch = event.isPrimary && !zoomed && !event.target.closest(LOCAL) ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  main.addEventListener('pointerup', event => {
    if (touch?.id !== event.pointerId) return;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) show(active + (dx < 0 ? 1 : -1));
  });
  main.addEventListener('pointercancel', () => { touch = null; });

  previous.addEventListener('click', () => show(active - 1));
  next.addEventListener('click', () => show(active + 1));
  choice.addEventListener('change', () => show(Number(choice.value)));
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', () => follow());
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener('click', () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
    change.catch(() => { full.hidden = true; });
  });
  document.addEventListener('fullscreenchange', () => {
    const text = document.fullscreenElement ? exitText : fullText;
    full.title = text;
    full.setAttribute('aria-label', text);
  });

  // The live view stays mounted while its snapshot is printed in its place.
  let printing = null;
  function endPrint() {
    if (!printing) return;
    const { copies, focused } = printing;
    printing = null;
    for (const copy of copies) copy.remove();
    for (const id of mounted.keys()) container(id).removeAttribute('data-lecture-live');
    if (focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  }
  window.addEventListener('afterprint', endPrint);
  window.addEventListener('beforeprint', () => {
    endPrint();
    // Sessions may have changed since a slide was left: print the current state of every view.
    const copies = [];
    printing = { copies, focused: document.activeElement };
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
    root.dataset.lectureMeasure = '';
    // One page per slide, down to half size. The measure needs all slides in the 960 px layout.
    const flow = root.hasAttribute('data-lecture-flow');
    root.removeAttribute('data-lecture-flow');
    for (const stage of stages) {
      const { section, sheet } = stage;
      const { hidden } = section;
      section.hidden = false;
      makeRoom(stage);
      sheet.style.setProperty('--lecture-print', String(Math.max(.5, Math.min(1, (HEIGHT - 1) / sheet.offsetHeight))));
      section.hidden = hidden;
    }
    root.toggleAttribute('data-lecture-flow', flow);
    root.removeAttribute('data-lecture-measure');
  });

  root.dataset.lecturePlayer = '';
  for (const id of Object.keys(views)) container(id)?.replaceChildren(views[id].snapshot());
  follow(false);
  if (active === -1) show(0, { focus: false, hash: false });
  const observer = new window.ResizeObserver(fit);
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
  }
  return { show, get index() { return active; }, get scale() { return scale; } };
}
