// Classification of the Fast Sim wires (pure, no DOM). Colours (assets/css/editor-shell.css): electrical = black, thermal = red,
// signal (real or complex) = blue, command = green, mechanical = gray; vectors are thicker.
const GATED = new Set(['switch', 'switch_nc', 'switch_spdt', 'igbt', 'mosfet', 'thyristor']);

/** Names that switches in the `name` style read as their gate command (the signal is written beside the drawing, without a pin). */
export function commandNames(components) {
  return new Set(components.filter((c) => c.type.startsWith('switch') && c.params.symbolStyle === 'name' && c.params.signal).map((c) => String(c.params.signal)));
}

/**
 * True when a signal net is a gate command: it reaches the gate pin of a switch or semiconductor, is named as the command of a switch,
 * or is driven by a PWM block. `members`: [{component, port}] of the net. A boolean signal of the last run is also a command (CSS).
 */
export function isCommandNet(members, names) {
  return members.some(({component: c, port}) => (port === 'g' && GATED.has(c.type))
    || ((c.type === 'pwm' || c.type === 'deadtime') && /^g\d?n?$/.test(port))
    || (c.type === 'label' && names.has(String(c.params.name))));
}
