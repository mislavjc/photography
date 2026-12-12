# Photos

A personal photo archive built with Next.js, Effect and Motion. OpenNext
packages it for Cloudflare Workers. Vite+ bundles the browser scripts and runs
the canvas checks and tests.
Drag or scroll the canvas, choose a print and follow related frames. **← All photos**
returns to the same spot. The photos and manifest come from the existing read-only
R2 public origin.

The web package now runs [Photography v2](apps/web/site/README.md) by default.
The previous archive routes and tests are retained for migration checks, not served
alongside the new site. This changes the repository entry point, not the live domain.

## Previous site

[Grid](docs/screenshot-grid.png) · [Timeline](docs/screenshot-timeline.png) · [Photo detail](docs/screenshot-photo.png)

## Structure

```
apps/
  web/app/          # Next.js archive and API routes
  web/site/         # Camera, gallery, Effect services and Vite+ tests
  cli/              # Photo processing CLI (descriptions, embeddings, colors)
  search-worker/    # Cloudflare Worker for semantic search API
packages/
  eslint-config/    # Shared ESLint configuration
  typescript-config/ # Shared TypeScript configuration
```

## Getting Started

```bash
# Install dependencies
pnpm install

# Run development server
pnpm dev

# Build all packages
pnpm build

# Run linting
pnpm lint

# Run type checking
pnpm typecheck
```

## Environment Variables

The main site needs no local credentials. For the previous archive only:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Required variables:

- `R2_PUBLIC_URL` - Public URL for Cloudflare R2 storage
- `NEXT_PUBLIC_R2_URL` - Public R2 URL for client-side usage

Optional variables:

- `GROQ_API_KEY` - AI-generated photo descriptions
- `NOMINATIM_EMAIL` - Reverse geocoding for GPS coordinates
- `NEXT_PUBLIC_MAPBOX_TOKEN` - Map display on photo pages
- `REPLICATE_API_TOKEN` - ImageBind embeddings for semantic search

## Infrastructure

Infrastructure is managed with [Alchemy](https://github.com/sam-goodwin/alchemy) and deployed to Cloudflare:

- **R2 Bucket** - Photo storage
- **Vectorize Index** - Semantic search over photo embeddings
- **KV Namespace** - Embedding cache for search queries
- **Worker** - Search API (`apps/search-worker`)

```bash
# Deploy infrastructure
pnpm infra:deploy

# Tear down infrastructure
pnpm infra:destroy
```

## Deploy

`pnpm --filter web infra:check` builds the site and dry-runs Wrangler without
uploading. Review the [cutover checklist](apps/web/site/README.md#before-cutover)
before replacing the production deployment. The root infrastructure commands
remain separate from web publishing.
