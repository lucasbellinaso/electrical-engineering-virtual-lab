// Gerador de JavaScript do modo de depuração ("Run") do EEVL Scripts (fase 3).
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seções 3, 5, 6 e 9.
//
// Entrada: AST (parser.js) + tabelas de resolve.js. Saída: o TEXTO de um módulo ES:
//   //# sourceURL=eevl-script.js
//   export function* main(rt, env, io) { ... }            corpo do script
//   function* uf_<nome>(rt, io, nargout, args) { ... }    uma por função local; devolve um ARRAY de saídas
//
// Regras de segurança do texto emitido (verificadas por validate.js): só aparecem `rt`, `env`, `io`, `main`,
// `args`, `nargout`, `ln`, `e`, `uf_*`, temporários `t<número>`, variáveis `v_*` e palavras do JavaScript;
// propriedades só depois de `rt.`/`io.`; colchetes só como env["nome"], io.decls["nome"], args[n], t<n>[n];
// números são reemitidos a partir do valor e textos via JSON.stringify. Nada do fonte é copiado.
//
// Cada instrução começa com `yield (ln = <linha>);` (ponto de pausa e linha de erro). O corpo de cada
// gerador fica num try/catch que faz `throw rt.atLine(e, ln, <função ou null>)`.

import { mangle, targetRoot } from './resolve.js';
import { ASYNC_FUNCTIONS, STEPPED_FUNCTIONS } from './async.js';
import { lookup } from '../runtime/registry.js';

/** Texto JSON seguro para JavaScript (U+2028/U+2029 escapados). */
export const str = (s) => JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function num(v) {
  if (v === Infinity) return '1e999';
  if (!Number.isFinite(v)) throw new RangeError('literal numérico não finito');
  return String(v);
}

const BINARY = {
  '+': 'plus', '-': 'minus', '.*': 'times', '*': 'mtimes', './': 'rdivide', '/': 'mrdivide',
  '.\\': 'ldivide', '\\': 'mldivide', '.^': 'power', '^': 'mpower',
  '==': 'eq', '~=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge', '&': 'and', '|': 'or',
};

/**
 * Todos os nomes que o gerador pode emitir depois de `rt.`. O validador usa esta lista por padrão, de modo
 * que o código emitido nunca alcança rt.setOutputSink, rt.setLimits, rt.registry etc. Ao emitir um nome
 * novo, acrescente-o aqui (os testes de segurança verificam o corpus inteiro contra esta lista).
 */
export const EMITTED_RT = Object.freeze(new Set([
  ...Object.values(BINARY), 'uminus', 'uplus', 'not', 'ctranspose', 'transpose',
  'COLON', 'argCheck', 'atLine', 'enterFrame', 'leaveFrame', 'callAuto', 'callFunction', 'callStmt', 'callValue', 'checkAssign', 'checkCall',
  'callAsync', 'callSteps', 'checkSwitch', 'colon', 'forRange', 'complexScalar', 'declCheck', 'declare', 'displayLocal', 'empty', 'endValue', 'forValues',
  'nameList', 'braceRef', 'braceStep', 'cellLiteral', 'getField', 'horzcat', 'indexOrCall', 'len', 'makeAnon', 'one', 'outputs', 'rangeValues', 'redeclare', 'registryHandle',
  'peekPath', 'persistFirst', 'persistLoad', 'persistSave', 'setPath', 'share', 'shortCircuit', 'subsasgn', 'subsasgnOwned', 'switchMatch', 'takeOutputs', 'truthy', 'undefinedName', 'userHandle', 'vertcat',
]));

export class Frame {
  constructor(kind, name = null) {
    this.kind = kind; // 'script' | 'function' | 'anon'
    this.name = name;
    this.temps = [];
    this.free = [];
    this.live = [];
    this.declTemps = new Map();
  }
}

/** Funções de gráfico que recebem os nomes dos argumentos (rótulos automáticos de eixos e legenda). */
const LABEL_FNS = new Set(['latexname', 'plot', 'semilogx', 'semilogy', 'loglog', 'stem', 'stairs', 'errorbar', 'plot3', 'scatter3', 'surf', 'mesh']);
/** Gráficos automáticos de sistemas (bode(G1, G2)...): os nomes dos argumentos viram a legenda (figures-auto.js). */
const SYS_LABEL_FNS = new Set(['bode', 'step', 'impulse', 'lsim', 'initial', 'nyquist', 'nichols', 'pzmap']);

export class Gen {
  constructor(info, source) {
    this.info = info;
    this.source = source;
    this.counter = 0;
    this.lines = [];
    this.ind = 1;
    this.frame = null;
    this.ownerTemp = new Map();
    this.nullableOwners = new Set();
    this.implicitDisplay = true; // o modo rápido não exibe nada sem `;`
    this.execLines = new Set(); // linhas com `yield (ln = N)`: onde um breakpoint pode parar (modo de depuração)
  }

  emit(s) { this.lines.push(`${'  '.repeat(this.ind)}${s}`); }

  // ---- temporários -------------------------------------------------------------------------------
  temp() {
    const f = this.frame;
    let t = f.free.pop();
    if (!t) { t = `t${++this.counter}`; f.temps.push(t); }
    f.live.push(t);
    return t;
  }

  permanentTemp() {
    const t = `t${++this.counter}`;
    this.frame.temps.push(t);
    return t;
  }

  mark() { return this.frame.live.length; }

  release(mark) {
    const f = this.frame;
    while (f.live.length > mark) f.free.push(f.live.pop());
  }

  // ---- variáveis -----------------------------------------------------------------------------------
  varRef(name) {
    return this.frame.kind === 'script' ? `env[${str(name)}]` : `v_${mangle(name)}`;
  }

  // Escrita sem cópia (seção 6.3): toda leitura de variável que pode criar outra referência ao valor passa por
  // rt.share, que tira a posse exclusiva (`owner`) da matriz; a base de uma indexação A(i,...) não passa, porque
  // subsref sempre copia. rt.subsasgnOwned só escreve no próprio array quando a posse continua com a variável.
  varRead(name) { return `rt.share(${this.varReadBase(name)})`; }

  varReadBase(name) { return `(${this.varRef(name)} ?? rt.undefinedName(${str(name)}))`; }

  declRef(name) {
    if (this.frame.kind === 'script') return `io.decls[${str(name)}]`;
    return this.frame.declTemps.get(name) || null;
  }

  /** Valor a guardar numa variável: passa pela verificação de declaração quando necessário. */
  checked(name, valueJs, needs) {
    if (!needs) return valueJs;
    const d = this.declRef(name);
    return d ? `rt.declCheck(${d}, ${valueJs})` : valueJs;
  }

  display(name) {
    if (!this.implicitDisplay) return;
    if (this.frame.kind === 'script') this.emit(`io.display(${str(name)}, ${this.varRef(name)});`);
    else this.emit(`rt.displayLocal(io, ${str(name)}, ${this.varRef(name)}${this.declRef(name) ? `, ${this.declRef(name)}` : ''});`);
  }

  // ---- expressões ----------------------------------------------------------------------------------
  /** Chamada do registro: nargout 0 = instrução (callStmt); literal >= 1 = valor; dinâmico (anônima) = callAuto. */
  regCall(name, argsJs, nargoutJs, argNodes) {
    if (lookup(name)?.nameHints && argNodes) { // table, combinations: nomes das variáveis simples
      const hints = argNodes.map(a => a.type === 'Ident' && this.info.ident.get(a) === 'var' ? a.name : null);
      return `rt.callFunction(${str(name)}, ${argsJs}, ${nargoutJs}, ${JSON.stringify(hints)})`;
    }
    // simulate/validate (async.js): a chamada devolve uma promessa; a depuração espera com yield, o rápido com await
    if (ASYNC_FUNCTIONS.has(name)) return `(${this.fnKeyword === 'function' ? 'await' : 'yield'} rt.callAsync(${str(name)}, ${argsJs}, ${nargoutJs}, io))`;
    // fminsearch, fminbnd, fzero: na depuração sempre pelo caminho que espera, para a função objetivo poder rodar uma simulação
    if (this.fnKeyword === 'function*' && STEPPED_FUNCTIONS.has(name)) return `(yield* rt.callSteps(${str(name)}, ${argsJs}, ${nargoutJs}, io))`;
    if (nargoutJs === '0') return `rt.callStmt(${str(name)}, ${argsJs}, io${this.intHints(name, argNodes)}${this.nameHints(name, argNodes)})`;
    if (!/^\d+$/.test(nargoutJs)) return `rt.callAuto(${str(name)}, ${argsJs}, ${nargoutJs}, io)`;
    const e = lookup(name);
    if (e && e.maxOut === 0) return `rt.callValue(${str(name)}, ${argsJs}, ${nargoutJs})`;
    return `rt.callFunction(${str(name)}, ${argsJs}, ${nargoutJs})`;
  }

  /**
   * disp/print com variável como argumento: passa o registro de declaração de cada argumento (ou null), para
   * exibir `int` como inteiro (sem notação científica). Só emite quando algum argumento é variável.
   */
  intHints(name, argNodes) {
    if ((name !== 'disp' && name !== 'print') || !argNodes) return '';
    const refs = argNodes.map((a) => (a.type === 'Ident' && this.info.ident.get(a) === 'var' && this.declRef(a.name)) || 'null');
    return refs.some((r) => r !== 'null') ? `, [${refs.join(', ')}]` : '';
  }

  /**
   * Funções de gráfico (rótulos automáticos): "nome simples" de cada argumento, o identificador quando o argumento é exatamente uma
   * variável (senão null), como 5.º argumento de rt.callStmt (o 4.º, de disp/print, vai null). Nada é emitido para as demais funções.
   */
  nameHints(name, argNodes) {
    if (!(LABEL_FNS.has(name) || SYS_LABEL_FNS.has(name)) || !argNodes) return '';
    const names = argNodes.map((a) => (a.type === 'Ident' && this.info.ident.get(a) === 'var' ? str(a.name) : 'null'));
    return names.some((r) => r !== 'null') ? `, null, [${names.join(', ')}]` : '';
  }

  userCall(name, argsJs, nargoutJs) { return `(yield* uf_${mangle(name)}(rt, io, ${nargoutJs}, ${argsJs}))`; }

  // Pontos de variação do modo rápido (codegen-fast.js sobrescreve): linha, indexação, valores de função.
  lineStmt(line) { this.execLines.add(line); return `yield (ln = ${line});`; }
  // Depuração: quadro da função (pilha de chamadas e variáveis locais) e linha do erro por quadro. O modo rápido não tem.
  frameEnterLines(fn, fi) {
    const seen = new Set();
    const names = [];
    for (const p of fn.params) if (!p.ignored && !seen.has(p.name)) { seen.add(p.name); names.push(p.name); }
    for (const v of fi.vars) if (!seen.has(v)) { seen.add(v); names.push(v); }
    return [`  rt.enterFrame(io, ${str(fn.name)}, [${names.map(str).join(', ')}], () => [${names.map((n) => `v_${mangle(n)}`).join(', ')}]);`];
  }
  frameCatchLines(nm, saves = []) {
    return ['  } catch (e) {', `    throw rt.atLine(e, ln, ${nm}, io);`, '  } finally {', '    rt.leaveFrame(io);', ...saves, '  }', '}'];
  }
  indexCallJs(baseJs, argsJs, nargoutJs) { return `(yield* rt.indexOrCall(${baseJs}, [${argsJs}], ${nargoutJs}, io))`; }
  userHandleJs(name) { return `rt.userHandle(rt, ${str(name)}, uf_${mangle(name)}, io)`; }
  registryHandleJs(name) { return `rt.registryHandle(${str(name)}, io)`; }
  anonJs(textJs, nparams, tempsJs, lets, bodyJs) {
    const fnJs = `function* (args, nargout, io) { ${tempsJs}${lets.join(' ')} return ${bodyJs}; }`;
    return `rt.makeAnon(${textJs}, ${nparams}, ${fnJs}, io)`;
  }
  get fnKeyword() { return 'function*'; }
  /** Início da declaração de uma função do usuário (o modo rápido acrescenta `async` às que esperam). */
  fnHead() { return this.fnKeyword; }
  /** Nome da função gerada (o modo rápido dá ufw_ à versão que espera). */
  fnName(fn) { return `uf_${mangle(fn.name)}`; }

  arg(a) { return a.type === 'Colon' ? 'rt.COLON' : this.expr(a); }

  expr(n) {
    switch (n.type) {
      case 'Number': return n.imaginary ? `rt.complexScalar(0, ${num(n.value)})` : num(n.value);
      case 'String': return str(n.value);
      case 'Colon': return 'rt.COLON';
      case 'Paren': return `(${this.expr(n.expression)})`;
      case 'Ident': return this.identValue(n);
      case 'End': {
        const b = this.info.end.get(n);
        const t = this.ownerTemp.get(b.owner);
        const base = this.nullableOwners.has(b.owner) ? `(${t} === undefined ? rt.empty() : ${t})` : t;
        return `rt.endValue(${base}, ${b.k}, ${b.n})`;
      }
      case 'Range':
        return n.step
          ? `rt.colon(${this.expr(n.start)}, ${this.expr(n.step)}, ${this.expr(n.stop)})`
          : `rt.colon(${this.expr(n.start)}, ${this.expr(n.stop)})`;
      case 'Binary': {
        if (n.operator === '&&') return `(rt.shortCircuit(${this.expr(n.left)}, "&&") && rt.shortCircuit(${this.expr(n.right)}, "&&"))`;
        if (n.operator === '||') return `(rt.shortCircuit(${this.expr(n.left)}, "||") || rt.shortCircuit(${this.expr(n.right)}, "||"))`;
        return `rt.${BINARY[n.operator]}(${this.expr(n.left)}, ${this.expr(n.right)})`;
      }
      case 'Unary': {
        const fn = n.operator === '-' ? 'uminus' : n.operator === '+' ? 'uplus' : 'not';
        return `rt.${fn}(${this.expr(n.operand)})`;
      }
      case 'Postfix': return `rt.${n.operator === "'" ? 'ctranspose' : 'transpose'}(${this.expr(n.operand)})`;
      case 'Cell': return `rt.cellLiteral([${n.rows.map((r) => `[${r.map((e) => this.expr(e)).join(', ')}]`).join(', ')}])`;
      case 'Matrix': {
        if (n.variableNames) return `rt.nameList([${n.rows[0].map((a) => this.expr(a)).join(', ')}])`;
        const rows = n.rows.filter((r) => r.length > 0).map((r) => `rt.horzcat(${r.map((e) => this.expr(e)).join(', ')})`);
        if (rows.length === 0) return 'rt.empty()';
        return rows.length === 1 ? rows[0] : `rt.vertcat(${rows.join(', ')})`;
      }
      case 'Field': return `rt.getField(${this.expr(n.object)}, ${str(n.name)})`;
      case 'FuncHandle': {
        const k = this.info.handle.get(n);
        if (k === 'func') return this.userHandleJs(n.name);
        if (k === 'builtin') return this.registryHandleJs(n.name);
        return `rt.undefinedName(${str(n.name)})`;
      }
      case 'AnonFn': return this.anon(n);
      case 'CallOrIndex': return `rt.one(${this.callMulti(n, '1')}, ${str(n.callee.type === 'Ident' ? n.callee.name : '?')})`;
      default: throw new Error(`nó de expressão não suportado: ${n.type}`);
    }
  }

  identValue(n) {
    const k = this.info.ident.get(n);
    switch (k) {
      case 'var': return this.varRead(n.name);
      case 'nargin': return 'rt.len(args)';
      case 'nargout': return 'nargout';
      case 'func': return `rt.one(${this.userCall(n.name, '[]', '1')}, ${str(n.name)})`;
      case 'builtin': return `rt.one(${this.regCall(n.name, '[]', '1')}, ${str(n.name)})`;
      default: return `rt.undefinedName(${str(n.name)})`;
    }
  }

  /** JS de uma expressão que vale um ARRAY de saídas (chamadas); outras expressões viram [valor]. */
  multi(n, nargoutJs) {
    if (n.type === 'CallOrIndex') return this.callMulti(n, nargoutJs);
    if (n.type === 'Ident') {
      const k = this.info.ident.get(n);
      if (k === 'func') return this.userCall(n.name, '[]', nargoutJs);
      if (k === 'builtin') return this.regCall(n.name, '[]', nargoutJs);
    }
    return `[${this.expr(n)}]`;
  }

  callMulti(n, nargoutJs) {
    const kind = this.info.call.get(n);
    if (kind === 'undefined') return n.command ? `rt.undefinedName(${str(n.callee.name)}, ${str(n.text)}, ${n.ambiguous ? 'true' : 'false'})` : `rt.undefinedName(${str(n.callee.name)})`;
    if (kind === 'index') {
      // Base sem rt.share só com índices (A() sem índice devolve o próprio A).
      const base = n.callee.type === 'Ident'
        ? (n.args.length ? this.varReadBase(n.callee.name) : this.varRead(n.callee.name))
        : this.expr(n.callee);
      if (n.brace) {   // c{i}: o conteúdo de uma posição (runtime/cell.js); nunca uma chamada
        const args = n.args.map((a) => this.arg(a)).join(', ');
        if (!this.info.endOwners.has(n)) return `[rt.braceRef(${base}, [${args}])]`;
        const t = this.temp();
        this.ownerTemp.set(n, t);
        return `(${t} = ${base}, [rt.braceRef(${t}, [${n.args.map((a) => this.arg(a)).join(', ')}])])`;
      }
      if (this.info.endOwners.has(n)) {
        const t = this.temp();
        this.ownerTemp.set(n, t);
        const args = n.args.map((a) => this.arg(a)).join(', ');
        return `(${t} = ${base}, ${this.indexCallJs(t, args, nargoutJs)})`;
      }
      const args = n.args.map((a) => this.arg(a)).join(', ');
      return this.indexCallJs(base, args, nargoutJs);
    }
    const args = n.args.map((a) => this.arg(a)).join(', ');
    if (kind === 'func') return this.userCall(n.callee.name, `[${args}]`, nargoutJs);
    return this.regCall(n.callee.name, `[${args}]`, nargoutJs, n.args);
  }

  anon(n) {
    const { captures } = this.info.anon.get(n);
    const capVals = captures.map((c) => this.varRead(c)); // lidos no escopo que cria a função (por valor)
    const parent = this.frame;
    const frame = new Frame('anon');
    this.frame = frame;
    const bodyJs = this.multi(n.body, 'nargout');
    this.frame = parent;
    const seen = new Set();
    const lets = [];
    n.params.forEach((p, i) => {
      if (p.ignored || seen.has(p.name)) return;
      seen.add(p.name);
      lets.push(`let v_${mangle(p.name)} = args[${i}];`);
    });
    const tempsJs = frame.temps.length ? `let ${frame.temps.join(', ')}; ` : '';
    const text = str(this.source.slice(n.loc.start, n.loc.end));
    const make = this.anonJs(text, n.params.length, tempsJs, lets, bodyJs);
    if (captures.length === 0) return make;
    return `((${captures.map((c) => `v_${mangle(c)}`).join(', ')}) => ${make})(${capVals.join(', ')})`;
  }

  // ---- instruções ----------------------------------------------------------------------------------
  /** Condição de if/elseif/while como boolean do JS (o modo rápido pula rt.truthy quando já é boolean). */
  condJs(n) { return `rt.truthy(${this.expr(n)})`; }

  at(s) { this.emit(this.lineStmt(s.loc.line)); }

  block(body) {
    for (const s of body) this.stmt(s);
  }

  stmt(s) {
    if (s.type === 'Section') return;
    const m = this.mark();
    switch (s.type) {
      case 'Assign': this.assign(s); break;
      case 'ExprStmt': this.exprStmt(s); break;
      case 'Decl': this.decl(s); break;
      case 'If': this.ifStmt(s); break;
      case 'While': this.whileStmt(s); break;
      case 'For': this.forStmt(s); break;
      case 'Parfor': this.parforStmt(s); break;
      case 'Switch': this.switchStmt(s); break;
      case 'Break': this.at(s); this.emit(s.externalScriptExit?`break sl_${s.externalScriptExit};`:'break;'); break;
      case 'Continue': this.at(s); this.emit('continue;'); break;
      case 'Return': this.at(s); this.emit(this.frame.kind === 'script' ? 'return;' : `return ${this.outputsJs()};`); break;
      default: throw new Error(`instrução não suportada: ${s.type}`);
    }
    this.release(m);
  }

  assignTo(t, valueJs) {
    if (t.type === 'Ident') {
      this.emit(`${this.varRef(t.name)} = ${this.checked(t.name, valueJs, this.info.checked.has(t))};`);
      return;
    }
    if (t.type === 'Field' || t.brace || t.callee.type !== 'Ident') { this.pathAssign(t, valueJs); return; }
    const name = t.callee.name;
    let base = this.varRef(name);
    if (this.info.endOwners.has(t)) {
      const tmp = this.temp();
      this.ownerTemp.set(t, tmp);
      this.nullableOwners.add(t);
      this.emit(`${tmp} = ${base};`);
      base = tmp;
    }
    const args = t.args.map((a) => this.arg(a)).join(', ');
    const chk = this.info.checked.has(t) && this.declRef(name);
    // Com declaração a verificar, sempre copia: um erro de declCheck não pode deixar a variável alterada.
    const set = chk ? `rt.subsasgn(${base}, [${args}], ${valueJs})` : `rt.subsasgnOwned(${base}, [${args}], ${valueJs}, ${str(name)})`;
    this.emit(`${this.varRef(name)} = ${this.checked(name, set, this.info.checked.has(t))};`);
  }

  /**
   * Alvo com campo (estruturas): `v_r = rt.setPath(v_r, [passos], valor)`, com um passo por campo (texto) e por parêntese (array de
   * índices num temporário, avaliado da esquerda para a direita antes do valor). Um parêntese com `end` lê antes, por rt.peekPath, o
   * valor que ele indexa (undefined vira []), como x(end+1) = v faz com a variável.
   */
  pathAssign(t, valueJs) {
    const chain = [];
    for (let c = t; c.type === 'Field' || c.type === 'CallOrIndex'; c = c.type === 'Field' ? c.object : c.callee) chain.unshift(c);
    const name = targetRoot(t);
    const ref = this.varRef(name);
    const steps = [];
    for (const n of chain) {
      if (n.type === 'Field') { steps.push(str(n.name)); continue; }
      if (this.info.endOwners.has(n)) {
        const e = this.temp();
        this.ownerTemp.set(n, e);
        this.nullableOwners.add(n);
        this.emit(`${e} = rt.peekPath(${ref}, [${steps.join(', ')}]);`);
      }
      const ix = this.temp();
      this.emit(`${ix} = [${n.args.map((a) => this.arg(a)).join(', ')}];`);
      steps.push(n.brace ? `rt.braceStep(${ix})` : ix);   // c{i} = v: um passo de conteúdo de célula
    }
    this.emit(`${ref} = ${this.checked(name, `rt.setPath(${ref}, [${steps.join(', ')}], ${valueJs})`, this.info.checked.has(t))};`);
  }

  assign(s) {
    this.at(s);
    const { targets } = s;
    if (targets.length === 1) {
      const t = targets[0];
      if (t.type === 'Ignore') this.emit(`${this.expr(s.value)};`);
      else this.assignTo(t, this.expr(s.value));
    } else {
      let need = 0;
      targets.forEach((t, i) => { if (t.type !== 'Ignore') need = i + 1; });
      const tmp = this.temp();
      this.emit(`${tmp} = rt.takeOutputs(${this.multi(s.value, String(targets.length))}, ${need});`);
      targets.forEach((t, i) => { if (t.type !== 'Ignore') this.assignTo(t, `${tmp}[${i}]`); });
    }
    if (!s.display) return;
    const shown = new Set();
    for (const t of targets) {
      if (t.type === 'Ignore') continue;
      const name = targetRoot(t);
      if (shown.has(name)) continue;
      shown.add(name);
      this.display(name);
    }
  }

  exprStmt(s) {
    this.at(s);
    const e = s.expression;
    const kind = e.type === 'Ident' ? this.info.ident.get(e) : null;
    if (kind === 'var') {
      // Variável sozinha: exibe com o próprio nome (como o MATLAB); `ans` não muda.
      if (s.display && this.implicitDisplay) {
        if (this.frame.kind === 'script') this.emit(`io.display(${str(e.name)}, ${this.varRead(e.name)});`);
        else this.emit(`rt.displayLocal(io, ${str(e.name)}, ${this.varRead(e.name)});`);
      } else this.emit(`${this.varRead(e.name)};`);
      return;
    }
    const ans = this.varRef('ans');
    const isCall = e.type === 'CallOrIndex' || kind === 'func' || kind === 'builtin';
    if (isCall) {
      const t = this.temp();
      this.emit(`${t} = ${this.multi(e, '0')};`);
      this.emit(`if (rt.len(${t})) {`);
      this.ind++;
      this.emit(`${ans} = ${t}[0];`);
      if (s.display) this.display('ans');
      this.ind--;
      this.emit('}');
    } else {
      this.emit(`${ans} = ${this.expr(e)};`);
      if (s.display) this.display('ans');
    }
    // print/disp no escopo do script: argumentos que são variáveis também são publicados (seção 9, item 3).
    if (this.frame.kind === 'script' && e.type === 'CallOrIndex' && e.callee.type === 'Ident'
      && this.info.call.get(e) === 'builtin' && (e.callee.name === 'disp' || e.callee.name === 'print')) {
      const done = new Set();
      for (const a of e.args) {
        if (a.type === 'Ident' && this.info.ident.get(a) === 'var' && !done.has(a.name)) {
          done.add(a.name);
          this.emit(`io.publish(${str(a.name)}, ${this.varRef(a.name)});`);
        }
      }
    }
  }

  persistDecl(s) {
    this.at(s);
    const fnName = str(this.frame.name);
    for (const d of s.declarators) {
      const v = this.varRef(d.name);
      const key = `io, ${fnName}, ${str(d.name)}`;
      const load = `rt.share(rt.persistLoad(${key}))`;
      // Inicializador só na primeira vez (persistFirst); depois o valor guardado. `if (v === undefined)`: num laço, a declaração repetida não relê.
      this.emit(`if (${v} === undefined) { ${v} = ${d.init ? `rt.persistFirst(${key}) ? ${this.expr(d.init)} : ${load}` : load}; }`);
    }
  }

  decl(s) {
    if (s.persistent) { this.persistDecl(s); return; }
    this.at(s);
    const inits = [];
    for (const d of s.declarators) {
      let dec;
      if (this.frame.kind === 'script') dec = `io.decls[${str(d.name)}]`;
      else {
        dec = this.frame.declTemps.get(d.name);
        if (!dec) { dec = this.permanentTemp(); this.frame.declTemps.set(d.name, dec); }
      }
      const opts = s.varsize ? ', {"varsize": true}' : '';
      this.emit(`${dec} = ${dec} ? rt.redeclare(${dec}, ${str(s.typeName)}) : rt.declare(${str(d.name)}, ${str(s.typeName)}${opts});`);
      if (d.init) {
        this.emit(`${this.varRef(d.name)} = rt.checkAssign(${dec}, ${this.expr(d.init)});`);
        inits.push(d.name);
      }
    }
    if (s.display) for (const n of inits) this.display(n);
  }

  /** Cadeia if/elseif/else (ou switch/case): `items` = [{line, cond}], o primeiro já com seu `yield`. */
  chain(items, elseBody, firstYieldDone) {
    let opened = 0;
    items.forEach((it, i) => {
      if (i > 0) {
        this.emit('} else {');
        this.ind++;
        opened++;
      }
      if (i > 0 || !firstYieldDone) this.emit(this.lineStmt(it.line));
      this.emit(`if (${it.cond()}) {`);
      this.ind++;
      this.block(it.body);
      this.ind--;
    });
    if (elseBody) {
      if (items.length) { this.emit('} else {'); this.ind++; }
      this.block(elseBody);
      if (items.length) this.ind--;
    }
    if (items.length) this.emit('}');
    for (let i = 0; i < opened; i++) { this.ind--; this.emit('}'); }
  }

  ifStmt(s) {
    this.at(s);
    const items = [{ line: s.loc.line, cond: () => this.condJs(s.condition), body: s.body }];
    for (const ei of s.elseifs) items.push({ line: ei.loc.line, cond: () => this.condJs(ei.condition), body: ei.body });
    this.chain(items, s.elseBody || null, true);
  }

  whileStmt(s) {
    if(s.externalScriptLabel){
      this.emit(`sl_${s.externalScriptLabel}: while (true) {`);
      this.ind++;this.block(s.body);this.ind--;this.emit('}');return;
    }
    this.emit('while (true) {');
    this.ind++;
    this.at(s);
    this.emit(`if (!${this.condJs(s.condition)}) break;`);
    this.block(s.body);
    this.ind--;
    this.emit('}');
  }

  /** Argumentos JS de a:b ou a:s:b (para rt.colon e rt.forRange). */
  rangeArgs(n) {
    return n.step ? `${this.expr(n.start)}, ${this.expr(n.step)}, ${this.expr(n.stop)}` : `${this.expr(n.start)}, ${this.expr(n.stop)}`;
  }

  forStmt(s) {
    this.at(s);
    const t = `t${++this.counter}`;
    const it = s.iterable.type === 'Range'
      ? `rt.rangeValues(rt.forRange(${this.rangeArgs(s.iterable)}))` // intervalo: sem alocar o vetor
      : `rt.forValues(${this.expr(s.iterable)})`;
    this.emit(`for (const ${t} of ${it}) {`);
    this.ind++;
    this.assignTo(s.variable, t);
    this.block(s.body);
    this.ind--;
    this.emit('}');
  }

  parforStmt(s) {
    this.at(s);
    const { targets, ...plan } = this.info.parfors.get(s);
    const bounds = [this.expr(s.iterable.start), s.iterable.step ? this.expr(s.iterable.step) : '1', this.expr(s.iterable.stop)];
    const temporary = this.temp();
    const suspension = this.fnKeyword === 'function' ? 'await' : 'yield';
    this.emit(`${temporary} = ${suspension} io.parfor(${str(JSON.stringify(plan))}, [${bounds.join(', ')}], [${plan.inputs.map(n => this.varRef(n)).join(', ')}], [${plan.outputs.map(n => this.varRef(n)).join(', ')}]${s.workers ? ', ' + this.expr(s.workers) : ''});`);
    const checked = plan.outputs.map((name, i) => {
      const value = this.temp();
      this.emit(`${value} = ${this.checked(name, `${temporary}[${i}]`, this.info.checked.has(targets[i]))};`);
      return value;
    });
    plan.outputs.forEach((name, i) => this.emit(`${this.varRef(name)} = ${checked[i]};`));
  }

  switchStmt(s) {
    this.at(s);
    const t = this.temp();
    this.emit(`${t} = rt.checkSwitch(${this.expr(s.subject)});`);
    const items = s.cases.map((c) => ({
      line: c.loc.line,
      cond: () => `rt.switchMatch(${t}, [${c.values.map((v) => this.expr(v)).join(', ')}])`,
      body: c.body,
    }));
    this.chain(items, s.otherwise ? s.otherwise.body : null, false);
  }

  // ---- funções e programa ----------------------------------------------------------------------------
  outputsJs() {
    const fn = this.frame.fn;
    const vals = fn.outputs.map((o) => `v_${mangle(o.name)}`).join(', ');
    const names = fn.outputs.map((o) => str(o.name)).join(', ');
    return `rt.outputs(${str(fn.name)}, nargout, [${vals}], [${names}])`;
  }

  genFunction(fn) {
    const fi = this.info.funcInfo.get(fn);
    const frame = new Frame('function', fn.name);
    frame.fn = fn;
    this.frame = frame;
    const savedLines = this.lines;
    const savedInd = this.ind;

    // Prólogo (fora do try: erros de argumento valem para a linha da chamada).
    this.lines = [];
    this.ind = 1;
    this.checkArguments(fn);
    const pre = this.lines;

    this.lines = [];
    this.ind = 2;
    this.block(fn.body);
    this.emit(this.lineStmt(fn.loc.endLine)); // depuração: pausa no `end` da função antes de devolver o controle ao chamador
    this.emit(`return ${this.outputsJs()};`);
    const body = this.lines;

    const out = [];
    const nm = str(fn.name);
    out.push(`${this.fnHead(fn)} ${this.fnName(fn)}(rt, io, nargout, args) {`);
    out.push(`  rt.checkCall(${nm}, args, nargout, ${fn.params.length}, ${fn.outputs.length});`);
    out.push(`  let ln = ${fn.loc.line};`);
    const paramNames = new Set();
    const paramInits = [];
    fn.params.forEach((p, i) => {
      if (p.ignored || paramNames.has(p.name)) return;
      paramNames.add(p.name);
      paramInits.push(`v_${mangle(p.name)} = args[${i}]`);
    });
    if (paramInits.length) out.push(`  let ${paramInits.join(', ')};`);
    const others = fi.vars.filter((v) => !paramNames.has(v)).map((v) => `v_${mangle(v)}`);
    if (others.length) out.push(`  let ${others.join(', ')};`);
    if (frame.temps.length) out.push(`  let ${frame.temps.join(', ')};`);
    out.push(...pre);
    out.push(...this.frameEnterLines(fn, fi));
    out.push('  try {', ...body, ...this.frameCatchLines(nm, (fi.persist || []).map((n) => `    rt.persistSave(io, ${nm}, ${str(n)}, v_${mangle(n)});`)));

    this.lines = savedLines;
    this.ind = savedInd;
    return out;
  }

  checkArguments(fn) {
    const nm = str(fn.name);
    for (const blk of fn.argumentBlocks) {
      for (const a of blk.entries) {
        const idx = fn.params.findIndex((p) => !p.ignored && p.name === a.name);
        const v = `v_${mangle(a.name)}`;
        const dims = a.dims ? `[${a.dims.map((d) => (d.type === 'Colon' ? 'null' : num(d.value))).join(', ')}]` : 'null';
        const cls = a.className ? str(a.className) : 'null';
        const vals = a.validators && a.validators.length ? `[${a.validators.map((x) => str(x.name)).join(', ')}]` : 'null';
        const needCheck = !!(a.dims || a.className || (a.validators && a.validators.length));
        const chk = (valueJs) => (needCheck ? `rt.argCheck(${nm}, ${str(a.name)}, ${valueJs}, ${dims}, ${cls}, ${vals})` : valueJs);
        if (a.defaultValue) {
          this.emit(`if (rt.len(args) > ${idx}) { ${v} = ${chk(`args[${idx}]`)}; } else { ${v} = ${chk(this.expr(a.defaultValue))}; }`);
        } else if (needCheck) {
          this.emit(`if (rt.len(args) > ${idx}) { ${v} = ${chk(`args[${idx}]`)}; }`);
        }
      }
    }
  }

  genMain(ast) {
    const frame = new Frame('script');
    this.frame = frame;
    this.lines = [];
    this.ind = 2;
    this.block(ast.body);
    const body = this.lines;
    const out = ['export function* main(rt, env, io) {', '  let ln = 0;'];
    if (frame.temps.length) out.push(`  let ${frame.temps.join(', ')};`);
    out.push('  try {', ...body, '  } catch (e) {', '    throw rt.atLine(e, ln, null, io);', '  }', '}');
    return out;
  }
}

/**
 * Gera o texto do módulo (modo de depuração). `execLines` (opcional): Set que recebe as linhas executáveis
 * (as que têm `yield (ln = N)`), usadas para ajustar breakpoints.
 */
export function generateDebug(ast, info, { source = '', execLines = null } = {}) {
  const g = new Gen(info, source);
  if (execLines) g.execLines = execLines;
  const parts = ['//# sourceURL=eevl-script.js'];
  parts.push(...g.genMain(ast));
  for (const fn of info.funcs.values()) parts.push(...g.genFunction(fn));
  return `${parts.join('\n')}\n`;
}
