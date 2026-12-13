import assert from 'node:assert/strict';
import { test } from 'node:test';
import { release } from './release.mjs';

const sha = 'a'.repeat(40);
const previous = '11111111-1111-1111-1111-111111111111';
const candidate = '22222222-2222-2222-2222-222222222222';

function fixture() {
  let active = previous;
  const events = [];
  const version = {
    annotations: { 'workers/message': `main ${sha}` },
    resources: {
      script_runtime: {
        compatibility_date: '2026-06-11',
        compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
        assets: { serve_directly: true },
      },
      bindings: [
        { name: 'ASSETS', type: 'assets' },
        { name: 'PHOTO_SEARCH_ENABLED', type: 'plain_text', text: '1' },
        {
          name: 'PHOTO_SEARCH',
          type: 'service',
          environment: 'production',
          service: 'photography-search-private',
        },
        {
          name: 'WORKER_SELF_REFERENCE',
          type: 'service',
          environment: 'production',
          service: 'photography-v2',
        },
      ],
    },
  };
  const staged = structuredClone(version);
  return {
    events,
    staged,
    check: () => events.push('check'),
    stage: () => {
      events.push('upload');
      return candidate;
    },
    probe: () => events.push('smoke'),
    api(path, body) {
      if (path === `versions/${previous}`) return version;
      if (path === `versions/${candidate}`) return staged;
      assert.equal(path, 'deployments');
      if (body) {
        events.push('publish');
        assert.deepEqual(body.versions, [
          { version_id: candidate, percentage: 100 },
        ]);
        active = candidate;
      }
      return {
        deployments: [{ versions: [{ version_id: active, percentage: 100 }] }],
      };
    },
  };
}

test('promotes only the verified upload after checking main twice', async () => {
  const f = fixture();
  await release(sha, f);
  assert.deepEqual(f.events, ['check', 'upload', 'check', 'publish', 'smoke']);
});

test('a newer merge during upload stops promotion', async () => {
  const f = fixture();
  f.check = () => assert.ok(!f.events.includes('upload'), 'stale');
  await assert.rejects(release(sha, f), /stale/);
  assert.deepEqual(f.events, ['upload']);
});

test('rejects an upload with the wrong SHA or missing production bindings', async () => {
  for (const mutate of [
    (v) => (v.annotations['workers/message'] = 'other'),
    (v) => v.resources.bindings.splice(2, 1),
    (v) => (v.resources.bindings[1].text = '0'),
    (v) => (v.resources.script_runtime.assets.serve_directly = false),
  ]) {
    const f = fixture();
    mutate(f.staged);
    await assert.rejects(release(sha, f));
    assert.deepEqual(f.events, ['check', 'upload']);
  }
});

test('smoke failure fails the job without a second production write', async () => {
  const f = fixture();
  f.probe = () => {
    throw new Error('asset mismatch');
  };
  await assert.rejects(release(sha, f), /asset mismatch/);
  assert.equal(f.events.filter((e) => e === 'publish').length, 1);
});
