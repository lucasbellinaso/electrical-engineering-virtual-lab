// Reading mode: the lesson as continuous text, beside the slides. No DOM here.
// object.show = 'slides': only on the slides. object.show = 'reading': the reading text of a slide, a text box without a place on it.

export const LECTURE_APPEARS = Object.freeze(['object', 'items']);
export const LECTURE_SHOW = Object.freeze(['slides', 'reading']);
export const isLectureReadingText = ({ show }) => show === 'reading';
/** Notes and the reading text have a field of their own below the slide. */
export const isLectureOnSlide = object => object.content.tag !== 'aside' && !isLectureReadingText(object);

/**
 * Order in which the objects of a slide are read: from top to bottom and, side by side, from left to right. Returns indexes.
 * An object still in the flow has no known place (null), and then the order of the file is used.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function lectureReadingOrder(places) {
  const order = places.map((_, index) => index);
  if (places.some(place => !place)) return order;
  const rows = [];
  for (const index of order.sort((a, b) => places[a].y - places[b].y)) {
    const first = rows.length ? places[rows.at(-1)[0]] : null;
    if (first && places[index].y < first.y + first.height / 2) rows.at(-1).push(index);
    else rows.push([index]);
  }
  return rows.flatMap(row => row.sort((a, b) => places[a].x - places[b].x || places[a].y - places[b].y));
}

/**
 * Objects that only make sense together, as an arrow and what it touches or a label over a picture. The reading keeps them as one
 * drawing, with the rest of their group. Each item is the box that the object really covers, with { shape, turned, picture, hidden, group }.
 * Returns lists of indexes.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function lectureDrawings(items) {
  const overlap = (a, b) => {
    // A connector usually stops a little before what it points to.
    const margin = a.shape && b.shape ? 32 : a.shape || b.shape ? 12 : 0;
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) + margin;
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) + margin;
    return width > 0 && height > 0 ? width * height : 0;
  };
  const label = (a, b) => (a.picture || b.picture) && overlap(a, b) >= .6 * Math.min(a.width * a.height, b.width * b.height);
  const touches = (one, other) => one.list.some(a => other.list.some(b =>
    one.drawing || other.drawing ? overlap(items[a], items[b]) > 0 || (!!items[a].group && items[a].group === items[b].group) : label(items[a], items[b])));
  let groups = items.map((item, index) => ({ list: [index], drawing: !!(item.shape || item.turned), hidden: !!item.hidden }));
  const hidden = groups.filter(group => group.hidden);
  groups = groups.filter(group => !group.hidden);
  for (let at = 0; at < groups.length;) {
    const one = groups[at];
    const other = groups.find(group => group !== one && touches(one, group));
    if (!other) { at++; continue; }
    one.list.push(...other.list);
    one.drawing = true;
    groups = groups.filter(group => group !== other);
    at = 0;
  }
  const drawings = groups.filter(({ drawing }) => drawing);
  // What the reading hides does not make a drawing, but goes with the one that it touches: on the slide they stay in the same order.
  for (const group of hidden) drawings.find(drawing => touches({ ...drawing, drawing: true }, group))?.list.push(...group.list);
  return drawings.map(({ list }) => list.sort((a, b) => a - b));
}

/** Source of the functions above for the presentation engine. */
export const lectureReadingSource = () => `{ order: ${lectureReadingOrder}, drawings: ${lectureDrawings} }`;
export const lectureReading = { order: lectureReadingOrder, drawings: lectureDrawings };
