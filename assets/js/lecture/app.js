// Applications of the EEVL site in a lesson:
//   <div data-app="entropy-coding"><a href="https://…/simulators/…/index.html">Codificação de entropia</a></div>
// data-app-view="compact" asks for the view without header, in the language of the lesson. The file keeps an ordinary link. The presentation shows the application in its place when the site answers.

export const EEVL_SITE = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/';
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PATH = /^(?:simulators|experiments)\/(?:[a-z0-9][a-z0-9-]*\/)+(?:index\.html)?$/;

export const isLectureApp = node => typeof node === 'object' && Object.hasOwn(node.attrs, 'data-app');
export const lectureAppLink = content => content.children.find(child => child.tag === 'a');
/**
 * Applications with the compact view ("lessonView" in data/simulators.json) and their folders. The lesson carries this list, because
 * it cannot read the catalog. An application without the view would lose its header and part of its content.
 */
export const LECTURE_COMPACT_APPS = Object.freeze({
  'adaptive-streaming': 'simulators/digital-communications/adaptive-streaming/',
  'entropy-coding': 'simulators/digital-communications/entropy-coding/',
  'image-compression-dct': 'simulators/signal-processing/image-compression-dct/',
});
const pathOf = href => typeof href === 'string' && href.startsWith(EEVL_SITE) ? href.slice(EEVL_SITE.length) : '';

/** Returns null or { name, message } for the first problem of the element. */
export function lectureAppProblem({ attrs, children }) {
  if (!ID.test(attrs['data-app'])) return { name: 'data-app', message: 'Use o identificador do aplicativo no catálogo do EEVL.' };
  const { 'data-app': _id, 'data-app-view': view, ...others } = attrs;
  if (view !== undefined && view !== 'compact') return { name: 'data-app-view', message: 'A apresentação do aplicativo aceita apenas compact.' };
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
 * Opens the application inside its element. The link stays below it, for paper and for when the site does not answer.
 * `compact` is LECTURE_COMPACT_APPS: the compact view is only asked from who has it, whatever the lesson says.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function mountLectureApp(element, canonical, site, compact) {
  if (element.dataset.appState === 'open' || element.dataset.appState === 'loading') return;
  const document = element.ownerDocument;
  const link = element.querySelector('a');
  const texts = {
    pt: ['Abrindo o aplicativo…', 'O aplicativo precisa de internet e o site do EEVL não respondeu.', 'Tentar de novo'],
    en: ['Opening the application…', 'The application needs the internet and the EEVL site did not answer.', 'Try again'],
    es: ['Abriendo la aplicación…', 'La aplicación necesita internet y el sitio de EEVL no respondió.', 'Intentar de nuevo'],
  };
  const [loading, failed, retry] = texts[(document.querySelector('main')?.lang ?? '').split('-')[0]] ?? texts.en;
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
    const frame = document.createElement('iframe');
    frame.className = 'app-frame';
    frame.title = link.textContent;
    // The application cannot replace the lesson. It keeps its own storage, downloads and full screen.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
    frame.allow = 'fullscreen';
    frame.addEventListener('load', () => {
      element.dataset.appState = 'open';
      status.remove();
    }, { once: true });
    const path = link.getAttribute('href').slice(canonical.length);
    let query = '';
    if (element.dataset.appView === 'compact' && compact[element.dataset.app] === path.replace(/index\.html$/, '')) {
      const [red, green, blue] = document.defaultView.getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
      const theme = red * .3 + green * .59 + blue * .11 < 128 ? 'dark' : 'light';
      query = `?lesson=1&lang=${encodeURIComponent(document.querySelector('main').lang)}&theme=${theme}`;
    }
    frame.src = site + path + query;
    element.append(frame);
  });
  probe.src = `${site}logoEEVL.svg?lecture=${Date.now()}`;
}

/** Source of a function (element) for the presentation engine. */
export const lectureAppSource = site => `element => (${mountLectureApp})(element, ${JSON.stringify(EEVL_SITE)}, ${JSON.stringify(site)}, ${JSON.stringify(LECTURE_COMPACT_APPS)})`;
