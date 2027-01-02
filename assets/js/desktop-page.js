// The EEVL Desktop page (desktop.html): download links to one published Desktop release, whose tag data/desktop.json
// names (assets/js/desktop-links.js). Until there is one, the page says it is being prepared and shows no link. The
// check of the installer comes before its download and is not optional: the page puts it first.
import {siteRoot} from './common.js';
import {desktopLinks} from './desktop-links.js';

const load = path => fetch(new URL(path, siteRoot)).then(r => r.ok ? r.json() : null).catch(() => null);
const [config, state] = await Promise.all([load('data/config.json'), load('data/desktop.json')]);
const repository = typeof config?.repositoryUrl === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(config.repositoryUrl) ? config.repositoryUrl : null;
const external = (a, href) => { a.href = href; a.rel = 'noopener noreferrer'; };
if (repository) {
  const guide = document.querySelector('#desktop-guide');
  if (guide) external(guide, `${repository}/blob/main/docs/EEVL-DESKTOP-D6-RELEASE.md`);
}
const links = desktopLinks(repository, state);
if (links) {
  for (const a of document.querySelectorAll('#desktop-downloads a[data-file]')) external(a, links.files[a.dataset.file]);
  external(document.querySelector('#desktop-release'), links.release);
  document.querySelector('#desktop-release').textContent = links.tag;
  document.querySelector('#desktop-downloads').hidden = false;
  document.querySelector('#desktop-pending').hidden = true;
}
