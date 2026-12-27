import { ApiRequestError } from './api-error.js';

const minimumLength = 12;
const maximumLength = 256;

/** The API's rule for a chosen password, shown beside every field that sets one. */
export const passwordRequirement = `Use ${minimumLength}–${maximumLength} characters without leading or trailing spaces.`;

export interface NewPasswordErrors {
  error?: string;
  confirmationError?: string;
}

/** Problems with a chosen password and its confirmation; empty when it can be sent. */
export function newPasswordErrors(
  password: string,
  confirmation: string,
): NewPasswordErrors {
  const errors: NewPasswordErrors = {};
  if (password.length < minimumLength) {
    errors.error = `Use at least ${minimumLength} characters.`;
  } else if (password.length > maximumLength) {
    errors.error = `Use no more than ${maximumLength} characters.`;
  } else if (password.trim() !== password) {
    errors.error = 'Remove the spaces at the start or end.';
  }
  if (password !== confirmation) {
    errors.confirmationError = 'The passwords do not match.';
  }
  return errors;
}

export type AccessField = 'email' | 'invitationCode' | 'code' | 'accessCode';

const accessFieldMessages: Record<AccessField, string> = {
  email: 'Enter a valid email address.',
  invitationCode: 'Enter the whole invitation code from your invitation.',
  code: 'Enter the 8-digit code from the email.',
  accessCode: passwordRequirement,
};

/**
 * Plain-language messages for the account entry fields the API refused.
 * Empty when it named none of them, so the caller shows its general message.
 */
export function accessFieldErrors(
  cause: unknown,
): Partial<Record<AccessField, string>> {
  const refused =
    cause instanceof ApiRequestError ? cause.body?.details?.fields : undefined;
  if (!refused) return {};
  return Object.fromEntries(
    Object.entries(accessFieldMessages).filter(([field]) => field in refused),
  );
}
