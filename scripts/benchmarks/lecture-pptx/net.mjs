// Nothing of the trial reaches the network: the browser has one way out, a proxy that refuses everything and writes down what was asked, by the page, its frames and its Workers.
// 127.0.0.1 does not go through it: the server of the trial writes down those. WebRTC is told not to go around the proxy.
import http from 'node:http';

/** The services of the browser itself ask for these by themselves, also with an empty page. They are counted apart. */
const BROWSER = /(^|\.)(google\.com|googleapis\.com|gvt1\.com|gstatic\.com|googleusercontent\.com)$/;
export async function closedNetwork() {
  const asked = [], note = (way, address) => { asked.push({ way, address }); };
  const proxy = http.createServer((request, response) => { note(request.method, request.url); response.writeHead(502).end(); });
  proxy.on('connect', (request, socket) => { note('CONNECT', request.url); socket.on('error', () => {}); socket.end('HTTP/1.1 502 Refused\r\n\r\n'); });
  proxy.on('upgrade', (request, socket) => { note('UPGRADE', request.url); socket.destroy(); });
  const port = await new Promise(done => proxy.listen(0, '127.0.0.1', () => done(proxy.address().port)));
  const host = address => (/^[a-z]+:\/\//i.test(address) ? new URL(address).hostname : address.replace(/:\d+$/, ''));
  return {
    args: [`--proxy-server=http://127.0.0.1:${port}`, '--disable-background-networking', '--disable-component-update', '--disable-sync', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp'],
    asked, close: () => proxy.close(),
    /** What was asked from `start` on, without the services of the browser. */
    since: (start = 0) => asked.slice(start).filter(({ address }) => !BROWSER.test(host(address))).map(({ way, address }) => `${way} ${address}`),
    services: () => asked.filter(({ address }) => BROWSER.test(host(address))).length,
  };
}
/** Does the trap catch what it has to? A page and a Worker without a policy ask for an address, and both have to be in the list. */
export async function proveTrap(launch, serve, net) {
  const server = await serve([], ''), page = await launch({ args: net.args });
  await page.cdp('Page.navigate', { url: server.url }); await page.wait(() => page.ev('window.ready'), 'page');
  await page.ev(`(async () => { await fetch('http://eevl-controle-pagina.invalid/x').catch(() => 0); new Image().src = 'http://eevl-controle-imagem.invalid/x';
    await new Promise(done => { const worker = new Worker(URL.createObjectURL(new Blob(["fetch('https://eevl-controle-worker.invalid/x').catch(() => 0).then(() => postMessage(1))"]))); worker.onmessage = done; }); })()`);
  await page.sleep(300); await page.close(); server.close();
  const seen = ['pagina', 'imagem', 'worker'].filter(name => net.asked.some(({ address }) => address.includes(`eevl-controle-${name}`)));
  if (seen.length !== 3) throw Error(`The trap sees only: ${seen}`);
}
