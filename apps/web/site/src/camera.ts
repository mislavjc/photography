export type Point = { x: number; y: number };
export type Camera = Point & { zoom: number };

export const home: Camera = { x: 0, y: 0, zoom: 1 };

export function savedCamera(value: unknown): Camera {
  if (!value || typeof value !== 'object') return home;
  const { x, y, zoom } = value as Camera;
  return Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(zoom) &&
    zoom >= 0.25 &&
    zoom <= 5
    ? { x, y, zoom }
    : home;
}

export function move(
  camera: Camera,
  from: Point,
  to: Point,
  factor = 1,
  maxZoom = 5,
): Camera {
  const zoom = Math.max(0.25, Math.min(maxZoom, camera.zoom * factor));
  return {
    x: to.x - ((from.x - camera.x) * zoom) / camera.zoom,
    y: to.y - ((from.y - camera.y) * zoom) / camera.zoom,
    zoom,
  };
}
