// EEVL · Botão "Citar" discreto na barra de cada aplicativo. Ao clicar, abre um painel com a citação em ABNT, APA e
// BibTeX (assets/js/citation.js), cada uma com botão de copiar, e o DOI quando registrado. Reconhece o aplicativo
// pelo caminho da página (catálogo data/simulators.json ou units de data/citation.json); em outras páginas não faz
// nada. Textos próprios em pt-BR/en/es, pelo lang do <html>, para funcionar também nos apps com i18n próprio
// (EEVL Scripts, FastSim, Spice). As citações em si não são traduzidas: seguem a norma de cada formato.
import { buildCitation, citedWorks, findCitationEntry, workCitations } from './citation.js';

const root = new URL('../../', import.meta.url);
const TEXT = {
  'pt-BR': { script: 'O script', scriptNote: 'Este script acompanha um trabalho. Cite as partes que usou. Os dados do artigo e do script são de quem o escreveu; o EEVL não os confere.', scriptLicense: 'Licença do script', paper: 'O artigo', model: 'O modelo', simulator: 'O simulador', partsNote: 'Este modelo acompanha um trabalho. Cite as partes que usou. Os dados do artigo e do modelo são de quem fez o modelo; o EEVL não os confere.', modelLicense: 'Licença do modelo', written: 'Citação', works: 'Componentes deste circuito com trabalho próprio', worksNote: 'Cite também estes trabalhos, indicados por quem fez os componentes. O EEVL não confere as citações.', ask: 'Se usar resultados do EEVL em trabalho acadêmico, relatório ou material didático, cite como abaixo.', remind: 'Vai usar este resultado em um trabalho? Cite o EEVL.', later: 'Agora não', cite: 'Citar', title: 'Como citar', close: 'Fechar', copy: 'Copiar', copied: 'Copiado!', noDoi: 'DOI ainda não registrado: a citação usa o link do aplicativo.', part: 'Aplicativo da plataforma EEVL. Se usou só este aplicativo, cite os autores dele.', own: 'Aplicativo com registro próprio.', more: 'Mais sobre citação' },
  en: { script: 'The script', scriptNote: 'This script goes with a work. Cite the parts you used. The data of the paper and of the script come from its author; EEVL does not check them.', scriptLicense: 'License of the script', paper: 'The paper', model: 'The model', simulator: 'The simulator', partsNote: 'This model goes with a work. Cite the parts you used. The data of the paper and of the model come from the author of the model; EEVL does not check them.', modelLicense: 'License of the model', written: 'Citation', works: 'Components of this circuit with a work of their own', worksNote: 'Cite these works too, given by the authors of the components. EEVL does not check the citations.', ask: 'If you use EEVL results in academic work, a report or teaching material, please cite as below.', remind: 'Using this result in your work? Please cite EEVL.', later: 'Not now', cite: 'Cite', title: 'How to cite', close: 'Close', copy: 'Copy', copied: 'Copied!', noDoi: 'DOI not registered yet: the citation uses the app link.', part: 'Application of the EEVL platform. If you used only this application, cite its authors.', own: 'Application with its own record.', more: 'More about citation' },
  es: { script: 'El script', scriptNote: 'Este script acompaña un trabajo. Cite las partes que usó. Los datos del artículo y del script son de quien lo escribió; EEVL no los comprueba.', scriptLicense: 'Licencia del script', paper: 'El artículo', model: 'El modelo', simulator: 'El simulador', partsNote: 'Este modelo acompaña un trabajo. Cite las partes que usó. Los datos del artículo y del modelo son de quien hizo el modelo; EEVL no los comprueba.', modelLicense: 'Licencia del modelo', written: 'Cita', works: 'Componentes de este circuito con trabajo propio', worksNote: 'Cite también estos trabajos, indicados por quienes hicieron los componentes. EEVL no comprueba las citas.', ask: 'Si usa resultados de EEVL en un trabajo académico, informe o material didáctico, cite como abajo.', remind: '¿Va a usar este resultado en un trabajo? Cite EEVL.', later: 'Ahora no', cite: 'Citar', title: 'Cómo citar', close: 'Cerrar', copy: 'Copiar', copied: '¡Copiado!', noDoi: 'DOI aún no registrado: la cita usa el enlace de la aplicación.', part: 'Aplicación de la plataforma EEVL. Si usó solo esta aplicación, cite a sus autores.', own: 'Aplicación con registro propio.', more: 'Más sobre la cita' },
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
 * quando a página não é um aplicativo conhecido. `works()` (opcional) devolve [{component, references}] do circuito aberto: os
 * trabalhos que os autores dos componentes pedem para citar. `work()` (opcional) devolve {title, work, references, date, url, component} do modelo aberto: com
 * autores ou publicação, o painel mostra primeiro o artigo e o modelo, depois o EEVL. Sem nada disso, o painel é o de sempre.
 */
export async function setupCiteButton({ before = null, parent = null, works = null, work = null } = {}) {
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
  const open = () => openDialog(findCitationEntry(currentPath(), catalog, citation, pick), citation, works, work);
  button.addEventListener('click', open);
  document.addEventListener('eevl-export', () => remind(open), { once: true });   // the page announces a figure or data file the person saved
  return button;
}

const mk = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const copy = (label, text) => {
    const b = mk('button', { type: 'button' }, label);
    b.addEventListener('click', async (e) => { e.stopPropagation(); try { await navigator.clipboard.writeText(text); b.textContent = tr('copied'); setTimeout(() => { b.textContent = label; }, 1500); } catch { /* sem área de transferência: o texto está na tela */ } });
    return b;
  };
const doiLine = (doi) => mk('p', { className: 'note' }, 'DOI: ', mk('a', { href: `https://doi.org/${encodeURI(doi).replace(/#/g, '%23')}`, target: '_blank', rel: 'noopener' }, doi));
/** O artigo ou o modelo aberto: textos do autor, sempre por textContent. */
function partSection(kind, c, notes = []) {
  const block = (name, text) => [mk('div', { className: 'row' }, mk('h4', {}, name), copy(tr('copy'), text)), mk('pre', {}, text)];
  const sec = mk('section', { className: 'works' }, mk('div', { className: 'row' }, mk('h3', {}, tr(kind)), copy('BibTeX', c.bibtex)), mk('p', { className: 'meta' }, mk('strong', {}, c.title)));
  sec.dataset.part = kind;
  sec.append(...(c.text ? block(tr('written'), c.text) : [...block('ABNT', c.abnt), ...block('APA', c.apa)]), ...notes);
  return sec;
}
/** «Componentes com trabalho próprio»: textos de quem fez o componente, sempre por textContent. */
function worksSection(list) {
  const sec = mk('section', { className: 'works' }, mk('h3', {}, tr('works')), mk('p', { className: 'note' }, tr('worksNote')));
  for (const w of list) {
    const head = mk('div', { className: 'row' }, mk('strong', {}, w.components.join(', ')), mk('span', { className: 'copies' }, copy(tr('copy'), w.text), copy('BibTeX', w.bibtex)));
    sec.append(head, mk('pre', {}, w.text));
    if (w.doi) sec.append(doiLine(w.doi));
  }
  return sec;
}

/** Pedido de citação depois da primeira figura ou arquivo de dados que a pessoa salva na visita. Não bloqueia nada, não tira o foco e some sozinho. */
function remind(open) {
  const note = Object.assign(document.createElement('div'), { className: 'eevl-cite-remind' });
  note.setAttribute('role', 'status'); note.setAttribute('data-legacy-no-translate', '');
  const action = (label, run) => { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label }); b.addEventListener('click', () => { note.remove(); run?.(); }); return b; };
  document.body.append(note);
  note.append(Object.assign(document.createElement('span'), { textContent: tr('remind') }), action(tr('cite'), open), action(tr('later')));
  const leave = () => setTimeout(() => { if (note.matches(':hover, :focus-within')) leave(); else note.remove(); }, 15000);
  leave();
}

function openDialog(entry, citation, works, work) {
  const c = buildCitation(entry, citation, new Date());
  const dlg = document.createElement('dialog');
  dlg.className = 'eevl-cite'; dlg.setAttribute('data-legacy-no-translate', '');
  dlg.setAttribute('aria-labelledby', 'eevl-cite-title');
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const block = (name, text) => `<div class="row"><h3>${name}</h3><button type="button" data-copy="${name}">${tr('copy')}</button></div><pre>${esc(text)}</pre>`;
  dlg.innerHTML = `<header><h2 id="eevl-cite-title">${tr('title')}</h2><button type="button" data-close>${tr('close')}</button></header>
    <div class="body"><p class="meta"><strong>${esc(c.title)}</strong>${c.version ? ` · v${esc(c.version)}` : ''} — ${esc(c.authors.join(', '))}</p>
    <p class="note">${tr('ask')}</p>
    <p class="note">${tr(c.own ? 'own' : 'part')} ${c.doi ? `DOI: <a href="https://doi.org/${esc(c.doi)}" target="_blank" rel="noopener">${esc(c.doi)}</a>` : tr('noDoi')}</p>
    ${block('ABNT', c.abnt)}${block('APA', c.apa)}${block('BibTeX', c.bibtex)}
    <p class="note"><a href="${esc(new URL('CITATION.md', citation.platform.repositoryUrl + '/blob/main/').href)}" target="_blank" rel="noopener">${tr('more')}</a></p></div>`;
  let used = [], parts = null;
  try {
    const own = work?.();
    parts = own ? workCitations(own) : null;
    used = citedWorks([...(parts?.references.length ? [{ component: own.component, references: parts.references }] : []), ...(works?.() ?? [])])
      .filter((w) => !parts?.paper?.doi || w.doi.toLowerCase() !== parts.paper.doi.toLowerCase());   // the paper has its own place
    if (parts?.paper || parts?.model) {
      const body = dlg.querySelector('.body'), license = own.work.license ? [mk('p', { className: 'note' }, `${tr(own.kind === 'script' ? 'scriptLicense' : 'modelLicense')}: ${own.work.license}`)] : [], { paper, model } = parts;
      const app = mk('section', { className: 'works' }, mk('h3', {}, tr('simulator'))); app.dataset.part = 'simulator'; app.append(...[...body.children].slice(0, -1));
      body.prepend(mk('p', { className: 'note' }, tr(own.kind === 'script' ? 'scriptNote' : 'partsNote')), ...(paper ? [partSection('paper', paper, paper.doi ? [doiLine(paper.doi)] : [])] : []), ...(model ? [partSection(own.kind === 'script' ? 'script' : 'model', model, license)] : []), app);
    }
  } catch (e) { console.warn('cite', e); }
  if (used.length) dlg.querySelector('.body').lastElementChild.before(worksSection(used));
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
