/**
 * Applications that can go inside the file of a lesson ("lessonFile" in data/simulators.json): one package for each, in data/lecture-apps.
 * It has the code in a single classic script, without the library of equations, and the content of the page.
 *   npm exec --package=esbuild@0.25.12 -- node scripts/build-lecture-apps.mjs
 * --check needs no bundler: it compares the files that each package was built from.
 */
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {basename, delimiter, dirname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {EEVL_SITE} from '../assets/js/lecture/app.js';
import {lectureAppPackage} from '../assets/js/lecture/embedded-app.js';

const BUNDLER = '0.25.12';
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const read = async path => (await readFile(resolve(root, path), 'utf8')).replace(/\r\n?/g, '\n');
const digest = text => createHash('sha256').update(text).digest('hex').slice(0, 16);
const pathOf = file => relative(root, file).split(sep).join('/');
const SCRIPT = 'scripts/build-lecture-apps.mjs';
/** What changes in the lesson file: these modules stand for the ones of the site. */
const REPLACED = {
  'assets/js/common.js': 'assets/js/lecture/embedded/common.js',
  'assets/js/i18n.js': 'assets/js/lecture/embedded/i18n.js',
  'assets/vendor/katex/katex.mjs': 'assets/js/lecture/embedded/katex.js',
};
/** Texts of the site that the compact view shows. */
const MESSAGES = ['fullSimulator', 'fixedValues', 'stateVersion', 'stateInvalid'];

const apps = JSON.parse(await read('data/simulators.json')).filter(app => app.lessonFile);

async function outdated(app) {
  if (!existsSync(resolve(root, lectureAppPackage(app.id)))) return `${lectureAppPackage(app.id)} (missing)`;
  const {sources, styles, locales} = JSON.parse(await read(lectureAppPackage(app.id)));
  const missing = [...styles, locales].find(path => !existsSync(resolve(root, path)));
  if (missing) return missing;
  for (const [path, known] of Object.entries(sources)) if (!existsSync(resolve(root, path)) || digest(await read(path)) !== known) return path;
  return null;
}

/** The module of esbuild that "npm exec" put in the path, or the folder in ESBUILD. */
async function loadBundler() {
  const commands = (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter(folder => basename(folder) === '.bin');
  const folder = process.env.ESBUILD ?? commands.map(place => resolve(place, '../esbuild')).find(place => existsSync(join(place, 'lib/main.js')));
  if (!folder) throw new Error(`Run: npm exec --package=esbuild@${BUNDLER} -- node ${SCRIPT}`);
  const esbuild = (await import(pathToFileURL(join(folder, 'lib/main.js')))).default;
  if (esbuild.version !== BUNDLER) throw new Error(`Use esbuild ${BUNDLER}, so that the packages are the same for everyone (found ${esbuild.version}).`);
  return esbuild;
}

async function build(app, esbuild) {
  const folder = dirname(app.path);
  const {outputFiles: [{text}], metafile} = await esbuild.build({
    absWorkingDir: root, entryPoints: [`${folder}/ui.js`], bundle: true, minify: true, format: 'esm', target: 'es2022', charset: 'utf8',
    legalComments: 'none', write: false, metafile: true, logLevel: 'warning', outfile: 'app.js',
    // The files that the application reads come with it.
    define: {fetch: 'lessonFile', 'import.meta.url': JSON.stringify(EEVL_SITE)}, inject: ['./assets/js/lecture/embedded/data.js'],
    plugins: [{name: 'lesson-file', setup(bundler) {
      bundler.onResolve({filter: /^\.{1,2}\//}, ({path, resolveDir}) => {
        // The version in an address is for the browser: here it would be another copy of the same module.
        const file = resolve(resolveDir, path.replace(/\?.*$/, ''));
        return {path: resolve(root, REPLACED[pathOf(file)] ?? file)};
      });
    }}],
  });
  if (/<\/script|<!--/i.test(text)) throw new Error(`${app.id}: the code has a delimiter of HTML.`);
  if (/\bimport\b\s*[({"']/.test(text)) throw new Error(`${app.id}: the code still imports a module.`);
  if (/\sstyle=\\?["']/.test(text)) throw new Error(`${app.id}: the code writes style attributes, that the CSP of a lesson refuses.`);
  const page = await read(app.path);
  // The slide does not show the header. The links of the page have to work from any place.
  const main = /<main\b[\s\S]*<\/main>/.exec(page)[0].replace(/ (href|src)="(\.[^"]*)"/g, (_all, name, address) => ` ${name}="${new URL(address, EEVL_SITE + app.path)}"`)
    .replace(/\n\s*/g, '\n');
  if (/<script| on[a-z]+=| style=/i.test(main)) throw new Error(`${app.id}: the page has code or style that the CSP of a lesson refuses.`);
  // Inside the lesson, no one translates them.
  if (/ data-i18n(-aria)?=/.test(main)) throw new Error(`${app.id}: the page has data-i18n. Use data-m, with the text in locales.json.`);
  const {equations} = await import(pathToFileURL(resolve(root, folder, 'equations.js')));
  const used = [...Object.keys(metafile.inputs), app.path, SCRIPT].sort();
  return {
    id: app.id, page: app.path, styles: ['assets/css/main.css', 'assets/css/lesson-view.css', `${folder}/style.css`], locales: `${folder}/locales.json`,
    messages: MESSAGES, equations: equations.flatMap(({latex}) => latex), main,
    // A classic script opens from a file in every browser. The function gives it the "await" of a module.
    script: `(async()=>{"use strict";${text.trim()}})();`,
    sources: Object.fromEntries(await Promise.all(used.map(async path => [path, digest(await read(path))]))),
  };
}

if (process.argv.includes('--check')) {
  for (const app of apps) {
    const path = await outdated(app);
    if (path) { console.error(`${lectureAppPackage(app.id)} is outdated: ${path} changed. Run npm run lecture:apps.`); process.exitCode = 1; }
  }
} else {
  const esbuild = await loadBundler();
  await mkdir(resolve(root, 'data/lecture-apps'), {recursive: true});
  for (const app of apps) {
    const result = await build(app, esbuild);
    await writeFile(resolve(root, lectureAppPackage(app.id)), `${JSON.stringify(result, null, 1)}\n`, 'utf8');
    console.log(`${app.id}: ${Math.round(result.script.length / 1000)} KB of code, ${Object.keys(result.sources).length} files.`);
  }
}
