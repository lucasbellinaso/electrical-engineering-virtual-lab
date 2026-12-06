// Traduções (en, es) do conteúdo da ajuda do Script Studio: descrições do registro, textos das formas, "A linguagem" e
// tutoriais. TRADUÇÃO AUTOMÁTICA, NÃO REVISADA por pessoa: a página de ajuda e a Command Window mostram esse aviso
// (locales.json, chave helpMachineNote). O pt-BR é o original (registro, help-forms.js, language.js, tutorials.js);
// aqui só há mapas por nome de função e por id de tópico, sem duplicar o registro nem o código dos exemplos.
// Os módulos de en e es (~150 KB) só são baixados quando o idioma é usado (loadHelpLang, import() dinâmico); pt-BR é
// o original e está sempre disponível. helpEntry/localizedSections continuam síncronos e usam o que já foi carregado.

/** Idiomas com conteúdo traduzido (todos automáticos, ainda sem revisão humana). */
export const HELP_TRANSLATED = Object.freeze(['en', 'es']);

/** Conteúdo traduzido já carregado, por idioma (vazio até loadHelpLang; objeto mutável preenchido pelo carregador). */
export const HELP_I18N = {};

const LOADERS = {
  en: async () => { const [d, c] = await Promise.all([import('./docs-en.js'), import('./content-en.js')]); return { docs: d.DOCS, forms: d.FORMS, sections: { 'sec-language': c.LANGUAGE_EN, 'sec-tutorials': c.TUTORIALS_EN } }; },
  es: async () => { const [d, c] = await Promise.all([import('./docs-es.js'), import('./content-es.js')]); return { docs: d.DOCS, forms: d.FORMS, sections: { 'sec-language': c.LANGUAGE_ES, 'sec-tutorials': c.TUTORIALS_ES } }; },
};
const pending = {};

/**
 * Carrega o conteúdo traduzido do idioma (en/es) e preenche HELP_I18N[lang]. Idempotente: a promessa fica em cache, então
 * chamadas repetidas ou simultâneas baixam uma vez só. pt-BR (ou qualquer outro código) não carrega nada. Se o download
 * falhar, a promessa é descartada (nova tentativa na próxima chamada) e o texto cai no pt-BR.
 */
export function loadHelpLang(lang) {
  const l = helpLang(lang);
  if (l === 'pt-BR' || HELP_I18N[l]) return Promise.resolve(l);
  pending[l] ??= LOADERS[l]().then((tx) => { HELP_I18N[l] = tx; return l; }, () => { delete pending[l]; return l; });
  return pending[l];
}

/** Verdadeiro se o texto do idioma já pode ser usado de forma síncrona (pt-BR sempre). */
export const isHelpLangLoaded = (lang) => helpLang(lang) === 'pt-BR' || !!HELP_I18N[helpLang(lang)];

/** Idioma do conteúdo da ajuda ('pt-BR' | 'en' | 'es') a partir de um código qualquer. */
export function helpLang(lang) {
  const b = String(lang || '').toLowerCase().slice(0, 2);
  return b === 'en' ? 'en' : b === 'es' ? 'es' : 'pt-BR';
}

/** Verdadeiro se o conteúdo do idioma é tradução automática ainda não revisada (en e es). */
export const isMachineTranslated = (lang) => helpLang(lang) !== 'pt-BR';
