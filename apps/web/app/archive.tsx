import Link from 'next/link';

import { Atlas } from './about-atlas';
import { Camera } from './camera';

export function Archive() {
  return (
    <main>
      <link
        rel="preload"
        href="/api/photos"
        as="fetch"
        crossOrigin="anonymous"
      />
      <div id="archive">
        <nav id="title" aria-label="Archive">
          <button type="button" id="back" aria-label="← All photos" inert>
            <span>←</span>
          </button>
          <h1>All photos</h1>
          <Link href="/about" prefetch={false}>
            About
          </Link>
        </nav>
        <section id="canvas" aria-label="All photos" tabIndex={0}>
          <div id="prints" />
        </section>
        <section id="detail" aria-label="Photo" hidden>
          <div id="stage">
            <div id="frame" />
            <div id="map" />
            <div id="scales" />
            <nav id="related" aria-label="Related photos" />
          </div>
        </section>
        <div id="status" role="status">
          Loading photographs…
        </div>
      </div>
      <Atlas hidden />
      <Camera />
    </main>
  );
}
