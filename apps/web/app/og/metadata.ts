import { html } from 'hono/html';

import { SITE_CONFIG } from '../../lib/constants';

export function isPhotoId(id: string) {
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}

export const size = { width: 1200, height: 630 };

export function socialMetadata(title: string, id?: string) {
  const origin = `https://${SITE_CONFIG.domain}`;
  const url = origin + (id ? `/og/${id}` : '/og-home.png');
  const alt = id
    ? 'Photograph by Mislav Jovanic'
    : 'Four photographs at dusk by Mislav Jovanic';
  return html`
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${title}" />
    ${id && html`<meta property="og:url" content="${origin}/photo/${id}" />`}
    <meta property="og:image" content="${url}" />
    <meta property="og:image:alt" content="${alt}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="${size.width}" />
    <meta property="og:image:height" content="${size.height}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:image" content="${url}" />
    <meta name="twitter:image:alt" content="${alt}" />
  `;
}
