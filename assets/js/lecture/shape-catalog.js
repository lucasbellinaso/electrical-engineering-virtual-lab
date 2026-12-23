// What the gallery of shapes offers, in groups. An item is a shape of the format with the size of a new one: nothing here goes to the file by name.
const item = (id, width, height, shape, attrs = {}) => Object.freeze({
  id, width, height, attrs: Object.freeze({ 'data-shape': shape, ...Object.fromEntries(Object.entries(attrs).map(([name, value]) => [`data-${name}`, value])) }),
});
const pointing = (shape, directions, size) => directions.map((direction, index) => {
  const [width, height] = size(direction);
  return item(`${shape}-${direction}`, width, height, shape, index ? { direction } : {});
});
const along = (length, breadth) => direction => direction.includes('-') ? [128, 128] : ['up', 'down'].includes(direction) ? [breadth, length] : [length, breadth];

export const LECTURE_SHAPE_CATALOG = Object.freeze([
  { id: 'basic', items: [
    item('rectangle', 220, 96, 'box', { 'corner-radius': '0' }), item('rounded', 220, 96, 'box', { 'corner-radius': '16' }),
    item('circle', 120, 120, 'ellipse'), item('ellipse', 200, 112, 'ellipse'),
  ] },
  { id: 'quadrilaterals', items: [
    item('diamond', 160, 120, 'diamond'), ...pointing('parallelogram', ['right', 'left'], () => [180, 96]), ...pointing('trapezoid', ['up', 'down'], () => [180, 96]),
  ] },
  { id: 'triangles', items: [
    ...pointing('triangle', ['up', 'down', 'left', 'right'], along(120, 136)),
    ...pointing('right-triangle', ['left-down', 'right-down', 'left-up', 'right-up'], () => [136, 120]),
  ] },
  { id: 'block-arrows', items: [
    ...pointing('block-arrow', ['right', 'left', 'up', 'down', 'right-up', 'right-down', 'left-up', 'left-down'], along(180, 88)),
    ...pointing('double-arrow', ['right', 'down'], along(200, 88)), item('quad-arrow', 160, 160, 'quad-arrow'),
    ...pointing('chevron', ['right', 'left', 'up', 'down'], along(136, 96)),
  ] },
  { id: 'lines', items: [item('arrow', 220, 16, 'arrow'), item('line', 220, 16, 'line'), item('two-heads', 220, 16, 'arrow', { 'arrow-start': 'open' })] },
].map(group => Object.freeze({ ...group, items: Object.freeze(group.items) })));
