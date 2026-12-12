import { atlas } from '../about-atlas';
import { documentResponse } from '../document';

export function GET() {
  return documentResponse('about', atlas());
}
