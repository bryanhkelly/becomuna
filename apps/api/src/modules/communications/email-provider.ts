/**
 * External transport only. The owner must authorize and persist the delivery
 * intent before calling this boundary. Acceptance is not delivery.
 */
export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Extra provider headers, such as List-Unsubscribe; never content. */
  headers?: Readonly<Record<string, string>>;
  /** Small text files, such as a calendar file. */
  attachments?: readonly EmailAttachment[];
  deliveryId: string;
  idempotencyKey: string;
}

export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: string;
}

export type EmailSubmission =
  | { state: 'accepted'; provider: string; reference: string }
  | {
      state: 'rejected' | 'unconfirmed';
      provider: string;
      retryable: boolean;
      stopBatch: boolean;
    };

export interface EmailProvider {
  readonly name: string;
  send(message: Readonly<EmailMessage>): Promise<EmailSubmission>;
}

/** An authenticated provider event; the owner still validates its association. */
export interface EmailDeliveryEvent {
  provider: string;
  eventId: string;
  reference: string;
  deliveryId: string;
  occurredAt: string;
  state:
    | 'accepted'
    | 'sent'
    | 'delivered'
    | 'bounced'
    | 'complained'
    | 'failed'
    | 'suppressed';
}
