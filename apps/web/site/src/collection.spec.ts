import { describe, expect, it } from 'vite-plus/test';
import type { Photo } from './archive';
import { layout, neighbours } from './collection';
import { scales } from './scales';

const photos: Photo[] = Array.from({ length: 48 }, (_, i) => ({
  id: String(i),
  date: new Date(Date.UTC(2026, 2, 8, 15, i)).toISOString(),
  w: i % 2 ? 600 : 900,
  h: i % 2 ? 900 : 600,
  aperture: 8,
  iso: 500,
  mm: 35,
  shutter: '1/250',
  lat: null,
  lon: null,
  place: null,
}));

describe('print layout', () => {
  it.each([320, 390, 768, 1024, 1440])(
    'places the first ranked row fully on screen at %i px',
    (width) => {
      const results = layout(photos, width, true);
      const first = results.prints.slice(0, results.columns);
      for (const [index, print] of first.entries()) {
        const previous = first[index - 1];
        expect(print.x).toBeGreaterThanOrEqual(
          previous ? previous.x + previous.w : 0,
        );
        expect(print.x + print.w).toBeLessThanOrEqual(width);
        expect(print.y).toBeGreaterThanOrEqual(44);
      }
    },
  );

  it.each([
    [390, 84],
    [1440, 150],
  ])('keeps a stable long edge at %i px', (width, side) => {
    const field = layout(photos, width);
    expect(field).toEqual(layout(photos, width));
    expect(field.prints).toHaveLength(photos.length);
    field.prints.forEach(({ x, y, w, h }, i) => {
      expect(Math.max(w, h)).toBe(side);
      expect(w / h).toBeCloseTo(photos[i]!.w / photos[i]!.h);
      expect(x + w).toBeLessThanOrEqual(field.width);
      expect(y + h).toBeLessThanOrEqual(field.height);
      for (const other of field.prints.slice(i + 1)) {
        expect(
          x + w <= other.x ||
            other.x + other.w <= x ||
            y + h <= other.y ||
            other.y + other.h <= y,
        ).toBe(true);
      }
    });
  });

  it('finds nearby frames without including the selected print', () => {
    const selected = photos[20]!;
    const result = neighbours(photos, selected);
    expect(result.map((photo) => photo.id)).toEqual(['18', '22', '16', '24']);
    expect(neighbours([selected], selected)).toEqual([]);
  });
});

describe('engraved settings', () => {
  it('centres the measured values, including nonstandard shutter speeds', () => {
    for (const mobile of [false, true]) {
      const svg = scales({ ...photos[0]!, shutter: '1/105' }, mobile);
      expect(svg.match(/<circle/g)).toHaveLength(4);
      expect(svg).toContain('>105</text>');
      expect(svg).not.toMatch(/NaN|Infinity/);
    }
  });

  it('marks long exposures as seconds and omits absent measurements', () => {
    const svg = scales(
      { ...photos[0]!, shutter: '1.6', iso: null, mm: null },
      true,
    );
    expect(svg).toContain('>1.6s</text>');
    expect(svg.match(/<circle/g)).toHaveLength(2);
    expect(svg).not.toContain('>ISO</text>');
  });
});
