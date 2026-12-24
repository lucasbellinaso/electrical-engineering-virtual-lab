// A catalog entry has one primary category and may belong to additional fields.
// The entry itself (ID, path, offline package) remains unique.
export function categoryIds(entry) {
  return [entry.category, ...(entry.additionalCategories ?? [])];
}

export function matchesCategory(entry, id) {
  return !id || categoryIds(entry).includes(id);
}

export function validCategories(entry, knownIds) {
  if ('additionalCategories' in entry && !Array.isArray(entry.additionalCategories)) return false;
  const ids = categoryIds(entry);
  return new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && knownIds.has(id));
}

export function featuredSlides(catalog) {
  return ['script-studio', 'fast-sim', 'siso-design', 'mrac-design']
    .map(id => catalog.find(s => s.id === id && s.status === 'available')).filter(Boolean);
}

/** Text as the searches of the portal compare it: no accents, no capitals. */
export const normalizeText = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
