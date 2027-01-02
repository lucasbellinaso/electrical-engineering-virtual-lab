// V1 do plano de validação numérica (primeira parte): integração temporal do FastSim com vários blocos de controle juntos.
// Cobre o que os testes isolados C1–C8 não cobrem (docs/validation/INVENTARIO.md, "Frente: FastSim controle", lacunas da V1):
// cadeia multitaxa longa com offsets, instantes coincidentes fora da grade, cadeia Timer → detector → contador → FSM em milhares de
// períodos, enable aninhado em três níveis com blocos discretos de taxas diferentes e o contrato atual do trigger (C8b).
//
// Oráculo: em todos os casos a sequência esperada é calculada aqui, à mão ou por uma lista de eventos mínima escrita a partir do contrato
// documentado em docs/FAST-SIM.md (linhas citadas em cada caso); nada do agendamento ou da discretização do motor é importado.
// Passo dt = 2^-12 s: os instantes k·dt, offset + n·Ts (múltiplos de dt/2) e os valores das rampas (slope = 1/dt) são exatos em
// ponto flutuante binário, então as comparações são de igualdade exata (valores e instantes).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-v1-tempo-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

const dt = 2 ** -12;
const P = (sig) => C(`P_${sig}`, 'probe', {u: sig}, {name: sig});
const model = (components, simulation) => ({format: 'eevl-fastsim-model', version: 1, name: 'v1', netlist: {components},
  simulation: {dt, decimation: 1, ...simulation}});
const run = (components, simulation, logs) => runModel(model(components, simulation), {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
const arr = (x) => Array.from(x ?? []);
const errors = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine].map((i) => i.code);
const runText = async (text, logs) => {
  const v = evlmView(text);
  assert.deepEqual(errors(v), []);
  return runModel(v.model, {}, {loader, ...(logs ? {onLog: (x) => logs.push(x)} : {})});
};
// mesmos resultados (sinais, instantes e taxas) para duas ordens de declaração
const sameRun = (a, b, names) => {
  for (const n of names) {
    assert.deepEqual(arr(b.signals[n]), arr(a.signals[n]), `${n}: valores dependem da ordem de declaração`);
    assert.deepEqual(arr(b.times[n]), arr(a.times[n]), `${n}: instantes dependem da ordem de declaração`);
    assert.deepEqual(b.rates[n], a.rates[n], `${n}: taxa depende da ordem de declaração`);
  }
};

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 1. Cadeia multitaxa longa com offsets                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// u = k (rampa) → A delay (Ts 2dt, offset dt) → B dtf acumulador y[n] = y[n−1] + x[n] (Ts 3dt) → Z zoh (Ts 4dt, offset 2dt)
// → D delayn N = 2, x0 = −1 (Ts 5dt, offset 3dt). As razões 3/2, 4/3 e 5/4 entre períodos vizinhos são fracionárias.
// Contrato usado (docs/FAST-SIM.md):
//  - :1010 instantes offset + n·Ts, n inteiro desde zero; antes da 1ª amostra vale a saída inicial;
//  - :1016 e :1020-1021 com eventos o receptor lê o valor mais recente da entrada, mesmo com razão fracionária; sem eventos o período
//    do receptor tem de ser múltiplo inteiro do período da entrada discreta;
//  - :1017-1019 em cada passo: saídas em ordem topológica (o bloco com passagem direta vê a amostra do mesmo instante), registro,
//    updates de quem amostra nesse passo; ordem determinística;
//  - :987-991 sinal discreto gravado só nos instantes offset + n·Ts; :992-995 o zoh é a exceção (escada contínua na grade);
//  - :300-302 zoh amostra e segura; delay é z⁻¹ com x0; delayn é z⁻ᴺ com as N primeiras saídas em x0; :278 dtf com num/den em z.
const chainComps = () => [
  C('R', 'ramp', {y: 'u'}, {slope: 1 / dt}),
  C('A', 'delay', {u: 'u', y: 'a'}, {Ts: 2 * dt, offset: dt}),
  C('B', 'dtf', {u: 'a', y: 'b'}, {num: '[1 0]', den: '[1 -1]', Ts: 3 * dt}),
  C('Z', 'zoh', {u: 'b', y: 'z'}, {Ts: 4 * dt, offset: 2 * dt}),
  C('D', 'delayn', {u: 'z', y: 'd'}, {Ts: 5 * dt, offset: 3 * dt, N: 2, x0: -1}),
  P('a'), P('b'), P('z'), P('d')];

// referência por lista de eventos na grade k = 0..K (todos os instantes são múltiplos de dt)
function chainReference(K) {
  const hit = (k, T, off) => k >= off && (k - off) % T === 0;
  let aMem = 0, aOut = 0, bS = 0, bOut = 0, zOut = 0, dOut = -1;
  const dQ = [-1, -1];                        // fila de N = 2 posições, começa em x0
  const out = {a: [], ta: [], b: [], tb: [], z: [], d: [], td: []};
  for (let k = 0; k <= K; k++) {
    const u = k;
    // (1) saídas em ordem topológica R → A → B → Z → D
    if (hit(k, 2, 1)) aOut = aMem;            // delay: sem passagem direta
    if (hit(k, 3, 0)) bOut = bS + aOut;       // dtf (1)/(1 − z⁻¹) com passagem direta: lê a do mesmo instante
    if (hit(k, 4, 2)) zOut = bOut;            // zoh: amostra b no instante (mais recente) e segura
    if (hit(k, 5, 3)) dOut = dQ[0];
    // (2) registro
    if (hit(k, 2, 1)) { out.a.push(aOut); out.ta.push(k * dt); }
    if (hit(k, 3, 0)) { out.b.push(bOut); out.tb.push(k * dt); }
    out.z.push(zOut);
    if (hit(k, 5, 3)) { out.d.push(dOut); out.td.push(k * dt); }
    // (3) updates de quem amostra neste passo
    if (hit(k, 2, 1)) aMem = u;
    if (hit(k, 3, 0)) bS = bOut;
    if (hit(k, 5, 3)) { dQ.shift(); dQ.push(zOut); }
  }
  return out;
}

test('V1.1 cadeia multitaxa delay → dtf → zoh → delayn com offsets: cada amostra e cada instante exatos, e a ordem de declaração não importa', async () => {
  const K = 600;
  const ref = chainReference(K);
  const r = await run(chainComps(), {tStop: K * dt, switchingEvents: true});
  assert.deepEqual(r.rates.a, {Ts: 2 * dt, offset: dt});
  assert.deepEqual(r.rates.b, {Ts: 3 * dt, offset: 0});
  assert.deepEqual(r.rates.d, {Ts: 5 * dt, offset: 3 * dt});
  assert.equal(r.rates.z, undefined, 'a saída do zoh é contínua (escada na grade)');
  assert.deepEqual(arr(r.times.a), ref.ta);
  assert.deepEqual(arr(r.times.b), ref.tb);
  assert.deepEqual(arr(r.times.d), ref.td);
  assert.deepEqual(arr(r.signals.a), ref.a);
  assert.deepEqual(arr(r.signals.b), ref.b);
  assert.deepEqual(arr(r.signals.z), ref.z);
  assert.deepEqual(arr(r.signals.d), ref.d);
  assert.deepEqual(arr(r.t), Array.from({length: K + 1}, (_, k) => k * dt));
  // amostras à mão (conferência do próprio oráculo): b(3dt) = a(3dt) = u(dt) = 1; b(6dt) = 1 + u(3dt) = 4; d(3dt) = d(8dt) = x0
  assert.deepEqual([ref.b[1], ref.b[2], ref.d[0], ref.d[1]], [1, 4, -1, -1]);
  // ordem de declaração invertida: resultados idênticos (ordem topológica, :1017-1019)
  const rev = await run(chainComps().reverse(), {tStop: K * dt, switchingEvents: true});
  sameRun(r, rev, ['a', 'b', 'z', 'd']);
});

test('V1.1 sem eventos a mesma cadeia é recusada na primeira razão fracionária, com o bloco, a entrada e a razão', async () => {
  // docs/FAST-SIM.md:1034-1035: "Sem eventos, o período do receptor deve ser múltiplo inteiro do período da entrada discreta."
  await assert.rejects(run(chainComps(), {tStop: 60 * dt, switchingEvents: false}), /B: Ts=.*não é múltiplo inteiro.*de A\).*razão 1\.5/);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 2. Instantes coincidentes fora da grade                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// A amostrador 1,5dt da rampa; B amostrador 2,5dt de a; E delay 2,5dt de a; S = a + b (taxas diferentes: contínuo, na grade);
// D amostrador 7,5dt de S. A, B, E e D coincidem em 7,5dt, 22,5dt, 37,5dt… (fora da grade); A e B também em 15dt, 30dt… (na grade).
// Contrato (docs/FAST-SIM.md): :1009-1013 com eventos, Ts e offset fora da grade; um instante coincidente corta o passo UMA vez e
// stats.clockCuts conta os cortes digitais internos; :1017-1019 ordem topológica no instante coincidente (D vê a e b novos);
// :1020 leitura do valor mais recente; :992-995 bloco puro com taxas diferentes é contínuo; :987-991 registro só nas amostras.
const coincComps = () => [
  C('R', 'ramp', {y: 'u'}, {slope: 1 / dt}),
  C('A', 'sampler', {u: 'u', y: 'a'}, {Ts: 1.5 * dt}),
  C('B', 'sampler', {u: 'a', y: 'b'}, {Ts: 2.5 * dt}),
  C('E', 'delay', {u: 'a', y: 'e'}, {Ts: 2.5 * dt}),
  C('S', 'sum', {u1: 'a', u2: 'b', y: 's'}, {signs: '++'}),
  C('D', 'sampler', {u: 's', y: 'd'}, {Ts: 7.5 * dt}),
  P('a'), P('b'), P('e'), P('s'), P('d')];

// referência em meios-passos h (t = h·dt/2): A a cada 3, B e E a cada 5, D a cada 15; grade a cada 2
function coincReference(K) {
  const H = 2 * K, ev = [];
  for (let h = 0; h <= H; h++) if (h % 3 === 0 || h % 5 === 0 || h % 2 === 0) ev.push(h);   // lista ordenada de instantes
  let a = 0, b = 0, eMem = 0, e = 0, d = 0;
  const out = {a: [], ta: [], b: [], tb: [], e: [], d: [], td: [], s: []};
  let cuts = 0;
  for (const h of ev) {
    const t = h * dt / 2, u = h / 2;
    if (h % 2 !== 0 && h < H) cuts++;           // instante digital fora da grade dentro de (0, tStop): um corte, mesmo coincidente
    if (h % 3 === 0) a = u;                      // saídas em ordem topológica R → A → B/E → S → D
    if (h % 5 === 0) { b = a; e = eMem; }
    const s = a + b;
    if (h % 15 === 0) d = s;
    if (h % 3 === 0) { out.a.push(a); out.ta.push(t); }
    if (h % 5 === 0) { out.b.push(b); out.tb.push(t); out.e.push(e); }
    if (h % 15 === 0) { out.d.push(d); out.td.push(t); }
    if (h % 2 === 0) out.s.push(s);             // S é contínuo: gravado na grade
    if (h % 5 === 0) eMem = a;                   // update do delay com a amostra mais recente de a
  }
  return {...out, cuts};
}

test('V1.2 relógios 1,5dt, 2,5dt e 7,5dt coincidentes fora da grade: sem amostra duplicada ou perdida, ordem topológica no instante comum', async () => {
  const K = 300;
  const ref = coincReference(K);
  const r = await run(coincComps(), {tStop: K * dt, switchingEvents: true});
  assert.deepEqual(arr(r.times.a), ref.ta);
  assert.deepEqual(arr(r.times.b), ref.tb);
  assert.deepEqual(arr(r.times.e), ref.tb);
  assert.deepEqual(arr(r.times.d), ref.td);
  assert.equal(new Set(arr(r.times.d)).size, r.times.d.length, 'instantes repetidos em d');
  assert.deepEqual(arr(r.signals.a), ref.a);
  assert.deepEqual(arr(r.signals.b), ref.b);
  assert.deepEqual(arr(r.signals.e), ref.e);
  assert.deepEqual(arr(r.signals.d), ref.d);
  assert.deepEqual(arr(r.signals.s), ref.s);
  // à mão: no instante comum 7,5dt, a = b = 7,5 e d = 15; em 15dt (na grade) d = 30; e(5dt) = a(2,5dt) mais recente = a(1,5dt) = 1,5
  assert.deepEqual([ref.d[1], ref.d[2], ref.e[2]], [15, 30, 1.5]);
  // cortes: instantes fora da grade em (0, 300dt): 100 de A (1,5dt·ímpar), 60 de B/E (2,5dt·ímpar), 20 comuns → 140
  assert.equal(ref.cuts, 100 + 60 - 20);
  assert.equal(r.stats.clockCuts, ref.cuts);
  const rev = await run(coincComps().reverse(), {tStop: K * dt, switchingEvents: true});
  sameRun(r, rev, ['a', 'b', 'e', 'd', 's']);
  assert.equal(rev.stats.clockCuts, ref.cuts);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 3. Timer → detector de bordas → contador → FSM → lógica, em milhares de períodos                                               */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// Relógio ck: pulso ideal de período 8dt, largura 5dt, td = 0,5dt (bordas no meio do passo: nível na grade sem ambiguidade).
// TM: TON discreto, T = 2dt = 2·Ts (duração múltipla exata de Ts: sem arredondamento). ED: subida. CN: contador crescente módulo 10
// (min 0, max 9, wrap) com reset por nível em duas janelas, uma delas sobre uma borda. CT: contador sem reset, saturação em 1e9.
// CMP: c1 = cnt ≥ 5. FS: Moore lo/hi com lo>hi: c1; hi>lo: !c1. LG: q = hi AND ton. Tudo discreto com Ts = dt.
// Contrato (docs/FAST-SIM.md):
//  - :268 pulse `times` como o PULSE do SPICE (tr = tf = 0: borda ideal); :264 step;
//  - :307 timer TON = retardo na ligação T: saída alta quando a entrada está alta há T (no discreto, contado em ticks de Ts);
//  - :309 edge_detect lógico: evento quando o nível muda entre duas observações; a 1ª só registra; discreto só nos ticks;
//  - :310 counter: cada borda conta uma vez; a 1ª observação só registra; reset por nível prevalece e mantém y0; wrap exato;
//  - :311 fsm: Moore, no máximo uma mudança por instante; entrada que depende de registrador lê o passo anterior. Inferência: o contador
//    é um registrador nesse sentido (o próprio reset dele, :310, "lê o passo anterior" quando vem da saída), então c1 chega à FSM
//    com um tick de atraso;
//  - :305 compare; :323 logic (≠ 0 é verdadeiro).
const K3 = 80000;                                    // 10 000 períodos do relógio
const RST = [[21, 30], [16001, 16003]];             // janelas de reset (ticks, inclusivo); 16003 ≡ 3 (mod 8) é uma borda do TON
const chainTimerComps = () => [
  C('CK', 'pulse', {y: 'ck'}, {timing: 'times', v1: 0, v2: 1, per: 8 * dt, pw: 5 * dt, td: 0.5 * dt}),
  C('R1', 'step', {y: 'r1'}, {t0: (RST[0][0] - 0.5) * dt, before: 0, after: 1}),
  C('R2', 'step', {y: 'r2'}, {t0: (RST[0][1] + 0.5) * dt, before: 0, after: -1}),
  C('R3', 'step', {y: 'r3'}, {t0: (RST[1][0] - 0.5) * dt, before: 0, after: 1}),
  C('R4', 'step', {y: 'r4'}, {t0: (RST[1][1] + 0.5) * dt, before: 0, after: -1}),
  C('RS', 'sum', {u1: 'r1', u2: 'r2', u3: 'r3', u4: 'r4', y: 'rst'}, {signs: '++++'}),
  C('K0', 'constant', {y: 'zero'}, {value: 0}),
  C('K5', 'constant', {y: 'five'}, {value: 5}),
  C('TM', 'timer', {u: 'ck', y: 'ton'}, {mode: 'ton', domain: 'discrete', T: 2 * dt, Ts: dt}),
  C('ED', 'edge_detect', {u: 'ton', y: 'ev'}, {kind: 'logic', edge: 'rising', domain: 'discrete', Ts: dt}),
  C('CN', 'counter', {clk: 'ev', reset: 'rst', y: 'cnt'}, {mode: 'up', min: 0, max: 9, limit: 'wrap', domain: 'discrete', Ts: dt}),
  C('CT', 'counter', {clk: 'ev', reset: 'zero', y: 'tot'}, {mode: 'up', min: 0, max: 1e9, domain: 'discrete', Ts: dt}),
  C('CMP', 'compare', {a: 'cnt', b: 'five', y: 'c1'}, {op: '>='}),
  C('FS', 'fsm', {c1: 'c1', reset: 'zero', st: 'st', y1: 'hi'}, {nin: 1, nout: 1, stateNames: 'lo, hi', stateInit: 'lo',
    stateTrans: 'lo>hi: c1; hi>lo: !c1', stateOut: '0; 1', domain: 'discrete', Ts: dt}),
  C('LG', 'logic', {u1: 'hi', u2: 'ton', y: 'q'}, {n: 2, op: 'and'}),
  P('ton'), P('ev'), P('cnt'), P('tot'), P('st'), P('hi'), P('q')];

function chainTimerReference(K) {
  const ck = (k) => (k - 0.5 >= 0 && ((k - 0.5) % 8) < 5 ? 1 : 0);         // PULSE ideal amostrado em t = k·dt
  const rst = (k) => (RST.some(([a, b]) => k >= a && k <= b) ? 1 : 0);
  const out = {ton: [], ev: [], cnt: [], tot: [], st: [], hi: [], q: []};
  let start = -1, tonPrev, evPrevCn, evPrevCt, cnt = 0, tot = 0, st = 0, c1Prev = 0;
  for (let k = 0; k <= K; k++) {
    const u = ck(k);
    if (u && start < 0) start = k;                                         // início do nível alto atual
    if (!u) start = -1;
    const ton = u && k - start >= 2 ? 1 : 0;                                // alta há T = 2 ticks
    const ev = tonPrev !== undefined && ton && !tonPrev ? 1 : 0;           // 1ª observação só registra
    tonPrev = ton;
    if (rst(k)) cnt = 0;                                                    // reset por nível prevalece (y0 = 0)
    else if (evPrevCn !== undefined && ev && !evPrevCn) cnt = (cnt + 1) % 10;
    evPrevCn = ev;
    if (evPrevCt !== undefined && ev && !evPrevCt) tot = Math.min(tot + 1, 1e9);
    evPrevCt = ev;
    if (st === 0 && c1Prev) st = 1;                                         // guarda lida do passo anterior (registrador)
    else if (st === 1 && !c1Prev) st = 0;
    c1Prev = cnt >= 5 ? 1 : 0;
    out.ton.push(ton); out.ev.push(ev); out.cnt.push(cnt); out.tot.push(tot); out.st.push(st); out.hi.push(st); out.q.push(st && ton ? 1 : 0);
  }
  return out;
}

test('V1.3 Timer TON → detector → contador (módulo 10, reset) → FSM → lógica: 10 000 períodos, estados e contagem exatos', async () => {
  const ref = chainTimerReference(K3);
  // conferência analítica do oráculo: TON alto em k ≡ 3, 4, 5 (mod 8); uma borda por período em k ≡ 3; total = ⌊(K − 3)/8⌋ + 1
  assert.equal(ref.tot.at(-1), Math.floor((K3 - 3) / 8) + 1);
  assert.deepEqual(ref.ton.slice(0, 16), [0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0]);
  assert.equal(ref.cnt[27], 0, 'borda em 27 dentro do reset não conta');
  assert.equal(ref.cnt[35], 1, 'depois do reset recomeça em y0 + 1');
  assert.equal(ref.cnt[16003], 0);
  const r = await run(chainTimerComps(), {tStop: K3 * dt});
  for (const n of ['ton', 'ev', 'cnt', 'tot', 'st', 'hi', 'q']) {
    assert.deepEqual(r.rates[n], {Ts: dt, offset: 0}, `${n}: taxa`);
    assert.equal(r.signals[n].length, K3 + 1, `${n}: número de amostras`);
    assert.deepEqual(arr(r.signals[n]), ref[n], `${n}: sequência`);
  }
  assert.equal(r.signals.tot.at(-1), 10000);
  // a FSM acompanha c1 com um tick de atraso: primeira entrada em hi no tick seguinte ao primeiro cnt = 5
  const k5 = ref.cnt.indexOf(5);
  assert.deepEqual([r.signals.st[k5], r.signals.st[k5 + 1]], [0, 1]);
  const rev = await run(chainTimerComps().reverse(), {tStop: 4000 * dt});
  for (const n of ['ton', 'ev', 'cnt', 'tot', 'st', 'q']) assert.deepEqual(arr(rev.signals[n]), ref[n].slice(0, 4001), `${n}: ordem de declaração`);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 4. Enable aninhado em três níveis com blocos discretos de taxas diferentes                                                     */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// outer: enable(outputs=hold, states=hold), A1 = delay de u (Ts 2dt);
//   mid: enable(outputs=reset, states=hold), A2 = dtf 1/(z − 1) de 1 (conta os ticks executados; Ts 3dt);
//     inner: enable(outputs=hold, states=reset), A3 = dtf 1/(z − 1) de u (soma das entradas passadas; Ts 2dt, offset dt).
// Janelas desligadas (ticks, inclusivo), uma camada por vez: e1 [10, 15]; e2 [24, 30] e [70, 70]; e3 [40, 46] e [60, 60].
// Contrato (docs/FAST-SIM.md:1223-1226): desligado (≤ 0,5), cada bloco do subsistema (inclusive os aninhados nele) não roda nem avança;
// saídas retidas (hold) ou 0 (reset); estado retido (hold) ou de volta à condição inicial no fim do passo desligado (reset); religado,
// retoma do estado que tinha, sem integrar o período suspenso, e o bloco amostrado segue a grade do seu relógio sem recuperar os
// instantes perdidos; aninhados rodam quando todos os enable acima estão ligados. Com outputs=reset acima, a saída não é marcada como
// discreta e fica na grade contínua. Composição de níveis e religação (:1213-1216, definidas depois da primeira versão deste teste):
// o nível desligado mais externo decide a saída (hold = valor visível no último passo em que ele estava efetivamente ligado); um nível com
// states=reset efetivamente desligado reinicia tudo o que está dentro dele, então A3 (inner, states=reset) também recomeça quando só o
// outer ou só o mid é desligado; reiniciado e religado entre ticks (16), mostra o valor visto até o próximo tick (17). Camadas
// desligadas ao mesmo tempo com modos diferentes: tests/fastsim-comportamentos-definidos.test.mjs.
const WIN = {e1: [[10, 15]], e2: [[24, 30], [70, 70]], e3: [[40, 46], [60, 60]]};
const K4 = 90;
const enableText = () => {
  const steps = [], sums = [];
  for (const [e, wins] of Object.entries(WIN)) {
    const ins = ['kone'];
    wins.forEach(([a, b], i) => {
      steps.push(`W${e}${i}a = step(y=w${e}${i}a, t0=${(a - 0.5) * dt}, before=0, after=-1)`, `W${e}${i}b = step(y=w${e}${i}b, t0=${(b + 0.5) * dt}, before=0, after=1)`);
      ins.push(`w${e}${i}a`, `w${e}${i}b`);
    });
    sums.push(`S${e} = sum(${ins.map((x, i) => `u${i + 1}=${x}`).join(', ')}, y=${e}, signs='${'+'.repeat(ins.length)}')`);
  }
  return `evlm 1
model m
  simulation = transient(tStop=${K4 * dt}, dt=${dt}, decimation=1)
  netlist
    K1 = constant(y=one, value=1)
    KE = constant(y=kone, value=1)
    R = ramp(y=u, slope=${1 / dt})
    ${steps.join('\n    ')}
    ${sums.join('\n    ')}
    O = outer(u=u, one=one, en=e1, en2=e2, en3=e3, y1=o1, y2=o2, y3=o3)
    P1 = probe(u=o1, name='o1')
    P2 = probe(u=o2, name='o2')
    P3 = probe(u=o3, name='o3')
  end
  model outer
    ports
      u = input()
      one = input()
      en = enable(outputs=hold, states=hold)
      en2 = input()
      en3 = input()
      y1 = output()
      y2 = output()
      y3 = output()
    end
    netlist
      A1 = delay(u=u, y=y1, Ts=${2 * dt})
      M = mid(u=u, one=one, en=en2, en3=en3, y2=y2, y3=y3)
    end
  end
  model mid
    ports
      u = input()
      one = input()
      en = enable(outputs=reset, states=hold)
      en3 = input()
      y2 = output()
      y3 = output()
    end
    netlist
      A2 = dtf(u=one, y=y2, num='[1]', den='[1 -1]', Ts=${3 * dt})
      I = inner(u=u, en=en3, y3=y3)
    end
  end
  model inner
    ports
      u = input()
      en = enable(outputs=hold, states=reset)
      y3 = output()
    end
    netlist
      A3 = dtf(u=u, y=y3, num='[1]', den='[1 -1]', Ts=${2 * dt}, offset=${dt})
    end
  end
end
`;
};

function enableReference(K) {
  const on = (e, k) => !WIN[e].some(([a, b]) => k >= a && k <= b);
  const gates = {outer: {e: 'e1', outputs: 'hold', states: 'hold'}, mid: {e: 'e2', outputs: 'reset', states: 'hold'}, inner: {e: 'e3', outputs: 'hold', states: 'reset'}};
  // x: estado; own: saída do próprio bloco (mantida entre os seus ticks); H[j]: valor visível no último passo com os níveis 0..j ligados;
  // seen: valor visível no passo anterior; restarted: reiniciado e ainda sem tick desde a religação
  const blocks = [
    {name: 'o1', gates: ['outer'], T: 2, off: 0, next: (x, u) => u, x0: 0},                        // delay de u: x ← u
    {name: 'o2', gates: ['outer', 'mid'], T: 3, off: 0, next: (x) => x + 1, x0: 0},              // 1/(z − 1) de 1: x ← x + 1
    {name: 'o3', gates: ['outer', 'mid', 'inner'], T: 2, off: 1, next: (x, u) => x + u, x0: 0},  // 1/(z − 1) de u: x ← x + u
  ];
  for (const b of blocks) Object.assign(b, {x: b.x0, own: b.x0, H: b.gates.map(() => 0), seen: 0, restarted: false, grid: [], ticks: [], tt: []});
  for (let k = 0; k <= K; k++) {
    const u = k;
    for (const b of blocks) {
      const G = b.gates.map((g) => gates[g]);                          // de fora para dentro
      const m = G.findIndex((g) => !on(g.e, k));                       // nível desligado mais externo (−1: todos ligados)
      const tick = k >= b.off && (k - b.off) % b.T === 0;
      let y;
      if (m < 0) {
        if (b.restarted && !tick) y = b.seen;                          // reiniciado, religado entre ticks: o valor visto fica até o tick
        else {
          if (tick) { b.own = b.x; b.x = b.next(b.x, u); b.restarted = false; }
          y = b.own;
        }
      } else {
        y = G[m].outputs === 'reset' ? 0 : b.H[m];
        if (G.slice(m).some((g) => g.states === 'reset')) { b.x = b.x0; b.own = b.x0; b.restarted = true; }   // no fim do passo desligado
      }
      for (let j = 0; j < (m < 0 ? G.length : m); j++) b.H[j] = y;
      b.seen = y;
      b.grid.push(y);
      if (tick) { b.ticks.push(y); b.tt.push(k * dt); }
    }
  }
  return Object.fromEntries(blocks.map((b) => [b.name, b]));
}

test('V1.4 enable aninhado em 3 níveis (hold/hold, reset/hold, hold/reset) com blocos discretos de 2dt, 3dt e 2dt+offset', async () => {
  const ref = enableReference(K4);
  // valores à mão: A1 retém 6 em [10, 15] e retoma com 8 = u(8) em 16, sem recuperar os ticks 10, 12, 14;
  // A2 congela em 3 (ticks 12 e 15 perdidos) e vale 0 em [24, 30] e em 70 (fora de tick; 18 = ticks executados antes de 69, volta em 71);
  // A3 é retido em 16 pelo outer em [10, 15] e reiniciado por ele (o inner, states=reset, também deixou de rodar): religado em 16, fora do
  // seu tick, continua 16 e recomeça de 0 no tick 17; zerado pelo mid em [24, 30] e reiniciado de novo (0 no tick 31); retém 136 em
  // [40, 46] e recomeça de 0 no tick 47; a janela de um só passo em 60, sem tick de A3, também o leva à condição inicial (0 em 61).
  // Antes das regras de :1213-1216, A3 não era reiniciado pelo outer nem pelo mid e valia 241 em 39..46.
  assert.deepEqual(ref.o1.ticks.slice(4, 10), [6, 6, 6, 6, 8, 16]);
  assert.deepEqual([ref.o2.grid[9], ref.o2.grid[18], ref.o2.grid[24], ref.o2.grid[31], ref.o2.grid[70], ref.o2.grid[71]], [3, 4, 0, 5, 0, 18]);
  assert.deepEqual([ref.o3.grid[9], ref.o3.grid[15], ref.o3.grid[16], ref.o3.grid[17], ref.o3.grid[19], ref.o3.grid[31], ref.o3.grid[33]], [16, 16, 16, 0, 17, 0, 31]);
  assert.deepEqual([ref.o3.grid[39], ref.o3.grid[46], ref.o3.grid[47], ref.o3.grid[49], ref.o3.grid[60], ref.o3.grid[61], ref.o3.grid[63]], [136, 136, 0, 47, 312, 0, 61]);
  const r = await runText(enableText());
  assert.deepEqual(r.rates.o1, {Ts: 2 * dt, offset: 0}, 'outer com hold: a saída segue discreta');
  assert.equal(r.rates.o2 ?? null, null, 'outputs=reset no mid: saída na grade contínua');
  assert.equal(r.rates.o3 ?? null, null, 'outputs=reset acima do inner: saída na grade contínua');
  assert.deepEqual(arr(r.times.o1), ref.o1.tt);
  assert.deepEqual(arr(r.signals.o1), ref.o1.ticks);
  assert.deepEqual(arr(r.signals.o2), ref.o2.grid);
  assert.deepEqual(arr(r.signals.o3), ref.o3.grid);
});

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* 5. Trigger (C8b, contrato atual)                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------------------ */
// Contrato (docs/FAST-SIM.md:1235-1240): a cada borda aceita os blocos rodam uma vez, no mesmo passo; entre disparos retêm (0 antes do
// primeiro); o disparo é decidido do nível confirmado no passo anterior da grade e do nível atual; só passos na grade nominal dt
// observam; duas bordas dentro do mesmo dt contam uma vez e o compilador avisa; com enable acima, disparo com o subsistema desligado
// é descartado, sem fila; blocos com período próprio (Ts, domain discrete/auto, herdado) ou que dependem do passo são recusados pelo
// nome. A localização do instante da borda dentro do passo não existe ainda (:1226) e não é testada aqui.
const triggerText = ({src, inner = 'G = gain(u=u, y=y, K=1)', K, enWin = [41, 70]}) => `evlm 1
model m
  simulation = transient(tStop=${K * dt}, dt=${dt}, decimation=1)
  netlist
    R = ramp(y=u, slope=${1 / dt})
    ${src}
    Wa = step(y=wa, t0=${(enWin[0] - 0.5) * dt}, before=1, after=0)
    Wb = step(y=wb, t0=${(enWin[1] + 0.5) * dt}, before=0, after=1)
    EN = sum(u1=wa, u2=wb, y=en, signs='++')
    O = outer(u=u, en=en, sync=trg, y=out)
    P1 = probe(u=out, name='out')
  end
  model outer
    ports
      u = input()
      en = enable(outputs=hold, states=hold)
      sync = input()
      y = output()
    end
    netlist
      I = acc(u=u, sync=sync, y=y)
    end
  end
  model acc
    ports
      u = input()
      sync = trigger(edge=rising)
      y = output()
    end
    netlist
      ${inner}
    end
  end
end
`;
// disparos nos passos da grade k em que o nível observado sobe; descartados com o enable de fora desligado; out = u = k do último
const triggerReference = (K, level, enWin) => {
  const out = [];
  let y = 0, prev;
  for (let k = 0; k <= K; k++) {
    const l = level(k), enabled = !(k >= enWin[0] && k <= enWin[1]);
    if (prev !== undefined && l && !prev && enabled) y = k;
    prev = l;                                                           // o nível é observado mesmo desligado (descartado, sem fila)
    out.push(y);
  }
  return out;
};

test('V1.5 trigger dentro de enable, disparado por Timer TON discreto (Ts 2dt): uma execução por borda da grade em 1000 períodos', async () => {
  const K = 16000, enWin = [41, 70];
  // ck: período 16dt, largura 9dt, td 0,5dt → alto em k ≡ 1…9 (mod 16); o TON (T = 4dt = 2 ticks de 2dt) lido nos ticks pares fica alto
  // em k ≡ 6…9 (mod 16) e segura entre ticks: borda de subida na grade em k ≡ 6 (mod 16). A borda 54 cai com o enable de fora desligado
  // e é descartada; a 70 também; em 71 o enable volta com o disparo ainda em alto, o que não é borda.
  const src = `CK = pulse(y=ck, timing='times', v1=0, v2=1, per=${16 * dt}, pw=${9 * dt}, td=${0.5 * dt})
    TM = timer(u=ck, y=trg, mode='ton', domain='discrete', T=${4 * dt}, Ts=${2 * dt})`;
  const level = (k) => (k % 16 >= 6 && k % 16 <= 9 ? 1 : 0);
  const ref = triggerReference(K, level, enWin);
  assert.deepEqual([ref[5], ref[6], ref[22], ref[38], ref[85], ref[86]], [0, 6, 22, 38, 38, 86]);
  const fired = new Set(ref).size - 1;
  assert.equal(fired, Math.floor((K - 6) / 16) + 1 - 2, 'bordas k ≡ 6 (mod 16) menos as duas descartadas');
  const logs = [];
  const r = await runText(triggerText({src, K, enWin}), logs);
  assert.equal(r.rates.out ?? null, null);
  assert.deepEqual(arr(r.signals.out), ref);
  assert.ok(logs.some((l) => /disparo é visto na grade do passo dt; duas bordas dentro de um mesmo passo contam uma só vez/.test(l)), logs.join('\n'));
});

test('V1.5 trigger com pulso mais rápido que dt: só as bordas do nível amostrado na grade contam (duas no mesmo dt = uma), com aviso', async () => {
  // per = 0,75dt, pw = 0,25dt, td = 0,125dt: 4 subidas a cada 3dt (duas dentro de alguns passos, p. ex. 0,125dt e 0,875dt);
  // na grade, em oitavos de dt: (8k − 1) mod 6 < 2 só para k ≡ 1 (mod 3), e as bordas do pulso nunca caem na grade.
  const K = 3000, enWin = [K + 10, K + 10];                          // enable sempre ligado
  const src = `PT = pulse(y=trg, timing='times', v1=0, v2=1, per=${0.75 * dt}, pw=${0.25 * dt}, td=${0.125 * dt})`;
  const level = (k) => (8 * k - 1 >= 0 && ((8 * k - 1) % 6) < 2 ? 1 : 0);
  const ref = triggerReference(K, level, enWin);
  assert.equal(new Set(ref).size - 1, Math.floor((K - 1) / 3) + 1);
  const logs = [];
  const r = await runText(triggerText({src, K, enWin}), logs);
  assert.deepEqual(arr(r.signals.out), ref);
  assert.ok(logs.some((l) => /duas bordas dentro de um mesmo passo contam uma só vez/.test(l)), logs.join('\n'));
});

test('V1.5 trigger recusa, com o nome do bloco e o motivo, contador discreto, atraso e temporizador dentro do subsistema disparado', async () => {
  const src = `PT = pulse(y=trg, timing='times', v1=0, v2=1, per=${8 * dt}, pw=${4 * dt}, td=${0.5 * dt})`;
  const refuse = (inner, re) => assert.rejects(runText(triggerText({src, inner, K: 20})), re);
  await refuse(`C1 = counter(clk=u, reset=u, y=y, domain='discrete', Ts=${dt})`, /C1 \(counter\) depende do passo de tempo ou tem período próprio/);
  await refuse(`D1 = delay(u=u, y=y, Ts=${dt})`, /D1 \(delay\) depende do passo de tempo ou tem período próprio/);
  await refuse(`C2 = counter(clk=u, reset=u, y=y, domain='auto')`, /C2 \(counter\) depende do passo de tempo ou tem período próprio/);
  await refuse(`T1 = timer(u=u, y=y, T=${dt})`, /T1 \(timer\) tem relógio/);
});
