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

function placement(delay: number) {
  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const port = vi.fn(async (url: string) => {
    if (url.endsWith('/ready')) return new Response(null, { status: 503 });
    if (url.endsWith('/index')) {
      await sleep(1_600);
      return new Response(null, { status: 204 });
    }
    return Response.json({ ids: ['tram'], previews: [] });
  });
  const container = {
    running: false,
    images: { base: 'model' },
    start: vi.fn(() => {
      container.running = true;
    }),
    setInactivityTimeout: () => sleep(delay),
    getTcpPort: () => ({ fetch: port }),
    destroy: vi.fn(() => {
      container.running = false;
    }),
  };
  const values = new Map();
  const storage = {
    kv: { get: values.get.bind(values), put: values.set.bind(values) },
    setAlarm: vi.fn(),
  };
  const gallery = new GallerySearch(
    { storage, container, waitUntil: vi.fn() } as never,
    {
      INDEX_SHA256: digest,
      INDEX: { get: async () => ({ size: 5, body: 'index' }) },
    } as unknown as Env,
  );
  const binding = {
    fetch: (url: string, init: RequestInit) =>
      gallery.fetch(new Request(url, init)),
  };
  const env = {
    INDEX_SHA256: digest,
    EDITS: { limit: async () => ({ success: true }) },
    GALLERY: { jurisdiction: () => ({ getByName: () => binding }) },
  };
  const body = '{"query":"tram"}';
  const search = (retry: boolean, signal?: AbortSignal) =>
    worker.fetch(
      new Request('https://private/', {
        method: 'POST',
        headers: {
          'X-Search-Client': 'test',
          'Content-Length': String(body.length),
          ...(retry && { Prefer: 'wait=2' }),
        },
        body,
        signal,
      }),
      env as unknown as Env,
    );
  return { container, gallery, port, search, storage, values };
}

it('waits through fresh placement without renewing the minute or ranking cancelled input', async () => {
  vi.useFakeTimers({ now: 0 });
  try {
    const { search, values, storage, container, port, gallery } =
      placement(33_600);
    expect((await search(false)).status).toBe(202);
    await vi.advanceTimersByTimeAsync(30_100);
    const waiting = search(true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await waiting).status).toBe(202);
    await vi.advanceTimersByTimeAsync(1_300);
    const stale = new AbortController();
    const cancelled = search(true, stale.signal);
    const latest = search(true);
    stale.abort();
    await vi.advanceTimersByTimeAsync(1_800);
    expect((await cancelled).status).toBe(408);
    expect(await (await latest).json()).toEqual({
      ids: ['tram'],
      previews: [],
    });
    expect(port.mock.calls.map(([url]) => url)).toEqual([
      'http://model/ready',
      'http://model/index',
      'http://model/search',
    ]);
    expect(storage.setAlarm).toHaveBeenCalledExactlyOnceWith(60_000);
    expect(values.get('budget')).toEqual({
      day: 0,
      spent: 60_000,
      until: 60_000,
    });
    await vi.advanceTimersByTimeAsync(24_800);
    await gallery.alarm();
    expect(container.destroy).toHaveBeenCalledTimes(1);
    expect((await search(true)).status).toBe(503);
    expect(container.start).toHaveBeenCalledTimes(1);
    expect(storage.setAlarm).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('bounds a stuck placement and ignores late completion during backoff', async () => {
  vi.useFakeTimers({ now: 0 });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { search, container, port } = placement(46_000);
    expect((await search(false)).status).toBe(202);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(container.destroy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await search(false)).status).toBe(503);
    expect(port).not.toHaveBeenCalled();
    expect(container.start).toHaveBeenCalledTimes(1);
  } finally {
    error.mockRestore();
    vi.useRealTimers();
  }
});

it('keeps the covered tail usable, then discloses daily exhaustion until UTC rollover', async () => {
  vi.useFakeTimers({ now: 0 });
  try {
    const { search, container, values, storage, gallery } = placement(0);
    values.set('budget', { day: 0, spent: 1_200_000, until: 10_000 });
    expect((await search(false)).status).toBe(202);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await search(true)).status).toBe(200);
    await vi.advanceTimersByTimeAsync(8_000);
    await gallery.alarm();
    const denied = await search(false);
    expect(denied.status).toBe(429);
    expect(await denied.json()).toEqual({ limit: 'daily' });
    expect(container.start).toHaveBeenCalledTimes(1);
    expect(storage.setAlarm).not.toHaveBeenCalled();
    vi.setSystemTime(86_400_000);
    expect((await search(false)).status).toBe(202);
    expect(values.get('budget').spent).toBe(60_000);
  } finally {
    vi.useRealTimers();
  }
});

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
