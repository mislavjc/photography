import { archive } from './archive';

export function GET(request: Request) {
  return archive(request);
}
