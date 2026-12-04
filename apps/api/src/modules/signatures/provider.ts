/** Documents and signers must be resolved by an authorized business owner. */
export interface SignatureRequest {
  envelopeId: string;
  title: string;
  document: Uint8Array;
  signers: ReadonlyArray<{ id: string; name: string; email: string }>;
}

export interface SignatureReceipt {
  provider: string;
  reference: string;
  testMode: boolean;
  signers: Array<{ id: string; reference: string }>;
}

export interface SigningUrl {
  url: string;
  expiresAt: string;
}

export interface SignatureProvider {
  readonly name: string;
  createEmbedded(input: Readonly<SignatureRequest>): Promise<SignatureReceipt>;
  getSigningUrl(signerReference: string): Promise<SigningUrl>;
}

type SignatureErrorCode =
  | 'invalid_request'
  | 'rejected'
  | 'unconfirmed'
  | 'unavailable';

export class SignatureProviderError extends Error {
  constructor(readonly code: SignatureErrorCode) {
    super('Signature provider: ' + code);
    this.name = 'SignatureProviderError';
  }
}
