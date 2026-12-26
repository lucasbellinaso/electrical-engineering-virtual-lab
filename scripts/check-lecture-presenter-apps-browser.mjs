// Real-browser check: applications in a slide of the Lecture, in the projection of the presenter mode. The projection must show
// what the teacher sees: a full-page FastSim, an application with canvas drawings (image compression) and an application marked
// to go inside the file of the lesson, which the presentation of the editor opens from the site, and the SISO, whose root locus
// is drawn with WebGL. A test page checks WebGL canvases with and without preserveDrawingBuffer.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-lecture-presenter-apps-browser.mjs
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  // WebGL in the headless browser, through SwiftShader: the SISO draws its root locus with WebGL when it can.
  page = await launchPage({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const { ev, cdp, wait } = page;
  await page.size(1440, 940);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}" });
  // 0. WebGL canvases drawn on every frame, without and with preserveDrawingBuffer: the mirror gives the pixels of both.
  await page.navigate('/tests/browser/mirror-webgl.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'WebGL test page');
  assert.equal(await ev('window.__mirrorWebgl.webgl'), true, 'WebGL available in the browser of the check');
  const direct = await ev('window.__mirrorWebgl.direct()');
  const colours = await wait(async () => { const p = await ev('window.__mirrorWebgl.pictures()'); return p.gl?.[0] === 255 && p.kept?.[2] === 255 ? p : null; }, 'pixels of the WebGL canvases in the mirror', 15000);
  assert.deepEqual(colours.gl, [255, 0, 0, 255]);
  assert.deepEqual(colours.kept, [0, 0, 255, 255]);
  console.log(`PASS  WebGL canvases in the mirror, with and without preserveDrawingBuffer (read directly, the first gives ${JSON.stringify(direct)})`);
  // Canvases removed and created again faster than they are compared, then nobody looking and somebody again.
  const life = await ev('window.__mirrorWebgl.lifecycle()');
  const step = name => life.find(item => item.step === name);
  for (let n = 0; n < 12; n++) assert.equal(step(`canvas ${n}`).streams, 2, `canvas ${n}: one stream for the static canvas, one for the new one (${JSON.stringify(life)})`);
  assert.equal(step('removed').streams, 1, 'the stream of a removed canvas is let go with the next copy');
  assert.equal(step('paused').streams, 0, 'with nobody looking, no stream is kept');
  assert.equal(step('resumed').streams, 1); assert.deepEqual(step('resumed').gl, [255, 0, 0, 255], 'the stream comes back with the next capture');
  console.log('PASS  twelve WebGL canvases replaced quickly keep one stream each at most; streams stop with nobody looking and come back');

  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'example lesson');

  await ev("document.getElementById('presenter-btn').click(); true");
  await wait(() => ev("document.getElementById('presenter-preview')?.open"), 'annotation screen');
  const projection = await wait(async () => (await cdp('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.url.includes('/experiments/lecture-l2/presenter.html') && !t.url.includes('preview=1')), 'projection window');
  const { sessionId } = await cdp('Target.attachToTarget', { targetId: projection.targetId, flatten: true });
  await cdp('Runtime.enable', {}, sessionId);
  const projected = expression => ev(expression, { sessionId });
  await wait(() => projected("window.__presenter?.snapshot().status === 'connected'"), 'projection connected');
  await ev("document.getElementById('presenter-preview').close(); true");

  const shown = "document.querySelector('#presentation iframe')?.contentDocument";
  const mirrored = "document.getElementById('mirror-frame').contentDocument";
  /** Puts the application on the first slide, presents it and returns the page of its frame in the presentation. */
  async function present(id, { inside = false, search } = {}) {
    await ev("document.querySelector('[data-slide]').click(); true");
    await ev("document.getElementById('add-app').click(); true");
    await wait(() => ev("document.getElementById('app-dialog').open"), `gallery for ${id}`);
    if (search) await ev(`(() => { const x = document.getElementById('app-search'); x.value = ${JSON.stringify(search)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(() => ev(`!!document.querySelector('[data-id="${id}"]')`), `${id} in the gallery`);
    await ev(`document.querySelector('[data-id="${id}"]').click(); true`);
    await wait(() => ev(`!!document.querySelector('#blocks [data-app="${id}"]')`), `${id} on the slide`);
    if (inside) {
      await wait(() => ev("document.querySelector('[data-app-inside]')?.closest('label').hidden === false"), 'option to go inside the file');
      await ev("document.querySelector('[data-app-inside]').click(); true");
      await wait(() => ev("document.querySelector('[data-app-inside]')?.checked"), 'marked to go inside the file');
    }
    await ev("document.getElementById('present').click(); true");
    const app = `${shown}?.querySelector('[data-app="${id}"]')`;
    await wait(() => ev(`${app}?.dataset.appState === 'open' && !!${app}.querySelector('iframe')?.contentDocument?.body?.children.length`), `${id} open in the presentation`, 40000);
    return { app, frame: `${app}.querySelector('iframe')` };
  }
  async function leave(edits = 1) {
    await ev(`${shown}.querySelector('.lecture-bar [data-back]').click(); true`);
    await wait(() => ev("!document.getElementById('presentation').open"), 'presentation closed');
    for (let i = 0; i < edits; i++) await ev("document.getElementById('undo').click(); true");
    await wait(() => ev("!document.querySelector('#blocks [data-app]')"), 'application taken out of the slide');
  }
  const host = id => `${mirrored}.querySelector('[data-app="${id}"] [data-mirror-frame]')`;

  // 1. A canvas inside the application: the projection gets a picture of its pixels, at its size.
  {
    const { frame } = await present('image-compression-dct');
    await wait(() => ev(`[...${frame}.contentDocument.querySelectorAll('canvas')].some(c => c.width > 0 && c.offsetWidth > 0)`), 'canvas drawn in the application', 30000);
    const sizes = () => ev(`[...${frame}.contentDocument.querySelectorAll('canvas')].filter(c => c.width > 0 && c.offsetWidth > 0).map(c => [c.offsetWidth, c.offsetHeight])`);
    let canvases = await sizes();
    await wait(() => projected(`(${host('image-compression-dct')}?.shadowRoot?.querySelectorAll('img[data-mirror-canvas=""]').length ?? 0) >= ${canvases.length}`), 'canvas pictures in the projection', 20000);
    const shown = () => projected(`[...${host('image-compression-dct')}.shadowRoot.querySelectorAll('img[data-mirror-canvas=""]')].map(i => [i.offsetWidth, i.offsetHeight, i.getAttribute('src').length, i.complete && i.naturalWidth > 0])`);
    // The application may still be laying out its canvases: the copy follows their size within a moment.
    let pictures = await shown();
    try { await wait(async () => { canvases = await sizes(); pictures = await shown(); return canvases.every(([w, h], i) => pictures[i]?.[0] === w && pictures[i]?.[1] === h); }, 'canvas sizes in the projection', 8000); } catch { /* the assertions below say which */ }
    for (const [index, [width, height]] of canvases.entries()) {
      const [w, h, length, loaded] = pictures[index];
      assert.deepEqual([w, h], [width, height], `canvas ${index}: same size in the projection`);
      assert.ok(length > 1000 && loaded, `canvas ${index}: a picture with its pixels`);
    }
    // A new drawing reaches the projection: change the quality and wait for a new picture.
    const all = () => projected(`[...${host('image-compression-dct')}.shadowRoot.querySelectorAll('img[data-mirror-canvas=""]')].map(i => i.getAttribute('src')).join('')`);
    const first = await all();
    const moved = await ev(`(() => { const d = ${frame}.contentDocument, r = d.querySelector('input[type=range]'); if (!r) return false; r.value = r.value === r.min ? r.max : r.min; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (moved) await wait(async () => (await all()) !== first, 'the new drawing reaches the projection', 20000);
    console.log(`PASS  image compression in a slide: ${canvases.length} canvas copied as pictures of the same size`);
    await leave();
  }

  // 2. An application marked to go inside the file of the lesson: in the presentation of the editor it opens from the site.
  {
    const { frame } = await present('entropy-coding', { inside: true });
    await wait(() => projected(`${host('entropy-coding')}?.getAttribute('data-mirror-frame') === '' && (${host('entropy-coding')}.shadowRoot?.querySelectorAll('*').length ?? 0) > 30`), 'application of the file in the projection', 20000);
    // The application may still be writing its texts (its language, for one) when it is first copied: the heading is read again
    // until the projection shows the one that the teacher sees.
    const teacherHeading = () => ev(`${frame}.contentDocument.querySelector('h1, h2, h3')?.textContent.trim() ?? ''`);
    if (await teacherHeading()) await wait(async () => (await projected(`${host('entropy-coding')}.shadowRoot.textContent`)).includes(await teacherHeading()), 'heading of the application in the projection', 10000);
    console.log('PASS  application marked to go inside the file: copied into the projection');
    await leave(2);
  }

  // 3. A full-page FastSim in a slide.
  {
    const { frame } = await present('fast-sim');
    await wait(() => ev(`${frame}.contentDocument.documentElement.dataset.ready === '1'`), 'FastSim ready in the slide', 40000);
    const size = await ev(`[${frame}.offsetWidth, ${frame}.offsetHeight]`);
    await wait(() => projected(`${host('fast-sim')}?.getAttribute('data-mirror-frame') === '' && (${host('fast-sim')}.shadowRoot?.querySelectorAll('*').length ?? 0) > 200`), 'FastSim copied into the projection', 30000);
    assert.deepEqual(await projected(`[${host('fast-sim')}.offsetWidth, ${host('fast-sim')}.offsetHeight]`), size, 'same size as in the slide');
    // The toolbar of FastSim, with its buttons, as the teacher sees it.
    const buttons = await ev(`${frame}.contentDocument.querySelectorAll('button').length`);
    const copied = await projected(`${host('fast-sim')}.shadowRoot.querySelectorAll('button').length`);
    assert.ok(copied >= buttons * 0.9, `buttons of FastSim in the projection: ${copied} of ${buttons}`);
    console.log(`PASS  FastSim in a slide: copied into the projection (${size.join(' × ')} px, ${copied} buttons)`);
    await leave();
  }
  // 4. The SISO in a slide: its root locus is drawn with WebGL (scattergl) and reaches the projection with its pixels.
  {
    const { frame } = await present('siso-design');
    const gl = `[...${frame}.contentDocument.querySelectorAll('canvas.gl-canvas-context, canvas.gl-canvas')]`;
    await wait(() => ev(`${gl}.some(c => c.width > 0 && c.offsetWidth > 0)`), 'root locus drawn with WebGL in the slide', 40000);
    const painted = `(async () => {
      const host = ${host('siso-design')};
      if (!host?.shadowRoot) return 0;
      let most = 0;
      for (const image of host.shadowRoot.querySelectorAll('img[data-mirror-canvas=""]')) {
        if (!image.complete || !image.naturalWidth) continue;
        const probe = document.createElement('canvas'); probe.width = image.naturalWidth; probe.height = image.naturalHeight;
        const context = probe.getContext('2d'); context.drawImage(image, 0, 0);
        const data = context.getImageData(0, 0, probe.width, probe.height).data;
        let count = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
        most = Math.max(most, count);
      }
      return most;
    })()`;
    const pixels = await wait(async () => { const n = await projected(painted); return n > 50 ? n : 0; }, 'root locus with its pixels in the projection', 30000);
    console.log(`PASS  SISO in a slide: the WebGL root locus reaches the projection (${pixels} drawn pixels)`);
    await leave();
  }
  assert.deepEqual(page.runtimeErrors.filter(e => !/favicon/i.test(e)), [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
} finally {
  await page?.close();
}
