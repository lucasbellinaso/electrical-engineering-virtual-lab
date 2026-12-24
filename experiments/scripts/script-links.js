// EEVL Scripts · scripts por link (docs/SCRIPT-STUDIO.md, "Abrir de link"): ?script=<link codificado>, a janela «Abrir de link», «Compartilhar script» e os
// dados do trabalho, que ficam nos comentários do começo do arquivo (assets/js/script-header.js). As janelas e o leitor de links são os do FastSim.
import {createOpenLinkDialog} from '../../assets/js/ui/open-link-dialog.js';
import {createShareLinkDialog} from '../../assets/js/ui/share-link-dialog.js';
import {createWorkDialog} from '../../assets/js/ui/work-dialog.js?v=1.1.183';
import {LinkError, besideFixed, besideLink, fetchLinkedText, linkPath, linkRevision, linkSource, pageLink, shareLink} from '../../assets/js/remote-file.js';
import {sha256Text} from '../../assets/js/evlm/sha256.js';
import {dirOf, fileRefs} from '../../assets/js/evlm/files.js';
import {needsFiles, prepareRunFiles} from './files-io.js';
import {readHeader, writeHeader} from '../../assets/js/script-header.js';
import {personName} from '../../assets/js/evlm/work.js';

const PARAM = 'script', isScript = (name) => /\.(m|evls|txt)$/i.test(name);

/**
 * `app`: {tr, say(key, params, error), announce(text), active(): {name, text} | null, open(name, text, link): the tab (with `link`: {url, sha256}) or null, setText(text)}.
 * -> {fromPage(), menuItems(), work()}: `work` is what the Cite button asks.
 */
export function createScriptLinks({tr, say, announce, active, open, setText}) {
  const reason = (e) => (e instanceof LinkError ? tr(`link.err.${e.kind}`, e.params) : String(e?.message ?? e));
  /** How a run reads what is beside a linked script (files-io.js): paths from the folder of the script, in the same repository and revision. */
  function beside(url) {
    const dir = dirOf(linkPath(url));
    return {folder: linkSource(url), read: async (path) => {
      const at = besideLink(url, dir ? `${dir}/${path}` : path); if (!at) return {error: 'linkMissing'};
      try { return {text: (await fetchLinkedText(at)).text}; } catch (e) { return {error: e.kind ?? 'linkNetwork', mb: e.params?.mb}; }
    }};
  }
  /**
   * Whether a run reads something beside the script that may change and nobody checks: not in the same commit, and without a sha256 in a `% @file` line of the script. It asks for the
   * same files a run does, so what a function or a model beside it reads counts too, and so does a file that is not there yet.
   */
  async function movingFiles({url, text}) {
    if (besideFixed(url) || !(needsFiles(text) || readHeader(text).files.length || fileRefs(text).length)) return false;
    return (await prepareRunFiles({source: text, dirHandle: null, beside: beside(url)})).unchecked.length > 0;
  }
  async function fetchScript(link) {
    const file = await fetchLinkedText(link);
    if (!isScript(file.name) || file.text.includes('\0')) throw new LinkError('linkNotScript');
    return file;
  }
  async function openLink(link) {
    try {
      const file = await fetchScript(link), tab = open(file.name, file.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), {url: file.url, sha256: file.sha256 ?? ''}); if (!tab) return {ok: false, message: tr('link.err.notOpened')};
      const said = {name: tab.name, from: linkSource(file.url)}, key = file.sha256 ? 'link.openedPinned' : 'link.opened';
      if (await movingFiles(file)) announce(`${tr(key, said)} ${tr('files.moving')}`); else say(key, said);
      return {ok: true};
    } catch (e) { return {ok: false, message: reason(e)}; }
  }
  const openDialog = createOpenLinkDialog({tr, openLink});
  /** The published file, compared with the open one, and the texts to share it. */
  async function check(link) {
    let file; try { file = await fetchScript(link); } catch (e) { return {ok: false, message: reason(e)}; }
    const head = readHeader(file.text), {fixed: revision, ref} = linkRevision(file.url), fixed = revision && !(await movingFiles(file)), notes = [], add = (kind, key, params) => notes.push({kind, text: tr(key, params)}), lines = (t) => t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
    add('ok', 'share.opens');
    const mine = active(); if (mine?.text.trim()) add(...(lines(mine.text) === lines(file.text) ? ['ok', 'share.same'] : ['warn', 'share.different']));
    if (/\brng\s*\(\s*['"]shuffle['"]/i.test(file.text)) add('warn', 'share.shuffle');
    if (revision && !fixed) add('warn', 'share.besideMoving'); else add(fixed ? 'ok' : 'warn', fixed ? 'share.fixed' : 'share.moving', {ref: ref || linkSource(file.url), commit: ref.slice(0, 7)});
    if (!head.work?.authors) add('warn', 'share.noAuthors');
    const title = head.title || file.name;
    return {ok: true, notes, fixed, build: ({pin}) => {
      const sha256 = pin ? sha256Text(file.text) : '', url = shareLink(location.href, file.url, {sha256, param: PARAM});
      return {link: url, readme: `[${tr('share.readme', {title: title.replace(/([\\[\]])/g, '\\$1')})}](${url})`, article: tr(`share.article${fixed ? 'Fixed' : ''}`, {title, link: url, file: file.url, commit: ref}) + (sha256 ? ` SHA-256: ${sha256}.` : '')};
    }};
  }
  const shareDialog = createShareLinkDialog({tr, check, say: announce});
  const workDialog = createWorkDialog({tr, onSave: ({title, work}) => { const tab = active(); if (!tab) return; const next = writeHeader(tab.text, {title, work}); if (next !== tab.text) setText(next); say('work.saved'); }});
  return {
    source: linkSource,
    beside,
    async fromPage() {
      let link; try { link = pageLink(location.href, PARAM); } catch (e) { openDialog.show('', reason(e)); return; }
      if (!link) return;
      const r = await openLink(link); if (!r.ok) openDialog.show(link, r.message);
    },
    menuItems: () => [{id: 'open-link', label: tr('link.menu'), onSelect: () => openDialog.show()}, {id: 'share-link', label: tr('share.menu'), onSelect: () => shareDialog.show(active()?.tab.link?.url ?? '')},
      {id: 'work', label: tr('work.menu'), disabled: !!active()?.tab.link, onSelect: () => { const tab = active(); if (tab) workDialog.show(readHeader(tab.text)); }}],
    work() {
      const tab = active(); if (!tab) return null;
      const {title, work, references, tested} = readHeader(tab.text), from = tab.tab.link;
      return {kind: 'script', title: title || tab.name, component: tab.name, work: work ? {...work, authors: (work.authors ?? []).map(personName)} : null, references, date: tested?.date ?? '', url: from ? shareLink(location.href, from.url, {sha256: from.sha256, param: PARAM}) : ''};
    },
  };
}
