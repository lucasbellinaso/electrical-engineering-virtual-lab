import { strokeIcon } from '../ui/icons.js?v=1.1.107';
export function presenterIcon(name, document = globalThis.document) {
  if (!['presenter', 'open', 'close', 'dismiss'].includes(name)) throw new RangeError(`Unknown presenter icon: ${name}`);
  return strokeIcon(name, {document, size: 24, focusable: false});
}
