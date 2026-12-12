import * as Micro from 'effect/Micro';
import './about';
import type { Photo } from './archive';
import { gallery } from './gallery';
import { imageUrl } from './image';
import { terrain } from './terrain';

class ArchiveUnavailable extends Micro.TaggedError('ArchiveUnavailable')<{
  cause: unknown;
}> {}

const archive = {
  photos: Micro.tryPromise({
    try: async (signal) => {
      const response = await fetch('/api/photos', { signal });
      if (!response.ok) throw new Error(`Archive: ${response.status}`);
      const photos: unknown = await response.json();
      if (!Array.isArray(photos)) throw new Error('Invalid archive');
      return photos as Photo[];
    },
    catch: (cause) => new ArchiveUnavailable({ cause }),
  }).pipe(Micro.timeout(25_000)),
  image: (photo: Photo, width: number) => imageUrl(photo.id, width),
  map: ({ lat, lon }: { lat: number; lon: number }) => terrain(lat, lon),
};

function mount() {
  const status = document.querySelector<HTMLElement>('#status')!;
  const cover = document.querySelector<HTMLElement>('#cover');
  const start = Micro.gen(function* () {
    if (!status.firstElementChild && !cover)
      status.textContent = 'Loading photographs…';
    const photos = yield* archive.photos;
    if (!photos.length) {
      if (cover) cover.hidden = true;
      status.textContent = 'No photographs yet.';
      return;
    }
    gallery(photos, archive, true);
    status.replaceChildren();
    status.hidden = true;
  });

  function load() {
    Micro.runFork(
      start.pipe(
        Micro.catchAll(() =>
          Micro.sync(() => {
            if (cover) cover.hidden = true;
            status.textContent = 'Could not load the archive.';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Try again';
            retry.onclick = load;
            status.append(retry);
          }),
        ),
      ),
    );
  }

  load();
}

mount();
