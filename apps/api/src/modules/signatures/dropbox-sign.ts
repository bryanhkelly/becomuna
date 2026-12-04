import { z } from 'zod';
import { uuidPattern } from '../../foundation/http.js';
import {
  SignatureProviderError,
  type SignatureProvider,
  type SignatureReceipt,
  type SignatureRequest,
  type SigningUrl,
} from './provider.js';

const endpoint = 'https://api.hellosign.com/v3';
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const creationSchema = z.object({
  signature_request: z.object({
    signature_request_id: identifier,
    metadata: z.object({ becomuna_envelope_id: z.string() }),
    signatures: z.array(
      z.object({
        signature_id: identifier,
        signer_email_address: z.string(),
      }),
    ),
  }),
});
const signingSchema = z.object({
  embedded: z.object({
    sign_url: z.string().url(),
    expires_at: z.number().int().positive(),
  }),
});

function validEmail(value: string): boolean {
  return (
    value.length <= 254 &&
    /^[^\s@<>,;:"]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value) &&
    !value.toLowerCase().endsWith('.demo')
  );
}

/** No automatic retries for envelope creation: a lost response may mean that
 * an envelope exists already. The owner must reconcile before retrying.
 */
export function createDropboxSignProvider(
  config: { apiKey: string; clientId: string; testMode: boolean },
  request: typeof fetch = fetch,
  now: () => number = Date.now,
): SignatureProvider {
  const { apiKey, clientId, testMode } = config;
  if (
    !apiKey.trim() ||
    /\s/.test(apiKey) ||
    !identifier.safeParse(clientId).success
  ) {
    throw new Error('Signature provider configuration is invalid');
  }
  const authorization = 'Basic ' + Buffer.from(apiKey + ':').toString('base64');
  return {
    name: 'dropbox_sign',
    async createEmbedded(
      input: Readonly<SignatureRequest>,
    ): Promise<SignatureReceipt> {
      const emails = input.signers.map((signer) => signer.email.toLowerCase());
      const magic = Buffer.from(input.document.subarray(0, 5));
      const signerIds = new Set(input.signers.map((signer) => signer.id));
      if (
        !uuidPattern.test(input.envelopeId) ||
        !input.title.trim() ||
        input.title.length > 255 ||
        input.document.byteLength > 20 * 1024 * 1024 ||
        magic.toString('ascii') !== '%PDF-' ||
        input.signers.length < 1 ||
        input.signers.length > 20 ||
        new Set(emails).size !== emails.length ||
        signerIds.size !== input.signers.length ||
        input.signers.some(
          (signer) =>
            !uuidPattern.test(signer.id) ||
            !signer.name.trim() ||
            !validEmail(signer.email),
        )
      ) {
        throw new SignatureProviderError('invalid_request');
      }
      const form = new FormData();
      form.set('client_id', clientId);
      form.set('title', input.title);
      form.set('test_mode', testMode ? '1' : '0');
      form.set('metadata[becomuna_envelope_id]', input.envelopeId);
      const file = new Blob([Uint8Array.from(input.document)], {
        type: 'application/pdf',
      });
      form.set('files[0]', file, 'agreement.pdf');
      for (const [index, signer] of input.signers.entries()) {
        form.set('signers[' + index + '][email_address]', signer.email);
        form.set('signers[' + index + '][name]', signer.name);
      }
      let response: Response;
      try {
        const url = endpoint + '/signature_request/create_embedded';
        response = await request(url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(60_000),
          headers: { Authorization: authorization },
          body: form,
        });
      } catch {
        throw new SignatureProviderError('unconfirmed');
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new SignatureProviderError(
          response.status >= 500 ||
            response.status === 408 ||
            response.status === 409
            ? 'unconfirmed'
            : 'rejected',
        );
      }
      try {
        const parsed = creationSchema.parse(await response.json());
        const value = parsed.signature_request;
        const ids = new Set(value.signatures.map((item) => item.signature_id));
        if (
          value.metadata.becomuna_envelope_id !== input.envelopeId ||
          value.signatures.length !== input.signers.length ||
          ids.size !== value.signatures.length
        ) {
          throw new SignatureProviderError('unconfirmed');
        }
        const signers = input.signers.map((signer) => {
          const match = value.signatures.filter(
            (candidate) =>
              candidate.signer_email_address.toLowerCase() ===
              signer.email.toLowerCase(),
          );
          if (match.length !== 1 || !match[0]) {
            throw new SignatureProviderError('unconfirmed');
          }
          return { id: signer.id, reference: match[0].signature_id };
        });
        return {
          provider: 'dropbox_sign',
          reference: value.signature_request_id,
          testMode,
          signers,
        };
      } catch {
        throw new SignatureProviderError('unconfirmed');
      }
    },
    async getSigningUrl(signerReference: string): Promise<SigningUrl> {
      if (!identifier.safeParse(signerReference).success) {
        throw new SignatureProviderError('invalid_request');
      }
      try {
        const response = await request(
          endpoint + '/embedded/sign_url/' + signerReference,
          {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(30_000),
            headers: { Authorization: authorization },
          },
        );
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new SignatureProviderError('unavailable');
        }
        const { embedded } = signingSchema.parse(await response.json());
        const url = new URL(embedded.sign_url);
        const expiresAt = embedded.expires_at * 1000;
        if (
          url.protocol !== 'https:' ||
          url.hostname !== 'app.hellosign.com' ||
          url.port ||
          url.username ||
          url.password ||
          expiresAt <= now()
        ) {
          throw new SignatureProviderError('unavailable');
        }
        return {
          url: embedded.sign_url,
          expiresAt: new Date(expiresAt).toISOString(),
        };
      } catch {
        throw new SignatureProviderError('unavailable');
      }
    },
  };
}
