/**
 * As bibliotecas instaladas, lidas (docs/EVLIB.md): junta o armazenamento (store.js) ao formato (format.js) e serve a paleta e o
 * gerenciador de qualquer simulador. Nada aqui conhece blocos nem DOM.
 *
 *   const catalog = createLibraryCatalog({store})
 *   await catalog.load(); catalog.entries       [{id, enabled, library, errors, text}] na ordem do usuário
 *   await catalog.create(title, {lang})         -> id
 *   await catalog.edit(id, (library) => library)   grava a biblioteca que a função devolve
 *   catalog.check(text, {lang})                 -> {ok, library, errors, status: 'new'|'same'|'changed', installed}
 *   await catalog.install(text, {mode, lang})   mode 'replace' (a de mesmo id) ou 'copy' (com id novo) quando status é 'changed'
 *   catalog.newerThan(origin, hashOf)           -> {entry, component} quando a biblioteca tem outra versão do que foi copiado
 *   await catalog.setEnabled(id, on), catalog.remove(id); catalog.subscribe(fn)
 * @module component-library/catalog
 */
import { parseLibrary, printLibrary, newLibrary, freeId } from './format.js';

export const RESERVED_PREFIX = 'eevl.';
export class LibraryError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }

export function createLibraryCatalog({ store }) {
  let entries = [], loading = null, again = false;
  const parsed = new Map(), listeners = new Set();
  const read = (r) => {
    let p = parsed.get(r.id);
    if (p?.text !== r.text) { const { library, errors } = parseLibrary(r.text); p = { text: r.text, library, errors }; parsed.set(r.id, p); }
    return { id: r.id, enabled: r.enabled !== false, order: r.order ?? 0, ...p };
  };
  async function load() {
    if (loading) { again = true; return loading; }
    loading = (async () => { do { again = false; entries = (await store.list()).map(read); } while (again); })();
    try { await loading; } finally { loading = null; }
    for (const f of listeners) f(entries);
    return entries;
  }
  store.subscribe(() => { load().catch((e) => console.warn('libraries', e)); });
  const nextOrder = () => entries.reduce((n, e) => Math.max(n, e.order), 0) + 1;
  const change = async (id, fn) => { await store.change(id, fn); await load(); };
  /** O que gravar tem de poder ser lido de volta: um texto que o leitor recusa nunca entra no lugar de um bom. */
  const textFor = (library) => { const text = printLibrary(library), r = parseLibrary(text); if (!r.ok) throw new LibraryError('invalid', { errors: r.errors }); return text; };
  const check = (text, { lang } = {}) => {
    const r = parseLibrary(text, { lang });
    if (!r.ok) return { ...r, status: 'invalid', installed: null };
    if (r.library.id.startsWith(RESERVED_PREFIX)) return { ok: false, library: null, status: 'invalid', installed: null, errors: [{ code: 'L', key: 'reserved', line: 1, params: { id: r.library.id } }] };
    const installed = entries.find((e) => e.id === r.library.id) ?? null;
    return { ...r, installed, status: !installed ? 'new' : installed.library && printLibrary(installed.library) === printLibrary(r.library) ? 'same' : 'changed' };
  };
  return {
    get entries() { return entries; },
    get persistent() { return store.persistent; },
    load, check,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async create(title, { lang } = {}) {
      const library = newLibrary(title, { lang, taken: entries.map((e) => e.id) }), text = textFor(library), order = nextOrder();
      await change(library.id, (r) => { if (r) throw new LibraryError('exists', { id: library.id }); return { text, enabled: true, order }; });
      return library.id;
    },
    async edit(id, fn) {
      await change(id, (r) => {
        if (!r) throw new LibraryError('gone', { id });
        const { library, errors } = parseLibrary(r.text);
        if (!library) throw new LibraryError('invalid', { errors });
        return { ...r, text: textFor(fn(library)) };
      });
    },
    async install(text, { mode = null, lang } = {}) {
      const c = check(text, { lang });
      if (!c.ok) throw new LibraryError('invalid', { errors: c.errors });
      if (c.status === 'same') return c.library.id;
      if (c.status === 'changed' && mode !== 'replace' && mode !== 'copy') throw new LibraryError('conflict', { id: c.library.id });
      const library = c.status === 'changed' && mode === 'copy' ? { ...c.library, id: freeId(c.library.id, entries.map((e) => e.id)) } : c.library;
      const order = nextOrder(), kept = textFor(library);
      await change(library.id, (r) => ({ ...(r ?? { enabled: true, order }), text: kept }));
      return library.id;
    },
    /** O componente de que uma cópia veio (`origin`: {library, component, sha256}), quando a biblioteca instalada o tem com outro conteúdo; senão null. */
    newerThan(origin, hashOf) {
      const e = entries.find((x) => x.id === origin?.library), component = e?.library?.components.find((c) => c.name === origin.component);
      if (!component || !origin.sha256) return null;
      const sha256 = hashOf(component.text);
      return sha256 && sha256 !== origin.sha256 ? { entry: e, component } : null;
    },
    setEnabled: (id, on) => change(id, (r) => (r ? { ...r, enabled: !!on } : undefined)),
    remove: (id) => change(id, () => null),
  };
}
