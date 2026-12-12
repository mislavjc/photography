import { Camera } from './camera';

export default function Archive() {
  return (
    <main>
      <link
        rel="preload"
        href="/api/photos"
        as="fetch"
        crossOrigin="anonymous"
      />
      <section id="canvas" aria-label="All photos" tabIndex={0}>
        <div id="prints" />
      </section>
      <h1 id="title">All photos</h1>
      <section id="detail" aria-label="Photo" hidden>
        <button type="button" id="back">
          ← All photos
        </button>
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
      <Camera />
    </main>
  );
}
