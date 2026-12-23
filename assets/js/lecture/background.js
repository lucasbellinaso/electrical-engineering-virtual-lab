// Background of the slides: a color or an image, as part of the theme of the lesson or of one slide. No DOM here.
// The images of a lesson are { id, src } in `images`, once each. A theme refers to one by id in its field `image`.
import { nextLectureId } from './editor-state.js';
import { combineLectureThemes, LECTURE_DEFAULT_THEME, LECTURE_NO_IMAGE, LECTURE_THEMES } from './theme.js';

/** Address of the image behind a slide with this resolved theme, or null. */
export function lectureBackgroundImage(lesson, theme) {
  return lesson.images?.find(({ id }) => id === theme.image)?.src ?? null;
}

/** Removes the images that no theme uses any more. */
export function pruneLectureImages(lesson) {
  if (!lesson.images) return;
  const used = new Set([lesson, ...lesson.slides].map(({ theme }) => theme?.image));
  lesson.images = lesson.images.filter(({ id }) => used.has(id));
  if (!lesson.images.length) delete lesson.images;
}

function imageId(lesson, src) {
  const known = lesson.images?.find(image => image.src === src);
  if (known) return known.id;
  const id = nextLectureId(lesson, 'fundo');
  lesson.images = [...(lesson.images ?? []), { id, src }];
  return id;
}

function setTheme(owner, theme) {
  if (Object.keys(theme).length) owner.theme = theme;
  else delete owner.theme;
}

/**
 * Changes the background in `lesson`. `choice` is { color }, { image: src } or {} to go back to the background of the
 * base theme. Without `slideId` it is applied to all the slides, also to those with their own background.
 * `defaults` are the layers below the lesson, which are not in the file: they are recorded with the first change.
 */
export function setLectureBackground(lesson, choice, { slideId = null, defaults = [] } = {}) {
  const { color, image } = choice;
  const id = image ? imageId(lesson, image) : null;
  const change = ({ background, image: before, ...rest }) => ({
    ...rest,
    ...(color ?? background ? { background: color ?? background } : {}),
    ...(id ? { image: id } : {}),
  });
  const clean = ({ background, image: before, ...rest }) => rest;
  const reset = !color && !id;

  if (slideId === null) {
    if (reset) setTheme(lesson, clean(lesson.theme ?? {}));
    else lesson.theme = change(lesson.theme?.base ? lesson.theme : combineLectureThemes([...defaults, lesson.theme]));
    for (const slide of lesson.slides) {
      if (slide.theme) setTheme(slide, slide.theme.base && !reset ? change(slide.theme) : clean(slide.theme));
    }
  } else {
    const slide = lesson.slides.find(item => item.id === slideId);
    const own = slide.theme ?? {};
    const below = own.base ? {} : lesson.theme ?? {};
    const covered = below.image && below.image !== LECTURE_NO_IMAGE;
    let next;
    if (reset) {
      next = clean(own);
      // The slide must not show the background of the lesson either.
      if (below.background) next.background = LECTURE_THEMES[combineLectureThemes([...defaults, below]).base ?? LECTURE_DEFAULT_THEME].background;
    } else next = change(own.base || below.base ? own : combineLectureThemes([...defaults, lesson.theme, slide.theme]));
    if (!id && covered && !next.base) next.image = LECTURE_NO_IMAGE;
    setTheme(slide, next);
  }
  pruneLectureImages(lesson);
}
