import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';

import '../site/src/style.css';

export const metadata: Metadata = { title: 'All photos — Mislav Jovanic' };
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
