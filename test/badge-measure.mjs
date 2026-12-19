// Measures store badges as a browser draws them: renders a row of badges (the site's own markup and
// qts.css) in headless Chrome at a device pixel ratio, then finds the bounding box of each badge's
// visible artwork (pixels that differ from the white page) in the screenshot. No dependencies:
// Chrome is used where it is installed (CHROME_PATH, or the usual places), otherwise null.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { decodePng } from '../build.mjs';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export const chromePath = () => CANDIDATES.find((path) => path && existsSync(path)) ?? null;

/** A pixel belongs to a badge when it differs from the white page by more than this, per channel. */
const THRESHOLD = 24;

/**
 * Renders `row` (the markup of one .store-badges row, image paths relative to the site root) with
 * the site's qts.css on white, at `scale` device pixels per CSS pixel. `files` maps site paths to
 * their bytes (the built site). Returns each badge's visible box in device pixels, left to right.
 */
export function measureBadgeRow(row, files, scale, threshold = THRESHOLD) {
  const chrome = chromePath();
  if (chrome === null) return null;
  const dir = mkdtempSync(join(tmpdir(), 'badges-'));
  try {
    for (const path of ['qts.css', ...[...row.matchAll(/src="([^"]+)"/g)].map(([, src]) => src)]) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), files.get(path));
    }
    writeFileSync(
      join(dir, 'row.html'),
      `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="qts.css">` +
        `<style>:root{color-scheme:light}body{margin:0;background:#fff}.wrap{padding:40px}</style></head>` +
        `<body><div class="wrap"><div class="store-area">${row}</div></div></body></html>`,
    );
    const shot = join(dir, 'row.png');
    spawnSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
      `--user-data-dir=${join(dir, 'profile')}`, '--window-size=640,200', `--screenshot=${shot}`,
      pathToFileURL(join(dir, 'row.html')).href,
    ], { timeout: 60000 });
    if (!existsSync(shot)) throw new Error('Chrome made no screenshot.');
    const image = decodePng(readFileSync(shot));
    const ink = (x, y) => {
      const [r, g, b] = image.pixel(x, y);
      return 255 - Math.min(r, g, b) > threshold;
    };
    // Columns with badge pixels, grouped into runs: one run per badge.
    const runs = [];
    for (let x = 0; x < image.width; x += 1) {
      let any = false;
      for (let y = 0; y < image.height && !any; y += 1) any = ink(x, y);
      if (any && runs.length > 0 && runs.at(-1).right === x - 1) runs.at(-1).right = x;
      else if (any) runs.push({ left: x, right: x });
    }
    return runs.map(({ left, right }) => {
      let [top, bottom] = [Infinity, -1];
      for (let y = 0; y < image.height; y += 1) {
        for (let x = left; x <= right; x += 1) {
          if (ink(x, y)) [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
        }
      }
      return { left, right, top, bottom, width: right - left + 1, height: bottom - top + 1 };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

