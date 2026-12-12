export function imageUrl(id: string, width: number) {
  const profile = `${width > 960 ? 'large' : 'grid'}/webp/${width}`;
  return `https://r2.photos.mislavjc.com/variants/${profile}/${id}.webp`;
}
