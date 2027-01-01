// Checks the answers of a student to the questions of a lesson. No DOM here. See docs/EEVL-LECTURE-QUESTIONS.md.

/**
 * Everything is inside one function because its source is embedded in the saved lesson: it must not use anything outside its own body.
 * A question comes as { tag, attrs, children }, already valid.
 */
export function createLectureAnswers() {
  const part = (node, name) => node.children.find(child => child.attrs?.['data-part'] === name);
  const within = (value, low, high) => Math.min(high, Math.max(low, value));

  /** Reads a number as a student writes it: { value }, or { problem } with 'empty', 'separators', 'format' or 'range'. */
  function readNumber(text) {
    const source = String(text ?? '').trim().replace(/[−–]/g, '-');
    if (!source) return { problem: 'empty' };
    if (/^[+-]?\d*[.,]\d*[.,][\d.,]*/.test(source)) return { problem: 'separators' };
    const [, digits, power] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))(?:(?:e|\s*[x×·*]\s*10\s*\^\s*)([+-]?\d+))?$/i.exec(source) ?? [];
    if (digits === undefined) return { problem: 'format' };
    const value = Number(`${digits.replace(',', '.')}e${power ?? 0}`);
    // A power that is out of reach would become zero or infinity, and be compared as if the student had written it.
    if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(digits))) return { problem: 'range' };
    return { value: value || 0 };
  }

  /** The small addition is for the rounding of the computer: without it, 1.01 would be out of 1 ± 0.01. */
  function acceptsNumber(value, { value: wanted, absolute = 0, relative = 0 }) {
    // Near the largest number both sides would become infinite, and equal. A power of two only changes the exponent.
    const scale = Math.max(Math.abs(value), Math.abs(wanted), absolute) > 1e300 ? 2 ** -16 : 1;
    const [given, right] = [value * scale, wanted * scale];
    const tolerance = Math.max(absolute * scale, relative * Math.abs(right));
    return Math.abs(given - right) <= tolerance + 4 * Number.EPSILON * Math.max(Math.abs(given), Math.abs(right), tolerance);
  }

  const plain = (text, matchCase) => {
    const clean = String(text ?? '').normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().replace(/\s+/g, ' ');
    return matchCase ? clean : clean.toLowerCase();
  };
  /** `*` is any text, and `\*` an asterisk. The pieces are looked for in order, without a regular expression that could take forever. */
  function acceptsText(text, wanted, matchCase = false) {
    const pieces = [''];
    for (const [sign] of plain(wanted, matchCase).matchAll(/\\\*|[^]/g)) {
      if (sign === '*') pieces.push('');
      else pieces[pieces.length - 1] += sign === '\\*' ? '*' : sign;
    }
    const source = plain(text, matchCase);
    if (pieces.length === 1) return source === pieces[0];
    const last = pieces.pop();
    const first = pieces.shift();
    if (source.length < first.length + last.length || !source.startsWith(first) || !source.endsWith(last)) return false;
    const end = source.length - last.length;
    let at = first.length;
    for (const piece of pieces) {
      const found = source.indexOf(piece, at);
      if (found === -1 || found + piece.length > end) return false;
      at = found + piece.length;
    }
    return true;
  }

  const feedbackOf = item => part(item, 'feedback')?.children ?? null;
  const contentOf = item => item.children.filter(child => child.attrs?.['data-part'] !== 'feedback');
  const gradeOf = (item, missing) => Number(item.attrs['data-grade'] ?? missing);

  const readUnits = attrs => (attrs['data-units'] === undefined ? [] : attrs['data-units'].split(' ').map(unit => { const [name, factor = 1] = unit.split('='); return { name, factor: Number(factor) }; }));

  /** The answers of a question or of a gap, as plain data. */
  function readAnswers(owner, type) {
    const { attrs } = owner;
    if (type === 'choice') {
      return { multiple: attrs['data-multiple'] === 'true', shuffle: attrs['data-shuffle'] === 'true',
        options: part(owner, 'options').children.map(item => ({ content: contentOf(item), grade: gradeOf(item, 0), feedback: feedbackOf(item) })) };
    }
    if (type === 'numeric') {
      return { units: readUnits(attrs),
        answers: part(owner, 'answers').children.map(item => ({ value: Number(item.attrs['data-value']), absolute: Number(item.attrs['data-tolerance'] ?? 0),
          relative: Number(item.attrs['data-relative-tolerance'] ?? 0), grade: gradeOf(item, 100), feedback: feedbackOf(item) })) };
    }
    if (type === 'short') {
      return { matchCase: attrs['data-case'] === 'true',
        answers: part(owner, 'answers').children.map(item => ({ value: item.attrs['data-value'], grade: gradeOf(item, 100), feedback: feedbackOf(item) })) };
    }
    if (type === 'matching') {
      const { children } = part(owner, 'pairs');
      const items = children.filter(({ tag }) => tag === 'dd').map(item => item.children);
      const prompts = children.filter(({ tag }) => tag === 'dt').map((item, index) => ({ content: item.children, item: index }));
      return { shuffle: attrs['data-shuffle'] === 'true', items, pairs: prompts.filter(({ content }) => content.length) };
    }
    if (type === 'calculated' || type === 'calculated-choice' || type === 'algorithm') return readScript(owner);
    return {};
  }

  /** mulberry32, as in core/random.js: a number from 0 to 1 each time, and the same ones for the same seed. */
  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * The values from `min` to `max`, in steps: how many, and the one in each place. The numbers of the file are decimal, and the count is made
   * with whole ones: nothing goes over the maximum, and 1e-120 is not zero. The step is not zero.
   * `ordered` and `fine` are for the validation, that has to count as this does: two limits can be the same Number and not the same value. A fine
   * range has up to 1e9 steps, and each one gives another Number. `zero` is the place of the zero, or null when the range does not have it.
   */
  function range(...limits) {
    const parts = limits.map(text => {
      const [digits, power = '0'] = text.toLowerCase().split('e');
      const [whole, decimals = ''] = digits.split('.');
      const value = BigInt(whole + decimals);
      return { value, power: value ? Number(power) - decimals.length : 0 };
    });
    const unit = Math.min(...parts.map(({ power }) => power));
    const [min, max, step] = parts.map(({ value, power }) => value * 10n ** BigInt(power - unit));
    const steps = (max - min) / step;
    const at = place => Number(`${min + BigInt(place) * step}e${unit}`);
    /** Two values that are further apart than the numbers of the computer are there never become the same one. At that same distance they can, when both are halfway. */
    const distinct = () => {
      const most = Math.max(Math.abs(at(0)), Math.abs(at(steps)));
      let power = Math.floor(Math.log2(most));
      if (2 ** power > most) power -= 1;
      const gap = Math.max(power - 52, -1074);
      const times = (base, exponent) => base ** BigInt(Math.max(exponent, 0));
      return step * times(10n, unit) * times(2n, -gap) >= times(2n, gap) * times(10n, -unit)
        && [0n, 1n, steps - 2n, steps - 1n].every(place => place < 0n || place >= steps || at(place) !== at(place + 1n));
    };
    return { ordered: max >= min, fine: steps <= 1000000000n && (steps < 1n || distinct()), count: Number(steps) + 1, at,
      zero: min <= 0n && max >= 0n && min % step === 0n ? Number(-min / step) : null };
  }

  /** What a question with a script has. The student sees the fields, and `solve` gives their answers. */
  function readScript({ attrs, children }) {
    const own = name => children.find(child => child.attrs['data-part'] === name);
    const parameters = own('parameters').children.map(({ attrs: { 'data-name': name, 'data-min': min, 'data-max': max, 'data-step': step } }) => ({ name, ...range(min, max, step) }));
    const { tag, attrs: sealed, children: [code] } = own('script');
    // With a password, the script is a ciphered copy, that who runs it opens.
    const script = tag === 'p' ? { text: sealed['data-run'], iv: sealed['data-run-iv'], key: sealed['data-run-key'] } : code.children.join('');
    if (attrs['data-question'] === 'algorithm') {
      const outputs = own('answers').children.map(({ attrs: output }) => ({ name: output['data-name'], absolute: Number(output['data-tolerance'] ?? 0), relative: Number(output['data-relative-tolerance'] ?? 0) }));
      // Without a code to start from, the first line and the end of the function: the student sees what it takes and gives.
      const names = outputs.map(({ name }) => name);
      const first = `function ${names.length > 1 ? `[${names.join(', ')}]` : names[0]} = resposta(${parameters.map(({ name }) => name).join(', ')})`;
      return { parameters, script, outputs, count: Number(attrs['data-cases'] ?? 10), report: attrs['data-report'] ?? 'case', starter: own('starter')?.children[0].children.join('') ?? `${first}\n    \nend\n` };
    }
    return { parameters, script, ...(attrs['data-question'] === 'calculated'
      ? { gaps: own('answers').children.map(item => ({ name: item.attrs['data-name'], type: 'numeric', weight: 1, content: item.children, units: readUnits(item.attrs), answers: [],
        absolute: Number(item.attrs['data-tolerance'] ?? 0), relative: Number(item.attrs['data-relative-tolerance'] ?? 0) })) }
      : { unit: attrs['data-units']?.split('=')[0] ?? '', digits: Number(attrs['data-digits'] ?? 3), multiple: false, shuffle: true, options: [] }) };
  }
  /** The value of each parameter, in the order of the file. */
  function variant({ parameters }, seed) {
    const next = random(seed);
    return parameters.map(({ count, at }) => at(Math.floor(next() * count)));
  }

  /** With so many significant digits, as text. The zeros at the end stay: they are digits too. */
  function rounded(value, digits) {
    const text = value.toExponential(digits - 1);
    const power = Number(text.split('e')[1]);
    if (value === 0 || power < -4 || power > 5) return value === 0 ? '0' : text.replace('e+', 'e');
    return Number(text).toFixed(Math.max(0, digits - 1 - power));
  }
  /** The key of a calculated answer, without the digits that say nothing: what is cut is less than a tenth of the tolerance. */
  function shorter({ value, absolute = 0, relative = 0 }) {
    const tolerance = Math.max(absolute, relative * Math.abs(value));
    for (let digits = 4; digits < 16; digits += 1) if (Math.abs(Number(value.toPrecision(digits)) - value) <= tolerance / 10) return Number(value.toPrecision(digits));
    return value;
  }

  /**
   * Puts in the question what its script gave: the answer of each field, or the options. Returns 'ready', 'invalid' for what cannot be a key, or
   * 'repeated' when two options would be the same text.
   */
  function solve(question, outputs) {
    const real = value => typeof value === 'number' && Number.isFinite(value);
    if (question.gaps) {
      if (outputs.length !== question.gaps.length || !outputs.every(real)) return 'invalid';
      question.gaps.forEach((gap, index) => { gap.answers = [{ value: outputs[index], absolute: gap.absolute, relative: gap.relative, grade: 100, feedback: null }]; });
      return 'ready';
    }
    const [right, others] = outputs;
    const wrong = typeof others === 'number' ? [others] : others?.re === undefined ? [...others ?? []] : [];
    if (outputs.length !== 2 || !real(right) || wrong.length < 1 || wrong.length > 9 || !wrong.every(real)) return 'invalid';
    const texts = [right, ...wrong].map(value => rounded(value, question.digits));
    if (new Set(texts.map(text => (Number(text) === 0 ? '0' : text))).size !== texts.length) return 'repeated';
    question.options = texts.map((text, index) => ({ content: [text], grade: index ? 0 : 100, feedback: null }));
    return 'ready';
  }

  /** A question as plain data. The texts stay as nodes: { tag, attrs, children }. */
  function read(question) {
    const { attrs, children } = question;
    const type = attrs['data-question'];
    const named = name => children.filter(child => child.attrs['data-part'] === name);
    return {
      type, statement: part(question, 'statement').children, attempts: Number(attrs['data-attempts'] ?? Infinity), reveal: attrs['data-reveal'] ?? 'done',
      weight: type === 'essay' ? null : Number(attrs['data-weight'] ?? 1), penalty: Number(attrs['data-penalty'] ?? 0),
      hints: named('hint').map(hint => hint.children), feedback: Object.fromEntries(named('feedback').map(node => [node.attrs['data-when'], node.children])),
      solution: part(question, 'solution')?.children ?? null, ...readAnswers(question, type),
      ...(type === 'truefalse' ? { answer: attrs['data-answer'] === 'true' } : {}),
      ...(type === 'essay' ? { lines: Number(attrs['data-lines'] ?? 5), rubric: part(question, 'rubric')?.children.map(item => ({ content: item.children, points: Number(item.attrs['data-points']) })) ?? null } : {}),
      ...(type === 'cloze' ? { gaps: named('gap').map(gap => ({ name: gap.attrs['data-name'], type: gap.attrs['data-gap-type'], weight: Number(gap.attrs['data-weight'] ?? 1), ...readAnswers(gap, gap.attrs['data-gap-type']) })) } : {}),
    };
  }

  /** Points have up to two decimal places. One that has them is equal to its rounded value, and 1.005 or 0.004 is not. */
  const isHundredths = value => Math.round(value * 100) / 100 === value;
  /** In hundredths, as 0.1 + 0.2 is not 0.3. */
  const sum = list => list.reduce((total, points) => total + Math.round(points * 100), 0) / 100;
  /**
   * The points that someone gave to each criterion of an essay, as they were written: { total, given, pending, problems }. A criterion without points is
   * pending, and not worth zero. One that cannot be read, or is out of its limits, is pending too, and its place in `problems` says why: 'points', 'over' or
   * 'places'. Nothing is rounded: the sum is of what the student wrote.
   */
  function rate(rubric, marks) {
    const read = rubric.map(({ points }, index) => {
      const { value, problem } = readNumber(marks?.[index]);
      if (problem) return { problem: problem === 'empty' ? null : 'points' };
      if (value < 0 || value > points) return { problem: 'over' };
      return isHundredths(value) ? { value } : { problem: 'places' };
    });
    const given = read.filter(({ value }) => value !== undefined);
    return { total: sum(rubric.map(({ points }) => points)), given: sum(given.map(({ value }) => value)), pending: read.length - given.length, problems: read.map(({ problem }) => problem ?? null) };
  }

  /** Three parts of 33.33333 are not 100. */
  const result = (grade, details = {}) => ({ state: grade >= 99.99 ? 'correct' : grade > .01 ? 'partial' : 'incorrect', grade: within(grade, 0, 100), ...details });
  const refused = problem => ({ state: problem === 'empty' ? 'empty' : 'unreadable', grade: 0, problem });

  /**
   * Checks an answer: { state, grade, … }. `state` is 'correct', 'partial', 'incorrect', 'open' for what only the student can compare, or
   * 'empty' and 'unreadable', which do not take an attempt. `chosen` has the places of the options or answers whose comments are shown.
   * The answer is: choice, a place or, with several, a list of them; truefalse, a boolean; numeric, { text, unit } with the place of the unit;
   * short and essay, a text; algorithm is not here, but in question-algorithm.js; matching, the place in `items` for each pair, or null; cloze and calculated, an object with the answer of each gap or field by its name.
   */
  function check(question, answer) {
    const { type } = question;
    if (type === 'essay') return String(answer ?? '').trim() ? { state: 'open', grade: 0 } : refused('empty');
    if (type === 'truefalse') return typeof answer === 'boolean' ? result(answer === question.answer ? 100 : 0) : refused('empty');
    if (type === 'choice' || type === 'calculated-choice') {
      const { options, multiple } = question;
      const chosen = [...new Set([answer].flat())].filter(index => Number.isInteger(index) && options[index]);
      if (!chosen.length) return refused('empty');
      if (!multiple) return result(options[chosen[0]].grade, { chosen: chosen.slice(0, 1) });
      // Only the exact set is right. The sum alone would be 100 for who marks everything, when the wrong ones are worth zero.
      const exact = options.every(({ grade }, index) => (grade > 0) === chosen.includes(index));
      return result(exact ? 100 : within(chosen.reduce((sum, index) => sum + options[index].grade, 0), 0, 99), { chosen });
    }
    if (type === 'numeric' || type === 'short') {
      let accepts;
      let details = {};
      if (type === 'numeric') {
        const { value, problem } = readNumber(answer?.text);
        if (problem) return refused(problem);
        const number = value / (question.units[answer.unit ?? 0]?.factor ?? 1);
        // As in readNumber: a number that the unit takes out of reach is not zero nor infinite.
        if (!Number.isFinite(number) || (number === 0 && value !== 0)) return refused('range');
        details = { value };
        accepts = item => acceptsNumber(number, item);
      } else {
        if (!plain(answer, true)) return refused('empty');
        accepts = ({ value }) => acceptsText(answer, value, question.matchCase);
      }
      const place = question.answers.findIndex(accepts);
      return result(place === -1 ? 0 : question.answers[place].grade, { ...details, chosen: place === -1 ? [] : [place] });
    }
    if (type === 'matching') {
      const { pairs, items } = question;
      const places = pairs.map((_, index) => answer?.[index]);
      if (places.every(place => !items[place])) return refused('empty');
      // Two equal items are the same choice.
      const same = (one, other) => JSON.stringify(items[one]) === JSON.stringify(items[other]);
      const right = pairs.map(({ item }, index) => !!items[places[index]] && same(places[index], item));
      return result(100 * right.filter(Boolean).length / pairs.length, { right });
    }
    // A gap can have the name of something that every object has, as constructor.
    const given = name => answer && typeof answer === 'object' && Object.hasOwn(answer, name) ? answer[name] : undefined;
    const gaps = Object.fromEntries(question.gaps.map(gap => [gap.name, check(gap, given(gap.name))]));
    const states = Object.values(gaps);
    if (states.every(({ state }) => state === 'empty')) return refused('empty');
    if (states.some(({ state }) => state === 'unreadable')) return { state: 'unreadable', grade: 0, gaps };
    // The grades are added before the division, so that all of them right is exactly 100.
    const total = question.gaps.reduce((sum, { weight }) => sum + weight, 0);
    return result(question.gaps.reduce((sum, { name, weight }) => sum + weight * gaps[name].grade, 0) / total, { gaps });
  }

  return { read, check, rate, random, range, variant, solve, shorter, readNumber, isHundredths, acceptsNumber, acceptsText };
}

export const lectureAnswers = createLectureAnswers();
/** Source of the functions above for the presentation engine. */
export const lectureAnswersSource = () => `(${createLectureAnswers})()`;
