import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { Photos, type Photo } from './archive';
import { gallery } from './gallery';
import { terrain } from './terrain';

class ArchiveUnavailable extends Data.TaggedError('ArchiveUnavailable')<{
  cause: unknown;
}> {}

class Archive extends Effect.Service<Archive>()('Archive', {
  sync: () => ({
    photos: Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch('/api/photos', { signal });
        if (!response.ok) throw new Error(`Archive: ${response.status}`);
        return response.json() as Promise<unknown>;
      },
      catch: (cause) => new ArchiveUnavailable({ cause }),
    }).pipe(
      Effect.timeout('25 seconds'),
      Effect.flatMap(Schema.decodeUnknown(Photos)),
    ),
    image: (photo: Photo, width: number) => {
      const profile = width > 960 ? 'large/webp/1920' : `grid/webp/${width}`;
      return `https://r2.photos.mislavjc.com/variants/${profile}/${photo.id}.webp`;
    },
    map: ({ lat, lon }: { lat: number; lon: number }) => terrain(lat, lon),
  }),
}) {}

export function mount() {
  let dispose: (() => void) | undefined;
  let interrupt: (() => void) | undefined;
  const status = document.querySelector<HTMLElement>('#status')!;
  const start = Effect.gen(function* () {
    status.textContent = 'Loading photographs…';
    const archive = yield* Archive;
    const photos = yield* archive.photos;
    if (!photos.length) {
      status.textContent = 'No photographs yet.';
      return;
    }
    status.hidden = true;
    dispose = gallery(photos, archive, true);
  }).pipe(Effect.provide(Archive.Default));

  function load() {
    interrupt = Effect.runCallback(
      start.pipe(
        Effect.catchAll(() =>
          Effect.sync(() => {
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
  return () => {
    interrupt?.();
    dispose?.();
  };
}
