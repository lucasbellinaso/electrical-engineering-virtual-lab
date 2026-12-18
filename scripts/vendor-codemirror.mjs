#!/usr/bin/env node
// Gera assets/vendor/codemirror/ a partir de clones git dos repositórios oficiais, SEM npm.
// Ferramenta de desenvolvimento (não faz parte de `npm test`). Determinística: mesmas tags => mesmos bytes.
//
// Uso:
//   node scripts/vendor-codemirror.mjs --fetch <dir>   # clona cada tag (git clone --depth 1) em <dir> e gera
//   node scripts/vendor-codemirror.mjs <dir>           # só gera, a partir de clones já existentes em <dir>
// Opções: --out <dir> (padrão assets/vendor/codemirror).
//
// O que faz por pacote: verifica o commit da tag; converte src/*.ts para JavaScript com
// node:module.stripTypeScriptTypes(mode:'transform') (Node >= 22.13; enums e parâmetros-propriedade são
// transformados); copia fontes JS puros; reescreve imports (bare e relativos) para caminhos relativos
// com extensão .js; copia LICENSE e package.json; escreve index.js (ponto de entrada) e MANIFEST.json.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { stripTypeScriptTypes } from 'node:module';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
let fetchDir = null, srcDir = null, outDir = resolve(root, 'assets/vendor/codemirror');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--fetch') fetchDir = resolve(args[++i]);
  else if (args[i] === '--out') outDir = resolve(args[++i]);
  else srcDir = resolve(args[i]);
}
srcDir = fetchDir ?? srcDir;
if (!srcDir) { console.error('uso: vendor-codemirror.mjs [--fetch] <dir-dos-clones> [--out <dir>]'); process.exit(2); }

// Versões fixadas. `name` = nome npm (usado nos imports), `dir` = pasta de saída, `entry` = módulo principal.
// `kind`: ts (src/*.ts), js (arquivos listados), copiados como estão.
const PKGS = [
  { name: '@codemirror/state', repo: 'codemirror/state', tag: '6.6.0', commit: '821d9b772a1d2d9c989b6ae472513380bf10136b', dir: 'codemirror-state', kind: 'ts', entry: 'index.js' },
  { name: '@codemirror/view', repo: 'codemirror/view', tag: '6.41.0', commit: 'a0a5ed946cfdfde61dcf33b131d551136378ccf9', dir: 'codemirror-view', kind: 'ts', entry: 'index.js' },
  { name: '@codemirror/commands', repo: 'codemirror/commands', tag: '6.10.3', commit: '6f83cb93abc81cb13993ce4805aafce45bfe2853', dir: 'codemirror-commands', kind: 'ts', entry: 'commands.js' },
  { name: '@codemirror/language', repo: 'codemirror/language', tag: '6.12.3', commit: 'f5af31eed71fa22e8c110d74e61098c0fb1c1acb', dir: 'codemirror-language', kind: 'ts', entry: 'index.js' },
  { name: '@codemirror/search', repo: 'codemirror/search', tag: '6.6.0', commit: '502b2e43fecbb4b49f631e1ba5dce05d1ad493ae', dir: 'codemirror-search', kind: 'ts', entry: 'search.js' },
  { name: '@codemirror/autocomplete', repo: 'codemirror/autocomplete', tag: '6.20.1', commit: '7cbf7fd3b8126fd2b8f3d29a0cb150ac31506fd1', dir: 'codemirror-autocomplete', kind: 'ts', entry: 'index.js' },
  { name: '@codemirror/lint', repo: 'codemirror/lint', tag: '6.9.5', commit: '296d74376596acd4c7aa4cd1cf00e877cdd2ff52', dir: 'codemirror-lint', kind: 'ts', entry: 'lint.js' },
  { name: 'codemirror', repo: 'codemirror/basic-setup', tag: '6.0.2', commit: '76462c05acb10fe77e0f04edd7fcddfeb9987abd', dir: 'codemirror-basic-setup', kind: 'ts', entry: 'codemirror.js' },
  { name: '@codemirror/legacy-modes', repo: 'codemirror/legacy-modes', tag: '6.5.2', commit: '693b4a3131352087ec6eed5e4b87094e45f86db5', dir: 'codemirror-legacy-modes', kind: 'js', files: ['mode/octave.js', 'mode/clike.js'], entry: null },
  { name: '@lezer/common', repo: 'lezer-parser/common', tag: '1.5.2', commit: 'de5f96276a2954c249de1475e8b03f79c20d9ce4', dir: 'lezer-common', kind: 'ts', entry: 'index.js' },
  { name: '@lezer/highlight', repo: 'lezer-parser/highlight', tag: '1.2.3', commit: '37e3eef517edd8e8dc8790419d04b61a7ac28420', dir: 'lezer-highlight', kind: 'ts', entry: 'highlight.js' },
  { name: '@lezer/lr', repo: 'lezer-parser/lr', tag: '1.4.8', commit: 'f81d6a25c3482aa7fc12434e9adea9d75c56ad08', dir: 'lezer-lr', kind: 'ts', entry: 'index.js' },
  { name: 'style-mod', repo: 'marijnh/style-mod', tag: '4.1.3', commit: 'f8a0376473b604184916ef2ae4f28edfaf653849', dir: 'style-mod', kind: 'js', srcPrefix: 'src', files: ['src/style-mod.js'], entry: 'style-mod.js' },
  { name: 'w3c-keyname', repo: 'marijnh/w3c-keyname', tag: '2.2.8', commit: '5ea93b04bb62230c7de4165e3a9b5c840f05cd44', dir: 'w3c-keyname', kind: 'js', files: ['index.js'], entry: 'index.js' },
  { name: 'crelt', repo: 'marijnh/crelt', tag: '1.0.6', commit: '25eabb104d50e160cd4e4acd9eed2eacb32b332b', dir: 'crelt', kind: 'js', files: ['index.js'], entry: 'index.js' },
  { name: '@marijn/find-cluster-break', repo: 'marijnh/find-cluster-break', tag: '1.0.2', commit: 'b0b1f10aa0c131cf53f2dc347a09544b4ae87324', dir: 'find-cluster-break', kind: 'js', srcPrefix: 'src', files: ['src/index.js'], entry: 'index.js' },
];
const byName = new Map(PKGS.map((p) => [p.name, p]));
const clone = (p) => join(srcDir, p.repo.split('/')[1]);

if (fetchDir) {
  await mkdir(fetchDir, { recursive: true });
  for (const p of PKGS) {
    const d = clone(p);
    await rm(d, { recursive: true, force: true });
    execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', p.tag, `https://github.com/${p.repo}.git`, d], { stdio: 'inherit' });
  }
}

const git = (d, ...a) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8' }).trim();
for (const p of PKGS) {
  const head = git(clone(p), 'rev-parse', 'HEAD');
  if (head !== p.commit) throw new Error(`${p.name}: commit ${head} difere do fixado ${p.commit} (${p.tag})`);
  const pj = JSON.parse(await readFile(join(clone(p), 'package.json'), 'utf8'));
  if (pj.version !== p.tag) throw new Error(`${p.name}: versão ${pj.version} difere da tag ${p.tag}`);
  for (const [dep, range] of Object.entries(pj.dependencies ?? {})) {
    const d = byName.get(dep);
    if (!d) throw new Error(`${p.name}: dependência ${dep} não vendorizada`);
    const m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
    if (!m) throw new Error(`${p.name}: faixa ${range} de ${dep} não é do tipo ^x.y.z`);
    const have = d.tag.split('.').map(Number), need = m.slice(1).map(Number);
    const cmp = have[0] - need[0] || have[1] - need[1] || have[2] - need[2];
    if (have[0] !== need[0] || cmp < 0) throw new Error(`${p.name} exige ${dep} ${range}, mas a versão fixada é ${d.tag}`);
  }
}

// Pasta de cada módulo de saída, relativa a outDir, para reescrever imports.
const rewriteSpec = (spec, fromFile) => {
  const fromDir = posix.dirname(fromFile); // relativo a outDir, com '/'
  let target;
  if (spec.startsWith('.')) {
    target = posix.join(fromDir, spec);
    if (!/\.[mc]?js$/.test(target)) target += '.js';
  } else {
    const hit = [...byName.keys()].filter((n) => spec === n || spec.startsWith(n + '/')).sort((a, b) => b.length - a.length)[0];
    if (!hit) throw new Error(`${fromFile}: import não resolvido: ${spec}`);
    const dep = byName.get(hit);
    if (spec === hit) {
      if (!dep.entry) throw new Error(`${fromFile}: ${spec} sem ponto de entrada`);
      target = posix.join(dep.dir, dep.entry);
    } else target = posix.join(dep.dir, spec.slice(hit.length + 1)) + '.js';
  }
  let rel = posix.relative(fromDir, target);
  if (!rel.startsWith('.')) rel = './' + rel;
  return rel;
};
const rewriteImports = (code, fromFile) =>
  code
    .replace(/(\b(?:from|import)\s*)(["'])([^"'\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${rewriteSpec(spec, fromFile)}${q}`)
    .replace(/(\bimport\s*\(\s*)(["'])([^"'\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${rewriteSpec(spec, fromFile)}${q}`);

const listTs = async (d) => (await readdir(d)).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts')).sort();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const total = { files: 0, bytes: 0 };
const manifest = [];

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

// Passo 1: lê/transforma todos os arquivos (ainda sem reescrever imports).
const FILES = new Map(); // caminho relativo a outDir -> {pkg, file, code, from}
for (const p of PKGS) {
  const src = clone(p);
  if (p.kind === 'ts') {
    for (const f of await listTs(join(src, 'src'))) {
      const ts = await readFile(join(src, 'src', f), 'utf8');
      const code = stripTypeScriptTypes(ts, { mode: 'transform', sourceMap: false });
      const file = f.replace(/\.ts$/, '.js');
      FILES.set(posix.join(p.dir, file), { pkg: p, file, code, ts, from: `src/${f}` });
    }
  } else {
    for (const f of p.files) {
      const code = await readFile(join(src, f), 'utf8');
      const rel = p.srcPrefix ? posix.relative(p.srcPrefix, f) : f;
      const file = p.entry && p.files.length === 1 ? p.entry : rel;
      const dts = await readFile(join(src, f.replace(/\.js$/, '.d.ts')), 'utf8').catch(() => '');
      FILES.set(posix.join(p.dir, file), { pkg: p, file, code, ts: dts, from: f });
    }
  }
}

// Passo 2: o modo "transform" não elimina imports/reexportações de nomes que só existem como TIPOS
// (interfaces, type aliases) quando não vêm marcados com `type`. Removemos o especificador se o módulo
// de destino o declara só como tipo no fonte TypeScript.
const resolveTarget = (spec, fromPath) => {
  const rel = rewriteSpec(spec, fromPath);
  return posix.normalize(posix.join(posix.dirname(fromPath), rel));
};
const SPEC = /\b(import|export)(\s*)\{([^}]*)\}(\s*from\s*)(["'])([^"'\n]+)\5/g;
const parseSpecs = (list) => list.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
  const m = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(x);
  if (!m) throw new Error(`especificador inesperado: ${x}`);
  return { name: m[1], alias: m[2] ?? m[1] };
});
// Um nome é "só tipo" em um módulo se o FONTE TypeScript o declara como interface/type (e não como valor) ou
// se o reexporta de um módulo onde é só tipo. Em caso de dúvida o especificador é mantido: um engano vira
// SyntaxError de ligação (visível ao importar o módulo), nunca um ReferenceError silencioso.
const typeMemo = new Map();
const isTypeOnly = (path, name, seen = new Set()) => {
  const key = `${path}\0${name}`;
  if (typeMemo.has(key)) return typeMemo.get(key);
  if (seen.has(key)) return false;
  seen.add(key);
  const f = FILES.get(path);
  if (!f) throw new Error(`módulo inexistente: ${path}`);
  const ts = f.ts ?? '';
  const q = name.replace(/\$/g, '\\$');
  const typeDecl = new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:interface|type)\\s+${q}\\b(?!\\s*\\{[^}]*\\}\\s*from)`, 'm').test(ts);
  const valueDecl = new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(?:const\\s+enum|enum|class|function\\s*\\*?|const|let|var)\\s+${q}\\b`, 'm').test(ts)
    || new RegExp(`[,\\s]${q}\\s*=`, 'm').test(f.code);
  let result = false;
  if (typeDecl && !valueDecl) result = true;
  else if (!typeDecl && !valueDecl) {
    for (const m of ts.matchAll(/^export\s+(?:type\s*)?\{([^}]*)\}\s*from\s*(["'])([^"'\n]+)\2/gm)) {
      if (parseSpecs(m[1].replace(/\btype\s+/g, '')).some((x) => x.alias === name && isTypeOnly(resolveTarget(m[3], path), x.name, seen))) { result = true; break; }
    }
  }
  seen.delete(key);
  typeMemo.set(key, result);
  return result;
};
let elided = 0;
for (const [path, f] of FILES) {
  f.code = f.code.replace(SPEC, (all, kw, sp1, list, sp2, q, spec) => {
    const dest = resolveTarget(spec, path);
    const specs = parseSpecs(list), keep = specs.filter((x) => !isTypeOnly(dest, x.name));
    elided += specs.length - keep.length;
    if (keep.length === specs.length) return all;
    if (!keep.length) return '';
    return `${kw}${sp1}{ ${keep.map((x) => (x.alias === x.name ? x.name : `${x.name} as ${x.alias}`)).join(', ')} }${sp2}${q}${spec}${q}`;
  });
}

// Passo 3: reescreve imports para caminhos relativos e grava.
const byPkg = new Map(PKGS.map((p) => [p, []]));
for (const [path, f] of FILES) {
  const code = rewriteImports(f.code, path);
  const target = join(outDir, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, code);
  byPkg.get(f.pkg).push({ file: f.file, source: f.from, sha256: sha(Buffer.from(code)) });
}
for (const p of PKGS) {
  const src = clone(p), dst = join(outDir, p.dir);
  await cp(join(src, 'LICENSE'), join(dst, 'LICENSE'));
  await cp(join(src, 'package.json'), join(dst, 'package.json'));
  manifest.push({ name: p.name, version: p.tag, repo: `https://github.com/${p.repo}`, commit: p.commit, dir: p.dir, files: byPkg.get(p) });
}
console.log(`especificadores só-de-tipo removidos: ${elided}`);

// Ponto de entrada. Reexporta a superfície necessária ao editor do EEVL Scripts.
const entry = `// Gerado por scripts/vendor-codemirror.mjs. Não editar à mão. Veja README.md desta pasta.
// Ponto de entrada do CodeMirror 6 vendorizado (MIT). Reexporta a API necessária ao EEVL Scripts.
export * from './codemirror-state/index.js';
export * from './codemirror-view/index.js';
export * from './codemirror-commands/commands.js';
export * from './codemirror-language/index.js';
export * from './codemirror-search/search.js';
export * from './codemirror-autocomplete/index.js';
export * from './codemirror-lint/lint.js';
export { basicSetup, minimalSetup } from './codemirror-basic-setup/codemirror.js';
export { octave } from './codemirror-legacy-modes/mode/octave.js';
export { c as cLanguage } from './codemirror-legacy-modes/mode/clike.js';
export { Tree, NodeType, NodeProp } from './lezer-common/index.js';
export { Tag, tags, classHighlighter, tagHighlighter, styleTags } from './lezer-highlight/highlight.js';
`;
await writeFile(join(outDir, 'index.js'), entry);

// Medidas finais e README.
const walk = async (d) => { let r = []; for (const e of await readdir(d, { withFileTypes: true })) { const q = join(d, e.name); if (e.isDirectory()) r = r.concat(await walk(q)); else r.push(q); } return r; };
await writeFile(join(outDir, 'MANIFEST.json'), JSON.stringify({ generator: 'scripts/vendor-codemirror.mjs', packages: manifest }, null, 2) + '\n');
const readme = () => `# CodeMirror 6 (vendorizado)

Cópia local, sem npm e sem CDN, do CodeMirror 6 e de suas dependências diretas, todas sob licença MIT
(o LICENSE de cada pacote, com a autoria original, está na pasta do pacote). Este diretório é GERADO por
\`scripts/vendor-codemirror.mjs\`; não edite à mão. É carregado pelo editor do EEVL Scripts experimental
(\`experiments/scripts/editor.js\`, por \`import()\` dinâmico; se falhar, a página volta ao \`<textarea>\`).

Ponto de entrada: \`index.js\` (reexporta state, view, commands, language, search, autocomplete, lint, o
\`basicSetup\`/\`minimalSetup\`, os modos \`octave\` e \`c\` (exportado como \`cLanguage\`) do legacy-modes e \`Tag\`/\`tags\`/\`classHighlighter\`/\`tagHighlighter\`
do lezer/highlight). Uso: \`import {EditorView, EditorState, basicSetup, StreamLanguage, octave} from '.../index.js'\`.

## Versões (tags de release mais recentes na data da geração; commits conferidos pelo script)

| Pacote npm | Tag | Commit | Repositório |
| --- | --- | --- | --- |
${PKGS.map((p) => `| \`${p.name}\` | ${p.tag} | \`${p.commit}\` | https://github.com/${p.repo} |`).join('\n')}

Compatibilidade verificada contra os campos \`dependencies\` de cada \`package.json\` (cópias na pasta de cada
pacote): todas as faixas exigidas são satisfeitas pelas versões acima (por exemplo, \`@codemirror/view\` 6.41.0
exige \`@codemirror/state\` ^6.6.0; \`@codemirror/language\` 6.12.3 exige \`@lezer/common\` ^1.5.0). O pacote
\`codemirror\` (basic-setup) fica em \`codemirror-basic-setup/\`. De \`@codemirror/legacy-modes\` só se incluem
\`mode/octave.js\` e \`mode/clike.js\` (os demais modos não são necessários).

## Como foi gerado (reprodutível, sem npm)

\`\`\`text
node scripts/vendor-codemirror.mjs --fetch /tmp/cm-src   # git clone --depth 1 --branch <tag> de cada repositório e gera
node scripts/vendor-codemirror.mjs /tmp/cm-src           # só gera, a partir de clones existentes
\`\`\`

Requer Node >= 22.13 e git (acesso ao GitHub só para clonar). O script: (1) confere que o commit de cada clone é
o fixado e que a versão do package.json é a da tag; (2) converte cada \`src/*.ts\` para JavaScript com
\`node:module.stripTypeScriptTypes(code, {mode: 'transform'})\` (enums e parâmetros-propriedade são
transformados; sem bundler: a estrutura de arquivos do fonte é mantida); (3) remove especificadores de
import/reexportação que são apenas tipos no fonte (o modo \`transform\` não os elimina); (4) reescreve todos os
imports (\`@codemirror/state\`, \`@lezer/common\`, \`style-mod\`, ...) para caminhos relativos com extensão
\`.js\`; (5) copia pacotes em JavaScript puro (style-mod, w3c-keyname, crelt, find-cluster-break, modos octave e clike)
e os LICENSE/package.json; (6) grava \`index.js\`, \`MANIFEST.json\` (SHA-256 de cada arquivo gerado e arquivo
de origem) e este README. Os pacotes lezer não precisam de arquivos \`.grammar\` nem de gerador. Diferença em
relação aos \`dist/\` publicados no npm: não há bundle único por pacote nem constantes inlinadas (\`const enum\`
vira objeto enum comum); o comportamento é o mesmo. A validação é funcional (navegador, ver abaixo); não houve
comparação byte a byte com o npm, que não estava acessível.

## Tamanho

\${SIZE}

## Content Security Policy (decisão tomada: ShadowRoot)

A CSP atual do EEVL Scripts (\`style-src 'self'\`, sem \`unsafe-eval\`) NÃO bloqueia nenhum script do CodeMirror
(não usa eval/Function), mas o \`style-mod\` injeta as folhas de estilo do editor num elemento \`<style>\` quando o
editor é montado no \`document\`, e isso viola \`style-src\` (\`style-src-elem\`, bloqueado). Duas saídas, nenhuma
aplicada ao site (adotada a 1, em \`experiments/scripts/editor.js\`; a CSP do site não foi alterada):

1. Montar o editor dentro de um ShadowRoot (\`new EditorView({parent, root: shadowRoot})\`): o style-mod usa
   \`adoptedStyleSheets\`, que a CSP atual aceita. Testado em \`tests/browser/codemirror.html?mode=shadow\`:
   0 violações. Implica que estilos externos da página (por exemplo \`main.css\`) não alcançam o editor; o tema
   do editor precisa ser fornecido por \`EditorView.theme\`/\`HighlightStyle\` ou por \`adoptedStyleSheets\` próprio.
2. Alterar a CSP para \`style-src 'self' 'unsafe-inline'\` (ou \`style-src-elem\` com nonce via
   \`EditorView.cspNonce\`, o que em página estática exige nonce fixo e é fraco). Enfraquece a CSP; requer decisão.

## Verificação

\`node scripts/check-codemirror-browser.mjs\` (Chrome headless via CDP, sem dependências): monta o editor sob a
mesma CSP do EEVL Scripts, em modo ShadowRoot (deve passar sem violações) e em modo document (documenta as violações
de \`style-src-elem\` esperadas). Testa destaque Octave, undo/redo, busca, lint, autocompletar e a ausência de eval.
O editor do EEVL Scripts é verificado na página real por \`node scripts/check-script-studio-browser.mjs\` (ver
\`tests/browser/README.md\`).

Offline: a página experimental do EEVL Scripts ainda não está no catálogo, no manifesto offline nem no service worker, então
nada precisou mudar ali. Quando ganhar entrada em \`data/simulators.json\`, esta pasta (e \`assets/js/script\`) terá de ser
listada em \`offlineDependencies\`, pois \`scripts/build-offline-manifest.mjs\` não analisa os imports de arquivos em
\`assets/vendor/\`.
`;
let js = 0, all = 0, n = 0;
for (const f of await walk(outDir)) { const sz = (await stat(f)).size; all += sz; n++; if (f.endsWith('.js')) js += sz; }
const kib = (b) => (b / 1024).toFixed(0) + ' KiB';
// `\${SIZE}` é calculado depois de medir os JS; o README ocupa pouco e é medido junto na próxima geração.
let jsAll = Buffer.concat(await Promise.all((await walk(outDir)).filter((f) => f.endsWith('.js')).sort().map((f) => readFile(f))));
const gz = gzipSync(jsAll, { level: 9 }).length;
const SIZE = `Total em disco: ${kib(all)} em ${n} arquivos (JavaScript: ${kib(js)}; ${kib(gz)} comprimido com gzip). O que o navegador baixa depende dos imports estáticos do \`index.js\` (ele importa tudo; um ponto de entrada menor reduz o custo).`;
await writeFile(join(outDir, 'README.md'), readme().replace('\${SIZE}', SIZE));
console.log(`ok: ${n + 1} arquivos, ${kib(all)} (JS ${kib(js)}, gzip ${kib(gz)}) em ${relative(root, outDir) || outDir}`);
