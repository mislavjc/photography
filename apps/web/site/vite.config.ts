import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  base: '/gallery/',
  plugins: [
    {
      name: 'gallery-styles',
      writeBundle(_, bundle) {
        const css = bundle['style.css'];
        if (css?.type !== 'asset') throw new Error('Missing gallery styles');
        mkdirSync('dist', { recursive: true });
        writeFileSync(
          'dist/style.json',
          JSON.stringify({ css: css.source.toString() }),
        );
      },
    },
  ],
  build: {
    outDir: '../public/gallery',
    emptyOutDir: true,
    target: ['chrome100', 'firefox100', 'safari15.4'],
    rolldownOptions: {
      input: ['src/main.ts', 'src/about.ts', 'src/style.css'],
      output: {
        entryFileNames: '[name].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
  css: { postcss: { plugins: [] } },
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  fmt: {
    ignorePatterns: ['data/similar.json'],
    singleQuote: true,
    printWidth: 80,
  },
});
