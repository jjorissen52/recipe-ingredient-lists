// Prints a sheet of QR codes, one for every version of every recipe, to try with a phone.
//   node test-sheet.mjs https://recipes.mtb-crew.com/recipe-ingredient-lists   -> out/test-codes.pdf
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { chromium } from 'playwright-core';

const site = process.argv[2];
if (!site) throw new Error('Which site? Give its address.');
const here = import.meta.dirname;
const dir = path.join(here, '../recipes/one-pot-recipes');
const esc = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const codes = [];
for (const file of fs.readdirSync(dir)) {
	const r = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
	r.methods.forEach((m, i) => codes.push({ title: r.title.replace(/\s*\(.*\)$/, ''), label: r.methods.length > 1 ? m.label : '', url: `${site}/${r.list}/${r.slug}${i ? `?method=${encodeURIComponent(m.id)}` : ''}` }));
}
codes.sort((a, b) => a.title.localeCompare(b.title));
const cells = await Promise.all(codes.map(async (c) => `<div>${await QRCode.toString(c.url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })}<b>${esc(c.title)}</b><i>${esc(c.label)}</i></div>`));
const html = `<!doctype html><meta charset="utf-8"><style>@page{size:letter;margin:.5in}body{margin:0;font:9.5pt/1.25 sans-serif}h1{font-size:15pt;margin:0 0 4pt}p{margin:0 0 14pt}main{display:grid;grid-template-columns:repeat(4,1fr);gap:.28in .3in}div{break-inside:avoid;text-align:center}svg{display:block;width:1.05in;height:1.05in;margin:0 auto 5pt}b,i{display:block}</style><h1>Recipe QR codes to test</h1><p>These open ${esc(new URL(site).hostname)}, not the public site.</p><main>${cells.join('')}</main>`;
const cache = path.join(process.env.HOME, '.cache/ms-playwright');
const shell = process.env.CHROMIUM ?? fs.readdirSync(cache, { recursive: true }).map((f) => path.join(cache, f)).find((f) => /\/chrome-headless-shell$/.test(f) && fs.statSync(f).isFile());
const browser = await chromium.launch({ executablePath: shell });
const page = await browser.newPage();
await page.setContent(html);
fs.mkdirSync(path.join(here, 'out'), { recursive: true });
await page.pdf({ path: path.join(here, 'out/test-codes.pdf'), preferCSSPageSize: true, printBackground: true });
await browser.close();
fs.writeFileSync(path.join(here, 'out/test-codes.json'), JSON.stringify(codes, null, '\t'));
console.log(`${codes.length} codes`);
