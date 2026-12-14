import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Photo } from './archive';
import { isTable, neighbourTable, similarity, type Table } from './similar';

const photos: Photo[] = Array.from({ length: 6 }, (_, i) => ({
  id: `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`,
  date: new Date(Date.UTC(2026, 2, 8, 15, i)).toISOString(),
  w: 900,
  h: 600,
  aperture: null,
  iso: null,
  mm: null,
  shutter: null,
  lat: null,
  lon: null,
  place: null,
}));

const removed = '00000000-0000-7000-8000-999999999999';
const table: Table = {
  archive: 'test',
  model: 'siglip2-base-patch16-224@test',
  ids: [...photos.slice(0, 4).map((photo) => photo.id), removed],
  similar: [[2, 4, 1], [0], [], [3, 0], [0]],
};

describe('similar photo table', () => {
  it('accepts only ID lists with in-range neighbour positions', () => {
    expect(isTable(table)).toBe(true);
    expect(isTable({ ...table, similar: [[5]] })).toBe(false);
    expect(isTable({ ...table, similar: [[0.5], [], [], [], []] })).toBe(false);
    expect(isTable({ ...table, ids: [1, 2, 3, 4, 5] })).toBe(false);
    expect(isTable({ ...table, model: undefined })).toBe(false);
    expect(isTable(null)).toBe(false);
  });

  it('keeps the precomputed order and skips photos the archive no longer has', () => {
    const find = neighbourTable(table, photos);
    expect(find(photos[0]!)).toEqual([photos[2], photos[1]]);
    expect(find(photos[1]!)).toEqual([photos[0]]);
  });

  it('offers nothing for new imports, empty rows or a row naming only itself', () => {
    const find = neighbourTable(table, photos);
    expect(find(photos[5]!)).toBeUndefined();
    expect(find(photos[2]!)).toBeUndefined();
    expect(find(photos[3]!)).toEqual([photos[0]]);
  });
});

describe('similar photo loading', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches the table once and retries after a failure', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(new Response(JSON.stringify(table)));
    vi.stubGlobal('fetch', fetch);
    const similar = similarity(photos, '/gallery/similar.json');
    expect(similar.find(photos[0]!)).toBeUndefined();
    expect(await similar.load()).toBeUndefined();
    const [first, second] = await Promise.all([similar.load(), similar.load()]);
    expect(first).toBe(second);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(similar.find(photos[0]!)).toEqual([photos[2], photos[1]]);
  });

  it('ignores an invalid table', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ ids: [] }))),
    );
    const similar = similarity(photos, '/gallery/similar.json');
    expect(await similar.load()).toBeUndefined();
    expect(similar.find(photos[0]!)).toBeUndefined();
  });
});
