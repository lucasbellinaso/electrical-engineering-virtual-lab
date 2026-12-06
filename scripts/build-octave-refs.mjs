/**
 * Gera tests/script-studio/octave/runtime.expected.json avaliando no GNU Octave as expressões de
 * tests/script-studio/octave/cases.mjs. Ferramenta de desenvolvimento (Node + octave-cli); o site não
 * depende dela. Uso: node scripts/build-octave-refs.mjs [--octave caminho/do/octave-cli] [--only-missing]
 *
 * Casos com `pkg` (por exemplo ['signal'] para xcorr e hann, ['control'] para nyquist/rlocus): o gerador executa
 * `pkg load <pacote>` dentro do bloco do caso; se o pacote não está instalado (ou a função falha), o caso é ignorado
 * com um aviso e NÃO entra no JSON (o teste correspondente continua `todo`), sem impedir as demais referências. Casos sem
 * `pkg` que dão erro no Octave continuam sendo erro fatal. Nunca escreve valores que o Octave não calculou.
 */
import { writeFile, mkdtemp, rm, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { cases: allCases } = await import(new URL('../tests/script-studio/octave/cases.mjs', import.meta.url));
const targetFile = join(root, 'tests/script-studio/octave/runtime.expected.json');
// --only-missing: mantém as referências já gravadas (com a versão do Octave de cada uma) e calcula só os casos sem referência.
// Sem a opção, tudo é recalculado e cada resultado grava a versão do Octave usada (campo `octave` da entrada).
const onlyMissing = process.argv.includes('--only-missing');
const oldFile = await readFile(targetFile, 'utf8').then(JSON.parse).catch(() => null);
const kept = onlyMissing && oldFile ? oldFile.results : {};
const cases = allCases.filter((c) => !(c.id in kept));
const argOct = process.argv.indexOf('--octave');
const octave = argOct > 0 ? process.argv[argOct + 1] : 'octave-cli';

/** Há ';' fora de colchetes e parênteses (várias instruções)? */
function topLevelSemicolon(src) {
  let depth = 0;
  for (const ch of src) {
    if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth--;
    else if (ch === ';' && depth === 0) return true;
  }
  return false;
}

const ids = new Set();
for (const c of allCases) {
  if (!/^[a-z0-9-]+$/.test(c.id)) throw Error(`id inválido: ${c.id}`);
  if (ids.has(c.id)) throw Error(`id repetido: ${c.id}`);
  if (c.octave.includes("'") && c.octave.includes('"')) throw Error(`use um só tipo de aspas: ${c.id}`);
  if (topLevelSemicolon(c.octave)) throw Error(`várias instruções em octave; use setup: ${c.id}`);
  if (c.pkg !== undefined && !(Array.isArray(c.pkg) && c.pkg.every((p) => /^[a-z][a-z0-9-]*$/.test(p)))) throw Error(`pkg inválido: ${c.id}`);
  ids.add(c.id);
}

// Codificador em Octave: imprime uma linha JSON por caso. Não finitos viram "Inf", "-Inf", "NaN".
const prelude = String.raw`1;
function out = encnum(x)
  x = x(:).';
  parts = cell(1, numel(x));
  for k = 1:numel(x)
    if isfinite(x(k)), parts{k} = sprintf('%.17g', x(k));
    elseif isnan(x(k)), parts{k} = '"NaN"';
    elseif x(k) > 0, parts{k} = '"Inf"';
    else, parts{k} = '"-Inf"'; end
  end
  out = ['[' strjoin(parts, ',') ']'];
end
function emit(id, v)
  if ischar(v), cls = 'char'; elseif islogical(v), cls = 'logical'; else, cls = 'double'; end
  if ~isnumeric(v) && ~islogical(v) && ~ischar(v), error('tipo não suportado: %s', class(v)); end
  if ndims(v) ~= 2, error('arrays N-D nao suportados; use squeeze'); end
  d = double(v);
  s = size(d);
  if iscomplex(d)
    printf('{"id":"%s","class":"%s","size":[%d,%d],"re":%s,"im":%s}\n', id, cls, s(1), s(2), encnum(real(d)), encnum(imag(d)));
  else
    printf('{"id":"%s","class":"%s","size":[%d,%d],"re":%s}\n', id, cls, s(1), s(2), encnum(d));
  end
end
`;

let body = prelude;
for (const c of cases) {
  const load = (c.pkg || []).map((p) => `pkg load ${p};`).join(' ');
  body += `try\n  ${load}\n  ${c.setup || ''}\n  v__ = ${c.octave};\n  emit('${c.id}', v__);\ncatch err__\n  printf('{"id":"%s","error":"%s"}\\n', '${c.id}', strrep(err__.message, '"', ''''));\nend\n`;
}

const dir = await mkdtemp(join(tmpdir(), 'eevl-octave-'));
try {
  const file = join(dir, 'refs.m');
  await writeFile(file, body, 'utf8');
  const ver = spawnSync(octave, ['--version'], { encoding: 'utf8' });
  if (ver.status !== 0) throw Error(`octave-cli não encontrado (${octave})`);
  const version = (ver.stdout.match(/version\s+([\d.]+)/i) || [])[1] || 'desconhecida';
  const run = spawnSync(octave, ['-q', '--no-gui', '--norc', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw Error(`Octave falhou:\n${run.stderr}`);
  const results = {};
  for (const line of run.stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    const r = JSON.parse(line);
    const { id, ...rest } = r;
    results[id] = rest;
  }
  for (const c of cases) if (!results[c.id]) throw Error(`sem resultado para ${c.id}`);
  const withPkg = new Set(cases.filter((c) => c.pkg && c.pkg.length).map((c) => c.id));
  const skipped = Object.entries(results).filter(([id, r]) => r.error && withPkg.has(id));
  for (const [id, r] of skipped) {
    console.warn(`AVISO: ${id} ignorado (pacote ${cases.find((c) => c.id === id).pkg.join(', ')} ausente ou erro): ${r.error}`);
    delete results[id];
  }
  const errors = Object.entries(results).filter(([, r]) => r.error);
  if (errors.length) throw Error(`casos com erro no Octave:\n${errors.map(([id, r]) => `${id}: ${r.error}`).join('\n')}`);
  const target = targetFile;
  const ordered = {};
  for (const c of allCases) {
    if (kept[c.id]) ordered[c.id] = kept[c.id];
    else if (results[c.id]) ordered[c.id] = { octave: version, ...results[c.id] };
  }
  const topVersion = onlyMissing && oldFile ? oldFile.octave : version;
  const json = `${JSON.stringify({ generator: 'scripts/build-octave-refs.mjs', octave: topVersion, results: ordered }, null, 1)}\n`;
  const old = await readFile(target, 'utf8').catch(() => null);
  await writeFile(target, json, 'utf8');
  console.log(`${Object.keys(ordered).length} de ${allCases.length} referências (Octave ${version})${old === json ? ', sem mudanças' : ''}${skipped.length ? `; ${skipped.length} ignorada(s) por falta de pacote (casos com pkg)` : ''}.`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
