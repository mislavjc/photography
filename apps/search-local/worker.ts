import { DurableObject } from 'cloudflare:workers';

import { parseIntent, reserve, type Budget } from './policy';

const status = (code: number) => new Response(null, { status: code });

export default {
  async fetch(request, env) {
    const key = request.headers.get('X-Search-Client');
    if (
      request.method !== 'POST' ||
      !key ||
      !/^[a-f0-9]{64}$/.test(env.INDEX_SHA256)
    )
      return status(404);
    if (Number(request.headers.get('content-length') ?? Infinity) > 1024)
      return status(413);
    const intent = parseIntent(await request.json().catch(() => null));
    if (!intent) return status(400);
    const warm = 'warm' in intent;
    const limit = warm ? env.OPENS : env.EDITS;
    if (!(await limit.limit({ key })).success) return status(429);
    const gallery = env.GALLERY.jurisdiction('eu').getByName('archive');
    return gallery.fetch('https://gallery/' + (warm ? 'warm' : 'search'), {
      method: 'POST',
      headers: warm ? { Prefer: 'wait=2' } : undefined,
      body: JSON.stringify(intent),
      signal: request.signal,
    });
  },
} satisfies ExportedHandler<Env>;

export class GallerySearch extends DurableObject<Env> {
  private ready = false;
  private loading?: Promise<void>;
  private retryAt = 0;

  private async initialize(container: Container) {
    const digest = this.env.INDEX_SHA256;
    if (!container.running) {
      container.start({
        image: container.images.base!,
        instance: { vcpu: 2, memoryMib: 1024, diskMb: 2000 },
        enableInternet: false,
        env: { INDEX_SHA256: digest },
      });
    }
    await container.setInactivityTimeout(30_000);
    const port = container.getTcpPort(3261);
    const signal = AbortSignal.timeout(25_000);
    while (!signal.aborted && container.running) {
      const probe = await port
        .fetch('http://model/ready', { signal })
        .catch(() => null);
      if (!probe) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      if (probe.ok && (await probe.text()) === digest) return;
      if (probe.status !== 503) throw new Error('Unexpected model version');
      const archive = await this.env.INDEX.get(`indexes/${digest}.npz`);
      if (!archive || archive.size > 24 * 1024 ** 2)
        throw new Error('Invalid index object');
      const loaded = await port.fetch('http://model/index', {
        method: 'PUT',
        body: archive.body,
        signal,
      });
      if (!loaded.ok) throw new Error('Index rejected');
      return;
    }
    throw new Error('Model startup timed out');
  }

  async fetch(request: Request) {
    const container = this.ctx.container;
    if (!container || Date.now() < this.retryAt) return status(503);
    const storage = this.ctx.storage;
    const previous = storage.kv.get<Budget>('budget');
    const budget = reserve(Date.now(), previous);
    if (!budget) return status(429);
    if (previous !== budget) {
      storage.kv.put('budget', budget);
      await storage.setAlarm(budget.until);
    }
    if (!container.running) this.ready = false;
    if (!this.ready) {
      if (!this.loading) {
        this.loading = this.initialize(container)
          .then(() => {
            this.ready = true;
          })
          .catch(async () => {
            this.retryAt = Date.now() + 30_000;
            console.error('Search startup failed');
            await container.destroy();
          })
          .finally(() => {
            this.loading = undefined;
          });
        this.ctx.waitUntil(this.loading);
      }
      if (request.headers.get('Prefer') !== 'wait=2') return status(202);
      await Promise.race([
        this.loading,
        new Promise((resolve) => setTimeout(resolve, 2_000)),
      ]);
      if (!this.ready) return status(202);
    }
    if (new URL(request.url).pathname === '/warm') return status(204);
    return container.getTcpPort(3261).fetch('http://model/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: await request.text(),
      signal: request.signal,
    });
  }

  async alarm() {
    const budget = this.ctx.storage.kv.get<Budget>('budget');
    if (budget && budget.until > Date.now()) {
      await this.ctx.storage.setAlarm(budget.until);
      return;
    }
    this.ready = false;
    await this.ctx.container?.destroy();
  }
}
