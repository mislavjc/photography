# Photography v2

Next.js App Router route handlers serve the archive, photo links, About, APIs
and social cards. OpenNext packages the same app for Cloudflare Workers.
`app/document.ts` renders HTML using Hono's escaping template helper. Only
the compiled stylesheet is inserted as raw text. Since the camera already
owns the DOM, it mounts directly without shipping a React hydration runtime.
History API navigation preserves the camera and avoids page requests.

Vite+ bundles two browser entries and fonts under `public/gallery/` and writes
the minified CSS to `site/dist/style.json` for Next to inline. There is no
second site or Vite server. `pnpm build`, `pnpm typecheck` and `pnpm dev`
generate these files; use those scripts instead of invoking Next directly.
The dev script watches the client sources. Refresh after browser-only edits.

## Run locally

Use Node 22.18+ on the 22.x line or Node 24.11+ on the 24.x line. Run these
commands from the repo root with pnpm 10.30.3:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Next prints (usually `http://localhost:3000`). The archive uses
public read-only data; no Cloudflare login is needed locally.

## Navigate All photos

The back controls share a 12px mask rendered at 4× from Central Icons
`IconArrowLeft`, square outlined, radius 0, stroke 1.5 (1.2.38). Only this
render is embedded in the app under the [Central license](https://iconists.co/license).
Building the site needs neither a private package nor a license key.

- Refresh keeps the pan and zoom for the current history entry. The URL
  still chooses the photo or About page. After refreshing either view,
  **All photos** returns to the originating canvas. New tabs and direct
  links do not read another tab’s position. Camera saves happen after
  motion settles, on navigation, or just before a pending reload, without
  using local or session storage.
- Drag a print or the space between prints, swipe with one finger, or scroll
  with two fingers on a trackpad. A flick keeps moving until it settles.
  Press anywhere on the canvas to stop it, or pause before releasing for
  precise placement. Arrow keys pan in 100px steps.
- Pinch on the screen or trackpad, or turn a mouse wheel, to zoom at the
  fingers or pointer. `+` and `-` zoom around the viewport centre. Press `0`
  to reset. Zoom ranges from 25% to 500%.
- Click or tap a print to open it. The back button, Escape and browser Back
  return to the same pan and zoom, even after visiting related photos.
- Click a point in the main photograph or double-tap it on a phone to
  inspect it at 4× fit, or 1.4× viewport cover if larger. Pinch or use the
  wheel to zoom at the pointer up to 16× fit, then drag to look around.
  A click or tap, `0` or Escape fits the same photo again.
  `+` and `-` adjust magnification; arrow keys pan while enlarged. At fit,
  the usual arrow navigation, horizontal swipes and page scrolling resume.
  Only inspection requests the 2560px-wide WebP. The existing image stays
  on screen while it decodes or if the request fails. This is a compressed
  rendition, not the original. Zooming beyond its pixels adds no detail.
- In detail, Left and Right step through the archive. Tab to Related photos
  and use Up/Down in the column or Left/Right in the compact row to move
  focus without opening a photo. Home/End reach the first/last visible
  print. Enter or Space opens it. Vercel UI SDK's `spatialMove` from
  `@ui-sdk/core` chooses the focus target from the visible buttons only.
  Changing the photo via a related print turns just the changed settings
  around their arc centres. The scales share the photo's timing.
  A second change interrupts from the visible angles; the indices stay fixed.
- On a phone, swipe the main photo to move through the original and its
  three nearest frames, or tap one of the three shortcuts below. Only the
  selected shortcut changes, swapping with the previous photo. A horizontal
  drag follows the finger, then settles in 200ms or cancels in 170ms. A tap
  dissolves in place in 180ms. Vertical drags still scroll the detail.
  Desktop keeps the 300ms flight from the selected print.
- Nearby terrain moves under the fixed dot by the change in projected crop
  center. Changes larger than a third of the crop in either axis dissolve;
  an identical center reuses the map. Six rendered crops are kept for
  reversals. Missing locations hide the map rather than implying a route.
- The top-left navigation fades away after 2.4 seconds. Move to the corner,
  focus the About link with Tab or Home, or tap empty space to reveal it.
  It sits directly over the full-height canvas, with no header surface or clip.
  The heading stays anchored while its label eases back into the space
  left by the fading arrow. Auto-hide starts once the returning print lands.
  `/about` shows an Equal Earth map of the whole archive, then pairs each camera with
  three photographs chosen from its public EXIF records. Returning keeps
  the same camera. A direct visit to `/about` needs neither the field nor
  the full photo manifest.

Browsers do not reliably report the device behind a wheel event. The site
treats smooth, two-axis streams as pan and coarse vertical ticks as zoom.
Ctrl-wheel explicitly zooms. Motion's spring smooths wheel steps and `+`/`-`
in logarithmic scale. Each step keeps the current velocity and uses the new
pointer or keyboard anchor, even on reversal. Mouse and touch releases use
the recent pointer velocity; slow gestures and a 90ms hold stop in place.
Pinch stays one-to-one and trackpad scrolling uses native momentum only.
Reduced motion skips
spring, glide and print transitions. Opening uses the print's measured screen
rectangle. Back shrinks the photo to its current screen position, including
the field projection when a related print isn't mounted.

The field keeps fixed print coordinates and
transforms a single layer each frame. For large archives it mounts the visible
prints immediately plus one cell of overscan. When zoomed out, it spreads
new offscreen work across frames after the first eight fresh prints and
retains up to 512 small prints for reversals, versus 64 at normal scale. It allows
18 concurrent loads for thumbnails up to 240px wide, reducing the limit to
six for larger images and five while moving through a dense overview.
During a zoom it waits for 120ms of quiet before
upgrading to the sharper WebP size. The layer rasterizes at power-of-two
intervals: CSS `zoom` changes the paint resolution and the inverse `scale`
keeps the same world coordinates. This avoids painting a full-size layer for
hundreds of tiny prints at 25%.

## Optional visual search

With the [local CPU companion](../../search-local/README.md) enabled, use
Search in the archive navigation or ⌘K / Ctrl K to describe a photograph.
Matches appear on the canvas as you type. The previous results stay visible
until the new ones are ready. Opening a print and returning keeps the query,
ranking and position. Escape or Clear exits search and restores the original
camera. Search itself is in-memory; refreshing restores the archive, not the
query. Without a configured companion the normal site needs no model files.
The optional [private Cloudflare backend](../../search-local/CONTAINERS.md)
uses a service binding, not the local port. Search intent starts the model;
the gallery itself makes no warm request.

## Find similar

On a photo, **Find similar** (top right) returns to the canvas with the
photo first and up to 24 visually similar prints after it. It needs neither
the search service nor a request beyond one static table,
`/gallery/similar.json`, which the gallery fetches at low priority the first
time a photo opens. The table lists public photo IDs and, for each, the
positions of its neighbours; it holds no vectors. Photos missing from the
table (new imports) show no button until it is regenerated; see
[neighbours](../../search-local/README.md#find-similar-neighbours).

Results reuse search: the panel shows the source print in place of the phrase,
and following it reopens that photo. Opening a result and coming back keeps
the ranking and position. Escape returns to the view before Find similar:
the same phrase and position after a text search, otherwise the archive at
its previous camera. Clear always restores the archive.

## Photo and terrain previews

The existing CLI writes photo ThumbHashes to the public manifest. `/api/photos`
passes them through with the matching terrain ThumbHash for each recorded GPS
point. The gallery decodes only the prints it needs and keeps a bounded cache.
It swaps in real images after decode, and terrain after the entire tile crop
renders. A failed request leaves its preview visible. Unavailable hashes get
a neutral fallback. No GPS means no map. The six curated About photographs
include their manifest hashes so they don't have to wait for the archive API.
The camera strip uses local 160px WebPs. When the selection in `app/cameras.ts`
changes, run `pnpm --filter @repo/cli exec tsx scripts/generate-camera-samples.ts`
and commit the matching `apps/web/public/cameras/` files. The script checks
decoded pixels after removing EXIF and XMP. Retire unused samples manually.

The archive uses the same validated five-minute manifest cache as the API to
render its first row as real links. The first two small WebPs and the initial
photo on direct links can travel in the HTML. The server drops only EXIF and
XMP chunks, retaining the compressed pixels and color profile. If fetching a
preview fails it falls back to the public image URL. The browser reuses loaded
images, upgrades resolution when the displayed pixel budget requires it, and
doesn't load the grid behind a direct photo until the visitor returns. The
server validates the manifest with Effect Schema. The client uses Effect Micro
for requests, timeouts and cancellation instead of revalidating every record.

To refresh terrain previews after imports or changes to GPS, projection or tint,
run from the repo root:

```sh
pnpm --filter @repo/cli exec tsx scripts/generate-terrain-hashes.ts
```

This reads the public manifest and elevation tiles, reuses identical projected
crops, and rewrites only `apps/web/site/src/terrain-hashes.json`. Review and
commit that file with the site. No credentials, uploads or R2 changes are needed.

After GPS imports, run `pnpm --filter @repo/cli exec tsx scripts/generate-atlas.ts`
with [uv](https://docs.astral.sh/uv/) installed and commit `apps/web/app/atlas.svg`
and `atlas.json` together. Only this offline task needs Python 3.12 and the
pinned geospatial packages. It groups locations into H3 resolution-5 cells,
then counts photographs within 600 km of each point on a 44 km grid. It
interpolates contours and clips them to the [Natural Earth 1:50m land layer](https://www.naturalearthdata.com/about/terms-of-use/).
City labels use direct distances to grouped cell centers before interpolation.
Windows overlap; don't add city counts. The JSON includes the key, city
counts, ThumbHash and a compact image of the same plate for small screens.
No coordinates, tile requests or projection library are needed on About.

## Check a change

Run these commands from `apps/web`:

| Command             | What it does                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm check`        | Checks formatting, lint rules and types with Vite+.                                                         |
| `pnpm format`       | Rewrites files with the formatter.                                                                          |
| `pnpm lint`         | Runs type-aware lint rules.                                                                                 |
| `pnpm typecheck`    | Runs TypeScript against the client, Worker and tooling projects.                                            |
| `pnpm test`         | Runs the V2 tests once in Node.                                                                             |
| `pnpm test:e2e`     | Builds and checks the desktop and touch flows in Chromium. Set `CHROMIUM_PATH` to use an installed browser. |
| `pnpm build`        | Runs `next build`. Use `pnpm start` for the production Next server.                                         |
| `pnpm build:worker` | Builds Next in standalone mode and packages the result under `.open-next`.                                  |
| `pnpm preview`      | Builds and previews the OpenNext Worker locally.                                                            |
| `pnpm infra:check`  | Builds the Worker and runs Wrangler's local `--dry-run`.                                                    |

Name Worker tests `site/src/**/*.spec.ts` and import helpers from `vite-plus/test`.
The root test command uses a different Vitest version and picks up `*.test.ts`.

## Infrastructure

In `apps/web`, `wrangler.json` defines the Worker name, compatibility date,
static assets and self binding. The OpenNext build uses `--noMinify`: its
extra minification pass can coerce Effect symbol keys to strings at module
initialization. Next still optimizes the client bundle. Always smoke-test a
real `/api/photos` request on the local Worker, not just a dry-run.
`alchemy.run.ts` uses those settings to publish the same build that
`pnpm infra:check` inspects. The dry run checks the bundle and bindings without
running Alchemy or uploading anything. It doesn't check account permissions.

Only run `pnpm infra:deploy` from `apps/web` when you intend to publish to
Cloudflare. It requires Bun, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`
and `ALCHEMY_PASSWORD`. Keep credentials out of git. Recover the previous
state and password before reusing a stack: the entry moved from `apps/web/site`
to `apps/web`, so check for state in the previous `.alchemy/` directory.
The `photography-v2` stack manages one
Worker on `workers.dev`. It doesn't adopt the existing bucket, KV namespace or
search Worker. The repo root's infrastructure commands manage those separately.

## Before cutover

Treat a merge to `main` as a production deployment. Vercel deployed the last
merge. Both public names were DNS-only CNAMEs to Vercel at review time.
Verify the production branch, domain auto-assignment and current deployment
in Vercel. Keep that deployment and its aliases available for rollback.
Record the DNS targets, proxy flags, TTLs and active Worker version privately.

`middleware.ts` redirects only `photography.mislavjc.com` to the fixed HTTPS
origin `https://photos.mislavjc.com` with a 308. It forwards the path and
query before normalizing trailing slashes. A `next.config` wildcard alone
can emit a literal `/:path*` at the root and split encoded query values on
OpenNext. This adapter version supports Edge middleware, not Next 16's Node
proxy. Check root, `/photo/<uuid>.jpg`, `/<uuid>.jpg`, a static file and
`?x=1&x=2&ref=a%26b` without following redirects. The primary and preview
hosts must serve pages without a domain redirect.

For a Cloudflare cutover, get explicit approval before each production step:

1. Leave the legacy hostname on Vercel. Cloudflare serves matching static
   files before invoking this Worker. To move the legacy host later, first
   configure an exact-host 308 Single Redirect with the original path and
   query, ahead of static assets, and proxy that name. Do not wildcard either
   hostname: `r2.photos.mislavjc.com` and `r2.photography.mislavjc.com` are
   independent R2 endpoints.
2. Deploy the reviewed head to the separate production Worker, not the
   preview name. Check the API, representative photos, terrain, About, both
   social cards and cold-render CPU on `workers.dev` before moving traffic.
3. A Worker route needs a proxied DNS record. Verify edge TLS and the origin
   certificate first. Bind only `photos.mislavjc.com/*` to that Worker and
   proxy only the primary name. A Worker Custom Domain is an alternative,
   not an extra step: it cannot coexist with the same-name CNAME. Recheck
   TLS, both hosts, static assets, deep links and both R2 manifests. Wait
   through the old DNS TTL before considering a separate merge.
4. To roll back, verify the saved Vercel deployment first. If `main` moved
   the aliases, use Vercel Instant Rollback and verify the origin before
   removing the exact Worker route and restoring the DNS target, proxy flag
   and TTL. For later Worker upgrades, revert the version and assets together.
   Recheck both sites and R2 during propagation and after caches settle.
   Browsers may retain permanent redirects even after rollback.

## Route coverage

- `/` shows the full archive. `/photo/<uuid>`, `/photo/<uuid>.jpg`, the old
  `/<uuid>.jpg` form and `/random` resolve to a detail view. Related frames
  favour nearby capture times and similar orientation. Left/right arrow keys
  navigate by date. Escape and **← All photos** return to the canvas.
- The Worker reads `r2.photos.mislavjc.com/variants/r2-manifest.json` and
  returns only the display fields at `/api/photos`. The browser requests
  thumbnails and larger WebP variants from the same public photo origin.
  The map renders zoom-12 [Terrarium elevation tiles](https://registry.opendata.aws/terrain-tiles/)
  through a read-only Worker endpoint. Bands represent relative elevations, not a
  road or shoreline survey. No GPS means no map. A tile failure retains the
  terrain preview, or shows coordinates when no preview exists.
- Home and direct photo links include Open Graph and large Twitter cards.
  The four dusk prints are a static 1200×630 PNG. `/og/<uuid>` looks up an
  archive entry and renders its uncropped JPEG and available settings with
  Next's `ImageResponse`. The Worker caches the result for 24 hours.
- `/map`, `/timeline`, the legacy Gemini search, theme controls and analytics
  are not carried over. Unknown
  navigation paths return to the canvas. Review these gaps before cutover.
- The old CLI's authenticated `POST /api/revalidate` has no equivalent yet.
  The new manifest cache refreshes on a five-minute TTL instead. Keep the CLI,
  R2, search infrastructure and current domain unchanged until the release plan
  covers this and the route gaps above.
- Previous route sources remain under `apps/web/legacy`, with their shared
  `components` and `lib`. The old navigation suite (`pnpm test:e2e:next`) targets
  that former experience, not V2. Only `apps/web/app` defines active routes.
