import { expect, it, vi } from 'vitest';

import { POST } from './route';

const search = vi.hoisted(() => vi.fn());
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { PHOTO_SEARCH: { fetch: search } } }),
}));

it('forwards only the bounded wait preference and relays the shared limit', async () => {
  vi.stubEnv('PHOTO_SEARCH_ENABLED', '1');
  try {
    const body = JSON.stringify({ query: 'rain' });
    const send = (prefer: string) =>
      POST(
        new Request('https://gallery.test/api/search', {
          method: 'POST',
          headers: {
            Origin: 'https://gallery.test',
            'Sec-Fetch-Site': 'same-origin',
            'CF-Connecting-IP': '192.0.2.1',
            'Content-Type': 'application/json',
            'Content-Length': String(body.length),
            Prefer: prefer,
          },
          body,
        }),
      );
    search.mockResolvedValueOnce(new Response(null, { status: 202 }));
    expect((await send('wait=60')).status).toBe(202);
    expect(search.mock.calls[0]![1].headers).not.toHaveProperty('Prefer');
    search.mockResolvedValueOnce(
      Response.json({ limit: 'daily' }, { status: 429 }),
    );
    const response = await send('wait=2');
    expect(search.mock.calls[1]![1].headers).toMatchObject({
      Prefer: 'wait=2',
      'X-Search-Client': '192.0.2.1',
    });
    expect(response.status).toBe(429);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ limit: 'daily' });
  } finally {
    vi.unstubAllEnvs();
  }
});
