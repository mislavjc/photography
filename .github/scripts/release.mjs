import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const worker = 'photography-v2';
const site = 'https://photos.mislavjc.com';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function request(url, options) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    ...options,
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function cloudflare(path, body) {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env;
  const response = await request(
    `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${worker}/${path}`,
    {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  const { success, result } = await response.json();
  assert.equal(success, true);
  return result;
}

async function verifyMain(sha) {
  const response = await request(
    'https://api.github.com/repos/mislavjc/photography/git/ref/heads/main',
    { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } },
  );
  assert.equal((await response.json()).object.sha, sha, 'Not current main');
}

function upload(sha) {
  const output = `${mkdtempSync(`${tmpdir()}/release-`)}/wrangler.jsonl`;
  const env = { ...process.env, WRANGLER_OUTPUT_FILE_PATH: output };
  delete env.GITHUB_TOKEN;
  execFileSync(
    'node_modules/.bin/wrangler',
    [
      'versions',
      'upload',
      '-c',
      'wrangler.production.json',
      '--message',
      `main ${sha}`,
    ],
    { env, stdio: 'inherit' },
  );
  const records = readFileSync(output, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((record) => record.type === 'version-upload');
  assert.equal(records.length, 1);
  assert.equal(records[0].worker_name, worker);
  return records[0].version_id;
}

function verifyVersion({ resources }) {
  const { bindings, script_runtime: runtime } = resources;
  assert.equal(runtime.assets.serve_directly, true);
  assert.equal(runtime.compatibility_date, '2026-06-11');
  assert.deepEqual(runtime.compatibility_flags.sort(), [
    'global_fetch_strictly_public',
    'nodejs_compat',
  ]);
  assert.equal(bindings.length, 4);
  const byName = Object.fromEntries(bindings.map((b) => [b.name, b]));
  assert.equal(byName.ASSETS.type, 'assets');
  for (const [name, service] of [
    ['WORKER_SELF_REFERENCE', worker],
    ['PHOTO_SEARCH', 'photography-search-private'],
  ]) {
    assert.equal(byName[name].type, 'service');
    assert.equal(byName[name].service, service);
    assert.equal(byName[name].environment, 'production');
  }
  assert.equal(byName.PHOTO_SEARCH_ENABLED.type, 'plain_text');
  assert.ok(byName.PHOTO_SEARCH_ENABLED.text === '1', 'Search is disabled');
}

async function smoke() {
  const build = readFileSync('.next/BUILD_ID', 'utf8').trim();
  for (let attempt = 1; ; attempt++) {
    try {
      for (const path of [
        `/_next/static/${build}/_buildManifest.js`,
        '/gallery/main.js',
        '/gallery/style.css',
      ]) {
        const response = await request(site + path);
        const local = readFileSync(`.open-next/assets${path}`);
        assert.ok(
          local.length &&
            local.equals(Buffer.from(await response.arrayBuffer())),
          `Wrong asset: ${path}`,
        );
      }
      const html = await (await request(site + '/')).text();
      assert.ok(
        html.includes('data-prewarm="1"') && html.includes('data-photo='),
        'Archive or search missing',
      );
      const photos = await (await request(site + '/api/photos')).json();
      assert.ok(Array.isArray(photos) && photos[0]?.id, 'No photos');
      return;
    } catch (error) {
      if (attempt === 6) throw error;
      await sleep(10000);
    }
  }
}

export async function release(
  sha,
  { api = cloudflare, check = verifyMain, stage = upload, probe = smoke } = {},
) {
  assert.match(sha, /^[0-9a-f]{40}$/);
  async function current() {
    const {
      deployments: [active],
    } = await api('deployments');
    assert.equal(active.versions.length, 1);
    const [version] = active.versions;
    assert.equal(version.percentage, 100);
    assert.match(version.version_id, uuid);
    return version.version_id;
  }

  await check(sha);
  const previous = await current();
  verifyVersion(await api(`versions/${previous}`));
  const candidate = stage(sha);
  assert.match(candidate, uuid);
  const version = await api(`versions/${candidate}`);
  assert.equal(version.annotations['workers/message'], `main ${sha}`);
  verifyVersion(version);
  const summary = `Main ${sha} → ${candidate}. Previous version for rollback: ${previous}.`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');

  assert.equal(await current(), previous, 'Production changed during upload');
  await check(sha);
  await api('deployments', {
    strategy: 'percentage',
    versions: [{ version_id: candidate, percentage: 100 }],
    annotations: { 'workers/message': `main ${sha}` },
  });
  assert.equal(await current(), candidate);
  await probe();
  assert.equal(await current(), candidate);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_REPOSITORY, 'mislavjc/photography');
  assert.ok(
    env.GITHUB_TOKEN && env.CLOUDFLARE_API_TOKEN,
    'Missing release credentials',
  );
  assert.match(env.CLOUDFLARE_ACCOUNT_ID, /^[0-9a-f]{32}$/);
  assert.equal(
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    env.GITHUB_SHA,
  );
  await release(env.GITHUB_SHA);
}
