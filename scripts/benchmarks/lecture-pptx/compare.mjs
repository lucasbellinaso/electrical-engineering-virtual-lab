// How two texts of the same slide are compared. Spaces and control characters do not count; everything else does.
export const clean = text => text.replace(/[\0-\x1f\s]+/g, '');
/** Letters in common, each one counted once, without looking at the order. */
export function common(a, b) {
  const counts = new Map(); for (const letter of a) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  let hits = 0; for (const letter of b) if (counts.get(letter)) { hits += 1; counts.set(letter, counts.get(letter) - 1); }
  return hits;
}
/** Sums of a list of pairs [wanted, got], one for each slide. `same` is the same text, in the same order. */
export function compared(pairs) {
  const sum = { slides: pairs.length, same: 0, wanted: 0, got: 0, common: 0 };
  for (const [wanted, got] of pairs) { sum.same += wanted === got; sum.wanted += [...wanted].length; sum.got += [...got].length; sum.common += common(wanted, got); }
  return { ...sum, recall: sum.wanted ? sum.common / sum.wanted : 1, precision: sum.got ? sum.common / sum.got : 1 };
}
/** The objects of one slide that are only in one of the lists. The order of the objects does not count, the text of each one has to be the same. */
export function unpaired(wanted, got) {
  const left = [...got], missing = []; for (const text of wanted) { const at = left.indexOf(text); if (at < 0) missing.push(text); else left.splice(at, 1); }
  return { missing, extra: left };
}
/** Where each paragraph of the model comes from: the slide itself, what it shows from other parts, or none of them (written by the library: numbers of slides, dates, symbols). In letters. */
export function origins(paragraphs, slide, around) {
  const sum = { slide: 0, around: 0, other: 0 }, strange = [];
  for (const text of paragraphs) { const from = slide.includes(text) ? 'slide' : around.some(line => line.includes(text)) ? 'around' : 'other'; sum[from] += [...text].length; if (from === 'other') strange.push(text.slice(0, 80)); }
  return { ...sum, strange };
}
