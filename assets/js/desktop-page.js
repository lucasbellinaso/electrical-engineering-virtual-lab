// The EEVL Desktop page (desktop.html): download links to the last published GitHub Release of the repository
// (releases/latest/download/<name>: the names carry no version, .github/workflows/desktop-release.yml). Until the first
// release is published (data/desktop.json: "published": true), the page says it is being prepared and shows no link.
import {siteRoot} from './common.js';

const load = path => fetch(new URL(path, siteRoot)).then(r => r.ok ? r.json() : null).catch(() => null);
const [config, state] = await Promise.all([load('data/config.json'), load('data/desktop.json')]);
const repository = typeof config?.repositoryUrl === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(config.repositoryUrl) ? config.repositoryUrl : null;
const external = (a, href) => { a.href = href; a.rel = 'noopener noreferrer'; };
if (repository) {
  const guide = document.querySelector('#desktop-guide');
  if (guide) external(guide, `${repository}/blob/main/docs/EEVL-DESKTOP-D6-RELEASE.md`);
}
if (repository && state?.published === true) {
  for (const a of document.querySelectorAll('#desktop-downloads a[data-file]')) external(a, `${repository}/releases/latest/download/${encodeURIComponent(a.dataset.file)}`);
  external(document.querySelector('#desktop-releases'), `${repository}/releases`);
  document.querySelector('#desktop-downloads').hidden = false;
  document.querySelector('#desktop-pending').hidden = true;
}
