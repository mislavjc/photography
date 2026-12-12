import type { Photo } from './archive';

const stops = [
  [1.2, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16],
  [15, 30, 60, 125, 250, 500, 1000],
  [100, 200, 400, 800, 1600, 3200, 6400],
  [21, 28, 35, 50, 75],
];

export function arcAngle(small: boolean) {
  return ((small ? 24 : 20) * Math.PI) / 180;
}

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
  const angle = arcAngle(small);
  const width = small ? 228 : 587;
  const height = small ? 116 : 150;
  const cx = width / 2;
  const cy = radius + 16;
  const markup = [];
  for (const [row, [unit, value]] of settings(photo).entries()) {
    if (!value || !Number.isFinite(Number(value)) || Number(value) <= 0)
      continue;
    const r = radius - row * gap;
    const x = r * Math.sin(angle);
    const y = cy - r * Math.cos(angle);
    const numbers = stops[row]!;
    const seconds = unit === 's' && !photo.shutter?.startsWith('1/');
    const measured = seconds ? `${Number(value)}s` : Number(value);
    const center = Math.log2(Number(value)) * (seconds ? -1 : 1);
    const positions = numbers.map(Math.log2);
    const span = Math.max(...positions.map((n) => Math.abs(n - center)));
    const stopsPerOctave = unit === 'f' ? 2 : unit === 'mm' ? 3 : 1;
    const step = Math.min((64 * stopsPerOctave) / r, (angle * 0.94) / span);
    markup.push(
      `<g data-unit="${unit}" data-value="${measured}" data-center="${center}" data-step="${step}">`,
      `<path d="M${cx - x} ${y} A${r} ${r} 0 0 1 ${cx + x} ${y}" fill="none" stroke="#111" stroke-width=".75"/>`,
      `<text x="${cx - x - 6}" y="${y + 3}" text-anchor="end">${unit}</text>`,
      `<circle cx="${cx}" cy="${cy - r + 5}" r="2" fill="#d42a20"/>`,
      `<g transform="translate(${cx} ${cy})">`,
    );
    const rotation = (position: number) =>
      `data-stop="${position}" style="transform:rotate(${(position - center) * step}rad)"`;
    const tick = (position: number, length: number) => {
      markup.push(
        `<line ${rotation(position)} y1="${-r}" y2="${-r - length}" stroke="#111" stroke-width=".75"/>`,
      );
    };
    const label = (position: number, number: number | string) => {
      markup.push(
        `<text ${rotation(position)} y="${-r - 8.5}" text-anchor="middle">${number}</text>`,
      );
    };
    let lastLabel = -Infinity;
    for (const [index, position] of positions.entries()) {
      const offset = (position - center) * step * r;
      if (Math.abs(offset) > 2) tick(position, 6);
      const space = unit === 'ISO' ? 24 : unit === 's' ? 20 : 15;
      if (
        Math.abs(offset) > space &&
        offset - lastLabel > space &&
        !(unit === 'ISO' && index % 2)
      ) {
        label(position, numbers[index]!);
        lastLabel = offset;
      }
      const next = positions[index + 1];
      if (!small && next !== undefined) {
        const divisions = unit === 'mm' ? 2 : 3;
        const delta = (next - position) / divisions;
        for (let i = 1; i < divisions; i++) {
          const minor = position + delta * i;
          if (Math.abs(minor - center) * step * r > 2) tick(minor, 3);
        }
      }
    }
    tick(center, 6);
    label(center, measured);
    markup.push('</g></g>');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="#111" font-family="Jost" font-size="9">${markup.join('')}</svg>`;
}
