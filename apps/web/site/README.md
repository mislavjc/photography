# Photography v2

The Next.js App Router serves the archive and direct photo links. `app/page.tsx`
renders the shell and preloads `/api/photos`. The client component mounts the
camera once. It uses the native History API for photo navigation, so moving the
camera and opening a print require neither a React state update per frame nor
another page request. Next route handlers call the Effect services in
`site/src/worker.ts`. OpenNext packages the same app for Cloudflare Workers.
Vite+ is only used for tooling, not as a second site.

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

- Drag a print or the space between prints, swipe with one finger, or scroll
  with two fingers on a trackpad. A flick keeps moving until it settles.
  Press anywhere on the canvas to stop it, or pause before releasing for
  precise placement. Arrow keys pan in 100px steps.
- Pinch on the screen or trackpad, or turn a mouse wheel, to zoom at the
  fingers or pointer. `+` and `-` zoom around the viewport centre. Press `0`
  to reset. Zoom ranges from 25% to 500%.
- Click or tap a print to open it. The back button, Escape and browser Back
  return to the same pan and zoom, even after visiting related photos.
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
  The same heading stays in place while the arrow fades out and About
  returns. Auto-hide starts once the returning print lands.
  `/about` shows regional photograph density, then pairs each camera with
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

## Photo and terrain previews

The existing CLI writes photo ThumbHashes to the public manifest. `/api/photos`
passes them through with the matching terrain ThumbHash for each recorded GPS
point. The gallery decodes only the prints it needs and keeps a bounded cache.
It swaps in real images after decode, and terrain after the entire tile crop
renders. A failed request leaves its preview visible. Unavailable hashes get
a neutral fallback. No GPS means no map. The six curated About photographs
include their manifest hashes so they don't have to wait for the archive API.

To refresh terrain previews after imports or changes to GPS, projection or tint,
run from the repo root:

```sh
pnpm --filter @repo/cli exec tsx scripts/generate-terrain-hashes.ts
```

This reads the public manifest and elevation tiles, reuses identical projected
crops, and rewrites only `apps/web/site/src/terrain-hashes.json`. Review and
commit that file with the site. No credentials, uploads or R2 changes are needed.

After GPS imports, run `pnpm --filter @repo/cli exec tsx scripts/generate-atlas.ts`
and commit `apps/web/app/atlas.webp` and `atlas.json`. The script projects the
[public-domain Natural Earth land layer](https://www.naturalearthdata.com/about/terms-of-use/)
and groups the same public manifest by the nearest five degrees of latitude
and longitude. Both size and opacity of the glow increase with the logarithm
of each cell count. The output is a static image, its ThumbHash and a total,
not an array of coordinates. No projection library or map tiles load on About.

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
- `/map`, `/timeline`, semantic search, theme controls, analytics and
  legacy-domain redirects are not carried over. Unknown
  navigation paths return to the canvas. Review these gaps before cutover.
- The old CLI's authenticated `POST /api/revalidate` has no equivalent yet.
  The new manifest cache refreshes on a five-minute TTL instead. Keep the CLI,
  R2, search infrastructure and current domain unchanged until the release plan
  covers this and the route gaps above.
- Previous route sources remain under `apps/web/legacy`, with their shared
  `components` and `lib`. The old navigation suite (`pnpm test:e2e:next`) targets
  that former experience, not V2. Only `apps/web/app` defines active routes.
