import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { isDefiniteRefusal } from './api-error.js';
import { unwrap } from './api.js';
import type { useSession } from './session.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type ReportBody =
  paths['/api/v1/safeguarding-reports']['post']['requestBody']['content']['application/json'];
type Receipt =
  paths['/api/v1/safeguarding-reports']['post']['responses'][200]['content']['application/json'];

export function isSelf(
  session: ReturnType<typeof useSession>['session'],
): boolean {
  return Boolean(
    session &&
    session.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId,
  );
}

/**
 * Sends one safeguarding report. After an uncertain outcome the exact request
 * is kept, so trying again cannot store the report twice.
 */
export function useSafeguardingSubmission(
  contextKind: ReportBody['contextKind'],
  unconfirmed: string,
  /** Said when the first try was definitely refused, so nothing is stored. */
  refused?: string,
) {
  const { client, headers, session } = useScopedSdk();
  const [attempt, setAttempt] = useState<ReportBody>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  /** `build` returns nothing when the answers cannot be sent yet. */
  async function send(build: () => ReportBody | undefined): Promise<boolean> {
    if (busy.current || receipt || !isSelf(session)) return false;
    setError('');
    const body = attempt ?? build();
    if (!body) return false;
    setAttempt(body);
    busy.current = true;
    setPending(true);
    try {
      const result = await client.POST('/api/v1/safeguarding-reports', {
        ...(contextKind === 'self' ? {} : { headers }),
        body,
      });
      const accepted = unwrap(result);
      if (accepted.state !== 'received' || !accepted.reportId) {
        throw new Error('Receipt unavailable.');
      }
      setReceipt(accepted);
      setAttempt(undefined);
      return true;
    } catch (cause) {
      // A retry follows an attempt that may have been stored, so only a first
      // refusal is certain.
      if (refused && !attempt && isDefiniteRefusal(cause)) {
        setAttempt(undefined);
        setError(refused);
        return false;
      }
      // Keep the exact request and idempotency key for an uncertain outcome.
      // Do not echo restricted narrative, internal exceptions or raw payloads.
      setError(unconfirmed);
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return { attempt, receipt, pending, error, setError, send };
}
