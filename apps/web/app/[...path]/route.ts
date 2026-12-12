import { archive } from '../archive';
import { isPhotoId } from '../og/metadata';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const id = path
    .join('/')
    .replace(/^photo\//i, '')
    .replace(/\.jpg$/i, '');
  return archive(request, isPhotoId(id) ? id.toLowerCase() : undefined);
}
