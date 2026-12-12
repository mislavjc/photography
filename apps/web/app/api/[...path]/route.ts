import { after } from 'next/server';

import { respond } from '../../../site/src/worker';

export function GET(request: Request) {
  return respond(request, { waitUntil: after });
}
