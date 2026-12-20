// Validação integrada do exemplo da proposta de tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md, seção 4): um conversor buck REAL
// (docs/evlm/examples/buck_perdas.evlm, simulado pelo Fast Sim) com a chave trocada por parâmetro de modelo (MOSFET × IGBT) em 20, 40
// e 80 kHz. Perdas médias em regime, temperatura de junção, filtro de Tj, ranking por perdas, for × parfor bit a bit nos dois modos e
// exportação/reimportação do ranking em CSV. Referência independente: as fórmulas fechadas do buck em JavaScript puro (abaixo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runScript } from './helpers/run-script.mjs';
import { makeParforHost } from './helpers/parfor-host.mjs';

const host = makeParforHost();
test.after(() => host.dispose());
const EVLM = readFileSync(new URL('../docs/evlm/examples/buck_perdas.evlm', import.meta.url), 'utf8');
const files = () => ({ files: { 'buck_perdas.evlm': EVLM }, folder: 'proj', problems: null });

// Os mesmos dispositivos de buck_perdas.evlm (valores ilustrativos), como candidatos do SwitchModel.
const DEV = {
  mosfet: { Ron: 0.02, Eon: 60e-6, Eoff: 40e-6 },
  igbt: { Vce0: 1.2, rce: 0.02, Eon: 120e-6, Eoff: 150e-6 },
};
const FSW = [20e3, 40e3, 80e3], LIMITE_TJ = 60;
const SETUP = `pinsM = struct('p', 'd', 'n', 's', 'g', 'g', 'j', 'j'); pinsI = struct('p', 'c', 'n', 'e', 'g', 'g', 'j', 'j');
SwitchModel(1) = component('mosfet', 'Ron', 0.02, 'Eon', 60e-6, 'Eoff', 40e-6, 'Vref', 48, 'Iref', 20, 'Rth_jc', 0.5, 'Cth_j', 0, 'measureP', true, 'measureTj', true, 'pins', pinsM);
SwitchModel(2) = component('igbt', 'Vce0', 1.2, 'rce', 0.02, 'Ron', 0.02, 'Eon', 120e-6, 'Eoff', 150e-6, 'Vref', 48, 'Iref', 20, 'Rth_jc', 0.5, 'Cth_j', 0, 'measureP', true, 'measureTj', true, 'pins', pinsI);
fsw = [20 40 80] * 1e3;
Entradas = combinations(SwitchModel, fsw);
N = height(Entradas); Caso = (1:N)'; Perda_W = zeros(N, 1); Tmax_C = zeros(N, 1); Pq_W = zeros(N, 1); Pd_W = zeros(N, 1);`;
// O corpo da iteração, igual no for e no parfor. A janela de regime (t >= 10 ms) exclui a partida; Tmax é o máximo de Tj na janela.
const CORPO = `  p = table2struct(Entradas(k, :));
  r = simulate('buck_perdas.evlm', p);
  w = r.t >= 10e-3; t = r.t(w);
  pchave = trapz(t, r.signals.Q1_Ploss(w)) / (t(end) - t(1));
  pdiodo = trapz(t, r.signals.D1_Ploss(w)) / (t(end) - t(1));
  Pq_W(k) = pchave;
  Pd_W(k) = pdiodo;
  Perda_W(k) = pchave + pdiodo;
  Tmax_C(k) = max(r.signals.Q1_Tj(w));`;
const FINAL = `Resultados = [table(Caso) Entradas table(Perda_W, Tmax_C)];
Aptos = Resultados(Resultados.Tmax_C < ${LIMITE_TJ}, :);
Ranking = sortrows(Aptos, 'Perda_W');`;

/** Referência independente (JavaScript puro): regime do buck ideal, 48 V → 12 V, 1 Ω, L = 100 µH (ondulação triangular). */
function referencia(tipo, f) {
  const d = DEV[tipo], Vin = 48, D = 0.25, L = 100e-6, Vref = 48, Iref = 20, Vf = 0.7, Rd = 0.01, Err = 20e-6;
  const Vo = D * Vin, Io = Vo / 1;                      // corrente média = Vo/R
  const dI = Vo * (1 - D) / (L * f);                    // ondulação pico a pico
  const Imin = Io - dI / 2, Imax = Io + dI / 2, Irms2 = Io * Io + dI * dI / 12;
  const rc = d.Ron ?? d.rce, V0 = d.Vce0 ?? 0;
  const Pq = V0 * Io * D + rc * Irms2 * D + (d.Eon * Imin / Iref + d.Eoff * Imax / Iref) * (Vin / Vref) * f;
  const Pd = Vf * Io * (1 - D) + Rd * Irms2 * (1 - D) + Err * (Imin / Iref) * (Vin / Vref) * f;
  const Tj = 40 + 0.5 * Pq + 1 * (Pq + Pd);             // Tamb + Rth_jc·Pq + Rth_dissipador·(Pq + Pd)
  return { Pq, Pd, P: Pq + Pd, Tj };
}
const CASOS = [['mosfet', 20e3], ['mosfet', 40e3], ['mosfet', 80e3], ['igbt', 20e3], ['igbt', 40e3], ['igbt', 80e3]];

async function rodar(extra = '') {
  const serial = `${SETUP}\nfor k = 1:N\n${CORPO}\nend\n${FINAL}\n${extra}`;
  const paralelo = `${SETUP}\nparfor (k = 1:N, workers = 3)\n${CORPO}\nend\n${FINAL}\n${extra}`;
  const out = {};
  for (const mode of ['debug', 'fast']) {
    const s = await runScript(serial, { mode, files: files(), evlm: host.evlm });
    const p = await runScript(paralelo, { mode, files: files(), parfor: host.parfor, evlm: host.evlm });
    assert.equal(s.error, null, `${mode} for: ${JSON.stringify(s.error)}`);
    assert.equal(p.error, null, `${mode} parfor: ${JSON.stringify(p.error)}`);
    out[mode] = { s, p };
  }
  return out;
}
let cache;
const resultado = async () => (cache ??= await rodar());

test('seis casos (2 chaves × 3 frequências): for e parfor dão o mesmo resultado, bit a bit, em Run e Fast Run', async () => {
  const r = await resultado();
  for (const mode of ['debug', 'fast']) for (const n of ['Perda_W', 'Tmax_C', 'Pq_W', 'Pd_W']) {
    assert.deepEqual(Array.from(r[mode].p.env[n].re), Array.from(r[mode].s.env[n].re), `${mode}: ${n} do parfor igual ao for`);
  }
  for (const n of ['Perda_W', 'Tmax_C']) assert.deepEqual(Array.from(r.fast.s.env[n].re), Array.from(r.debug.s.env[n].re), `${n}: Run igual a Fast Run`);
  assert.equal(r.debug.s.env.Resultados.rows, 6);
  assert.deepEqual(r.debug.s.env.Resultados.names, ['Caso', 'SwitchModel', 'fsw', 'Perda_W', 'Tmax_C']);
  // a tabela de entradas segue a enumeração independente (a última coluna varia mais rápido): mosfet 20/40/80, igbt 20/40/80
  assert.deepEqual(Array.from(r.debug.s.env.fsw.re), [20e3, 40e3, 80e3]);
  assert.equal(host.requests.length > 0, true, 'o parfor passou pelo executor');
});

test('perdas e Tj do Fast Sim contra as fórmulas fechadas do buck: erro relativo registrado (tolerância 10 %)', async () => {
  const { debug: { s } } = await resultado();
  const medido = (n) => Array.from(s.env[n].re);
  const P = medido('Perda_W'), Pq = medido('Pq_W'), Pd = medido('Pd_W'), Tj = medido('Tmax_C');
  const erros = [];
  CASOS.forEach(([tipo, f], k) => {
    const ref = referencia(tipo, f);
    const e = { P: Math.abs(P[k] - ref.P) / ref.P, Pq: Math.abs(Pq[k] - ref.Pq) / ref.Pq, Pd: Math.abs(Pd[k] - ref.Pd) / ref.Pd, dTj: Math.abs(Tj[k] - ref.Tj) / (ref.Tj - 40) };
    erros.push({ tipo, f, ...e });
    assert.ok(e.P < 0.10, `${tipo} ${f}: perda total ${P[k]} vs ${ref.P}`);
    assert.ok(e.Pq < 0.25 && e.Pd < 0.10, `${tipo} ${f}: chave ${Pq[k]} vs ${ref.Pq}, diodo ${Pd[k]} vs ${ref.Pd}`);
    assert.ok(e.dTj < 0.10, `${tipo} ${f}: Tj ${Tj[k]} vs ${ref.Tj}`);
  });
  console.log('buck: erros relativos do Fast Sim contra a referência fechada:\n' + erros.map((e) => `  ${e.tipo} ${e.f / 1e3} kHz: Ptotal ${(100 * e.P).toFixed(2)} %, Pchave ${(100 * e.Pq).toFixed(2)} %, Pdiodo ${(100 * e.Pd).toFixed(2)} %, elevação de Tj ${(100 * e.dTj).toFixed(2)} %`).join('\n'));
  // monotonia física: mais frequência, mais perdas; o IGBT perde mais que o MOSFET deste exemplo em toda frequência
  for (const base of [0, 3]) assert.ok(P[base] < P[base + 1] && P[base + 1] < P[base + 2]);
  for (let i = 0; i < 3; i++) assert.ok(P[i] < P[i + 3]);
});

test('filtro de Tj e ranking por perdas: o mesmo conjunto e a mesma ordem de uma enumeração independente', async () => {
  const { debug: { s }, fast, ...rest } = await resultado();
  const P = Array.from(s.env.Perda_W.re), Tj = Array.from(s.env.Tmax_C.re);
  const esperado = P.map((p, k) => ({ k, p, tj: Tj[k] })).filter((x) => x.tj < LIMITE_TJ).sort((a, b) => a.p - b.p);
  assert.equal(esperado.length, 4, 'o limite de 60 °C elimina o IGBT em 40 e 80 kHz');
  const R = s.env.Ranking, A = s.env.Aptos;
  assert.equal(A.rows, 4);
  const col = (T, n) => Array.from(T.columns[T.names.indexOf(n)].re);
  assert.deepEqual(col(R, 'Caso'), esperado.map((x) => x.k + 1));
  assert.deepEqual(col(R, 'Perda_W'), esperado.map((x) => x.p));
  assert.ok(col(R, 'Tmax_C').every((t) => t < LIMITE_TJ));
  assert.deepEqual(col(R, 'Caso'), [1, 2, 3, 4], 'MOSFET 20, 40, 80 kHz e IGBT 20 kHz');
  assert.deepEqual(Array.from(fast.p.env.Ranking.columns[0].re), col(R, 'Caso'), 'Fast Run e parfor concordam');
  assert.ok(rest);
});

test('exportação e reimportação do ranking em CSV: colunas escalares, identificador do componente e números exatos', async () => {
  const extra = `Tipo = cell(height(Ranking), 1);
for j = 1:height(Ranking)
  Tipo{j} = Ranking.SwitchModel(j).ref;
end
Saida = [table(Tipo) Ranking(:, {'Caso', 'fsw', 'Perda_W', 'Tmax_C'})];
writetable(Saida, 'ranking.csv');
Volta = readtable('ranking.csv');
iguais = isequal(Volta.Caso, Saida.Caso) && isequal(Volta.fsw, Saida.fsw) && isequal(Volta.Perda_W, Saida.Perda_W) && isequal(Volta.Tmax_C, Saida.Tmax_C) && isequal(Volta.Tipo, Saida.Tipo);
disp(iguais);`;
  const src = `${SETUP}\nfor k = 1:N\n${CORPO}\nend\n${FINAL}\n${extra}`;
  const saidas = [];
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode, files: files(), evlm: host.evlm });
    assert.equal(r.error, null, `${mode}: ${JSON.stringify(r.error)}`);
    assert.equal(r.text.trim(), '1', `${mode}: a reimportação devolve a mesma tabela`);
    saidas.push(r);
  }
  const csv = saidas[0].filesOut['ranking.csv'];
  assert.equal(csv, saidas[1].filesOut['ranking.csv'], 'o mesmo arquivo nos dois modos');
  const linhas = csv.trim().split('\n');
  assert.equal(linhas[0], 'Tipo,Caso,fsw,Perda_W,Tmax_C');
  assert.equal(linhas.length, 5);
  assert.deepEqual(linhas.slice(1).map((l) => l.split(',').slice(0, 3).join(',')), ['mosfet,1,20000', 'mosfet,2,40000', 'mosfet,3,80000', 'igbt,4,20000']);
  // 17 dígitos significativos: o número do arquivo é o double da simulação
  assert.equal(Number(linhas[1].split(',')[3]), Array.from(saidas[0].env.Ranking.columns[3].re)[0]);
});

test('gravar a tabela inteira recusa a coluna de descritores, com o nome dela, sem reduzir a texto em silêncio', async () => {
  const src = `${SETUP}\nwritetable(Entradas, 'x.csv');`;
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode, files: files() });
    assert.ok(r.error, `${mode}: deveria recusar`);
    assert.match(r.error.message, /SwitchModel/, r.error.message);
    assert.equal(r.filesOut['x.csv'], undefined, 'nada gravado');
  }
});
