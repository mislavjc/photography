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
      headers:
        warm || request.headers.get('Prefer') === 'wait=2'
          ? { Prefer: 'wait=2' }
          : undefined,
      body: JSON.stringify(intent),
      signal: request.signal,
    });
  },
} satisfies ExportedHandler<Env>;

export class GallerySearch extends DurableObject<Env> {
  private ready = false;
  private loading?: Promise<void>;
  private retryAt = 0;

  private async initialize(container: Container, signal: AbortSignal) {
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
    signal.throwIfAborted();
    const port = container.getTcpPort(3261);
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
      signal.throwIfAborted();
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

  private async start(container: Container) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(controller.signal.reason);
      }, 45_000);
    });
    try {
      await Promise.race([
        this.initialize(container, controller.signal),
        timeout,
      ]);
      this.ready = true;
    } catch {
      this.retryAt = Date.now() + 30_000;
      console.error('Search startup failed');
      await container.destroy();
    } finally {
      clearTimeout(timer);
      this.loading = undefined;
    }
  }

  async fetch(request: Request) {
    const container = this.ctx.container;
    if (!container || Date.now() < this.retryAt) return status(503);
    const storage = this.ctx.storage;
    const previous = storage.kv.get<Budget>('budget');
    const now = Date.now();
    const warm = new URL(request.url).pathname === '/warm';
    const wait = request.headers.get('Prefer') === 'wait=2';
    const budget = reserve(now, previous);
    if (!budget) return Response.json({ limit: 'daily' }, { status: 429 });
    if (wait && !warm) {
      if (
        !previous ||
        previous.until <= now + 5_000 ||
        (!this.loading && !container.running)
      )
        return status(503);
    } else if (previous !== budget) {
      storage.kv.put('budget', budget);
      await storage.setAlarm(budget.until);
    }
    if (!container.running) this.ready = false;
    if (!this.ready) {
      if (!this.loading) {
        this.loading = this.start(container);
        this.ctx.waitUntil(this.loading);
      }
      if (!wait) return status(202);
      await Promise.race([
        this.loading,
        new Promise((resolve) => setTimeout(resolve, 2_000)),
      ]);
      if (!this.ready) return status(Date.now() < this.retryAt ? 503 : 202);
    }
    if (warm) return status(204);
    if (request.signal.aborted) return status(408);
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
