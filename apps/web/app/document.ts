import { html, raw } from 'hono/html';

import { css } from '../site/dist/style.json';

import { socialMetadata } from './og/metadata';

export async function documentResponse(
  view: 'about' | 'archive',
  body: ReturnType<typeof html>,
  photo?: string,
) {
  const about = view === 'about';
  const title = `${about ? 'About' : photo ? 'Photograph' : 'All photos'} — Mislav Jovanic`;
  const markup = await html`<!doctype html>
    <html lang="en" data-theme="light">
      <head>
        <meta charset="utf-8" />
        <meta
          name="viewport"
          content="width=device-width,initial-scale=1,viewport-fit=cover"
        />
        <meta name="theme-color" content="#ffffff" />
        <title>${title}</title>
        <link rel="icon" href="/icon.png" />
        ${!about &&
        html`<link rel="preconnect" href="https://r2.photos.mislavjc.com" />`}
        <style>
          ${raw(css)}
        </style>
        <link rel="modulepreload" href="/gallery/about.js" />
        ${!about &&
        html`<link rel="preload" href="/api/photos" as="fetch" crossorigin />`}
        <script
          type="module"
          src="/gallery/${about ? 'about' : 'main'}.js"
        ></script>
        ${socialMetadata(title, photo)}
      </head>
      <body>
        <main>${body}</main>
      </body>
    </html>`;
  return new Response(markup.toString(), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
