// Builds the .zip of a lesson from the command line, by the same menu that the teacher uses.
//   CHROME=… node scripts/benchmarks/lecture-scorm/build.mjs [lesson.html] <package.zip>
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchPage } from '../../lib/browser-page.mjs';
import { exportScorm, openLesson } from '../../lib/lecture-scorm.mjs';

export async function buildScorm(lesson = fileURLToPath(new URL('aula.html', import.meta.url))) {
  const browser = await launchPage({});
  try {
    await openLesson(browser, await readFile(lesson, 'utf8'));
    return (await exportScorm(browser)).zip;
  } finally { await browser.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2), output = files.pop();
  if (!output) throw new Error('Diga o arquivo .zip.');
  const zip = await buildScorm(...files);
  await writeFile(output, zip);
  console.log(`${output}: ${(zip.length / 1000).toFixed(0)} KB`);
}
