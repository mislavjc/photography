import alchemy from 'alchemy';
import { Assets, Self, Worker, WorkerRef } from 'alchemy/cloudflare';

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
    ...(process.env.PHOTO_SEARCH_DEPLOY === '1' && {
      PHOTO_SEARCH_ENABLED: '1',
      PHOTO_SEARCH: WorkerRef({ service: 'photography-search-private' }),
    }),
  },
  url: true,
});

await app.finalize();
