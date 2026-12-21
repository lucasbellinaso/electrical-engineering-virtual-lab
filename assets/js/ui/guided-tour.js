// Tutorial guiado (spotlight): motor genérico. Recebe passos e um adaptador do aplicativo; não importa nenhum aplicativo.
// O halo é decorativo (aria-hidden, pointer-events:none): o usuário continua podendo clicar em qualquer parte; o popover é a única parte focável.
// Texto por nós DOM (guided-tour-text.js), nunca innerHTML. Estilo em assets/css/guided-tour.css. Plano: docs/FASTSIM-PLANO-MELHORIAS.md (Item 1).
import {
  placePopover, unionRect, padRect, toRect, resolveStepIndex, clampIndex, validateSteps,
  parseRecord, serializeRecord, reduceRecord,
} from './guided-tour-core.js?v=1.1.138';
import { renderText } from './guided-tour-text.js?v=1.1.138';

/** Textos do próprio motor (em inglês); o aplicativo os traduz por `tr('gt.<nome>')` no seu dicionário. */
export const ENGINE_LABELS = {
  'gt.label': 'Guided tour', 'gt.prev': 'Back', 'gt.next': 'Next', 'gt.finish': 'Finish', 'gt.pause': 'Pause tutorial',
  'gt.close': 'Close', 'gt.skip': 'Skip tutorial', 'gt.skipAsk': 'Do not show the invitation again', 'gt.skipOk': 'Skip',
  'gt.cancel': 'Cancel', 'gt.step': 'Step {n} of {total}', 'gt.announce': 'Step {n} of {total}: {title}', 'gt.doit': 'Do it for me',
  'gt.done': 'Done ✓', 'gt.already': 'You already did this', 'gt.hidden': 'This part is not visible right now', 'gt.failed': 'That did not work. Try again or do this step yourself',
};

const fmt = (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && k in p ? String(p[k]) : m));
const visible = (el) => !!el && (el.getClientRects?.().length ?? 1) > 0;

/**
 * @param o.steps      passos (validados por validateSteps)
 * @param o.adapter    {ctx?, isPhone?(), showView?(view, step), ensure?(requires, step), events?: {subscribe(name, cb) → unsubscribe},
 *                      isDone?(event), phoneQuery?: MediaQueryList, insets?()}
 * @param o.tr         `(chave, params) => texto`; devolve a chave se faltar (como o `tr` dos aplicativos)
 * @param o.renderMath `(tex, doc) => Node` (KaTeX por DOM, trust:false); opcional
 * @param o.store      {get(k), set(k, v)} (ex.: safeStore de editor-prefs.js); `o.storageKey`, `o.version`, `o.path`
 * @param o.onClose    `(status) => void` ao fechar por qualquer motivo ('paused'|'skipped'|'done')
 */
export function createTour(o) {
  const doc = o.doc || document, win = o.win || window;
  const steps = o.steps, adapter = o.adapter || {};
  const problems = validateSteps(steps, o.validate);
  if (problems.length) throw new Error(`Passos do tutorial inválidos: ${problems.join('; ')}`);
  const version = o.version ?? 1, waitMs = o.waitMs ?? 1500, now = o.now || (() => new Date().toISOString());
  const ctx = adapter.ctx;
  const log = o.log || ((...a) => console.warn('[tour]', ...a));
  let path = o.path || 'build';
  /** O aplicativo pode mudar o caminho depois (ex.: «Só ver a tela»): vale o que o adaptador diz, não só o recebido ao abrir. */
  const currentPath = () => adapter.path || path;

  const t = (key, params) => {
    const v = o.tr ? o.tr(key, params) : key;
    return v && v !== key ? v : fmt(ENGINE_LABELS[key] ?? key, params);
  };

  // ------------------------------------------------------------ estado
  let open = false, index = 0, seq = 0, phoneAtShow = false, opener = null;
  let targets = [], haloRect = null, doneForStep = false, unsubEvent = null, clickCleanup = null, observers = [], raf = 0, destroyed = false;
  let ui = null;

  const loadRecord = () => (o.store && o.storageKey ? parseRecord(o.store.get(o.storageKey)) : null);
  const saveRecord = (action, extra = {}) => {
    if (!o.store || !o.storageKey) return;
    const next = reduceRecord(loadRecord(), action, { version, stepId: steps[index]?.id || '', path: currentPath(), now: now(), ...extra });
    o.store.set(o.storageKey, serializeRecord(next));
  };

  // ------------------------------------------------------------ DOM
  function build() {
    const root = doc.createElement('div'); root.className = 'gt-root';
    const halo = doc.createElement('div'); halo.className = 'gt-halo'; halo.setAttribute('aria-hidden', 'true'); halo.hidden = true;
    const pop = doc.createElement('div'); pop.className = 'gt-pop'; pop.setAttribute('role', 'dialog'); pop.tabIndex = -1;
    pop.setAttribute('aria-label', t('gt.label'));
    const head = doc.createElement('div'); head.className = 'gt-head';
    const count = doc.createElement('span'); count.className = 'gt-count';
    const x = btn('gt-x', '✕', t('gt.close'), () => pause());
    head.append(count, x);
    const title = doc.createElement('h2'); title.className = 'gt-title'; title.id = `gt-title-${uid}`;
    const body = doc.createElement('div'); body.className = 'gt-body'; body.id = `gt-body-${uid}`;
    const note = doc.createElement('p'); note.className = 'gt-note';
    const progress = doc.createElement('div'); progress.className = 'gt-progress'; progress.setAttribute('role', 'progressbar');
    const bar = doc.createElement('span'); progress.appendChild(bar);
    const actions = doc.createElement('div'); actions.className = 'gt-actions';
    const prev = btn('gt-prev', '', '', () => go(index - 1));
    const doit = btn('gt-doit', '', '', () => doItForMe());
    const next = btn('gt-next gt-primary', '', '', () => (index >= steps.length - 1 ? finish() : go(index + 1)));
    const skip = btn('gt-skip', '', '', () => askSkip(true));
    actions.append(prev, doit, next);
    const skipRow = doc.createElement('div'); skipRow.className = 'gt-skiprow'; skipRow.hidden = true;
    const lab = doc.createElement('label'); const cb = doc.createElement('input'); cb.type = 'checkbox'; cb.checked = true;
    const labText = doc.createElement('span'); lab.append(cb, labText);
    const ok = btn('gt-skipok', '', '', () => skipTour(cb.checked));
    const cancel = btn('gt-skipcancel', '', '', () => askSkip(false));
    skipRow.append(lab, ok, cancel);
    pop.append(head, title, body, note, progress, actions, skip, skipRow);
    pop.setAttribute('aria-labelledby', title.id); pop.setAttribute('aria-describedby', body.id);
    const live = doc.createElement('div'); live.className = 'gt-live'; live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status');
    root.append(halo, pop, live);
    return { root, halo, pop, count, title, body, note, progress, bar, prev, doit, next, skip, skipRow, cb, labText, ok, cancel, live };
  }
  const uid = Math.random().toString(36).slice(2, 8);
  function btn(cls, text, label, fn) {
    const b = doc.createElement('button'); b.type = 'button'; b.className = cls; if (text) b.textContent = text;
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    return b;
  }

  // ------------------------------------------------------------ alvos
  function resolveRaw(step) {
    const phone = !!adapter.isPhone?.();
    const spec = (phone && step.phone?.target !== undefined) ? step.phone.target : step.target;
    if (spec === undefined || spec === null) return [];
    let list;
    if (typeof spec === 'function') {
      let r; try { r = spec(ctx); } catch (e) { log('target falhou', step.id, e); r = null; }
      list = Array.isArray(r) ? r : [r];
    } else list = (Array.isArray(spec) ? spec : [spec]).map((s) => { try { return doc.querySelector(s); } catch { return null; } });
    return list.filter(Boolean);
  }
  const rectOf = (x) => (typeof x.getBoundingClientRect === 'function' ? (visible(x) ? x.getBoundingClientRect() : null) : toRect(x));
  function measure() {
    const rects = targets.map(rectOf).filter((r) => r && r.width > 0 && r.height > 0);
    return rects.length ? unionRect(rects) : null;
  }
  function waitForTarget(step, token) {
    return new Promise((resolve) => {
      const check = () => { targets = resolveRaw(step); return targets.length ? measure() : null; };
      const first = check();
      if (first || step.target === undefined) { resolve(first); return; }
      let timer = 0, mo = null;
      const end = (r) => { win.clearTimeout(timer); mo?.disconnect(); resolve(r); };
      mo = new (win.MutationObserver || MutationObserver)(() => { if (token !== seq) return end(null); const r = check(); if (r) end(r); });
      mo.observe(doc.body, { childList: true, subtree: true, attributes: true });
      timer = win.setTimeout(() => end(check()), waitMs);
    });
  }

  // ------------------------------------------------------------ posicionamento
  function viewport() {
    const vv = win.visualViewport;
    return { width: vv?.width ?? win.innerWidth, height: vv?.height ?? win.innerHeight, left: vv?.offsetLeft ?? 0, top: vv?.offsetTop ?? 0 };
  }
  function reposition() {
    raf = 0;
    if (!open || !ui) return;
    const step = steps[index], phone = !!adapter.isPhone?.();
    if (phone !== phoneAtShow) { go(index, { keepFocus: true }); return; }
    const vp = viewport();
    const rect = targets.length ? measure() : null;
    const pad = 4;
    if (rect) {
      const h = padRect(rect, pad);
      ui.halo.hidden = false;
      const s = ui.halo.style;
      s.setProperty('left', `${h.left}px`); s.setProperty('top', `${h.top}px`);
      s.setProperty('width', `${h.width}px`); s.setProperty('height', `${h.height}px`);
      haloRect = h;
    } else { ui.halo.hidden = true; haloRect = null; }
    // Medida natural do popover (sem limitar a altura anterior).
    const ps = ui.pop.style;
    ps.setProperty('max-height', 'none');
    const natural = { width: ui.pop.offsetWidth, height: ui.pop.offsetHeight };
    const ins = adapter.insets?.() || {};
    const place = placePopover(haloRect, natural, { width: vp.width, height: vp.height },
      { prefer: step.prefer || 'bottom', insets: ins, sheet: phone });
    ps.setProperty('left', `${vp.left + place.left}px`); ps.setProperty('top', `${vp.top + place.top}px`);
    ps.setProperty('width', place.width ? `${place.width}px` : '');
    ps.setProperty('max-height', `${place.height}px`);
    ui.pop.dataset.side = place.side;
  }
  const schedule = () => { if (!raf && open) raf = win.requestAnimationFrame(reposition); };
  function observe() {
    unobserve();
    const add = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); observers.push(() => target.removeEventListener(type, fn, opts)); };
    add(win, 'resize', schedule); add(win, 'scroll', schedule, true);
    if (win.visualViewport) { add(win.visualViewport, 'resize', schedule); add(win.visualViewport, 'scroll', schedule); }
    add(doc, 'transitionend', schedule, true);
    if (adapter.phoneQuery?.addEventListener) add(adapter.phoneQuery, 'change', schedule);
    if (win.ResizeObserver) {
      const ro = new win.ResizeObserver(schedule);
      targets.forEach((x) => { if (x.nodeType === 1) ro.observe(x); });
      ro.observe(ui.pop);
      observers.push(() => ro.disconnect());
    }
  }
  function unobserve() { observers.forEach((f) => f()); observers = []; if (raf) { win.cancelAnimationFrame(raf); raf = 0; } }

  // ------------------------------------------------------------ passo
  function stepText(step, field) {
    const phone = adapter.isPhone?.();
    if (phone && field === 'text') { const k = `tour.${step.id}.phone`, v = t(k); if (v !== k) return v; }
    return t(`tour.${step.id}.${field}`);
  }
  function setNote(kind) {
    ui.note.textContent = kind ? t(`gt.${kind}`) : '';
    ui.note.hidden = !kind;
    ui.note.dataset.kind = kind || '';
  }
  function markDone() {
    if (doneForStep) return;
    doneForStep = true; setNote('done'); ui.live.textContent = t('gt.done'); schedule();
  }
  function listenAdvance(step) {
    unlisten();
    if (!step.advanceOn) return;
    if (step.advanceOn === 'click') {
      const fns = targets.filter((x) => x.nodeType === 1).map((el) => { const f = () => markDone(); el.addEventListener('click', f, true); return () => el.removeEventListener('click', f, true); });
      clickCleanup = () => fns.forEach((f) => f());
    } else if (adapter.events?.subscribe) {
      if (adapter.isDone?.(step.advanceOn)) { doneForStep = true; setNote('already'); }
      unsubEvent = adapter.events.subscribe(step.advanceOn, () => markDone());
    }
  }
  function unlisten() { unsubEvent?.(); unsubEvent = null; clickCleanup?.(); clickCleanup = null; }

  async function go(i, { keepFocus = false } = {}) {
    const n = clampIndex(i, steps.length);
    if (n === null || destroyed) return;
    const token = ++seq;
    index = n; open = true;
    unlisten(); unobserve();
    const step = steps[n];
    doneForStep = false;
    const phone = !!adapter.isPhone?.();
    phoneAtShow = phone;
    if (!ui) { ui = build(); doc.body.appendChild(ui.root); doc.addEventListener('keydown', onKey, true); }
    askSkip(false);
    try {
      const view = phone && step.phone?.view !== undefined ? step.phone.view : step.view;
      if (phone && view) await adapter.showView?.(view, step);
      if (step.before) await step.before(ctx, { phone });
      if (step.requires) await adapter.ensure?.(step.requires, step);
    } catch (e) { log('preparação do passo falhou', step.id, e); }
    if (token !== seq || destroyed) return;
    const rect = await waitForTarget(step, token);
    if (token !== seq || destroyed) return;
    if (!rect && step.target !== undefined) log('alvo ausente ou oculto', step.id);
    render(step, !!rect);
    mount();
    listenAdvance(step);
    observe();
    saveRecord('progress');
    reposition();
    if (!keepFocus) ui.pop.focus({ preventScroll: true });
  }
  function render(step, hasTarget) {
    ui.title.textContent = stepText(step, 'title');
    ui.body.replaceChildren(renderText(stepText(step, 'text'), doc, { tr: o.tr ? (k) => o.tr(k) : undefined, renderMath: o.renderMath }));
    if (typeof step.extra === 'function') {
      try { const node = step.extra({ doc, ctx, t, step, next: () => go(index + 1), close: (status) => (status === 'done' ? finish() : pause()), refresh: schedule }); if (node) { const box = doc.createElement('div'); box.className = 'gt-extra'; box.appendChild(node); ui.body.appendChild(box); } }
      catch (e) { log('extra falhou', step.id, e); }
    }
    if (step.learnMore) {
      const a = typeof step.learnMore === 'function' ? step.learnMore(ctx) : step.learnMore;
      if (a?.href) {
        const link = doc.createElement('a'); link.href = a.href; link.target = '_blank'; link.rel = 'noopener';
        link.textContent = a.labelKey ? t(a.labelKey) : (a.label || a.href); link.className = 'gt-more';
        const p = doc.createElement('p'); p.className = 'gt-morep'; p.appendChild(link); ui.body.appendChild(p);
      }
    }
    const n = index + 1, total = steps.length;
    ui.count.textContent = t('gt.step', { n, total });
    ui.progress.setAttribute('aria-valuemin', '1'); ui.progress.setAttribute('aria-valuemax', String(total));
    ui.progress.setAttribute('aria-valuenow', String(n)); ui.progress.setAttribute('aria-valuetext', t('gt.step', { n, total }));
    ui.bar.style.setProperty('width', `${(n / total) * 100}%`);
    ui.prev.textContent = t('gt.prev'); ui.prev.disabled = index === 0;
    ui.next.textContent = t(index >= total - 1 ? 'gt.finish' : 'gt.next');
    ui.doit.textContent = t('gt.doit'); ui.doit.hidden = typeof step.doIt !== 'function';
    ui.skip.textContent = t('gt.skip');
    ui.labText.textContent = t('gt.skipAsk'); ui.ok.textContent = t('gt.skipOk'); ui.cancel.textContent = t('gt.cancel');
    ui.pop.querySelector('.gt-x').setAttribute('aria-label', t('gt.pause'));
    ui.pop.setAttribute('aria-label', t('gt.label'));
    setNote(hasTarget || step.target === undefined ? (doneForStep ? 'already' : '') : 'hidden');
    ui.live.textContent = t('gt.announce', { n, total, title: ui.title.textContent });
    ui.root.classList.toggle('gt-phone', !!adapter.isPhone?.());
  }
  /** Moves the overlay into `adapter.mountPoint()` (an open modal dialog makes everything outside it inert, popover included); body otherwise. */
  function mount() {
    const host = adapter.mountPoint?.() || doc.body;
    if (ui.root.parentNode !== host) host.appendChild(ui.root);
  }
  async function doItForMe() {
    const step = steps[index], token = seq;
    if (typeof step.doIt !== 'function') return;
    let result;
    try { result = await step.doIt(ctx); } catch (e) { log('«fazer por mim» falhou', step.id, e); result = false; }
    // Se o usuário avançou (ou o passo foi refeito) enquanto a ação rodava, o resultado não pertence ao passo que está na tela.
    if (token !== seq || destroyed || !open) return;
    // `false` = a ação não chegou ao resultado (tempo esgotado, erro): o passo não conta como feito.
    if (result === false) { log('«fazer por mim» sem resultado', step.id); setNote('failed'); ui.live.textContent = t('gt.failed'); return; }
    markDone();
    // O alvo pode ter mudado de lugar depois da ação.
    targets = resolveRaw(step); schedule();
  }
  function askSkip(show) { if (ui) { ui.skipRow.hidden = !show; ui.skip.hidden = show; if (show) ui.ok.focus(); else if (!ui.skip.hidden) { /* mantém o foco */ } } }

  // ------------------------------------------------------------ fechamento
  function teardown() {
    seq++; open = false;
    unlisten(); unobserve();
    doc.removeEventListener('keydown', onKey, true);
    ui?.root.remove(); ui = null; targets = []; haloRect = null;
    const el = opener; opener = null;
    if (el && el.isConnected && typeof el.focus === 'function') el.focus({ preventScroll: true });
  }
  function close(status, action) {
    if (!open) return;
    saveRecord(action);
    teardown();
    o.onClose?.(status);
  }
  function pause() { close('paused', 'pause'); }
  function finish() { close('done', 'finish'); }
  function skipTour(dontInvite = true) {
    if (!open) return;
    if (!dontInvite) { saveRecord('pause'); teardown(); o.onClose?.('paused'); return; }
    close('skipped', 'skip');
  }
  function onKey(e) {
    if (!open || !ui) return;
    if (e.key === 'Escape') { e.preventDefault(); pause(); return; }
    const inside = ui.pop.contains(e.target);
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
    if (inside && !typing && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowRight') { e.preventDefault(); index >= steps.length - 1 ? finish() : go(index + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
    }
  }

  return {
    /** Abre no passo `stepId` (id inexistente → início). Guarda o foco atual para devolvê-lo ao fechar. */
    start({ stepId, path: p } = {}) {
      if (p) path = p;
      if (!open) opener = doc.activeElement;
      return go(resolveStepIndex(steps, stepId));
    },
    next: () => go(index + 1), prev: () => go(index - 1),
    goTo: (id) => go(resolveStepIndex(steps, id)),
    pause, finish, skip: skipTour,
    restart() { saveRecord('reset'); return go(0); },
    /** Re-renderiza o passo atual (troca de idioma/tema), mantendo o id. */
    refresh() { if (open) return go(index, { keepFocus: true }); },
    reposition: schedule,
    destroy() { destroyed = true; if (open) teardown(); },
    get isOpen() { return open; },
    get stepId() { return steps[index]?.id; },
    get index() { return index; },
    get record() { return loadRecord(); },
    get root() { return ui?.root || null; },
  };
}
