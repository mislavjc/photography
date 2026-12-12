import { after } from 'next/server';

import type { Photo } from '../../../site/src/archive';
import { respond } from '../../../site/src/worker';
import { isPhotoId } from '../metadata';
import { photoCard } from '../opengraph-image-card';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isPhotoId(id)) return new Response(null, { status: 404 });

  const key = new URL(`/og/${id}`, request.url).href;
  const cache =
    typeof caches === 'undefined'
      ? null
      : await caches.open('photo-cards-v1').catch(() => null);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;

  const archive = await respond(
    new Request(new URL('/api/photos', request.url)),
    { waitUntil: after },
  );
  if (!archive.ok) return archive;
  const photos: Photo[] = await archive.json();
  const photo = photos.find((item) => item.id === id);
  if (!photo) return new Response(null, { status: 404 });

  const width = photo.h > photo.w ? 480 : 800;
  const image = await fetch(
    `https://r2.photos.mislavjc.com/variants/grid/jpeg/${width}/${photo.id}.jpeg`,
    { redirect: 'manual', signal: AbortSignal.timeout(15_000) },
  ).catch(() => null);
  if (
    image?.status !== 200 ||
    image.headers.get('Content-Type') !== 'image/jpeg'
  ) {
    return new Response(null, { status: 502 });
  }
  const response = photoCard(photo, await image.arrayBuffer());
  if (cache) after(cache.put(key, response.clone()).catch(() => undefined));
  return response;
}
