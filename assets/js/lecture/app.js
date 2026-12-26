// Applications of the EEVL site in a lesson:
//   <div data-app="entropy-coding"><a href="https://…/simulators/…/index.html">Codificação de entropia</a></div>
// data-app-view="compact" asks for the view without header, in the language of the lesson. The file keeps an ordinary link. The presentation shows the application in its place when the site answers.
// data-app-from="lesson" asks for the application inside the file, to work without the site: see embedded-app.js. It has the compact view.
// In the compact view the teacher also leaves the values (data-app-values, JSON), the part that opens first (data-app-part) and the
// controls that the student changes (data-app-controls, all of them when it is missing), with limits (data-app-limits, lesson-limits.js). See docs/EEVL-LECTURE-L5.md.

import { parseLimits } from '../lesson-limits.js';

export const EEVL_SITE = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/';
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PATH = /^(?:simulators|experiments)\/(?:[a-z0-9][a-z0-9-]*\/)+(?:index\.html)?$/;

const NAME = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';
const PART = new RegExp(`^${NAME}$`);
const CONTROLS = new RegExp(`^(?:${NAME}(?: ${NAME})*)?$`);
/** Bytes of data-app-values, as written and as they go in the address with the name of the application: they fit in STATE_LIMIT of app-state.js. */
export const LECTURE_APP_VALUES_LIMIT = 14000;
/** What the teacher prepares in an application. It goes away with the compact view. */
export const LECTURE_APP_SETUP = Object.freeze(['data-app-values', 'data-app-part', 'data-app-controls', 'data-app-limits']);

export const isLectureApp = node => typeof node === 'object' && Object.hasOwn(node.attrs, 'data-app');
/** The application asks to go inside the file of the lesson. */
export const isLectureAppInside = node => isLectureApp(node) && node.attrs['data-app-from'] === 'lesson';
export const lectureAppLink = content => content.children.find(child => child.tag === 'a');
/**
 * Applications with the compact view ("lessonView" in data/simulators.json) and their folders. The lesson carries this list, because
 * it cannot read the catalog. An application without the view would lose its header and part of its content.
 */
export const LECTURE_COMPACT_APPS = Object.freeze({
  'adaptive-streaming': 'simulators/digital-communications/adaptive-streaming/',
  'digital-modulation': 'simulators/digital-communications/digital-modulation/',
  'entropy-coding': 'simulators/digital-communications/entropy-coding/',
  'image-compression-dct': 'simulators/signal-processing/image-compression-dct/',
});
const pathOf = href => typeof href === 'string' && href.startsWith(EEVL_SITE) ? href.slice(EEVL_SITE.length) : '';

const isPlain = value => !!value && typeof value === 'object' && !Array.isArray(value);
/** The application is who knows its values: it checks them when it opens. Here, only the form. */
function acceptsValues(text, app) {
  const fits = json => new TextEncoder().encode(json).length <= LECTURE_APP_VALUES_LIMIT;
  if (!fits(text)) return false;
  try {
    const { version, state, ...others } = JSON.parse(text);
    // Written again, 1e9 is 1000000000.
    return Number.isInteger(version) && isPlain(state) && !Object.keys(others).length && fits(JSON.stringify({ version, state, app }));
  } catch { return false; }
}

/** Returns null or { name, message } for the first problem of the element. */
export function lectureAppProblem({ attrs, children }) {
  if (!ID.test(attrs['data-app'])) return { name: 'data-app', message: 'Use o identificador do aplicativo no catálogo do EEVL.' };
  const { 'data-app': _id, 'data-app-view': view, 'data-app-from': from, 'data-app-values': values, 'data-app-part': part, 'data-app-controls': controls, 'data-app-limits': limits, ...others } = attrs;
  if (view !== undefined && view !== 'compact') return { name: 'data-app-view', message: 'A apresentação do aplicativo aceita apenas compact.' };
  if (from !== undefined && (from !== 'lesson' || view !== 'compact')) return { name: 'data-app-from', message: 'A origem do aplicativo aceita apenas lesson, com o modo compacto.' };
  const prepared = LECTURE_APP_SETUP.find(name => attrs[name] !== undefined);
  if (prepared && view !== 'compact') return { name: prepared, message: 'Os valores, a parte inicial, os controles e os limites de um aplicativo exigem o modo compacto.' };
  if (values !== undefined && !acceptsValues(values, attrs['data-app'])) return { name: 'data-app-values', message: `Os valores do aplicativo são um JSON com version e state, de até ${LECTURE_APP_VALUES_LIMIT} bytes.` };
  if (part !== undefined && !PART.test(part)) return { name: 'data-app-part', message: 'A parte inicial do aplicativo é um nome, em minúsculas.' };
  if (controls !== undefined && !CONTROLS.test(controls)) return { name: 'data-app-controls', message: 'Os controles do aplicativo são nomes em minúsculas, separados por um espaço.' };
  if (limits !== undefined && (typeof limits !== 'string' || !parseLimits(limits))) return { name: 'data-app-limits', message: 'Os limites do aplicativo são nome=mínimo:máximo:passo, separados por um espaço.' };
  if (Object.keys(others).length) return { name: 'data-app', message: 'Um aplicativo não aceita outros atributos.' };
  const elements = children.filter(child => typeof child !== 'string' || child.trim());
  if (elements.length !== 1 || elements[0].tag !== 'a' || !PATH.test(pathOf(elements[0].attrs.href))) {
    return { name: 'href', message: `Um aplicativo contém um único link, com endereço em ${EEVL_SITE}.` };
  }
  return null;
}

const titleOf = (app, lang) => app.title[lang] ?? app.title[Object.keys(app.title).find(key => key.split('-')[0] === lang.split('-')[0])] ?? app.title.en;

export function lectureAppContent(app, lang) {
  return { tag: 'div', attrs: { 'data-app': app.id, ...(app.lessonView ? { 'data-app-view': 'compact' } : {}) }, children: [
    { tag: 'a', attrs: { href: EEVL_SITE + app.path }, children: [titleOf(app, lang)] },
  ] };
}
export const lectureAppTitle = titleOf;

/** Application of the catalog with this address, in any of its usual forms. */
export function findLectureApp(address, apps) {
  let url;
  try { url = new URL(address); } catch { return null; }
  url.protocol = 'https:';
  const path = pathOf(url.origin + url.pathname).replace(/index\.html$/, '').replace(/\/?$/, '/');
  return apps.find(app => app.path.replace(/index\.html$/, '') === path && PATH.test(app.path)) ?? null;
}

/**
 * Opens the application inside its element. The link stays below it, for paper and for when the site does not answer. An application
 * that came in the file of the lesson does not need the site.
 * `compact` is LECTURE_COMPACT_APPS: the compact view is only asked from who has it, whatever the lesson says.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function mountLectureApp(element, canonical, site, compact) {
  if (element.dataset.appState === 'open' || element.dataset.appState === 'loading') return;
  const document = element.ownerDocument;
  const link = element.querySelector('a');
  const path = link.getAttribute('href').slice(canonical.length);
  const isCompact = element.dataset.appView === 'compact' && compact[element.dataset.app] === path.replace(/index\.html$/, '');
  const lang = element.closest('[lang]')?.lang ?? '';
  /** What the compact view needs to know, and what the teacher prepared. */
  const compactQuery = () => {
    const [red, green, blue] = document.defaultView.getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
    const theme = red * .3 + green * .59 + blue * .11 < 128 ? 'dark' : 'light';
    const { appPart: part, appControls: controls, appLimits: limits, appValues: values, appSetup: setup } = element.dataset;
    let hash = '';
    // The same address as app-state.js, not compressed. Values that cannot be read leave the ones of the application.
    try {
      const bytes = new TextEncoder().encode(JSON.stringify({ ...JSON.parse(values), app: element.dataset.app }));
      hash = `#lecture-state=0.${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
    } catch { /* Without values. */ }
    return `?lesson=1&lang=${encodeURIComponent(lang)}&theme=${theme}${part ? `&part=${encodeURIComponent(part)}` : ''
    }${controls === undefined ? '' : `&controls=${encodeURIComponent(controls.trim().replace(/\s+/g, ','))}`}${limits ? `&limits=${encodeURIComponent(limits.trim().replace(/\s+/g, ','))}` : ''}${setup === undefined ? '' : '&setup=1'}${hash}`;
  };
  const createFrame = sandbox => {
    const frame = document.createElement('iframe');
    frame.className = 'app-frame';
    frame.title = link.textContent;
    frame.setAttribute('sandbox', sandbox);
    frame.allow = 'fullscreen';
    return frame;
  };
  const inside = isCompact && element.dataset.appFrom === 'lesson' && document.querySelector(`template[data-eevl-lecture-app="${element.dataset.app}"]`);
  if (inside) {
    // Without the origin of the lesson: the application neither reads nor changes it.
    const frame = createFrame('allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
    // The address that it stands for has only letters, digits and the characters of a query.
    const { html, data } = JSON.parse(inside.content.textContent);
    const address = (site + path + compactQuery()).replaceAll('&', '&amp;').replaceAll('"', '%22');
    frame.srcdoc = html.replace('data-lesson-page=""', () => `data-lesson-page="${address}"`)
      .replace('id="lesson-app-data">', all => all + JSON.stringify(data).replaceAll('<', '\\u003c'));
    frame.addEventListener('load', () => { element.dataset.appState = 'open'; }, { once: true });
    element.dataset.appState = 'loading';
    element.append(frame);
    return;
  }
  const texts = {
    pt: ['Abrindo o aplicativo…', 'O aplicativo precisa de internet e o site do EEVL não respondeu.', 'Tentar de novo'],
    en: ['Opening the application…', 'The application needs the internet and the EEVL site did not answer.', 'Try again'],
    es: ['Abriendo la aplicación…', 'La aplicación necesita internet y el sitio de EEVL no respondió.', 'Intentar de nuevo'],
  };
  const [loading, failed, retry] = texts[lang.split('-')[0]] ?? texts.en;
  element.querySelector('.app-status')?.remove();
  const status = document.createElement('div');
  status.className = 'app-status';
  status.setAttribute('role', 'status');
  status.textContent = loading;
  element.append(status);
  element.dataset.appState = 'loading';
  // A frame does not tell when its page is out of reach. An image of the same site does.
  const probe = document.createElement('img');
  let settled = false;
  const fail = () => {
    if (settled) return;
    settled = true;
    element.dataset.appState = 'failed';
    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = retry;
    again.addEventListener('click', () => mountLectureApp(element, canonical, site, compact));
    status.replaceChildren(failed, ' ', again);
  };
  const timer = document.defaultView.setTimeout(fail, 15000);
  probe.addEventListener('error', () => { document.defaultView.clearTimeout(timer); fail(); });
  probe.addEventListener('load', () => {
    document.defaultView.clearTimeout(timer);
    if (settled) return;
    settled = true;
    // The application cannot replace the lesson. It keeps its own storage, downloads and full screen.
    const frame = createFrame('allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
    frame.addEventListener('load', () => {
      element.dataset.appState = 'open';
      status.remove();
    }, { once: true });
    frame.src = site + path + (isCompact ? compactQuery() : '');
    element.append(frame);
  });
  probe.src = `${site}logoEEVL.svg?lecture=${Date.now()}`;
}

/** Source of a function (element) for the presentation engine. */
export const lectureAppSource = site => `element => (${mountLectureApp})(element, ${JSON.stringify(EEVL_SITE)}, ${JSON.stringify(site)}, ${JSON.stringify(LECTURE_COMPACT_APPS)})`;
