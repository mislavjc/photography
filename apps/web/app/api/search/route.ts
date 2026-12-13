export async function POST(request: Request) {
  const port = process.env.PHOTO_SEARCH_PORT;
  if (!port || !/^\d{1,5}$/.test(port))
    return new Response(null, { status: 404 });
  if (
    request.headers.get('content-type') !== 'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  )
    return new Response(null, { status: 403 });
  if (Number(request.headers.get('content-length') ?? Infinity) > 1024)
    return new Response(null, { status: 413 });

  try {
    const body = await request.text();
    if (body.length > 1024) return new Response(null, { status: 413 });
    const matches = await fetch(`http://127.0.0.1:${port}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]),
    });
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
