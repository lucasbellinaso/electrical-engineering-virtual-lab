// Compatibility dictionary with Studio-only content labels.
import { PRESENTER_MESSAGES as shared } from '../../assets/js/presenter/messages.js?v=1.1.86';
const specific = {
  "pt-BR": {
    "layout": "Composição",
    "split": "Editor e figura",
    "editor": "Editor",
    "figure": "Figura",
    "font": "Fonte",
    "console": "Console",
    "noFigure": "Nenhuma figura selecionada.",
    "figureError": "Não foi possível desenhar a figura.",
    "editorLabel": "Código apresentado, somente leitura"
  },
  "en": {
    "layout": "Layout",
    "split": "Editor and figure",
    "editor": "Editor",
    "figure": "Figure",
    "font": "Font size",
    "console": "Console",
    "noFigure": "No figure selected.",
    "figureError": "Could not draw the figure.",
    "editorLabel": "Presented code, read only"
  },
  "es": {
    "layout": "Distribución",
    "split": "Editor y figura",
    "editor": "Editor",
    "figure": "Figura",
    "font": "Tamaño de letra",
    "console": "Consola",
    "noFigure": "Ninguna figura seleccionada.",
    "figureError": "No se pudo dibujar la figura.",
    "editorLabel": "Código presentado, solo lectura"
  }
};
export const PRESENTER_MESSAGES = Object.fromEntries(Object.keys(shared).map(lang => [lang, {...shared[lang], ...specific[lang]}]));
export function presenterText(lang, key) { return (PRESENTER_MESSAGES[lang] || PRESENTER_MESSAGES.en)[key] || PRESENTER_MESSAGES.en[key] || key; }
