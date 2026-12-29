import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../foundation/errors.js';

type PublicForm = {
  formId: string;
  versionId: string;
  consentText: string | null;
};

type InquiryCommand = {
  formId: string;
  versionId: string;
  name: string;
  email: string;
  message: string;
  idempotencyKey: string;
};

type InquiryReceipt = { id: string; submittedAt: string | null };

type HostInquiryDependencies = {
  /** Resolve the current published website, not an authoring draft. */
  resolvePublication: (hostname: string) => Promise<string | null>;
  /** The existing SIS public forms and submission service, not a new store. */
  listForms: (hostname: string) => Promise<{ items: PublicForm[] }>;
  submitInquiry: (
    hostname: string,
    command: InquiryCommand,
  ) => Promise<InquiryReceipt>;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hostnamePattern =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const includedAddress = /^[a-z0-9]+(?:-[a-z0-9]+)*--[a-z0-9]+(?:-[a-z0-9]+)*$/;
const tokenPattern = /^[A-Za-z0-9_-]{32,512}$/;
const lifetimeMs = 15 * 60 * 1000;
const fields = ['submissionToken', 'name', 'email', 'message'];

function unavailable(): ApiError {
  return new ApiError(404, 'not_found', 'This website inquiry is unavailable.');
}
function invalid(): ApiError {
  return new ApiError(
    400,
    'invalid_request',
    'The inquiry could not be submitted. Reload the form and try again.',
  );
}

function requireHostname(hostname: string): void {
  if (
    hostname.length < 4 ||
    hostname.length > 253 ||
    !(hostnamePattern.test(hostname) || includedAddress.test(hostname))
  )
    throw unavailable();
}

/**
 * Request-bound HTML form handoff for the 1.24 host renderer candidate.
 * The HTTP owner must supply the actual authorized publication resolver and
 * SIS service callbacks, enforce a body limit, content type and public rate
 * limits, and keep the form and receipt responses no-store. No cookies,
 * visitor identity, or tenant-supplied endpoint are trusted.
 *
 * This module does not register an HTTP route or replace the approved
 * renderer. A valid token scopes a public submission to the current
 * publication and form version; the existing SIS command owns persistence.
 */
export function createHostInquiryBridge(
  dependencies: HostInquiryDependencies,
  secret: Buffer,
  now: () => number = Date.now,
) {
  if (secret.length < 32)
    throw new Error('Host inquiry signing key is too short');
  const key = Buffer.from(secret);
  function sign(hostname: string, publicationId: string, payload: Buffer) {
    return createHmac('sha256', key)
      .update(
        JSON.stringify(['becomuna-host-inquiry/v1', hostname, publicationId]),
      )
      .update('\0')
      .update(payload)
      .digest();
  }

  async function current(hostname: string) {
    requireHostname(hostname);
    const publicationId = await dependencies.resolvePublication(hostname);
    if (!publicationId || !uuid.test(publicationId)) throw unavailable();
    return publicationId;
  }

  async function issue(
    hostname: string,
    publicationId: string,
    requestedFormId?: string,
  ) {
    // Re-resolve publication before returning a live form. A preview caller
    // cannot turn an unpublished revision into an inquiry submission token.
    if ((await current(hostname)) !== publicationId) throw unavailable();
    const forms = (await dependencies.listForms(hostname)).items;
    // An explicit page binding must resolve within this publication's public
    // form inventory. Keep the single-form case; never silently choose among
    // multiple different forms.
    if (
      requestedFormId !== undefined &&
      (typeof requestedFormId !== 'string' || !uuid.test(requestedFormId))
    )
      return null;
    const matches =
      requestedFormId !== undefined
        ? forms.filter((candidate) => candidate.formId === requestedFormId)
        : forms;
    const form = matches.length === 1 ? matches[0] : undefined;
    if (!form) return null;
    if (!uuid.test(form.formId) || !uuid.test(form.versionId))
      throw unavailable();
    const payload = Buffer.from(
      JSON.stringify([
        form.formId,
        form.versionId,
        randomUUID(),
        now() + lifetimeMs,
      ]),
    );
    const token = Buffer.concat([
      payload,
      sign(hostname, publicationId, payload),
    ]).toString('base64url');
    return {
      action: '/public/websites/' + hostname + '/inquiries',
      submissionToken: token,
      consentText: form.consentText ?? '',
    };
  }

  async function submit(hostname: string, body: string) {
    // Raw form-urlencoded body preserves duplicate keys for rejection.
    if (Buffer.byteLength(body) > 8192 || /%(?![0-9a-f]{2})/i.test(body))
      throw invalid();
    const parameters = new URLSearchParams(body);
    if (
      [...parameters.keys()].some((field) => !fields.includes(field)) ||
      fields.some((field) => parameters.getAll(field).length !== 1)
    )
      throw invalid();
    const token = parameters.get('submissionToken') ?? '';
    const name = (parameters.get('name') ?? '').trim();
    const email = (parameters.get('email') ?? '').trim();
    const message = (parameters.get('message') ?? '').trim();
    if (
      !tokenPattern.test(token) ||
      !name ||
      name.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 160 ||
      !message ||
      message.length > 1000
    )
      throw invalid();
    const publicationId = await current(hostname);
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length <= 32 || bytes.toString('base64url') !== token)
      throw invalid();
    const payload = bytes.subarray(0, -32);
    const actual = bytes.subarray(-32);
    if (!timingSafeEqual(sign(hostname, publicationId, payload), actual))
      throw invalid();
    let claims: unknown;
    try {
      claims = JSON.parse(payload.toString('utf8'));
    } catch {
      throw invalid();
    }
    if (!Array.isArray(claims) || claims.length !== 4) throw invalid();
    const values: unknown[] = claims;
    const [formId, versionId, idempotencyKey, expiresAt] = values;
    if (
      typeof formId !== 'string' ||
      !uuid.test(formId) ||
      typeof versionId !== 'string' ||
      !uuid.test(versionId) ||
      typeof idempotencyKey !== 'string' ||
      !uuid.test(idempotencyKey) ||
      typeof expiresAt !== 'number' ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= now() ||
      expiresAt > now() + lifetimeMs
    )
      throw invalid();
    // The existing command re-checks the form/version and its site ownership;
    // the token is a bounded replay key, not an enrollment authorization.
    return dependencies.submitInquiry(hostname, {
      formId,
      versionId,
      idempotencyKey,
      name,
      email,
      message,
    });
  }

  return { issue, submit };
}
