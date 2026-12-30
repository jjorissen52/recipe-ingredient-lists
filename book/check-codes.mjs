// Reads the QR codes back off the finished PDF, the way a phone would.
//   node check-codes.mjs sample
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import jsqr from 'jsqr';
import { PNG } from 'pngjs';

const name = process.argv[2] ?? 'sample';
const out = path.join(import.meta.dirname, 'out');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'book-'));
let bad = 0;
for (const { page, url } of JSON.parse(fs.readFileSync(path.join(out, `${name}.json`), 'utf8'))) {
	execFileSync('pdftoppm', ['-r', '150', '-f', page, '-l', page, '-singlefile', '-png', path.join(out, `${name}.pdf`), path.join(scratch, `p${page}`)].map(String));
	const image = PNG.sync.read(fs.readFileSync(path.join(scratch, `p${page}.png`)));
	const found = (jsqr.default ?? jsqr)(new Uint8ClampedArray(image.data), image.width, image.height)?.data;
	if (found !== url) bad += 1;
	console.log(found === url ? 'ok ' : 'BAD', page, found ?? 'no code found');
}
fs.rmSync(scratch, { recursive: true });
process.exitCode = bad ? 1 : 0;
