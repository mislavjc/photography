import { ImageResponse } from 'next/og';

import type { Photo } from '../../site/src/archive';

import inter from './inter-medium.json';
import { size } from './metadata';

const font = Buffer.from(inter, 'base64');

export function photoCard(photo: Photo, jpeg: ArrayBuffer) {
  const portrait = photo.h > photo.w;
  const labels = [
    photo.aperture && `f/${photo.aperture}`,
    photo.shutter &&
      (photo.shutter.includes('/') ? photo.shutter : `${photo.shutter}s`),
    photo.iso && `ISO ${photo.iso}`,
    photo.mm && `${photo.mm} mm`,
  ].filter(Boolean);

  return new ImageResponse(
    <div
      style={{
        ...size,
        display: 'flex',
        backgroundColor: 'white',
        fontFamily: 'Inter',
        fontWeight: 500,
        fontSize: 39,
        lineHeight: '51px',
        letterSpacing: '-1.2px',
        color: '#151515',
      }}
    >
      <img
        alt=""
        src={`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`}
        width={portrait ? 372 : 738}
        height={portrait ? 558 : 492}
        style={{
          position: 'absolute',
          left: portrait ? 193 : 42,
          top: portrait ? 36 : 69,
          objectFit: 'contain',
        }}
      />
      {labels.map((label, index) => (
        <div
          key={label}
          style={{
            display: 'flex',
            position: 'absolute',
            left: portrait ? 689 : 829,
            top: 133 + (4 - labels.length) * 47 + index * 94,
            justifyContent: 'center',
          }}
        >
          <svg width="318" height="83" viewBox="0 0 318 83">
            <path
              d="M3 80 Q159 32 315 80 M15 76.45 l-2.016 -14 M33 71.657 l-1.764 -7 M51 67.503 l-1.512 -7 M69 63.988 l-1.26 -7 M87 61.112 l-1.008 -14 M105 58.876 l-.756 -7 M123 57.278 l-.504 -7 M141 56.32 l-.252 -7 M159 56 v-14 M177 56.32 l.252 -7 M195 57.278 l.504 -7 M213 58.876 l.756 -7 M231 61.112 l1.008 -14 M249 63.988 l1.26 -7 M267 67.503 l1.512 -7 M285 71.657 l1.764 -7 M303 76.45 l2.016 -14"
              fill="none"
              stroke="#191919"
              strokeWidth="2.5"
            />
            <circle cx="159" cy="68" r="7" fill="#d42a20" />
          </svg>
          <div style={{ position: 'absolute', top: -7 }}>{label}</div>
        </div>
      ))}
    </div>,
    {
      ...size,
      fonts: [{ name: 'Inter', weight: 500, data: font }],
      headers: { 'Cache-Control': 'public, max-age=86400' },
    },
  );
}
