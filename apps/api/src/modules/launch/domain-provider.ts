/** Provider state is evidence, not proof that a site may be published. */
export interface DomainReceipt {
  provider: string;
  reference: string;
  hostname: string;
  hostnameStatus: string;
  certificateStatus: string;
  ownershipRecord?: { name: string; type: string; value: string };
}

export interface DomainProvider {
  readonly name: string;
  /** Where the site's own DNS record must point. */
  readonly target: string;
  /** Finds the hostname, or registers it when the provider does not have it. */
  ensure(hostname: string): Promise<DomainReceipt>;
  provision(hostname: string): Promise<DomainReceipt>;
  inspect(reference: string, hostname: string): Promise<DomainReceipt>;
}

/** Safe diagnostics only: no response body, token, hostname or raw cause.
 * A provider error never proves a POST was not applied. A caller must inspect
 * the provider's authoritative state before retrying an uncertain write. */
export class DomainProviderError extends Error {
  constructor(
    readonly operation: 'inspect' | 'search' | 'provision',
    readonly kind: 'http' | 'transport' | 'invalid_response' | 'correlation',
    readonly httpStatus?: number,
  ) {
    super('Domain provider outcome unconfirmed');
    this.name = 'DomainProviderError';
  }

  get mayHaveApplied(): boolean {
    return this.operation === 'provision';
  }
}

/** Visitors reach the website only once both the domain and its certificate work. */
export function domainReady(receipt: DomainReceipt): boolean {
  return (
    receipt.hostnameStatus === 'active' &&
    receipt.certificateStatus === 'active'
  );
}

/** Becomuna's own names, which no site may connect: the application's host, and
 * the connection target's domain with everything under it. */
export function isPlatformHostname(
  hostname: string,
  target: string | undefined,
  appOrigin: string | undefined,
): boolean {
  const own = [
    ...(target ? [target.split('.').slice(1).join('.')] : []),
    ...(appOrigin ? [new URL(appOrigin).hostname] : []),
  ];
  return own.some((name) => hostname === name || hostname.endsWith('.' + name));
}
