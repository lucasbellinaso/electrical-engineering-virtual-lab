// Reúne o conteúdo textual da ajuda (A linguagem e Tutoriais) e oferece a lista de exemplos executáveis.
import { LANGUAGE } from './language.js';
import { TUTORIALS } from './tutorials.js';
import { HELP_I18N, helpLang } from './i18n/index.js';

export const SECTIONS = [LANGUAGE, TUTORIALS];

/** Todos os blocos de código, com o tópico e a seção de origem. */
export function allExamples() {
  const list = [];
  for (const sec of SECTIONS) {
    for (const topic of sec.topics) {
      for (const b of topic.blocks) if (b.k === 'code') list.push({ ...b, topic: topic.id, section: sec.id });
    }
  }
  return list;
}

/**
 * Seções no idioma pedido (pt-BR devolve as originais). Só os textos mudam: ids, tipos de bloco, tabelas (mesmo número de
 * colunas) e o `code` dos exemplos são os do original. O que não tem tradução cai no pt-BR.
 */
export function localizedSections(lang) {
  const tx = HELP_I18N[helpLang(lang)];
  if (!tx) return SECTIONS;
  return SECTIONS.map((sec) => {
    const st = tx.sections[sec.id];
    if (!st) return sec;
    return {
      ...sec,
      title: st.title || sec.title,
      topics: sec.topics.map((topic) => {
        const tt = st.topics[topic.id];
        if (!tt) return topic;
        return {
          ...topic,
          title: tt.title || topic.title,
          blocks: topic.blocks.map((b, i) => {
            const t = tt.blocks[i];
            if (t === null || t === undefined) return b;
            if (b.k === 'p') return { ...b, t };
            if (b.k === 'ul') return { ...b, items: t };
            if (b.k === 'table') return { ...b, head: t.head, rows: t.rows };
            return b;
          }),
        };
      }),
    };
  });
}
