import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);

/** Report of an imported page, shown before it replaces the current lesson. */
export function createImportDialog({ label }) {
  const dialog = get('import-dialog');
  let answer = null;
  const close = value => {
    const resolve = answer;
    answer = null;
    if (dialog.open) dialog.close();
    resolve?.(value);
  };
  get('import-accept').addEventListener('click', () => close(true));
  get('import-cancel').addEventListener('click', () => close(false));
  // The event comes later: by then, the report of another page can be open.
  dialog.addEventListener('close', () => { if (!dialog.open) close(false); });

  function group(title, items) {
    if (!items.length) return [];
    const list = makeElement('ul');
    for (const { code, slide, detail, count } of items) {
      const item = makeElement('li');
      item.dataset.code = code;
      const where = slide === null ? '' : ` (${label('slide')} ${slide + 1})`;
      item.append(`${label(`import-${code}`)}${count > 1 ? ` ×${count}` : ''}${where}`);
      if (detail) item.append(': ', makeElement('span', 'detail', detail));
      list.append(item);
    }
    return [makeElement('h3', '', label(title)), list];
  }

  return {
    confirm(name, { lesson, report }) {
      close(false);
      const objects = lesson.slides.reduce((total, slide) => total + slide.objects.length, 0);
      get('import-summary').textContent = `${name}: ${lesson.slides.length} slides, ${objects} ${label('import-objects')}. ${label('import-summary')}`;
      get('import-report').replaceChildren(...(report.some(item => item.lost) ? [] : [makeElement('p', '', label('import-complete'))]),
        ...group('import-lost', report.filter(item => item.lost)), ...group('import-check', report.filter(item => !item.lost)));
      dialog.showModal();
      get('import-accept').focus();
      return new Promise(resolve => { answer = resolve; });
    },
  };
}
