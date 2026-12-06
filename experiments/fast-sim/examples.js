// Example models of Fast Sim: JSON files in the eevl-fastsim-model format (docs/FAST-SIM.md section 3), loaded on demand.
// Add an entry here and the matching `example.name.<id>` key in locales.json.
export const EXAMPLES = Object.freeze([
  {id: 'inverter-motor', path: 'examples/inverter-motor.json'},
  {id: 'buck-submodel', path: 'examples/buck-submodel.json'},
]);
export const EXAMPLE_MAX_BYTES = 4 * 1024 * 1024;
/** Fetches and parses one example; rejects with an Error (message already readable) when it is missing or invalid JSON. */
export async function fetchExample(ex, fetchImpl = fetch) {
  const res = await fetchImpl(new URL(ex.path, import.meta.url), {cache: 'no-cache'});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return JSON.parse(await res.text());
}
