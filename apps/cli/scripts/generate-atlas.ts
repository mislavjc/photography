import { writeFile } from 'node:fs/promises';
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import sharp from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';
import { z } from 'zod';

const manifest = 'https://r2.photos.mislavjc.com/variants/r2-manifest.json';
const coastline =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_land.geojson';
const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const archive = z.record(
  z.templateLiteral([z.uuid(), '.jpg']),
  z.object({ exif: z.object({ location: location.nullish() }) }),
);

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.json();
}

const [data, land] = await Promise.all([
  download(manifest),
  download(coastline),
]);
const cells = new Map<string, { lat: number; lon: number; count: number }>();
let total = 0;
for (const { exif } of Object.values(archive.parse(data))) {
  if (!exif.location) continue;
  const lat = Math.round(exif.location.latitude / 5) * 5;
  const lon = Math.round(exif.location.longitude / 5) * 5;
  const key = `${lat},${lon}`;
  const cell = cells.get(key) ?? { lat, lon, count: 0 };
  cell.count++;
  total++;
  cells.set(key, cell);
}
if (!total) throw new Error('No geotagged photographs');

const width = 2160;
const height = 1080;
const projection = geoNaturalEarth1().fitSize([width, height], {
  type: 'Sphere',
});
const path = geoPath(projection).digits(1);
const sorted = [...cells.values()].sort((a, b) => a.count - b.count);
const peak = Math.log1p(sorted.at(-1)!.count);
const heat = sorted.map(({ lat, lon, count }) => {
  const [x, y] = projection([lon, lat])!;
  const intensity = Math.log1p(count) / peak;
  return `<circle cx="${x}" cy="${y}" r="${27 + 62 * intensity}" fill="url(#heat)" opacity="${0.28 + 0.72 * intensity}"/>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <radialGradient id="heat">
    <stop stop-color="#d93210"/>
    <stop offset=".22" stop-color="#fc5325" stop-opacity=".9"/>
    <stop offset=".5" stop-color="#ff923c" stop-opacity=".52"/>
    <stop offset="1" stop-color="#ffb442" stop-opacity="0"/>
  </radialGradient>
  <rect width="100%" height="100%" fill="white"/>
  <path fill="#e4e4e0" d="${path(land as GeoPermissibleObjects)}"/>
  ${heat.join('')}
</svg>`;
const image = await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
const pixels = await sharp(image)
  .resize(100, 50)
  .ensureAlpha()
  .raw()
  .toBuffer();
const hash = Buffer.from(rgbaToThumbHash(100, 50, pixels)).toString('base64');
await writeFile(new URL('../../web/app/atlas.webp', import.meta.url), image);
await writeFile(
  new URL('../../web/app/atlas.json', import.meta.url),
  `${JSON.stringify({ total, hash }, null, 2)}\n`,
);
console.log(
  `${total} geotagged photographs in ${cells.size} five-degree cells`,
);
