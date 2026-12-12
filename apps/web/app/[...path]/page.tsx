import { isPhotoId, socialMetadata } from '../og/metadata';

export { default } from '../page';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ path: string[] }>;
}) {
  const { path } = await params;
  const id = path
    .join('/')
    .replace(/^photo\//i, '')
    .replace(/\.jpg$/i, '');
  return isPhotoId(id) ? socialMetadata(id.toLowerCase()) : {};
}
