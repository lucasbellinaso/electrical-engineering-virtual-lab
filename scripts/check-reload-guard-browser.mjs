// Development only: Ctrl+R asks before reloading in Lecture, Scripts, FastSim and Spice. Run: node scripts/check-reload-guard-browser.mjs
import assert from 'node:assert/strict';
import { launchPage, sleep } from './lib/browser-page.mjs';

const APPS = ['lecture-l2', 'scripts', 'fast-sim', 'circuit-editor'];
const page = await launchPage();
const { ev } = page;
const ctrlR = async () => {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.cdp('Input.dispatchKeyEvent', { type, modifiers: 2, key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82 });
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
    await ev('window.confirm = () => true');
    await ctrlR();
    await page.wait(() => ev("!window.marker && document.readyState === 'complete'"), `${app}: recarrega com "sim"`);
    console.log(`OK: ${app}`);
  }
} finally {
  await page.close();
}
