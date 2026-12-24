// Bibliotecas de componentes (docs/EVLIB.md): o gerenciador (instalar, criar, renomear, exportar, excluir; reordenar, copiar e remover
// componentes) e a janela «Adicionar à biblioteca». Só DOM: o catálogo (component-library/catalog.js) guarda e o aplicativo diz como um
// componente é lido. Textos vindos de bibliotecas entram por textContent; nada aqui usa innerHTML nem faz rede
// (quem baixa um link é o `fetchLink` do aplicativo, component-library/link.js, e só quando o usuário pede).
import {personLine, personName} from '../evlm/work.js';
import {LIBRARY_EXTENSION, LIBRARY_LIMITS, describeComponent, freeComponentName, identFrom, localText, moveComponent, printLibrary, putComponent, removeComponent, renameComponent, withDetails, withNameAndTitle} from '../component-library/format.js';

const mk = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== false && v !== null) n.setAttribute(k, v === true ? '' : String(v));
  n.append(...kids.filter((x) => x !== null && x !== undefined));
  return n;
};
/** Nas propriedades de uma cópia: a biblioteca tem outra versão. Nada muda sem o clique e a confirmação no próprio lugar. */
export function updateNote({tr, version, run}) {
  const box = mk('div', {class: 'lib-update', 'data-update': true}), text = mk('p', {class: 'eev-field-hint', role: 'status'}, tr('lib.updateThere', {version}));
  const b = (label, act, fn) => { const n = mk('button', {type: 'button', class: 'ce-btn', 'data-act': act}, label); n.addEventListener('click', fn); return n; };
  const start = () => { text.textContent = tr('lib.updateThere', {version}); box.replaceChildren(text, b(tr('lib.update'), 'update', ask)); };
  const ask = () => { text.textContent = tr('lib.updateAsk'); const yes = b(tr('lib.updateYes'), 'update-yes', run); box.replaceChildren(text, yes, b(tr('lib.cancel'), 'update-no', () => { start(); box.querySelector('button').focus(); })); yes.focus(); };
  start();
  return box;
}
/** O título com o texto do idioma atual trocado; um título só num idioma passa a ser o novo, sem deixar o antigo nos outros. */
const retitled = (title, lang, text) => (Object.keys(title ?? {}).filter((l) => title[l]).length > 1 ? {...title, [lang]: text} : {[lang]: text});

/**
 * @param {{tr:Function, getLang:()=>string, catalog:object, check:(text:string)=>{ok:boolean, problems:object[]}, download:(name:string, text:string)=>void,
 *   simulator:'fastsim'|'spice', say:(text:string)=>void, getOpenModel:()=>{label:string, add:()=>void}|null}} o  `check` diz se o simulador usa o componente; os que não têm modelo
 *   para `simulator` só aparecem no gerenciador, com um aviso. `groups` (palette-categories.js) são os grupos do próprio EEVL na paleta;
 *   `guideUrl`, a página de ajuda das bibliotecas.
 */
export function createLibraryPanel({tr, getLang, catalog, groups = null, fetchLink = null, guideUrl = '', simulator, check, download, say, getOpenModel}) {
  let dlg = null, addDlg = null, groupsOpen = false, open = new Set(), editing = null, confirming = null, pendingFile = null, addState = null, focusKey = null;
  const titleOf = (lib) => localText(lib?.title, getLang(), lib?.name ?? '');
  const foreign = (c) => !c.simulators.includes(simulator);
  const compTitle = (c) => localText(c.title, getLang(), c.name);
  const errorText = (e) => {
    if (e?.kind === 'invalid' && e.params?.errors) return e.params.errors.slice(0, 5).map(problemText).join('\n');
    if (e?.name === 'QuotaExceededError') return tr('lib.err.quota');
    const key = e?.kind ? `lib.err.${e.kind}` : '', t = key ? tr(key, e.params) : '';
    return t && t !== key ? t : String(e?.message ?? e);
  };
  function problemText(p) {
    const body = p.message ?? tr(`lib.err.${p.key ?? p.kind}`, p.params ?? {});
    return p.line ? tr('lib.err.line', {line: p.line, message: body}) : body;
  }
  const button = (label, act, fn, {aria, danger = false, disabled = false, key} = {}) => {
    const b = mk('button', {type: 'button', class: `ce-btn${danger ? ' is-danger' : ''}`, 'data-act': act, 'aria-label': aria, 'data-key': key}, label);
    b.disabled = disabled; b.addEventListener('click', fn); return b;
  };
  const status = (text, bad = false) => { const s = dlg?.querySelector('.lib-status'); if (!s) return; s.textContent = text ?? ''; s.hidden = !text; s.classList.toggle('fs-err', bad); s.setAttribute('role', bad ? 'alert' : 'status'); };
  /** Uma ação do gerenciador: grava, redesenha e diz o resultado; um erro fica na janela e nada muda. */
  const run = async (fn, done = '') => { try { await fn(); editing = confirming = null; render(); status(done); if (done) say(done); } catch (e) { render(); status(errorText(e), true); } };

  /** Um campo de nome no lugar do texto (renomear): Enter confirma, Esc desiste. */
  function nameForm(value, onSave, id) {
    const input = mk('input', {type: 'text', id, maxlength: LIBRARY_LIMITS.title, autocomplete: 'off', 'aria-label': tr('lib.newName')});
    input.value = value;
    const save = () => { const v = input.value.trim(); if (v) onSave(v); else input.focus(); }, cancel = () => { focusKey = `${editing}:rename`; editing = null; render(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } });
    return mk('div', {class: 'lib-form'}, input, button(tr('lib.save'), 'save', save), button(tr('lib.cancel'), 'cancel', cancel));
  }
  /** O link de um `.evlib`: baixa só com o botão, e o que chega passa pelo mesmo resumo de um arquivo. */
  function linkForm() {
    const input = mk('input', {type: 'url', id: 'lib-link', autocomplete: 'off', spellcheck: 'false', inputmode: 'url', placeholder: 'https://', 'aria-describedby': 'lib-link-hint'});
    let busy = false;
    const go = button(tr('lib.linkGet'), 'link-get', async () => {
      if (busy) return;
      if (!input.value.trim()) { input.focus(); return; }
      busy = true; go.disabled = true; status(tr('lib.linkLoading'));
      try { const r = await fetchLink(input.value); if (input.isConnected && dlg.open) offer(r.text, r.name); }
      catch (e) { if (input.isConnected) { status(errorText(e), true); go.disabled = false; input.focus(); } } finally { busy = false; }
    });
    const cancel = () => { focusKey = 'link'; editing = null; status(''); render(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } });
    return mk('section', {class: 'lib-item'}, mk('label', {for: 'lib-link'}, tr('lib.linkLabel')), mk('div', {class: 'lib-form'}, input, go, button(tr('lib.cancel'), 'link-cancel', cancel)), mk('p', {class: 'ce-hint', id: 'lib-link-hint'}, tr('lib.linkHint')));
  }
  /** Autoria (um por linha), licença e descrição no idioma atual. */
  function detailsForm(e) {
    const lib = e.library, field = (key, control) => { control.id = `lib-d-${key}`; return mk('div', {class: 'fs-field'}, mk('label', {for: control.id}, tr(`lib.d.${key}`)), control); };
    const authors = mk('textarea', {rows: 2}), license = mk('input', {type: 'text', autocomplete: 'off', maxlength: 120}), about = mk('textarea', {rows: 3, maxlength: LIBRARY_LIMITS.description});
    authors.value = lib.authors.map(personLine).join('\n'); license.value = lib.license; about.value = localText(lib.description, getLang());
    const cancel = () => { focusKey = `${e.id}:details`; editing = null; render(); };
    const save = () => { focusKey = `${e.id}:details`; run(() => catalog.edit(e.id, (l) => withDetails(l, {authors: authors.value.split('\n'), license: license.value,
      description: about.value.trim() === localText(l.description, getLang()) ? l.description : {...l.description, [getLang()]: about.value}})), tr('lib.detailsSaved')); };
    const form = mk('div', {class: 'lib-details'}, field('authors', authors), field('license', license), field('description', about), mk('p', {class: 'ce-hint'}, tr('lib.d.hint')),
      mk('div', {class: 'lib-actions'}, button(tr('lib.save'), 'details-save', save), button(tr('lib.cancel'), 'details-cancel', cancel)));
    form.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); } });
    return form;
  }
  /** A descrição de um componente, no idioma atual (o que a dica da paleta e as propriedades mostram), e o trabalho a citar, quando há. */
  function aboutForm(e, c, id) {
    const text = mk('textarea', {rows: 4, id: 'lib-about', maxlength: LIBRARY_LIMITS.description}); text.value = c.description[getLang()] ?? localText(c.description, getLang());
    const works = mk('textarea', {rows: 2, id: 'lib-works'}); works.value = c.references.join('\n');
    const cancel = () => { focusKey = `${id}:about`; editing = null; render(); };
    const save = () => { focusKey = `${id}:about`; run(() => catalog.edit(e.id, (lib) => describeComponent(lib, c.name, {description: {...c.description, [getLang()]: text.value}, references: works.value.split('\n')})), tr('lib.aboutSaved', {name: compTitle(c)})); };
    const form = mk('div', {class: 'lib-details'}, mk('div', {class: 'fs-field'}, mk('label', {for: 'lib-about'}, tr('lib.aboutLabel')), text), mk('p', {class: 'ce-hint'}, tr('lib.aboutHint')),
      mk('div', {class: 'fs-field'}, mk('label', {for: 'lib-works'}, tr('lib.worksLabel')), works), mk('p', {class: 'ce-hint'}, tr('lib.worksHint')),
      mk('div', {class: 'lib-actions'}, button(tr('lib.save'), 'about-save', save), button(tr('lib.cancel'), 'about-cancel', cancel)));
    form.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); } });
    return form;
  }
  /** Um botão que pede confirmação no próprio lugar antes de excluir. */
  const confirmButton = (label, act, id, fn, aria) => (confirming === id
    ? mk('span', {class: 'lib-confirm'}, button(tr('lib.confirm'), `${act}-yes`, fn, {danger: true, key: `${id}:yes`}), button(tr('lib.cancel'), `${act}-no`, () => { confirming = null; focusKey = id; render(); }))
    : button(label, act, () => { confirming = id; editing = null; focusKey = `${id}:yes`; render(); }, {aria, key: id}));

  function componentRow(e, c, i) {
    const r = foreign(c) ? null : check(c.text), name = compTitle(c), id = `${e.id}/${c.name}`, last = e.library.components.length - 1;
    const li = mk('li', {'data-component': c.name});
    if (editing === id) {
      li.append(nameForm(name, (v) => run(() => catalog.edit(e.id, (lib) => {
        const wanted = identFrom(v, c.name), n = wanted === c.name ? c.name : freeComponentName(lib, wanted);
        return renameComponent(lib, c.name, {name: n, title: v === n ? {} : retitled(c.title, getLang(), v)});
      }), tr('lib.renamed', {name: v})), 'lib-rename'));
      return li;
    }
    li.append(mk('span', {class: 'lib-name'}, name));
    if (name !== c.name) li.append(mk('code', {}, c.name));
    if (!r) li.append(mk('span', {class: 'ce-hint'}, tr('lib.otherSimulator')));
    else if (!r.ok) li.append(mk('span', {class: 'fs-err'}, problemText(r.problems[0] ?? {kind: 'unusable'})));
    const about = localText(c.description, getLang()); if (about) li.append(mk('span', {class: 'ce-hint', 'data-about': true}, about));
    for (const w of c.references) li.append(mk('span', {class: 'ce-hint', 'data-work': true}, tr('lib.citeWork', {work: w})));
    if (editing === `${id}:about`) { li.append(aboutForm(e, c, id)); return li; }
    const others = catalog.entries.filter((x) => x.id !== e.id && x.library);
    const bar = mk('div', {class: 'lib-actions'},
      button('↑', 'up', () => { focusKey = `${id}:up`; run(() => catalog.edit(e.id, (lib) => moveComponent(lib, c.name, -1))); }, {aria: tr('lib.up', {name}), disabled: i === 0, key: `${id}:up`}),
      button('↓', 'down', () => { focusKey = `${id}:down`; run(() => catalog.edit(e.id, (lib) => moveComponent(lib, c.name, 1))); }, {aria: tr('lib.down', {name}), disabled: i === last, key: `${id}:down`}),
      button(tr('lib.rename'), 'rename', () => { editing = id; confirming = null; focusKey = '#lib-rename'; render(); }, {aria: tr('lib.renameNamed', {name}), key: `${id}:rename`}),
      button(tr('lib.about'), 'about', () => { editing = `${id}:about`; confirming = null; focusKey = '#lib-about'; render(); }, {aria: tr('lib.aboutNamed', {name}), key: `${id}:about`}));
    if (others.length) {
      const sel = mk('select', {'data-act': 'copy', 'aria-label': tr('lib.copyNamed', {name})}, mk('option', {value: ''}, tr('lib.copyTo')), ...others.map((x) => mk('option', {value: x.id}, titleOf(x.library))));
      sel.addEventListener('change', () => { const to = sel.value; if (to) run(() => catalog.edit(to, (lib) => {
        const n = freeComponentName(lib, c.name);
        return putComponent(lib, n === c.name ? c.text : withNameAndTitle(c.text, {name: n}));
      }), tr('lib.copied', {name, library: titleOf(catalog.entries.find((x) => x.id === to)?.library)})); });
      bar.append(sel);
    }
    bar.append(confirmButton(tr('lib.remove'), 'remove', id, () => run(() => catalog.edit(e.id, (lib) => removeComponent(lib, c.name)), tr('lib.removed', {name})), tr('lib.removeNamed', {name})));
    li.append(bar);
    return li;
  }
  function libraryItem(e) {
    const lib = e.library, name = titleOf(lib) || e.id, sec = mk('section', {class: 'lib-item', 'data-library': e.id});
    if (editing === e.id) sec.append(nameForm(name, (v) => run(() => catalog.edit(e.id, (l) => ({...l, title: retitled(l.title, getLang(), v)})), tr('lib.renamed', {name: v})), 'lib-rename'));
    else sec.append(mk('h3', {}, name));
    if (!lib) {
      sec.append(mk('p', {class: 'fs-err'}, e.errors.slice(0, 3).map(problemText).join('\n')),
        mk('div', {class: 'lib-actions'}, button(tr('lib.export'), 'export', () => download(`${e.id}${LIBRARY_EXTENSION}`, e.text)), confirmButton(tr('lib.delete'), 'delete', e.id, () => run(() => catalog.remove(e.id), tr('lib.deleted', {name})), tr('lib.deleteNamed', {name}))));
      return sec;
    }
    const credits = [lib.authors.map(personName).join(', '), lib.license].filter(Boolean).join(' · ');
    sec.append(mk('p', {class: 'ce-hint'}, `${tr('lib.meta', {n: lib.components.length, version: lib.version, id: lib.id})}${credits ? ` · ${credits}` : ''}`));
    const about = localText(lib.description, getLang()); if (about) sec.append(mk('p', {class: 'ce-hint'}, about));
    const box = mk('input', {type: 'checkbox', 'data-act': 'enabled', 'data-key': `${e.id}:on`}); box.checked = e.enabled;
    box.addEventListener('change', () => { focusKey = `${e.id}:on`; run(() => catalog.setEnabled(e.id, box.checked)); });
    sec.append(mk('label', {class: 'lib-check'}, box, tr('lib.show')));
    sec.append(mk('div', {class: 'lib-actions'},
      button(tr('lib.export'), 'export', () => { download(`${lib.name}${LIBRARY_EXTENSION}`, printLibrary(lib)); status(tr('lib.exported', {name})); }, {aria: tr('lib.exportNamed', {name}), key: `${e.id}:export`}),
      button(tr('lib.rename'), 'rename', () => { editing = e.id; confirming = null; focusKey = '#lib-rename'; render(); }, {aria: tr('lib.renameNamed', {name}), key: `${e.id}:rename`}),
      button(tr('lib.details'), 'details', () => { editing = `${e.id}:details`; confirming = null; focusKey = '#lib-d-authors'; render(); }, {aria: tr('lib.detailsNamed', {name}), key: `${e.id}:details`}),
      confirmButton(tr('lib.delete'), 'delete', e.id, () => run(() => catalog.remove(e.id), tr('lib.deleted', {name})), tr('lib.deleteNamed', {name}))));
    if (editing === `${e.id}:details`) sec.append(detailsForm(e));
    const det = mk('details', {}, mk('summary', {}, tr('lib.components', {n: lib.components.length}))); det.open = open.has(e.id);
    det.addEventListener('toggle', () => { if (det.open) open.add(e.id); else open.delete(e.id); });
    det.append(lib.components.length ? mk('ul', {class: 'lib-components'}, ...lib.components.map((c, i) => componentRow(e, c, i))) : mk('p', {class: 'ce-hint'}, tr('lib.emptyLibrary')));
    sec.append(det);
    return sec;
  }
  /** Os grupos do próprio EEVL: cada um com a caixa que o mostra na paleta. */
  function groupsItem() {
    const list = groups.list(), off = list.filter((g) => !g.shown).length, box = mk('details', {class: 'lib-item lib-groups'});
    box.open = groupsOpen; box.addEventListener('toggle', () => { groupsOpen = box.open; });
    box.append(mk('summary', {}, off ? tr('groups.titleOff', {n: off}) : tr('groups.title')), mk('p', {class: 'ce-hint'}, tr('groups.hint')));
    for (const g of list) {
      const input = mk('input', {type: 'checkbox', 'data-group-id': g.id, 'data-key': `group:${g.id}`}); input.checked = g.shown;
      input.addEventListener('change', () => { focusKey = `group:${g.id}`; groups.set(g.id, input.checked); render(); });
      box.append(mk('label', {class: 'lib-check'}, input, `${g.label} (${g.count})`));
    }
    if (off) box.append(mk('div', {class: 'lib-actions'}, button(tr('groups.showAll'), 'groups-all', () => { focusKey = `group:${list[0].id}`; groups.showAll(); render(); })));
    return box;
  }
  /** Um arquivo escolhido: o resumo antes de instalar, e a escolha quando já há uma biblioteca com o mesmo id. */
  function filePreview() {
    const {name, result, text} = pendingFile, box = mk('section', {class: 'lib-item lib-file', 'data-file': name});
    const drop = () => { pendingFile = null; render(); };
    if (!result.ok) { box.append(mk('h3', {}, tr('lib.fileBad', {name})), mk('p', {class: 'fs-err', role: 'alert'}, result.errors.slice(0, 8).map(problemText).join('\n')), mk('div', {class: 'lib-actions'}, button(tr('lib.cancel'), 'file-cancel', drop))); return box; }
    const lib = result.library, other = lib.components.filter(foreign), bad = lib.components.filter((c) => !foreign(c) && !check(c.text).ok), title = titleOf(lib);
    box.append(mk('h3', {}, tr('lib.fileTitle', {name: title})),
      mk('p', {class: 'ce-hint'}, tr('lib.meta', {n: lib.components.length, version: lib.version, id: lib.id})),
      mk('p', {class: 'ce-hint'}, [lib.authors.length ? tr('lib.authors', {authors: lib.authors.map(personLine).join(', ')}) : tr('lib.noAuthors'), lib.license ? tr('lib.license', {license: lib.license}) : tr('lib.noLicense')].join(' · ')),
      mk('p', {class: 'ce-hint'}, tr('lib.notReviewed')));
    if (other.length) box.append(mk('p', {class: 'ce-hint'}, tr('lib.othersIn', {names: other.map(compTitle).join(', ')})));
    if (bad.length) box.append(mk('p', {class: 'fs-err'}, tr('lib.someUnusable', {names: bad.map(compTitle).join(', ')})));
    const go = (mode) => run(async () => { const id = await catalog.install(text, {mode, lang: getLang()}); open.add(id); pendingFile = null; }, tr('lib.installed', {name: title}));
    if (result.status === 'same') box.append(mk('p', {}, tr('lib.same')), mk('div', {class: 'lib-actions'}, button(tr('lib.close'), 'file-cancel', drop)));
    else if (result.status === 'changed') box.append(mk('p', {}, tr('lib.conflict', {installed: result.installed.library?.version ?? '?', version: lib.version})),
      mk('div', {class: 'lib-actions'}, button(tr('lib.replace'), 'file-replace', () => go('replace')), button(tr('lib.keepBoth'), 'file-copy', () => go('copy')), button(tr('lib.cancel'), 'file-cancel', drop)));
    else box.append(mk('div', {class: 'lib-actions'}, button(tr('lib.install'), 'file-install', () => go(null)), button(tr('lib.cancel'), 'file-cancel', drop)));
    return box;
  }
  function render() {
    if (!dlg) return;
    const body = dlg.querySelector('.lib-list'), scroll = body.scrollTop;
    if (!focusKey && body.contains(document.activeElement)) focusKey = document.activeElement.dataset.key ?? null;   // redrawn: the focus stays where it was
    dlg.querySelector('h2').textContent = tr('lib.title');
    dlg.querySelector('[data-act=close]').textContent = tr('lib.close');
    dlg.querySelector('.lib-hint').replaceChildren(tr(catalog.persistent ? 'lib.hint' : 'lib.sessionOnly'), ...(guideUrl ? [' ', mk('a', {href: guideUrl, target: '_blank', rel: 'noopener'}, tr('lib.guide'))] : []));
    dlg.querySelector('[data-act=file]').textContent = tr('lib.installFile');
    dlg.querySelector('[data-act=new]').textContent = tr('lib.new'); dlg.querySelector('[data-act=link]').textContent = tr('lib.installLink');
    const ctx = getOpenModel(), add = dlg.querySelector('[data-act=add-open]'); add.textContent = ctx ? tr('lib.addOpen', {name: ctx.label}) : ''; add.hidden = !ctx;
    body.replaceChildren(...(pendingFile ? [filePreview()] : []), ...(editing === '+link' ? [linkForm()] : []), ...(editing === '+new' ? [mk('section', {class: 'lib-item'}, nameForm('', (v) => run(async () => { open.add(await catalog.create(v, {lang: getLang()})); }, tr('lib.created', {name: v})), 'lib-rename'))] : []),
      ...catalog.entries.map(libraryItem), ...(catalog.entries.length || pendingFile || editing === '+new' ? [] : [mk('p', {class: 'ce-hint'}, tr('lib.none'))]), ...(groups ? [groupsItem()] : []));
    body.scrollTop = scroll;
    if (focusKey) { const k = focusKey; focusKey = null; const n = k.startsWith('#') ? dlg.querySelector(k) : dlg.querySelector(`[data-key="${CSS.escape(k)}"]`); (n?.disabled ? n.parentElement.querySelector('button:not(:disabled)') : n)?.focus(); n?.select?.(); }
  }
  function build() {
    const input = mk('input', {type: 'file', accept: LIBRARY_EXTENSION, hidden: true, id: 'lib-file'});
    input.addEventListener('change', async () => { const f = input.files?.[0]; input.value = ''; if (f) await readFile(f); });
    dlg = mk('dialog', {class: 'ce-fsearch lib-dialog', id: 'library-dialog', 'aria-labelledby': 'library-title'},
      mk('div', {class: 'ce-fsearch-head'}, mk('h2', {id: 'library-title'}), button('', 'close', () => dlg.close())),
      mk('p', {class: 'ce-hint lib-hint'}),
      mk('div', {class: 'lib-actions lib-top'}, button('', 'new', () => { editing = '+new'; confirming = null; focusKey = '#lib-rename'; render(); }), button('', 'file', () => input.click()), fetchLink ? button('', 'link', () => { editing = '+link'; confirming = pendingFile = null; status(''); focusKey = '#lib-link'; render(); }, {key: 'link'}) : mk('button', {hidden: true, 'data-act': 'link'}), button('', 'add-open', () => { const c = getOpenModel(); dlg.close(); c?.add(); }), input),
      mk('p', {class: 'lib-status ce-hint', role: 'status', hidden: true}), mk('div', {class: 'lib-list'}));
    dlg.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) e.preventDefault(); });
    dlg.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); readFile(f); } });
    dlg.addEventListener('close', () => { editing = confirming = pendingFile = null; });
    document.body.append(dlg);
  }
  async function readFile(f) {
    if (f.size > LIBRARY_LIMITS.bytes) { pendingFile = {name: f.name, text: '', result: {ok: false, errors: [{key: 'tooBig', params: {mb: LIBRARY_LIMITS.bytes / 1048576}}]}}; render(); return; }
    offer(await f.text(), f.name);
  }
  /** Mostra o resumo de um `.evlib` para o usuário confirmar; nada é instalado sozinho. */
  function offer(text, name) {
    if (!dlg) build();
    pendingFile = {name, text, result: catalog.check(text, {lang: getLang()})}; editing = confirming = null;
    status(''); render(); if (!dlg.open) dlg.showModal();
  }

  /* ---------- «Adicionar à biblioteca» ---------- */
  function buildAdd() {
    const field = (id, control) => mk('div', {class: 'fs-field'}, mk('label', {for: id}), control);
    addDlg = mk('dialog', {class: 'ce-fsearch lib-dialog', id: 'library-add', 'aria-labelledby': 'library-add-title'},
      mk('h2', {id: 'library-add-title'}),
      field('lib-add-name', mk('input', {type: 'text', id: 'lib-add-name', autocomplete: 'off', maxlength: LIBRARY_LIMITS.title})),
      field('lib-add-to', mk('select', {id: 'lib-add-to'})),
      field('lib-add-new', mk('input', {type: 'text', id: 'lib-add-new', autocomplete: 'off', maxlength: LIBRARY_LIMITS.title})),
      mk('label', {class: 'lib-check', id: 'lib-add-replace-row', hidden: true}, mk('input', {type: 'checkbox', id: 'lib-add-replace'}), mk('span')),
      mk('p', {class: 'fs-err', role: 'alert', id: 'lib-add-error', hidden: true}),
      mk('div', {class: 'lib-actions lib-foot'}, button('', 'add-cancel', () => addDlg.close()), button('', 'add-ok', confirmAdd)));
    document.body.append(addDlg);
    for (const id of ['lib-add-name', 'lib-add-to']) addDlg.querySelector(`#${id}`).addEventListener('input', syncAdd);
    for (const id of ['lib-add-name', 'lib-add-new']) addDlg.querySelector(`#${id}`).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmAdd(); } });
  }
  const $a = (id) => addDlg.querySelector(`#${id}`);
  const addError = (t) => { $a('lib-add-error').textContent = t; $a('lib-add-error').hidden = !t; };
  const addTarget = () => catalog.entries.find((e) => e.id === $a('lib-add-to').value) ?? null;
  function syncAdd() {
    const target = addTarget(), name = identFrom($a('lib-add-name').value, addState.name);
    $a('lib-add-new').parentElement.hidden = !!target;
    const same = target?.library.components.find((c) => c.name === name);
    $a('lib-add-replace-row').hidden = !same;
    if (same) $a('lib-add-replace-row').querySelector('span').textContent = tr('lib.replaceComponent', {name: compTitle(same)});
    addError('');
  }
  /** `make(name, title)` escreve o bloco do componente; `name` é o nome dele hoje (chave) e `title`, os textos que já tem. */
  function openAdd({name, title = {}, make}) {
    if (!addDlg) buildAdd();
    addState = {name: identFrom(name), title, make};
    $a('library-add-title').textContent = tr('lib.addTitle');
    for (const [id, key] of [['lib-add-name', 'lib.componentName'], ['lib-add-to', 'lib.library'], ['lib-add-new', 'lib.newLibraryName']]) addDlg.querySelector(`label[for=${id}]`).textContent = tr(key);
    addDlg.querySelector('[data-act=add-cancel]').textContent = tr('lib.cancel'); addDlg.querySelector('[data-act=add-ok]').textContent = tr('lib.add');
    const libs = catalog.entries.filter((e) => e.library), sel = $a('lib-add-to'), last = sel.value;
    sel.replaceChildren(...libs.map((e) => mk('option', {value: e.id}, titleOf(e.library))), mk('option', {value: ''}, tr('lib.newOption')));
    sel.value = libs.some((e) => e.id === last) ? last : libs[0]?.id ?? '';
    $a('lib-add-name').value = localText(title, getLang(), name); $a('lib-add-new').value = ''; $a('lib-add-replace').checked = false;
    syncAdd(); addDlg.showModal(); (libs.length ? $a('lib-add-name') : $a('lib-add-new')).focus();
  }
  async function confirmAdd() {
    const shown = $a('lib-add-name').value.trim(), target = addTarget(), newName = $a('lib-add-new').value.trim();
    if (!shown) { addError(tr('lib.err.needName')); $a('lib-add-name').focus(); return; }
    if (!target && !newName) { addError(tr('lib.err.needLibrary')); $a('lib-add-new').focus(); return; }
    const name = identFrom(shown, addState.name), replace = $a('lib-add-replace').checked;
    if (target?.library.components.some((c) => c.name === name) && !replace) { addError(tr('lib.err.nameTaken')); return; }
    let id = target?.id, created = null;
    try {
      const make = (libraryId) => addState.make(name, shown === name ? {} : retitled(addState.title, getLang(), shown), libraryId);
      if (!id) { make(null); id = created = await catalog.create(newName, {lang: getLang()}); }   // o componente é escrito antes: um modelo que não serve não deixa uma biblioteca vazia
      const text = make(id);
      await catalog.edit(id, (lib) => putComponent(lib, text, {replace}));
      addDlg.close(); say(tr('lib.added', {name: shown, library: titleOf(catalog.entries.find((e) => e.id === id)?.library)}));
    } catch (e) { if (created) await catalog.remove(created).catch(() => {}); addError(errorText(e)); }
  }
  catalog.subscribe(() => { if (dlg?.open && !editing && !confirming) render(); });
  return {
    open() { if (!dlg) build(); status(''); render(); if (!dlg.open) dlg.showModal(); },
    offer, openAdd, problemText,
    refreshLabels() { if (dlg?.open) render(); },
  };
}
