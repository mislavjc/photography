export function project(lat: number, lon: number) {
  const latitude = Math.max(-85.051128, Math.min(85.051128, lat));
  return {
    x: Math.round(((lon + 180) / 360) * 4096 * 256),
    y: Math.round(
      (1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) *
        2048 *
        256,
    ),
  };
}
