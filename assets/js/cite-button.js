// EEVL · Botão "Citar" discreto na barra de cada aplicativo. Ao clicar, abre um painel com a citação em ABNT, APA e
// BibTeX (assets/js/citation.js), cada uma com botão de copiar, e o DOI quando registrado. Reconhece o aplicativo
// pelo caminho da página (catálogo data/simulators.json ou units de data/citation.json); em outras páginas não faz
// nada. Textos próprios em pt-BR/en/es, pelo lang do <html>, para funcionar também nos apps com i18n próprio
// (EEVL Scripts, Fastsim, Spice). As citações em si não são traduzidas: seguem a norma de cada formato.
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

const STYLE = `
.eevl-cite-btn{display:inline-flex;align-items:center;gap:4px;font:inherit;font-size:12px;padding:3px 8px;border:1px solid transparent;border-radius:6px;background:transparent;color:inherit;opacity:.8;cursor:pointer}
.eevl-cite-btn:hover,.eevl-cite-btn:focus-visible{opacity:1;border-color:currentColor}
dialog.eevl-cite{max-width:min(720px,94vw);width:100%;border:1px solid #c9d3da;border-radius:10px;padding:0;color:#17283a;background:#fff;box-shadow:0 18px 50px #0003}
:root[data-theme="dark"] dialog.eevl-cite{color:#e6eef3;background:#15232d;border-color:#2d4250}
dialog.eevl-cite::backdrop{background:#0006}
.eevl-cite header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid #c9d3da55}
.eevl-cite h2{font-size:16px;margin:0}
.eevl-cite .body{padding:12px 16px 16px;font-size:13px;line-height:1.45}
.eevl-cite .meta{margin:0 0 10px;opacity:.85}
.eevl-cite h3{font-size:12px;margin:12px 0 4px;letter-spacing:.3px}
.eevl-cite pre{white-space:pre-wrap;word-break:break-word;margin:0;padding:8px 10px;border:1px solid #c9d3da88;border-radius:6px;font:12px/1.45 ui-monospace,Consolas,monospace;background:#0000000a}
:root[data-theme="dark"] .eevl-cite pre{background:#ffffff0a}
.eevl-cite .row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.eevl-cite button{font:inherit;font-size:12px;padding:3px 10px;border:1px solid #c9d3da;border-radius:6px;background:transparent;color:inherit;cursor:pointer}
.eevl-cite a{color:inherit}
.eevl-cite .note{font-size:12px;opacity:.8;margin:8px 0 0}`;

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
  if (!document.getElementById('eevl-cite-style')) {
    const st = document.createElement('style'); st.id = 'eevl-cite-style'; st.textContent = STYLE; document.head.append(st);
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
