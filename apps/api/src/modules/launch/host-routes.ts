import type { FastifyInstance, FastifyReply } from 'fastify';
import { ApiError } from '../../foundation/errors.js';
import { createRequestLimiter } from '../../foundation/request-limits.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import type { createHostPageDelivery } from './host-page-delivery.js';

type Host = Pick<
  ReturnType<typeof createHostPageDelivery>,
  'publicPage' | 'publicMedia'
> & {
  submitInquiry: (hostname: string, body: string) => Promise<unknown>;
};

/** Requests a minute. The web app forwards these addresses, so every visitor
 * reaches the API from one place: they are counted by website and in total,
 * never by the visitor's address. */
export interface WebsiteHostLimits {
  pages: number;
  inquiries: number;
  total: number;
  /** Pictures have their own limits, so a page full of them never closes the
   * website's pages or forms. */
  media: number;
  mediaTotal: number;
}
const defaultLimits: WebsiteHostLimits = {
  pages: 1_200,
  inquiries: 30,
  total: 6_000,
  media: 3_000,
  mediaTotal: 12_000,
};

/** A visitor's browser shows these answers, so they are pages and not JSON. */
function message(
  reply: FastifyReply,
  statusCode: number,
  title: string,
  text: string,
  home?: string,
) {
  return reply
    .code(statusCode)
    .headers({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    })
    .send(
      `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${title}</title><style>body{font:1.125rem/1.6 system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 1.25rem}</style></head><body><main><h1>${title}</h1><p>${text}</p>${home ? `<p><a href="${home}">Back to the website</a></p>` : ''}</main></body></html>`,
    );
}

/** Public pages of published websites. Not part of the JSON API: a visitor's
 * browser opens them through the web app's own address. */
export async function registerWebsiteHostRoutes(
  app: FastifyInstance,
  host: Host,
  publicAppOrigin: string | undefined,
  limits: WebsiteHostLimits = defaultLimits,
): Promise<void> {
  const pages = createRequestLimiter({ session: 1, address: limits.pages });
  const inquiries = createRequestLimiter({
    session: 1,
    address: limits.inquiries,
  });
  const total = createRequestLimiter({ session: 1, address: limits.total });
  const media = createRequestLimiter({ session: 1, address: limits.media });
  const mediaTotal = createRequestLimiter({
    session: 1,
    address: limits.mediaTotal,
  });
  const admit = (
    limiter: ReturnType<typeof createRequestLimiter>,
    hostname: string,
    all = total,
  ) => {
    const seconds =
      all.admit({ address: 'all', authorization: undefined }) ??
      limiter.admit({ address: hostname, authorization: undefined });
    if (seconds !== undefined)
      throw new ApiError(
        429,
        'rate_limited',
        'Too many requests. Wait a minute and try again.',
        undefined,
        { 'retry-after': String(seconds) },
      );
  };
  // A site's own domain is where its pages live; a Becomuna address lives on
  // the web app. Never taken from the request's own headers.
  const originOf = (hostname: string) =>
    hostname.includes('.') ? `https://${hostname}` : (publicAppOrigin ?? '');

  await app.register((scope, _options, done) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 8192 },
      (_request, body, callback) => callback(null, body),
    );
    scope.setErrorHandler((error, request, reply) => {
      const status =
        error instanceof ApiError
          ? error.statusCode
          : ((error as { statusCode?: number }).statusCode ?? 500);
      if (status >= 500)
        request.log.error({ err: error }, 'Website page failed');
      if (error instanceof ApiError && error.headers)
        void reply.headers(error.headers);
      const site = /^\/public\/websites\/[a-z0-9.-]{4,253}(?=\/)/.exec(
        request.url,
      )?.[0];
      const home = site && `${site}/pages/home`;
      if (status === 429)
        return message(
          reply,
          status,
          'Too many visits at once',
          'Wait a minute and try again.',
        );
      if (request.method === 'POST')
        return message(
          reply,
          status,
          'Your message was not sent',
          'Go back, reload the form and send it again. Check that your name, email and message are filled in.',
          home,
        );
      return message(
        reply,
        status,
        'This page is unavailable',
        'The address may have changed, or the website is not published.',
      );
    });
    const text = { type: 'string' } as const;
    const pagesApp = scope.withTypeProvider<SchemaTypes>();
    pagesApp.get(
      '/public/websites/:hostname/pages/:pageId',
      {
        schema: {
          hide: true,
          params: {
            type: 'object',
            required: ['hostname', 'pageId'],
            properties: { hostname: text, pageId: text },
          },
          querystring: { type: 'object', properties: { q: text } },
        },
      },
      async (request, reply) => {
        const { hostname, pageId } = request.params;
        admit(pages, hostname);
        const { q } = request.query;
        const page = await host.publicPage(
          hostname,
          pageId,
          originOf(hostname),
          q,
        );
        return reply.headers(page.headers).send(page.html);
      },
    );
    // The published revision is resolved again for every picture, so one that
    // was replaced or withdrawn is refused at once.
    pagesApp.get(
      '/public/websites/:hostname/media/:assetId/:digest',
      {
        schema: {
          hide: true,
          params: {
            type: 'object',
            required: ['hostname', 'assetId', 'digest'],
            properties: { hostname: text, assetId: text, digest: text },
          },
        },
      },
      async (request, reply) => {
        const { hostname, assetId, digest } = request.params;
        admit(media, hostname, mediaTotal);
        const picture = await host.publicMedia(hostname, assetId, digest);
        return reply.headers(picture.headers).send(picture.bytes);
      },
    );
    pagesApp.post(
      '/public/websites/:hostname/inquiries',
      {
        bodyLimit: 8192,
        schema: {
          hide: true,
          params: {
            type: 'object',
            required: ['hostname'],
            properties: { hostname: text },
          },
          // The parser above gives the form as it was sent.
          body: text,
        },
      },
      async (request, reply) => {
        const { hostname } = request.params;
        admit(inquiries, hostname);
        await host.submitInquiry(hostname, request.body);
        return message(
          reply,
          200,
          'Your message was sent',
          'The school received it and can now reply to you.',
          `/public/websites/${hostname}/pages/home`,
        );
      },
    );
    done();
  });
}
