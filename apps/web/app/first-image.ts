import { imageUrl } from '../site/src/image';

export function withoutMetadata(bytes: Buffer) {
  if (bytes.toString('ascii', 8, 16) !== 'WEBPVP8X') return bytes;
  const chunks = [bytes.subarray(0, 12)];
  for (let offset = 12; offset < bytes.length; ) {
    const name = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + size + (size % 2);
    if (end > bytes.length) throw new Error('Incomplete WebP');
    if (name !== 'EXIF' && name !== 'XMP ')
      chunks.push(bytes.subarray(offset, end));
    offset = end;
  }
  const result = Buffer.concat(chunks);
  result.writeUInt32LE(result.length - 8, 4);
  result.writeUInt8(result.readUInt8(20) & ~0x0c, 20);
  return result;
}

export async function firstImage(id: string, width: number) {
  const url = imageUrl(id, width);
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(1200),
    });
    if (
      response.status !== 200 ||
      response.headers.get('content-type') !== 'image/webp'
    )
      return url;
    const data = withoutMetadata(Buffer.from(await response.arrayBuffer()));
    return `data:image/webp;base64,${data.toString('base64')}`;
  } catch {
    return url;
  }
}
