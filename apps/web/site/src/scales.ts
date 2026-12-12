import type { Photo } from './archive';

const stops = [
  [1.2, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16],
  [15, 30, 60, 125, 250, 500, 1000],
  [100, 200, 400, 800, 1600, 3200, 6400],
  [21, 28, 35, 50, 75],
];

export function settings(photo: Photo) {
  return [
    ['f', photo.aperture],
    ['s', photo.shutter?.replace(/^1\//, '').replace(/s$/, '')],
    ['ISO', photo.iso],
    ['mm', photo.mm],
  ] as const;
}

export function scales(photo: Photo, small: boolean) {
  const radius = small ? 220 : 760;
  const gap = small ? 24 : 26;
  const angle = ((small ? 24 : 20) * Math.PI) / 180;
  const width = small ? 228 : 587;
  const height = small ? 116 : 150;
  const cx = width / 2;
  const cy = radius + 16;
  const markup = [];
  const text = (
    value: number | string,
    x: number,
    y: number,
    degrees = 0,
    align = 'middle',
  ) =>
    `<text x="${x}" y="${y + 3}" text-anchor="${align}" font-family="Jost" font-size="9" transform="rotate(${degrees} ${x} ${y})">${value}</text>`;
  for (const [row, [unit, value]] of settings(photo).entries()) {
    if (!value || !Number.isFinite(Number(value)) || Number(value) <= 0)
      continue;
    const r = radius - row * gap;
    const x = r * Math.sin(angle);
    const y = cy - r * Math.cos(angle);
    const numbers = stops[row]!;
    const seconds = unit === 's' && !photo.shutter?.startsWith('1/');
    const selected = seconds ? 1 / Number(value) : Number(value);
    const distance = (v: number) =>
      Math.log2(v / selected) * (unit === 'f' ? 2 : unit === 'mm' ? 3 : 1);
    const span = Math.max(...numbers.map((n) => Math.abs(distance(n))));
    const step = Math.min(64 / r, (angle * 0.94) / span);
    markup.push(
      `<path d="M${cx - x} ${y} A${r} ${r} 0 0 1 ${cx + x} ${y}" fill="none" stroke="#111" stroke-width=".75"/>`,
    );
    markup.push(text(unit, cx - x - 6, y, 0, 'end'));
    const tick = (a: number, length: number) => {
      markup.push(
        `<line x1="${cx + r * Math.sin(a)}" y1="${cy - r * Math.cos(a)}" x2="${cx + (r + length) * Math.sin(a)}" y2="${cy - (r + length) * Math.cos(a)}" stroke="#111" stroke-width=".75"/>`,
      );
    };
    let lastLabel = -Infinity;
    for (const [index, number] of numbers.entries()) {
      const a = distance(number) * step;
      const offset = a * r;
      if (Math.abs(offset) > 2) tick(a, 6);
      const space = unit === 'ISO' ? 24 : unit === 's' ? 20 : 15;
      if (
        Math.abs(offset) > space &&
        offset - lastLabel > space &&
        !(unit === 'ISO' && index % 2)
      ) {
        markup.push(
          text(
            number,
            cx + (r + 11.5) * Math.sin(a),
            cy - (r + 11.5) * Math.cos(a),
            (a * 180) / Math.PI,
          ),
        );
        lastLabel = offset;
      }
      const next = numbers[index + 1];
      if (!small && next) {
        const divisions = unit === 'mm' ? 2 : 3;
        const delta = (distance(next) * step - a) / divisions;
        for (let i = 1; i < divisions; i++) {
          const minor = a + delta * i;
          if (Math.abs(minor) * r > 2) tick(minor, 3);
        }
      }
    }
    tick(0, 6);
    markup.push(
      text(seconds ? `${Number(value)}s` : Number(value), cx, cy - r - 11.5),
    );
    markup.push(`<circle cx="${cx}" cy="${cy - r + 5}" r="2" fill="#d42a20"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="#111">${markup.join('')}</svg>`;
}
