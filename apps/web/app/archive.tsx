import Link from 'next/link';

import { Camera } from './camera';
import { Example } from './example';

const cameras = [
  {
    body: 'Fujifilm X-E5',
    optics: ['Voigtländer Nokton 35mm F1.2', '12mm F1.4 DC Contemporary'],
    prints: [
      {
        id: '00000000-0000-7679-a796-4060a3697b32',
        hash: 'BQgGBYA7lIl1mXhgrLZoi/xylH9p',
        alt: 'Traffic emerging from a tunnel',
      },
      {
        id: '00000000-0000-707c-be62-4cfbe4caf58f',
        hash: '2hgKDYJ2mWeedXePiGeZigentGA5',
        alt: 'Red taxi beside a stone building',
      },
      {
        id: '00000000-0000-7f44-b7a7-ea451695ef80',
        hash: 'ixgGDYLyd5aWqpaClqiFaaFAJwSV',
        alt: 'A city street at night',
      },
    ],
  },
  {
    body: 'Fujifilm X100VI',
    optics: ['23mm'],
    prints: [
      {
        id: '00000000-0000-75f9-a128-b6d69b6efc84',
        hash: 'yigKFYICnpN9pGiOk6poiFCHCmaX',
        alt: 'Sunlight along a narrow lane',
      },
      {
        id: '00000000-0000-7187-945f-232ec1b3f031',
        hash: 'mwgeDYJnd4d/d3eJiGeIhnMRQAUC',
        alt: 'Wildflowers above a rocky coast',
      },
      {
        id: '00000000-0000-73f3-bdb1-73f74012509c',
        hash: 'B/gJBYAFqXeCa4aSeehGh3iJkL/n',
        alt: 'Boats silhouetted at a sea cave entrance',
      },
    ],
  },
];

export function Archive({ about = false }: { about?: boolean }) {
  return (
    <main>
      <link
        rel="preload"
        href="/api/photos"
        as="fetch"
        crossOrigin="anonymous"
      />
      <div id="archive" inert={about}>
        <nav id="title" aria-label="Archive">
          <h1>All photos</h1>
          <Link href="/about" prefetch={false}>
            About
          </Link>
        </nav>
        <section id="canvas" aria-label="All photos" tabIndex={0}>
          <div id="prints" />
        </section>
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
      </div>
      <section id="about" aria-label="About" hidden={!about}>
        <Link id="about-back" href="/" prefetch={false}>
          ← All photos
        </Link>
        <div className="equipment">
          {cameras.map(({ body, optics, prints }) => (
            <section key={body}>
              <header>
                <h2>{body}</h2>
                <div>
                  {optics.map((lens) => (
                    <div key={lens}>{lens}</div>
                  ))}
                </div>
              </header>
              <div className="examples">
                {prints.map((print) => (
                  <Example key={print.id} {...print} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>
      <Camera />
    </main>
  );
}
