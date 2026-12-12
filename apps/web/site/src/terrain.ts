import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

export class TerrainError extends Data.TaggedError('TerrainError')<{
  cause: unknown;
}> {}

export function project(lat: number, lon: number) {
  const latitude = Math.max(-85.051128, Math.min(85.051128, lat));
  return {
    x: Math.round(((lon + 180) / 360) * 4096 * 256),
    y: Math.round(
      (1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) *
        2048 *
        256,
    ),
  };
}

const width = 336;
const height = 252;
const colors = [
  [140, 192, 220],
  [168, 198, 134],
  [196, 211, 148],
  [220, 217, 160],
  [230, 201, 143],
  [217, 169, 121],
  [201, 154, 134],
  [239, 233, 226],
] as const;

export function tint(pixels: Uint8ClampedArray) {
  const elevations = new Int32Array(pixels.length / 4);
  let peak = 1;
  for (let i = 0; i < elevations.length; i++) {
    const meters = pixels[i * 4]! * 256 + pixels[i * 4 + 1]! - 32768;
    elevations[i] = meters;
    peak = Math.max(peak, meters);
  }
  const bands = new Uint8Array(elevations.length);
  for (const [i, meters] of elevations.entries()) {
    const band = meters <= 0 ? 0 : Math.ceil(Math.sqrt(meters / peak) * 7);
    bands[i] = band;
    const edge =
      (i % width > 0 && band !== bands[i - 1]) ||
      (i >= width && band !== bands[i - width]);
    const color = colors[band]!;
    for (let channel = 0; channel < 3; channel++) {
      pixels[i * 4 + channel] = color[channel]! * (edge ? 0.84 : 1);
    }
  }
}

export function terrain(lat: number, lon: number) {
  const center = project(lat, lon);
  const left = center.x - width / 2;
  const top = center.y - height / 2;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / 256); x * 256 < left + width; x++) {
    for (let y = Math.floor(top / 256); y * 256 < top + height; y++) {
      tiles.push({ x, y });
    }
  }
  return Effect.gen(function* () {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return yield* new TerrainError({ cause: 'No 2D context' });
    yield* Effect.forEach(
      tiles,
      ({ x, y }) =>
        Effect.tryPromise({
          try: async (signal) => {
            const response = await fetch(
              `/api/terrain/${(x + 4096) % 4096}/${y}.png`,
              { signal },
            );
            if (!response.ok) throw new Error(`Tile: ${response.status}`);
            const tile = await createImageBitmap(await response.blob(), {
              colorSpaceConversion: 'none',
            });
            context.drawImage(tile, x * 256 - left, y * 256 - top);
            tile.close();
          },
          catch: (cause) => new TerrainError({ cause }),
        }),
      { concurrency: 6, discard: true },
    );
    const image = context.getImageData(0, 0, width, height);
    tint(image.data);
    context.putImageData(image, 0, 0);
    return canvas;
  }).pipe(Effect.timeout('8 seconds'));
}
