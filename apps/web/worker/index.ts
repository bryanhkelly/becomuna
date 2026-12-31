import { programOfPath, programPage } from './program-page.js';

/** Serves the web app, and the pages of published websites.
 *
 * Website pages are drawn by the API but opened at the address the visitor
 * knows, the web app's or the school's own. Only their exact paths are
 * forwarded, with no cookie or credential. A program's public page is a file of
 * the web app with the program described in it for search engines. Everything else is a file of the
 * web app, served as before. */
interface Environment {
  API_ORIGIN: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const pagePath =
  /^\/public\/websites\/[a-z0-9.-]{4,253}\/pages\/[a-z0-9-]{1,128}$/;
const inquiryPath = /^\/public\/websites\/[a-z0-9.-]{4,253}\/inquiries$/;
const mediaPath =
  /^\/public\/websites\/[a-z0-9.-]{4,253}\/media\/[a-f0-9-]{36}\/[a-f0-9]{64}$/;
const maxFormBytes = 8192;

export function forwardedRequest(
  request: Request,
  apiOrigin: string,
): Request | undefined {
  const url = new URL(request.url);
  const read = request.method === 'GET' || request.method === 'HEAD';
  if (read && url.pathname === '/sitemap.xml')
    return new Request(new URL('/public/sitemap.xml', apiOrigin), {
      method: request.method,
      headers: { Accept: 'application/xml' },
      redirect: 'manual',
    });
  const page = read && pagePath.test(url.pathname);
  const media = read && mediaPath.test(url.pathname);
  const inquiry = request.method === 'POST' && inquiryPath.test(url.pathname);
  if (!page && !media && !inquiry) return undefined;
  const target = new URL(url.pathname, apiOrigin);
  const query = page ? url.searchParams.get('q') : null;
  if (query) target.searchParams.set('q', query.slice(0, 200));
  return new Request(target, {
    method: request.method,
    headers: {
      Accept: media ? 'image/*' : 'text/html',
      ...(inquiry
        ? { 'Content-Type': request.headers.get('content-type') ?? '' }
        : {}),
    },
    redirect: 'manual',
  });
}

function unavailable(status: number): Response {
  return new Response(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Website unavailable</title></head><body><main><h1>This website is unavailable right now</h1><p>Try again in a minute.</p></main></body></html>',
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

async function ownFile(request: Request, env: Environment): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== 'GET') return env.ASSETS.fetch(request);
  if (url.pathname === '/robots.txt') {
    const file = await env.ASSETS.fetch(new Request(request.url));
    if (!file.ok) return file;
    return new Response(
      `${(await file.text()).trimEnd()}\n\nSitemap: ${url.origin}/sitemap.xml\n`,
      { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }
  const programId = programOfPath(url.pathname);
  return programId
    ? programPage(request, programId, env.API_ORIGIN, (file) =>
        env.ASSETS.fetch(file),
      )
    : env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const forwarded = forwardedRequest(request, env.API_ORIGIN);
    if (!forwarded) return ownFile(request, env);
    try {
      if (forwarded.method !== 'POST') return await fetch(forwarded);
      if (Number(request.headers.get('content-length') ?? 0) > maxFormBytes)
        return unavailable(413);
      const body = await request.arrayBuffer();
      if (body.byteLength > maxFormBytes) return unavailable(413);
      return await fetch(forwarded, { body });
    } catch {
      return unavailable(502);
    }
  },
};
