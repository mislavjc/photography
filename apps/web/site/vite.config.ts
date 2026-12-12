import { defineConfig } from 'vite-plus';

export default defineConfig({
  css: { postcss: { plugins: [] } },
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  fmt: {
    singleQuote: true,
    printWidth: 80,
  },
});
