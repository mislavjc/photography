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

it('bounds a warm notification without delaying edits or restarting the model', async () => {
  vi.useFakeTimers();
  try {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(
      () => new Promise<Response>((resolve) => (finish = resolve)),
    );
    const container = {
      running: true,
      getTcpPort: () => ({ fetch }),
      setInactivityTimeout: vi.fn(),
    };
    const storage = {
      kv: { get: vi.fn(), put: vi.fn() },
      setAlarm: vi.fn(),
    };
    const gallery = new GallerySearch(
      { storage, container, waitUntil: vi.fn() } as never,
      { INDEX_SHA256: digest } as Env,
    );
    const warm = () =>
      gallery.fetch(
        new Request('https://gallery/warm', {
          method: 'POST',
          headers: { Prefer: 'wait=2' },
        }),
      );
    const first = warm();
    await vi.advanceTimersByTimeAsync(0);
    expect(
      (await gallery.fetch(new Request('https://gallery/search'))).status,
    ).toBe(202);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await first).status).toBe(202);
    const second = warm();
    await vi.advanceTimersByTimeAsync(0);
    finish(new Response(digest));
    expect((await second).status).toBe(204);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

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
