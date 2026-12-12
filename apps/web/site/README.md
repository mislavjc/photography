# Photography v2

This app runs on one Cloudflare Worker. Vite+ builds the browser entry
(`src/main.ts`) and the Worker (`src/worker.ts`) together. Cloudflare sends
`/api/*` to the Worker first and serves matching static files through `ASSETS`.

## Run locally

Use Node 22.18+ on the 22.x line or Node 24.11+ on the 24.x line. Run these
commands from the repo root with pnpm 10.30.3:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints (usually `http://localhost:3000`). The Cloudflare
plugin runs the Worker locally on the same port. You don't need a Cloudflare
account or the Next.js dev server.

## Check a change

Run these commands from `apps/web`:

| Command            | What it does                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `pnpm check`       | Checks formatting, lint rules and types with Vite+.                                                         |
| `pnpm format`      | Rewrites files with the formatter.                                                                          |
| `pnpm lint`        | Runs type-aware lint rules.                                                                                 |
| `pnpm typecheck`   | Runs TypeScript against the client, Worker and tooling projects.                                            |
| `pnpm test`        | Runs the V2 tests once in Node.                                                                             |
| `pnpm test:e2e`    | Builds and checks the desktop and touch flows in Chromium. Set `CHROMIUM_PATH` to use an installed browser. |
| `pnpm build`       | Writes static files to `dist/client` and the Worker to `dist/worker`.                                       |
| `pnpm preview`     | Serves the last build locally.                                                                              |
| `pnpm infra:check` | Builds and runs Wrangler's local `--dry-run` against that output.                                           |

Name Worker tests `site/src/**/*.spec.ts` and import helpers from `vite-plus/test`.
The root test command uses a different Vitest version and picks up `*.test.ts`.

## Infrastructure

`wrangler.json` defines the Worker name, compatibility date and asset routing.
`alchemy.run.ts` uses those settings to publish the same build that
`pnpm infra:check` inspects. The dry run checks the bundle and bindings without
running Alchemy or uploading anything. It doesn't check account permissions.

Only run `pnpm infra:deploy` from `apps/web` when you intend to publish to
Cloudflare. It requires Bun, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`
and `ALCHEMY_PASSWORD`. Keep credentials out of git and retain the local
`.alchemy/` state for future updates. The `photography-v2` stack manages one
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
  road or shoreline survey. No GPS means no map. A tile failure shows coordinates.
- `/map`, `/timeline`, semantic search, theme controls, analytics, server-rendered
  Open Graph images and legacy-domain redirects are not carried over. Unknown
  navigation paths return to the canvas. Review these gaps before cutover.
- The old CLI's authenticated `POST /api/revalidate` has no equivalent yet.
  The new manifest cache refreshes on a five-minute TTL instead. Keep the CLI,
  R2, search infrastructure and current domain unchanged until the release plan
  covers this and the route gaps above.
- The previous Next.js sources remain in `apps/web/app`, `components` and `lib`.
  The previous navigation suite is available with `pnpm test:e2e:next`. The default
  dev, preview, start and build commands use only the new site.
