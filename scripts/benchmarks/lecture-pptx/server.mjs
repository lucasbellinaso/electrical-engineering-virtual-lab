// Serves the trial with the policy of the Lecture editor, and says what the page asked for. The libraries are not in this repository.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../../', import.meta.url)), here = fileURLToPath(new URL('.', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' };
export const editorPolicy = async () => /Content-Security-Policy" content="([^"]+)"/.exec(await readFile(join(root, 'experiments/lecture-l2/index.html'), 'utf8'))[1];

/** `places` are [prefix, folder]. `asked` has the path of each request. */
export async function serve(places, policy) {
  const asked = [], all = [...places, ['/repo/', root], ['/', here]];
  const server = http.createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
    asked.push(path);
    try {
      const [prefix, folder] = all.find(([start]) => path.startsWith(start));
      const file = path.slice(prefix.length) || 'page.html', body = await readFile(join(folder, file));
      response.writeHead(200, { 'content-type': `${MIME[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, ...(policy ? { 'content-security-policy': policy } : {}), 'cache-control': 'no-store' }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  const port = await new Promise(done => server.listen(0, '127.0.0.1', () => done(server.address().port)));
  return { url: `http://127.0.0.1:${port}/`, asked, close: () => server.close() };
}
