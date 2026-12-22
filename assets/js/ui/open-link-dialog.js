/**
 * Janela "Abrir de link": um endereço, o botão Abrir e o motivo quando não dá. Quem baixa e abre é `openLink(texto)`, do aplicativo, que
 * devolve {ok, message}; a janela fecha quando ok. Nada é baixado antes do botão.
 *
 *   createOpenLinkDialog({tr, openLink}) -> {show(link?, message?)}
 * @module ui/open-link-dialog
 */
export function createOpenLinkDialog({tr, openLink, document: doc = document}) {
  let dlg = null;
  const mk = (tag, attrs = {}, ...kids) => { const n = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  function show(link = '', message = '') {
    dlg?.remove();
    const input = mk('input', {type: 'url', id: 'open-link', autocomplete: 'off', spellcheck: 'false', inputmode: 'url', placeholder: 'https://', 'aria-describedby': 'open-link-hint open-link-status'});
    const status = mk('p', {id: 'open-link-status', class: 'ce-hint', role: 'status'}, message);
    status.classList.toggle('is-error', !!message);
    const go = mk('button', {type: 'submit', class: 'ce-btn', 'data-act': 'open'}, tr('link.open')), cancel = mk('button', {type: 'button', class: 'ce-btn', 'data-act': 'cancel'}, tr('link.cancel'));
    const form = mk('form', {class: 'fs-link-form', novalidate: ''}, mk('label', {for: 'open-link'}, tr('link.label')), input, mk('p', {id: 'open-link-hint', class: 'ce-hint'}, tr('link.hint')), status, mk('div', {class: 'fs-link-actions'}, go, cancel));
    const own = dlg = mk('dialog', {class: 'ce-win fs-link-win', 'aria-labelledby': 'open-link-title'}, mk('header', {class: 'ce-win-head'}, mk('h2', {id: 'open-link-title'}, tr('link.title'))), form);
    input.value = link;
    cancel.addEventListener('click', () => own.close());
    own.addEventListener('close', () => { own.remove(); if (dlg === own) dlg = null; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      if (!input.value.trim()) { input.focus(); return; }
      go.disabled = true; status.textContent = tr('link.loading'); status.classList.remove('is-error');
      const r = await openLink(input.value);
      if (!own.isConnected) return;
      if (r.ok) { own.close(); return; }
      status.textContent = r.message; status.classList.add('is-error'); go.disabled = false; input.focus();
    });
    doc.body.append(own); own.showModal(); input.focus();
  }
  return {show};
}
