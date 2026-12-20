// simulate e validate na iteração do parfor (docs/SCRIPT-PARFOR.md, "Simulações .evlm"): o núcleo do .evlm (assets/js/evlm/run.js) e o
// simulador (fastsim/runner.js) carregados no próprio Worker de cálculo, uma vez por Worker. Só o Worker de cálculo importa este
// módulo (runtime-worker.js); o condutor e a sessão usam parfor-evlm.js, sem o compilador do .evlm.
import { localizeError } from '../messages/index.js';

/**
 * io.evlm da iteração: o mesmo pedido que a página atende (exec/evlm-host.js, handle), com o núcleo e o simulador carregados uma vez
 * por Worker. Um bloco simple_c precisa do compilador C, que é um Worker: na iteração ele não roda (parforSimpleC).
 * `loader` é o carregador de módulos do runner (só nos testes do Node; o navegador usa o Blob URL padrão).
 */
export function createIterationEvlm({ loader } = {}) {
  let core = null;
  const load = () => (core ??= Promise.all([import('../../evlm/run.js'), import('../../fastsim/runner.js')]));
  return async ({ op, text, values, lang, files, path }) => {
    const [{ validateEvlm, runEvlm }, { runModel }] = await load();
    if (op === 'validate') {
      const { ok, canSimulate, problems } = validateEvlm(String(text), { values: values ?? {}, lang, files: files ?? null, path: path ?? '' });
      return { ok, canSimulate, problems };
    }
    if (op !== 'simulate') throw new Error(`unknown request ${op}`);
    return runEvlm(String(text), {
      values: values ?? {}, lang, files: files ?? null, path: path ?? '',
      run: (model, params) => runModel(model, params, loader ? { loader } : {}),
      compileC: () => { throw new Error(localizeError('parforSimpleC', {}, lang || 'en', 'simple_c blocks do not run inside parfor')); },
    });
  };
}
