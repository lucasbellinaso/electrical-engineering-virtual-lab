// Gerador de JavaScript do modo rápido ("Fast Run") do EEVL Scripts (fase 4).
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seções 4, 5 e 6; contrato em codegen-debug.js.
//
// Mesma tradução do modo de depuração, sem instrumentação:
//   //# sourceURL=eevl-script-fast.js
//   export function main(rt, env, io) { ... }              NÃO é gerador, sem `yield`
//   function uf_<nome>(rt, io, nargout, args) { ... }      funções comuns; devolvem um ARRAY de saídas
//
// Diferenças em relação ao modo de depuração (todas em ganchos da classe Gen de codegen-debug.js):
//   - variáveis do script são locais JS `v_<nome>` (não `env["nome"]`); um `finally` em `main` copia cada
//     variável atribuída para `env`, de modo que o workspace final é observável mesmo depois de um erro;
//   - a linha de erro vem de `ln = <linha>;` (sem pausa); o try/catch com rt.atLine é idêntico ao do debug;
//   - sem exibição implícita (instrução sem `;` não imprime; `ans` continua sendo atribuída);
//   - chamadas diretas `uf_x(rt, io, nargout, args)`; valores de função pelos auxiliares síncronos de support.js
//     (userHandleSync, registryHandleSync, makeAnonSync, indexOrCallSync);
//   - `clear(...)` e `who()` olham o workspace (`env`): a instrução que os contém é cercada por uma cópia
//     locais -> env antes e env -> locais depois (só no escopo do script).
// Segurança: as mesmas regras de codegen-debug.js; validate.js (mode 'fast') verifica o texto emitido.

import { mangle } from './resolve.js';
import { Gen, Frame, EMITTED_RT, str } from './codegen-debug.js';
import { inferScope, exprType } from './types.js';

// Fase 5: operadores com os dois operandos 'num' (number do JS) viram o operador nativo, com o mesmo
// resultado bit a bit das rotinas do runtime (ops.js começa cada uma por `typeof a === 'number' && ...`
// e devolve exatamente a + b, a - b, a * b, a / b, a < b ...). `==` é `===` e `~=` é `!==` (NaN e -0 iguais).
const NATIVE_BINARY = {
  '+': '+', '-': '-', '.*': '*', '*': '*', './': '/', '/': '/',
  '<': '<', '<=': '<=', '>': '>', '>=': '>=', '==': '===', '~=': '!==',
};


/** Nomes que o gerador rápido pode emitir depois de `rt.` (os do debug, menos os de gerador, mais os síncronos). */
export const EMITTED_RT_FAST = Object.freeze(new Set([
  ...[...EMITTED_RT].filter((n) => !['indexOrCall', 'makeAnon', 'userHandle', 'registryHandle', 'displayLocal', 'enterFrame', 'leaveFrame', 'callSteps'].includes(n)),
  'indexOrCallSync', 'makeAnonSync', 'userHandleSync', 'registryHandleSync',
  'callStepsAsync', 'indexOrCallAwait', 'makeAnonAsync', 'userHandleAsync',
  'callNum1', 'callNum2',
  'hoistReal', 'matRe', 'matRows', 'matCols', 'isInt', 'fuseSum',
]));

// Funções do registro que olham ou alteram o workspace (via sessão): precisam de `env` sincronizado.
const ENV_SENSITIVE = new Set(['clear', 'who']);
const SYNC_OUT = '@SYNC_OUT@';
const SYNC_IN = '@SYNC_IN@';

function hasEnvCall(node, info) {
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === 'CallOrIndex' && n.callee.type === 'Ident' && info.call.get(n) === 'builtin' && ENV_SENSITIVE.has(n.callee.name)) return true;
    if (n.type === 'Ident' && info.ident.get(n) === 'builtin' && ENV_SENSITIVE.has(n.name)) return true;
    if (n.type === 'AnonFn' || n.type === 'FuncHandle') continue; // executam depois, fora desta instrução
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push(c); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push(v);
    }
  }
  return false;
}

/**
 * O programa menciona `clear` ou `who` em QUALQUER lugar (instrução, função do usuário, função anônima ou
 * handle `@clear`)? Então as variáveis do script ficam em `env`, como no modo de depuração: uma chamada
 * dentro de uma função ou por um handle precisa ver e alterar o workspace real (revisão da fase 4).
 */
function mentionsEnvFunction(ast) {
  const stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if ((n.type === 'Ident' || n.type === 'FuncHandle') && ENV_SENSITIVE.has(n.name)) return true;
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push(c); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push(v);
    }
  }
  return false;
}


// ---- tamanho fixo no laço (fase 5, docs/SCRIPT-STUDIO.md seção 6.3) -----------------------------------------------
// Para cada laço, as variáveis A que só aparecem como A(i) / A(i,j) (leitura, ou escrita com índices e valor 'num')
// têm o Float64Array e as dimensões lidos UMA vez antes do laço (rt.hoistReal); dentro dele, o acesso é direto
// com verificação de limites; qualquer outro caso cai no caminho genérico (mesmo resultado, mesmo erro).

function visitKeys(n, visit) {
  for (const k in n) {
    if (k === 'loc') continue;
    visit(n[k]);
  }
}

/**
 * Usos de variáveis num trecho: Map nome -> {bad, writes}. `bad`: a variável aparece de qualquer forma que não
 * seja A(i)/A(i,j) com 1 ou 2 índices sem `end` (nome sozinho, A(), A(end), argumento, captura, alvo de laço
 * ou de atribuição múltipla, declaração); `writes`: atribuições A(i...) = v de alvo único.
 */
export function scanUses(roots, info) {
  const uses = new Map();
  const get = (name) => { let u = uses.get(name); if (!u) { u = { bad: false, writes: [] }; uses.set(name, u); } return u; };
  const okArity = (t) => (t.args.length === 1 || t.args.length === 2) && !info.endOwners.has(t);
  const visit = (n) => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const c of n) visit(c); return; }
    switch (n.type) {
      case 'Ident': if (info.ident.get(n) === 'var') get(n.name).bad = true; return;
      case 'CallOrIndex':
        if (n.brace && n.callee.type === 'Ident' && info.call.get(n) === 'index') { get(n.callee.name).bad = true; visit(n.args); return; }
        if (n.callee.type === 'Ident' && info.call.get(n) === 'index') {
          if (!okArity(n)) get(n.callee.name).bad = true; else get(n.callee.name);
          visit(n.args);
          return;
        }
        break;
      case 'Assign': {
        const one = n.targets.length === 1 ? n.targets[0] : null;
        if (one && one.type === 'CallOrIndex' && one.callee.type === 'Ident' && !one.brace) {
          const u = get(one.callee.name);
          if (okArity(one)) u.writes.push({ target: one, value: n.value }); else u.bad = true;
          visit(one.args); visit(n.value);
          return;
        }
        for (const t of n.targets) {
          if (t.type === 'Ident') get(t.name).bad = true;
          else if (t.type === 'CallOrIndex' && t.callee.type === 'Ident') { get(t.callee.name).bad = true; visit(t.args); }
          else if (t.type === 'CallOrIndex' || t.type === 'Field') { // alvo com campo (estrutura): a raiz é uso geral
            let c = t;
            while (c.type === 'Field' || c.type === 'CallOrIndex') { if (c.type === 'CallOrIndex') visit(c.args); c = c.type === 'Field' ? c.object : c.callee; }
            if (c.type === 'Ident') get(c.name).bad = true;
          }
        }
        visit(n.value);
        return;
      }
      case 'For':
        if (n.variable.type === 'Ident') get(n.variable.name).bad = true;
        else if (n.variable.type === 'CallOrIndex') { if (n.variable.callee.type === 'Ident') get(n.variable.callee.name).bad = true; visit(n.variable.args); }
        visit(n.iterable); visit(n.body);
        return;
      case 'Decl':
        for (const d of n.declarators) { get(d.name).bad = true; visit(d.init); }
        return;
      case 'AnonFn': // a captura lê a variável por valor (rt.share): qualquer variável capturada é uso geral
        for (const c of info.anon.get(n).captures) get(c).bad = true;
        return;
      default: break;
    }
    visitKeys(n, visit);
  };
  visit(roots);
  return uses;
}

/** Tipos declarados por nome (Map nome -> Set de typeName) em todas as instruções de um escopo. */
function declaredTypes(body) {
  const out = new Map();
  const visit = (n) => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const c of n) visit(c); return; }
    if (n.type === 'Decl') for (const d of n.declarators) { if (!out.has(d.name)) out.set(d.name, new Set()); out.get(d.name).add(n.typeName); }
    if (n.type === 'AnonFn') return;
    visitKeys(n, visit);
  };
  visit(body);
  return out;
}

class FastGen extends Gen {
  constructor(info, source, known, envMode = false) {
    super(info, source);
    this.implicitDisplay = false;
    this.known = new Set(known);
    this.scriptUsed = new Set();
    this.envMode = envMode; // variáveis do script em env["x"] (programa usa clear/who)
    this.scopeTypes = null; // tipos do escopo atual (types.js); null nas funções anônimas
    this.defined = new Set(); // variáveis certamente atribuídas neste ponto (dispensam a verificação `??`)
    this.hoists = new Map(); // nome -> {a, r, c, n}: temporários do Float64Array e das dimensões, laços em curso
    this.argOverride = null; // Map nó-de-índice -> temporário (escrita genérica com índices já avaliados)
    this.declTypes = new Map();
  }

  arg(a) { return this.argOverride && this.argOverride.has(a) ? this.argOverride.get(a) : super.arg(a); }

  arrayTemp() { const t = `a${++this.counter}`; this.frame.temps.push(t); return t; }

  /** A variável pode ser lida/escrita direto no array? (declaração só `real`; nada vindo de execuções anteriores) */
  hoistable(name) {
    const d = this.declTypes.get(name);
    if (d && [...d].some((t) => t !== 'real')) return false;
    return !(this.frame.kind === 'script' && this.known.has(name));
  }

  fastWriteOk(t, value) {
    return t.args.every((a) => this.typeOf(a) === 'num') && this.typeOf(value) === 'num';
  }

  /** Antes de um laço: emite a leitura única do array e das dimensões das variáveis elegíveis. Devolve os nomes. */
  hoistLoop(roots, extraBad = []) {
    if (this.envMode || this.frame.kind === 'anon' || !this.scopeTypes) return [];
    const uses = scanUses(roots, this.info);
    for (const nm of extraBad) { const u = uses.get(nm); if (u) u.bad = true; }
    const made = [];
    for (const [name, u] of uses) {
      if (u.bad || this.hoists.has(name) || !this.defined.has(name) || !this.hoistable(name)) continue;
      if (!u.writes.every((w) => this.fastWriteOk(w.target, w.value))) continue;
      const h = { a: this.arrayTemp(), r: this.permanentTemp(), c: this.permanentTemp(), n: this.permanentTemp() };
      const m = this.temp();
      const ref = this.varRef(name);
      this.emit(`${m} = rt.hoistReal(${ref}, ${u.writes.length > 0}, ${str(name)});`);
      this.emit(`if (${m} === null) { ${h.a} = null; ${h.r} = 0; ${h.c} = 0; ${h.n} = 0; } else { ${ref} = ${m}; ${h.a} = rt.matRe(${m}); ${h.r} = rt.matRows(${m}); ${h.c} = rt.matCols(${m}); ${h.n} = ${h.r} * ${h.c}; }`);
      this.hoists.set(name, h);
      made.push(name);
    }
    return made;
  }

  unhoist(made) { for (const nm of made) this.hoists.delete(nm); }

  /** Condição de limites e índice linear (0-base) de A(i) / A(i,j) com os temporários dos índices. */
  fastIndex(h, ts) {
    if (ts.length === 1) return { cond: `${ts[0]} >= 1 && ${ts[0]} <= ${h.n} && rt.isInt(${ts[0]})`, at: `${ts[0]} - 1` };
    return {
      cond: `${ts[0]} >= 1 && ${ts[0]} <= ${h.r} && ${ts[1]} >= 1 && ${ts[1]} <= ${h.c} && rt.isInt(${ts[0]}) && rt.isInt(${ts[1]})`,
      at: `(${ts[1]} - 1) * ${h.r} + (${ts[0]} - 1)`,
    };
  }

  fastRead(n, h) {
    const name = n.callee.name;
    const ts = n.args.map(() => this.temp());
    const sets = n.args.map((a, i) => `${ts[i]} = ${this.expr(a)}`);
    const f = this.fastIndex(h, ts);
    const generic = `rt.one(${this.indexCallJs(this.varReadBase(name), ts.join(', '), '1')}, ${str(name)})`;
    return `(${sets.join(', ')}, (${f.cond}) ? ${h.a}[${f.at}] : ${generic})`;
  }

  // ---- soma fundida (fase 6) ----------------------------------------------------------------------------
  // `x = a ± b ± ...` (termos escalar*matriz permitidos; opcionalmente dentro de tanh) com x variável simples sem
  // declaração: um único laço em rt.fuseSum, no lugar de x quando x já é dela (atualização no lugar). Se em
  // tempo de execução algo não for matriz real do mesmo tamanho, rt.fuseSum devolve null e vale a expressão genérica.
  fusePlan(n) {
    const strip = (x) => { while (x.type === 'Paren') x = x.expression; return x; };
    let node = strip(n);
    let fn = '';
    if (node.type === 'CallOrIndex' && node.callee.type === 'Ident' && node.callee.name === 'tanh' && node.args.length === 1
      && this.info.call.get(node) === 'builtin') {
      fn = 'tanh';
      node = strip(node.args[0]);
    }
    const terms = [];
    while (node.type === 'Binary' && (node.operator === '+' || node.operator === '-')) {
      terms.push({ node: node.right, sign: node.operator });
      node = strip(node.left);
    }
    if (terms.length === 0) return null;
    terms.push({ node, sign: '+' });
    terms.reverse();
    return { fn, terms };
  }

  assign(s) {
    const tgt = s.targets.length === 1 ? s.targets[0] : null;
    if (tgt && tgt.type === 'Ident' && !this.info.checked.has(tgt) && this.frame.kind !== 'anon'
      && this.typeOf(s.value) !== 'num' && this.typeOf(s.value) !== 'bool') {
      const plan = this.fusePlan(s.value);
      if (plan && plan.terms.some((x) => this.typeOf(x.node) !== 'num' && this.typeOf(x.node) !== 'bool')) {
        this.fuse = { value: s.value, name: tgt.name, plan };
        try { super.assign(s); } finally { this.fuse = null; }
        return;
      }
    }
    this.assignIndexed(s);
  }

  fusedJs(f) {
    const { fn, terms } = f.plan;
    const num = (x) => this.typeOf(x) === 'num';
    const sets = []; const args = []; const generic = [];
    for (const { node, sign } of terms) {
      const strip = (x) => { while (x.type === 'Paren') x = x.expression; return x; };
      const nd = strip(node);
      let value; let scale = '1'; let g;
      const leaf = (x) => {
        const t = this.temp();
        const isVar = x.type === 'Ident' && this.info.ident.get(x) === 'var';
        sets.push(`${t} = ${isVar ? this.varReadBase(x.name) : this.expr(x)}`);
        return { t, shared: isVar && !num(x) && this.typeOf(x) !== 'bool' };
      };
      const sh = (l) => (l.shared ? `rt.share(${l.t})` : l.t);
      if (nd.type === 'Binary' && (nd.operator === '*' || nd.operator === '.*') && num(nd.left) !== num(nd.right)
        && this.typeOf(nd.left) !== 'bool' && this.typeOf(nd.right) !== 'bool') {
        const leftIsScale = num(nd.left);
        const L1 = leaf(nd.left);
        const R1 = leaf(nd.right);
        const sc = leftIsScale ? L1 : R1; const m = leftIsScale ? R1 : L1;
        value = m.t; scale = sc.t;
        g = leftIsScale ? `rt.${nd.operator === '*' ? 'mtimes' : 'times'}(${sh(sc)}, ${sh(m)})` : `rt.${nd.operator === '*' ? 'mtimes' : 'times'}(${sh(m)}, ${sh(sc)})`;
      } else {
        const l = leaf(nd);
        value = l.t;
        g = sh(l);
      }
      args.push(sign, value, scale);
      generic.push({ sign, g });
    }
    let gen = generic[0].g;
    for (let i = 1; i < generic.length; i++) gen = `rt.${generic[i].sign === '+' ? 'plus' : 'minus'}(${gen}, ${generic[i].g})`;
    if (fn) gen = `rt.one(${this.regCall(fn, `[${gen}]`, '1')}, ${str(fn)})`;
    const r = this.temp();
    const signs = args.filter((_, i) => i % 3 === 0).join('');
    const rest = args.filter((_, i) => i % 3 !== 0).join(', ');
    return `(${sets.join(', ')}, (${r} = rt.fuseSum(${str(fn)}, ${str(f.name)}, ${str(signs)}, ${rest})) !== null ? ${r} : ${gen})`;
  }

  assignIndexed(s) {
    const t = s.targets.length === 1 ? s.targets[0] : null;
    const h = t && t.type === 'CallOrIndex' && t.callee.type === 'Ident' && !t.brace ? this.hoists.get(t.callee.name) : null;
    if (!h || !this.fastWriteOk(t, s.value) || (t.args.length !== 1 && t.args.length !== 2) || this.info.endOwners.has(t)) {
      super.assign(s);
      return;
    }
    this.at(s);
    const ts = t.args.map(() => this.temp());
    t.args.forEach((a, i) => this.emit(`${ts[i]} = ${this.expr(a)};`)); // índices antes do valor, como no caminho genérico
    const tv = this.temp();
    this.emit(`${tv} = ${this.expr(s.value)};`);
    const f = this.fastIndex(h, ts);
    this.emit(`if (${f.cond}) {`);
    this.ind++;
    this.emit(`${h.a}[${f.at}] = ${tv};`);
    this.ind--;
    this.emit('} else {');
    this.ind++;
    this.argOverride = new Map(t.args.map((a, i) => [a, ts[i]]));
    try { super.assignTo(t, tv); } finally { this.argOverride = null; }
    this.emit(`${h.r} = 0; ${h.c} = 0; ${h.n} = 0;`); // o genérico pode ter criado outro array: o acesso direto acaba aqui
    this.ind--;
    this.emit('}');
  }


  // Atribuição certa (fase 5): depois de `x = ...` no mesmo bloco (ou dentro de um bloco aninhado que vem depois),
  // x já tem valor; o modo rápido lê `v_x` direto, sem `?? rt.undefinedName`. Atribuições dentro de if/laços não
  // valem depois deles (conservador). Variáveis locais `v_*` nunca voltam a undefined: `clear` só existe no modo
  // com env (envMode), onde isto fica desligado no escopo do script.
  trackDefined() { return this.frame.kind !== 'anon' && !(this.envMode && this.frame.kind === 'script'); }

  varReadBase(name) {
    if (this.trackDefined() && this.defined.has(name)) return this.varRef(name);
    return super.varReadBase(name);
  }

  // ---- tipos (fase 5) ------------------------------------------------------------------------------
  typeOf(n) { return exprType(n, this.info, this.frame.kind === 'anon' ? null : this.scopeTypes); }

  varType(name) {
    if (this.frame.kind === 'anon' || !this.scopeTypes) return 'unknown';
    return this.scopeTypes.get(name) || 'unknown';
  }

  // number e boolean não têm posse a liberar (escrita sem cópia): leitura direta.
  varRead(name) {
    const t = this.varType(name);
    return t === 'num' || t === 'bool' ? this.varReadBase(name) : super.varRead(name);
  }

  expr(n) {
    if (this.fuse && n === this.fuse.value) { const f = this.fuse; this.fuse = null; return this.fusedJs(f); }
    if (n.type === 'Binary' && NATIVE_BINARY[n.operator]
      && this.typeOf(n.left) === 'num' && this.typeOf(n.right) === 'num') {
      return `(${this.expr(n.left)} ${NATIVE_BINARY[n.operator]} ${this.expr(n.right)})`;
    }
    if (n.type === 'Binary' && (n.operator === '^' || n.operator === '.^') && this.typeOf(n.left) === 'num'
      && n.right.type === 'Number' && !n.right.imaginary && n.right.value === 2 && n.left.type === 'Ident') {
      // x^2 de number é x*x: ops.js realPow usa a*a para expoente 2 (e power não dá erro com expoente inteiro).
      const x = this.expr(n.left);
      return `(${x} * ${x})`;
    }
    if (n.type === 'Binary' && (n.operator === '^' || n.operator === '.^')
      && this.typeOf(n.left) === 'num' && this.typeOf(n.right) === 'num') {
      return `rt.power(${this.expr(n.left)}, ${this.expr(n.right)})`; // mpower(number, number) é power
    }
    if (n.type === 'Unary' && n.operator === '-' && this.typeOf(n.operand) === 'num') return `(-${this.expr(n.operand)})`;
    if (n.type === 'CallOrIndex' && n.callee.type === 'Ident' && this.info.call.get(n) === 'index' && !n.brace
      && (n.args.length === 1 || n.args.length === 2) && !this.info.endOwners.has(n)) {
      const h = this.hoists.get(n.callee.name);
      if (h && n.args.every((a) => this.typeOf(a) === 'num')) return this.fastRead(n, h);
    }
    if (n.type === 'CallOrIndex' && this.typeOf(n) === 'num' && n.callee.type === 'Ident' && this.info.call.get(n) === 'builtin') {
      const fn = n.args.length === 1 ? 'callNum1' : 'callNum2'; // NUM_FUNCTIONS: aridade 1 ou 2
      return `rt.${fn}(${str(n.callee.name)}, ${n.args.map((a) => this.expr(a)).join(', ')})`;
    }
    return super.expr(n);
  }

  condJs(n) { return this.typeOf(n) === 'bool' ? `(${this.expr(n)})` : super.condJs(n); }

  /** for k = a:s:b: laço nativo sobre [n, base, inc, last] de rt.forRange (mesmos valores de rt.rangeValues). */
  forStmt(s) {
    if (s.iterable.type !== 'Range') { super.forStmt(s); return; }
    this.at(s);
    const spec = this.temp(), n = this.temp(), i = this.temp(), base = this.temp(), inc = this.temp(), last = this.temp();
    this.emit(`${spec} = rt.forRange(${this.rangeArgs(s.iterable)});`);
    this.emit(`${n} = ${spec}[0]; ${base} = ${spec}[1]; ${inc} = ${spec}[2]; ${last} = ${spec}[3];`);
    const bad = [s.variable.type === 'Ident' ? s.variable.name : s.variable.callee.name];
    const made = this.hoistLoop([s.body], bad); // depois do intervalo: ele pode ler A e tirar a posse
    this.emit(`for (${i} = 0; ${i} < ${n}; ${i} = ${i} + 1) {`);
    this.ind++;
    this.assignTo(s.variable, `(${i} === ${n} - 1 ? ${last} : ${base} + ${i} * ${inc})`);
    if (s.variable.type === 'Ident') this.defined.add(s.variable.name); // o corpo só roda depois da atribuição
    this.block(s.body);
    this.ind--;
    this.emit('}');
    this.unhoist(made);
  }

  whileStmt(s) {
    const made = this.hoistLoop([s.condition, s.body]);
    super.whileStmt(s);
    this.unhoist(made);
  }

  genFunction(fn) {
    const seed = fn.params.filter((p) => !p.ignored).map((p) => p.name);
    this.scopeTypes = inferScope(fn.body, this.info, seed);
    this.declTypes = declaredTypes(fn.body);
    this.hoists = new Map();
    this.defined = new Set(); // parâmetros podem faltar (nargin menor): sempre verificados
    return super.genFunction(fn);
  }

  varRef(name) {
    if (this.envMode) return super.varRef(name);
    if (this.frame.kind === 'script') this.scriptUsed.add(name);
    return `v_${mangle(name)}`;
  }

  lineStmt(line) { return `ln = ${line};`; }
  frameEnterLines() { return []; }
  frameCatchLines(nm, saves = []) {
    return ['  } catch (e) {', `    throw rt.atLine(e, ln, ${nm});`, ...(saves.length ? ['  } finally {', ...saves] : []), '  }', '}'];
  }
  userCall(name, argsJs, nargoutJs) {
    const call = `uf_${mangle(name)}(rt, io, ${nargoutJs}, ${argsJs})`;
    return this.info.async?.functions.has(name) ? `(await ${call})` : call; // função que espera (async.js)
  }
  indexCallJs(baseJs, argsJs, nargoutJs) { return `rt.indexOrCallSync(${baseJs}, [${argsJs}], ${nargoutJs}, io)`; }
  userHandleJs(name) {
    // handle de uma função que espera (async.js): valor de função com callAsync
    if (this.info.async?.functions.has(name)) return `rt.userHandleAsync(rt, ${str(name)}, uf_${mangle(name)}, io)`;
    return `rt.userHandleSync(rt, ${str(name)}, uf_${mangle(name)}, io)`;
  }
  registryHandleJs(name) { return `rt.registryHandleSync(${str(name)}, io)`; }
  anon(n) {
    const saved = this.anonWaits;
    this.anonWaits = !!this.asyncRec?.anons.has(n);
    try { return super.anon(n); } finally { this.anonWaits = saved; }
  }
  anonJs(textJs, nparams, tempsJs, lets, bodyJs) {
    // anônima que espera (async.js): corpo async, com await nas chamadas que esperam
    const fnJs = `${this.anonWaits ? 'async ' : ''}function (args, nargout, io) { ${tempsJs}${lets.join(' ')} return ${bodyJs}; }`;
    return `rt.${this.anonWaits ? 'makeAnonAsync' : 'makeAnonSync'}(${textJs}, ${nparams}, ${fnJs}, io)`;
  }
  callMulti(n, nargoutJs) {
    // chamadas que esperam por um valor de função (async.js): fminsearch/fminbnd/fzero com uma função que espera, ou a chamada da variável
    // função do usuário que recebe uma função que espera num parâmetro que a faz esperar: a versão ufw_ (async.js, variants)
    if (this.asyncRec?.variantCalls.has(n)) {
      const args = n.args.map((a) => this.arg(a)).join(', ');
      return `(await ufw_${mangle(n.callee.name)}(rt, io, ${nargoutJs}, [${args}]))`;
    }
    if (this.asyncRec?.calls.has(n)) {
      const args = n.args.map((a) => this.arg(a)).join(', ');
      if (this.info.call.get(n) === 'builtin') return `(await rt.callStepsAsync(${str(n.callee.name)}, [${args}], ${nargoutJs}, io))`;
      return `(await rt.indexOrCallAwait(${this.varReadBase(n.callee.name)}, [${args}], ${nargoutJs}, io))`;
    }
    return super.callMulti(n, nargoutJs);
  }
  get fnKeyword() { return 'function'; }
  fnHead(fn) { return this.variantOf === fn.name || this.info.async?.functions.has(fn.name) ? 'async function' : 'function'; }
  fnName(fn) { return this.variantOf === fn.name ? `ufw_${mangle(fn.name)}` : super.fnName(fn); }
  /** Chamadas, anônimas e chamadas de versão que esperam do trecho em geração: o do script e das funções, ou o de uma versão ufw_. */
  get asyncRec() { return this.variantRec ?? this.info.async; }
  /** A versão que espera (ufw_) de uma função de async.variants. */
  genVariant(fn) {
    this.variantOf = fn.name;
    this.variantRec = this.info.async.variants.get(fn.name);
    try { return this.genFunction(fn); } finally { this.variantOf = null; this.variantRec = null; }
  }

  stmt(s) {
    if (s.type === 'If' || s.type === 'While' || s.type === 'For' || s.type === 'Switch') {
      const saved = new Set(this.defined);
      this.stmtInner(s);
      this.defined = saved;
      return;
    }
    this.stmtInner(s);
    if (s.type === 'Assign' && s.targets.length === 1 && s.targets[0].type === 'Ident') this.defined.add(s.targets[0].name);
    if (s.type === 'Decl') for (const d of s.declarators) if (d.init) this.defined.add(d.name);
  }

  stmtInner(s) {
    const simple = s.type === 'Assign' || s.type === 'ExprStmt' || s.type === 'Decl';
    if (!this.envMode && simple && this.frame.kind === 'script' && hasEnvCall(s, this.info)) {
      this.emit(SYNC_OUT);
      super.stmt(s);
      this.emit(SYNC_IN);
      return;
    }
    super.stmt(s);
  }

  genMain(ast) {
    const frame = new Frame('script');
    this.frame = frame;
    this.scopeTypes = inferScope(ast.body, this.info, [...this.known]);
    this.declTypes = declaredTypes(ast.body);
    this.defined = new Set();
    this.lines = [];
    this.ind = 2;
    this.block(ast.body);
    const names = this.envMode ? [] : [...new Set([...this.info.scriptVars, ...this.scriptUsed])];
    const ind = '  '.repeat(2);
    const body = this.lines.flatMap((l) => {
      const t = l.trim();
      if (t === SYNC_OUT) return names.map((n) => `${ind}if (v_${mangle(n)} !== undefined) env[${str(n)}] = v_${mangle(n)};`);
      if (t === SYNC_IN) return names.map((n) => `${ind}v_${mangle(n)} = env[${str(n)}];`);
      return [l];
    });
    const out = [this.info.parfors?.size || this.info.async?.main ? 'export async function main(rt, env, io) {' : 'export function main(rt, env, io) {', '  let ln = 0;'];
    if (names.length) {
      out.push(`  let ${names.map((n) => (this.known.has(n) ? `v_${mangle(n)} = env[${str(n)}]` : `v_${mangle(n)}`)).join(', ')};`);
    }
    if (frame.temps.length) out.push(`  let ${frame.temps.join(', ')};`);
    if (this.envMode) {
      out.push('  try {', ...body, '  } catch (e) {', '    throw rt.atLine(e, ln, null);', '  }', '}');
      return out;
    }
    out.push('  try {', ...body, '  } catch (e) {', '    throw rt.atLine(e, ln, null);', '  } finally {');
    for (const n of names) out.push(`    if (v_${mangle(n)} !== undefined) env[${str(n)}] = v_${mangle(n)};`);
    out.push('  }', '}');
    return out;
  }
}

/** Pares de variáveis do script cujos nomes geram o mesmo identificador `v_*` (o fast mode usa locais). */
export function scriptNameCollision(info) {
  const by = new Map();
  for (const name of info.scriptVars) {
    const m = mangle(name);
    if (by.has(m) && by.get(m) !== name) return [by.get(m), name];
    by.set(m, name);
  }
  return null;
}

/** Gera o texto do módulo (modo rápido). `knownVariables`: nomes lidos do `env` ao começar. */
export function generateFast(ast, info, { source = '', knownVariables = [], exportFunctions = [] } = {}) {
  const g = new FastGen(info, source, knownVariables, mentionsEnvFunction(ast));
  const parts = ['//# sourceURL=eevl-script-fast.js'];
  parts.push(...g.genMain(ast));
  for (const fn of info.funcs.values()) parts.push(...g.genFunction(fn));
  // versões que esperam das funções que só esperam quando recebem uma função que espera (async.js, variants)
  for (const name of info.async?.variants?.keys() ?? []) parts.push(...g.genVariant(info.funcs.get(name)));
  // Tabela de funções exportadas ao módulo hospedeiro: `export const __userFunctions = {"nome": uf_nome, ...};` (o validador aceita só esta forma).
  if (exportFunctions.length) parts.push(`export const __userFunctions = {${exportFunctions.map((n) => `${str(n)}: uf_${mangle(n)}`).join(', ')}};`);
  return `${parts.join('\n')}\n`;
}
