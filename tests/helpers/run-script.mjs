// Executa um script do EEVL Scripts no Node com o tradutor, o condutor e o runtime reais (sem Worker), como
// a página faz: devolve o texto exato do console (exibição implícita incluída, no modo de depuração), o erro
// (código, mensagem, linha) e o workspace final. Usado pelos testes e por scripts/build-help-outputs.mjs.
import * as runtime from '../../assets/js/script/runtime/runtime.js';
import * as support from '../../assets/js/script/translate/support.js';
import { translate } from '../../assets/js/script/translate/translate.js';
import { sourceLocation } from '../../assets/js/source-map.js';
import { Conductor } from '../../assets/js/script/exec/conductor.js';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);
const dataUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** @returns {{text:string, error:null|{code:string,message:string,line:number|null}, env:object, ok:boolean}} */
export async function runScript(source, { mode = 'debug', format = 'short', lang = 'pt-BR', env = Object.create(null), files = null, parfor = undefined, externalFiles = undefined, evlm = undefined } = {}) {
  // `files`: configuração de arquivos da execução ({files, folder, problems}); `filesOut`: o que o condutor enviaria em `files-out`.
  const result = { text: '', error: null, env, ok: true, filesOut: {}, figureExports: [] };
  const tr = translate(source, { mode, name: 'help', validate: true, validateOptions: { allowedRt: rtNames }, knownVariables: Object.keys(env), lang, externalFiles });
  if (!tr.ok) {
    const e = tr.errors[0];
    return { ...result, ok: false, error: { code: e.code, message: e.message, line: e.loc?.line ?? null, ...(e.loc?.file?{file:e.loc.file}:{}) } };
  }
  const mod = await import(dataUrl(tr.code));
  const conductor = new Conductor({
    post: (m) => {
      if (m.type === 'out') result.text += m.text;
      else if (m.type === 'fig-export') result.figureExports.push(...m.requests);
      else if (m.type === 'files-out') Object.assign(result.filesOut, m.files);
      else if (m.type === 'error') {const loc=sourceLocation(tr.sourceLines,m.error.line);result.error={code:m.error.code,message:m.error.message,line:loc?.line??m.error.line??null,...(loc?.file?{file:loc.file}:{})};}
    },
    env,
    decls: Object.create(null),
    format,
    lang,
    rt,
    files,
    parfor,
    evlm,
  });
  rt.resetRandom(0);
  rt.resetFigures(); // cada Run do editor recomeça sem figuras (como o Worker)
  if (mode === 'fast') await conductor.runFast(() => mod.main(rt, env, conductor.io));
  else {
    const gen = mod.main(rt, env, conductor.io);
    await conductor.run(gen);
  }
  result.ok = !result.error;
  return result;
}

/** Texto de uma variável do workspace, como a Command Window a exibiria (para comparar os dois modos). */
export const showValue = (v) => runtime.formatDisp(v, { format: 'short', lang: 'pt-BR' });
