import type { Metadata } from 'next';

export function isPhotoId(id: string) {
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}

export const size = { width: 1200, height: 630 };

export function socialMetadata(id?: string): Metadata {
  const images = [
    {
      url: id ? `/og/${id}` : '/og-home.png',
      alt: id
        ? 'Photograph by Mislav Jovanic'
        : 'Four photographs at dusk by Mislav Jovanic',
      type: 'image/png',
      ...size,
    },
  ];
  return {
    title: `${id ? 'Photograph' : 'All photos'} — Mislav Jovanic`,
    openGraph: {
      type: 'website',
      url: id ? `/photo/${id}` : undefined,
      images,
    },
    twitter: { card: 'summary_large_image', images },
  };
}
