// Development only: the .zip of a SCORM activity, by the menu of the editor, as a teacher does it.
import assert from 'node:assert/strict';

/** Opens the text of a lesson in the editor. `page` is launchPage(). */
export async function openLesson({ navigate, wait, ev }, html, name = 'aula.html') {
  await navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); window.showSaveFilePicker = undefined; window.savedFiles = [];
    const make = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type === 'application/zip') window.savedFiles.push(blob); return make.call(URL, blob); };
    const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(html)}], ${JSON.stringify(name)}, { type: 'text/html' })); const file = document.querySelector('#lesson-file'); file.files = data.files; file.dispatchEvent(new Event('change')); return 1; })()`);
  await wait(() => ev(`document.querySelector('#file-name').textContent === ${JSON.stringify(name)}`), 'Aula aberta');
}

/** Exports the lesson that is open. Returns { summary, report, zip: Buffer, files: { name: text } }. */
export async function exportScorm({ wait, ev }, whenAsked = async () => {}) {
  await ev("(document.querySelector('#scorm-export').click(), 1)");
  await wait(() => ev("document.querySelector('#scorm-dialog').open"), 'Janela da exportação', 60000);
  const asked = await ev("({ summary: document.querySelector('#scorm-summary').textContent, report: document.querySelector('#scorm-report').innerText })");
  await whenAsked();
  const count = await ev('window.savedFiles.length');
  await ev("(document.querySelector('#scorm-accept').click(), 1)");
  await wait(() => ev(`window.savedFiles.length > ${count}`), 'Pacote baixado');
  const zip = Buffer.from(await ev(`(async () => { const url = await new Promise(done => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(window.savedFiles.at(-1)); }); return url.split(',')[1]; })()`), 'base64');
  return { ...asked, zip, files: unzip(zip) };
}

/** The files of a .zip without compression (zip-store.js). */
export function unzip(zip) {
  const files = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    assert.equal(zip.readUInt16LE(at + 8), 0, 'Sem compressão');
    const size = zip.readUInt32LE(at + 18), name = zip.readUInt16LE(at + 26), start = at + 30 + name + zip.readUInt16LE(at + 28);
    files[zip.toString('utf8', at + 30, at + 30 + name)] = zip.toString('utf8', start, start + size);
    at = start + size;
  }
  return files;
}
