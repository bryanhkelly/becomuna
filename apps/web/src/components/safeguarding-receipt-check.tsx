import {
  Button,
  Field,
  Input,
  Notice,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState, type FormEvent } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Receipt = { reportId: string; receivedAt: string };

/**
 * Confirms a safety report the person submitted is on record, from the
 * receipt reference they kept. Only the reporter can read their receipt.
 */
export function SafeguardingReceiptCheck({
  plain = false,
}: {
  /** Words for a learner, who may be a child. */
  plain?: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const [reference, setReference] = useState('');
  const [receipt, setReceipt] = useState<Receipt>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setReceipt(undefined);
    const reportId = decodeUuidPathParam(reference.trim());
    if (!reportId) {
      setError(
        plain
          ? 'Type the report number exactly as you saw it.'
          : 'Enter the receipt reference exactly as it was shown.',
      );
      return;
    }
    setError('');
    setPending(true);
    try {
      setReceipt(
        unwrap(
          await client.GET('/api/v1/safeguarding-reports/{reportId}/receipt', {
            params: { path: { reportId } },
          }),
        ),
      );
    } catch (cause) {
      setError(
        requestErrorMessage(
          cause,
          plain
            ? 'We could not find a report from you with that number.'
            : 'No report you submitted matches this receipt.',
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      key={scopeKey}
      title={plain ? 'Check a report you sent' : 'Check a report receipt'}
      description={
        plain
          ? 'Make sure we have a report you sent before.'
          : 'Confirm that a safety concern you reported was stored.'
      }
    >
      <form onSubmit={(event) => void check(event)}>
        <Stack>
          <Field
            label={plain ? 'Report number' : 'Receipt reference'}
            description={
              plain
                ? 'The number you saw after you sent it.'
                : 'The receipt shown after you submitted the report.'
            }
          >
            <Input
              value={reference}
              disabled={pending}
              onChange={(event) => {
                setReference(event.target.value);
                setReceipt(undefined);
                setError('');
              }}
            />
          </Field>
          {error ? (
            <Notice tone="danger" announcement="assertive">
              {error}
            </Notice>
          ) : null}
          {receipt ? (
            <>
              <Notice tone="success" announcement="polite">
                {plain
                  ? 'We have your report. This does not tell you if someone has read it yet. If you need help now, talk to an adult you trust.'
                  : 'Your report is on record. This is not confirmation of staff acknowledgment, emergency dispatch or external reporting.'}
              </Notice>
              <RecordFacts
                columns={1}
                items={[
                  {
                    label: plain ? 'Report number' : 'Receipt',
                    value: receipt.reportId,
                  },
                  {
                    label: 'Received',
                    value: formatDateTime(receipt.receivedAt),
                  },
                ]}
              />
            </>
          ) : null}
          <Button type="submit" disabled={pending} loading={pending}>
            {plain ? 'Check' : 'Check receipt'}
          </Button>
        </Stack>
      </form>
    </Panel>
  );
}
