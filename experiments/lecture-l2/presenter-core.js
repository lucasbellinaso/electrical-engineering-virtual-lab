// Contract of the presenter mode of the Lecture, shared by the teacher (presenter.js) and the presenter page (presenter-view.js).
// The state is the shared one of assets/js/presenter (mirror of the slide on the screen, annotations) plus `slides`: where the
// lesson is, a passive picture of the next slide, the notes of the current one and whether a black or white screen covers it. The page
// can only ask to move, to go to a slide by its number, to cover or uncover the screen, or to present.
import { validPlainData, validPresentationAction, validPresentationState } from '../../assets/js/presenter/schema.js?v=1.1.90';
import { validMirror } from '../../assets/js/presenter/mirror-schema.js?v=1.1.90';

export const LECTURE_PRESENTER_COMMANDS = Object.freeze(['next', 'previous', 'present', 'black', 'white', 'show', 'go']);
export const LECTURE_SCREENS = Object.freeze(['black', 'white']);
export const LECTURE_NOTES_LIMIT = 20000;
const SLIDE_KEYS = ['presenting', 'position', 'total', 'title', 'next', 'nextTitle', 'notes', 'screen', 'startedAt'];
const text = (value, limit) => typeof value === 'string' && value.length <= limit;
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 10000;

/**
 * `position` counts from 1 among the slides that are presented; 0 while the lesson is being edited. `screen` is 'black' or 'white'
 * while the projection is covered (the keys B and W of the player), else null. `startedAt` is when the teacher started presenting
 * (milliseconds since 1970, from the teacher's clock), so that the lesson time does not depend on when the annotation screen opened.
 */
export function validLectureSlides(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== SLIDE_KEYS.length || !SLIDE_KEYS.every(key => Object.hasOwn(value, key))) return false;
  const { presenting, position, total, title, next, nextTitle, notes, screen, startedAt } = value;
  return (presenting ? Number.isSafeInteger(startedAt) && startedAt > 0 : startedAt === null) && (screen === null || (presenting && LECTURE_SCREENS.includes(screen))) && typeof presenting === 'boolean' && count(position) && count(total) && position <= total && (presenting ? position >= 1 : position === 0) &&
    text(title, 500) && text(nextTitle, 500) && text(notes, LECTURE_NOTES_LIMIT) && (next === null || validMirror(next)) && validPlainData(value);
}

/** Index in the lesson of the slide at `position`, counted from 1 among the slides that are presented (hidden ones are skipped). */
export function lectureSlideIndex(lesson, position) {
  const shown = lesson.map((_slide, index) => index).filter(index => !lesson[index].skip);
  return Number.isSafeInteger(position) && position >= 1 && position <= shown.length ? shown[position - 1] : -1;
}

/**
 * The lesson time on the annotation screen: it starts when the teacher started presenting (`startedAt`), and starts over when the
 * teacher presents again. Pause and Reset change only this copy. `timer` is { start, paused, anchor } (milliseconds or null).
 */
export function followLectureTimer(timer, startedAt) {
  if (startedAt === null || timer.anchor === startedAt) return timer;
  return { start: startedAt, paused: null, anchor: startedAt };
}

export function validLectureState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  const { slides, ...shared } = state;
  return validLectureSlides(slides) && validPresentationState(shared);
}

export function validLectureAction(action) {
  if (action?.type === 'lecture') {
    if (action.command === 'go') return Object.keys(action).length === 3 && Number.isSafeInteger(action.position) && action.position >= 1 && action.position <= 10000;
    return Object.keys(action).length === 2 && LECTURE_PRESENTER_COMMANDS.includes(action.command);
  }
  return validPresentationAction(action);
}

export const LECTURE_PRESENTER_TEXTS = Object.freeze({
  'pt-BR': {
    next: 'Próximo slide', end: 'Fim da aula', forward: 'Avançar', back: 'Voltar', position: 'Slide {n} de {total}',
    notes: 'Notas', noNotes: 'Sem notas neste slide.', present: 'Apresentar a aula',
    editing: 'A projeção mostra o editor. Apresente a aula para projetar os slides e ver aqui o próximo.',
    clock: 'Hora', timer: 'Tempo de aula', pause: 'Pausar', resume: 'Continuar', reset: 'Zerar',
    black: 'Tela preta', white: 'Tela branca', covered: 'A projeção está em tela {color}. Avançar, voltar ou a mesma tecla mostram o slide de novo.',
    colorBlack: 'preta', colorWhite: 'branca', goTo: 'Ir para o slide', go: 'Ir',
  },
  en: {
    next: 'Next slide', end: 'End of the lesson', forward: 'Forward', back: 'Back', position: 'Slide {n} of {total}',
    notes: 'Notes', noNotes: 'No notes on this slide.', present: 'Present the lesson',
    editing: 'The projection shows the editor. Present the lesson to project the slides and see the next one here.',
    clock: 'Time', timer: 'Lesson time', pause: 'Pause', resume: 'Resume', reset: 'Reset',
    black: 'Black screen', white: 'White screen', covered: 'The projection shows a {color} screen. Forward, back or the same key show the slide again.',
    colorBlack: 'black', colorWhite: 'white', goTo: 'Go to slide', go: 'Go',
  },
  es: {
    next: 'Diapositiva siguiente', end: 'Fin de la clase', forward: 'Avanzar', back: 'Volver', position: 'Diapositiva {n} de {total}',
    notes: 'Notas', noNotes: 'Sin notas en esta diapositiva.', present: 'Presentar la clase',
    editing: 'La proyección muestra el editor. Presente la clase para proyectar las diapositivas y ver aquí la siguiente.',
    clock: 'Hora', timer: 'Tiempo de clase', pause: 'Pausar', resume: 'Continuar', reset: 'Reiniciar',
    black: 'Pantalla negra', white: 'Pantalla blanca', covered: 'La proyección muestra una pantalla {color}. Avanzar, volver o la misma tecla muestran la diapositiva otra vez.',
    colorBlack: 'negra', colorWhite: 'blanca', goTo: 'Ir a la diapositiva', go: 'Ir',
  },
});

export function lecturePresenterText(lang, key, values = {}) {
  const texts = LECTURE_PRESENTER_TEXTS[lang] ?? LECTURE_PRESENTER_TEXTS.en;
  return Object.entries(values).reduce((result, [name, value]) => result.replaceAll(`{${name}}`, String(value)), texts[key] ?? key);
}
