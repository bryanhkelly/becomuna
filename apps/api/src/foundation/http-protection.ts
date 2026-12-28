/** Sent with every API answer. The API serves data, never a page: nothing may
 * frame it, run from it or guess its type. */
export const protectionHeaders = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
} as const;

const refusals: Readonly<Record<number, { code: string; message: string }>> = {
  408: { code: 'request_timeout', message: 'The request took too long.' },
  413: { code: 'payload_too_large', message: 'The request is too large.' },
  415: {
    code: 'unsupported_media_type',
    message: 'The request format is not supported.',
  },
};

/** What a refusal raised by the HTTP server itself tells the client: a stable
 * code, never the server's own wording. Undefined for a server failure. */
export function clientRefusal(
  status: number | undefined,
): { status: number; code: string; message: string } | undefined {
  if (status === undefined || status < 400 || status >= 500) return undefined;
  return {
    status,
    ...(refusals[status] ?? {
      code: 'invalid_request',
      message: 'The request could not be read.',
    }),
  };
}
