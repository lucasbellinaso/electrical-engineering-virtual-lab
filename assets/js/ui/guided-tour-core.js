// Tutorial guiado (spotlight): funções puras, sem DOM. Compartilhado: não conhece nenhum aplicativo.
// Cobre geometria do popover, retomada de passos, esquema dos passos e o registro de andamento (primeira visita, pausa, pular, concluir).
// Ver docs/FASTSIM-PLANO-MELHORIAS.md (Item 1, seções 1.4, 1.8 e 1.12).

/** Vistas válidas por padrão (as do editor no celular); o aplicativo pode passar outras ao validar. */
export const DEFAULT_VIEWS = ['diagram', 'parts', 'netlist', 'ws', 'console'];
/** Eventos que podem avançar um passo; o aplicativo pode acrescentar os seus. */
export const DEFAULT_EVENTS = ['click', 'component:added', 'component:selected', 'wire:added', 'inspector:opened',
  'sim:configured', 'sim:finished', 'script:ran', 'figure:created', 'run:saved'];
export const STATUSES = ['new', 'seen', 'skipped', 'done', 'paused'];
export const MAX_STEP_WORDS = 45;

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** Normaliza {left,top,width,height} ou {left,top,right,bottom} para as duas formas. */
export function toRect(r) {
  if (!r || !finite(r.left) || !finite(r.top)) return null;
  const width = finite(r.width) ? r.width : r.right - r.left;
  const height = finite(r.height) ? r.height : r.bottom - r.top;
  if (!finite(width) || !finite(height) || width < 0 || height < 0) return null;
  return { left: r.left, top: r.top, width, height, right: r.left + width, bottom: r.top + height };
}

/** Menor retângulo que contém todos os retângulos válidos; `null` se nenhum for válido. */
export function unionRect(rects) {
  const list = (rects || []).map(toRect).filter(Boolean);
  if (!list.length) return null;
  const left = Math.min(...list.map((r) => r.left)), top = Math.min(...list.map((r) => r.top));
  const right = Math.max(...list.map((r) => r.right)), bottom = Math.max(...list.map((r) => r.bottom));
  return toRect({ left, top, right, bottom });
}

/** Aumenta o retângulo em `pad` px de cada lado (halo um pouco maior que o alvo). */
export function padRect(r, pad) {
  const t = toRect(r);
  return t && toRect({ left: t.left - pad, top: t.top - pad, width: t.width + 2 * pad, height: t.height + 2 * pad });
}

const OPPOSITE = { bottom: 'top', top: 'bottom', left: 'right', right: 'left' };

/**
 * Posiciona o popover junto ao alvo.
 * @param target   retângulo do alvo (tela) ou `null` (passo sem alvo → centro, sem seta)
 * @param size     {width,height} do popover
 * @param viewport {width,height} da janela visível
 * @param opts     {prefer='bottom', gap=12, margin=8, insets={top,right,bottom,left}, sheet=false}
 *   `sheet`: folha inferior do celular (largura total, colada embaixo, acima do inset inferior).
 * @returns {left, top, width, height, side: 'top'|'bottom'|'left'|'right'|'center'|'sheet'|'sheet-top', arrow: px|null}
 *   `arrow` é a posição da seta ao longo da aresta que toca o alvo (relativa ao popover); `null` sem seta.
 */
export function placePopover(target, size, viewport, opts = {}) {
  const { prefer = 'bottom', gap = 12, margin = 8, sheet = false } = opts;
  const ins = { top: 0, right: 0, bottom: 0, left: 0, ...(opts.insets || {}) };
  const area = {
    left: ins.left + margin, top: ins.top + margin,
    right: viewport.width - ins.right - margin, bottom: viewport.height - ins.bottom - margin,
  };
  const aw = Math.max(0, area.right - area.left), ah = Math.max(0, area.bottom - area.top);
  const width = Math.min(size.width, aw), height = Math.min(size.height, ah);
  const clampX = (x) => Math.min(Math.max(x, area.left), area.right - width);
  const clampY = (y) => Math.min(Math.max(y, area.top), area.bottom - height);
  if (sheet) {
    // Folha do celular: embaixo por padrão; sobe para o topo quando cobriria o alvo e o topo não o cobre.
    const tr0 = toRect(target), at = (top) => ({ left: area.left, top, width: aw, height, side: 'sheet', arrow: null });
    const hit = (top) => tr0 && tr0.top < top + height && top < tr0.bottom;
    const bottom = area.bottom - height;
    if (hit(bottom) && !hit(area.top)) return { ...at(area.top), side: 'sheet-top' };
    if (hit(bottom) && hit(area.top) && tr0) {
      // Tela baixa (celular deitado): nenhuma posição livra o alvo com a altura natural. A folha encolhe para a faixa livre maior (rola por dentro).
      const below = area.bottom - (tr0.bottom + 4), above = tr0.top - 4 - area.top, MIN = 96;
      if (Math.max(below, above) >= MIN) {
        if (below >= above) { const h = Math.min(height, below); return { left: area.left, top: area.bottom - h, width: aw, height: h, side: 'sheet', arrow: null }; }
        const h = Math.min(height, above); return { left: area.left, top: area.top, width: aw, height: h, side: 'sheet-top', arrow: null };
      }
    }
    return at(bottom);
  }
  const t = toRect(target);
  const center = () => ({ left: clampX((viewport.width - width) / 2), top: clampY((viewport.height - height) / 2), width, height, side: 'center', arrow: null });
  if (!t) return center();
  const room = {
    bottom: area.bottom - (t.bottom + gap), top: t.top - gap - area.top,
    right: area.right - (t.right + gap), left: t.left - gap - area.left,
  };
  const need = { bottom: height, top: height, right: width, left: width };
  const order = [prefer, OPPOSITE[prefer], ...['bottom', 'top', 'right', 'left'].filter((s) => s !== prefer && s !== OPPOSITE[prefer])];
  let side = order.find((s) => room[s] >= need[s]);
  if (!side) {
    // Nada cabe sem cobrir o alvo: usa o lado com mais espaço se ainda sobrar boa parte do popover; senão, centro.
    side = Object.keys(room).sort((a, b) => room[b] / need[b] - room[a] / need[a])[0];
    if (room[side] / need[side] < 0.6) return center();
    // Reduz a altura/largura útil para não cobrir o alvo (o popover rola por dentro).
    if (side === 'top' || side === 'bottom') {
      const h = Math.max(0, room[side]);
      return placeSide(t, side, width, h, gap, clampX, clampY);
    }
    return placeSide(t, side, Math.max(0, room[side]), height, gap, clampX, clampY);
  }
  return placeSide(t, side, width, height, gap, clampX, clampY);
}

function placeSide(t, side, width, height, gap, clampX, clampY) {
  let left, top;
  if (side === 'bottom') { top = t.bottom + gap; left = clampX(t.left + t.width / 2 - width / 2); }
  else if (side === 'top') { top = t.top - gap - height; left = clampX(t.left + t.width / 2 - width / 2); }
  else if (side === 'right') { left = t.right + gap; top = clampY(t.top + t.height / 2 - height / 2); }
  else { left = t.left - gap - width; top = clampY(t.top + t.height / 2 - height / 2); }
  const horizontal = side === 'top' || side === 'bottom';
  const arrowAt = horizontal ? t.left + t.width / 2 - left : t.top + t.height / 2 - top;
  const span = horizontal ? width : height;
  return { left, top, width, height, side, arrow: Math.min(Math.max(arrowAt, 16), Math.max(16, span - 16)) };
}

/** Índice do passo de `id`; id inexistente (ou ausente) → 0 (início). */
export function resolveStepIndex(steps, id) {
  const i = (steps || []).findIndex((s) => s.id === id);
  return i < 0 ? 0 : i;
}

/** Índice limitado a [0, n-1]; `null` se não há passos. */
export function clampIndex(i, n) {
  if (!n) return null;
  if (!finite(i)) return 0;
  return Math.min(Math.max(Math.trunc(i), 0), n - 1);
}

/** Número de palavras de um texto (para o limite do passo). Ignora marcas `$`, crases e `{ui:…}` na contagem de caracteres soltos. */
export function wordCount(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Valida a lista de passos. Devolve a lista de problemas (vazia se está tudo certo).
 * Passo: {id, view?, target?, advanceOn?, requires?, before?, doIt?, extra?, learnMore?, phone?: {view?, target?}}.
 * Os textos ficam no dicionário (`tour.<id>.title|text`); `texts` (opcional) é `{id: {title,text}}` para checar o tamanho.
 */
export function validateSteps(steps, opts = {}) {
  const { views = DEFAULT_VIEWS, events = DEFAULT_EVENTS, texts = null, maxWords = MAX_STEP_WORDS } = opts;
  const errors = [];
  if (!Array.isArray(steps) || !steps.length) return ['a lista de passos está vazia'];
  const seen = new Set();
  steps.forEach((s, i) => {
    const at = `passo ${i}${s && s.id ? ` (${s.id})` : ''}`;
    if (!s || typeof s.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(s.id)) { errors.push(`${at}: id inválido`); return; }
    if (seen.has(s.id)) errors.push(`${at}: id repetido`);
    seen.add(s.id);
    if (s.view !== undefined && !views.includes(s.view)) errors.push(`${at}: view desconhecida «${s.view}»`);
    if (s.phone?.view !== undefined && !views.includes(s.phone.view)) errors.push(`${at}: phone.view desconhecida «${s.phone.view}»`);
    if (s.advanceOn !== undefined && !events.includes(s.advanceOn)) errors.push(`${at}: advanceOn desconhecido «${s.advanceOn}»`);
    for (const t of [s.target, s.phone?.target]) {
      if (t === undefined || t === null) continue;
      const ok = typeof t === 'string' ? t.trim() !== '' : typeof t === 'function' || (Array.isArray(t) && t.length && t.every((x) => typeof x === 'string' && x.trim()));
      if (!ok) errors.push(`${at}: target inválido`);
    }
    if (s.before !== undefined && typeof s.before !== 'function') errors.push(`${at}: before deve ser função`);
    if (s.doIt !== undefined && typeof s.doIt !== 'function') errors.push(`${at}: doIt deve ser função`);
    if (s.extra !== undefined && typeof s.extra !== 'function') errors.push(`${at}: extra deve ser função`);
    if (texts) {
      const t = texts[s.id];
      if (!t || !t.title || !t.text) errors.push(`${at}: faltam título/texto`);
      else if (wordCount(t.text) > maxWords) errors.push(`${at}: texto com ${wordCount(t.text)} palavras (máx. ${maxWords})`);
    }
  });
  return errors;
}

// ---------------------------------------------------------------- registro de andamento (seção 1.8)

/** Lê o registro salvo; JSON inválido, campos fora do esquema ou status desconhecido → `null`. */
export function parseRecord(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let o;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object' || !finite(o.version) || !STATUSES.includes(o.status)) return null;
  return {
    version: o.version, status: o.status,
    step: typeof o.step === 'string' ? o.step : '',
    path: o.path === 'view' ? 'view' : 'build',
    at: typeof o.at === 'string' ? o.at : '',
  };
}

export function serializeRecord(rec) { return JSON.stringify(rec); }

/**
 * Transição do registro. Ações: 'invited' (faixa vista/fechada), 'progress' (passo atual), 'pause', 'skip', 'finish', 'reset'.
 * `progress` grava `paused`: se a página recarregar no meio, a retomada funciona sem ter apertado «Pausar».
 */
export function reduceRecord(rec, action, { version, stepId = '', path = 'build', now = '' } = {}) {
  const base = { version, status: 'new', step: '', path: 'build', at: now };
  const cur = rec && rec.version === version ? rec : base;
  switch (action) {
    case 'invited': return cur.status === 'new' ? { ...cur, status: 'seen', at: now } : cur;
    case 'progress': return { version, status: 'paused', step: stepId, path, at: now };
    case 'pause': return { ...cur, version, status: 'paused', step: stepId || cur.step, path, at: now };
    case 'skip': return { ...cur, version, status: 'skipped', at: now };
    case 'finish': return { version, status: 'done', step: '', path: cur.path, at: now };
    case 'reset': return base;
    default: return cur;
  }
}

/**
 * Que convite mostrar ao abrir o aplicativo: 'banner' (primeira visita, faixa discreta), 'resume' (continuar de onde parou),
 * 'news' (roteiro novo: só o item de menu, sem faixa) ou `null`.
 * `ctx.blocked` é verdadeiro quando a URL carrega modelo/arquivo/exemplo, há projeto não vazio ou o modo apresentador está ativo.
 */
export function inviteKind(rec, version, ctx = {}) {
  if (ctx.blocked) return null;
  if (!rec) return 'banner';
  if (rec.version < version) return rec.status === 'skipped' ? null : 'news';
  if (rec.status === 'new') return 'banner';
  if (rec.status === 'paused') return 'resume';
  return null;
}

/** Lê `?tour=1`, `#tour` ou `#tour=<passo>`: `{open:false}` ou `{open:true, step:'<id>'|null}`. */
export function parseTourLocation(search = '', hash = '') {
  const q = new URLSearchParams(String(search).replace(/^\?/, ''));
  const h = String(hash).replace(/^#/, '');
  const m = /^tour(?:=([a-z][a-z0-9-]*))?$/.exec(h);
  if (m) return { open: true, step: m[1] || null };
  if (q.get('tour') === '1') return { open: true, step: null };
  return { open: false, step: null };
}
