import { canEditLectureTable, canSplitLectureCells, LECTURE_TABLE_ACTIONS, lectureMergeProblem } from '../../assets/js/lecture/table.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { bindContextMenu, openContextMenu } from '../../assets/js/ui/figures/context-menu.js?v=1.1.57';

const SEPARATOR = { separator: true };
/** The same drawings as in the menu of the Canvas. */
const ICONS = { copy: 'copy', paste: 'paste', duplicate: 'duplicate', delete: 'clear', group: 'group', ungroup: 'ungroup', front: 'layer-front', forward: 'layer-forward', backward: 'layer-backward', back: 'layer-back' };
const EDITING = '.inline-edit, .rich-layer, .rich-bar';

/**
 * Menus of the right button, of the menu key (or Shift+F10) and of a long press: on an object, on the slide and on a miniature.
 * `actions` are the operations of the editor. While a text is being edited, the menu of the browser stays.
 */
export function createMenus({ workspace, slideList, sheet, rulers, label, actions }) {
  const item = (id, onSelect, options = {}) => ({ id, label: label(`menu-${id}`), onSelect, ...(Object.hasOwn(ICONS, id) ? { icon: strokeIcon(ICONS[id]) } : {}), ...options });

  const clipItems = full => [
    item('cut', actions.cut, { hint: 'Ctrl+X' }),
    item('copy', actions.copy, { hint: 'Ctrl+C' }),
    item('paste', actions.paste, { hint: 'Ctrl+V', disabled: !full }),
    item('duplicate', actions.duplicate, { hint: 'Ctrl+D' }),
  ];
  const formatItems = ({ paintable, painted }) => [
    paintable && item('copy-format', actions.copyFormat, { hint: 'Ctrl+Alt+C' }),
    painted && item('paste-format', actions.pasteFormat, { hint: 'Ctrl+Alt+V' }),
  ];
  // What has nothing to do with the selection is left out. It is shown unavailable only when that tells something.
  // In the presentation: whole, or one line at a time, at the click. A second choice of the same takes it away.
  const appearItems = ({ appear }) => !appear ? [] : ['object', ...(appear.items ? ['items'] : [])].map(value =>
    item(`appear-${value}`, () => actions.appear(appear.value === value ? 'none' : value), { checked: appear.value === value }));
  const groupItems = ({ groupProblem, grouped }) => {
    const items = [
      // With a finger there is no Shift to choose more than one.
      matchMedia('(any-pointer: coarse)').matches && item('pick-more', actions.pickMore),
      !groupProblem && item('group', actions.group, { hint: 'Ctrl+G' }),
      // Several objects that cannot be grouped: the menu says why.
      groupProblem === 'group-kinds' && item('group', actions.group, { hint: 'Ctrl+G', disabled: true, disabledTip: label(groupProblem) }),
      grouped && item('ungroup', actions.ungroup, { hint: 'Ctrl+Shift+G' }),
    ].filter(Boolean);
    return items.length ? [...items, SEPARATOR] : [];
  };
  // The four places of a layer stay together: who is already in front sees that place unavailable.
  const orderItems = orders => Object.values(orders).some(Boolean)
    ? ['front', 'forward', 'backward', 'back'].map(where => item(where, () => actions.arrange(where), { disabled: !orders[where] })) : [];
  const centerItems = () => ['x', 'y'].map(axis => item(`center-${axis}`, () => actions.center(axis)));

  const readingItem = ({ reading }) => reading !== undefined && item('show-in-reading', actions.toggleReading, { checked: reading });

  const severalItems = state => [
    ...clipItems(state.full), ...formatItems(state), item('delete', actions.remove, { hint: 'Delete' }), SEPARATOR,
    ...groupItems(state), ...orderItems(state.orders), SEPARATOR,
    state.align && item('align', actions.openAlign), ...centerItems(), SEPARATOR, readingItem(state), item('properties', actions.properties),
  ].filter(Boolean);

  function objectItems(state) {
    const { object, cell, end, text, app, reference, numbered, croppable, orders, automatic, full, empty, list } = state;
    const table = object.content.tag === 'table' && cell;
    return [
      text && item('edit', actions.editText, { hint: 'Enter' }),
      app && { id: 'change-app', label: label('app-change'), onSelect: actions.changeApp, hint: 'Enter' },
      reference && item('reference', actions.reference),
      numbered !== undefined && item('number-equation', actions.numberEquation, { checked: numbered }),
      ...clipItems(full),
      ...formatItems(state),
      // With a cell chosen, the key takes only its text.
      item('delete', actions.remove, table ? { label: label('menu-table-delete') } : { hint: 'Delete' }),
      SEPARATOR,
      ...groupItems(state),
      ...(list === undefined ? [] : [item('ul', () => actions.list('ul'), { hint: 'Ctrl+Shift+8', checked: list === 'ul' }),
        item('ol', () => actions.list('ol'), { hint: 'Ctrl+Shift+7', checked: list === 'ol' }), SEPARATOR]),
      ...(table ? [...LECTURE_TABLE_ACTIONS.map(action =>
        item(action, () => actions.table(action), { disabled: !canEditLectureTable(object.content, cell, action, end ?? cell) })), SEPARATOR,
      item('cells-join', actions.joinCells, { disabled: !!lectureMergeProblem(object.content, cell, end ?? cell), disabledTip: label(`table-join-${lectureMergeProblem(object.content, cell, end ?? cell) ?? 'one'}`) }),
      ...(canSplitLectureCells(object.content, cell, end ?? cell) ? [item('cells-split', actions.splitCells)] : []), SEPARATOR] : []),
      ...orderItems(orders),
      SEPARATOR,
      ...centerItems(),
      automatic && item('automatic', actions.automatic),
      SEPARATOR,
      ...appearItems(state),
      readingItem(state),
      croppable && { id: 'crop', label: label('crop-open'), onSelect: actions.crop },
      item('properties', actions.properties),
      // An empty area can cover most of the slide: what is behind it stays at hand.
      ...(empty ? [SEPARATOR, item('layout', actions.layout), item('background', actions.background)] : []),
    ].filter(Boolean);
  }

  const newItems = () => [item('new-slide', () => actions.newSlide()), item('choose-slide', actions.chooseSlide), item('blank-slide', () => actions.newSlide('blank'))];
  const slideCopy = generated => !generated && item('duplicate-slide', actions.duplicateSlide);

  const viewItems = () => {
    const { rulers: withRulers, guides } = actions.view();
    return [item('rulers', () => actions.toggle('rulers'), { checked: withRulers }), item('guides', () => actions.toggle('guides'), { checked: guides })];
  };
  const guideItems = guide => [
    guide && item('remove-guide', () => actions.removeGuide(guide), { hint: 'Delete' }),
    guide && SEPARATOR,
    ...['x', 'y'].map(axis => item(`add-guide-${axis}`, () => actions.addGuide(axis))),
    actions.view().any && item('clear-guides', actions.clearGuides),
    SEPARATOR,
    ...viewItems(),
  ].filter(Boolean);

  const slideItems = ({ full, single, generated, skip, slide }, at) => [
    item('paste', actions.paste, { hint: 'Ctrl+V', disabled: !full }),
    SEPARATOR,
    ...['text', 'list', 'numbered', 'equation', 'reference', 'code', 'image', 'table', 'shape', 'arrow', 'app'].map(kind => item(kind, () => actions.insert(kind, at))),
    SEPARATOR,
    ...newItems(),
    slideCopy(generated),
    item('delete-slide', actions.deleteSlide, { disabled: single }),
    SEPARATOR,
    item('layout', actions.layout),
    item('background', actions.background),
    item(skip ? 'unskip-slide' : 'skip-slide', () => actions.skipSlides(!skip, [slide])),
    item('numbering', actions.numbering),
    item('theme', actions.theme),
    SEPARATOR,
    ...viewItems(),
  ];

  bindContextMenu(workspace, '.stage-object, .sheet-title, .selection, .slide-guide, .workspace', (target, event) => {
    if (event.target.closest(EDITING)) return null;
    if (target.matches('.slide-guide')) return { label: label('menu-guides'), items: guideItems(actions.guideAt(target)) };
    const state = actions.point(target, event.target.closest('[data-cell]'));
    return {
      label: label(state.several ? 'group-menu' : state.object ? 'object' : 'stage'), returnFocus: state.element ?? workspace,
      items: state.several ? severalItems(state) : state.object ? objectItems(state) : slideItems(state, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null),
    };
  }, {
    keyboardAt(target) {
      const box = (target === workspace ? sheet : target).getBoundingClientRect();
      return { x: box.x + Math.min(40, box.width / 2), y: box.y + Math.min(40, box.height / 2) };
    },
  });

  for (const ruler of rulers) bindContextMenu(ruler, '.ruler, .ruler-guide', target => ({
    label: label('menu-rulers'), returnFocus: workspace, items: guideItems(actions.guideAt(target)),
  }));

  function miniature(id) {
    // The slide of the menu is the current one: the miniature is drawn again, and takes the focus.
    const { several, up, down, single, generated, full, hidden } = actions.go(id);
    return {
      label: label('slides'), returnFocus: slideList.querySelector(`[data-slide="${id}"]`),
      items: [
        ...(several ? [] : newItems()),
        item('cut', actions.cutSlides, { hint: 'Ctrl+X', disabled: single }),
        item('copy', actions.copySlides, { hint: 'Ctrl+C' }),
        item('paste', actions.pasteSlides, { hint: 'Ctrl+V', disabled: !full }),
        several ? item('duplicate-slides', actions.duplicateSlide) : slideCopy(generated),
        SEPARATOR,
        item('slide-up', () => actions.moveSlide(-1), { disabled: !up, hint: 'Ctrl+↑' }),
        item('slide-down', () => actions.moveSlide(1), { disabled: !down, hint: 'Ctrl+↓' }),
        // With a finger there is no Ctrl to choose more than one.
        ...(matchMedia('(any-pointer: coarse)').matches ? [item('pick-slides', actions.pickSlides)] : []),
        SEPARATOR,
        // Layout, background and section are of one slide.
        ...(several ? [] : [item('layout', actions.layout), item('background', actions.background), item('section', actions.section)]),
        item(hidden ? 'unskip-slide' : 'skip-slide', () => actions.skipSlides(!hidden)),
        item(several ? 'delete-slides' : 'delete-slide', actions.deleteSlide, { disabled: single }),
      ],
    };
  }
  // A finger that holds a miniature drags it. The menu opens when it is released in the same place.
  bindContextMenu(slideList, '.slide-choice', target => miniature(target.dataset.slide), {
    touch: false,
    keyboardAt(target) { const box = target.getBoundingClientRect(); return { x: box.x + 24, y: box.y + 24 }; },
  });

  return { slideAt: (id, at) => openContextMenu({ ...miniature(id), ...at, focusFirst: false }) };
}
