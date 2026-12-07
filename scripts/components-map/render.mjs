// Renders docs/COMPONENTS_MAP.svg to a PNG with Playwright Chromium. Usage: node scripts/components-map/render.mjs <svg> <png>
/* global process, console */
import { chromium } from 'playwright';
import fs from 'fs';
const [svgPath, pngPath] = process.argv.slice(2);
const svg = fs.readFileSync(svgPath, 'utf8');
const m = /width="(\d+)" height="(\d+)"/.exec(svg);
const w = Number(m[1]),
  h = Number(m[2]);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5 });
await p.setContent(`<html><body style="margin:0">${svg}</body></html>`);
await p.screenshot({ path: pngPath, clip: { x: 0, y: 0, width: w, height: h } });
await b.close();
console.log('rendered', w, h);
