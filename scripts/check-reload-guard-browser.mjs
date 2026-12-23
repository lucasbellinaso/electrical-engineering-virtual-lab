// Development only: Ctrl+R asks before reloading in Lecture, Scripts, FastSim and Spice. Run: node scripts/check-reload-guard-browser.mjs
import assert from 'node:assert/strict';
import { launchPage, sleep } from './lib/browser-page.mjs';

const APPS = ['lecture-l2', 'scripts', 'fast-sim', 'circuit-editor'];
const page = await launchPage();
const { ev } = page;
const ctrlR = async (shift = false) => {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.cdp('Input.dispatchKeyEvent', { type, modifiers: shift ? 10 : 2, key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82 });
  }
};
try {
  for (const app of APPS) {
    await page.navigate(`/experiments/${app}/`);
    await page.wait(() => ev(`location.pathname.includes('/${app}/') && document.readyState === 'complete'`), app);
    await sleep(1500);
    await ev("window.marker = true; window.asked = 0; window.confirm = () => { window.asked++; return false; }");
    await ctrlR();
    await sleep(500);
    assert.deepEqual(await ev('[window.asked, window.marker]'), [1, true], `${app}: pergunta e não recarrega com "não"`);
    // Ctrl+Shift+R with nothing that uses it asks too.
    await ctrlR(true);
    await sleep(500);
    assert.deepEqual(await ev('[window.asked, window.marker]'), [2, true], `${app}: Ctrl+Shift+R também pergunta`);
    // A field that keeps its keys to itself does not get in the way.
    await ev(`(() => { const x = document.createElement('input'); x.id = 'probe'; x.value = 'fica'; x.addEventListener('keydown', e => e.stopPropagation()); document.body.append(x); x.focus(); })()`);
    await ctrlR();
    await sleep(500);
    assert.deepEqual(await ev("[window.asked, window.marker, document.getElementById('probe').value]"), [3, true, 'fica'], `${app}: pergunta com o foco num campo`);
    if (app === 'lecture-l2') {
      // The real fields of the editor: a text of the slide in edition.
      await ev("document.getElementById('probe').remove(); document.querySelector('#add-text').click()");
      await ev("document.querySelector('#blocks [data-object]').focus()");
      for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await sleep(300);
      assert.equal(await ev("document.activeElement.matches('textarea, input, [contenteditable=\"true\"]')"), true, 'A edição abriu');
      await ctrlR();
      await sleep(500);
      assert.deepEqual(await ev('[window.asked, window.marker]'), [4, true], 'pergunta durante a edição do texto');
    }
    await ev('window.confirm = () => true');
    await ctrlR();
    await page.wait(() => ev("!window.marker && document.readyState === 'complete'"), `${app}: recarrega com "sim"`);
    console.log(`OK: ${app}`);
  }
} finally {
  await page.close();
}
