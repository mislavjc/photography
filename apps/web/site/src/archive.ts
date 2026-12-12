import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

const PositiveInt = Schema.Int.pipe(Schema.positive());
const PositiveNumber = Schema.Finite.pipe(Schema.positive());
const Latitude = Schema.Number.pipe(Schema.between(-90, 90));
const Longitude = Schema.Number.pipe(Schema.between(-180, 180));
const ThumbHash = Schema.String.pipe(
  Schema.pattern(/^[A-Za-z0-9+/]{18,44}={0,2}$/),
);
const isThumbHash = Schema.is(ThumbHash);
const Shutter = Schema.String.pipe(
  Schema.pattern(/^(?:1\/[1-9]\d*|[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)$/),
);
const Timestamp = Schema.String.pipe(
  Schema.pattern(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
  ),
  Schema.filter(
    (date) =>
      Number.isFinite(Date.parse(date)) &&
      new Date(date.slice(0, 10)).getUTCDate() === Number(date.slice(8, 10)),
  ),
);

export const Photo = Schema.Struct({
  id: Schema.UUID,
  w: PositiveInt,
  h: PositiveInt,
  date: Timestamp,
  aperture: Schema.NullOr(PositiveNumber),
  shutter: Schema.NullOr(Shutter),
  iso: Schema.NullOr(PositiveInt),
  mm: Schema.NullOr(PositiveNumber),
  lat: Schema.NullOr(Latitude),
  lon: Schema.NullOr(Longitude),
  place: Schema.NullOr(Schema.NonEmptyString),
  thumbhash: Schema.optional(ThumbHash),
  terrainHash: Schema.optional(ThumbHash),
});
export type Photo = typeof Photo.Type;
export const Photos = Schema.Array(Photo);

export class InvalidManifest extends Data.TaggedError('InvalidManifest') {}

function locality(raw: unknown) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  return /^[\p{L}][\p{L}\p{M} .’'-]{0,47}$/u.test(name) ? name : null;
}

function measurement(raw: unknown, format: RegExp) {
  if (typeof raw !== 'string') return null;
  const value = Number(format.exec(raw)?.[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const isRecord = Schema.is(
  Schema.Record({ key: Schema.String, value: Schema.Unknown }),
);
const isLatitude = Schema.is(Latitude);
const isLongitude = Schema.is(Longitude);
const isShutter = Schema.is(Shutter);
const isPhoto = Schema.is(Photo);

function readPhoto(filename: string, entry: unknown): Photo | null {
  if (!filename.endsWith('.jpg') || !isRecord(entry) || !isRecord(entry.exif)) {
    return null;
  }
  const { exif } = entry;
  const location = isRecord(exif.location) ? exif.location : null;
  const lat = location?.latitude;
  const lon = location?.longitude;
  const located = isLatitude(lat) && isLongitude(lon);
  const shutter =
    typeof exif.shutterSpeed === 'string'
      ? exif.shutterSpeed.replace(/s$/, '')
      : null;
  const photo = {
    id: filename.slice(0, -4),
    w: entry.w,
    h: entry.h,
    date: exif.dateTime,
    aperture: measurement(exif.aperture, /^f\/(\d+(?:\.\d+)?)$/),
    shutter: isShutter(shutter) ? shutter : null,
    iso: measurement(exif.iso, /^(\d+)$/),
    mm: measurement(exif.focalLength, /^(\d+(?:\.\d+)?) mm$/),
    lat: located ? lat : null,
    lon: located ? lon : null,
    place: locality(location?.city) ?? locality(location?.place),
    ...(isThumbHash(entry.thumbhash) ? { thumbhash: entry.thumbhash } : {}),
  };
  return isPhoto(photo) ? photo : null;
}

export function decodeManifest(input: unknown) {
  if (!isRecord(input)) return Effect.fail(new InvalidManifest());

  const entries = Object.entries(input);
  const photos = [];
  for (const [filename, entry] of entries) {
    const photo = readPhoto(filename, entry);
    if (photo) photos.push({ photo, time: Date.parse(photo.date) });
  }
  if (entries.length && !photos.length)
    return Effect.fail(new InvalidManifest());

  photos.sort(
    (a, b) => b.time - a.time || a.photo.id.localeCompare(b.photo.id),
  );
  return Effect.succeed(photos.map(({ photo }) => photo));
}
