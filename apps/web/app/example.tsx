'use client';

import Image from 'next/image';

import { placeholder } from '../site/src/placeholder';

export function Example({
  id,
  alt,
  hash,
}: {
  id: string;
  alt: string;
  hash: string;
}) {
  return (
    <div style={{ backgroundImage: `url("${placeholder(hash)}")` }}>
      <Image
        src={`https://r2.photos.mislavjc.com/variants/grid/webp/480/${id}.webp`}
        alt={alt}
        width={168}
        height={112}
        unoptimized
        onLoad={(event) => {
          if (event.currentTarget.naturalWidth)
            event.currentTarget.style.opacity = '1';
        }}
      />
    </div>
  );
}
