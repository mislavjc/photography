import Link from 'next/link';

import { hash, total } from './atlas.json';
import atlas from './atlas.webp';
import { Camera } from './camera';
import { PreviewImage } from './example';

const cameras = [
  {
    body: 'Fujifilm X-E5',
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
      <Atlas hidden />
      <Camera />
    </main>
  );
}

export function Atlas({ hidden = false }: { hidden?: boolean }) {
  return (
    <section id="about" aria-label="About" hidden={hidden}>
      <Link id="about-back" href="/" prefetch={false} replace>
        ← All photos
      </Link>
      <div className="atlas">
        <p>
          I’m Mislav Jovanic. This is my photo archive.
          <br />
          The warmer a place is on the map, the more photographs I took there.
        </p>
        <PreviewImage
          src={atlas.src}
          width={atlas.width}
          height={atlas.height}
          hash={hash}
          alt={`World map of ${total.toLocaleString('en-US')} geotagged photographs grouped by region, concentrated in western North America, Europe and East Asia.`}
        />
        <div className="equipment">
          {cameras.map(({ body, prints }) => (
            <section key={body}>
              <div className="examples">
                {prints.map(({ id, ...print }) => (
                  <PreviewImage
                    key={id}
                    src={`https://r2.photos.mislavjc.com/variants/grid/webp/160/${id}.webp`}
                    width={168}
                    height={112}
                    {...print}
                  />
                ))}
              </div>
              <h2>{body}</h2>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
