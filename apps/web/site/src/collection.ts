import type { Photo } from './archive';

export function layout(photos: readonly Photo[], width: number) {
  const phone = width <= 800;
  const side = phone ? 84 : 150;
  const pitch = phone ? 132 : 246;
  const inset = phone ? 48 : 64;
  const columns = Math.max(
    Math.ceil(width / pitch) + 1,
    Math.ceil(Math.sqrt(photos.length * (phone ? 0.65 : 1.45))),
  );
  const rows = Math.ceil(photos.length / columns);
  let seed = 103;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const prints = photos.map((photo, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const slack = pitch - side;
    const ratio = photo.w / photo.h;
    const w = Math.round(side * Math.min(1, ratio));
    const h = Math.round(side * Math.min(1, 1 / ratio));
    const x =
      column * pitch +
      (row % 2) * pitch * 0.34 +
      random() * slack * 0.78 +
      (side - w) / 2;
    const y = row * pitch + random() * slack * 0.78 + (side - h) / 2;
    return {
      x: Math.round(x + slack * 0.1),
      y: Math.round(
        y + inset + (column === 0 && row === 0 ? slack * 0.6 : slack * 0.08),
      ),
      w,
      h,
    };
  });
  return {
    prints,
    columns,
    pitch,
    side,
    width: Math.ceil((columns + 0.34) * pitch),
    height: rows * pitch + inset,
  };
}

export function neighbours(photos: readonly Photo[], selected: Photo) {
  const time = Date.parse(selected.date);
  const orientation = Math.sign(selected.w - selected.h);
  const nearest: { photo: Photo; score: number }[] = [];
  for (const photo of photos) {
    if (photo.id === selected.id) continue;
    const age = Math.abs(time - Date.parse(photo.date));
    const score =
      age + (Math.sign(photo.w - photo.h) === orientation ? 0 : 1_800_000);
    let position = nearest.length;
    while (position && score < nearest[position - 1]!.score) position--;
    if (position === 4) continue;
    nearest.splice(position, 0, { photo, score });
    if (nearest.length > 4) nearest.pop();
  }
  return nearest.map((item) => item.photo);
}
