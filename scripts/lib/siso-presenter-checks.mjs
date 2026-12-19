// Browser regression for the second consumer, including static subdirectory hosting.
export async function runSisoPresenterChecks({ teacher, connect, json, wait, check, assert, base, setOffline }) {
  const url = `${base}/simulators/control-systems/siso/?full=1`;
  // Desde 19/12/2026 o SISO roda na própria página (sem iframe): o espelho captura esta janela.
  const ready = () => teacher.ev("window.__controlledAtStart && !!window.__sisoPresenter && !document.querySelector('#siso-presenter-btn').disabled && document.querySelectorAll('.js-plotly-plot').length>0");
  const sourceValues = "JSON.stringify([...document.querySelectorAll('main input,main select,main textarea')].map(e=>[e.id,e.value,e.checked]))";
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
      assert(await teacher.ev("!!window.Plotly && !document.querySelector('iframe.legacy-frame')"), 'source app missing');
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
    await check('SISO recalculation updates the mirror in the same session', async () => {
      // Sem iframe (19/12/2026), a fonte é a própria página: um novo cálculo atualiza o espelho na mesma sessão.
      // (Recarregar a página com a apresentação aberta pede confirmação ao professor; a reabertura é coberta abaixo.)
      await teacher.cdp('Page.bringToFront');
      await teacher.ev('window.__sisoPresenter.closeAnnotations();true');
      const rev = await audience.ev('window.__presenter.snapshot().state.mirror.revision');
      await teacher.ev("window.siso.setPlant({den:'(s + 1)^3'});true");
      await wait(() => audience.ev(`window.__presenter.snapshot().state.mirror.revision>${rev}`), 'mirror after recalculation');
      assert(await teacher.ev('window.__sisoPresenter.snapshot().session') === session, 'session changed on recalculation');
    });
    await check('SISO prepares its shared presentation resources on demand', async () => {
      await wait(() => teacher.ev("document.querySelector('.offline-button') && !document.querySelector('.offline-button').disabled"), 'offline control');
      await teacher.ev("document.querySelector('.offline-button').click();true");
      await wait(() => teacher.ev("document.querySelector('.offline-button').dataset.state==='offlineReady'"), 'offline resources prepared', 60000);
    });
    await check('SISO and presenter reopen when the HTTP server is unavailable', async () => {
      setOffline(true);
      await teacher.cdp('Page.bringToFront');
      // Sem iframe, a página de origem é a que navega: encerra a apresentação antes, como o professor faria,
      // e não espera a resposta de Page.navigate (vem só depois da troca de documento); espera o SISO pronto.
      await teacher.ev('window.__sisoPresenter.close();true').catch(() => {});
      teacher.cdp('Page.navigate', { url }).catch(() => {});
      await wait(ready, 'offline SISO', 40000);
      await teacher.ev("document.querySelector('#siso-presenter-btn').click();true");
      const nextSession = await teacher.ev('window.__sisoPresenter.snapshot().session');
      const next = await wait(async () => (await json('/json/list')).find(t => t.url.includes('/assets/presenter/view.html') && t.url.includes(nextSession) && !t.url.includes('preview=1')), 'offline audience');
      const page = await connect(next);
      await wait(() => page.ev("window.__presenter?.snapshot().status==='connected' && !!document.querySelector('#mirror-frame').contentDocument.querySelector('.js-plotly-plot')"), 'offline presentation', 40000);
    });
  } finally { setOffline(false); }
}
