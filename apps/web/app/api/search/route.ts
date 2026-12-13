import { getCloudflareContext } from '@opennextjs/cloudflare';

declare global {
  interface CloudflareEnv {
    PHOTO_SEARCH?: { fetch: typeof fetch };
  }
}

export async function POST(request: Request) {
  const port = process.env.PHOTO_SEARCH_PORT;
  const cloud = process.env.PHOTO_SEARCH_ENABLED === '1';
  if (!cloud && (!port || !/^\d{1,5}$/.test(port)))
    return new Response(null, { status: 404 });
  if (
    request.headers.get('content-type') !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  )
    return new Response(null, { status: 403 });
  const client = request.headers.get('cf-connecting-ip');
  if (
    cloud &&
    (!client ||
      request.headers.get('origin') !== new URL(request.url).origin ||
      request.headers.get('sec-fetch-site') !== 'same-origin')
  )
    return new Response(null, { status: 403 });
  const length = Number(request.headers.get('content-length'));
  if (!Number.isInteger(length) || length < 1 || length > 1024)
    return new Response(null, { status: 413 });

  try {
    const body = await request.text();
    if (body.length > 1024) return new Response(null, { status: 413 });
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]),
    };
    const matches = cloud
      ? await getCloudflareContext().env.PHOTO_SEARCH!.fetch(
          'https://search.internal/',
          {
            ...options,
            headers: {
              ...options.headers,
              'X-Search-Client': client!,
              ...(request.headers.get('Prefer') === 'wait=2' && {
                Prefer: 'wait=2',
              }),
            },
          },
        )
      : await fetch(`http://127.0.0.1:${port}/search`, options);
    return new Response(matches.body, {
      status: matches.status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Server-Timing': matches.headers.get('server-timing') ?? '',
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
