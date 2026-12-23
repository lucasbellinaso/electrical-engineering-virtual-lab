// CSV files kept in the model and chosen by a parameter (docs/FAST-SIM.md, "Arquivos de sinais"): what a from_file reads in each scenario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileOf, tableName, tableText, withFiles } from '../assets/js/fastsim/signal-file.js';
import { runModel, runScriptRole } from '../assets/js/fastsim/runner.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { makeLoader } from './helpers/harness.mjs';

const TEXT = `evlm 1
model perfis
  parameters
    entrada = param('sol.csv', choices=['sol.csv', 'sombra.csv'])
  end
  scenarios
    sol = scenario(label='Sol', values={entrada: 'sol.csv'})
    sombra = scenario(label='Sombra', values={entrada: 'sombra.csv'})
  end
  netlist
    FF1 = from_file(y=u, file=entrada, interp='steps')   % perfil
    FF2 = from_file(y=v, file='sol.csv')
    FF3 = from_file(y=w, file='antigo', fileData='0 3;1 3')
    P1 = probe(u=u, name='u')
    P2 = probe(u=v, name='v')
    P3 = probe(u=w, name='w')
  end
  simulation = transient(tStop=0.01, dt=1e-3, decimation=1)

  \`\`\`csv file=sol.csv
  t;G
  0;1000,5
  1;1000,5
  \`\`\`

  \`\`\`csv file=sombra.csv
  0,50
  1,50
  \`\`\`
end
`;
const real = (v) => v.problems.validation.filter((p) => p.severity === 'error').map((p) => [p.code, p.params.file]);

test('the parameter chooses the file; a name reads it directly; a table of the block is as it was', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-csv-')), loader = makeLoader(dir), last = async (m, p) => { const s = (await runModel(m, p, { loader })).signals; return ['u', 'v', 'w'].map((k) => s[k].at(-1)); };
  const v = createEvlmDocument(TEXT).view; assert.deepEqual(real(v), []); assert.ok(v.canSimulate);
  assert.deepEqual(v.model.files, { 'sol.csv': '0 1000.5;1 1000.5', 'sombra.csv': '0 50;1 50' });
  assert.deepEqual(await last(v.model, {}), [1000.5, 1000.5, 3]); assert.deepEqual(await last(v.model, { entrada: "'sombra.csv'" }), [50, 1000.5, 3]);
  assert.deepEqual(await last(createEvlmDocument(TEXT, { values: { entrada: 'sombra.csv' } }).view.model, {}), [50, 1000.5, 3], 'as Simulate all compiles it');
  await assert.rejects(last(v.model, { entrada: "'chuva.csv'" }), /FF1: o arquivo 'chuva\.csv' não está no modelo/);
  assert.equal((await runScriptRole({ ...v.model, scripts: { ...v.model.scripts, init: 'q = 1;' } }, 'init', {}, { loader })).vars.q, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('the text keeps the files in fences: added, changed, taken out and printed', () => {
  const doc = createEvlmDocument(TEXT), edit = (fn) => { const m = structuredClone(doc.view.model); fn(m); applyDiagram(doc, m, doc.view.viewRevision); }, was = doc.text;
  edit(() => {}); assert.equal(doc.text, was);
  edit((m) => { m.files['chuva.csv'] = '0 1 2;1 3 4'; m.parameters.entrada.choices.push('chuva.csv'); });
  assert.match(doc.text, /```csv file=chuva\.csv\n\s*0,1,2\n\s*1,3,4\n\s*```/); assert.match(doc.text, /choices=\['sol\.csv', 'sombra\.csv', 'chuva\.csv'\]/); assert.match(doc.text, /1;1000,5/, 'the others as the person wrote them');
  edit((m) => { m.files['chuva.csv'] = '0 9 9;1 9 9'; }); assert.match(doc.text, /file=chuva\.csv\n\s*0,9,9/); assert.equal(doc.text.match(/chuva\.csv\n/g).length, 1);
  edit((m) => { delete m.files['sombra.csv']; m.parameters.entrada.choices.splice(1, 1); }); assert.ok(!/csv file=sombra/.test(doc.text));
  const again = createEvlmDocument(printEvlmModel(doc.view.model).text).view.model; assert.deepEqual(again.files, doc.view.model.files);
  assert.deepEqual(again.diagram.components.filter((c) => c.type === 'from_file').map((c) => c.params.file).sort(), ['antigo', 'entrada', 'sol.csv']);
  assert.match(printEvlmModel(doc.view.model).text, /file=entrada, interp=steps/);
});

test('a file that is not there, or that is not a table, is an error in its line', () => {
  const of = (a, b) => real(createEvlmDocument(TEXT.replace(a, b)).view);
  assert.deepEqual(of("file='sol.csv')", "file='falta.csv')"), [['E106', 'falta.csv']]); assert.deepEqual(of("'sombra.csv'])", "'sombra.csv', 'x.csv'])"), [['E106', 'x.csv']]);
  assert.deepEqual(of('  1,50\n', '  1,50\n  oi\n'), [['E123', 'sombra.csv']]);
});

test('a table that leaves the block for the files of the model leaves the line too, and a file name is not lost in the text', () => {
  const doc = createEvlmDocument("evlm 1\nmodel m\n  netlist\n    F = from_file(y=u, file='a.csv', fileData='0 1;1 2')\n    T = to_file(u=u, file='saida.csv')\n  end\nend\n"), params = (id) => doc.view.model.diagram.components.find((c) => c.id === id).params;
  assert.equal(params('F').file, 'a.csv'); assert.equal(params('T').file, 'saida.csv');
  const m = structuredClone(doc.view.model); m.files = { 'a.csv': '0 1;1 2' }; m.diagram.components.find((c) => c.id === 'F').params.fileData = ''; applyDiagram(doc, m, doc.view.viewRevision);
  assert.match(doc.text, /F = from_file\(y=u, file='a\.csv'\)/); assert.deepEqual(real(doc.view), []); assert.ok(doc.view.canSimulate);
});

test('names and tables: what fits in the text, and a block inside a submodel', () => {
  assert.equal(tableName("C:\\dados\\Dia de sol 'a'.csv"), 'Dia_de_sol_a_.csv'); assert.equal(tableName('  '), 'dados.csv'); assert.equal(tableText('0 1;1 2'), '0,1\n1,2');
  assert.equal(fileOf('entrada', { entrada: "'a.csv'" }), 'a.csv'); assert.equal(fileOf('b.csv', { entrada: "'a.csv'" }), 'b.csv');
  const block = (file) => ({ components: [{ id: 'F', type: 'from_file', params: { file } }] }), m = { files: { 'a.csv': '0 1' }, parameters: { entrada: { value: "'a.csv'" } }, submodels: { s: { diagram: block('a.csv') } }, diagram: block('entrada') };
  const out = withFiles(m); assert.equal(out.diagram.components[0].params.fileData, '0 1'); assert.equal(out.submodels.s.diagram.components[0].params.fileData, '0 1'); assert.equal(m.diagram.components[0].params.fileData, undefined, 'the model is not changed');
  assert.throws(() => withFiles({ ...m, submodels: { s: { diagram: block('entrada') } } }), /não está no modelo/);
});

test('um nome de arquivo entre aspas que é também o de um parâmetro é recusado, e o parâmetro sem aspas segue valendo', () => {
  const codes = (text) => createEvlmDocument(text).view.problems.validation.filter((p) => p.code !== 'W201').map((p) => [p.code, p.params.name]);
  assert.deepEqual(codes(TEXT), [], 'o texto do teste, sem colisão, é válido');
  const clash = TEXT.replace("file='sol.csv')", "file='entrada')");
  assert.ok(codes(clash).some(([code, name]) => code === 'E123' && name === 'entrada'));
});
