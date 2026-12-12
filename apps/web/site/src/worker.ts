import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { decodeManifest, InvalidManifest } from './archive';
import { project } from './project';
import hashes from './terrain-hashes.json';
import { terrainKey } from './terrain-key';

type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };
type Context = { waitUntil(promise: Promise<unknown>): void };

const manifest = 'https://r2.photos.mislavjc.com/variants/r2-manifest.json';
const terrain = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12';
const terrainHashes: Readonly<Record<string, string>> = hashes;

class UpstreamUnavailable extends Data.TaggedError('UpstreamUnavailable')<{
  cause: unknown;
}> {}

function upstream(url: string) {
  return Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return response;
    },
    catch: (cause) => new UpstreamUnavailable({ cause }),
  });
}

const photos = Effect.gen(function* () {
  const response = yield* upstream(manifest);
  const input = yield* Effect.tryPromise({
    try: () => response.json(),
    catch: () => new InvalidManifest(),
  });
  const archive = yield* decodeManifest(input);
  const records = archive.map((photo) => {
    if (photo.lat === null || photo.lon === null) return photo;
    const { x, y } = project(photo.lat, photo.lon);
    const terrainHash = terrainHashes[terrainKey(x, y)];
    return terrainHash ? { ...photo, terrainHash } : photo;
  });
  return Response.json(records, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
});

function tile(pathname: string) {
  const match =
    /^\/api\/terrain\/(0|[1-9]\d{0,3})\/(0|[1-9]\d{0,3})\.png$/.exec(pathname);
  if (!match || Number(match[1]) >= 4096 || Number(match[2]) >= 4096)
    return null;

  return Effect.gen(function* () {
    const response = yield* upstream(`${terrain}/${match[1]}/${match[2]}.png`);
    if (
      !response.body ||
      response.headers.get('Content-Type') !== 'image/png'
    ) {
      return yield* Effect.fail(
        new UpstreamUnavailable({ cause: 'Invalid tile' }),
      );
    }
    return new Response(response.body, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  });
}

function error(status: number, message: string) {
  return Response.json(
    { error: message },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

export async function respond(
  request: Request,
  ctx: Context,
): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET') {
    const response = error(405, 'Method not allowed');
    response.headers.set('Allow', 'GET');
    return response;
  }
  const data = pathname === '/api/photos' ? photos : tile(pathname);
  if (!data) return error(404, 'Not found');

  const key = origin + pathname;
  const cache =
    typeof caches === 'undefined'
      ? null
      : await caches.open('archive-v2').catch(() => null);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;

  const response = await Effect.runPromise(
    Effect.match(data, {
      onFailure: (failure) =>
        error(
          502,
          failure._tag === 'InvalidManifest'
            ? 'Invalid manifest'
            : 'Upstream unavailable',
        ),
      onSuccess: (response) => response,
    }),
  );
  if (cache && response.ok) {
    ctx.waitUntil(cache.put(key, response.clone()).catch(() => undefined));
  }
  return response;
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith('/api/'))
      return env.ASSETS.fetch(request);
    return respond(request, ctx);
  },
};
