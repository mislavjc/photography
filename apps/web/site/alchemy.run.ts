import alchemy from 'alchemy';
import { Assets, Worker } from 'alchemy/cloudflare';
import config from './wrangler.json' with { type: 'json' };

const app = await alchemy(config.name, { stage: 'production' });

export const site = await Worker('site', {
  name: config.name,
  entrypoint: './dist/worker/index.js',
  noBundle: true,
  compatibilityDate: config.compatibility_date,
  bindings: {
    [config.assets.binding]: await Assets({ path: './dist/client' }),
  },
  assets: {
    run_worker_first: config.assets.run_worker_first,
    not_found_handling: 'single-page-application',
  },
  url: true,
});

await app.finalize();
