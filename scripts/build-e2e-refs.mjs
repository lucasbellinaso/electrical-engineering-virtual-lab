/**
 * Gera tests/script-studio/e2e/expected.json executando no GNU Octave cada script de
 * tests/script-studio/e2e/*.m e registrando o valor FINAL de todas as variáveis do workspace.
 * Ferramenta de desenvolvimento (Node + octave-cli); o site não depende dela.
 * Uso: node scripts/build-e2e-refs.mjs [--octave caminho/do/octave-cli]
 */
import { writeFile, mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const dirE2e = join(root, 'tests/script-studio/e2e');
const argOct = process.argv.indexOf('--octave');
const octave = argOct > 0 ? process.argv[argOct + 1] : 'octave-cli';

const files = (await readdir(dirE2e)).filter((f) => /^[a-z0-9-]+\.m$/.test(f)).sort();
if (!files.length) throw Error(`nenhum script em ${dirE2e}`);

// Codificador (mesmo formato de build-octave-refs.mjs): não finitos viram "Inf", "-Inf", "NaN".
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
function emit(name, v)
  if ischar(v), cls = 'char'; elseif islogical(v), cls = 'logical'; elseif isnumeric(v), cls = 'double';
  else, error('tipo não suportado em %s: %s', name, class(v)); end
  d = double(v);
  s = size(d);
  if iscomplex(d)
    printf('@@E2E {"name":"%s","class":"%s","size":[%d,%d],"re":%s,"im":%s}\n', name, cls, s(1), s(2), encnum(real(d)), encnum(imag(d)));
  else
    printf('@@E2E {"name":"%s","class":"%s","size":[%d,%d],"re":%s}\n', name, cls, s(1), s(2), encnum(d));
  end
end
`;

/** Um arquivo de driver por script: executa o script no workspace do driver e emite as variáveis finais. */
function driverFor(absSource) {
  return `${prelude}
__e2e_src__ = '${absSource.replace(/'/g, "''")}';
try
  source(__e2e_src__);
catch __e2e_err__
  printf('@@E2E {"error":"%s"}\\n', strrep(__e2e_err__.message, '"', ''''));
end
__e2e_names__ = who;
for __e2e_k__ = 1:numel(__e2e_names__)
  __e2e_n__ = __e2e_names__{__e2e_k__};
  if strcmp(__e2e_n__, 'ans') || strncmp(__e2e_n__, '__e2e', 5)
    continue
  end
  emit(__e2e_n__, eval(__e2e_n__));
end
`;
}

const ver = spawnSync(octave, ['--version'], { encoding: 'utf8' });
if (ver.status !== 0) throw Error(`octave-cli não encontrado (${octave})`);
const version = (ver.stdout.match(/version\s+([\d.]+)/i) || [])[1] || 'desconhecida';

const dir = await mkdtemp(join(tmpdir(), 'eevl-e2e-'));
const scripts = {};
const failures = [];
try {
  for (const [i, f] of files.entries()) {
    const id = basename(f, '.m');
    const drv = join(dir, `driver-${i}.m`);
    await writeFile(drv, driverFor(join(dirE2e, f)), 'utf8');
    const run = spawnSync(octave, ['-q', '--no-gui', '--norc', drv], { encoding: 'utf8', cwd: dir, maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw Error(`Octave falhou em ${f}:\n${run.stderr}`);
    const vars = {};
    let error = null;
    for (const line of run.stdout.split('\n')) {
      if (!line.startsWith('@@E2E ')) continue;
      const r = JSON.parse(line.slice(6));
      if (r.error !== undefined) error = r.error;
      else {
        const { name, ...rest } = r;
        vars[name] = rest;
      }
    }
    if (error) failures.push(`${f}: ${error}`);
    scripts[id] = { file: f, vars: Object.fromEntries(Object.keys(vars).sort().map((k) => [k, vars[k]])) };
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
if (failures.length) throw Error(`scripts com erro no Octave:\n${failures.join('\n')}`);

const json = `${JSON.stringify({ generator: 'scripts/build-e2e-refs.mjs', octave: version, scripts }, null, 1)}\n`;
const target = join(dirE2e, 'expected.json');
const old = await readFile(target, 'utf8').catch(() => null);
await writeFile(target, json, 'utf8');
const nVars = Object.values(scripts).reduce((n, s) => n + Object.keys(s.vars).length, 0);
console.log(`${files.length} scripts, ${nVars} variáveis (Octave ${version})${old === json ? ', sem mudanças' : ''}.`);
