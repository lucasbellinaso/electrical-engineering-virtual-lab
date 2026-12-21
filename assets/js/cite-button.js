// EEVL · Botão "Citar" discreto na barra de cada aplicativo. Ao clicar, abre um painel com a citação em ABNT, APA e
// BibTeX (assets/js/citation.js), cada uma com botão de copiar, e o DOI quando registrado. Reconhece o aplicativo
// pelo caminho da página (catálogo data/simulators.json ou units de data/citation.json); em outras páginas não faz
// nada. Textos próprios em pt-BR/en/es, pelo lang do <html>, para funcionar também nos apps com i18n próprio
// (EEVL Scripts, FastSim, Spice). As citações em si não são traduzidas: seguem a norma de cada formato.
import { buildCitation, findCitationEntry } from './citation.js';

const root = new URL('../../', import.meta.url);
const TEXT = {
  'pt-BR': { cite: 'Citar', title: 'Como citar', close: 'Fechar', copy: 'Copiar', copied: 'Copiado!', noDoi: 'DOI ainda não registrado: a citação usa o link do aplicativo.', part: 'Aplicativo da plataforma EEVL. Se usou só este aplicativo, cite os autores dele.', own: 'Aplicativo com registro próprio.', more: 'Mais sobre citação' },
  en: { cite: 'Cite', title: 'How to cite', close: 'Close', copy: 'Copy', copied: 'Copied!', noDoi: 'DOI not registered yet: the citation uses the app link.', part: 'Application of the EEVL platform. If you used only this application, cite its authors.', own: 'Application with its own record.', more: 'More about citation' },
  es: { cite: 'Citar', title: 'Cómo citar', close: 'Cerrar', copy: 'Copiar', copied: '¡Copiado!', noDoi: 'DOI aún no registrado: la cita usa el enlace de la aplicación.', part: 'Aplicación de la plataforma EEVL. Si usó solo esta aplicación, cite a sus autores.', own: 'Aplicación con registro propio.', more: 'Más sobre la cita' },
};
const lang = () => (TEXT[document.documentElement.lang] ? document.documentElement.lang : (document.documentElement.lang || '').startsWith('pt') ? 'pt-BR' : (document.documentElement.lang || '').startsWith('es') ? 'es' : 'en');
const tr = (k) => TEXT[lang()][k];
const QUOTE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/></svg>';


let cache = null;
async function loadData() {
  cache ??= Promise.all(['data/simulators.json', 'data/citation.json', 'data/people.json'].map((p) => fetch(new URL(p, root)).then((r) => (r.ok ? r.json() : null))));
  return cache;
}
function currentPath() {
  let path = decodeURIComponent(location.pathname.slice(root.pathname.length));
  if (path === '' || path.endsWith('/')) path += 'index.html';
  return path;
}

/**
 * Insere o botão "Citar" antes de `before` (ou no fim de `parent`). Devolve uma promessa com o botão, ou null
 * quando a página não é um aplicativo conhecido.
 */
export async function setupCiteButton({ before = null, parent = null } = {}) {
  const anchor = before || parent;
  if (!anchor || document.querySelector('.eevl-cite-btn')) return null;
  if (!/^(simulators|experiments)\//.test(currentPath())) return null;   // só nas páginas de aplicativos
  let catalog, citation;
  try { [catalog, citation] = await loadData(); } catch { return null; }
  if (!catalog || !citation) return null;
  const pick = (t) => (typeof t === 'string' ? t : t?.[lang()] || t?.en || t?.['pt-BR'] || '');
  const entry = findCitationEntry(currentPath(), catalog, citation, pick);
  if (!entry) return null;
  if (!document.getElementById('eevl-cite-style')) {   // folha externa (CSP sem 'unsafe-inline')
    const link = document.createElement('link'); link.id = 'eevl-cite-style'; link.rel = 'stylesheet'; link.href = new URL('assets/css/cite.css', root).href; document.head.append(link);
  }
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'eevl-cite-btn'; button.setAttribute('data-legacy-no-translate', '');
  const label = () => { button.innerHTML = `${QUOTE}<span>${tr('cite')}</span>`; button.title = tr('title'); };
  label();
  new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  if (before) before.insertAdjacentElement('beforebegin', button); else parent.append(button);
  button.addEventListener('click', () => openDialog(findCitationEntry(currentPath(), catalog, citation, pick), citation));
  return button;
}

function openDialog(entry, citation) {
  const c = buildCitation(entry, citation, new Date());
  const dlg = document.createElement('dialog');
  dlg.className = 'eevl-cite'; dlg.setAttribute('data-legacy-no-translate', '');
  dlg.setAttribute('aria-labelledby', 'eevl-cite-title');
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const block = (name, text) => `<div class="row"><h3>${name}</h3><button type="button" data-copy="${name}">${tr('copy')}</button></div><pre>${esc(text)}</pre>`;
  dlg.innerHTML = `<header><h2 id="eevl-cite-title">${tr('title')}</h2><button type="button" data-close>${tr('close')}</button></header>
    <div class="body"><p class="meta"><strong>${esc(c.title)}</strong>${c.version ? ` · v${esc(c.version)}` : ''} — ${esc(c.authors.join(', '))}</p>
    <p class="note">${tr(c.own ? 'own' : 'part')} ${c.doi ? `DOI: <a href="https://doi.org/${esc(c.doi)}" target="_blank" rel="noopener">${esc(c.doi)}</a>` : tr('noDoi')}</p>
    ${block('ABNT', c.abnt)}${block('APA', c.apa)}${block('BibTeX', c.bibtex)}
    <p class="note"><a href="${esc(new URL('CITATION.md', citation.platform.repositoryUrl + '/blob/main/').href)}" target="_blank" rel="noopener">${tr('more')}</a></p></div>`;
  const texts = { ABNT: c.abnt, APA: c.apa, BibTeX: c.bibtex };
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (e.target === dlg || b?.hasAttribute('data-close')) { dlg.close(); return; }
    if (b?.dataset.copy) {
      try { await navigator.clipboard.writeText(texts[b.dataset.copy]); b.textContent = tr('copied'); setTimeout(() => { b.textContent = tr('copy'); }, 1500); } catch { /* sem área de transferência: o texto está selecionável */ }
    }
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
