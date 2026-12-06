// Mensagem temporária com botão "Desfazer" (5 s, sem atalho de teclado) do Script Studio.
//
// API:
//   showUndo({ text, onUndo, undoLabel = 'Desfazer', ms = 5000, announce })
//     text       mensagem (ex.: "a.evls fechado.")
//     onUndo     chamado no máximo uma vez, se a pessoa acionar o botão antes de expirar
//     undoLabel  texto do botão já traduzido (app.js passa tr('undo'))
//     announce   função opcional (texto) para a região aria-live da página (#announce)
//     Uma mensagem pendente por vez: a nova substitui a anterior, cujo desfazer expira.
//   dismissUndo()   remove a mensagem pendente sem desfazer.
//
// Lógica pura (testada em node): createUndoSlot({ setTimer, clearTimer }).

export function createUndoSlot({ setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let cur = null;
  const end = (c) => { if (cur === c) { cur = null; clearTimer(c.timer); c.onEnd && c.onEnd(); } };
  return {
    // Registra um desfazer pendente (substitui o anterior). Devolve { undo(), dismiss() }.
    set({ onUndo, ms = 5000, onEnd }) {
      if (cur) end(cur);
      const c = { onUndo, onEnd, timer: 0 };
      cur = c;
      c.timer = setTimer(() => end(c), ms);
      return {
        undo() { if (cur !== c) return false; end(c); try { const p = onUndo(); if (p && p.catch) p.catch((e) => console.error(e)); } catch (e) { console.error(e); } return true; },
        dismiss() { end(c); },
      };
    },
    clear() { if (cur) end(cur); },
    get pending() { return cur !== null; },
  };
}

const slot = createUndoSlot();
let node = null;

function host() {
  // .s-toasts mora no painel do editor, que no celular fica display:none quando outro painel (Figuras, Workspace...) está aberto:
  // nesse caso usa um contêiner próprio no <body> (mesmo estilo, posição fixa), senão o Desfazer ficaria invisível.
  const t = document.querySelector('.s-toasts');
  if (t && t.getClientRects().length) return t;
  let g = document.getElementById('s-toasts-global');
  if (!g) { g = document.createElement('div'); g.id = 's-toasts-global'; g.className = 's-toasts'; document.body.appendChild(g); }
  return g;
}

export function dismissUndo() { slot.clear(); }

export function showUndo({ text, onUndo, undoLabel = 'Desfazer', ms = 5000, announce } = {}) {
  const remove = () => { if (node) { node.remove(); node = null; } };
  const h = slot.set({ onUndo, ms, onEnd: remove });
  remove();
  node = document.createElement('div');
  node.className = 's-toast s-undo';
  const span = document.createElement('span');
  span.className = 's-undo-text';
  span.setAttribute('role', 'status');
  span.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 's-undo-btn';
  btn.textContent = undoLabel;
  btn.addEventListener('click', () => h.undo());
  node.append(span, btn);
  host().prepend(node);
  if (announce) announce(text);
  return h;
}
