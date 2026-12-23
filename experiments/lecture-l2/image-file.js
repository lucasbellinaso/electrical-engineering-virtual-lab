import { cleanLectureSvg } from '../../assets/js/lecture/svg.js';

const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
const MEGABYTE = 1024 * 1024;

const dataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Reads an image of the computer as { src, removed }. An SVG is cleaned: `removed` counts what was taken out. */
export async function readLectureImage(file) {
  if (!TYPES.includes(file.type) || !file.size || file.size > 10 * MEGABYTE) throw new Error();
  if (file.type !== 'image/svg+xml') return { src: await dataUrl(file), removed: 0 };
  const { svg, removed } = cleanLectureSvg(await file.text(), window);
  return { src: await dataUrl(new Blob([svg], { type: 'image/svg+xml' })), removed };
}

/**
 * The same, for a background. Above 1 MB, a photo is reduced to what a 1920 x 1080 screen shows. The file of the lesson
 * goes to the students, so the result has a limit of 3 MB.
 */
export async function readLectureBackground(file) {
  const { src, removed } = await readLectureImage(file);
  const image = new Image();
  image.src = src;
  await image.decode();
  let result = src;
  if (file.size > MEGABYTE && file.type !== 'image/svg+xml') {
    const scale = Math.min(1, Math.max(1920 / image.naturalWidth, 1080 / image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    // JPEG has no transparency. A browser that does not write WebP returns PNG.
    const smaller = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', .85);
    if (smaller.startsWith('data:image/') && smaller.length < src.length) result = smaller;
  }
  if (result.length * 3 / 4 > 3 * MEGABYTE) throw new Error();
  return { src: result, reduced: result !== src, removed };
}
