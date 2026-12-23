// Lecture themes: structured data, independent of the DOM and of the editor.
// A theme is { base?, ...tokens }. Layers go from the least to the most specific.

export const LECTURE_THEME_COLORS = Object.freeze(['background', 'surface', 'text', 'muted', 'heading', 'accent', 'line']);
export const LECTURE_THEME_FONTS = Object.freeze({
  sans: 'system-ui, "Segoe UI", "Liberation Sans", Arial, sans-serif',
  serif: 'Cambria, Georgia, "Liberation Serif", "Times New Roman", serif',
  mono: 'ui-monospace, "DejaVu Sans Mono", "Liberation Mono", Consolas, monospace',
});
export const LECTURE_THEME_RANGES = Object.freeze({ size: Object.freeze([16, 36]), spacing: Object.freeze([0, 40]) });
export const LECTURE_THEME_FIELDS = Object.freeze(['base', ...LECTURE_THEME_COLORS, 'font', ...Object.keys(LECTURE_THEME_RANGES), 'image']);
/** Value of `image` that hides the background image of the layer below. */
export const LECTURE_NO_IMAGE = 'none';

const preset = (colors, font = 'sans') => Object.freeze({
  ...Object.fromEntries(LECTURE_THEME_COLORS.map((name, index) => [name, colors[index]])), font, size: 21, spacing: 10,
});
export const LECTURE_THEMES = Object.freeze({
  'eevl-light': preset(['#ffffff', '#eaf1f9', '#1e2c40', '#415871', '#163553', '#185d9e', '#c7d5e4']),
  'eevl-dark': preset(['#101c25', '#1c303e', '#e7f0f5', '#afc2cf', '#ffffff', '#78beee', '#496474']),
  board: preset(['#173a2f', '#22493c', '#f2f5ec', '#c3d5c9', '#ffe9a3', '#9fdcff', '#5c8573']),
  paper: preset(['#fbf7ee', '#f0e8d8', '#2e2822', '#615548', '#5b2c1b', '#8a3b12', '#cfc1a8'], 'serif'),
});
export const LECTURE_DEFAULT_THEME = 'eevl-light';

const COLOR = /^#[0-9a-f]{6}$/;
const NUMBER = /^\d+$/;
const IMAGE_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Returns null for a valid theme or { field, message } for the first problem. */
export function lectureThemeProblem(theme) {
  const problem = (field, message) => ({ field, message });
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return problem('', 'O tema precisa ser um objeto.');
  const fields = Object.keys(theme);
  if (!fields.length) return problem('', 'O tema precisa de ao menos um campo.');
  for (const field of fields) {
    const value = theme[field];
    if (!LECTURE_THEME_FIELDS.includes(field)) return problem(field, `Campo de tema não aceito: ${field}.`);
    if (field === 'base') {
      if (typeof value !== 'string' || !Object.hasOwn(LECTURE_THEMES, value)) {
        return problem(field, `Tema de base desconhecido. Use ${Object.keys(LECTURE_THEMES).join(', ')}.`);
      }
    } else if (field === 'font') {
      if (typeof value !== 'string' || !Object.hasOwn(LECTURE_THEME_FONTS, value)) {
        return problem(field, `Use uma fonte local: ${Object.keys(LECTURE_THEME_FONTS).join(', ')}.`);
      }
    } else if (field === 'image') {
      // Only the id of an image of the lesson. No address or CSS is accepted here.
      if (typeof value !== 'string' || value.length > 80 || !IMAGE_ID.test(value)) {
        return problem(field, `Use o identificador de uma imagem de fundo da aula ou ${LECTURE_NO_IMAGE}.`);
      }
    } else if (Object.hasOwn(LECTURE_THEME_RANGES, field)) {
      const [low, high] = LECTURE_THEME_RANGES[field];
      if (!Number.isSafeInteger(value) || value < low || value > high) return problem(field, `Use um inteiro de ${low} a ${high}.`);
    } else if (typeof value !== 'string' || !COLOR.test(value)) return problem(field, 'Use uma cor no formato #rrggbb.');
  }
  return null;
}

/** Converts textual values, as found in HTML attributes. Validation stays in lectureThemeProblem. */
export function lectureThemeFromText(entries) {
  return Object.fromEntries(Object.entries(entries).map(([field, value]) => {
    if (Object.hasOwn(LECTURE_THEME_RANGES, field)) return [field, NUMBER.test(value) ? Number(value) : value];
    return [field, LECTURE_THEME_COLORS.includes(field) ? value.toLowerCase() : value];
  }));
}

/** Joins layers in compact form. A layer with a base replaces everything below it. */
export function combineLectureThemes(layers) {
  let result = {};
  for (const layer of layers) {
    if (!layer) continue;
    const problem = lectureThemeProblem(layer);
    if (problem) throw new TypeError(`${problem.field}: ${problem.message}`);
    result = Object.hasOwn(layer, 'base') ? { ...layer } : { ...result, ...layer };
  }
  return result;
}

/** Resolves layers (platform, person, course, lesson, slide) to a complete set of tokens. */
export function resolveLectureTheme(layers) {
  const { base = LECTURE_DEFAULT_THEME, ...changes } = combineLectureThemes(layers);
  const theme = { base, ...LECTURE_THEMES[base], ...changes };
  return { ...theme, scheme: luminance(theme.background) < 0.18 ? 'dark' : 'light' };
}

// Relative luminance and contrast ratio, WCAG 2.x.
function luminance(color) {
  const [r, g, b] = [1, 3, 5].map(at => {
    const channel = parseInt(color.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function lectureContrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const TEXT_PAIRS = ['text', 'muted', 'accent', 'heading'].flatMap(front => ['background', 'surface'].map(back => [front, back]))
  .filter(([front, back]) => front !== 'heading' || back === 'background');

/** Pairs below the AA ratio for normal text (4.5:1). */
export function lectureThemeContrastIssues(theme, minimum = 4.5) {
  return TEXT_PAIRS.map(([front, back]) => ({ front, back, ratio: lectureContrast(theme[front], theme[back]) }))
    .filter(({ ratio }) => ratio < minimum);
}

/** Custom properties used by the editor stage and by the saved HTML. */
export function lectureThemeProperties(theme) {
  return {
    ...Object.fromEntries(LECTURE_THEME_COLORS.map(name => [`--lecture-${name}`, theme[name]])),
    '--lecture-font': LECTURE_THEME_FONTS[theme.font],
    '--lecture-size': `${theme.size}px`,
    '--lecture-spacing': `${theme.spacing}px`,
    'color-scheme': theme.scheme,
  };
}

const SERIES = Object.freeze({
  light: Object.freeze(['#1264a2', '#b5460f', '#25765c', '#8a3fa0', '#a32638', '#5b6470']),
  dark: Object.freeze(['#78beee', '#f2a65a', '#82d5b1', '#d7a6ea', '#ff9a9a', '#c4ced6']),
});

/** Plain data for embedded components: scheme, shared EEVL tokens and series colors. */
export function lectureComponentTheme(theme) {
  return {
    version: 1,
    scheme: theme.scheme,
    tokens: {
      '--bg': theme.background, '--paper': theme.background, '--soft': theme.surface, '--ink': theme.text,
      '--muted': theme.muted, '--line': theme.line, '--blue': theme.accent, '--blue-soft': theme.surface,
    },
    series: [...SERIES[theme.scheme]],
    font: LECTURE_THEME_FONTS[theme.font],
  };
}

const DOCUMENT_RULES = `body { margin: 0; }
main { min-height: 100vh; box-sizing: border-box; }
main, section { background: var(--lecture-background); color: var(--lecture-text); font: var(--lecture-size)/1.4 var(--lecture-font); }
main > h1, section { padding: 1.2em max(1em, calc((100% - 60rem) / 2)); margin: 0; }
section { border-top: 1px solid var(--lecture-line); overflow-wrap: anywhere; }
section > * { margin: 0 0 var(--lecture-spacing); }
section > div > * { margin: 0; }
h1, h2, h3 { color: var(--lecture-heading); line-height: 1.2; }
a { color: var(--lecture-accent); }
pre, th { background: var(--lecture-surface); }
pre { padding: .4em; border: 1px solid var(--lecture-line); white-space: pre-wrap; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid var(--lecture-line); padding: .3em .45em; text-align: start; }
blockquote { border-inline-start: 4px solid var(--lecture-line); padding-inline-start: .5em; }
blockquote, figcaption, caption { color: var(--lecture-muted); }
code[data-number]:not([data-number=""])::after { content: " " attr(data-number); }
img { max-width: 100%; height: auto; }`;

/** Style derived from the lesson and slide themes. Without a declared theme it is empty, or the default one with `always`. */
export function lectureThemeStylesheet({ theme, slides }, always = false) {
  if (!always && !theme && !slides.some(slide => slide.theme)) return '';
  const rule = (selector, layers) => `${selector} { ${Object.entries(lectureThemeProperties(resolveLectureTheme(layers)))
    .map(([name, value]) => `${name}: ${value};`).join(' ')} }`;
  return [rule('main', [theme]), ...slides.filter(slide => slide.theme)
    .map(slide => rule(`#${slide.id}`, [theme, slide.theme])), DOCUMENT_RULES].join('\n');
}

const FILE_FORMAT = 'eevl-lecture-theme';

/** A theme file has no images: the background image belongs to the lesson and is left out. */
export function serializeLectureTheme(name, theme) {
  const problem = lectureThemeProblem(theme);
  if (problem) throw new TypeError(`${problem.field}: ${problem.message}`);
  const ordered = Object.fromEntries(LECTURE_THEME_FIELDS.filter(field => field !== 'image' && Object.hasOwn(theme, field)).map(field => [field, theme[field]]));
  return `${JSON.stringify({ format: FILE_FORMAT, version: 1, name, theme: ordered }, null, 2)}\n`;
}

export function parseLectureTheme(source) {
  const data = JSON.parse(source);
  if (data?.format !== FILE_FORMAT || data.version !== 1 || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 200 ||
    Object.keys(data).some(key => !['format', 'version', 'name', 'theme'].includes(key))) {
    throw new TypeError(`Esperado um arquivo ${FILE_FORMAT}, versão 1.`);
  }
  const problem = lectureThemeProblem(data.theme);
  if (problem) throw new TypeError(`${problem.field}: ${problem.message}`);
  if (Object.hasOwn(data.theme, 'image')) throw new TypeError('image: Um arquivo de tema não tem imagem de fundo.');
  return { name: data.name, theme: data.theme };
}
