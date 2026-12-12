import { thumbhashToDataURL } from '../../lib/thumbhash';

export function placeholder(hash?: string) {
  return (
    thumbhashToDataURL(hash) ??
    thumbhashToDataURL('NvgFBYB6dnmPd4dXl4iHp3qPZ1r4')!
  );
}

export async function decoded(url: string, priority: 'auto' | 'high' = 'auto') {
  const image = new Image();
  image.fetchPriority = priority;
  image.src = url;
  await image.decode();
  return image.src;
}
