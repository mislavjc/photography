import { SITE_CONFIG } from './lib/constants';

export function middleware(request: Request) {
  const host = request.headers.get('host') ?? '';
  const url = new URL(request.url);
  if (/^photography\.mislavjc\.com(?::\d+)?$/i.test(host)) {
    return Response.redirect(
      `https://${SITE_CONFIG.domain}${url.pathname}${url.search}`,
      308,
    );
  }
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1);
    return Response.redirect(url, 308);
  }
}
