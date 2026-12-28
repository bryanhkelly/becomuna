/** How a module sends an email it composed: the provider, sender and log. */
export type DeliveryLog = {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
};
export type ChallengeDelivery = {
  from: string;
  key: string;
  /** Records each submission outcome by challenge id; never the address or code. */
  log?: DeliveryLog;
  provider: {
    send(message: {
      from: string;
      to: string;
      deliveryId: string;
      idempotencyKey: string;
      subject: string;
      text: string;
    }): Promise<{ state: string }>;
  };
};
