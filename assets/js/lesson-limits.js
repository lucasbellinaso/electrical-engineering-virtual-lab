// Limits that the teacher gives to the numeric controls of an application in a lesson: "buffer=10:40:5 mean=1:8", with the name of
// the control and its minimum, maximum and step. What is missing stays as in the application. See docs/EEVL-LECTURE-L5.md.

const NUMBER = '-?\\d{1,12}(?:\\.\\d{1,6})?';
const LIMIT = new RegExp(`^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)=(${NUMBER})?:(${NUMBER})?(?::(${NUMBER}))?$`);

/** { name: { min, max, step } }, with only what was given, or null when the text is not a list of limits. */
export function parseLimits(text) {
  const limits = {};
  for (const item of text.split(' ')) {
    const [, name, ...numbers] = LIMIT.exec(item) ?? [];
    if (!name || Object.hasOwn(limits, name)) return null;
    const limit = Object.fromEntries(['min', 'max', 'step'].flatMap((key, i) => numbers[i] === undefined ? [] : [[key, Number(numbers[i])]]));
    if (!Object.keys(limit).length || limit.min >= limit.max || limit.step <= 0) return null;
    limits[name] = limit;
  }
  return limits;
}

export const formatLimits = limits => Object.entries(limits)
  .map(([name, { min = '', max = '', step }]) => `${name}=${min}:${max}${step === undefined ? '' : `:${step}`}`).join(' ');

/**
 * The limits of the teacher inside what the field of the application accepts: numbers that its own steps reach from its minimum, and a
 * step that is a multiple of its own. What is missing is the one of the field. null when no range is left.
 */
export function limitWithin({ min, max, step }, limit) {
  const clean = value => Number(value.toPrecision(12));
  const range = { min, max, step };
  if (limit.min !== undefined) range.min = Math.max(min, clean(min + Math.ceil((limit.min - min) / step - 1e-6) * step));
  if (limit.max !== undefined) range.max = Math.min(max, clean(min + Math.floor((limit.max - min) / step + 1e-6) * step));
  if (range.min >= range.max) return null;
  if (limit.step !== undefined) {
    const own = clean(Math.max(1, Math.ceil(limit.step / step - 1e-6)) * step);
    if (own <= range.max - range.min) range.step = own;
  }
  return range;
}

/** The nearest value inside the limits. The steps count from the minimum, as in the fields of a page. */
export function fitLimit(value, { min, max, step }) {
  const inside = Math.min(max, Math.max(min, value));
  if (!step) return inside;
  const steps = Math.min(Math.round((inside - min) / step), Math.floor((max - min) / step + 1e-9));
  return Number((min + steps * step).toPrecision(12));
}
