// Contract of the presenter mode of the Lecture, shared by the teacher (presenter.js) and the presenter page (presenter-view.js).
// The state is the shared one of assets/js/presenter (mirror of the slide on the screen, annotations) plus `slides`: where the
// lesson is, a passive picture of the next slide and the notes of the current one. The page can only ask to move or to present.
import { validPlainData, validPresentationAction, validPresentationState } from '../../assets/js/presenter/schema.js?v=1.1.90';
import { validMirror } from '../../assets/js/presenter/mirror-schema.js?v=1.1.90';

export const LECTURE_PRESENTER_COMMANDS = Object.freeze(['next', 'previous', 'present']);
export const LECTURE_NOTES_LIMIT = 20000;
const SLIDE_KEYS = ['presenting', 'position', 'total', 'title', 'next', 'nextTitle', 'notes'];
const text = (value, limit) => typeof value === 'string' && value.length <= limit;
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 10000;

/** `position` counts from 1 among the slides that are presented; 0 while the lesson is being edited. */
export function validLectureSlides(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== SLIDE_KEYS.length || !SLIDE_KEYS.every(key => Object.hasOwn(value, key))) return false;
  const { presenting, position, total, title, next, nextTitle, notes } = value;
  return typeof presenting === 'boolean' && count(position) && count(total) && position <= total && (presenting ? position >= 1 : position === 0) &&
    text(title, 500) && text(nextTitle, 500) && text(notes, LECTURE_NOTES_LIMIT) && (next === null || validMirror(next)) && validPlainData(value);
}

export function validLectureState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  const { slides, ...shared } = state;
  return validLectureSlides(slides) && validPresentationState(shared);
}

export function validLectureAction(action) {
  if (action?.type === 'lecture') return Object.keys(action).length === 2 && LECTURE_PRESENTER_COMMANDS.includes(action.command);
  return validPresentationAction(action);
}

export const LECTURE_PRESENTER_TEXTS = Object.freeze({
  'pt-BR': {
    next: 'Próximo slide', end: 'Fim da aula', forward: 'Avançar', back: 'Voltar', position: 'Slide {n} de {total}',
    notes: 'Notas', noNotes: 'Sem notas neste slide.', present: 'Apresentar a aula',
    editing: 'A projeção mostra o editor. Apresente a aula para projetar os slides e ver aqui o próximo.',
  },
  en: {
    next: 'Next slide', end: 'End of the lesson', forward: 'Forward', back: 'Back', position: 'Slide {n} of {total}',
    notes: 'Notes', noNotes: 'No notes on this slide.', present: 'Present the lesson',
    editing: 'The projection shows the editor. Present the lesson to project the slides and see the next one here.',
  },
  es: {
    next: 'Diapositiva siguiente', end: 'Fin de la clase', forward: 'Avanzar', back: 'Volver', position: 'Diapositiva {n} de {total}',
    notes: 'Notas', noNotes: 'Sin notas en esta diapositiva.', present: 'Presentar la clase',
    editing: 'La proyección muestra el editor. Presente la clase para proyectar las diapositivas y ver aquí la siguiente.',
  },
});

export function lecturePresenterText(lang, key, values = {}) {
  const texts = LECTURE_PRESENTER_TEXTS[lang] ?? LECTURE_PRESENTER_TEXTS.en;
  return Object.entries(values).reduce((result, [name, value]) => result.replaceAll(`{${name}}`, String(value)), texts[key] ?? key);
}
