import { expect, test } from 'vite-plus/test';
import { home, move } from './camera';

test('a pinch preserves the world point under a moving midpoint', () => {
  const start = { x: -345, y: -987, zoom: 1.4 };
  const from = { x: 170, y: 215 };
  const to = { x: 210, y: 200 };
  for (const factor of [0.01, 0.75, 2, 10]) {
    const end = move(start, from, to, factor);
    expect((to.x - end.x) / end.zoom).toBeCloseTo(
      (from.x - start.x) / start.zoom,
    );
    expect((to.y - end.y) / end.zoom).toBeCloseTo(
      (from.y - start.y) / start.zoom,
    );
    expect(end.zoom).toBeGreaterThanOrEqual(0.25);
    expect(end.zoom).toBeLessThanOrEqual(5);
  }
});

test('drag deltas stay in screen pixels after zooming', () => {
  const point = { x: 90, y: 105 };
  const zoomed = move(home, point, point, 2);
  expect(move(zoomed, point, { x: 140, y: 35 })).toEqual({
    zoom: 2,
    x: -40,
    y: -175,
  });
});
