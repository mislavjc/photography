import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { cameras } from '../../web/app/cameras';
import { withoutMetadata } from '../../web/app/first-image';
import { imageUrl } from '../../web/site/src/image';

const output = new URL('../../web/public/cameras/', import.meta.url);
const pixels = (image: Buffer) => sharp(image).autoOrient().raw().toBuffer();
await mkdir(output, { recursive: true });
for (const { id } of cameras.flatMap((camera) => camera.prints)) {
  const response = await fetch(imageUrl(id, 160), {
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || response.headers.get('content-type') !== 'image/webp')
    throw new Error(`Invalid sample ${id}: HTTP ${response.status}`);
  const original = Buffer.from(await response.arrayBuffer());
  const sample = withoutMetadata(original);
  const [before, after] = await Promise.all([pixels(original), pixels(sample)]);
  if (!before.equals(after)) throw new Error(`Pixels changed for ${id}`);
  await writeFile(new URL(`${id}.webp`, output), sample);
  console.log(`${id}: ${original.length} → ${sample.length} bytes`);
}
