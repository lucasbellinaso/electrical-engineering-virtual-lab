import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { takeWarnings } from '../assets/js/script/runtime/io.js';
import { ENTRIES, SAMPLES } from '../assets/js/script/runtime/fn-linalg.js';
import { fromRows, toRows, makeMatrix, isMatrix, isComplex, classOf } from '../assets/js/script/runtime/value.js';

// Álgebra linear do Script Studio (fn-linalg.js). Referências numéricas: numpy (SVD, QR, Cholesky, autovalores, normas,
// pinv, inv, det, complexos) e mpmath com 40 dígitos (expm, sqrtm, logm), geradas offline e coladas abaixo.
// Fatorações MATLAB sem sinal único (svd, eig, null, orth): testam-se as propriedades (U*S*V' = A, A*V = V*D, ...).
const cx = (v) => toRows(v, { im: true });
const REF = {"M": {"A3": [[4, -2, 1], [3, 6, -4], [2, 1, 8]], "B3": [[1, 2, 3], [4, 5, 6], [7, 8, 10]], "S3": [[4, 1, 2], [1, 3, 0], [2, 0, 5]], "RD": [[1, 2, 3], [2, 4, 6], [1, 0, 1]], "T": [[1, 2], [3, 4], [5, 6], [7, 9]], "W": [[1, 2, 3, 4], [5, 6, 7, 9]], "NS": [[1, -2, 0], [2, 1, 0], [0, 0, 3]], "N2": [[4, 1], [2, 3]], "U2": [[2, 1], [0, 2]]}, "CM": {"C2": {"re": [[1, 3], [0, 2]], "im": [[2, -1], [0.5, 1]]}, "C3": {"re": [[2, 1, 0], [0, 3, 1], [0, 2, 1]], "im": [[1, 0, -1], [0, -2, 1], [1, 0, 0]]}, "CT": {"re": [[1, 2], [0, 1], [3, -1]], "im": [[1, 0], [2, 1], [-1, 1]]}}, "det": {"A3": 262.99999999999983, "B3": -2.9999999999999996, "S3": 43.000000000000014}, "detC": {"C2": {"re": [[-0.5]], "im": [[3.5]]}, "C3": {"re": [[2.000000000000001]], "im": [[-4.000000000000002]]}}, "inv": {"A3": [[0.19771863117870722, 0.06463878326996197, 0.007604562737642592], [-0.12167300380228137, 0.11406844106463877, 0.07224334600760458], [-0.034220532319391636, -0.030418250950570346, 0.1140684410646388]], "B3": [[-0.6666666666666661, -1.333333333333333, 0.9999999999999997], [-0.6666666666666676, 3.6666666666666665, -1.9999999999999996], [1.0000000000000004, -2.0, 0.9999999999999999]], "S3": [[0.3488372093023256, -0.11627906976744187, -0.13953488372093023], [-0.11627906976744187, 0.372093023255814, 0.04651162790697675], [-0.13953488372093023, 0.04651162790697675, 0.2558139534883721]], "N2": [[0.3, -0.1], [-0.2, 0.4]]}, "invC": {"C2": {"re": [[0.19999999999999996, 0.4000000000000001], [-0.14, 0.52]], "im": [[-0.6, 0.8000000000000002], [0.01999999999999999, -0.36]]}, "C3": {"re": [[0.9, 0.3, -0.49999999999999994], [-0.30000000000000004, -0.09999999999999996, 0.5], [0.4, -0.19999999999999996, 0.9999999999999998]], "im": [[-0.2, -0.39999999999999997, 1.0], [-0.10000000000000002, 0.3, -0.49999999999999994], [-0.7, -0.8999999999999999, 1.4999999999999998]]}}, "pinv": {"T": [[-1.3050847457627106, -0.2881355932203378, 0.7288135593220314, -0.06779661016949073], [1.0338983050847446, 0.25423728813559227, -0.5254237288135573, 0.11864406779660958]], "W": [[-0.7047244094488192, 0.299212598425197], [-0.24409448818897678, 0.1259842519685041], [0.21653543307086653, -0.04724409448818912], [0.38582677165354345, -0.10236220472440949]], "RD": [[-0.03333333333333385, -0.06666666666666661, 0.8333333333333339], [0.0666666666666671, 0.13333333333333325, -0.666666666666667], [0.033333333333333236, 0.06666666666666664, 0.16666666666666682]]}, "pinvC": {"CT": {"re": [[0.06451612903225805, 0.016129032258064516, 0.20967741935483863], [0.24193548387096772, 0.09677419354838702, -0.1129032258064516]], "im": [[-0.032258064516129024, -0.11290322580645155, 0.04838709677419352], [-0.016129032258064547, -0.12903225806451613, -0.1774193548387096]]}, "C3": {"re": [[0.9, 0.2999999999999999, -0.49999999999999944], [-0.29999999999999993, -0.09999999999999981, 0.4999999999999998], [0.3999999999999997, -0.20000000000000034, 1.000000000000001]], "im": [[-0.2000000000000003, -0.4000000000000001, 1.0000000000000007], [-0.09999999999999976, 0.30000000000000004, -0.5000000000000002], [-0.7000000000000004, -0.8999999999999998, 1.4999999999999996]]}}, "rank": {"A3": 3, "B3": 3, "S3": 3, "RD": 2, "T": 2, "W": 2, "NS": 3, "N2": 2, "U2": 2}, "rankC": {"C2": 2, "C3": 3, "CT": 2}, "norm": {"A3": {"1": 13.0, "2": 9.385549506960281, "inf": 13.0, "fro": 12.288205727444508}, "B3": {"1": 19.0, "2": 17.412505166808597, "inf": 25.0, "fro": 17.435595774162696}, "RD": {"1": 10.0, "2": 8.435448515787048, "inf": 12.0, "fro": 8.48528137423857}, "T": {"1": 21.0, "2": 14.857076037853462, "inf": 16.0, "fro": 14.866068747318506}, "W": {"1": 13.0, "2": 14.827158818976253, "inf": 27.0, "fro": 14.866068747318506}}, "normC": {"C2": {"1": 5.39834563766817, "2": 4.42861789439696, "inf": 5.39834563766817, "fro": 4.5}, "C3": {"1": 6.60555127546399, "2": 4.516811594756812, "inf": 5.0197648378370845, "fro": 5.291502622129181}, "CT": {"1": 6.576491222541474, "2": 4.058587926237348, "inf": 4.576491222541475, "fro": 4.898979485566356}}, "vec": {"v": [3.0, -4.0, 12.0, 0.5], "p1": 19.5, "p2": 13.009611831257688, "p3": 12.20733456659655, "p1.5": 14.483287784137284, "pinf": 12.0, "pminf": 0.5}, "cvec": {"re": [3.0, 1.0, 0.0], "im": [4.0, -1.0, 2.0], "p2": 5.5677643628300215, "p1": 8.414213562373096, "pinf": 5.0}, "cond": {"A3": {"2": 2.2654014672180973, "1": 4.596958174904943, "inf": 4.003802281368822, "fro": 3.716478651072783}, "B3": {"2": 88.44827992069874, "1": 133.0, "inf": 158.33333333333334, "fro": 90.78423749626242}, "S3": {"2": 3.595389920856738, "1": 4.232558139534884, "inf": 4.232558139534884, "fro": 4.873743961834321}, "W": {"2": 13.794279474514232}}, "condC": {"C3": {"2": 12.465961342005947, "1": 23.964387853950978}}, "sv": {"A3": [9.385549506960281, 6.763656077603527, 4.1429961279603535], "B3": [17.412505166808597, 0.8751613501104364, 0.19686652111742997], "S3": [6.669079088282289, 3.476023602918134, 1.8548973087995775], "RD": [8.435448515787048, 0.9182637624920782, 5.299674564334575e-16], "T": [14.857076037853462, 0.5170025197621853], "W": [14.827158818976253, 1.0748773682866386], "NS": [3.0, 2.23606797749979, 2.2360679774997894], "N2": [5.116672736016927, 1.9543950758485482], "U2": [2.5615528128088303, 1.5615528128088303]}, "svC": {"C2": [4.42861789439696, 0.7983379894675171], "C3": [4.516811594756812, 2.7326047713327073, 0.36233159006652227], "CT": [4.058587926237348, 2.7436953265624116]}, "qrR": {"A3": [[-5.385164807134504, -2.2283440581246223, -1.4855627054164153], [0.0, -6.002872875433952, 3.5500243416441943], [0.0, 0.0, 8.13575015730016]], "T": [[-9.16515138991168, -11.674657127625593], [0.0, 0.8380817098475275]], "W": [[-5.099019513592785, -6.275716324421888, -7.452413135250993, -9.609690621771014], [0.0, -0.784464540552734, -1.5689290811054697, -2.1572774865200195]]}, "qrRfull": {"T": [[-9.16515138991168, -11.674657127625593], [0.0, 0.8380817098475275], [0.0, 0.0], [0.0, 0.0]]}, "qrQ": {"A3": [[-0.7427813527082077, 0.608903851479425, -0.2784097012003857], [-0.5570860145311557, -0.7927238821147231, -0.24747528995589846], [-0.3713906763541038, -0.028721879786765325, 0.928032337334619]], "T": [[-0.10910894511799629, 0.8664912593338833], [-0.3273268353539886, 0.21307162114767564], [-0.5455447255899811, -0.44034801703852955], [-0.7637626158259735, 0.09943342320224852]], "W": [[-0.19611613513818393, -0.9805806756909199], [-0.9805806756909199, 0.19611613513818438]]}, "chol": [[2.0, 0.5, 1.0], [0.0, 1.6583123951777, -0.30151134457776363], [0.0, 0.0, 1.9771421064483223]], "eig": {"A3": [[4.810030296148609, -2.8719477168382688], [4.810030296148609, 2.8719477168382688], [8.379939407702794, 0.0]], "B3": [[-0.9057401795217577, 0.0], [0.1982468633970094, 0.0], [16.707493316124747, 0.0]], "S3": [[1.8548973087995744, 0.0], [3.476023602918134, 0.0], [6.669079088282289, 0.0]], "NS": [[1.0, -2.0000000000000004], [1.0, 2.0000000000000004], [3.0, 0.0]], "N2": [[2.0, 0.0], [5.0, 0.0]], "RD": [[-1.3805097028467869e-15, 0.0], [0.3542486889354104, 0.0], [5.645751311064585, 0.0]]}, "expm": {"A3": [[908.9113716431472, 27.977104978176207, 2205.0233821353363], [-1415.6397122347653, -175.73808315618365, -3114.062839507111], [1662.6986547356712, 91.67868249302735, 3388.9708012575657]], "S3": [[321.27768606136283, 92.4678893224776, 368.1907316268828], [92.4678893224776, 45.55484375695765, 91.62747649096379], [368.1907316268828, 91.62747649096379, 459.55931362932233]], "U2": [[7.38905609893065, 7.38905609893065], [0.0, 7.38905609893065]], "N2": [[101.40512476802795, 47.008034334548654], [94.01606866909731, 54.3970904334793]]}, "expmC": {"C2": {"re": [[-4.248308124850497, 3.547143036923738], [-2.4346487428853507, 0.18027121130455]], "im": [[2.956382306838547, 15.048610606927758], [-0.22035907480782724, 8.266397942224902]]}, "C3": {"re": [[5.3838816974886345, 9.026730392959603, 9.955011078462142], [-2.485930280390936, 6.450281569474863, 14.808550854085183], [-4.709400565266235, 14.46144034153982, 13.769953224163983]], "im": [[9.967314897113699, -13.513361254712423, -4.328619784591767], [5.245610513195907, -24.822036764121247, -1.7269506289478487], [6.814550064982702, -12.66973108623961, 3.415224827646633]]}}, "sqrtm": {"S3": [[1.9185999786010637, 0.2804534977062329, 0.4902243952888696], [0.2804534977062329, 1.708829081018427, -0.03534130006179813], [0.4902243952888696, -0.03534130006179813, 2.1813828262763977]], "N2": [[1.9621165057908916, 0.2739514717088982], [0.5479029434177964, 1.6881650340819934]], "U2": [[1.4142135623730951, 0.3535533905932738], [0.0, 1.4142135623730951]]}, "sqrtmC": {"C2": {"re": [[1.2053992096746429, 0.8323884727719474], [0.07037007279669534, 1.3890352702030315]], "im": [[0.7953939812270657, -0.7465966429019514], [0.16218810306088968, 0.33027762951189565]]}, "C3": {"re": [[1.3713178989314898, 0.27996853181321246, -0.0389023060246524], [0.0672252777861312, 1.821659013032153, 0.23291318383069048], [0.010249754688927604, 0.7136739824238906, 0.8507712277352313]], "im": [[0.37240366173770595, 0.142933177104378, -0.5202170916220125], [-0.028652551335724797, -0.6513289574176879, 0.46147443536799687], [0.4529918138358813, 0.1806223369763784, -0.20478895298151018]]}}, "logm": {"S3": [[1.2156466927832554, 0.32385211747849574, 0.4953575184985971], [0.32385211747849574, 1.044141291763154, -0.0761733582291972], [0.4953575184985971, -0.0761733582291972, 1.5014121311471527]], "N2": [[1.3040076684760487, 0.3054302439580517], [0.6108604879161034, 0.998577424517997]], "U2": [[0.6931471805599453, 0.5], [0.0, 0.6931471805599453]]}, "logmC": {"C2": {"re": [[0.6479468371588128, 0.6550577851646999], [0.1885364604137984, 0.614917484995315]], "im": [[1.216904935445378, -1.4752623311468893], [0.17202178433204945, 0.49578844595368243]]}, "C3": {"re": [[0.4999834108637294, 0.22187246659431684, 0.006508586987842733], [0.22553603943789174, 1.389871312969686, 0.07220128788742457], [-0.05422945089419258, 0.9837245998301881, -0.39198858705642]], "im": [[0.5534895905860748, 0.42292808205113386, -1.076295760439534], [-0.047720863906349845, -0.8580666481946218, 0.8226157241769926], [0.8507597210016422, 0.6137859846174473, -0.8025716601855436]]}}, "eigC_check": {"C2": [[0.6005462800260666, 0.9441070297485785], [2.3994537199739336, 2.055892970251421]], "C3": [[0.30610279769190035, -0.4187965253904413], [2.6938972023080994, 0.41879652539044165], [2.9999999999999973, -0.9999999999999988]]}};

const call = (name, ...args) => callFunction(name, args)[0];
const outs = (name, args, nargout) => callFunction(name, args, nargout);
const err = (fn, code) => {
  try { fn(); } catch (e) {
    assert.ok(e instanceof ScriptError, String(e));
    if (code) assert.equal(e.code, code);
    return e;
  }
  return assert.fail('esperava ScriptError');
};
const rows = (v) => toRows(v);
const R = (name) => fromRows(REF.M[name]);
const C = (name) => fromRows(REF.CM[name].re, REF.CM[name].im);
const bigAbs = (a) => Math.max(1, ...a.flat().map(Math.abs));
function closeRows(got, want, tol, msg = '') {
  assert.equal(got.length, want.length, `${msg} linhas`);
  const sc = bigAbs(want);
  got.forEach((r, i) => {
    assert.equal(r.length, want[i].length, `${msg} colunas`);
    r.forEach((x, j) => assert.ok(Math.abs(x - want[i][j]) <= tol * sc, `${msg} [${i}][${j}]: ${x} != ${want[i][j]}`));
  });
}
const closeM = (v, want, tol = 1e-12, msg = '') => closeRows(rows(v), want, tol, msg);
const closeC = (v, want, tol = 1e-12, msg = '') => {
  const { re, im } = cx(v);
  closeRows(re, want.re, tol, `${msg} re`);
  closeRows(im, want.im, tol, `${msg} im`);
};
const closeN = (x, y, tol = 1e-12) => assert.ok(Math.abs(x - y) <= tol * Math.max(1, Math.abs(y)), `${x} != ${y}`);
const matmul = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, a, k) => s + a * B[k][j], 0)));
const tr = (A) => A[0].map((_, j) => A.map((r) => r[j]));
const eyeRows = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
const zeroRows = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));
const cmatmul = (A, B) => {
  const re = matmul(A.re, B.re).map((r, i) => r.map((x, j) => x - matmul(A.im, B.im)[i][j]));
  const im = matmul(A.re, B.im).map((r, i) => r.map((x, j) => x + matmul(A.im, B.re)[i][j]));
  return { re, im };
};
function assertCanonical(v) {
  if (isMatrix(v)) {
    assert.equal(v.dims, null);
    if (v.rows === 1 && v.cols === 1) assert.ok(v.im !== null, 'matriz 1×1 real deveria ser escalar');
    assert.equal(v.re.length, v.rows * v.cols);
    if (v.im) assert.equal(v.im.length, v.rows * v.cols);
  } else assert.ok(['number', 'boolean', 'string'].includes(typeof v));
}
const REAL_NAMES = ['A3', 'B3', 'RD', 'T', 'W', 'S3'];

test('det: referência numpy, casos especiais e complexo', () => {
  for (const k of ['A3', 'B3', 'S3']) closeN(call('det', R(k)), REF.det[k], 1e-12);
  assert.equal(call('det', fromRows([[1, 2], [3, 4]])), -2);
  assert.equal(call('det', makeMatrix(0, 0)), 1);
  assert.equal(call('det', 5), 5);
  assert.equal(call('det', fromRows([[1, 2], [2, 4]])), 0);
  assert.ok(Number.isNaN(call('det', fromRows([[NaN, 1], [1, 1]]))));
  for (const k of ['C2', 'C3']) closeC(call('det', C(k)), REF.detC[k], 1e-12);
  assert.ok(isComplex(call('det', fromRows([[1, 0], [0, 1]], [[0, 0], [0, 0]]))));
  assert.equal(err(() => call('det', R('T')), 'notSquare').code, 'notSquare');
  err(() => call('det', {}), 'typeError');
});

test('inv: referência, A*inv(A) = I, singular e quase singular avisam, complexo', () => {
  takeWarnings();
  for (const k of ['A3', 'B3', 'S3', 'N2']) {
    const X = call('inv', R(k));
    closeM(X, REF.inv[k], 1e-12, k);
    closeRows(matmul(REF.M[k], rows(X)), eyeRows(REF.M[k].length), 1e-12);
  }
  assert.deepEqual(takeWarnings(), []); // bem condicionadas: sem aviso
  for (const k of ['C2', 'C3']) closeC(call('inv', C(k)), REF.invC[k], 1e-12, k);
  assert.equal(call('inv', 4), 0.25);
  const e = call('inv', makeMatrix(0, 0));
  assert.deepEqual([e.rows, e.cols], [0, 0]);
  // singular exata: Inf em tudo + aviso
  const S = call('inv', fromRows([[1, 2], [2, 4]]));
  assert.deepEqual(rows(S), [[Infinity, Infinity], [Infinity, Infinity]]);
  let w = takeWarnings();
  assert.equal(w.length, 1);
  assert.equal(w[0].identifier, 'MATLAB:singularMatrix');
  assert.match(w[0].message, /^Matriz singular/);
  assert.equal(call('inv', 0), Infinity);
  takeWarnings();
  // quase singular: o aviso traz o RCOND (o MATLAB dá 1.541976e-18 para esta matriz)
  call('inv', fromRows([[1, 2, 3], [4, 5, 6], [7, 8, 9]]));
  w = takeWarnings();
  assert.equal(w.length, 1);
  assert.equal(w[0].identifier, 'MATLAB:nearlySingularMatrix');
  assert.match(w[0].message, /^Matriz singular ou mal condicionada.*RCOND = 1\.5\d+e-18\./);
  // complexo singular
  call('inv', fromRows([[1, 1], [1, 1]], [[1, 1], [1, 1]]));
  assert.equal(takeWarnings().length, 1);
  assert.ok(Number.isNaN(rows(call('inv', fromRows([[NaN, 1], [1, 1]])))[0][0]));
  err(() => call('inv', R('T')), 'notSquare');
});

test('pinv: referência, condições de Penrose, tol, complexo, vazio', () => {
  for (const k of ['T', 'W', 'RD']) {
    const P = call('pinv', R(k));
    closeM(P, REF.pinv[k], 1e-12, k);
    const A = REF.M[k], Pr = rows(P);
    closeRows(matmul(matmul(A, Pr), A), A, 1e-12);
    closeRows(matmul(matmul(Pr, A), Pr), Pr, 1e-12);
  }
  for (const k of ['CT', 'C3']) closeC(call('pinv', C(k)), REF.pinvC[k], 1e-12, k);
  // tol grande descarta tudo
  assert.deepEqual(rows(call('pinv', R('T'), 1e6)), zeroRows(2, 4));
  const E = call('pinv', makeMatrix(0, 3));
  assert.deepEqual([E.rows, E.cols], [3, 0]);
  assert.equal(call('pinv', 4), 0.25);
  assert.equal(call('pinv', 0), 0);
  err(() => call('pinv', R('T'), -1), 'badArgument');
});

test('rank: referência, tol, complexo, vazio', () => {
  for (const k of Object.keys(REF.M)) assert.equal(call('rank', R(k)), REF.rank[k], k);
  for (const k of Object.keys(REF.CM)) assert.equal(call('rank', C(k)), REF.rankC[k], k);
  assert.equal(call('rank', fromRows([[1, 2], [2, 4.0000001]])), 2);
  assert.equal(call('rank', fromRows([[1, 2], [2, 4.0000001]]), 1e-3), 1);
  assert.equal(call('rank', makeMatrix(0, 0)), 0);
  assert.equal(call('rank', 0), 0);
  assert.equal(call('rank', 3), 1);
  assert.equal(call('rank', fromRows([[1, 1], [1, 1]], [[1, 1], [1, 1]])), 1);
});

test('trace', () => {
  assert.equal(call('trace', R('A3')), 18);
  assert.equal(call('trace', makeMatrix(0, 0)), 0);
  assert.equal(call('trace', 7), 7);
  assert.equal(call('trace', true), 1);
  const t = call('trace', C('C2'));
  assert.deepEqual(cx(t), { re: [[3]], im: [[3]] });
  err(() => call('trace', R('T')), 'notSquare');
});

test('norm: vetores, matrizes, complexo e erros', () => {
  const v = fromRows([REF.vec.v]);
  const vc = fromRows(REF.vec.v.map((x) => [x]));
  for (const x of [v, vc]) {
    closeN(call('norm', x), REF.vec.p2, 1e-15);
    closeN(call('norm', x, 1), REF.vec.p1, 1e-15);
    closeN(call('norm', x, 2), REF.vec.p2, 1e-15);
    closeN(call('norm', x, 3), REF.vec.p3, 1e-14);
    closeN(call('norm', x, 1.5), REF.vec['p1.5'], 1e-14);
    assert.equal(call('norm', x, Infinity), REF.vec.pinf);
    assert.equal(call('norm', x, -Infinity), REF.vec.pminf);
    assert.equal(call('norm', x, 'inf'), REF.vec.pinf);
    assert.equal(call('norm', x, 'fro'), call('norm', x));
  }
  assert.equal(call('norm', fromRows([[3, 4]])), 5);
  assert.equal(call('norm', -3), 3);
  assert.equal(call('norm', makeMatrix(0, 0)), 0);
  assert.equal(call('norm', fromRows([[1e200, 1e200]])), Math.hypot(1e200, 1e200)); // sem estouro
  assert.ok(Number.isNaN(call('norm', fromRows([[1, NaN]]), Infinity)));
  assert.equal(call('norm', fromRows([[1, Infinity]])), Infinity);
  const cv = fromRows([[3, 1, 0]], [[4, -1, 2]]);
  closeN(call('norm', cv), REF.cvec.p2, 1e-15);
  closeN(call('norm', cv, 1), REF.cvec.p1, 1e-15);
  closeN(call('norm', cv, Infinity), REF.cvec.pinf, 1e-15);
  for (const k of ['A3', 'B3', 'RD', 'T', 'W']) {
    const ref = REF.norm[k];
    closeN(call('norm', R(k), 1), ref['1'], 1e-14);
    closeN(call('norm', R(k), 2), ref['2'], 1e-13);
    closeN(call('norm', R(k)), ref['2'], 1e-13);
    closeN(call('norm', R(k), Infinity), ref.inf, 1e-14);
    closeN(call('norm', R(k), 'fro'), ref.fro, 1e-14);
    closeN(call('norm', R(k), 'Inf'), ref.inf, 1e-14);
  }
  for (const k of Object.keys(REF.CM)) {
    const ref = REF.normC[k];
    closeN(call('norm', C(k), 1), ref['1'], 1e-14);
    closeN(call('norm', C(k), 2), ref['2'], 1e-13);
    closeN(call('norm', C(k), Infinity), ref.inf, 1e-14);
    closeN(call('norm', C(k), 'fro'), ref.fro, 1e-14);
  }
  err(() => call('norm', R('A3'), 3), 'badArgument');
  err(() => call('norm', R('A3'), -Infinity), 'badArgument');
  err(() => call('norm', v, 0), 'badArgument');
  err(() => call('norm', v, -2), 'badArgument');
  err(() => call('norm', v, 'abc'), 'badArgument');
  err(() => call('norm', v, NaN), 'badArgument');
});

test('cond: 2 (SVD), 1, Inf, fro, retangular, singular, complexo', () => {
  for (const k of ['A3', 'B3', 'S3']) {
    const ref = REF.cond[k];
    closeN(call('cond', R(k)), ref['2'], 1e-11);
    closeN(call('cond', R(k), 2), ref['2'], 1e-11);
    closeN(call('cond', R(k), 1), ref['1'], 1e-11);
    closeN(call('cond', R(k), Infinity), ref.inf, 1e-11);
    closeN(call('cond', R(k), 'fro'), ref.fro, 1e-11);
  }
  closeN(call('cond', R('W')), REF.cond.W['2'], 1e-11);
  closeN(call('cond', C('C3')), REF.condC.C3['2'], 1e-11);
  closeN(call('cond', C('C3'), 1), REF.condC.C3['1'], 1e-11);
  assert.equal(call('cond', fromRows([[1, 2], [2, 4]]), 1), Infinity);
  assert.equal(call('cond', fromRows([[1, 0], [0, 0]])), Infinity);
  assert.equal(call('cond', makeMatrix(0, 0)), 0);
  assert.equal(call('cond', 5), 1);
  err(() => call('cond', R('W'), 1), 'notSquare');
  err(() => call('cond', R('A3'), 3), 'badArgument');
  err(() => call('cond', fromRows([[NaN, 1], [1, 1]])), 'nonFiniteMatrix');
});

test('lu: P*A = L*U, formas de saída, retangular, singular', () => {
  for (const k of REAL_NAMES) {
    const A = REF.M[k], m = A.length, n = A[0].length, kk = Math.min(m, n);
    const [L, U, P] = outs('lu', [R(k)], 3);
    const Lr = rows(L), Ur = rows(U), Pr = rows(P);
    assert.deepEqual([L.rows, L.cols, U.rows, U.cols, P.rows, P.cols], [m, kk, kk, n, m, m]);
    closeRows(matmul(Lr, Ur), matmul(Pr, A), 1e-14, k);
    Lr.forEach((r, i) => r.forEach((x, j) => { if (j === i) assert.equal(x, 1); if (j > i) assert.equal(x, 0); if (j < i) assert.ok(Math.abs(x) <= 1 + 1e-15); }));
    Ur.forEach((r, i) => r.forEach((x, j) => { if (j < i) assert.equal(x, 0); }));
    assert.ok(Pr.every((r) => r.reduce((a, b) => a + b, 0) === 1) && tr(Pr).every((r) => r.reduce((a, b) => a + b, 0) === 1));
    const [L2, U2] = outs('lu', [R(k)], 2);
    closeRows(matmul(rows(L2), rows(U2)), A, 1e-14, `${k} [L,U]`);
    const Y = rows(call('lu', R(k)));
    Y.forEach((r, i) => r.forEach((x, j) => assert.equal(x, i <= j ? Ur[i][j] : Lr[i][j])));
  }
  const [L, U, P] = outs('lu', [fromRows([[1, 2], [3, 4]])], 3);
  closeM(L, [[1, 0], [1 / 3, 1]], 1e-15);
  closeM(U, [[3, 4], [0, 2 / 3]], 1e-15);
  assert.deepEqual(rows(P), [[0, 1], [1, 0]]);
  const [, Us] = outs('lu', [R('RD')], 2);
  assert.ok(Math.abs(rows(Us)[2][2]) < 1e-14);
  assert.equal(call('lu', 5), 5);
  const [Le, Ue, Pe] = outs('lu', [makeMatrix(0, 3)], 3);
  assert.deepEqual([Le.rows, Le.cols, Ue.rows, Ue.cols, Pe.rows], [0, 0, 0, 3, 0]);
  err(() => call('lu', C('C2')), 'badArgument');
  err(() => call('lu', fromRows([[Infinity, 1], [1, 1]])), 'nonFiniteMatrix');
});

test('qr: R igual ao LAPACK (numpy), Q*R = A, econômico, pivotamento', () => {
  for (const k of ['A3', 'T', 'W']) {
    const A = REF.M[k], m = A.length, n = A[0].length;
    const [Q, Rr] = outs('qr', [R(k)], 2);
    assert.deepEqual([Q.rows, Q.cols, Rr.rows, Rr.cols], [m, m, m, n]);
    closeRows(matmul(rows(Q), rows(Rr)), A, 1e-14, k);
    closeRows(matmul(tr(rows(Q)), rows(Q)), eyeRows(m), 1e-14);
    rows(Rr).forEach((r, i) => r.forEach((x, j) => { if (j < i) assert.equal(x, 0); }));
    for (const opt of [0, 'econ']) {
      const [Qe, Re] = outs('qr', [R(k), opt], 2);
      const kk = Math.min(m, n);
      assert.deepEqual([Qe.rows, Qe.cols, Re.rows, Re.cols], [m, kk, kk, n]);
      closeRows(matmul(rows(Qe), rows(Re)), A, 1e-14);
      closeM(Re, REF.qrR[k], 1e-13, `${k} R econ`);
      closeM(Qe, REF.qrQ[k], 1e-13, `${k} Q econ`);
    }
    closeM(call('qr', R(k)), rows(Rr), 1e-15);
  }
  closeM(outs('qr', [R('T')], 2)[1], REF.qrRfull.T, 1e-13);
  for (const k of ['A3', 'RD', 'T', 'W']) {
    const A = REF.M[k], n = A[0].length;
    const [Q, Rr, P] = outs('qr', [R(k)], 3);
    closeRows(matmul(A, rows(P)), matmul(rows(Q), rows(Rr)), 1e-14, `${k} A*P = Q*R`);
    const d = rows(Rr).map((r, i) => Math.abs(r[i]));
    for (let i = 1; i < Math.min(A.length, n); i++) assert.ok(d[i] <= d[i - 1] + 1e-12);
    const [, , pv] = outs('qr', [R(k), 0], 3);
    assert.deepEqual([pv.rows, pv.cols], [1, n]);
    const Pm = rows(P);
    rows(pv)[0].forEach((idx, j) => assert.equal(Pm[idx - 1][j], 1));
    const [, , pm] = outs('qr', [R(k), 'econ', 'vector'], 3);
    assert.equal(pm.rows, 1);
  }
  const [, , pe] = outs('qr', [R('T'), 'econ'], 3);
  assert.deepEqual([pe.rows, pe.cols], [2, 2]);
  const [Q0, R0] = outs('qr', [makeMatrix(0, 3)], 2);
  assert.deepEqual([Q0.rows, Q0.cols, R0.rows, R0.cols], [0, 0, 0, 3]);
  const [Q1, R1] = outs('qr', [makeMatrix(3, 0)], 2);
  assert.deepEqual([Q1.rows, Q1.cols, R1.rows, R1.cols], [3, 3, 3, 0]);
  closeM(Q1, eyeRows(3));
  err(() => call('qr', C('C2')), 'badArgument');
  err(() => call('qr', R('A3'), 'xyz'), 'badArgument');
  err(() => call('qr', R('A3'), 3), 'badArgument');
});

test("chol: referência, R'*R = A, lower, [R,p], erro", () => {
  const R1 = call('chol', R('S3'));
  closeM(R1, REF.chol, 1e-14);
  closeRows(matmul(tr(rows(R1)), rows(R1)), REF.M.S3, 1e-14);
  closeM(call('chol', R('S3'), 'lower'), tr(REF.chol), 1e-14);
  closeM(call('chol', R('S3'), 'upper'), REF.chol, 1e-14);
  const sk = fromRows([[4, 1, 2], [99, 3, 0], [-7, 5, 5]]); // só o triângulo superior é lido
  closeM(call('chol', sk), REF.chol, 1e-14);
  assert.equal(call('chol', 4), 2);
  const [Rp, p0] = outs('chol', [R('S3')], 2);
  assert.equal(p0, 0);
  closeM(Rp, REF.chol, 1e-14);
  const bad = fromRows([[1, 2, 0], [2, 1, 0], [0, 0, 5]]); // 2º pivô negativo
  const [Rb, pb] = outs('chol', [bad], 2);
  assert.equal(pb, 2);
  assert.deepEqual(rows(Rb), [[1]]);
  const [R0, p1] = outs('chol', [fromRows([[-1, 0], [0, 1]])], 2);
  assert.equal(p1, 1);
  assert.deepEqual([R0.rows, R0.cols], [0, 0]);
  err(() => call('chol', bad), 'notPositiveDefinite');
  err(() => call('chol', fromRows([[1, 1], [1, 1]])), 'notPositiveDefinite');
  err(() => call('chol', R('T')), 'notSquare');
  err(() => call('chol', R('S3'), 'diag'), 'badArgument');
  err(() => call('chol', C('C2')), 'badArgument');
  assert.equal(call('chol', makeMatrix(0, 0)).rows, 0);
});

test("svd: valores singulares (numpy), U*S*V' = A, econômico, complexo", () => {
  for (const k of Object.keys(REF.M)) {
    const s = call('svd', R(k));
    const want = REF.sv[k];
    if (want.length === 1) closeN(s, want[0], 1e-13);
    else {
      assert.equal(s.cols, 1);
      closeM(s, want.map((x) => [x]), 1e-13, k);
    }
  }
  for (const k of Object.keys(REF.CM)) closeM(call('svd', C(k)), REF.svC[k].map((x) => [x]), 1e-13, k);
  for (const k of REAL_NAMES) {
    const A = REF.M[k], m = A.length, n = A[0].length, kk = Math.min(m, n);
    const [U, S, V] = outs('svd', [R(k)], 3);
    assert.deepEqual([U.rows, U.cols, S.rows, S.cols, V.rows, V.cols], [m, m, m, n, n, n]);
    closeRows(matmul(matmul(rows(U), rows(S)), tr(rows(V))), A, 1e-13, k);
    closeRows(matmul(tr(rows(U)), rows(U)), eyeRows(m), 1e-13, `${k} U'U`);
    closeRows(matmul(tr(rows(V)), rows(V)), eyeRows(n), 1e-13, `${k} V'V`);
    const Sr = rows(S);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
      if (i !== j) assert.equal(Sr[i][j], 0);
      else {
        assert.ok(Sr[i][i] >= 0);
        if (i > 0) assert.ok(Sr[i][i] <= Sr[i - 1][i - 1]);
        assert.ok(Math.abs(Sr[i][i] - REF.sv[k][i]) < 1e-13 * REF.sv[k][0]);
      }
    }
    for (const opt of ['econ', 0]) {
      const full = opt === 0 && m <= n;
      const [Ue, Se, Ve] = outs('svd', [R(k), opt], 3);
      const uc = full ? m : kk, sr = full ? m : kk, sc = full ? n : kk, vc = full ? n : kk;
      assert.deepEqual([Ue.rows, Ue.cols, Se.rows, Se.cols, Ve.rows, Ve.cols], [m, uc, sr, sc, n, vc], `${k} ${opt}`);
      closeRows(matmul(matmul(rows(Ue), rows(Se)), tr(rows(Ve))), A, 1e-13);
    }
  }
  assert.equal(call('svd', -3), 3);
  const [U, S, V] = outs('svd', [makeMatrix(2, 0)], 3);
  assert.deepEqual([U.rows, U.cols, S.rows, S.cols, V.rows, V.cols], [2, 2, 2, 0, 0, 0]);
  const e = call('svd', makeMatrix(0, 3));
  assert.deepEqual([e.rows, e.cols], [0, 1]);
  err(() => outs('svd', [C('C2')], 3), 'badArgument');
  err(() => call('svd', R('A3'), 'x'), 'badArgument');
  err(() => call('svd', fromRows([[NaN, 1], [1, 1]])), 'nonFiniteMatrix');
});

test('eig: autovalores (numpy), sempre complexo, A*V = V*D', () => {
  const sortPairs = (v) => { const z = cx(v); return z.re.map((r, i) => [r[0], z.im[i][0]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); };
  for (const k of ['A3', 'B3', 'S3', 'NS', 'N2', 'RD']) {
    const e = call('eig', R(k));
    assert.ok(isComplex(e), k);
    assert.deepEqual([e.rows, e.cols], [REF.M[k].length, 1]);
    const got = sortPairs(e), want = REF.eig[k];
    got.forEach((z, i) => { closeN(z[0], want[i][0], 1e-11); closeN(Math.abs(z[1]), Math.abs(want[i][1]), 1e-11); });
    const [V, D] = outs('eig', [R(k)], 2);
    assert.ok(isComplex(V) && isComplex(D));
    const n = REF.M[k].length;
    const AV = cmatmul({ re: REF.M[k], im: zeroRows(n, n) }, cx(V));
    const VD = cmatmul(cx(V), cx(D));
    closeRows(AV.re, VD.re, 1e-12, `${k} AV re`);
    closeRows(AV.im, VD.im, 1e-12, `${k} AV im`);
    const Dd = cx(D), ee = cx(e);
    Dd.re.forEach((r, i) => r.forEach((x, j) => {
      if (i !== j) { assert.equal(x, 0); assert.equal(Dd.im[i][j], 0); } else { assert.equal(x, ee.re[i][0]); assert.equal(Dd.im[i][i], ee.im[i][0]); }
    }));
    for (let j = 0; j < V.cols; j++) {
      let s = 0;
      for (let i = 0; i < V.rows; i++) s += V.re[j * V.rows + i] ** 2 + V.im[j * V.rows + i] ** 2;
      closeN(s, 1, 1e-13);
    }
  }
  const [Vs, Ds] = outs('eig', [R('S3')], 2);
  const d = cx(Ds).re.map((r, i) => r[i]);
  assert.ok(d[0] <= d[1] && d[1] <= d[2]);
  closeRows(matmul(tr(cx(Vs).re), cx(Vs).re), eyeRows(3), 1e-13);
  const ee = cx(call('eig', R('NS')));
  assert.ok(ee.im.some((r) => Math.abs(r[0] - 2) < 1e-12) && ee.im.some((r) => Math.abs(r[0] + 2) < 1e-12));
  const e1 = call('eig', 5);
  assert.ok(isComplex(e1));
  assert.deepEqual(cx(e1), { re: [[5]], im: [[0]] });
  assert.ok(isComplex(call('eig', fromRows([[2, 0], [0, 3]]))));
  const e0 = call('eig', makeMatrix(0, 0));
  assert.deepEqual([e0.rows, e0.cols, isComplex(e0)], [0, 1, true]);
  err(() => call('eig', C('C2')), 'badArgument');
  err(() => call('eig', R('T')), 'notSquare');
  err(() => call('eig', fromRows([[NaN, 0], [0, 1]])), 'nonFiniteMatrix');
});

test('expm, sqrtm, logm: referência mpmath, identidades, erros, complexo', () => {
  for (const k of ['A3', 'S3', 'U2', 'N2']) closeM(call('expm', R(k)), REF.expm[k], 1e-11, `expm ${k}`);
  for (const k of ['C2', 'C3']) closeC(call('expm', C(k)), REF.expmC[k], 1e-11, `expmC ${k}`);
  for (const k of ['S3', 'N2', 'U2']) {
    const X = call('sqrtm', R(k));
    closeM(X, REF.sqrtm[k], 1e-12, `sqrtm ${k}`);
    closeRows(matmul(rows(X), rows(X)), REF.M[k], 1e-12);
    closeM(call('logm', R(k)), REF.logm[k], 1e-11, `logm ${k}`);
    closeM(call('expm', call('logm', R(k))), REF.M[k], 1e-10, `expm(logm) ${k}`);
  }
  for (const k of ['C2', 'C3']) {
    closeC(call('sqrtm', C(k)), REF.sqrtmC[k], 1e-11, `sqrtmC ${k}`);
    closeC(call('logm', C(k)), REF.logmC[k], 1e-11, `logmC ${k}`);
  }
  assert.equal(call('expm', 0), 1);
  closeN(call('expm', 1), Math.E, 1e-14);
  closeM(call('expm', fromRows([[0, 1], [-1, 0]])), [[Math.cos(1), Math.sin(1)], [-Math.sin(1), Math.cos(1)]], 1e-13);
  closeM(call('expm', fromRows([[0, 0], [0, 0]])), eyeRows(2), 1e-15);
  closeN(call('sqrtm', 9), 3);
  closeN(call('logm', Math.E), 1, 1e-14);
  const h = Math.SQRT1_2;
  closeM(call('sqrtm', fromRows([[1, 1], [1, 1]])), [[h, h], [h, h]], 1e-12); // semidefinida singular (caminho simétrico)
  assert.deepEqual(rows(call('sqrtm', fromRows([[0, 0], [0, 0]]))), [[0, 0], [0, 0]]);
  err(() => call('sqrtm', fromRows([[1, 2], [3, 4]])), 'badArgument'); // autovalor negativo
  err(() => call('sqrtm', -4), 'badArgument');
  err(() => call('logm', fromRows([[-1, 0], [0, 1]])), 'badArgument');
  err(() => call('logm', 0), 'badArgument');
  err(() => call('logm', fromRows([[0, 0], [0, 0]])), 'badArgument');
  assert.ok(isComplex(call('expm', fromRows([[0, 0], [0, 0]], [[0, 0], [0, 0]]))));
  assert.ok(isComplex(call('sqrtm', fromRows([[4, 0], [0, 9]], [[0, 0], [0, 0]]))));
  for (const n of ['expm', 'sqrtm', 'logm']) {
    err(() => call(n, R('T')), 'notSquare');
    const e = call(n, makeMatrix(0, 0));
    assert.deepEqual([e.rows, e.cols], [0, 0]);
  }
  assert.ok(Number.isNaN(rows(call('expm', fromRows([[NaN, 0], [0, 1]])))[0][0]));
  err(() => call('sqrtm', fromRows([[NaN, 0], [0, 1]])), 'nonFiniteMatrix');
});

test('null e orth: ortonormais, dimensões e propriedades', () => {
  const asRows = (v) => (typeof v === 'number' ? [[v]] : rows(v));
  for (const k of REAL_NAMES) {
    const A = REF.M[k], n = A[0].length, m = A.length, r = REF.rank[k];
    const N = call('null', R(k));
    const NN = asRows(N), nc = n - r;
    assert.equal(typeof N === 'number' ? 1 : N.cols, nc, `${k} dim null`);
    if (nc > 0) {
      assert.equal(NN.length, n);
      closeRows(matmul(A, NN), zeroRows(m, nc), 1e-13, `${k} A*N`);
      closeRows(matmul(tr(NN), NN), eyeRows(nc), 1e-13, `${k} N'N`);
    }
    const O = call('orth', R(k));
    const OO = asRows(O);
    assert.equal(typeof O === 'number' ? 1 : O.cols, r, `${k} dim orth`);
    closeRows(matmul(tr(OO), OO), eyeRows(r), 1e-13, `${k} O'O`);
    closeRows(matmul(matmul(OO, tr(OO)), A), A, 1e-12, `${k} projeção`);
  }
  const nv = rows(call('null', fromRows([[1, 1], [1, 1]])));
  closeN(Math.abs(nv[0][0]), Math.SQRT1_2, 1e-14);
  closeN(nv[0][0] + nv[1][0], 0, 1e-14);
  const e = call('null', R('A3'));
  assert.deepEqual([e.rows, e.cols], [3, 0]);
  assert.equal(call('null', 0), 1);
  const e2 = call('null', 5);
  assert.deepEqual([e2.rows, e2.cols], [1, 0]);
  const e3 = call('orth', 0);
  assert.deepEqual([e3.rows, e3.cols], [1, 0]);
  closeM(call('null', makeMatrix(0, 2)), eyeRows(2));
  err(() => call('null', C('C2')), 'badArgument');
  err(() => call('orth', C('C2')), 'badArgument');
});

test('kron', () => {
  assert.deepEqual(rows(call('kron', fromRows([[1, 2], [3, 4]]), fromRows([[0, 5], [6, 7]]))),
    [[0, 5, 0, 10], [6, 7, 12, 14], [0, 15, 0, 20], [18, 21, 24, 28]]);
  assert.deepEqual(rows(call('kron', fromRows([[1, 2]]), fromRows([[1], [1]]))), [[1, 2], [1, 2]]);
  assert.equal(call('kron', 2, 3), 6);
  assert.deepEqual(rows(call('kron', fromRows([[1, 2]]), fromRows([[1], [1]]), fromRows([[1, 10]]))), [[1, 10, 2, 20], [1, 10, 2, 20]]);
  const k = call('kron', fromRows([[1], [2]], [[1], [0]]), fromRows([[1, 1]], [[0, 1]]));
  assert.deepEqual(cx(k), { re: [[1, 0], [2, 2]], im: [[1, 2], [0, 2]] });
  const k2 = call('kron', fromRows([[1, 2]]), fromRows([[1, 1]], [[0, 1]]));
  assert.deepEqual(cx(k2), { re: [[1, 1, 2, 2]], im: [[0, 1, 0, 2]] });
  const e = call('kron', makeMatrix(0, 2), fromRows([[1, 2]]));
  assert.deepEqual([e.rows, e.cols], [0, 4]);
  assert.ok(Number.isNaN(call('kron', NaN, 0)));
  err(() => callFunction('kron', [R('A3')]), 'tooFewInputs');
});

test('diag: vetor → matriz, matriz → coluna, k, lógico, complexo, vazio', () => {
  assert.deepEqual(rows(call('diag', fromRows([[1, 2, 3]]))), [[1, 0, 0], [0, 2, 0], [0, 0, 3]]);
  assert.deepEqual(rows(call('diag', fromRows([[1], [2]]))), [[1, 0], [0, 2]]);
  assert.deepEqual(rows(call('diag', fromRows([[1, 2]]), 1)), [[0, 1, 0], [0, 0, 2], [0, 0, 0]]);
  assert.deepEqual(rows(call('diag', fromRows([[1, 2]]), -1)), [[0, 0, 0], [1, 0, 0], [0, 2, 0]]);
  assert.equal(call('diag', 5), 5);
  assert.deepEqual(rows(call('diag', 5, 1)), [[0, 5], [0, 0]]);
  const M = fromRows([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  assert.deepEqual(rows(call('diag', M)), [[1], [5], [9]]);
  assert.deepEqual(rows(call('diag', M, 1)), [[2], [6]]);
  assert.equal(call('diag', M, -2), 7);
  assert.deepEqual(rows(call('diag', M, -1)), [[4], [8]]);
  const none = call('diag', M, 5);
  assert.deepEqual([none.rows, none.cols], [0, 1]);
  assert.deepEqual(rows(call('diag', R('T'))), [[1], [4]]);
  assert.deepEqual(rows(call('diag', R('W'), 2)), [[3], [9]]);
  assert.equal(call('diag', R('W'), 3), 4);
  assert.deepEqual(rows(call('diag', call('diag', M))), [[1, 0, 0], [0, 5, 0], [0, 0, 9]]);
  const e = call('diag', makeMatrix(0, 0));
  assert.deepEqual([e.rows, e.cols], [0, 0]);
  const e2 = call('diag', makeMatrix(0, 0), 2);
  assert.deepEqual([e2.rows, e2.cols], [2, 2]);
  const e3 = call('diag', makeMatrix(1, 0));
  assert.deepEqual([e3.rows, e3.cols], [0, 0]);
  const lg = call('diag', makeMatrix(1, 2, Float64Array.of(1, 0), null, true));
  assert.equal(classOf(lg), 'logical');
  assert.deepEqual(rows(lg), [[1, 0], [0, 0]]);
  assert.equal(call('diag', true), true);
  const c = call('diag', fromRows([[1, 2]], [[3, 0]]));
  assert.deepEqual(cx(c), { re: [[1, 0], [0, 2]], im: [[3, 0], [0, 0]] });
  assert.deepEqual(cx(call('diag', C('C2'))), { re: [[1], [2]], im: [[2], [1]] });
  assert.equal(call('diag', 'a'), 'a');
  err(() => call('diag', 'abc'), 'charRows');
  err(() => call('diag', M, 0.5), 'badArgument');
  err(() => call('diag', M, fromRows([[1, 2]])), 'scalarRequired');
});

test('reshape: formas, placeholder [], preserva tipo, erros', () => {
  const A = fromRows([[1, 2, 3], [4, 5, 6]]);
  const E = () => makeMatrix(0, 0);
  const want = [[1, 5], [4, 3], [2, 6]];
  assert.deepEqual(rows(call('reshape', A, 3, 2)), want);
  assert.deepEqual(rows(call('reshape', A, fromRows([[3, 2]]))), want);
  assert.deepEqual(rows(call('reshape', A, 1, 6)), [[1, 4, 2, 5, 3, 6]]);
  assert.deepEqual(rows(call('reshape', A, 6, 1)), [[1], [4], [2], [5], [3], [6]]);
  assert.deepEqual(rows(call('reshape', A, E(), 2)), want);
  assert.deepEqual(rows(call('reshape', A, 3, E())), want);
  assert.deepEqual(rows(call('reshape', A, 3, 2, 1)), want);
  assert.deepEqual(rows(call('reshape', A, fromRows([[3, 2, 1]]))), want);
  assert.equal(call('reshape', fromRows([[7]]), 1, 1), 7);
  assert.equal(call('reshape', fromRows([[1, 2, 3, 4]]), 1, 4).cols, 4);
  const e = call('reshape', E(), 0, 5);
  assert.deepEqual([e.rows, e.cols], [0, 5]);
  const e2 = call('reshape', makeMatrix(2, 0), 0, 2);
  assert.deepEqual([e2.rows, e2.cols], [0, 2]);
  const before = Array.from(A.re);
  call('reshape', A, 3, 2);
  assert.deepEqual(Array.from(A.re), before);
  const lg = call('reshape', makeMatrix(1, 4, Float64Array.of(1, 0, 1, 1), null, true), 2, 2);
  assert.equal(classOf(lg), 'logical');
  assert.deepEqual(rows(lg), [[1, 1], [0, 1]]);
  const c = call('reshape', fromRows([[1, 2, 3, 4]], [[5, 6, 7, 8]]), 2, 2);
  assert.deepEqual(cx(c), { re: [[1, 3], [2, 4]], im: [[5, 7], [6, 8]] });
  assert.equal(call('reshape', 'abcd', 1, 4), 'abcd');
  err(() => call('reshape', 'abcd', 2, 2), 'charRows');
  err(() => call('reshape', A, 4, 2), 'badArgument');
  err(() => call('reshape', A, 4, E()), 'badArgument');
  err(() => call('reshape', A, E(), E()), 'badArgument');
  err(() => call('reshape', A, 3), 'badArgument');
  err(() => call('reshape', A, fromRows([[6]])), 'badArgument');
  err(() => call('reshape', A, 1.5, 4), 'badArgument');
  err(() => call('reshape', A, -2, -3), 'badArgument');
  err(() => call('reshape', A, 3, 1, 2), 'tooManyDims');
  err(() => call('reshape', A, fromRows([[3, 1, 2]])), 'tooManyDims');
  err(() => call('reshape', A, 0, E()), 'badArgument');
  err(() => callFunction('reshape', [A]), 'tooFewInputs');
});

test('argumentos não são alterados e saídas são canônicas', () => {
  const snap = (v) => JSON.stringify([v.rows, v.cols, Array.from(v.re), v.im ? Array.from(v.im) : null]);
  const mats = [R('A3'), R('S3'), R('T'), R('W'), C('C2'), C('C3')];
  const names = ['det', 'inv', 'pinv', 'rank', 'trace', 'norm', 'cond', 'lu', 'qr', 'chol', 'svd', 'eig', 'expm', 'logm', 'sqrtm', 'null', 'orth', 'diag'];
  takeWarnings();
  for (const m of mats) {
    const before = snap(m);
    for (const n of names) {
      for (const no of [1, 2, 3]) {
        try {
          for (const o of callFunction(n, [m], no)) assertCanonical(o);
        } catch (e) { assert.ok(e instanceof ScriptError, `${n}: ${e}`); }
        assert.equal(snap(m), before, `${n} alterou o argumento`);
      }
    }
  }
  takeWarnings();
});

test('metadados e SAMPLES', () => {
  const all = ['det', 'inv', 'pinv', 'rank', 'trace', 'norm', 'cond', 'lu', 'qr', 'chol', 'svd', 'eig', 'expm', 'logm', 'sqrtm', 'null', 'orth', 'kron', 'diag', 'reshape'];
  assert.deepEqual(ENTRIES.map((e) => e.name).sort(), all.slice().sort());
  for (const n of all) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.ok(e.doc.length > 10 && e.example.length > 2, n);
    assert.ok(Array.isArray(SAMPLES[n]), `SAMPLES.${n}`);
    const o = callFunction(n, SAMPLES[n], 1);
    assert.equal(o.length, 1);
    assertCanonical(o[0]);
  }
  assert.equal(lookup('eig').retClass, 'alwaysComplex');
  assert.equal(lookup('det').retClass, 'alwaysReal');
  assert.equal(lookup('norm').retClass, 'alwaysReal');
  assert.equal(lookup('sqrtm').retClass, 'realToReal');
  assert.equal(lookup('logm').retClass, 'realToReal');
  assert.equal(lookup('norm').onComplex, 'real');
  assert.equal(lookup('rank').onComplex, 'real');
  assert.equal(lookup('eig').maxOut, 2);
  assert.equal(lookup('lu').maxOut, 3);
  assert.equal(lookup('qr').maxOut, 3);
  assert.equal(lookup('svd').maxOut, 3);
  assert.equal(lookup('chol').maxOut, 2);
  assert.equal(lookup('kron').maxIn, Infinity);
  assert.equal(lookup('diag').retKind, 'sameAsInput');
  assert.equal(lookup('reshape').retKind, 'sameAsInput');
  assert.equal(lookup('det').retKind, 'double');
  const rz = fromRows([[2, 1], [1, 3]]), cz = fromRows([[2, 1], [1, 3]], [[0, 0], [0, 0]]);
  for (const n of ['inv', 'expm', 'sqrtm', 'logm', 'pinv']) {
    assert.ok(!isComplex(call(n, rz)), `${n} real`);
    assert.ok(isComplex(call(n, cz)), `${n} complexo`);
  }
  assert.ok(isComplex(call('det', cz)) && !isComplex(call('det', rz)));
  for (const n of ['norm', 'cond', 'rank']) assert.equal(typeof call(n, cz), 'number');
  err(() => callFunction('det', []), 'tooFewInputs');
  err(() => callFunction('det', [1, 2]), 'tooManyInputs');
  err(() => callFunction('inv', [rz], 2), 'tooManyOutputs');
  err(() => callFunction('eig', [rz], 3), 'tooManyOutputs');
});
