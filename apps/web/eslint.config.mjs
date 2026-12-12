import { nextConfig } from '@repo/eslint-config/next';

const config = [...nextConfig, { ignores: ['public/gallery/**'] }];

export default config;
