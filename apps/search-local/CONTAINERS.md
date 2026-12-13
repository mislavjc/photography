# Private, on-demand gallery search

This is optional. The normal site build does not bind or start a model.
`PHOTO_SEARCH_PORT` is still just for local Next development. Do not expose
the inference port, enable a public URL on the search Worker, or use the
public photo bucket for its index.

## Local checks (no Cloudflare login)

Use the [local setup](README.md) to build `$DATA/archive.npz` from the current
public gallery. The indexer is the only process that needs the vision model.
From `apps/search-local`, with pnpm dependencies installed and Docker running:

```sh
.venv/bin/python index.py runtime --text-only
.venv/bin/python -m unittest
pnpm typecheck
pnpm check
docker build --platform linux/amd64 -t photo-search-check .
digest=$(sha256sum "$DATA/archive.npz" | cut -d' ' -f1)
docker run --rm --memory=1g --cpus=2 -e INDEX_SHA256="$digest" \
  -p 127.0.0.1:3261:3261 photo-search-check
```

`pnpm check` is a Wrangler dry run. The image contains the pinned CPU
runtime, quantized text encoder and tokenizer, not photographs, an index,
or credentials. In another shell with the same `$DATA`:

```sh
curl -f -X PUT --data-binary @"$DATA/archive.npz" http://127.0.0.1:3261/index
curl -f http://127.0.0.1:3261/ready
curl -fsS -H 'Content-Type: application/json' -d '{"query":"rainy tram at dusk"}' \
  http://127.0.0.1:3261/search | python3 -c 'import json,sys; print(json.load(sys.stdin)["ids"][:5])'
```

The private startup PUT is accepted only once for the configured SHA-256.
`/ready` must return that digest. Production streams this file from an R2
binding; it never accepts an index or object key from the web client. The
container cannot access the Internet. Local workerd does not implement EU
jurisdiction restrictions. Do not weaken the production namespace to make
local emulation work.

## Cold starts

The build checks the original model checksum before moving large tensors
into a separate weights file. ONNX Runtime can map those bytes instead of
unpacking them from the graph. The converter stays in the build stage.
The image also includes precompiled Python bytecode.

The pinned BPE tokenizer has 580,604 merge rules. At build time we index
each rule by its **resulting string**, retaining its original rank, split
point and token ID. The container memory-maps this prefix index instead of
parsing the full JSON on every start. Each merge can only produce a
substring of the normalized input. For each edit we collect all such
pieces and pass their rules in original order to the same tokenizer.
Special tokens and byte fallbacks are always available. The server runs
one ranking at a time. No helper process, query log or results cache is
needed. The local CLI still uses the full original tokenizer.

This index is specific to the checksum-pinned model and its normalization.
Before changing the model, compare the full and indexed token IDs, including
special tokens, byte fallback, Unicode and truncation. Container readiness
requires a successful inference.

To compare releases, start a fresh container with the same CPU and memory
limits for each sample. Time from `docker run` through the first successful
search, including the index PUT. Separately measure from opening Search
and immediately entering a phrase to the first ranked image paint. A
`/ready` probe or a changed result count alone does not measure that paint.
Local Docker layers do not simulate Cloudflare scheduling, image pulls,
remote R2 reads or visitor latency.

## How it sleeps

Opening Search sends one same-origin warm request. Initial gallery loads
and hovering do not. Edits immediately use the existing POST route. During
startup the private Worker returns 202 for new queries. The opening request
can wait up to two seconds for readiness. A 204 releases the latest waiting
phrase immediately. Otherwise the browser waits 300 ms before each of its
first four retries, then 700 ms. Only retries carry `Prefer: wait=2`: they
can wait up to two seconds for the shared startup and then rank, but cannot
start a sleeping container or extend the reservation. Warm edits never wait
for the opening request. Escape and distinct edits cancel pending results.

Fresh placement can take more than 30 seconds. The object allows 45 seconds
for placement, model startup and index verification together, then stops the
container and backs off for 30 seconds on failure. The browser allows 50
seconds for a cold query, including retries. The web route still limits each
individual service request to four seconds. Release the private Worker first
so the new browser's retries don't renew reservations on an older Worker.

A 429 keeps the current prints. Only the shared reservation limit returns
`{"limit":"daily"}` and shows the midnight UTC reset. Per-client throttles
and a full inference queue ask the visitor to try again later. No search
terms or previews are written to Durable Object storage.

- The public route requires same-origin browser headers, Cloudflare's client
  address and a JSON body up to 1 KiB. These are filters, not authentication.
  The service accepts a bounded query or a warm signal. The rate-limit
  bindings allow six opens and 180 edits per minute per IP per location.
  These are approximate. Keep namespace IDs unique within the account.
- All requests use **one fixed name** in the EU Durable Object namespace.
  Clients cannot select an instance. One startup is shared; Python admits
  at most four requests including the running inference.
- The object reserves a minute before starting. Only a new open or edit can
  extend the uncovered interval when less than 30 seconds remain. It persists
  the reservation before startup. An alarm destroys the instance on expiry; the platform's
  inactivity timeout is also set to 30 seconds. The shared allowance is
  1,200 reserved seconds per UTC day. It can run out after 20 isolated
  visits. Failures also consume reservations. This deliberately sacrifices
  availability rather than starting unlimited containers.
- Reservations are **not a billing cap**. Timers, retries, shutdown time,
  rollouts and Worker traffic may add costs. Use an account spending alert.
  At [published rates](https://developers.cloudflare.com/containers/platform/pricing/),
  20 minutes/day for 31 days on 1 GiB RAM and 2 GB disk costs about $0.10
  **before** included allowances, plus $0.000020 per active vCPU-second
  (about $1.49 if both cores stayed busy throughout). Add the shared Workers
  Paid plan, Durable Objects, Worker requests, R2, logs and egress as applicable.
  A cold instance takes seconds; neither placement in a specific city nor
  sub-100 ms responses are guaranteed.

## Release gates

Do not perform the following steps without separate approval for resources,
index upload and deployment. The private Worker uses its own pinned Wrangler
for the [Durable Object scheduling policy](https://developers.cloudflare.com/containers/configuration/scheduling-policy/).
The existing site toolchain stays pinned separately.

1. Verify the target account, plan, available quotas, rate-limit namespace
   IDs, EU placement support and permissions to deploy Workers, Durable
   Objects and container images. Verify a **private**, dedicated R2 bucket
   `photography-search-index` with public access disabled. Confirm the two
   service names and the current web deployment owner before making changes.
2. Confirm the index IDs match the current `/api/photos`. Upload the single
   verified file to `indexes/<lowercase SHA-256>.npz` without overwriting a
   previous version. Keep the previous digest and deployment for rollback.
   No `.env` file, model or index belongs in git.
3. With Docker running and `runtime/` prepared as above, deploy only the
   private Worker `photography-search-private` from this directory with
   `pnpm exec wrangler deploy --var INDEX_SHA256:"$digest"`. The checked-in
   `disabled` value makes a deployment without the digest reject all calls.
   Do not enable `workers.dev`, preview URLs, triggers or routes for it.
4. On a separately authorized test site, add the service binding `PHOTO_SEARCH`
   targeting `photography-search-private` and the text variable
   `PHOTO_SEARCH_ENABLED=1`. Do not remove the site's self-reference or
   assets binding. Test cold, warm, quota exhaustion and idle shutdown in
   Cloudflare before enabling production. Check fresh process RSS with the
   real archive, requests from Europe, account usage and container count.
5. After approval, apply the same two bindings to the production site.
   The web Alchemy definition includes both only with `PHOTO_SEARCH_DEPLOY=1`.
   It is not safe to run a blind Alchemy deploy on a Worker managed outside
   its current state. Reconcile ownership or use the existing release owner.
   Default web configuration leaves search disabled.

To stop traffic, remove the web flag and service binding or restore the prior
web version. Confirm the instance stops and no new wakes appear. To roll back
an index, restore the previous private Worker version and matching immutable
object. Never point a public URL at the model for testing.
