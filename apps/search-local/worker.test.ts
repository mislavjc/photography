import { expect, it, vi } from 'vitest';
import worker, { GallerySearch } from './worker';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      protected ctx: object,
      protected env: object,
    ) {}
  },
}));

const digest = 'a'.repeat(64);

it('never reaches the object with a disabled release, malformed query or denied client', async () => {
  const limit = vi.fn().mockResolvedValue({ success: false });
  const jurisdiction = vi.fn();
  const env = {
    INDEX_SHA256: 'disabled',
    GALLERY: { jurisdiction },
    EDITS: { limit },
  };
  const send = (query: string) => {
    const body = JSON.stringify({ query });
    const request = new Request('https://private/', {
      method: 'POST',
      headers: {
        'X-Search-Client': 'test',
        'Content-Length': String(body.length),
      },
      body,
    });
    return worker.fetch(request, env as Env);
  };
  expect((await send('rain')).status).toBe(404);
  env.INDEX_SHA256 = digest;
  expect((await send(' ')).status).toBe(400);
  expect((await send('rain')).status).toBe(429);
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: 'test' });
  expect(jurisdiction).not.toHaveBeenCalled();
});

it('shares startup, reads one fixed index and shuts down at the reserved deadline', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
  try {
    const port = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ ids: ['tram'] }));
    const container = {
      images: { base: 'model' },
      running: false,
      start: vi.fn(() => {
        container.running = true;
      }),
      setInactivityTimeout: vi.fn(),
      destroy: vi.fn(),
      getTcpPort: () => ({ fetch: port }),
    };
    const values = new Map();
    const storage = {
      kv: { get: values.get.bind(values), put: values.set.bind(values) },
      setAlarm: vi.fn(),
    };
    const waitUntil = vi.fn();
    const get = vi.fn().mockResolvedValue({ size: 5, body: 'index' });
    const env = { INDEX_SHA256: digest, INDEX: { get } };
    const gallery = new GallerySearch(
      { storage, container, waitUntil } as never,
      env as Env,
    );
    const request = new Request('https://gallery/search', {
      method: 'POST',
      body: '{"query":"tram"}',
    });
    const warm = new Request('https://gallery/warm');
    expect((await gallery.fetch(warm)).status).toBe(202);
    expect((await gallery.fetch(request)).status).toBe(202);
    await waitUntil.mock.calls[0]![0];
    expect(get).toHaveBeenCalledExactlyOnceWith(`indexes/${digest}.npz`);
    expect(container.start).toHaveBeenCalledTimes(1);
    expect(container.start).toHaveBeenCalledWith(
      expect.objectContaining({ enableInternet: false }),
    );
    expect((await gallery.fetch(warm)).status).toBe(204);
    expect(await (await gallery.fetch(request)).json()).toEqual({
      ids: ['tram'],
    });
    clock.mockReturnValue(31_000);
    await gallery.fetch(warm);
    clock.mockReturnValue(60_000);
    await gallery.alarm();
    expect(container.destroy).not.toHaveBeenCalled();
    expect(storage.setAlarm).toHaveBeenLastCalledWith(91_000);
    clock.mockReturnValue(91_000);
    await gallery.alarm();
    expect(container.destroy).toHaveBeenCalledTimes(1);
  } finally {
    clock.mockRestore();
  }
});
