'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function EscapeToArchive() {
  const router = useRouter();
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') router.replace('/');
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [router]);
  return null;
}
