import { emptyLectureForm, emptyLectureGap, keepLectureBlock, LECTURE_FORM_ROWS, lectureFormOf, lectureGapNames, lectureQuestionOf, lectureScriptStart, renameLectureInputs } from '../../assets/js/lecture/question-form.js';
import { testLectureScript } from '../../assets/js/lecture/question-test.js';
import { isLectureScripted, isLectureSealed, LECTURE_QUESTION_TYPES } from '../../assets/js/lecture/question.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { lectureLineBounds } from '../../assets/js/lecture/text-box.js';
import { toggleLectureMark } from '../../assets/js/lecture/text.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement, questionView } from './canvas.js';
import { applyListAction, createListKeys } from './list-keys.js';
import { saveLectureScript } from './script-vault.js';

const get = id => document.getElementById(id);
const GAP_TYPES = ['short', 'numeric', 'choice'];
const TOOLS = [['bold', 'strong'], ['italic', 'em'], ['sigma', 'equation'], ['list-ul', 'list'], ['image', 'image']];

/**
 * The window where the teacher writes a question, new or of the lesson, with the student's view beside it. `check(content)` returns the mistake that
 * the lesson would have with it, or nothing. `scripts` runs the script of a calculated question. `paint(host)` gives the theme of the slide. `readImage(file)` returns the source of an image.
 * `vault` (script-vault.js) opens the hidden script of a question, and hides it again.
 */
export function createQuestionDialog({ label, math, scripts, language, lessonLanguage, paint, check, readImage, vault }) {
  const dialog = get('question-dialog');
  const [fields, preview, note, wrong, use, file] = ['question-fields', 'question-preview', 'question-note', 'question-wrong', 'question-use', 'question-image'].map(get);
  let form = null;
  let done = null;
  let original = '';
  let editing = false;
  /** The text field that the buttons act on. */
  let used = null;
  let timer = null;
  /** The names of the parameters that the first line of the script has, and what stops the script that runs now. */
  let inputs = [];
  let running = null;
  /** A question with a problem in its script, that the teacher was told about and can use anyway. */
  let told = null;
  const comma = () => language() !== 'en';

  const at = path => path.split('.').slice(0, -1).reduce((owner, key) => owner[key], form);
  const keyOf = path => path.split('.').at(-1);
  const say = ({ code, detail, line }) => (line ? label('question-line').replace('{n}', line) : '') + label(`question-wrong-${code}`).replace('{detail}', () => detail ?? '');
  /** The hidden script that the password opened: `part` is the one of the file, that stays when its text does not change. */
  let held = null;
  const isScripted = () => ['calculated', 'calculated-choice', 'algorithm'].includes(form.type);
  /** A text shows all of its lines, up to a limit. */
  const grow = input => {
    input.style.height = 'auto';
    if (input.scrollHeight) input.style.height = `${Math.min(320, input.scrollHeight + input.offsetHeight - input.clientHeight)}px`;
  };

  function button(text, action, { icon = null, name = null } = {}) {
    const element = makeElement('button', '', icon ? undefined : text);
    element.type = 'button';
    if (icon) { element.append(strokeIcon(icon, { className: 'tool-icon' })); element.title = text; element.setAttribute('aria-label', text); }
    if (name) element.dataset.action = name;
    element.addEventListener('click', action);
    return element;
  }

  /** A field of the form, by its path. `text`: it takes the format of the texts of the lesson. */
  function field(title, path, { text = false, short = false, hint = '', hidden = false } = {}) {
    const line = makeElement('label', `window-field${short ? ' is-short' : ''}`);
    const input = makeElement(text ? 'textarea' : 'input');
    if (!text) input.type = 'text';
    input.dataset.field = path;
    input.value = at(path)[keyOf(path)];
    input.placeholder = hint;
    if (hidden) input.setAttribute('aria-label', title);
    else line.append(makeElement('span', '', title));
    if (text) {
      input.dataset.kind = 'box';
      input.rows = 1;
      const onList = createListKeys(input);
      input.addEventListener('focus', () => { used = input; });
      input.addEventListener('keydown', event => {
        if (onList(event)) return;
        const mark = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey ? { b: 'strong', i: 'em' }[event.key.toLowerCase()] : null;
        if (mark) { event.preventDefault(); act(mark); }
      });
      input.addEventListener('paste', event => {
        const image = [...event.clipboardData?.files ?? []].find(({ type }) => type.startsWith('image/'));
        if (image) { event.preventDefault(); used = input; void addImage(image); }
      });
    } else {
      input.autocomplete = 'off';
      input.spellcheck = false;
    }
    input.addEventListener('input', () => {
      at(path)[keyOf(path)] = input.value;
      if (text) grow(input);
      if (path === 'statement' && form.type === 'cloze') { showGaps(); fit(); }
      changed();
    });
    line.append(input);
    return line;
  }
  function flag(title, path, { redraw = false } = {}) {
    const line = makeElement('label', 'window-check');
    const box = makeElement('input');
    box.type = 'checkbox';
    box.dataset.field = path;
    box.checked = at(path)[keyOf(path)];
    box.addEventListener('change', () => { at(path)[keyOf(path)] = box.checked; if (redraw) draw(path); changed(); });
    line.append(box, title);
    return line;
  }
  function choice(title, path, options, { redraw = false } = {}) {
    const line = makeElement('label', 'window-field is-short');
    const select = makeElement('select');
    select.dataset.field = path;
    for (const [value, text] of options) select.add(new Option(text, value));
    select.value = at(path)[keyOf(path)];
    select.addEventListener('change', () => { at(path)[keyOf(path)] = select.value; if (redraw) draw(path); changed(); });
    line.append(makeElement('span', '', title), select);
    return line;
  }
  const section = (title, ...children) => {
    const element = makeElement('section', 'question-section');
    element.append(...(title ? [makeElement('h3', '', title)] : []), ...children);
    return element;
  };
  const row = (...children) => { const element = makeElement('div', 'window-row'); element.append(...children); return element; };
  /** What is not always needed stays closed, unless there is something in it. */
  const more = (title, open, ...children) => {
    const element = makeElement('details');
    element.open = open;
    element.append(makeElement('summary', '', title), ...children);
    return element;
  };
  const comment = path => more(label('question-comment'), !!at(path)[keyOf(path)], field(label('question-comment'), path, { text: true, hidden: true, hint: label('question-comment-hint') }));

  /** The rows of a list of the form, with the buttons to move, remove and add. `build(path, index)` returns the fields of one. */
  function list(path, build, { add, item, least = 1 }) {
    const name = keyOf(path);
    const values = at(path)[name];
    const redraw = focus => { draw(focus); changed(); };
    const element = makeElement('ol', 'question-rows');
    element.append(...values.map((_, index) => {
      const title = `${label(item)} ${index + 1}`;
      const line = makeElement('li');
      line.setAttribute('role', 'group');
      line.setAttribute('aria-label', title);
      const move = step => () => { values.splice(index + step, 0, ...values.splice(index, 1)); redraw(`${path}.${index + step}`); };
      const tools = makeElement('div', 'question-row-tools');
      const [up, down, remove] = [button(`${label('question-up')}: ${title}`, move(-1), { icon: 'chevron-up', name: 'up' }), button(`${label('question-down')}: ${title}`, move(1), { icon: 'chevron-down', name: 'down' }),
        button(`${label('question-remove')}: ${title}`, () => { values.splice(index, 1); redraw(`${path}.${Math.min(index, values.length - 1)}`); }, { icon: 'dismiss', name: 'remove' })];
      up.disabled = !index;
      down.disabled = index === values.length - 1;
      remove.disabled = values.length <= least;
      tools.append(up, down, remove);
      const body = makeElement('div', 'question-row');
      body.append(...build(`${path}.${index}`, index));
      line.append(body, tools);
      return line;
    }));
    const extra = button(label(add), () => { values.push(LECTURE_FORM_ROWS[name]()); redraw(`${path}.${values.length - 1}`); }, { name: 'add' });
    return [element, extra];
  }

  function optionRows(base, { several = true } = {}) {
    const owner = base ? form.gaps[base.split('.')[1]] : form;
    const flags = row(...(several ? [flag(label('question-multiple'), `${base}multiple`, { redraw: true })] : []), flag(label('question-shuffle'), `${base}shuffle`), flag(label('question-graded'), `${base}graded`, { redraw: true }));
    const build = path => {
      const parts = [];
      const line = makeElement('div', 'question-line');
      if (owner.graded) line.append(field('%', `${path}.grade`, { short: true, hint: '0' }));
      else {
        const right = makeElement('label', 'question-right-choice');
        const input = makeElement('input');
        input.type = owner.multiple && several ? 'checkbox' : 'radio';
        input.name = `question-right-${base}`;
        input.dataset.field = `${path}.right`;
        input.checked = at(`${path}.right`).right;
        input.addEventListener('change', () => {
          if (input.type === 'radio') for (const option of owner.options) option.right = false;
          at(`${path}.right`).right = input.checked;
          changed();
        });
        right.append(input, makeElement('span', '', label('question-right')));
        line.append(right);
      }
      line.append(field(label('question-option'), `${path}.text`, { text: true, hidden: true, hint: label('question-option') }));
      parts.push(line, comment(`${path}.feedback`));
      return parts;
    };
    // From grades to a single mark, the best one stays marked.
    if (!owner.graded && !(owner.multiple && several) && owner.options.filter(({ right }) => right).length > 1) {
      const first = owner.options.findIndex(({ right }) => right);
      owner.options.forEach((option, index) => { option.right = index === first; });
    }
    return [flags, ...(owner.graded ? [makeElement('p', 'hint', label(owner.multiple && several ? 'question-graded-many' : 'question-graded-one'))] : []), ...list(`${base}options`, build, { add: 'question-add-option', item: 'question-option', least: 2 })];
  }

  function unitRows(base) {
    const { units: owned } = at(`${base}units`);
    const unit = (path, index) => {
      const line = makeElement('div', 'question-line is-unit');
      line.append('1', field(`${label('question-unit')} ${index + 2}`, `${path}.name`, { short: true, hidden: true, hint: 'kHz' }), '=', field(label('question-unit-value'), `${path}.value`, { short: true, hidden: true, hint: '1000' }), makeElement('span', 'question-unit-main', owned.main));
      return [line];
    };
    const main = field(label('question-unit-main'), `${base}units.main`, { short: true, hint: 'Hz' });
    main.addEventListener('input', () => { for (const name of main.closest('.question-units').querySelectorAll('.question-unit-main')) name.textContent = owned.main; });
    const units = makeElement('div', 'question-units');
    units.append(main, ...list(`${base}units.others`, unit, { add: 'question-add-unit', item: 'question-unit', least: 0 }));
    return units;
  }

  function answerRows(base, numeric) {
    const worth = path => field(label('question-worth'), `${path}.grade`, { short: true });
    const build = path => {
      const line = makeElement('div', 'question-line is-fields');
      line.append(field(label('question-answer'), `${path}.value`, { short: numeric }));
      if (numeric) line.append(field(label('question-tolerance'), `${path}.tolerance`, { short: true }), field(label('question-percent'), `${path}.percent`, { short: true }));
      line.append(worth(path));
      return [line, comment(`${path}.feedback`)];
    };
    const rows = list(`${base}answers`, build, { add: 'question-add-answer', item: 'question-answer' });
    if (!numeric) return [flag(label('question-case'), `${base}matchCase`), ...rows, makeElement('p', 'hint', label('question-short-hint'))];
    return [...rows, makeElement('p', 'hint', label('question-numeric-hint')), unitRows(base)];
  }

  /** What a question with a script has: its values, the function and what the student answers. */
  function scriptRows() {
    // In an exercise the values are the inputs of the tests, and no text shows them.
    const algorithmic = form.type === 'algorithm';
    const values = path => {
      const line = makeElement('div', 'question-line is-fields is-values');
      const put = button(label('question-put'), () => {
        const { name } = at(`${path}.name`);
        const input = used?.isConnected ? used : fields.querySelector('[data-field="statement"]');
        if (!name.trim()) { fields.querySelector(`[data-field="${path}.name"]`).focus(); return; }
        const { value, selectionStart, selectionEnd } = input;
        const text = `{${name.trim()}}`;
        typed(input, `${value.slice(0, selectionStart)}${text}${value.slice(selectionEnd)}`, selectionStart + text.length);
      }, { name: 'put' });
      line.append(...['name', 'min', 'max', 'step'].map(key => field(label(`question-parameter-${key}`), `${path}.${key}`, { short: true })), ...(algorithmic ? [] : [put]));
      return [line];
    };
    const code = makeElement('textarea', 'question-script');
    code.dataset.field = 'script';
    code.value = form.script;
    code.spellcheck = false;
    code.wrap = 'off';
    code.setAttribute('aria-label', label('question-script'));
    code.setAttribute('aria-describedby', 'question-script-hint');
    code.addEventListener('input', () => { form.script = code.value; grow(code); changed(); });
    const hint = makeElement('p', 'hint', label({ calculated: 'question-script-hint', 'calculated-choice': 'question-script-options', algorithm: 'question-script-algorithm' }[form.type]));
    hint.id = 'question-script-hint';
    const answer = (path, index) => {
      const line = makeElement('div', 'question-line is-fields');
      line.append(field(label('question-tolerance'), `${path}.tolerance`, { short: true }), field(label('question-percent'), `${path}.percent`, { short: true }));
      if (algorithmic) return [line];
      return [field(label(form.fields.length > 1 ? 'question-field' : 'question-field-one'), `${path}.label`, { text: true, hint: label('question-field-hint') }), line, unitRows(`${path}.`)];
    };
    const start = () => {
      const element = makeElement('textarea', 'question-script');
      element.dataset.field = 'starter';
      element.value = form.starter;
      element.spellcheck = false;
      element.wrap = 'off';
      element.rows = 3;
      element.setAttribute('aria-label', label('question-starter'));
      element.placeholder = label('question-starter-hint');
      element.addEventListener('input', () => { form.starter = element.value; grow(element); changed(); });
      return element;
    };
    const known = section(label(algorithmic ? 'question-inputs' : 'question-parameters'), ...list('parameters', values, { add: 'question-add-parameter', item: 'question-parameter' }), makeElement('p', 'hint', label(algorithmic ? 'question-inputs-hint' : 'question-parameters-hint')));
    // The function depends on the parameters, and only the password opens it.
    if (form.sealed) for (const control of known.querySelectorAll('input, button:not([data-action="put"])')) control.disabled = true;
    const sealed = [makeElement('p', 'hint question-sealed', label('question-sealed')), button(label('question-unlock'), unlock, { name: 'unlock' })];
    const tools = makeElement('div', 'question-script-tools');
    tools.append(button(label('question-import-script'), () => scriptFile.click(), { name: 'import-script' }), button(label('question-export-script'), () => saveLectureScript(form.script, form.title.trim().replace(/[^\p{L}\p{N} ._-]+/gu, '') || 'resposta'), { name: 'export-script' }));
    // Until the question is saved, the student runs the other copy.
    const other = held && !held.part ? [makeElement('p', 'math-error question-copies', label('question-copies'))] : [];
    for (const note of other) note.setAttribute('role', 'alert');
    const kept = vault.locked ? [makeElement('p', 'hint question-locked', label('question-locked'))] : [];
    return [
      known, form.sealed ? section(label('question-script'), ...sealed) : section(label('question-script'), ...other, code, hint, ...kept, tools),
      ...(algorithmic ? [
        section(label('question-outputs'), ...list('fields', answer, { add: 'question-add-output', item: 'question-output' }), makeElement('p', 'hint', label('question-outputs-hint'))),
        section('', row(field(label('question-cases'), 'cases', { short: true }), choice(label('question-report'), 'report', ['case', 'result'].map(value => [value, label(`question-report-${value}`)])))),
        section(label('question-starter'), start()),
      ] : []),
      ...(algorithmic ? [] : [form.type === 'calculated' ? section(label('question-fields'), ...list('fields', answer, { add: 'question-add-field', item: 'question-field' }))
        : section(label('question-options'), row(field(label('question-unit'), 'unit', { short: true, hint: 'Hz' }), field(label('question-digits'), 'digits', { short: true })))]),
    ];
  }
  const scriptFile = makeElement('input');
  scriptFile.type = 'file';
  scriptFile.accept = '.evls,.m,.txt';
  scriptFile.id = 'question-script-file';
  scriptFile.hidden = true;
  dialog.append(scriptFile);
  scriptFile.addEventListener('change', async () => {
    const [chosen] = scriptFile.files;
    const session = form;
    scriptFile.value = '';
    if (!chosen) return;
    const text = chosen.size <= 65536 ? await chosen.text().catch(() => null) : null;
    const code = fields.querySelector('[data-field="script"]');
    if (form !== session || !code) return;
    if (!text?.trim() || /[\0\uFFFD]/.test(text)) { wrong.textContent = label('question-import-wrong'); return; }
    typed(code, text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), 0);
  });
  /** Puts the script that the password opens in the fields. The form starts from it, as if the file had it. */
  function reveal(target, { source, same }) {
    // With two copies that differ, the one that is seen goes to the student too.
    held = { source, part: same ? target.sealed : null };
    target.sealed = null;
    target.script = source;
  }
  async function unlock() {
    const session = form;
    if (!await vault.ask() || form !== session) return;
    const read = await vault.read({ tag: 'div', attrs: { 'data-role': 'question', 'data-question': form.type }, children: [form.sealed] });
    if (!read || form !== session || !form.sealed) return;
    const first = JSON.parse(original);
    reveal(form, read);
    original = read.same ? JSON.stringify({ ...first, sealed: null, script: read.source }) : '';
    inputs = inputsOf();
    draw('script');
    changed();
  }
  const inputsOf = () => form.parameters.map(({ name }) => name.trim()).filter(Boolean);
  /** The first line of the script follows the list of the parameters, while it is the one that the list had. */
  function followInputs() {
    const names = inputsOf();
    if (!isScripted() || names.join() === inputs.join()) return;
    form.script = renameLectureInputs(form.script, inputs, names);
    inputs = names;
    const code = fields.querySelector('[data-field="script"]');
    if (code && code.value !== form.script) code.value = form.script;
  }

  const gapPlace = makeElement('div');
  let gapNames = '';
  /** One group of fields for each blank of the statement. What was written for one that left it comes back with it. */
  function showGaps(force = false) {
    const names = lectureGapNames(form.statement);
    if (!force && names.join() === gapNames) return;
    gapNames = names.join();
    gapPlace.replaceChildren(...names.map((name, index) => {
      form.gaps[name] ??= emptyLectureGap();
      const gap = form.gaps[name];
      const base = `gaps.${name}.`;
      const group = makeElement('fieldset', 'question-gap');
      group.append(makeElement('legend', '', `${label('question-gap')} ${index + 1} · ${name}`),
        row(choice(label('question-type'), `${base}type`, GAP_TYPES.map(type => [type, label(`question-${type}`)]), { redraw: true }), field(label('question-weight'), `${base}weight`, { short: true })),
        ...(gap.type === 'choice' ? optionRows(base, { several: false }) : answerRows(base, gap.type === 'numeric')));
      return group;
    }), ...(names.length ? [] : [makeElement('p', 'hint', label('question-gap-hint'))]));
  }

  function body() {
    const { type } = form;
    if (type === 'choice') return [section(label('question-options'), ...optionRows(''))];
    if (type === 'truefalse') {
      const truth = ['true', 'false'].map(value => {
        const line = makeElement('label', 'window-check');
        const input = makeElement('input');
        input.type = 'radio';
        input.name = 'question-truth';
        input.dataset.field = value === 'true' ? 'answer' : 'answer-false';
        input.checked = form.answer === value;
        input.addEventListener('change', () => { form.answer = value; changed(); });
        line.append(input, label(`question-${value}`));
        return line;
      });
      return [section(label('question-answer'), row(...truth))];
    }
    if (type === 'numeric' || type === 'short') return [section(label('question-answers'), ...answerRows('', type === 'numeric'))];
    if (type === 'matching') {
      const build = path => {
        const line = makeElement('div', 'question-line is-pair');
        line.append(field(label('question-left'), `${path}.left`, { text: true, hidden: true, hint: label('question-left') }), makeElement('span', '', '↔'), field(label('question-matched'), `${path}.right`, { text: true, hidden: true, hint: label('question-matched') }));
        return [line];
      };
      return [section(label('question-pairs'), flag(label('question-shuffle'), 'shuffle'), ...list('pairs', build, { add: 'question-add-pair', item: 'question-pair', least: 2 }), makeElement('p', 'hint', label('question-pairs-hint')))];
    }
    if (isScripted()) return scriptRows();
    if (type === 'cloze') { showGaps(true); return [section(label('question-gaps'), gapPlace)]; }
    const criterion = path => {
      const line = makeElement('div', 'question-line is-criterion');
      line.append(field(label('question-criterion'), `${path}.text`, { text: true, hidden: true, hint: label('question-criterion-text') }), field(label('question-criterion-points'), `${path}.points`, { short: true }));
      return [line];
    };
    return [section('', field(label('question-lines'), 'lines', { short: true })),
      section(label('question-rubric'), ...list('rubric', criterion, { add: 'question-add-criterion', item: 'question-criterion', least: 0 }), makeElement('p', 'hint', label('question-rubric-hint')))];
  }

  const fit = () => { for (const input of fields.querySelectorAll('textarea')) grow(input); };
  // A text inside of what was closed has no size until it opens.
  fields.addEventListener('toggle', fit, true);

  /** Draws the fields again, and gives the focus to the one of `focus`, or to the first inside of it. */
  function draw(focus = null) {
    const { type } = form;
    const opened = new Set([...fields.querySelectorAll('details[data-part][open]')].map(({ dataset }) => dataset.part));
    const top = dialog.scrollTop;
    used = null;
    const parts = [
      section('', field(label('question-statement'), 'statement', { text: true, hint: label('question-statement-hint') })),
      ...body(),
      section(label('question-solution-title'), field(label('question-solution-title'), 'solution', { text: true, hidden: true, hint: label(type === 'essay' ? 'question-essay-hint' : 'question-solution-hint') })),
    ];
    if (type !== 'essay') {
      const moments = ['correct', ...(['truefalse', 'algorithm'].includes(type) ? [] : ['partial']), 'incorrect'];
      const hints = more(label('question-hints-title'), form.hints.length > 0 || opened.has('hints'), makeElement('p', 'hint', label('question-hints-hint')),
        ...list('hints', path => [field(label('question-one-hint'), path, { text: true, hidden: true, hint: label('question-one-hint') })], { add: 'question-add-hint', item: 'question-one-hint', least: 0 }));
      hints.dataset.part = 'hints';
      const options = more(label('question-more'), opened.has('more') || !!form.attempts || form.reveal !== 'done' || !['', '1'].includes(form.points) || !['', '0'].includes(form.penalty) || moments.some(moment => form.feedback[moment]),
        row(field(label('question-attempts-title'), 'attempts', { short: true, hint: label('question-attempts-hint') }), choice(label('question-reveal'), 'reveal', ['done', 'check', 'never'].map(value => [value, label(`question-reveal-${value}`)]))),
        row(field(label('question-points'), 'points', { short: true, hint: '1' }), field(label('question-penalty'), 'penalty', { short: true, hint: '0' })), makeElement('p', 'hint', label('question-points-hint')),
        ...moments.map(moment => field(label(`question-when-${moment}`), `feedback.${moment}`, { text: true })));
      options.dataset.part = 'more';
      parts.push(hints, options);
    }
    fields.replaceChildren(...parts);
    fit();
    dialog.scrollTop = top;
    if (!focus) return;
    const target = fields.querySelector(`[data-field="${focus}"]`) ?? [...fields.querySelectorAll('[data-field]')].find(({ dataset }) => dataset.field.startsWith(`${focus}.`) && !/\.(?:right|feedback)$/.test(dataset.field));
    target?.focus();
  }

  function drawMath() {
    for (const element of preview.querySelectorAll('code[data-math]:not([data-drawn])')) {
      const equation = { latex: element.textContent, mode: element.dataset.math };
      if (!equation.latex.trim()) continue;
      const put = result => {
        if (result.svg) { if (element.isConnected && !element.dataset.drawn) placeLectureMath(element, result); }
        else if (result.error && element.isConnected) note.textContent = `LaTeX: ${result.error}`;
      };
      // What was drawn before comes at once, so that the preview does not blink while the teacher writes.
      const ready = math.get(equation.latex, equation.mode);
      if (ready) put(ready);
      else void math.request(equation).then(put);
    }
  }
  async function show() {
    timer = null;
    const result = lectureQuestionOf(form);
    note.textContent = result.content ? '' : say(result);
    preview.toggleAttribute('data-old', !result.content);
    if (!result.content) return;
    if (isLectureScripted(result.content)) {
      // A script that is still being written does not go to the preview.
      const problem = await tryScript(result.content, 20);
      if (problem === undefined) return;
      note.textContent = problem ? say(problem) : '';
      preview.toggleAttribute('data-old', !!problem);
      if (problem) return;
    }
    preview.replaceChildren(questionView(result.content, label, { still: false, scripts }));
    drawMath();
  }
  /** Runs the script for so many sets of values. Returns what is wrong or null, or undefined when something else took its place. */
  async function tryScript(content, count) {
    running?.abort();
    const own = running = new AbortController();
    try { return await testLectureScript(content, scripts, { lang: language(), count, signal: own.signal }); } catch (error) {
      if (error.kind !== 'stopped') throw error;
      return undefined;
    } finally { if (running === own) running = null; }
  }
  function changed() {
    followInputs();
    running?.abort();
    told = null;
    use.disabled = false;
    use.textContent = label(editing ? 'question-use' : 'question-insert');
    wrong.textContent = '';
    for (const element of fields.querySelectorAll('[aria-invalid]')) element.removeAttribute('aria-invalid');
    clearTimeout(timer);
    timer = setTimeout(show, isScripted() ? 600 : 250);
  }

  function typed(input, value, start, end = start) {
    input.focus();
    input.value = value;
    input.setSelectionRange(start, end);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  /** Puts a block in a line of its own, where the caret is. `select`: the part of it that stays selected. */
  function putLine(input, text, [from, to]) {
    const { value, selectionEnd } = input;
    const before = value.slice(0, selectionEnd);
    const after = value.slice(selectionEnd);
    const start = before.length + (before && !before.endsWith('\n') ? 1 : 0);
    typed(input, `${before}${start > before.length ? '\n' : ''}${text}${after && !after.startsWith('\n') ? '\n' : ''}${after}`, start + from, start + to);
  }
  async function addImage(image) {
    const input = used ?? fields.querySelector('[data-field="statement"]');
    const session = form;
    try {
      const { src } = await readImage(image);
      if (form !== session || !input.isConnected) return;
      // The description is what is missing: it stays selected, to be written.
      putLine(input, keepLectureBlock(form.kept, { tag: 'img', attrs: { src, alt: label('question-image-alt') }, children: [] }), [2, 2 + label('question-image-alt').length]);
    } catch (error) { if (form === session) wrong.textContent = `${label('error-image')} ${error.message ?? ''}`.trim(); }
  }
  function act(name) {
    const input = used?.isConnected ? used : fields.querySelector('[data-field="statement"]');
    const { value, selectionStart: start, selectionEnd: end } = input;
    if (name === 'strong' || name === 'em') {
      const next = toggleLectureMark(value, start, end, name, { bounds: lectureLineBounds, word: label('format-word') });
      typed(input, next.value, next.start, next.end);
    } else if (name === 'equation') {
      const chosen = value.slice(start, end) || 'x^2';
      typed(input, `${value.slice(0, start)}$${chosen}$${value.slice(end)}`, start + 1, start + 1 + chosen.length);
    } else if (name === 'list') { input.focus(); applyListAction(input, 'ul'); } else if (name === 'image') { used = input; file.click(); }
  }
  function addGap() {
    const input = fields.querySelector('[data-field="statement"]');
    const { value, selectionStart: start, selectionEnd: end } = input;
    let number = 1;
    while (Object.hasOwn(form.gaps, `lacuna-${number}`) || value.includes(`[[lacuna-${number}]]`)) number++;
    const name = `lacuna-${number}`;
    // The chosen words leave the text and become the answer.
    const chosen = value.slice(start, end).trim();
    form.gaps[name] = emptyLectureGap();
    if (chosen && !/[\n[\]$`]/.test(chosen)) form.gaps[name].answers[0].value = chosen.replaceAll('*', '\\*');
    const place = end - (value.slice(start, end).length - value.slice(start, end).trimEnd().length);
    typed(input, `${value.slice(0, start)}[[${name}]]${value.slice(chosen ? place : end)}`, start + name.length + 4);
  }

  const bar = get('question-tools');
  for (const [icon, name] of TOOLS) bar.append(button('', () => act(name), { icon, name }));
  bar.append(button('', addGap, { name: 'gap' }));
  // The field keeps its caret.
  bar.addEventListener('pointerdown', event => event.preventDefault());

  function close() {
    clearTimeout(timer);
    running?.abort();
    use.disabled = false;
    done = null;
    preview.replaceChildren();
    fields.replaceChildren();
    form = used = held = null;
    dialog.close();
  }
  const cancel = () => { if (JSON.stringify(form) === original || window.confirm(label('question-discard'))) close(); };
  dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
  get('question-cancel').addEventListener('click', cancel);
  file.addEventListener('change', () => { const [image] = file.files; file.value = ''; if (image) void addImage(image); });

  async function confirm() {
    if (use.disabled) return;
    // Written again without a change, the question could still differ in its signs, and the answers kept by the students would be of another one.
    if (editing && JSON.stringify(form) === original) { close(); return; }
    const result = lectureQuestionOf(form);
    const mistake = result.content && check(result.content);
    if (!result.content || mistake) {
      wrong.textContent = mistake ? `${label('question-wrong-other')} ${mistake.message}` : say(result);
      const target = result.field && fields.querySelector(`[data-field="${result.field}"]`);
      for (let owner = target?.closest('details'); owner; owner = owner.parentElement.closest('details')) owner.open = true;
      target?.setAttribute('aria-invalid', 'true');
      target?.focus();
      target?.scrollIntoView({ block: 'center' });
      return;
    }
    if (isLectureScripted(result.content) && told !== JSON.stringify(form)) {
      clearTimeout(timer);
      note.textContent = label('question-testing');
      use.disabled = true;
      const problem = await tryScript(result.content, 200);
      // The teacher went on writing, or closed the window.
      if (problem === undefined) return;
      use.disabled = false;
      note.textContent = '';
      if (problem) {
        wrong.textContent = say(problem);
        told = JSON.stringify(form);
        use.textContent = label('question-anyway');
        const code = fields.querySelector('[data-field="script"]');
        if (code && problem.code !== 'script-engine') {
          code.setAttribute('aria-invalid', 'true');
          code.focus();
          if (problem.line) selectLine(code, problem.line);
        }
        return;
      }
    }
    const callback = done;
    let { content } = result;
    if (isLectureScripted(content) && !form.sealed) {
      if (held?.part && held.source === form.script) content = { ...content, children: content.children.map(child => (child.attrs['data-part'] === 'script' ? held.part : child)) };
      else content = await vault.protect(content);
      // The password was not given, or the window closed.
      if (!content || done !== callback) return;
    }
    close();
    callback(content);
  }
  function selectLine(code, line) {
    const lines = code.value.split('\n');
    const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    code.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  }
  use.addEventListener('click', confirm);
  dialog.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); confirm(); } });

  const kind = get('question-kind');
  kind.addEventListener('change', () => {
    // The statement, the solution and the hints stay. What the other type had is still there when it comes back.
    const before = form.type;
    form.type = kind.value;
    if (isScripted()) {
      // An example that works, unless the teacher already wrote one.
      const names = inputsOf();
      if (!form.script.trim() || form.script === lectureScriptStart(before, names, lessonLanguage())) form.script = lectureScriptStart(form.type, names, lessonLanguage());
      inputs = names;
    }
    bar.querySelector('[data-action="gap"]').hidden = form.type !== 'cloze';
    draw();
    changed();
  });

  return {
    /** `content` is the question to change, or null for a new one. `use(content)` receives the result. */
    async open(content, callback) {
      const read = content && isLectureSealed(content) ? await vault.read(content) : null;
      if (dialog.open) return;
      form = content ? lectureFormOf(content, { comma: comma() }) : emptyLectureForm();
      held = null;
      if (read) reveal(form, read);
      original = read && !read.same ? '' : JSON.stringify(form);
      done = callback;
      editing = !!content;
      inputs = inputsOf();
      told = null;
      get('question-title').textContent = label(content ? 'question-edit' : 'add-question');
      use.textContent = label(content ? 'question-use' : 'question-insert');
      kind.replaceChildren(...LECTURE_QUESTION_TYPES.map(type => new Option(label(`question-${type}`), type)));
      kind.value = form.type;
      const names = { strong: 'format-strong', em: 'format-em', equation: 'format-math', list: 'add-list', image: 'add-image' };
      for (const [name, key] of Object.entries(names)) { const tool = bar.querySelector(`[data-action="${name}"]`); tool.title = label(key); tool.setAttribute('aria-label', label(key)); }
      const gap = bar.querySelector('[data-action="gap"]');
      gap.textContent = label('question-add-gap');
      gap.hidden = form.type !== 'cloze';
      wrong.textContent = note.textContent = '';
      preview.lang = lessonLanguage();
      paint(preview.parentElement);
      draw();
      dialog.showModal();
      fit();
      dialog.scrollTop = 0;
      void show();
      fields.querySelector('[data-field="statement"]').focus({ preventScroll: true });
    },
  };
}
