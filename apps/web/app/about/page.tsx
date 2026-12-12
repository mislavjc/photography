import { Atlas } from '../about-atlas';

import { EscapeToArchive } from './escape';

export const metadata = { title: 'About — Mislav Jovanic' };

export default function About() {
  return (
    <main>
      <Atlas />
      <EscapeToArchive />
    </main>
  );
}
