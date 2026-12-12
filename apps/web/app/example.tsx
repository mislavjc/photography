'use client';

import Image from 'next/image';

import { placeholder } from '../site/src/placeholder';

export function PreviewImage({
  hash,
  ...image
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  hash: string;
}) {
  return (
    <div
      className="preview"
      style={{ backgroundImage: `url("${placeholder(hash)}")` }}
    >
      <Image
        {...image}
        alt={image.alt}
        unoptimized
        onLoad={(event) => {
          if (event.currentTarget.naturalWidth)
            event.currentTarget.style.opacity = '1';
        }}
      />
    </div>
  );
}
