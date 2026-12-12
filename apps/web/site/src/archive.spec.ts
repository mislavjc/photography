import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { decodeManifest, InvalidManifest, Photos } from './archive';
import worker from './worker';

const id = '00000000-0000-7add-92b2-8d9558ed57c7';
const next = '00000000-0000-7c95-8ca8-8141bf39f940';
const entry = {
  w: 2560,
  h: 3840,
  description: 'Not part of the archive response',
  exif: {
    dateTime: '2025-01-04T16:35:17-03:00',
    focalLength: '23.0 mm',
    aperture: 'f/7.1',
    shutterSpeed: '1/250s',
    iso: '250',
    location: {
      latitude: 0,
      longitude: -3,
      city: 'Paris',
      address: 'Private address, Paris, France',
    },
  },
};
const manifest = { [`${id}.jpg`]: entry };

describe('archive', () => {
  it('preserves valid photo ThumbHashes without dropping photos that lack one', () => {
    const thumbhash = 'XSkKFQSraH9nyZaIWHSJiLaAZwtY';
    const result = Effect.runSync(
      decodeManifest({
        [`${id}.jpg`]: { ...entry, thumbhash },
        [`${next}.jpg`]: { ...entry, thumbhash: 'broken' },
      }),
    );
    expect(result).toHaveLength(2);
    expect(result.find((photo) => photo.id === id)?.thumbhash).toBe(thumbhash);
    expect(
      result.find((photo) => photo.id === next)?.thumbhash,
    ).toBeUndefined();
  });
  it('publishes only the fields in the photo contract, keeping the original offset', () => {
    const result = Effect.runSync(decodeManifest(manifest));
    expect(result).toEqual([
      {
        id,
        w: 2560,
        h: 3840,
        date: entry.exif.dateTime,
        aperture: 7.1,
        shutter: '1/250',
        iso: 250,
        mm: 23,
        lat: 0,
        lon: -3,
        place: 'Paris',
      },
    ]);
    expect(Schema.decodeUnknownSync(Photos)(result)).toEqual(result);
  });

  it('sorts by capture instant newest first, with a stable ID tie-breaker', () => {
    const older = '00000000-0000-72c7-abf7-faeb89fd411c';
    const at = (dateTime: string) => ({ ...entry, exif: { dateTime } });
    const result = Effect.runSync(
      decodeManifest({
        [`${older}.jpg`]: at('2025-01-04T20:35:17+02:00'),
        [`${next}.jpg`]: at('2025-01-04T19:35:17.000Z'),
        ...manifest,
      }),
    );
    expect(result.map((photo) => photo.id)).toEqual([id, next, older]);
  });

  it('omits broken entries without inventing missing EXIF or exposing unverified addresses', () => {
    const result = Effect.runSync(
      decodeManifest({
        [`${id}.jpg`]: {
          ...entry,
          exif: {
            dateTime: entry.exif.dateTime,
            aperture: 'f/2.8x',
            shutterSpeed: '1/0',
            iso: '-1',
            location: {
              latitude: 91,
              longitude: 23,
              address: '123 Private Lane, Paris, France',
            },
          },
        },
        'not-an-id.jpg': entry,
        [`${id}.jpeg`]: entry,
        [`${next}.jpg`]: { ...entry, w: 0 },
        '00000000-0000-72c7-abf7-faeb89fd411c.jpg': {
          ...entry,
          exif: { dateTime: '2025-02-29T10:00:00Z' },
        },
        '00000000-0000-7153-a11f-7bb58885a3d4.jpg': null,
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id,
      aperture: null,
      shutter: null,
      iso: null,
      mm: null,
      lat: null,
      lon: null,
      place: null,
    });
  });

  it('distinguishes an empty archive from a corrupt manifest', () => {
    expect(Effect.runSync(decodeManifest({}))).toEqual([]);
    for (const input of [null, [], 'oops', { missing: true }]) {
      expect(Effect.runSync(Effect.flip(decodeManifest(input)))).toBeInstanceOf(
        InvalidManifest,
      );
    }
  });
});

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const cache = {
    match: vi.fn<Cache['match']>().mockResolvedValue(undefined),
    put: vi.fn<Cache['put']>().mockResolvedValue(undefined),
  };
  const ASSETS = { fetch: vi.fn(async () => new Response('asset')) };
  const context = { waitUntil: vi.fn() };
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('caches', { open: async () => cache });
  const request = (path: string, method = 'GET') =>
    worker.fetch(
      new Request(`https://example.com${path}`, { method }),
      { ASSETS },
      context,
    );
  return { fetch, cache, request, ASSETS, context };
}

describe('worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads only the fixed manifest and caches the compact response without the query', async () => {
    const { request, fetch, cache } = setup();
    fetch.mockResolvedValue(Response.json(manifest));
    const response = await request('/api/photos?url=https://example.org');
    expect(fetch).toHaveBeenCalledWith(
      'https://r2.photos.mislavjc.com/variants/r2-manifest.json',
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(
      Effect.runSync(decodeManifest(manifest)),
    );
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(cache.put).toHaveBeenCalledWith(
      'https://example.com/api/photos',
      expect.any(Response),
    );
    cache.match.mockResolvedValue(Response.json([]));
    expect(await (await request('/api/photos')).json()).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('streams PNGs only from the fixed zoom-12 terrain endpoint', async () => {
    const { request, fetch } = setup();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    fetch.mockResolvedValue(
      new Response(bytes, { headers: { 'Content-Type': 'image/png' } }),
    );
    const response = await request(
      '/api/terrain/0/4095.png?url=https://example.org',
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/0/4095.png',
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Cache-Control')).toContain('public');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it('serves upstream responses when the edge cache is unavailable', async () => {
    const { request, fetch, cache, context } = setup();
    cache.match.mockRejectedValue(new Error('miss'));
    cache.put.mockRejectedValue(new Error('write failed'));
    fetch.mockResolvedValue(Response.json(manifest));
    expect((await request('/api/photos')).status).toBe(200);
    await expect(context.waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined();
  });

  it('rejects invalid tiles and writes without touching upstreams or assets', async () => {
    const { request, fetch, ASSETS } = setup();
    for (const tile of [
      '4096/0',
      '0/4096',
      '1/-1',
      '1.2/2',
      '1/2/3',
      '1/%2F',
    ]) {
      expect((await request(`/api/terrain/${tile}.png`)).status).toBe(404);
    }
    expect((await request('/api/photos', 'POST')).status).toBe(405);
    expect((await request('/api/terrain/1/2.png', 'POST')).status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
    expect(ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('returns uncached errors for rejected fetches, bad status, invalid JSON and non-PNG tiles', async () => {
    const { request, fetch, cache } = setup();
    fetch
      .mockRejectedValueOnce(new Error('private failure'))
      .mockResolvedValueOnce(Response.redirect('https://example.org'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response('invalid json'))
      .mockResolvedValueOnce(new Response('not a tile'));
    for (const path of [
      '/api/photos',
      '/api/photos',
      '/api/terrain/1/2.png',
      '/api/photos',
      '/api/terrain/1/2.png',
    ]) {
      const response = await request(path);
      expect(response.status).toBe(502);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({
        error: expect.stringMatching(
          /^(Invalid manifest|Upstream unavailable)$/,
        ),
      });
    }
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('passes site requests through to the assets binding', async () => {
    const { request, fetch } = setup();
    expect(await (await request('/photo/123')).text()).toBe('asset');
    expect(fetch).not.toHaveBeenCalled();
  });
});
