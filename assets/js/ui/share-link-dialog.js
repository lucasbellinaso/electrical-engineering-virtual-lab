/**
 * Janela "Compartilhar modelo": o endereço público do arquivo, o que foi conferido nele e o link pronto. Nada é enviado: o arquivo já está
 * publicado, e quem o lê é `check(texto)`, do aplicativo, que devolve {ok, message} ou {ok, notes: [{kind: 'ok'|'warn', text}], fixed, build}.
 * `build({pin})` devolve {link, readme, article}; `pin` pede a conferência do conteúdo, que só faz sentido num endereço que não muda.
 *
 *   createShareLinkDialog({tr, check, say}) -> {show(link?)}
 * @module ui/share-link-dialog
 */
export function createShareLinkDialog({tr, check, say, document: doc = document}) {
  let dlg = null;
  const mk = (tag, attrs = {}, ...kids) => { const n = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  const button = (act, text, type = 'button') => mk('button', {type, class: 'ce-btn', 'data-act': act}, text);
  function show(link = '') {
    dlg?.remove();
    const input = mk('input', {type: 'url', id: 'share-link', autocomplete: 'off', spellcheck: 'false', inputmode: 'url', placeholder: 'https://github.com/…', 'aria-describedby': 'share-link-hint share-link-status'});
    const status = mk('p', {id: 'share-link-status', class: 'ce-hint', role: 'status'}), out = mk('div', {class: 'fs-share-out', hidden: ''});
    const go = button('check', tr('share.check'), 'submit'), close = button('close', tr('share.close'));
    const form = mk('form', {class: 'fs-link-form', novalidate: ''}, mk('p', {class: 'ce-hint', id: 'share-link-hint'}, tr('share.hint')), mk('label', {for: 'share-link'}, tr('share.label')), input, status, out, mk('div', {class: 'fs-link-actions'}, go, close));
    const own = dlg = mk('dialog', {class: 'ce-win fs-link-win', 'aria-labelledby': 'share-link-title'}, mk('header', {class: 'ce-win-head'}, mk('h2', {id: 'share-link-title'}, tr('share.title'))), form);
    const fail = (text) => { status.textContent = text; status.classList.add('is-error'); };
    const reset = () => { out.hidden = true; out.replaceChildren(); status.textContent = ''; status.classList.remove('is-error'); };
    function result(r) {
      const field = mk('textarea', {readonly: '', rows: 4, id: 'share-out', 'aria-label': tr('share.link')}), pin = mk('input', {type: 'checkbox', id: 'share-pin'});
      pin.checked = r.fixed;
      const build = () => r.build({pin: r.fixed && pin.checked}), fill = () => { field.value = build().link; };
      const copy = async (key, text) => {
        try { await navigator.clipboard.writeText(text); say(tr(key)); status.textContent = tr(key); status.classList.remove('is-error'); }
        catch { field.value = text; field.focus(); field.select(); fail(tr('share.copyByHand')); }
      };
      const b = (act, key, part, done) => { const n = button(act, tr(key)); n.addEventListener('click', () => copy(done, build()[part])); return n; };
      pin.addEventListener('change', fill); fill();
      out.replaceChildren(mk('ul', {class: 'fs-share-notes'}, ...r.notes.map((n) => mk('li', {'data-kind': n.kind}, n.text))),
        ...(r.fixed ? [mk('label', {class: 'fs-share-pin'}, pin, tr('share.pin'))] : []), field,
        mk('div', {class: 'fs-share-copy'}, b('copy-link', 'share.copyLink', 'link', 'share.copiedLink'), b('copy-readme', 'share.copyReadme', 'readme', 'share.copiedText'), b('copy-article', 'share.copyArticle', 'article', 'share.copiedText')));
      out.hidden = false;
      out.querySelector('[data-act=copy-link]').focus();
    }
    input.value = link;
    input.addEventListener('input', reset);
    close.addEventListener('click', () => own.close());
    own.addEventListener('close', () => { own.remove(); if (dlg === own) dlg = null; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      if (!input.value.trim()) { input.focus(); return; }
      reset(); go.disabled = true; status.textContent = tr('share.checking');
      const asked = input.value, r = await check(asked);
      if (!own.isConnected) return;
      go.disabled = false;
      if (input.value !== asked) { reset(); return; }   // the address changed while the other was read
      status.textContent = '';
      if (r.ok) result(r); else { fail(r.message); input.focus(); }
    });
    doc.body.append(own); own.showModal(); input.focus();
  }
  return {show};
}
