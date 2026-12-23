// Guides of a lesson and marks of the rulers, in the units of the slide: 960 x 540, from its top left corner. No DOM here.
// lesson.guides = { x?: [...], y?: [...] }: positions of the vertical (x) and horizontal (y) guides, in order and without repetition.
// They are for whoever writes the lesson, are the same in all the slides and are never part of what is presented.

export const LECTURE_SLIDE_SIZE = Object.freeze({ x: 960, y: 540 });
export const LECTURE_GUIDE_AXES = Object.freeze(['x', 'y']);
const NUMBER = /^\d+(?:\.\d+)?$/;
/** Free space between a new guide and the ones that are there already. */
const STEP = 40;

const inside = (axis, at) => Number.isFinite(at) && at >= 0 && at <= LECTURE_SLIDE_SIZE[axis];
const ordered = list => [...new Set(list)].sort((a, b) => a - b);

/** The guides of a lesson, with a list for each axis. */
export const lectureGuidesOf = ({ guides = {} }) => ({ x: [...guides.x ?? []], y: [...guides.y ?? []] });

/** What is wrong with the guides of a model: { field, message }, or null. */
export function lectureGuidesProblem(guides) {
  if (!guides || typeof guides !== 'object' || Array.isArray(guides) || !Object.keys(guides).length || Object.keys(guides).some(key => !LECTURE_GUIDE_AXES.includes(key))) {
    return { field: '', message: 'As guias têm as listas x, y ou as duas.' };
  }
  for (const [axis, list] of Object.entries(guides)) {
    if (!Array.isArray(list) || !list.length || !list.every((at, index) => inside(axis, at) && (!index || at > list[index - 1]))) {
      return { field: axis, message: `Use posições de 0 a ${LECTURE_SLIDE_SIZE[axis]}, em ordem e sem repetição.` };
    }
  }
  return null;
}

function setGuides(lesson, axis, list) {
  const { [axis]: _, ...others } = lesson.guides ?? {};
  const next = ordered(list);
  // The same order of the fields, whichever was made first: the history compares the lessons as text.
  const guides = Object.fromEntries(LECTURE_GUIDE_AXES.map(name => [name, name === axis ? next : others[name]]).filter(([, value]) => value?.length));
  if (Object.keys(guides).length) lesson.guides = guides;
  else delete lesson.guides;
}

/** Adds a guide, or moves the one that is at `from`. One that reaches the place of another becomes the same guide. */
export function placeLectureGuide(lesson, axis, at, from = null) {
  setGuides(lesson, axis, [...lectureGuidesOf(lesson)[axis].filter(value => value !== from), Math.max(0, Math.min(LECTURE_SLIDE_SIZE[axis], at))]);
}

export function removeLectureGuide(lesson, axis, at) {
  setGuides(lesson, axis, lectureGuidesOf(lesson)[axis].filter(value => value !== at));
}

export function clearLectureGuides(lesson) { delete lesson.guides; }

/** Place for a guide made by a command: the center or, when it is taken, the nearest free step after or before it. */
export function freeLectureGuide(lesson, axis) {
  const taken = lectureGuidesOf(lesson)[axis];
  const center = LECTURE_SLIDE_SIZE[axis] / 2;
  for (let distance = 0; distance <= center; distance += STEP) {
    for (const at of [center + distance, center - distance]) if (!taken.includes(at)) return at;
  }
  return center;
}

/** One position as the file reads it: always decimal, never in exponent form ("1e-7" becomes "0.0000001"). */
export function writeLectureGuide(at) {
  const text = String(at);
  const match = /^-?(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!match) return text;
  const decimals = (match[2]?.length ?? 0) - Number(match[3]);
  return at.toFixed(Math.min(100, Math.max(0, decimals)));
}

/** Positions written in the file, separated by spaces: "120 480". Returns null when one of them is not a position. */
export function readLectureGuides(text, axis) {
  const parts = text.trim().split(/\s+/);
  return parts.every(part => NUMBER.test(part) && inside(axis, Number(part))) ? ordered(parts.map(Number)) : null;
}

const LABELS = [50, 100, 200, 500];
/** Marks of a ruler for a length and a scale: { at, size, text? }. `size` 2 has the number, 1 is the half and 0 the others. */
export function lectureRulerMarks(length, scale) {
  const label = LABELS.find(step => step * scale >= 40) ?? LABELS.at(-1);
  const minor = [10, 20, 50].find(step => label % step === 0 && step * scale >= 5) ?? label;
  const marks = [];
  for (let at = 0; at <= length; at += minor) {
    // A number that the end of the ruler would cut is left out.
    if (at % label === 0) marks.push({ at, size: 2, ...((length - at) * scale >= 24 ? { text: String(at) } : {}) });
    else marks.push({ at, size: at % (label / 2) === 0 ? 1 : 0 });
  }
  return marks;
}
