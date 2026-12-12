import alchemy from 'alchemy';
import { Assets, Self, Worker } from 'alchemy/cloudflare';

import config from './wrangler.json' with { type: 'json' };

const app = await alchemy(config.name, { stage: 'production' });

export const site = await Worker('site', {
  name: config.name,
  entrypoint: config.main,
  bundle: { minify: false },
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  bindings: {
    [config.assets.binding]: await Assets({ path: config.assets.directory }),
    WORKER_SELF_REFERENCE: Self,
  },
  url: true,
});

await app.finalize();
