// Colors of the shapes and of the tables: names of the theme or #rrggbb, never CSS.
import { LECTURE_THEME_COLORS } from './theme.js';

export const LECTURE_FILL_COLORS = LECTURE_THEME_COLORS;
export const isLectureColor = value => LECTURE_FILL_COLORS.includes(value) || /^#[0-9a-f]{6}$/i.test(value);

/**
 * Color of a readable text over a solid fill. A light or absent fill keeps the color of the theme.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function lectureInkOver(fill) {
  if (['accent', 'text', 'heading', 'muted'].includes(fill)) return 'var(--lecture-background)';
  if (fill[0] !== '#') return 'var(--lecture-text)';
  const [r, g, b] = [1, 3, 5].map(at => (parseInt(fill.slice(at, at + 2), 16) / 255) ** 2.2);
  return .2126 * r + .7152 * g + .0722 * b > .18 ? '#111111' : '#ffffff';
}
