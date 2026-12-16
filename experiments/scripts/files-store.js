// Persistência local da sessão de arquivos do EEVL Scripts, sobre a infraestrutura de sessões do site
// (assets/js/project-sessions.js: IndexedDB do navegador, nada vai ao servidor). Sem DOM; recebe o `indexedDB`.
// Contrato (docs/SCRIPT-EXECUTION.md, "Arquivos e abas"): sessão corrompida não é descartada em silêncio (a cópia fica em
// `session-invalid` até a próxima gravação inválida); falha de leitura/gravação é devolvida a quem chama, que avisa o usuário.
import { createSessionStore } from '../../assets/js/project-sessions.js?v=1.1.136';
import { createTabs, parseSession, FilesError } from './files-core.js';

const KEY = 'session';
const KEY_INVALID = 'session-invalid';

export function createFilesStore(indexedDB, name = 'eevl-script-studio') {
  const store = createSessionStore(indexedDB, name);
  return {
    /** {status:'empty'} | {status:'ok', tabs} | {status:'invalid', detail}; erros do IndexedDB são lançados. */
    async load() {
      const text = await store.read(KEY);
      if (text === undefined) return { status: 'empty' };
      try { return { status: 'ok', tabs: createTabs(parseSession(text)) }; } catch (e) {
        if (!(e instanceof FilesError)) throw e;
        try { if (typeof text === 'string') await store.write(KEY_INVALID, text); } catch { /* a cópia é só um extra */ }
        return { status: 'invalid', detail: e.params.detail };
      }
    },
    /** Grava a sessão; lança FilesError('sessionTooLarge') ou o erro do IndexedDB (cota, bloqueio). */
    save(tabs) { return store.write(KEY, tabs.serialize()); },
    clear() { return store.remove(KEY); },
    readInvalid: () => store.read(KEY_INVALID),
  };
}
