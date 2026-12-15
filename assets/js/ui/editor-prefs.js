// Preferências comuns aos editores de diagrama (Circuit Editor, Fast Sim): armazenamento seguro, tema e idioma inicial.
// Não conhece nenhum aplicativo; cada um passa seus idiomas disponíveis.

/** localStorage que não lança quando bloqueado (modo privado, iframes). */
export const safeStore = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } }
};

/** Idioma salvo em `eevl-language` se disponível; senão o do navegador (pt-BR, es ou en). */
export function resolveLanguage(store, langs, nav = globalThis.navigator) {
  const saved = store.get('eevl-language');
  if (langs.includes(saved)) return saved;
  const b = (nav?.language || 'en').toLowerCase();
  return b.startsWith('pt') ? 'pt-BR' : b.startsWith('es') ? 'es' : 'en';
}

/** Retorna `applyTheme(v)`: 'auto' segue prefers-color-scheme; caso contrário usa 'light'/'dark'. */
export function createThemeApplier(system = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement) {
  return (v) => { root.dataset.theme = v === 'auto' ? (system.matches ? 'dark' : 'light') : v; };
}
