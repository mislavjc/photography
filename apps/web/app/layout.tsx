import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';

import { SITE_CONFIG } from '../lib/constants';

import { socialMetadata } from './og/metadata';

import '../site/src/style.css';

export const metadata: Metadata = {
  metadataBase: new URL(`https://${SITE_CONFIG.domain}`),
  ...socialMetadata(),
};
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <body>{children}</body>
    </html>
  );
}
