/**
 * Lines and arrows that hold on to objects. data-from and data-to keep "object side" for the start and for the end; the line also keeps its
 * own box, so that the page draws it as any other one. After each change of the lesson the held ends go back to their places.
 */
import { lectureCenter, rotateLecturePoint } from './placement.js';
import { isLectureLine, lectureLineEnds, lectureLineLayout } from './shape.js';

export const LECTURE_LINE_LINKS = Object.freeze(['data-from', 'data-to']);
export const LECTURE_ANCHORS = Object.freeze(['top', 'right', 'bottom', 'left']);
/** How far from its place an end still counts as held: what rounding and scaling a selection leave behind. */
const NEAR = 1.5;

export function readLectureLink(value) {
  const [id, side, rest] = String(value ?? '').split(' ');
  return id && LECTURE_ANCHORS.includes(side) && rest === undefined ? { id, side } : null;
}

/** The middle of each side of an object, also when it is rotated. */
export function lectureAnchors(layout) {
  const center = lectureCenter(layout);
  const [w, h] = [layout.width / 2, layout.height / 2];
  const at = (x, y) => {
    const turned = rotateLecturePoint({ x, y }, layout.rotation ?? 0);
    return { x: Math.round((center.x + turned.x) * 100) / 100, y: Math.round((center.y + turned.y) * 100) / 100 };
  };
  return { top: at(0, -h), right: at(w, 0), bottom: at(0, h), left: at(-w, 0) };
}

/**
 * The box and the direction of a line whose ends are held. `anchorOf(link)` gives the point, or null. Returns null when nothing moves.
 * `ends` defaults to the ones of the line.
 */
export function followLectureLine({ direction = 'right', ...layout }, links, anchorOf) {
  const ends = lectureLineEnds(layout, direction);
  let moved = false;
  links.forEach((link, index) => {
    const anchor = link && anchorOf(link);
    if (!anchor || (anchor.x === ends[index].x && anchor.y === ends[index].y)) return;
    ends[index] = anchor;
    moved = true;
  });
  const line = moved && lectureLineLayout(...ends);
  return line ? { ...line.box, layer: layout.layer, direction: line.direction } : null;
}

const lineOf = object => object?.layout && object.content.tag === 'div' && isLectureLine(object.content.attrs['data-shape']);
const endsOf = object => lectureLineEnds(object.layout, object.content.attrs['data-direction']);
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Puts the held ends of `lesson` in their places. An end that was itself moved since `previous`, away from its anchor, lets go; so does one
 * whose object is gone, or went back to the automatic position.
 */
export function settleLectureConnections(lesson, previous) {
  const earlier = new Map((previous?.slides ?? []).flatMap(slide => slide.objects.map(object => [object.id, object])));
  for (const slide of lesson.slides) {
    const objects = new Map(slide.objects.map(object => [object.id, object]));
    for (const object of slide.objects) {
      const { attrs } = object.content;
      if (!attrs || !LECTURE_LINE_LINKS.some(name => Object.hasOwn(attrs, name))) continue;
      if (!lineOf(object)) { for (const name of LECTURE_LINE_LINKS) delete attrs[name]; continue; }
      const before = earlier.get(object.id);
      const ends = endsOf(object);
      const links = LECTURE_LINE_LINKS.map((name, index) => {
        const link = readLectureLink(attrs[name]);
        const target = link && objects.get(link.id);
        const anchor = target?.layout && !lineOf(target) ? lectureAnchors(target.layout)[link.side] : null;
        const stayed = lineOf(before) && before.content.attrs[name] === attrs[name] && apart(endsOf(before)[index], ends[index]) < .01;
        if (anchor && (stayed || apart(anchor, ends[index]) <= NEAR)) return link;
        delete attrs[name];
        return null;
      });
      const next = followLectureLine({ ...object.layout, direction: attrs['data-direction'] }, links,
        link => lectureAnchors(objects.get(link.id).layout)[link.side]);
      if (!next) continue;
      const { direction, ...layout } = next;
      object.layout = layout;
      if (direction === 'right') delete attrs['data-direction'];
      else attrs['data-direction'] = direction;
    }
  }
}
