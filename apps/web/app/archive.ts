import { html } from 'hono/html';
import { after } from 'next/server';

import type { Photo } from '../site/src/archive';
import { layout } from '../site/src/collection';
import { imageUrl } from '../site/src/image';
import { respond } from '../site/src/worker';

import { atlas } from './about-atlas';
import { documentResponse } from './document';
import { firstImage } from './first-image';

async function firstRow(request: Request) {
  const response = await respond(
    new Request(new URL('/api/photos', request.url)),
    { waitUntil: after },
  );
  if (!response.ok) return [];
  const photos: Photo[] = await response.json();
  const first = photos.slice(0, 10);
  const desktop = layout(first, 2400).prints;
  const phone = layout(first, 800).prints;
  return Promise.all(
    first.map(async ({ id, date }, index) => {
      const print = desktop[index]!;
      const compact = phone[index]!;
      const src = index < 2 ? await firstImage(id, 160) : imageUrl(id, 160);
      return html`<a
        class="first-print"
        href="/photo/${id}"
        style="--left:${print.x}px;--top:${print.y}px;--width:${print.w}px;--height:${print.h}px;
               --x:${compact.x}px;--y:${compact.y}px;--w:${compact.w}px;--h:${compact.h}px"
        ><img
          src="${src}"
          data-photo="${id}"
          loading="${index < 2 ? 'eager' : 'lazy'}"
          alt="${date.slice(0, 16).replace('T', ' ')}"
      /></a>`;
    }),
  );
}

export async function archive(request: Request, id?: string) {
  const cloud = process.env.PHOTO_SEARCH_ENABLED === '1';
  const search = cloud || !!process.env.PHOTO_SEARCH_PORT;
  const image = id && (await firstImage(id, 960));
  const row =
    new URL(request.url).pathname === '/' ? await firstRow(request) : [];
  return documentResponse(
    'archive',
    html`
      <div id="archive">
        <nav id="title" aria-label="Archive">
          <button
            type="button"
            id="back"
            aria-label="← All photos"
            inert
          ></button>
          <h1><span>All photos</span></h1>
          <a href="/about">About</a>
          ${search &&
          html`<button
            type="button"
            id="find"
            aria-keyshortcuts="Meta+k Control+k"
            aria-controls="search"
          >
            Search
            <span aria-hidden="true" hidden><kbd></kbd> <kbd>K</kbd></span>
          </button>`}
        </nav>
        <search id="search" data-prewarm="${cloud ? '1' : '0'}" hidden>
          <label>
            <input
              type="search"
              aria-label="Search photos"
              aria-describedby="search-status"
              placeholder="Describe a photo"
              maxlength="160"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
            />
          </label>
          <a href="/" class="source" hidden><img alt="" /></a>
          <span id="search-status" role="status"></span>
          <button type="button">Cancel</button>
        </search>
        <section id="canvas" aria-label="All photos" tabindex="0">
          <div id="prints"></div>
        </section>
        <section
          id="${id ? 'cover' : 'detail'}"
          aria-label="Photo"
          ${!id && html`hidden`}
        >
          <div id="stage">
            <div id="map" hidden></div>
            <div id="scales"></div>
            <nav id="related" aria-label="Related photos"></nav>
            <button
              id="frame"
              type="button"
              aria-label="Zoom in on photo"
              aria-keyshortcuts="+ ="
            >
              ${id &&
              html`<img
                data-photo="${id}"
                src="${image}"
                fetchpriority="high"
                alt="Photograph by Mislav Jovanic"
              />`}
            </button>
          </div>
        </section>
        <button type="button" id="similar" hidden>Find similar</button>
        <div id="status" role="status">
          ${row.length > 0 &&
          html`<div class="first-row">
            <script>
              {
                const camera = history.state?.camera;
                if (camera) {
                  const { x, y, zoom } = camera;
                  if (
                    [x, y, zoom].every(Number.isFinite) &&
                    zoom >= 0.25 &&
                    zoom <= 5
                  )
                    document.currentScript.parentElement.style.transform =
                      'translate3d(' +
                      x +
                      'px,' +
                      y +
                      'px,0) scale(' +
                      zoom +
                      ')';
                }
              }
            </script>
            ${row}
          </div>`}
        </div>
      </div>
      ${atlas(true)}
    `,
    id,
  );
}
