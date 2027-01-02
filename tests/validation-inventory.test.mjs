// Inventário de evidências de validação (V0 do plano de validação numérica): esquema, caminhos, citações,
// cobertura das pastas de cada frente e Markdown gerado em dia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COVERAGE_OUTPUT, MODES_OUTPUT, OUTPUT, coverageSummary, coveredBy, isModeParam, loadCoverage, loadInventory, loadModes, modeCoverage,
  modeSummary, modeUniverse, renderCoverage, renderInventory, renderModes, validateCoverage, validateInventory, validateModes,
} from '../scripts/lib/validation-inventory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// A suíte não lê os arquivos citados em `fontes` (mudam em outras PRs) nem lista a raiz de docs/: essas conferências ficam no
// gerador, que falha ao regenerar o Markdown. Aqui: esquema, caminhos, cobertura das pastas de validação e Markdown em dia.
const SUITE = { lines: false, coverage: (rule) => rule.pasta !== 'docs' };

test('o inventário passa na validação de esquema, caminhos e cobertura das pastas de validação', async () => {
  const fronts = await loadInventory(root);
  assert.ok(fronts.length >= 2, 'esperava ao menos as frentes SEP e conversores');
  const errors = await validateInventory(root, fronts, SUITE);
  assert.deepEqual(errors, []);
});

test('docs/validation/INVENTARIO.md está em dia com os JSON', async () => {
  const fronts = await loadInventory(root);
  const md = await renderInventory(root, fronts);
  const cur = await readFile(join(root, OUTPUT), 'utf8');
  assert.equal(cur, md, 'rode node scripts/build-validation-inventory.mjs');
});

test('as frentes SEP e conversores cobrem os relatórios que a revisão da #1101 apontou como omitidos', async () => {
  const fronts = await loadInventory(root);
  const cited = fronts.flatMap((f) => f.entradas.flatMap((e) => [...e.relatorios, ...e.scripts, ...e.fixtures]));
  for (const p of [
    'docs/SEP-VALIDACAO-RMS-EMT.md', 'docs/SEP-IEEE30.md', 'scripts/validacao-ieee30',
    'scripts/validation/fastsim-buck-ccm-dcm', 'scripts/validation/fastsim-foc', 'scripts/validation/fastsim-induction',
    'scripts/validation/fastsim-dab-recovery', 'scripts/validation/fastsim-xcos', 'scripts/validation/fastsim-clarke-park-analytic',
  ]) assert.ok(coveredBy(p, cited), `${p} deveria estar catalogado`);
});

test('coveredBy aceita a pasta, um arquivo dentro dela ou um arquivo citado dentro da pasta exigida', () => {
  assert.ok(coveredBy('scripts/validation/a', ['scripts/validation/a/']));
  assert.ok(coveredBy('scripts/validation/a', ['scripts/validation/a/README.md']));
  assert.ok(coveredBy('scripts/validation/a/x.md', ['scripts/validation/a']));
  assert.ok(!coveredBy('scripts/validation/ab', ['scripts/validation/a']));
});

test('a validação recusa esquema inválido, caminho inexistente, linha fora do arquivo e pasta sem cobertura', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eevl-inv-'));
  try {
    await mkdir(join(dir, 'docs/validation/inventario'), { recursive: true });
    await mkdir(join(dir, 'scripts/validation/fastsim-a'), { recursive: true });
    await mkdir(join(dir, 'scripts/validation/fastsim-b'), { recursive: true });
    await writeFile(join(dir, 'scripts/validation/fastsim-a/README.md'), 'um\ndois\n');
    const entry = {
      id: 'X-1', frente: 'F', titulo: 't', requisito: 'r', implementacao: [], relatorios: ['scripts/validation/fastsim-a/README.md'],
      scripts: ['scripts/validation/nao-existe'], fixtures: [], testes: ['tests/x.test.mjs'],
      referencia: [{ ferramenta: 'f', versao: 'v', tipo: 'outra' }], metodo: 'm', tolerancia: 't', escopo: 'e', resultado: 'r',
      resultado_negativo: '', nivel: 'analitico', estado: 'aprovado', referencia_reexecutada_no_ci: false, lacunas: [],
      prioridade: 'P1', acao: 'reusar', justificativa: 'j', fontes: ['scripts/validation/fastsim-a/README.md:9'],
    };
    const front = {
      ordem: 1, frente: 'F', titulo: 'F', base: '0'.repeat(40), data: '2027-01-02',
      cobertura: [{ pasta: 'scripts/validation', prefixo: 'fastsim-' }], entradas: [entry, { ...entry }], nao_catalogados: [], observacoes: [],
    };
    await writeFile(join(dir, 'docs/validation/inventario/f.json'), JSON.stringify(front));
    const errors = await validateInventory(dir, await loadInventory(dir));
    const has = (re) => assert.ok(errors.some((e) => re.test(e)), `esperava erro ${re}: ${errors.join(' | ')}`);
    has(/estado inválido/);
    has(/tipo de referência inválido/);
    has(/caminho inexistente scripts\/validation\/nao-existe/);
    has(/caminho inexistente tests\/x\.test\.mjs/);
    has(/linha fora do arquivo/);
    has(/id repetido/);
    has(/fastsim-b não está em nenhuma entrada/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('matriz de cobertura por componente: um item por tipo do catálogo, evidências e ids válidos, Markdown em dia', async () => {
  const fronts = await loadInventory(root), cov = await loadCoverage(root);
  assert.deepEqual(await validateCoverage(root, cov, fronts, { lines: false }), []);
  assert.equal(await readFile(join(root, COVERAGE_OUTPUT), 'utf8'), renderCoverage(cov), 'rode node scripts/build-validation-inventory.mjs');
  const s = coverageSummary(cov);
  assert.equal(s.total, Object.keys(cov.catalog).length);
  assert.equal(s.independent + s.outside + s.regression + s.none + s.nonNumeric, s.total);
});

test('cobertura por modo: só modos do catálogo, testes que existem, Markdown em dia', async () => {
  const cov = await loadCoverage(root), modes = await loadModes(root);
  assert.deepEqual(await validateModes(root, modes, cov), []);
  assert.equal(await readFile(join(root, MODES_OUTPUT), 'utf8'), renderModes(cov, modes), 'rode node scripts/build-validation-inventory.mjs');
  const s = modeSummary(modeCoverage(cov, modes));
  assert.equal(s.total, modeUniverse(cov).length);
  assert.ok(s.independent <= s.run && s.run <= s.total);
});

test('modos: desenho, saídas exibidas, pinos de medição e análises por período não contam', () => {
  const choice = { kind: 'choice', choices: ['a', 'b'] }, bool = { kind: 'bool' };
  for (const p of ['view', 'symbolStyle', 'connIcon', 'show_P', 'measure', 'measureTj', 'analysisSwitch', 'portKind']) assert.ok(!isModeParam(p, choice), p);
  assert.ok(isModeParam('level', choice));
  assert.ok(isModeParam('extP', bool));
  assert.ok(!isModeParam('R', { kind: 'number' }));
});
