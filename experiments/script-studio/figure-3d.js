import {renderMathLabels,renderMathTip} from '../../assets/js/graphics/figure-math-dom.js';
// Script Studio · renderizador 3-D em SVG, parte com DOM: um conjunto de eixos 3-D numa <div>, com giro por arrasto, zoom por roda/pinça,
// duplo clique para a vista inicial, setas do teclado, datatip por proximidade e redesenho por requestAnimationFrame. A geometria e o
// markup vêm de figure-3d-core.js (puro). Sem estilos nem scripts inline (CSP): atributos de apresentação do SVG e CSSOM (element.style).
// O SVG é montado por innerHTML a partir de texto gerado por nós (texto de usuário escapado e cores só #rrggbb em figure-3d-core.js).
import { buildScene, nearestVertex, rotateCamera, viewOf, standaloneSvg, tipText } from './figure-3d-core.js';

const NS = 'http://www.w3.org/2000/svg';
const DRAG_PX = 4; // abaixo disto o gesto é um clique (fixa datatip)
const FACES_PER_FRAME = 6000; // arrasto: reduz as superfícies (LOD) acima desta quantidade de faces
const ROT_PER_PX = 0.4; // graus por pixel de arrasto
const KEY_STEP = 5; // graus por seta
let counter = 0;

/** Passo de amostragem das superfícies durante o arrasto (1 = completo). */
export function lodFor(ax) {
  let faces = 0; let pts = 0;
  for (const t of ax.traces || []) {
    if (t.kind === 'surf' || t.kind === 'mesh') faces += Math.max(0, t.rows - 1) * Math.max(0, t.cols - 1);
    else pts += t.x ? t.x.length : 0;
  }
  const f = Math.ceil(Math.sqrt(Math.max(faces, 1) / FACES_PER_FRAME));
  return faces > FACES_PER_FRAME ? f : pts > 30000 ? 2 : 1;
}

/**
 * Eixos 3-D dentro de `host` (<div> de tamanho próprio). `o`: {theme(), fmt(v), tr(k, p), announce(t), tipOn(): bool, gridOn(ax): bool, legendOn(ax): bool|undefined,
 * pins(): [{x, y, z}], onPin(x, y, z): void (clique em vértice, com o modo datatip ligado), getCam(): cam|null, setCam(cam|null), onFocus()}.
 * Devolve {el, setAxes(ax), render(), resize(), markup(w, h), key(e), reset(), dispose(), stats}.
 */
export function createAxes3dView(host, o) {
  const uid = `v${(counter += 1)}`;
  const root = document.createElement('div'); root.className = 's-fig3d';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const tip = document.createElement('div'); tip.className = 's-fig3d-tip'; tip.hidden = true;
  const dot = document.createElement('div'); dot.className = 's-fig3d-dot'; dot.hidden = true;
  root.append(svg, dot, tip);
  host.appendChild(root);
  let ax = null; let scene = null; let raf = 0; let want = 0; let idle = 0; let disposed = false;
  let size = { w: 0, h: 0 };
  const stats = { renders: 0, lastMs: 0, lastFaces: 0, lastElements: 0, lastBytes: 0, lod: 1, hoverHits: 0 };
  const pointers = new Map();
  let drag = null; let pinch = null;

  const camNow = () => { const c = o.getCam(); const v = viewOf(ax || {}, c); return { az: v.az, el: v.el, zoom: v.zoom }; };

  function paint(lod) {
    raf = 0;
    if (disposed || !ax) return;
    const w = Math.round(root.clientWidth); const h = Math.round(root.clientHeight);
    if (w < 40 || h < 40) return; // oculta ou ainda sem tamanho: o ResizeObserver chama de novo
    size = { w, h };
    const t0 = performance.now();
    scene = buildScene(ax, { width: w, height: h, theme: o.theme(), cam: o.getCam(), fmt: o.fmt, gridOn: o.gridOn(ax), legendOn: o.legendOn(ax), pins: o.pins(), lod, uid });
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = scene.markup;
    renderMathLabels(root).catch(()=>{});
    const ms = performance.now() - t0;
    stats.renders += 1; stats.lastMs = ms; stats.lastFaces = scene.info.faces; stats.lastElements = scene.info.elements; stats.lastBytes = scene.info.bytes; stats.lod = lod;
  }
  /** Agenda um redesenho no próximo quadro (vários pedidos viram um; o de menor passo vale). */
  function schedule(lod = 1) {
    want = want ? Math.min(want, lod) : lod;
    if (raf) return;
    raf = requestAnimationFrame(() => { const l = want; want = 0; paint(l); });
  }
  const scheduleFull = () => { clearTimeout(idle); idle = setTimeout(() => schedule(1), 90); };
  const interactive = () => lodFor(ax || {});

  function hideTip() { tip.hidden = true; dot.hidden = true; }
  function showTip(hit) {
    if (!hit) { hideTip(); return; }
    const source=ax.traces[hit.trace];
    const lines=['x','y','z'].map(k=>({plain:k+': '+o.fmt(hit[k]),latex:source?.[k+'Display']?source[k+'Display']+'\\mathrel{:}'+o.fmt(hit[k]):null}));
    tip.hidden = false; dot.hidden = false;
    if(lines.some(l=>l.latex))renderMathTip(tip,lines).catch(()=>{});
    else tip.textContent = tipText(hit, o.fmt);
    dot.style.left = `${hit.sx}px`; dot.style.top = `${hit.sy}px`;
    const tw = tip.offsetWidth; const th = tip.offsetHeight;
    tip.style.left = `${Math.max(2, Math.min(size.w - tw - 2, hit.sx + 12))}px`;
    tip.style.top = `${Math.max(2, Math.min(size.h - th - 2, hit.sy - th - 10))}px`;
    stats.hoverHits += 1;
  }
  const local = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hitAt = (e) => { const [x, y] = local(e); return scene ? nearestVertex(scene, ax, x, y) : null; };

  // ---- ponteiro: girar, clicar, pinçar
  let hoverPending = null; let hoverRaf = 0;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    o.onFocus && o.onFocus();
    root.setPointerCapture && root.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    hideTip();
    if (pointers.size === 1) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: camNow().zoom };
      drag = null;
    }
  });
  root.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0) { const c = camNow(); o.setCam({ ...c, zoom: pinch.zoom * (d / pinch.d) }); schedule(interactive()); scheduleFull(); }
      return;
    }
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_PX) return;
      if (!drag.moved) { drag.moved = true; root.classList.add('is-drag'); }
      drag.x = e.clientX; drag.y = e.clientY;
      o.setCam(rotateCamera(camNow(), -dx * ROT_PER_PX, dy * ROT_PER_PX));
      schedule(interactive()); scheduleFull();
      return;
    }
    if (e.pointerType === 'mouse' && !pointers.size) { // passar o mouse: datatip do vértice mais próximo (uma busca por quadro)
      hoverPending = e;
      if (!hoverRaf) hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; if (hoverPending && !disposed) showTip(hitAt(hoverPending)); hoverPending = null; });
    }
  });
  const end = (e) => {
    const was = drag && drag.id === e.pointerId ? drag : null;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (was) {
      drag = null; root.classList.remove('is-drag');
      if (!was.moved && e.type === 'pointerup') { const hit = hitAt(e); if (hit && o.tipOn()) o.onPin(hit.x, hit.y, hit.z, hit.trace); }
      else if (was.moved) o.announce && o.announce(viewText());
    }
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('pointerleave', () => { hideTip(); hoverPending = null; });
  root.addEventListener('wheel', (e) => {
    e.preventDefault();
    const c = camNow();
    o.setCam(rotateCamera(c, 0, 0, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015))));
    hideTip(); schedule(interactive()); scheduleFull();
  }, { passive: false });
  root.addEventListener('dblclick', () => { reset(); });

  const viewText = () => { const c = camNow(); return o.tr('fig3dView', { az: Math.round(c.az), el: Math.round(c.el), zoom: Number(c.zoom.toFixed(2)) }); };

  /** Volta à vista inicial (view() do script ou o padrão do MATLAB) e ao zoom 1. */
  function reset() {
    o.setCam(null); hideTip(); schedule(1);
    o.announce && o.announce(o.tr('fig3dReset'));
  }

  /** Teclado (com o foco no gráfico): setas giram, + e - dão zoom, Home ou 0 voltam à vista inicial. Devolve true se tratou a tecla. */
  function key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = camNow(); const k = e.key;
    const step = e.shiftKey ? 1 : KEY_STEP;
    let n = null;
    if (k === 'ArrowLeft') n = rotateCamera(c, -step, 0);
    else if (k === 'ArrowRight') n = rotateCamera(c, step, 0);
    else if (k === 'ArrowUp') n = rotateCamera(c, 0, step);
    else if (k === 'ArrowDown') n = rotateCamera(c, 0, -step);
    else if (k === '+' || k === '=') n = rotateCamera(c, 0, 0, 1.2);
    else if (k === '-' || k === '_') n = rotateCamera(c, 0, 0, 1 / 1.2);
    else if (k === 'Home' || k === '0') { reset(); return true; }
    if (!n) return false;
    o.setCam(n); hideTip(); schedule(1);
    o.announce && o.announce(viewText());
    return true;
  }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule(1)) : null;
  ro && ro.observe(root);

  return {
    el: root, stats, uid,
    setAxes(next) { ax = next; },
    render(lod = 1) { schedule(lod); },
    /** Desenho imediato (testes e medições). Devolve o tempo em ms. */
    renderNow(lod = 1) { cancelAnimationFrame(raf); raf = 0; want = 0; paint(lod); return stats.lastMs; },
    resize() { schedule(1); },
    camera: camNow, reset, key, viewText,
    /** Consulta visual da Tela de anotações, sem depender do rAF da aba do professor. */
    hoverAt(point) {
      const r = root.getBoundingClientRect();
      const inside = point && point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;
      showTip(inside ? hitAt({ clientX: point.x, clientY: point.y }) : null);
    },
    /** Cena na posição de um ponto de dados, para testes (pixel dentro da <div>). */
    project(x, y, z) { return scene ? scene.project(scene.norm(x, 'x'), scene.norm(y, 'y'), scene.norm(z, 'z')) : null; },
    scene: () => scene,
    /** SVG vetorial (conteúdo do elemento externo) com o tamanho dado, camera atual, passo completo. */
    markup(w, h) { return buildScene(ax, { width: w, height: h, theme: o.theme(), cam: o.getCam(), fmt: o.fmt, gridOn: o.gridOn(ax), legendOn: o.legendOn(ax), pins: o.pins(), lod: 1, uid: `${uid}x` }).markup; },
    standalone(w, h) { return standaloneSvg(this.markup(w, h), w, h, o.theme()); },
    dispose() { disposed = true; clearTimeout(idle); cancelAnimationFrame(raf); cancelAnimationFrame(hoverRaf); ro && ro.disconnect(); root.remove(); },
  };
}
