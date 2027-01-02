// Download links of the EEVL Desktop page (desktop.html), pinned to one Desktop release: data/desktop.json names its tag
// ("tag": "desktop-v…", set by hand once that release is published on GitHub). Never the "latest" release: that is the newest
// release of the whole repository, which can be the web site's. No tag, or one that is not a desktop-v tag: no links.
export const DESKTOP_TAG = /^desktop-v[0-9][0-9A-Za-z.+-]{0,63}$/;
export const DESKTOP_FILES = ['eevl-desktop-setup-win32-x64.exe', 'SHA256SUMS', 'SHA256SUMS.sig', 'eevl-desktop-setup-win32-arm64.exe', 'eevl-desktop-win32-x64.zip',
  'eevl-desktop-win32-arm64.zip', 'eevl-desktop-linux-x64.tar.gz', 'eevl-desktop-linux-arm64.tar.gz'];
const REPOSITORY = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/;

/** {tag, files: {name: url}, release: url} or null when the page has nothing to link yet. */
export function desktopLinks(repository, state) {
  if (typeof repository !== 'string' || !REPOSITORY.test(repository)) return null;
  const tag = state?.tag;
  if (typeof tag !== 'string' || !DESKTOP_TAG.test(tag)) return null;
  const base = `${repository}/releases/download/${encodeURIComponent(tag)}`;
  return {tag, files: Object.fromEntries(DESKTOP_FILES.map(name => [name, `${base}/${encodeURIComponent(name)}`])), release: `${repository}/releases/tag/${encodeURIComponent(tag)}`};
}
