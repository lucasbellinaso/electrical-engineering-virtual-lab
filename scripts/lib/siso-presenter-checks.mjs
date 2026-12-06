// Browser regression for the second consumer, including static subdirectory hosting.
export async function runSisoPresenterChecks({ teacher, connect, json, wait, check, assert, base, setOffline }) {
  const url = `${base}/simulators/control-systems/siso/?full=1`;
  const ready = () => teacher.ev("window.__controlledAtStart && !!window.__sisoPresenter && !document.querySelector('#siso-presenter-btn').disabled && document.querySelector('.legacy-frame').contentDocument.querySelectorAll('.js-plotly-plot').length>0");
  const sourceValues = "JSON.stringify([...document.querySelector('.legacy-frame').contentDocument.querySelectorAll('input,select,textarea')].map(e=>[e.id,e.value,e.checked]))";
  let audience, annotation, target;
  try {
    await teacher.cdp('Page.navigate', { url });
    await wait(ready, 'SISO controlled and plots ready', 40000);
    const before = await teacher.ev(sourceValues);
    await teacher.ev("document.querySelector('#siso-presenter-btn').click();true");
    const session = await teacher.ev('window.__sisoPresenter.snapshot().session');
    target = await wait(async () => (await json('/json/list')).find(t => t.url.includes('/assets/presenter/view.html') && t.url.includes(session) && !t.url.includes('preview=1')), 'SISO audience');
    audience = await connect(target);
    await wait(() => audience.ev("window.__presenter?.snapshot().status==='connected' && document.querySelector('#mirror-frame').contentDocument.querySelector('.js-plotly-plot')"), 'SISO mirror');
    await check('SISO uses the common presenter under a static subdirectory', async () => {
      assert(target.url.startsWith(base), 'absolute root path escaped subdirectory');
      assert(await audience.ev("document.querySelector('#mirror-frame').contentDocument.querySelectorAll('svg').length>0"), 'missing SVG plots');
      assert(await teacher.ev(sourceValues) === before, 'presenter changed source inputs');
    });
    await check('SISO mirror is passive and does not execute the numerical app', async () => {
      assert(await audience.ev("(()=>{const f=document.querySelector('#mirror-frame');return !f.contentWindow.Plotly && !f.contentDocument.querySelector('script[src*=app]') && !f.contentDocument.querySelector('iframe')})()"), 'app execution copied');
      assert(await teacher.ev("!!document.querySelector('.legacy-frame').contentWindow.Plotly"), 'source app missing');
    });
    const previewTarget = await json(`/json/new?${encodeURIComponent(`${target.url}&preview=1`)}`, { method: 'PUT' });
    annotation = await connect(previewTarget);
    await wait(() => annotation.ev("window.__presenter?.snapshot().status==='connected'"), 'SISO annotation client');
    await check('SISO real pointer drawing synchronizes and undo restores the source overlay', async () => {
      await annotation.ev("document.querySelector('[data-annotation-action=line]').click();true");
      const r = await annotation.ev("(()=>{const r=document.querySelector('.presenter-annotation-surface').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
      const a = { x:r.x+r.w*.2, y:r.y+r.h*.2 }, b = { x:r.x+r.w*.7, y:r.y+r.h*.7 };
      await annotation.cdp('Input.dispatchMouseEvent', {type:'mousePressed',...a,button:'left',buttons:1,clickCount:1});
      await annotation.cdp('Input.dispatchMouseEvent', {type:'mouseMoved',...b,buttons:1});
      await annotation.cdp('Input.dispatchMouseEvent', {type:'mouseReleased',...b,button:'left',buttons:0,clickCount:1});
      await wait(() => audience.ev('window.__presenter.snapshot().state.annotations.screen.length===1'), 'SISO shared drawing');
      await annotation.ev("document.querySelector('[data-annotation-action=undo]').click();true");
      await wait(() => audience.ev('window.__presenter.snapshot().state.annotations.screen.length===0'), 'SISO undo');
      assert(await teacher.ev(sourceValues) === before, 'annotations changed source inputs');
    });
    await check('SISO theme and language reach the common view', async () => {
      await teacher.ev("document.documentElement.lang='en';document.documentElement.dataset.theme='dark';true");
      await wait(() => audience.ev("window.__presenter.snapshot().lang==='en' && window.__presenter.snapshot().theme==='dark'"), 'theme and language');
    });
    await check('SISO source reload reconnects capture without losing presenter session', async () => {
      // The original app schedules its first plot in requestAnimationFrame;
      // initialize the visible source, as a teacher would when reloading it.
      await teacher.cdp('Page.bringToFront');
      await teacher.ev('window.__sisoPresenter.closeAnnotations();true');
      await teacher.ev("document.querySelector('.legacy-frame').contentWindow.location.reload();true");
      await wait(() => audience.ev('window.__presenter.snapshot().state.mirror.revision>1'), 'source recapture');
      try { await wait(ready, 'SISO source reload ready'); }
      catch (error) { throw new Error(`${error.message}: ${JSON.stringify(await teacher.ev("({controlled:window.__controlledAtStart,button:document.querySelector('#siso-presenter-btn').disabled,url:document.querySelector('.legacy-frame').contentWindow.location.href,plots:document.querySelector('.legacy-frame').contentDocument.querySelectorAll('.js-plotly-plot').length,body:document.querySelector('.legacy-frame').contentDocument.body?.textContent.slice(0,200),errors:window.__csp})"))}; ${JSON.stringify(teacher.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.exception?.description))}`); }
      assert(await teacher.ev('window.__sisoPresenter.snapshot().session') === session, 'session changed on source reload');
    });
    await check('SISO prepares its shared presentation resources on demand', async () => {
      await wait(() => teacher.ev("document.querySelector('.offline-button') && !document.querySelector('.offline-button').disabled"), 'offline control');
      await teacher.ev("document.querySelector('.offline-button').click();true");
      await wait(() => teacher.ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"), 'offline resources prepared', 60000);
    });
    await check('SISO and presenter reopen when the HTTP server is unavailable', async () => {
      setOffline(true);
      await teacher.cdp('Page.bringToFront');
      await teacher.cdp('Page.navigate', { url });
      await wait(ready, 'offline SISO', 40000);
      await teacher.ev("document.querySelector('#siso-presenter-btn').click();true");
      const nextSession = await teacher.ev('window.__sisoPresenter.snapshot().session');
      const next = await wait(async () => (await json('/json/list')).find(t => t.url.includes('/assets/presenter/view.html') && t.url.includes(nextSession) && !t.url.includes('preview=1')), 'offline audience');
      const page = await connect(next);
      await wait(() => page.ev("window.__presenter?.snapshot().status==='connected' && !!document.querySelector('#mirror-frame').contentDocument.querySelector('.js-plotly-plot')"), 'offline presentation', 40000);
    });
  } finally { setOffline(false); }
}
