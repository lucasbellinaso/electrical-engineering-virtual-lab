// Filtro e categorias recolhíveis da paleta dos editores de diagrama (classes .fs-cat, .ce-pal; ids #palette-search, #palette-none, #cats-toggle).
// O aplicativo fornece o estado (`catState`, mutável), a persistência e as funções de texto; aqui há só a lógica de DOM.
import {strokeIcon} from './icons.js?v=1.1.183';

const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * @param {{$:(sel:string)=>Element, tr:Function, getCatState:()=>Object<string,boolean>, saveCats:()=>void,
 *   aliasMatches:(type:string,q:string,fold:Function)=>boolean}} o  `getCatState` devolve o objeto atual (o aplicativo pode recriá-lo).
 *
 * `groups` ({store, key}, opcional): grupos do próprio EEVL que o usuário esconde da paleta («Mostrar na paleta», na janela Bibliotecas). Só a
 * paleta muda: os tipos continuam registrados, e um circuito que os usa abre e simula igual. A busca ainda acha o que está escondido.
 */
export function createPaletteCategories({$, tr, getCatState, saveCats, aliasMatches, groups: saved = null}) {
  const isGroup = (id) => !id.startsWith('lib:') && id !== 'submodels';   // as bibliotecas têm a própria caixa; os submodelos são do circuito
  let hidden = new Set();
  try { const list = JSON.parse(saved?.store.get(saved.key) ?? '[]'); if (Array.isArray(list)) hidden = new Set(list.filter((x) => typeof x === 'string')); } catch { /* tudo à mostra */ }
  const isHidden = (id) => isGroup(id) && hidden.has(id);
  const saveHidden = () => { saved?.store.set(saved.key, JSON.stringify([...hidden])); filterPalette(); };
  const groups = {
    list: () => [...cats()].filter((s) => isGroup(s.dataset.cat)).map((s) => ({id: s.dataset.cat, label: s.querySelector('.fs-cat-name').textContent, count: s.querySelectorAll('.ce-pal').length, shown: !hidden.has(s.dataset.cat)})),
    set(id, on) { if (on) hidden.delete(id); else hidden.add(id); saveHidden(); },
    showAll() { hidden.clear(); saveHidden(); },
  };
  /** Num grupo escondido que a busca trouxe: o aviso e o botão que o traz de volta. */
  function hiddenNote(sec, on) {
    let note = sec.querySelector('.fs-cat-off');
    if (!on) { note?.remove(); return; }
    if (note) return;
    note = document.createElement('p'); note.className = 'fs-cat-off';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ce-btn'; b.textContent = tr('groups.showThis');
    b.addEventListener('click', () => { groups.set(sec.dataset.cat, true); $('#palette-search').focus(); });
    note.append(tr('groups.hiddenHere'), ' ', b); sec.querySelector('h3').after(note);
  }
  const cats = () => document.querySelectorAll('.fs-cat');
  const anyOpen = () => [...cats()].some((s) => !getCatState()[s.dataset.cat]);
  /** Categorias fechadas escondem a lista; durante a busca toda categoria com resultados fica aberta (o estado salvo não muda). */
  function applyCats() {
    const state = getCatState();
    const searching = $('#palette-search').value.trim() !== '';
    for (const sec of cats()) {
      const closed = !searching && !!state[sec.dataset.cat], b = sec.querySelector('.fs-cat-btn');
      sec.querySelector('.ce-palette-list').hidden = closed; b.setAttribute('aria-expanded', String(!closed)); sec.classList.toggle('is-closed', closed);
      b.firstElementChild.replaceChildren(strokeIcon(closed ? 'chevron-right' : 'chevron-down', {className: 'ce-ficon'}));
    }
    $('#cats-toggle').dataset.state = anyOpen() ? 'open' : 'closed';
  }
  /** Filtro opcional (sem acento nem caixa): nome mostrado, id do tipo, apelidos ou nome da categoria. */
  function filterPalette() {
    const q = fold($('#palette-search').value.trim());
    let shown = 0;
    for (const sec of cats()) {
      let any = 0;
      for (const b of sec.querySelectorAll('.ce-pal')) { const hit = !q || fold(b.textContent).includes(q) || fold(b.dataset.type).includes(q) || aliasMatches(b.dataset.type, q, fold) || fold(sec.querySelector('.fs-cat-name')?.textContent ?? tr('cat.' + sec.dataset.cat)).includes(q); b.hidden = !hit; if (hit) any++; }
      const off = isHidden(sec.dataset.cat); hiddenNote(sec, off && !!q && any > 0);
      if (off && !q) any = 0;
      sec.hidden = !any; shown += any;
    }
    $('#palette-none').hidden = shown > 0; $('#palette-none').textContent = tr(q || !hidden.size ? 'paletteNone' : 'groups.allHidden');
    applyCats();
  }
  function toggleAllCats() {
    const open = anyOpen(), state = getCatState();
    for (const s of cats()) state[s.dataset.cat] = open;
    saveCats(); applyCats();
  }
  return {applyCats, filterPalette, toggleAllCats, groups};
}
