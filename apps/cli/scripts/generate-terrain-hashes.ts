import { writeFile } from 'node:fs/promises';
import { Effect, Schedule } from 'effect';
import sharp from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';
import { z } from 'zod';
import { project, tint } from '../../web/site/src/terrain';
import { terrainKey } from '../../web/site/src/terrain-key';

const manifest = 'https://r2.photos.mislavjc.com/variants/r2-manifest.json';
const terrain = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12';
const output = new URL(
  '../../web/site/src/terrain-hashes.json',
  import.meta.url,
);
const width = 336;
const height = 252;

const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const archive = z.record(
  z.templateLiteral([z.uuid(), '.jpg']),
  z.object({ exif: z.object({ location: location.nullish() }) }),
);

function download(url: string) {
  return Effect.tryPromise(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }).pipe(Effect.retry({ times: 3, schedule: Schedule.exponential(500) }));
}

async function encode(
  tiles: Buffer[],
  across: number,
  left: number,
  top: number,
) {
  const pixels = await sharp(tiles, { join: { across } })
    .extract({ left, top, width, height })
    .ensureAlpha()
    .raw()
    .toBuffer();
  tint(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length));
  const { data, info } = await sharp(pixels, {
    raw: { width, height, channels: 4 },
  })
    .resize(100)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Buffer.from(rgbaToThumbHash(info.width, info.height, data)).toString(
    'base64',
  );
}

const hashes = await Effect.runPromise(
  Effect.gen(function* () {
    const input = yield* download(manifest);
    const result = archive.safeParse(JSON.parse(input.toString()));
    if (!result.success) throw new Error('Invalid archive manifest');
    const entries = Object.values(result.data);
    const crops = new Map<string, ReturnType<typeof project>>();
    let photos = 0;
    for (const { exif } of entries) {
      if (!exif.location) continue;
      photos++;
      const { latitude, longitude } = exif.location;
      const center = project(latitude, longitude);
      const key = terrainKey(center.x, center.y);
      const previous = crops.get(key);
      if (previous && (previous.x !== center.x || previous.y !== center.y))
        throw new Error('Terrain key collision');
      crops.set(key, center);
    }
    if (!crops.size) throw new Error('No GPS photos found');

    let tiles = 0;
    const tile = yield* Effect.cachedFunction((url: string) => {
      tiles++;
      return download(url);
    });
    const pairs = yield* Effect.forEach(
      [...crops].sort(([a], [b]) => a.localeCompare(b)),
      ([key, { x, y }]) =>
        Effect.gen(function* () {
          const left = x - width / 2;
          const top = y - height / 2;
          const firstX = Math.floor(left / 256);
          const firstY = Math.floor(top / 256);
          const across = Math.ceil((left + width) / 256) - firstX;
          const images: Buffer[] = [];
          for (let row = firstY; row * 256 < top + height; row++) {
            for (let col = firstX; col < firstX + across; col++) {
              const wrapped = (col + 4096) % 4096;
              images.push(yield* tile(`${terrain}/${wrapped}/${row}.png`));
            }
          }
          const hash = yield* Effect.tryPromise(() =>
            encode(images, across, left - firstX * 256, top - firstY * 256),
          );
          return [key, hash] as const;
        }),
      { concurrency: 6 },
    );
    console.log(
      `${photos}/${entries.length} photos, ${pairs.length} crops, ${tiles} tiles`,
    );
    return Object.fromEntries(pairs);
  }),
);

await writeFile(output, `${JSON.stringify(hashes, null, 2)}\n`);
