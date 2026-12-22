// Filtro e categorias recolhíveis da paleta dos editores de diagrama (classes .fs-cat, .ce-pal; ids #palette-search, #palette-none, #cats-toggle).
// O aplicativo fornece o estado (`catState`, mutável), a persistência e as funções de texto; aqui há só a lógica de DOM.
import {strokeIcon} from './icons.js?v=1.1.183';

const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * @param {{$:(sel:string)=>Element, tr:Function, getCatState:()=>Object<string,boolean>, saveCats:()=>void,
 *   aliasMatches:(type:string,q:string,fold:Function)=>boolean}} o  `getCatState` devolve o objeto atual (o aplicativo pode recriá-lo).
 */
export function createPaletteCategories({$, tr, getCatState, saveCats, aliasMatches}) {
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
      sec.hidden = !any; shown += any;
    }
    $('#palette-none').hidden = shown > 0;
    applyCats();
  }
  function toggleAllCats() {
    const open = anyOpen(), state = getCatState();
    for (const s of cats()) state[s.dataset.cat] = open;
    saveCats(); applyCats();
  }
  return {applyCats, filterPalette, toggleAllCats};
}
