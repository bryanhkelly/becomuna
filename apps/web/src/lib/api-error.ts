import { becomunaError, type BecomunaErrorBody } from '@becomuna/sdk';

export class ApiRequestError extends Error {
  readonly body: BecomunaErrorBody | undefined;

  constructor(error: unknown) {
    const body = becomunaError(error);
    super(body?.message || 'The request could not be completed.');
    this.name = 'ApiRequestError';
    this.body = body;
  }
}
