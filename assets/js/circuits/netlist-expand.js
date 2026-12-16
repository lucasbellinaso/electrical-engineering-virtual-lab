// Netlist preprocessor: `.include` / `.lib`, `.param` with expressions, `.global`, `.subckt` / `.ends` (parameters, nesting) and `X` instances,
// all expanded into plain cards BEFORE the netlist is parsed, so the solvers and the editor see only the cards they already understand.
// Pure text work, no DOM, no file system and no network: library files come from the caller as {name: text} (`files`), looked up by base name.
//
// Renaming of an instance `X1` of a subcircuit: every body card becomes `<card>_X1`, internal nodes become `X1_<node>` (ports map to the
// actual nodes; `0` and `.global` nodes are never renamed), F/H control sources and K inductor names follow, nested instances flatten
// recursively (`X7` inside `X1` is `X7_X1`). `.model` cards inside a subcircuit are hoisted once (the same name with another text is a conflict).
//
// Expressions (`{expr}`, `'expr'`, `.param name=expr`, `name=expr` on `.subckt` / `X`): numbers with SPICE suffixes, + - * / ^ **, unary -,
// parentheses, parameters, constants `pi`, and the functions abs sqrt exp ln log log10 sin cos tan asin acos atan atan2 sinh cosh tanh
// min max pow floor ceil int sgn. `log` is base 10 (as in ngspice), `ln` natural. A small recursive-descent evaluator: nothing is eval'ed.
//
// What is NOT done (reported, never guessed): full LTspice B expressions, full `.func`, `.if`, `.control`, ternary expressions, subcircuit parameters
// without a default, `.lib` sections that are not found, includes that nest more than EXPAND_LIMITS.maxIncludeDepth levels.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {parseBehavioralExpression,renameVoltageNodes,MAX_BEHAVIORAL_EXPRESSION_LENGTH} from './behavioral-expression.js';
import {isLaplaceCard,splitLaplaceCard,parseLaplaceTransform} from './laplace-source.js';
import {formatSig} from '../util.js?v=1.1.183';

export const EXPAND_LIMITS = Object.freeze({maxIncludeDepth: 8, maxSubcktDepth: 16, maxCards: 4000, maxExpression: 512, maxFunctionDepth: 16, maxFunctionBody: 4096, maxFunctionText: MAX_BEHAVIORAL_EXPRESSION_LENGTH});
const lc = (s) => s.toLowerCase();
const NODE_COUNT = {R: 2, C: 2, L: 2, V: 2, I: 2, D: 2, E: 4, G: 4, F: 2, H: 2, M: 4, Q: 3, S: 4};

/* ------------------------------------------------------------------ tokens */

/** Split a card into words; quoted strings and `{...}` stay in one piece, and `name = value` becomes `name=value`. */
export function splitTokens(text) {
  const out = [];
  let cur = '', depth = 0, quote = '';
  const push = () => { if (cur) { out.push(cur); cur = ''; } };
  for (const ch of text.trim()) {
    if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
    if ((ch === "'" || ch === '"') && depth === 0) { quote = ch; cur += ch; continue; }
    if (ch === '{') { depth++; cur += ch; continue; }
    if (ch === '}') { depth = Math.max(0, depth - 1); cur += ch; continue; }
    if (depth > 0) { cur += ch; continue; }
    if (/\s/.test(ch)) { push(); continue; }
    if (ch === '=') { push(); out.push('='); continue; }
    cur += ch;
  }
  push();
  const joined = [];   // "a = b" -> "a=b" ; "a =" "b" likewise
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '=' && joined.length && i + 1 < out.length) { joined[joined.length - 1] += '=' + out[++i]; }
    else if (out[i] === '=' && joined.length) joined[joined.length - 1] += '=';
    else joined.push(out[i]);
  }
  return joined;
}
const unquote = (s) => s.replace(/^["']|["']$/g, '');
const baseName = (p) => lc(unquote(p).split(/[\\/]/).pop());

/* ------------------------------------------------------------- expressions */

const FUNCS = {
  abs: [1, Math.abs], sqrt: [1, Math.sqrt], exp: [1, Math.exp], ln: [1, Math.log], log: [1, Math.log10], log10: [1, Math.log10],
  sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan], asin: [1, Math.asin], acos: [1, Math.acos], atan: [1, Math.atan],
  atan2: [2, Math.atan2], sinh: [1, Math.sinh], cosh: [1, Math.cosh], tanh: [1, Math.tanh], min: [2, Math.min], max: [2, Math.max],
  pow: [2, Math.pow], pwr: [2, (x, y) => Math.pow(Math.abs(x), y)], floor: [1, Math.floor], ceil: [1, Math.ceil], int: [1, Math.trunc], sgn: [1, Math.sign]
};
const NUM = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z]*/i;
/** Value of an expression; `scope` maps lower-case parameter names to numbers. Throws Error with a readable message. */
export function evaluateExpression(source, scope) {
  const s = String(source).trim();
  if (s.length > EXPAND_LIMITS.maxExpression) throw new Error('Expression is too long.');
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const err = (m) => { throw new Error(`${m} in "${s}"`); };
  function primary() {
    ws();
    if (s[i] === '(') { i++; const v = sum(); ws(); if (s[i] !== ')') err('Missing )'); i++; return v; }
    const rest = s.slice(i), n = NUM.exec(rest);
    if (n) {
      let v;
      try { v = parseNumber(n[0]); } catch { err(`Invalid number "${n[0]}"`); }
      i += n[0].length; return v;
    }
    const id = /^[A-Za-z_][\w.$]*/.exec(rest);
    if (!id) err(i >= s.length ? 'Unexpected end' : `Unexpected "${s[i]}"`);
    i += id[0].length;
    const name = lc(id[0]);
    ws();
    if (s[i] === '(') {   // function call
      const f = FUNCS[name];
      if (!f) err(`Unknown function "${id[0]}"`);
      i++; const args = [];
      ws();
      if (s[i] !== ')') for (;;) { args.push(sum()); ws(); if (s[i] === ',') { i++; continue; } break; }
      if (s[i] !== ')') err('Missing )');
      i++;
      if (args.length !== f[0]) err(`${id[0]} takes ${f[0]} argument(s)`);
      return f[1](...args);
    }
    if (name === 'pi') return Math.PI;
    if (scope.has(name)) return scope.get(name);
    return err(`Unknown parameter "${id[0]}"`);
  }
  function unary() {
    ws();
    if (s[i] === '-') { i++; return -unary(); }
    if (s[i] === '+') { i++; return unary(); }
    return power();
  }
  function power() {
    const base = primary();
    ws();
    if (s[i] === '^' || (s[i] === '*' && s[i + 1] === '*')) { i += s[i] === '^' ? 1 : 2; return Math.pow(base, unary()); }   // right associative
    return base;
  }
  function product() {
    let v = unary();
    for (;;) {
      ws();
      if (s[i] === '*' && s[i + 1] !== '*') { i++; v *= unary(); }
      else if (s[i] === '/') { i++; const d = unary(); if (d === 0) err('Division by zero'); v /= d; }
      else return v;
    }
  }
  function sum() {
    let v = product();
    for (;;) {
      ws();
      if (s[i] === '+') { i++; v += product(); }
      else if (s[i] === '-') { i++; v -= product(); }
      else return v;
    }
  }
  const v = sum();
  ws();
  if (i < s.length) err(`Unexpected "${s[i]}"`);
  if (!Number.isFinite(v)) err('The result is not a finite number');
  return v;
}
const stripBraces = (t) => { const m = /^\{([\s\S]*)\}$/.exec(t) ?? /^'([\s\S]*)'$/.exec(t); return m ? m[1] : t; };
const fmtNum = (v) => formatSig(v, 15);

/* ------------------------------------------------------------------ lexing */

/** Lines of an included file -> cards (every line is content: an included file has no title line). `.end` stops the file. */
function lexFile(text, line) {
  const cards = [];
  let last = null;
  for (const raw of translateMicroSign(text.replace(/\r\n?/g, '\n'), true).split('\n')) {
    const t = raw.trim();
    if (!t || t[0] === '*' || t[0] === ';') continue;
    const body = raw.slice(0, endOfLineCommentStart(raw)).trim();
    if (!body) continue;
    if (body[0] === '+') { if (last) last.text += ' ' + body.slice(1).trim(); continue; }
    if (/^\.end$/i.test(body)) break;
    last = {line, column: 1, text: body, raw: body};
    cards.push(last);
  }
  return cards;
}

/* ---------------------------------------------------------------- includes */

function resolveIncludes(cards, files, D, depth = 0, chain = []) {
  const out = [];
  const load = (c, nameRaw) => {
    if (depth >= EXPAND_LIMITS.maxIncludeDepth) { D(c.line, 'error', 'include-depth', 'Includes are nested too deeply.', c.column); return null; }
    const key = baseName(nameRaw);
    if (chain.includes(key)) { D(c.line, 'error', 'include-cycle', `"${unquote(nameRaw)}" includes itself.`, c.column); return null; }
    if (!files || !Object.keys(files).length) { D(c.line, 'error', 'include-unavailable', `"${unquote(nameRaw)}": no library files were provided to this netlist.`, c.column); return null; }
    const entry = Object.entries(files).find(([k]) => baseName(k) === key);
    if (!entry) { D(c.line, 'error', 'include-not-found', `Library file "${unquote(nameRaw)}" not found (provided: ${Object.keys(files).join(', ')}).`, c.column); return null; }
    return {key, cards: lexFile(String(entry[1]), c.line)};
  };
  const skipSections = (list) => {   // a plain include ignores the `.lib <section> ... .endl` blocks (they are chosen with `.lib <file> <section>`)
    const r = [];
    let open = 0;
    for (const c of list) {
      const w = splitTokens(c.text), h = lc(w[0]);
      if (h === '.lib' && w.length === 2) { open++; continue; }
      if (h === '.endl') { open = Math.max(0, open - 1); continue; }
      if (!open) r.push(c);
    }
    return r;
  };
  for (const c of cards) {
    const w = splitTokens(c.text), head = lc(w[0]);
    if (head === '.include' || head === '.inc') {
      if (w.length !== 2) { D(c.line, 'error', 'include-syntax', 'Expected .include <file>.', c.column); continue; }
      const f = load(c, w[1]);
      if (f) out.push(...resolveIncludes(skipSections(f.cards), files, D, depth + 1, [...chain, f.key]));
    } else if (head === '.lib' && w.length >= 2) {
      if (w.length === 2 && !(files && Object.keys(files).some((k) => baseName(k) === baseName(w[1])))) { out.push(c); continue; }   // `.lib <section>`: a section start of the file being read
      const f = load(c, w[1]);
      if (!f) continue;
      let list = f.cards;
      if (w[2]) {
        const sect = lc(unquote(w[2])), s0 = list.findIndex((x) => { const t = splitTokens(x.text); return lc(t[0]) === '.lib' && t.length === 2 && lc(unquote(t[1])) === sect; });
        if (s0 < 0) { D(c.line, 'error', 'lib-section-not-found', `Section "${unquote(w[2])}" not found in "${unquote(w[1])}".`, c.column); continue; }
        let e0 = list.findIndex((x, k) => k > s0 && lc(splitTokens(x.text)[0]) === '.endl');
        if (e0 < 0) e0 = list.length;
        list = list.slice(s0 + 1, e0);
      } else list = skipSections(list);
      out.push(...resolveIncludes(list, files, D, depth + 1, [...chain, f.key]));
    } else out.push(c);
  }
  return out;
}

/* --------------------------------------------------------------- expansion */

const needsWork = (c) => {
  const h = lc(splitTokens(c.text)[0] ?? '');
  return /^(\.subckt|\.ends|\.include|\.inc|\.lib|\.endl|\.param|\.params|\.global|\.func)$/.test(h) || /^[xb]/i.test(h) || /[{']/.test(c.text);
};

// Inline validated user-defined function calls without executing JavaScript. The
// resulting expression is still checked by the normal parameter/behavior parser.
function inlineFunctions(text, functions, stack = []) {
  if(stack.length > EXPAND_LIMITS.maxFunctionDepth)throw new Error('Function nesting limit exceeded.');
  const s=String(text);let i=0,out='';
  const append=t=>{out+=t;if(out.length>EXPAND_LIMITS.maxFunctionText)throw new Error('Expanded function expression is too long.');};
  while(i<s.length){
    const num=NUM.exec(s.slice(i));if(num){append(num[0]);i+=num[0].length;continue;}
    const id=/^[A-Za-z_][\w.$]*/.exec(s.slice(i));
    if(!id){append(s[i++]);continue;}
    i+=id[0].length;const key=lc(id[0]),fn=functions.get(key);let open=i;while(/\s/.test(s[open]??'')&&open<s.length)open++;
    if(!fn||s[open]!=='('){append(id[0]);continue;}
    if(stack.includes(key))throw new Error(`Recursive function "${id[0]}".`);
    let j=open+1,depth=0,start=j,args=[];
    for(;j<s.length;j++){
      if(s[j]==='(')depth++;
      else if(s[j]===')'){if(depth===0){const tail=s.slice(start,j).trim();if(tail||args.length)args.push(tail);break;}depth--;}
      else if(s[j]===','&&depth===0){args.push(s.slice(start,j).trim());start=j+1;}
    }
    if(j===s.length)throw new Error(`Missing ) in function "${id[0]}".`);
    if(args.length!==fn.args.length||args.some(a=>!a))throw new Error(`Function "${id[0]}" expects ${fn.args.length} argument(s).`);
    const values=args.map(a=>inlineFunctions(a,functions,stack));
    const byName=new Map(fn.args.map((a,n)=>[a,values[n]]));
    let bodySize=0,last=0;
    const body=fn.body.replace(/\b[A-Za-z_][\w.$]*\b/g,(word,offset,whole)=>{
      const next=whole.slice(offset+word.length),replacement=byName.has(lc(word))&&!/^\s*\(/.test(next)?`(${byName.get(lc(word))})`:word;
      bodySize+=offset-last+replacement.length;last=offset+word.length;
      if(bodySize>EXPAND_LIMITS.maxFunctionText)throw new Error('Expanded function expression is too long.');
      return replacement;
    });
    if(bodySize+fn.body.length-last>EXPAND_LIMITS.maxFunctionText)throw new Error('Expanded function expression is too long.');
    append(`(${inlineFunctions(body,functions,[...stack,key])})`);i=j+1;
  }
  return out;
}

// LTspice B IF treats values >= 0.5 as true; E/G IF uses nonzero. Rewrite
// only B expressions, after .func expansion, so Newton and AC use the same
// existing comparison and branch-boundary machinery as native E/G sources.
function normalizeBehavioralIf(text, depth = 0) {
  if(depth > EXPAND_LIMITS.maxFunctionDepth) throw new Error('IF nesting limit exceeded.');
  const s=String(text); let out='',i=0;
  const append=t=>{out+=t;if(out.length>EXPAND_LIMITS.maxFunctionText)throw new Error('Expanded IF expression is too long.');};
  while(i<s.length){
    const num=NUM.exec(s.slice(i));if(num){append(num[0]);i+=num[0].length;continue;}
    const id=/^[A-Za-z_][\w.$]*/.exec(s.slice(i));
    if(!id){append(s[i++]);continue;}
    i+=id[0].length;let open=i;while(open<s.length&&/\s/.test(s[open]))open++;
    if(lc(id[0])!=='if'||s[open]!=='('){append(id[0]);continue;}
    let j=open+1,level=0,start=j,args=[];
    for(;j<s.length;j++){
      if(s[j]==='(')level++;
      else if(s[j]===')'){if(level===0){args.push(s.slice(start,j));break;}level--;}
      else if(s[j]===','&&level===0){args.push(s.slice(start,j));start=j+1;}
    }
    if(j===s.length||args.length!==3||args.some(a=>!a.trim())) throw new Error('IF expects three arguments.');
    const [condition,yes,no]=args.map(a=>normalizeBehavioralIf(a,depth+1));
    append(`if((${condition})>=0.5,(${yes}),(${no}))`);i=j+1;
  }
  return out;
}

// Dynamic TABLE ordinates are iterated quasi-statically by LTspice; our
// Newton Jacobian is instantaneous while AC holds their operating value.
const expressionChildren = node => [node.arg,node.left,node.right,...(node.args??[])].filter(Boolean);
const expressionHasVoltage = node => node.type==='voltage'||expressionChildren(node).some(expressionHasVoltage);
const hasDynamicTableValues = node =>
  (node.type==='table' && node.args.some((arg,i)=>i>=2&&i%2===0&&expressionHasVoltage(arg))) ||
  expressionChildren(node).some(hasDynamicTableValues);

function readFunctions(cards, inherited, D) {
  const result=new Map(inherited), local=new Set();
  for(const c of cards){
    if(!/^\s*\.func\b/i.test(c.text))continue;
    const m=/^\s*\.func\s+([a-z_][\w.$]*)\s*\(([^()]*)\)\s*=?\s*\{([^{}]+)\}\s*$/i.exec(c.text);
    if(!m){D(c.line,'error','func-syntax','Expected .func name(arg,...) {expression}.',c.column);continue;}
    const key=lc(m[1]),args=m[2].trim()?m[2].split(',').map(a=>lc(a.trim())):[];
    if(!args.every(a=>/^[a-z_][\w.$]*$/i.test(a))||new Set(args).size!==args.length||local.has(key)||Object.hasOwn(FUNCS,key)||['v','i','temp','pi','eevl_ir','if','limit','table','uplim','dnlim'].includes(key)){
      D(c.line,'error','func-definition',`Invalid, repeated or reserved function definition "${m[1]}".`,c.column);continue;
    }
    if(/\b[vi]\s*\(/i.test(m[3])){D(c.line,'error','func-probe','Direct V()/I() probes in .func bodies are not supported; pass them as arguments.',c.column);continue;}
    if(m[3].length>EXPAND_LIMITS.maxFunctionBody){D(c.line,'error','func-size','Function body is too long.',c.column);continue;}
    local.add(key);result.set(key,{args,body:m[3]});
  }
  return result;
}

// LTspice B voltage/current sources use the same sign convention as E/G VALUE.
// Only the bounded, node-voltage expression subset already implemented by the
// behavioral solver is accepted. Other B syntax is diagnosed by that parser.
function extractParallelAttributes(text,c,D,allowed){
  let body=text;const parallel=new Map();
  for(;;){
    const match=/\s+(rpar|cpar)\s*=\s*(\{[^{}]*\}|'[^']*'|\S+)\s*$/i.exec(body);
    if(!match)break;
    const key=lc(match[1]);
    if(parallel.has(key)){D(c.line,'error',`behavioral-b-${key}`,`Duplicate ${match[1]} on behavioral source.`,c.column);return null;}
    if(!allowed){D(c.line,'error',`behavioral-b-${key}`,`${match[1]} is supported only for behavioral current sources.`,c.column);return null;}
    parallel.set(key,stripBraces(match[2]));body=body.slice(0,match.index);
  }
  return {body,parallel};
}

function normalizeBehavioralB(c,D){
  if (!/^\s*b\S*\s/i.test(c.text)) return [c];
  const m=/^\s*(b\S*)\s+(\S+)\s+(\S+)\s+([vi])\s*=\s*(.+?)\s*$/i.exec(c.text);
  if(!m){D(c.line,'error','behavioral-b-syntax','Expected Bname n+ n- V=expression or I=expression.',c.column);return [c];}
  // Extract the trailing parallel elements without evaluating their values yet:
  // parameters belong to the enclosing subcircuit's scope, not this pass.
  const extracted=extractParallelAttributes(m[5],c,D,m[4].toUpperCase()==='I');
  if(!extracted)return [c];
  const body=extracted.body.trim(),parallel=extracted.parallel;
  // LTspice uses ^ for boolean XOR and a >=0.5 boolean threshold, unlike
  // the E/G evaluator. Boolean operators remain unsupported; IF is normalized later.
  if(/\^|[&|]|!(?!=)/i.test(body)){
    D(c.line,'error','behavioral-b-boolean','LTspice B XOR (^) and boolean operators are not supported; their semantics differ from E/G expressions.',c.column);
    return [c];
  }
  const expression=body.replace(/\{([^{}]+)\}/g,'($1)');
  const name=`${m[4].toUpperCase()==='V'?'E':'G'}_eevl_${m[1]}`;
  const text=`${name} ${m[2]} ${m[3]} VALUE={${expression}}`;
  const source={...c,text,raw:text,behavioralB:true};
  const out=[source];
  for(const [kind,value] of parallel){
    const element=`${kind==='rpar'?'R':'C'}_eevl_${m[1]} ${m[2]} ${m[3]} {${value}}`;
    out.push({...c,text:element,raw:element,behavioralB:true,behavioralBParallel:kind});
  }
  return out;
}

// G VALUE accepts the same optional parallel devices as a B current source.
// Keep the original spelling until binding so EEVL and LTspice IF semantics
// remain distinguishable; generated R/C cards share existing collision checks.
function normalizeBehavioralGParallel(c,D){
  const m=/^\s*(g\S*)\s+(\S+)\s+(\S+)\s+(value\s*=?\s*\{[^{}]*\})([\s\S]*)$/i.exec(c.text);
  if(!m || !m[5].trim())return [c];
  const extracted=extractParallelAttributes(m[5],c,D,true);if(!extracted)return [c];
  if(extracted.body.trim() || !extracted.parallel.size)return [c];
  const text=`${m[1]} ${m[2]} ${m[3]} ${m[4]}`,out=[{...c,text,raw:text}];
  for(const [kind,value] of extracted.parallel){
    const element=`${kind==='rpar'?'R':'C'}_eevl_${m[1]} ${m[2]} ${m[3]} {${value}}`;
    out.push({...c,text:element,raw:element,behavioralB:true,behavioralBParallel:kind});
  }
  return out;
}

// A constant-coefficient voltage derivative in a current source can be
// realized exactly with existing linear elements. When the control is across
// the output, use a capacitor directly; otherwise buffer the control voltage,
// sense a capacitor current and copy it with a CCCS without loading the input.
function normalizeConstantDdt(c,allocate){
  const m=/^\s*(g\S*)\s+(\S+)\s+(\S+)\s+value\s*=?\s*\{([^{}]+)\}\s*$/i.exec(c.text);
  if(!m)return [c];
  const token='([a-z0-9_.$+\\-]+|\\(\\s*[a-z0-9_.$+\\-]+\\s*\\))';
  const derivative='ddt\\s*\\(\\s*v\\s*\\(\\s*([^(),\\s]+)\\s*(?:,\\s*([^(),\\s]+)\\s*)?\\)\\s*\\)';
  const left=new RegExp(`^\\s*${token}\\s*\\*\\s*${derivative}\\s*$`,'i').exec(m[4]);
  const right=left?null:new RegExp(`^\\s*${derivative}\\s*\\*\\s*${token}\\s*$`,'i').exec(m[4]);
  const single=left||right?null:new RegExp(`^\\s*${derivative}\\s*$`,'i').exec(m[4]);
  if(!left&&!right&&!single)return [c];
  const coefficient=left?left[1]:right?right[3]:'1',a=left?left[2]:right?right[1]:single[1],b=(left?left[3]:right?right[2]:single[2])??'0';
  if(lc(m[2])===lc(m[3])||lc(a)===lc(b))return [c];
  const card=(text,extra={})=>({...c,text,raw:text,behavioralB:true,...extra});
  if(lc(a)===lc(m[2])&&lc(b)===lc(m[3])){
    const text=`C_eevl_ddt_${m[1]} ${m[2]} ${m[3]} {${coefficient}}`;
    return [card(text,{behavioralDDT:true,ddtOriginalName:m[1]})];
  }
  const id=allocate(),n1=`__eevl_ddt_${id}_a`,n2=`__eevl_ddt_${id}_b`,sense=`V_eevl_ddt_${id}`;
  return [
    card(`E_eevl_ddt_${id} ${n1} 0 ${a} ${b} 1`),
    card(`${sense} ${n1} ${n2} 0`),
    card(`C_eevl_ddt_${id} ${n2} 0 {${coefficient}}`,{behavioralDDT:true,ddtControlled:true}),
    card(`F_eevl_ddt_${id} ${m[2]} ${m[3]} ${sense} 1`,{ddtOriginalName:m[1]})
  ];
}

function normalizeTableSource(c,D){
  const match=/^\s*([eg]\S*)\s+(\S+)\s+(\S+)\s+table\s*\{([^{}]*)\}\s*=\s*(.*)$/i.exec(c.text);
  if(!match)return c;
  const [,name,p,n,input,tail]=match,pairs=[];
  const rest=tail.replace(/\+?\s*\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)/g,(_,x,y)=>{pairs.push(x.trim(),y.trim());return ' ';});
  if(rest.trim()||pairs.length<4||pairs.length%2||pairs.length>128){
    D(c.line,'error','behavioral-table','E/G TABLE requires 2 to 64 finite, strictly increasing x/y pairs.',c.column);
  }
  const text=`${name} ${p} ${n} VALUE={TABLE(${input},${pairs.join(',')})}`;
  return {...c,text,raw:text};
}

/**
 * expandCards(cards, {files, D}) -> cards. `cards` are lexed cards {line, column, text, raw}; D(line, severity, code, message, column) receives the
 * diagnostics. Returns the cards unchanged when nothing needs expanding.
 */
export function expandCards(cards, {files = null, D, overrides = null, params = null}) {
  if (!cards.some((c) => needsWork(c) || /^\.(lib|include|inc)$/i.test(splitTokens(c.text)[0] ?? ''))) return cards;
  cards = resolveIncludes(cards, files, D);
  cards = cards.flatMap((c)=>normalizeBehavioralB(normalizeTableSource(c,D),D)).flatMap((c)=>normalizeBehavioralGParallel(c,D));
  const reservedDdt=cards.map(c=>c.text).join('\n').toLowerCase();let ddtSerial=0;
  const allocateDdt=()=>{let n;do{n=++ddtSerial;}while([`__eevl_ddt_${n}_`,`e_eevl_ddt_${n}`,`v_eevl_ddt_${n}`,`c_eevl_ddt_${n}`,`f_eevl_ddt_${n}`].some(x=>reservedDdt.includes(x)));return n;};
  cards=cards.flatMap(c=>normalizeConstantDdt(c,allocateDdt));
  if (!cards.some(needsWork)) return cards;
  // One floating control probe per referenced independent voltage source.
  // The 1-ohm H source exposes its branch current as a voltage without
  // disturbing the controlled source or changing the behavioral solver.
  const currentProbes=new Map(), originalText=cards.map(c=>c.text).join('\n').toLowerCase();
  let probeSerial=0;
  const probeFor=(source,c,line)=>{
    const key=lc(source);
    if(currentProbes.has(key))return currentProbes.get(key).node;
    if(currentProbes.size>=128){D(line,'error','behavioral-b-current-limit','Too many B current probes (maximum 128).',c.column);return null;}
    const resistor=/^r/i.test(source);
    let node,name,sensor,intermediate;
    do {const id=++probeSerial;node=`__eevl_bprobe_${id}`;name=`H_eevl_bprobe_${id}`;sensor=`V_eevl_rprobe_${id}`;intermediate=`__eevl_rnode_${id}`;}
    while([node,name,...(resistor?[sensor,intermediate]:[])].some(n=>originalText.includes(lc(n))));
    currentProbes.set(key,{source,node,name,line,column:c.column,resistor,sensor,intermediate});
    if(resistor)D(line,'warning','behavioral-b-resistor-approximation',`I(${source}) uses instantaneous resistor current in DC/transient; LTspice uses a quasi-static approximation, so feedback and convergence can differ. Its AC contribution is held constant.`,c.column);
    return node;
  };
  const head = (c) => lc(splitTokens(c.text)[0] ?? '');
  const globals = new Set(['0']), globalParams = new Map(), top = [];
  const topDefs = new Map();

  /* ---- definitions (nesting allowed: a definition inside another one is visible inside it only) ---- */
  function parseDef(list, i, parent) {
    const c = list[i], w = splitTokens(c.text);
    if (w.length < 2) { D(c.line, 'error', 'subckt-syntax', 'Expected .subckt <name> <port>... [name=value ...]', c.column); }
    const params = [], ports = [];
    let inParams = false;
    for (const t of w.slice(2)) {
      if (/^params:?$/i.test(t)) { inParams = true; continue; }
      const eq = t.indexOf('=');
      if (eq > 0) { inParams = true; params.push([t.slice(0, eq), t.slice(eq + 1)]); } else if (!inParams) ports.push(t);
      else D(c.line, 'error', 'subckt-syntax', `Parameter "${t}" has no default value.`, c.column);
    }
    const def = {name: w[1] ?? '', ports, params, body: [], children: new Map(), line: c.line, column: c.column};
    let j = i + 1, closed = false;
    while (j < list.length) {
      const h = head(list[j]);
      if (h === '.ends') { closed = true; break; }
      if (h === '.subckt') { const r = parseDef(list, j, def); j = r.next; continue; }
      def.body.push(list[j]); j++;
    }
    if (!closed) D(c.line, 'error', 'unterminated-subckt', '.subckt without .ends.', c.column);
    if (def.name) {
      const into = parent ? parent.children : topDefs;
      if (into.has(lc(def.name))) D(c.line, 'error', 'duplicate-subckt', `Duplicate subcircuit "${def.name}".`, c.column);
      else if (new Set(ports.map(lc)).size !== ports.length) D(c.line, 'error', 'subckt-ports', `Subcircuit "${def.name}" repeats a port name.`, c.column);
      else into.set(lc(def.name), def);
    }
    return {next: j + 1};
  }
  for (let i = 0; i < cards.length;) {
    const c = cards[i], h = head(c);
    if (h === '.ends') { D(c.line, 'error', 'unexpected-ends', '.ends without a .subckt.', c.column); i++; continue; }
    if (h === '.endl') { i++; continue; }
    if (h === '.subckt') { i = parseDef(cards, i, null).next; continue; }
    if (h === '.global') { for (const n of splitTokens(c.text).slice(1)) globals.add(lc(n)); i++; continue; }
    top.push(c); i++;
  }
  const globalFunctions=readFunctions(top,new Map(),D);

  /* ---- parameters ---- */
  const isBehavioral = text => /^\s*[eg]\S*\s+\S+\s+\S+\s+value\s*(?:=|(?=\{))/i.test(text);
  const subst = (text, scope, c, line, functions) => isBehavioral(text)||isLaplaceCard(text)?text:text.replace(/\{([^{}]*)\}|'([^']*)'/g, (m, a, b) => {
    // Output expressions containing circuit probes are not parameter
    // expressions; retain them for the downstream directive handler.
    if (/^\s*\.print\b/i.test(text) && /\b[vi]\s*\(/i.test(a ?? b)) return m;
    try { return fmtNum(evaluateExpression(inlineFunctions(a ?? b, functions), scope)); } catch (e) { D(line, 'error', 'bad-expression', e.message, c.column); return '0'; }
  });
  // Keep voltage expressions for the runtime solver, substituting only scoped
  // numeric parameters. Voltage probes require their own lexical pass: their
  // node names may contain + or -, which are operators everywhere else.
  const bindBehavioral = (text, scope, mapNode, c, line, mapSource = n=>n, functions = globalFunctions) => {
    if(/\bddt\s*\(/i.test(text)){D(line,'error','behavioral-ddt-unsupported','DDT in behavioral sources is not supported; dynamic derivatives require transient and AC models.',c.column);return null;}
    const match=/^\s*([eg]\S*)\s+(\S+)\s+(\S+)\s+value\s*=?\s*\{([^{}]*)\}\s*$/i.exec(text);
    if(!match){D(line,'error','behavioral-syntax','Expected E/G n+ n- VALUE={expression}.',c.column);return null;}
    let expression;
    try{expression=inlineFunctions(match[4],functions);}catch(e){D(line,'error','func-expansion',e.message,c.column);return null;}
    if(/\bddt\s*\(/i.test(expression)){D(line,'error','behavioral-ddt-unsupported','DDT in behavioral sources is not supported; dynamic derivatives require transient and AC models.',c.column);return null;}
    // LTspice's E/G VALUE {expr} spelling uses the same boolean semantics
    // as B; canonical EEVL E/G VALUE={expr} keeps its existing semantics.
    const ltBoolean=c.behavioralB||!/\bvalue\s*=/i.test(text);
    if(ltBoolean && /\^|[&|]|!(?!=)/i.test(expression)){
      D(line,'error','behavioral-b-boolean','LTspice XOR (^) and boolean operators are not supported; their semantics differ from E/G expressions.',c.column);return null;
    }
    if(ltBoolean)try{expression=normalizeBehavioralIf(expression);}catch(e){D(line,'error','behavioral-b-if',e.message,c.column);return null;}
    const generated=new Set();let invalid=false;
    if(!c.behavioralB && /\beevl_ir\s*\(/i.test(expression)) D(line,'warning','behavioral-b-resistor-approximation','EEVL_IR preserves instantaneous resistor current in DC/transient and holds its AC contribution constant; LTspice uses a quasi-static approximation, so feedback and convergence can differ.',c.column);
    expression=expression.replace(/\bi\s*\(\s*([^(),\s]+)\s*\)/gi,(_,source)=>{
      if(!/^[vr][^\s()]+$/i.test(source)){D(line,'error','behavioral-b-current','Behavioral current probes support only independent voltage sources and simple linear resistors.',c.column);invalid=true;return '0';}
      const node=probeFor(mapSource(source),c,line);
      if(!node){invalid=true;return '0';}
      generated.add(lc(node));return /^r/i.test(source)?`EEVL_IR(V(${node}))`:`V(${node})`;
    });
    if(invalid)return null;
    try{
      const parsed=parseBehavioralExpression(expression,{parameters:scope});
      if(hasDynamicTableValues(parsed.ast))D(line,'warning','behavioral-table-approximation','TABLE voltage-dependent values use instantaneous derivatives in DC/transient but are quasi-static in LTspice, so feedback and convergence can differ. Their AC contribution is held constant.',c.column);
    }catch(e){D(line,'error','behavioral-expression',e.message,c.column);return null;}
    let i=0,out='';
    while(i<expression.length){
      const rest=expression.slice(i);
      const probe=/^v\s*\(\s*([^(),\s]+)\s*(?:,\s*([^(),\s]+)\s*)?\)/i.exec(rest);
      if(probe){out+=`V(${generated.has(lc(probe[1]))?probe[1]:mapNode(probe[1])}${probe[2]===undefined?'':','+mapNode(probe[2])})`;i+=probe[0].length;continue;}
      const num=/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z]*/i.exec(rest);
      if(num){out+=num[0];i+=num[0].length;continue;}
      const id=/^[a-z_][\w.$]*/i.exec(rest);
      if(id){const key=lc(id[0]),after=rest.slice(id[0].length);out+=scope.has(key)&&!/^\s*\(/.test(after)?`(${String(scope.get(key))})`:id[0];i+=id[0].length;continue;}
      out+=expression[i++];
    }
    return {name:match[1],p:mapNode(match[2]),n:mapNode(match[3]),expression:out};
  };
  // E … LAPLACE {V(a,b)} = {H(s)} (laplace-source.js): map the input nodes and the output nodes, substitute scoped
  // numeric parameters in H(s) except `s`, the Laplace variable. The realization itself happens after expansion.
  const bindLaplace = (text, scope, mapNode, c, line, functions = globalFunctions) => {
    const parts=splitLaplaceCard(text);
    if(!parts){D(line,'error','laplace-syntax','Expected E<name> n+ n- LAPLACE {V(a[,b])} = {H(s)}.',c.column);return null;}
    let input;
    try{input=renameVoltageNodes(parts.inputText,n=>n==='0'?'0':mapNode(n));}catch(e){D(line,'error','laplace-input',e.message,c.column);return null;}
    let tf;
    try{tf=inlineFunctions(parts.transform,functions);}catch(e){D(line,'error','func-expansion',e.message,c.column);return null;}
    let i=0,out='';
    while(i<tf.length){
      const rest=tf.slice(i);
      const num=/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[a-z]*/i.exec(rest);
      if(num){out+=num[0];i+=num[0].length;continue;}
      const id=/^[a-z_][\w.$]*/i.exec(rest);
      if(id){const key=lc(id[0]),after=rest.slice(id[0].length);out+=key!=='s'&&scope.has(key)&&!/^\s*\(/.test(after)?`(${String(scope.get(key))})`:id[0];i+=id[0].length;continue;}
      out+=tf[i++];
    }
    try{parseLaplaceTransform(out);}catch(e){D(line,'error',e.code==='TF_IMPROPER'?'laplace-improper':e.code==='TF_ORDER'?'laplace-order':'laplace-transform',`Invalid LAPLACE H(s) of ${parts.name}: ${e.message}`,c.column);return null;}
    return {name:parts.name,p:mapNode(parts.p),n:mapNode(parts.n),text:(name)=>`${name} ${mapNode(parts.p)} ${mapNode(parts.n)} LAPLACE {${input}} = {${out}}`};
  };
  const assign = (c, scope, line, global = false, functions = globalFunctions) => {   // .param a=1 b={a*2}; `overrides` (a .step) replace a global parameter's value
    for (const t of splitTokens(c.text).slice(1)) {
      const eq = t.indexOf('=');
      if (eq <= 0) { D(line, 'error', 'param-syntax', `Expected name=value in .param, got "${t}".`, c.column); continue; }
      const key = lc(t.slice(0, eq));
      if (global && params) params.add(key);
      if (global && overrides && overrides.has(key)) { scope.set(key, overrides.get(key)); continue; }
      try { scope.set(key, evaluateExpression(inlineFunctions(stripBraces(t.slice(eq + 1)),functions), scope)); } catch (e) { D(line, 'error', 'bad-expression', e.message, c.column); }
    }
  };
  const validParallel = (c,text,line) => {
    if(c.behavioralDDT){try{const value=parseNumber(splitTokens(text)[3]);if(Number.isFinite(value)&&value>0){D(line,'info','behavioral-ddt-capacitor',c.ddtControlled?'Constant DDT current is represented by a buffered capacitor and controlled source; the original source name is not retained.':'Same-terminal constant DDT current is represented by an equivalent capacitor; the original source name is not retained.',c.column);return true;}}catch{}D(line,'error','behavioral-ddt-coefficient','DDT equivalent capacitance must be finite and strictly positive.',c.column);return false;}
    if(!c.behavioralBParallel)return true;
    try { const value=parseNumber(splitTokens(text)[3]); if(Number.isFinite(value)&&value>0)return true; } catch { /* diagnostic below */ }
    const kind=c.behavioralBParallel;
    D(line,'error',`behavioral-b-${kind}`,`B current source ${kind} must be finite and strictly positive.`,c.column);return false;
  };
  const rest = [];
  for (const c of top) { if (/^\.params?$/.test(head(c))) assign(c, globalParams, c.line, true); else if(head(c)!=='.func')rest.push(c); }

  /* ---- instances ---- */
  const hoisted = [], seenModels = new Map();
  let produced = 0;
  const renameCard = (c, text, inst, nodeMap, scope, functions) => {
    const w = splitTokens(text), h0 = w[0], letter = h0[0].toUpperCase();
    const node = (n) => (globals.has(lc(n)) ? n : nodeMap.get(lc(n)) ?? `${inst}_${n}`);
    const name = (n) => `${n}_${inst}`.replace(/__+/g, '_');
    if(isLaplaceCard(text)){
      const b=bindLaplace(text,scope,node,c,c.line,functions);if(!b)return null;
      const t=b.text(name(b.name));
      return {...c,text:t,raw:t};
    }
    if(isBehavioral(text)){
      const b=bindBehavioral(text,scope,node,c,c.line,name,functions);if(!b)return null;
      const t=`${name(b.name)} ${b.p} ${b.n} VALUE={${b.expression}}`;
      return {...c,text:t,raw:t};
    }
    const out = [name(h0)];
    if (letter === 'K') out.push(name(w[1]), name(w[2]), ...w.slice(3));
    else {
      let n = NODE_COUNT[letter];
      // Q c b e [substrate] model [area/instance parameters]: keep the
      // optional substrate as a node during flattening, even if a later
      // device parser does not support the four-terminal model.
      if (letter === 'Q' && w.length >= 6 && !w[5].includes('=')) {
        let area = false;
        try { parseNumber(w[5]); area = true; } catch { /* model name */ }
        if (!area) n = 4;
      }
      if (n === undefined) return null;
      out.push(...w.slice(1, 1 + n).map(node));
      if (letter === 'F' || letter === 'H') out.push(name(w[3]), ...w.slice(4));
      else out.push(...w.slice(1 + n));
    }
    const t = out.join(' ');
    return {...c, text: t, raw: t, ...(c.ddtOriginalName?{ddtOriginalName:name(c.ddtOriginalName)}:{})};
  };
  const lookup = (chain, name) => { for (const m of chain) if (m.has(lc(name))) return m.get(lc(name)); return null; };
  const renameLocalModel = (text, models) => {
    const w=splitTokens(text),h=lc(w[0]??''),type=(w[0]?.[0]??'').toUpperCase();let at=-1;
    if(h==='.model')at=1;
    else if(type==='R'||type==='D')at=3;
    else if(type==='M')at=5;
    else if(type==='S')at=5;
    else if(type==='Q'){
      if(w.length>=5){let hasSubstrate=false;if(w[5]!==undefined){try{parseNumber(w[5]);}catch{hasSubstrate=true;}}at=hasSubstrate?5:4;}
    }
    if(at>0&&models.has(lc(w[at])))w[at]=models.get(lc(w[at]));
    return w.join(' ');
  };
  const instantiate = (x, text, inst, chain, stack, line, callerScope, callerModels=new Map(), callerFunctions=globalFunctions) => {
    const w = splitTokens(text);
    const bad = (code, msg) => { D(line, 'error', code, msg, x.column); return []; };
    let k = w.length;
    while (k > 1 && w[k - 1].includes('=')) k--;
    const subName = k >= 2 ? w[k - 1] : null, given = w.slice(k).filter((t) => !/^params:?$/i.test(t));
    if (!subName || /^params:?$/i.test(subName)) return bad('subckt-instance', `Expected ${w[0]} <node>... <subcircuit> [name=value ...].`);
    const def = lookup(chain, subName);
    if (!def) return bad('unknown-subckt', `Unknown subcircuit "${subName}".`);
    if (stack.includes(lc(subName))) return bad('recursive-subckt', `Subcircuit "${subName}" instantiates itself.`);
    if (stack.length >= EXPAND_LIMITS.maxSubcktDepth) return bad('subckt-depth', 'Subcircuits are nested too deeply.');
    const actual = w.slice(1, k - 1);
    if (actual.length !== def.ports.length) return bad('subckt-node-count', `${w[0]} gives ${actual.length} nodes but subcircuit "${def.name}" has ${def.ports.length} ports.`);
    const nodeMap = new Map(def.ports.map((p, n) => [lc(p), actual[n]]));
    // SPICE models declared inside a subcircuit are flattened per instance. This
    // avoids collisions when vendor macros reuse a model name with other values.
    const modelScope=new Map(callerModels);
    for(const c of def.body){const mw=splitTokens(c.text);if(lc(mw[0])==='.model'&&mw[1])modelScope.set(lc(mw[1]),`${mw[1]}_${inst}`.replace(/__+/g,'_'));}
    // parameters: defaults (in the scope of the definition: global parameters + earlier defaults), then the values given on the instance (in the caller's scope)
    // Only global functions and this definition's local functions are
    // available here. Propagating a caller's local functions to an unrelated
    // global subcircuit accepts decks that LTspice 26.2.1 rejects.
    const scope = new Map(globalParams), over = new Map(), functions=readFunctions(def.body,globalFunctions,D);
    for (const t of given) {
      const eq = t.indexOf('='), pn = lc(t.slice(0, eq));
      if (!def.params.some(([n]) => lc(n) === pn)) return bad('unknown-subckt-param', `Subcircuit "${def.name}" has no parameter "${t.slice(0, eq)}".`);
      try { over.set(pn, evaluateExpression(inlineFunctions(stripBraces(t.slice(eq + 1)),callerFunctions), callerScope)); } catch (e) { return bad('bad-expression', e.message); }
    }
    for (const [pn, expr] of def.params) {   // an overridden parameter takes the given value; defaults that depend on it see the override
      if (over.has(lc(pn))) { scope.set(lc(pn), over.get(lc(pn))); continue; }
      try { scope.set(lc(pn), evaluateExpression(inlineFunctions(stripBraces(expr),functions), scope)); } catch (e) { return bad('bad-expression', e.message); }
    }
    const inner = [def.children, ...chain];
    const out = [];
    for (const c of def.body) {
      if (produced > EXPAND_LIMITS.maxCards) return bad('subckt-size', `Subcircuit expansion exceeds ${EXPAND_LIMITS.maxCards} cards.`);
      const h = head(c);
      if(h==='.func')continue;
      if (/^\.params?$/.test(h)) { assign(c, scope, line,false,functions); continue; }
      let text = subst(c.text, scope, x, line,functions);const hw = splitTokens(text)[0];
      if(!validParallel(c,text,line))continue;
      if (hw[0] === '.') {
        if (lc(hw) === '.model') {   // local model definitions receive an instance-scoped name before hoisting
          text=renameLocalModel(text,modelScope);
          const key = lc(splitTokens(text)[1] ?? ''), prev = seenModels.get(key);
          if (prev === undefined) { seenModels.set(key, text); hoisted.push({...c, text, raw: text, line}); } else if (prev !== text) D(line, 'error', 'model-conflict', `.model ${splitTokens(text)[1]} is defined twice with different parameters.`, x.column);
        } else if(lc(hw)==='.nodeset'){
          // both spellings: the standard `V(node)=value` and the `node value` pairs of some vendor macros
          const values=splitTokens(text).slice(1).flatMap(t=>{const m=/^v\(\s*([^(),\s]+)\s*\)=(\S+)$/i.exec(t);return m?[m[1],m[2]]:[t];}),node=n=>(globals.has(lc(n))?n:nodeMap.get(lc(n))??`${inst}_${n}`);
          if(!values.length||values.length%2)D(line,'error','nodeset-syntax',`.nodeset inside "${def.name}" expects node/value pairs.`,x.column);
          else{
            const assignments=[];
            for(let i=0;i<values.length;i+=2){try{parseNumber(values[i+1]);assignments.push(`V(${node(values[i])})=${values[i+1]}`);}catch{D(line,'error','nodeset-number',`Invalid .nodeset voltage "${values[i+1]}".`,x.column);}}
            if(assignments.length===values.length/2)out.push({...c,text:`.nodeset ${assignments.join(' ')}`,raw:`.nodeset ${assignments.join(' ')}`,line});
          }
        }else D(line, 'error', 'unsupported-directive', `Unsupported directive ${hw} inside subcircuit "${def.name}".`, x.column);
        continue;
      }
      if (hw[0].toUpperCase() === 'X') {
        const r = renameCardX(text, inst, nodeMap);
        out.push(...instantiate(c, r.text, r.name, inner, [...stack, lc(subName)], line, scope,modelScope,functions));
        continue;
      }
      text=renameLocalModel(text,modelScope);
      const r = renameCard({...c, line}, text, inst, nodeMap, scope,functions);
      if (!r) { D(line, 'error', 'unsupported-card', `Unsupported card "${hw}" inside subcircuit "${def.name}".`, x.column); continue; }
      out.push(r); produced++;
    }
    return out;
  };
  // nested X card: its nodes are mapped like any card's, its name gets the instance suffix, the subcircuit name and `name=value` tail stay
  const renameCardX = (text, inst, nodeMap) => {
    const w = splitTokens(text);
    let k = w.length;
    while (k > 1 && w[k - 1].includes('=')) k--;
    const node = (n) => (globals.has(lc(n)) ? n : nodeMap.get(lc(n)) ?? `${inst}_${n}`);
    const name = `${w[0]}_${inst}`.replace(/__+/g, '_');
    return {name, text: [name, ...w.slice(1, k - 1).map(node), ...w.slice(k - 1)].join(' ')};
  };

  const result = [];
  const chain0 = [topDefs];
  for (const c of rest) {
    const text = subst(c.text, globalParams, c, c.line,globalFunctions), w = splitTokens(text);
    if(!validParallel(c,text,c.line))continue;
    if (/^x/i.test(w[0])) {
      const made = instantiate(c, text, w[0], chain0, [], c.line, globalParams,new Map());
      let kk = w.length;
      while (kk > 1 && w[kk - 1].includes('=')) kk--;
      if (made.length) D(c.line, 'warning', 'subckt-flattened', `${w[0]} (${w[kk - 1]}) is expanded into ${made.length} cards; the diagram keeps the flat circuit.`, c.column);
      result.push(...made);
    } else if(isLaplaceCard(text)){
      const b=bindLaplace(text,globalParams,n=>n,c,c.line);
      if(b){const t=b.text(b.name);result.push({...c,text:t,raw:t});}
    } else if(isBehavioral(text)){
      const b=bindBehavioral(text,globalParams,n=>n,c,c.line);
      if(b){const t=`${b.name} ${b.p} ${b.n} VALUE={${b.expression}}`;result.push({...c,text:t,raw:t});}
    } else result.push(text === c.text ? c : {...c, text, raw: text});
  }
  const all=[...hoisted, ...result], names=new Map();
  for(const c of all){
    const name=splitTokens(c.text)[0] ?? '';
    if(!name || name[0]==='.')continue;
    const key=lc(name), previous=names.get(key);
    if(previous && (previous.behavioralB || c.behavioralB)) D(c.line,'error','behavioral-b-name-collision',`Generated behavioral element name ${name} conflicts with another element.`,c.column);
    else if(!previous)names.set(key,c);
  }
  // Preserve original source-name uniqueness when its card becomes a capacitor.
  for(const c of all)if(c.ddtOriginalName){
    const key=lc(c.ddtOriginalName),previous=names.get(key);
    if(previous)D(c.line,'error','behavioral-ddt-name-collision',`DDT source name ${c.ddtOriginalName} conflicts with another element.`,c.column);
    else names.set(key,c);
  }
  const sourceNames=new Map();
  for(const c of all.filter(c=>/^v\S*\s/i.test(c.text))){const key=lc(splitTokens(c.text)[0]);sourceNames.set(key,(sourceNames.get(key)??0)+1);}
  const resistorCards=new Map();
  for(const c of all.filter(c=>/^r\S*\s/i.test(c.text))){const w=splitTokens(c.text),key=lc(w[0]);if(!resistorCards.has(key))resistorCards.set(key,[]);resistorCards.get(key).push({card:c,words:w});}
  const extra=[];
  for(const p of currentProbes.values()){
    if(p.resistor){
      const matches=resistorCards.get(lc(p.source))??[],w=matches[0]?.words;let resistance;
      try{if(matches.length===1&&w.length===4)resistance=parseNumber(w[3]);}catch{}
      if(!(Number.isFinite(resistance)&&resistance>0&&Number.isFinite(1/resistance))){D(p.line,'error','behavioral-b-current',`I(${p.source}) requires one unambiguous simple resistor with finite positive value and no model or instance parameters.`,p.column);continue;}
      // A zero-volt series source measures current from the resistor's first
      // to second terminal. Keeping the resistor's own card and name means
      // .step Rname changes its actual value without leaving a stale 1/R gain.
      const sensor=`${p.sensor} ${w[1]} ${p.intermediate} 0`;
      const text=`${p.name} ${p.node} 0 ${p.sensor} 1`;
      const replacement=[w[0],p.intermediate,...w.slice(2)].join(' ');
      matches[0].card.text=replacement;matches[0].card.raw=replacement;
      extra.push({text:sensor,raw:sensor,line:p.line,column:p.column},{text,raw:text,line:p.line,column:p.column});continue;
    }
    if(sourceNames.get(lc(p.source))!==1){D(p.line,'error','behavioral-b-current',`B current probe requires one unambiguous independent voltage source: ${p.source}.`,p.column);continue;}
    const text=`${p.name} ${p.node} 0 ${p.source} 1`;
    extra.push({text,raw:text,line:p.line,column:p.column});
  }
  const end=all.findIndex(c=>/^\.end\s*$/i.test(c.text));
  all.splice(end<0?all.length:end,0,...extra);
  return all;
}

/* --------------------------------------------------------------- text form */

/**
 * expandNetlistText(text, {files}) -> {text, expanded, diagnostics}. The first line is the title; comments and continuation lines are folded
 * into plain cards; `.end` is kept when present. Returns the input untouched (expanded: false) when nothing needs expanding.
 */
export function expandNetlistText(text, {files = null, overrides = null} = {}) {
  const diagnostics = [];
  const D = (line, severity, code, message, column) => diagnostics.push({line, ...(column ? {column} : {}), severity, code, message});
  const lines = translateMicroSign(String(text).replace(/\r\n?/g, '\n'), true).split('\n');
  const cards = [];
  let last = null, ended = false;
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i], t = raw.trim();
    if (!t || t[0] === '*' || t[0] === ';') continue;
    const body = raw.slice(0, endOfLineCommentStart(raw)).trim();
    if (!body) continue;
    if (body[0] === '+') { if (last) last.text += ' ' + body.slice(1).trim(); continue; }
    if (ended) { last = null; continue; }
    if (/^\.end$/i.test(body)) { ended = true; last = null; continue; }
    last = {line: i + 1, column: raw.indexOf(body[0]) + 1, text: body, raw};
    cards.push(last);
  }
  const needs = cards.some((c) => needsWork(c) || /^\.(lib|include|inc)$/i.test(splitTokens(c.text)[0] ?? ''));
  if (!needs) return {text, expanded: false, diagnostics, params: []};
  const params = new Set(), over = overrides ? new Map(Object.entries(overrides).map(([k, v]) => [lc(k), v])) : null;
  const out = expandCards(cards, {files, D, overrides: over, params});
  return {text: [lines[0], ...out.map((c) => c.text), ...(ended ? ['.end'] : [])].join('\n') + '\n', expanded: true, diagnostics, params: [...params]};
}
