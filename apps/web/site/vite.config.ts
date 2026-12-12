import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  css: { postcss: { plugins: [] } },
  plugins: process.env.VITEST
    ? []
    : [cloudflare({ viteEnvironment: { name: 'worker' } })],
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  fmt: {
    singleQuote: true,
    printWidth: 80,
  },
});
