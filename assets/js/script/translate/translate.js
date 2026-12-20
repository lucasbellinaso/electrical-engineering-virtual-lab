// Ponto de entrada do tradutor do EEVL Scripts (fase 3): fonte -> texto de um módulo ES (modo de depuração 'debug' ou rápido 'fast', fase 4).
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-STUDIO.md seções 3, 5 e 10; contrato em codegen-debug.js.
//
//   translate(source, {mode: 'debug', knownVariables: [], name: 'script', validate})
//     -> {ok, code, errors, sections, functions, name}
//
// Erros de sintaxe e de compilação são DEVOLVIDOS em `errors` ({code, params, loc, message}), nunca lançados.
// `knownVariables`: nomes já existentes no workspace (um `x + 1` digitado na linha de comando pode ler `x`).
// Recomendação ao executor: passar também os nomes de `io.decls`, para que atribuições a variáveis
// declaradas numa execução anterior continuem verificadas.
// `validate` (padrão: ligado quando roda no Node, ou seja, em desenvolvimento e testes; desligado no
// navegador): roda validate.js sobre o JavaScript emitido, como rede de segurança contra bugs do gerador.
// `sections`: marcadores `%%` ({line, title}) para o Run Section; ignorados em tempo de execução.
// `files`: {read, write, dynamic} com os nomes de arquivo literais de readmatrix/csvread/dlmread (leitura) e writematrix/csvwrite/dlmwrite
// (escrita) e se alguma leitura tem nome não literal (files.js); constante NO_FILES, sem custo, quando o texto não usa essas funções.
// `executableLines`: linhas com instrução (modo de depuração; vazio no rápido), para ajustar breakpoints.

import { analyzeParfors } from './parfor.js';
import { analyzeAsync } from './async.js';
import { sourceLocation } from '../../source-map.js';
import { linkExternalFiles } from './external-files.js';
import { parse } from '../parser.js';
import { resolve } from './resolve.js';
import { generateDebug } from './codegen-debug.js';
import { mangle } from './resolve.js';
import { validateGenerated } from './validate.js';
import { EMITTED_RT } from './codegen-debug.js';
import { generateFast, scriptNameCollision, EMITTED_RT_FAST } from './codegen-fast.js';
import { makeCompileError } from './support.js';
import { localizeError } from '../messages/index.js';
import { collectFileNames, mayUseFiles, NO_FILES } from './files.js';

const IS_NODE = typeof process !== 'undefined' && !!(process.versions && process.versions.node);

function collectSections(ast) {
  const out = [];
  const visit = (body) => {
    for (const s of body || []) if (s.type === 'Section') out.push({ line: s.loc.line, title: s.title });
  };
  visit(ast.body);
  return out;
}

/** Profundidade máxima da AST (expressões e blocos aninhados). */
export const MAX_DEPTH = 200;

/** Profundidade da AST, sem recursão (a própria medida não pode estourar a pilha). */
function astDepth(root) {
  let max = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [n, d] = stack.pop();
    if (d > max) max = d;
    if (max > MAX_DEPTH) return max;
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push([c, d + 1]); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push([v, d + 1]);
    }
  }
  return max;
}

export function translate(source, options = {}) {
  const { mode = 'debug', knownVariables = [], name = 'script' } = options;
  const doValidate = options.validate === undefined ? IS_NODE : !!options.validate;
  const lang = options.lang;
  // `options.lang` (pt-BR, en, es) escolhe o idioma da mensagem; código, parâmetros e posição não mudam.
  const localized = (errors) => (lang && lang !== 'pt-BR'
    ? errors.map((e) => (e && e.code ? { ...e, message: localizeError(e.code, e.params, lang, e.message) } : e))
    : errors);
  const provenance = {};
  const fail = (errors) => ({ ok: false, code: null, errors: localized(errors).map(e=>{const loc=sourceLocation(provenance.lines,e.loc?.line);return loc?{...e,loc:{...e.loc,...loc}}:e;}), sections: [], functions: [], name });

  if (mode !== 'debug' && mode !== 'fast') return fail([makeCompileError('unsupportedMode', { mode }, null)]);

  // Aninhamento profundo demais estoura a pilha do parser ou do carregamento do módulo no navegador:
  // vira erro de compilação comum (nestingTooDeep), nunca uma exceção do JavaScript.
  const tooDeep = (depth) => fail([makeCompileError('nestingTooDeep', { depth, max: MAX_DEPTH }, null)]);
  let parsed, resolved, code;
  const execLines = new Set();
  const externalFunctionNames = new Set();
  try {
    if (options.externalFiles) {
      try { source = linkExternalFiles(String(source), options.externalFiles, knownVariables, externalFunctionNames, provenance); }
      catch (e) { return fail([makeCompileError(e.code || 'internalError', e.params || {detail:String(e)}, null)]); }
    }
    parsed = parse(String(source), { knownVariables });
    if (!parsed.ok || parsed.errors.length) return fail(parsed.errors);
    if(provenance.returnMarkers?.size){
      const visit=(node,label=null)=>{
        if(!node||typeof node!=='object')return;
        if(node.type==='While'&&node.condition?.type==='Ident'&&provenance.returnMarkers.has(node.condition.name)){
          label=node.condition.name;
          node.externalScriptLabel=label;
          node.condition={type:'Number',value:1,raw:'1',imaginary:false,loc:node.condition.loc};
        }
        if(node.type==='ExprStmt'&&node.expression?.type==='Ident'&&node.expression.name===label){node.type='Break';node.externalScriptExit=label;delete node.expression;}
        for(const [k,v] of Object.entries(node)){if(k==='loc'||!v||typeof v!=='object')continue;if(Array.isArray(v))for(const item of v)visit(item,label);else visit(v,label);}
      };
      visit(parsed.ast);
    }
    const depth = astDepth(parsed.ast);
    if (depth > MAX_DEPTH) return tooDeep(depth);
    resolved = resolve(parsed.ast, { knownVariables, externalFunctionNames });
    if (resolved.errors.length) return fail(resolved.errors);
    const parallel = analyzeParfors(parsed.ast, resolved.info, String(source));
    if (parallel.errors.length) return fail(parallel.errors);
    resolved.info.parfors = parallel.plans;
    const waits = analyzeAsync(parsed.ast, resolved.info, mode); // simulate/validate: quem espera (async.js)
    if (waits.errors.length) return fail(waits.errors);
    resolved.info.async = waits;
    // Colisão de nomes do script depois da conversão para ASCII (ω e _u03C9): erro nos DOIS modos (requisito 1:
    // um script que roda num modo roda no outro), embora só o modo rápido use locais v_<mangled>.
    const clash = scriptNameCollision(resolved.info);
    if (clash) return fail([makeCompileError('nameCollision', { a: clash[0], b: clash[1] }, null)]);
    if (mode === 'fast') {
      // `exportFunctions` (só modo rápido): nomes de funções do usuário expostos em `__userFunctions` (function-module.js).
      const exported = Array.isArray(options.exportFunctions) ? options.exportFunctions.map(String) : [];
      for (const fname of exported) if (['__proto__', 'constructor', 'prototype'].includes(fname)) return fail([makeCompileError('invalidExportFunction', { name: fname }, null)]);
      for (const fname of exported) if (!resolved.info.funcs.has(fname)) return fail([makeCompileError('unknownExportFunction', { name: fname }, null)]);
      code = generateFast(parsed.ast, resolved.info, { source: String(source), knownVariables, exportFunctions: exported });
    } else code = generateDebug(parsed.ast, resolved.info, { source: String(source), execLines });
  } catch (e) {
    if (e instanceof RangeError) return tooDeep('>' + MAX_DEPTH);
    throw e;
  }
  const { info } = resolved;

  if (doValidate) {
    const asyncFunctions = [...[...info.async.functions].map((n) => `uf_${mangle(n)}`), ...[...(info.async.variants?.keys() ?? [])].map((n) => `ufw_${mangle(n)}`)];
    const v = validateGenerated(code, { allowedRt: mode === 'fast' ? EMITTED_RT_FAST : EMITTED_RT, mode, asyncFunctions, ...(options.validateOptions || {}) });
    if (!v.ok) {
      return fail([makeCompileError('generatedCodeRejected', { detail: v.problems[0].message, problems: v.problems }, null)]);
    }
  }
  return {
    ok: true,
    code,
    errors: [],
    sections: collectSections(parsed.ast),
    ...(provenance.lines ? { sourceLines: provenance.lines } : {}),
    executableLines: [...execLines].sort((a, b) => a - b), // modo debug: linhas onde um breakpoint pode parar
    functions: [...info.funcs.keys()],
    functionArity: Object.fromEntries([...info.funcs].map(([k, f]) => [k, { nin: f.params.length, varargin: f.params.length > 0 && f.params[f.params.length - 1].name === 'varargin', nout: f.outputs.length }])),   // nargin/nargout declarados (fastsim: assinatura das chamadas)
    async: mode === 'fast' && (info.parfors.size > 0 || info.async.main),
    files: mayUseFiles(source) ? collectFileNames(parsed.ast, info) : NO_FILES,
    name,
  };
}

export { scanFileNames } from './files.js';

export default translate;
