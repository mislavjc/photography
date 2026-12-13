# Website releases

CI publishes `photography-v2` only after the same push to `main` passes all checks. Protect `main` against unreviewed pushes, especially workflow edits. PRs do not deploy. This job builds OpenNext again without CI's placeholder environment, uploads a **version** with its own assets and production search bindings, then shifts traffic only if the SHA is still current and the previous version has not changed. No route, DNS, Vercel, Alchemy, container or index updates.

## Enable once

In GitHub → Settings → Environments, create `cloudflare-production`, restrict deployment branches to `main` only (no tags), and add:

- Variable `CLOUDFLARE_ACCOUNT_ID`: the account containing `photography-v2`.
- Secret `CLOUDFLARE_API_TOKEN`: Cloudflare API token with Account → Workers Scripts → Edit for that account only. No zone, R2 or container permissions. This permission can edit other Workers in the account; do not expose it to PRs.

No reviewer gate is needed for automatic releases. Without credentials the deploy job fails before upload. After setup, re-run failed jobs **only for the latest main push**. Keep manual releases out of the deployment window: the API has no atomic lock with GitHub.

For local validation from `apps/web`, run `pnpm build:worker` then `pnpm exec wrangler versions upload -c wrangler.production.json --dry-run`. Do not use `infra:deploy` or the local Wrangler config for production. Review the runtime checks in `.github/scripts/release.mjs` alongside intentional config changes.

## Verify or recover

The job summary records the SHA, candidate and previous version before promotion. Smoke checks compare the build-specific manifest, JS and CSS on `photos.mislavjc.com` with local files, check the archive and search control, and read `/api/photos`. They never warm or query paid search. A warning about backend changes means **only web shipped**. Coordinate incompatible API changes in advance: release the backwards-compatible backend separately first. Index updates and infrastructure changes require their own approval.

If the job fails after promotion or the deployment result is uncertain, check Cloudflare → Workers & Pages → `photography-v2` → Deployments. If the previous version is still active, no rollback is needed. If the candidate alone is active and regressed, stop other releases and, with approval, roll back to the recorded previous version at 100% with its own assets. If traffic is split or another version is live, stop and reconcile first. Verify `/`, `/api/photos`, `/gallery/main.js`, `/gallery/style.css` and the search control. Revert or fix `main` before another release. A failed smoke check does not automatically overwrite a newer operator deployment.
