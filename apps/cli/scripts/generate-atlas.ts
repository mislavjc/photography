import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';

const result = execFileSync(
  'uv',
  [
    'run',
    '--no-project',
    '--python',
    '3.12',
    '--with-requirements',
    'requirements.txt',
    'python',
    'engrave.py',
  ],
  { cwd: new URL('atlas/', import.meta.url), maxBuffer: 8 * 1024 * 1024 },
);
const { svg, ...atlas } = JSON.parse(result.toString());
const pixels = await sharp(Buffer.from(svg))
  .flatten({ background: 'white' })
  .resize(100, 50)
  .ensureAlpha()
  .raw()
  .toBuffer();
const hash = Buffer.from(rgbaToThumbHash(100, 50, pixels)).toString('base64');
const app = new URL('../../web/app/', import.meta.url);
await writeFile(
  new URL('atlas.svg', app),
  svg.replace('<svg ', '<svg style="background:white" '),
);
const mobile = await sharp(Buffer.from(svg), { density: 144 })
  .flatten({ background: 'white' })
  .resize(880)
  .webp({ quality: 90, effort: 6 })
  .toBuffer();
await writeFile(
  new URL('atlas.json', app),
  `${JSON.stringify({ ...atlas, hash, compact: `data:image/webp;base64,${mobile.toString('base64')}` }, null, 2)}\n`,
);
console.log(`${atlas.total} photographs within ${atlas.radiusKm} km windows`);
