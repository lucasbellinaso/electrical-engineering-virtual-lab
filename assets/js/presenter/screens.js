// Screen data is used only to position the audience window; it is never shared.
export function otherScreenBounds(details) {
  const others = Array.from(details?.screens || []).filter(screen => screen && screen !== details.currentScreen);
  const target = others.find(screen => !screen.isPrimary) || others[0];
  if (!target || !['availLeft','availTop','availWidth','availHeight'].every(key => Number.isFinite(target[key])) || target.availWidth < 1 || target.availHeight < 1) return null;
  return {left:Math.round(target.availLeft),top:Math.round(target.availTop),width:Math.round(target.availWidth),height:Math.round(target.availHeight)};
}
// Call during the opening gesture, BEFORE window.open consumes activation.
// The popup is opened synchronously; permission acceptance moves it afterwards.
export function requestScreenPlacement(source = window) {
  if (!source.isSecureContext || !source.screen?.isExtended || typeof source.getScreenDetails !== 'function') return Promise.resolve(null);
  try { return Promise.resolve(source.getScreenDetails()).then(otherScreenBounds).catch(()=>null); }
  catch { return Promise.resolve(null); }
}
export function placeOnScreen(popup,bounds) {
  if (!popup || popup.closed || !bounds) return false;
  try { popup.moveTo(bounds.left,bounds.top); popup.resizeTo(bounds.width,bounds.height); return true; }
  catch { return false; }
}
