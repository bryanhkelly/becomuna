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
  provision(hostname: string): Promise<DomainReceipt>;
  inspect(reference: string, hostname: string): Promise<DomainReceipt>;
}
