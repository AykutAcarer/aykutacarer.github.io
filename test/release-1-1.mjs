// What the On & Off 1.1 release changed on the three home pages, beyond the Google Play badge itself:
// the store name in the descriptions, and the Turkish badge alt text of Google's badge generator.
// The tests that compare a build with the frozen hashes of older ones put the old texts back first,
// so they still prove that nothing else changed.
const CHANGES = {
  'index.html': [['everyday life – On &amp; Off: Shift Work Calendar and Breastfeed Button.', 'everyday life: On &amp; Off and Breastfeed Button.', 2]],
  'tr/index.html': [
    ['uygulamalar yapar – On &amp; Off: Vardiya Takvimi ve Emzirme Butonu.', 'uygulamalar yapar: On &amp; Off ve Emzirme Butonu.', 2],
    ['alt="Google Play&#39;den alın"', 'alt="Google Play&#39;den indirin"', 1],
  ],
  'de/index.html': [['den Alltag – On &amp; Off: Shift Work Calendar und Stillknopf.', 'den Alltag: On &amp; Off und Stillknopf.', 2]],
};

/** The file's bytes with the texts from before the release; `play`: whether its Play badge is shown. */
export function undoRelease11(path, bytes, { play = true } = {}) {
  if (!Object.hasOwn(CHANGES, path)) return bytes;
  let source = bytes.toString('utf8');
  for (const [now, before, count] of CHANGES[path]) {
    const expected = now.startsWith('alt=') && !play ? 0 : count;
    const found = source.split(now).length - 1;
    if (found !== expected) throw new Error(`${path}: "${now}" ${found} times, expected ${expected}`);
    source = source.replaceAll(now, before);
  }
  return Buffer.from(source);
}
