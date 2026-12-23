// Writes tests/fixtures/fastsim-defaults.json: the default of every FastSim run setting and component parameter.
// A published .evlm leaves out what is equal to the default, so changing one changes models already published. Run this only after deciding that.
// Usage: node scripts/update-fastsim-defaults.mjs
import { writeFile } from 'node:fs/promises';
import { currentDefaults } from '../tests/helpers/fastsim-defaults.mjs';

await writeFile(new URL('../tests/fixtures/fastsim-defaults.json', import.meta.url), `${JSON.stringify(currentDefaults(), null, 1)}\n`);
