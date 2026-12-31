import {
  DisclosureSection,
  Notice,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import {
  useEnrollmentDeferrals,
  type Deferral,
} from '../lib/admission-follow-up.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ConfirmedCommand } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';

/** A day the school wrote down, shown as that day everywhere. */
export const formatDay = (day: string) => formatDate(day, { timeZone: 'UTC' });

/** Ends a deferral early, wherever it is listed. */
export function EndDeferral({
  deferral,
  refresh,
}: {
  deferral: Pick<Deferral, 'deferralId' | 'enrollmentId' | 'personName'>;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  return (
    <ConfirmedCommand
      label="End deferral"
      spec={{
        title: 'End this deferral?',
        description: deferral.enrollmentId
          ? `${deferral.personName}’s enrollment is active again today. They choose their classes anew.`
          : `${deferral.personName}’s offer is no longer marked as deferred. The date the offer ends stays the same.`,
        confirmLabel: 'End deferral',
        accepted: 'Deferral ended.',
        run: async () =>
          unwrap(
            await client.POST('/api/v1/enrollment-deferrals/{deferralId}/end', {
              headers,
              params: { path: { deferralId: deferral.deferralId } },
            }),
          ),
        refresh,
      }}
    />
  );
}

/**
 * Putting one offer or enrollment off to a later date, and the deferral that
 * is open now. For enrollment staff.
 */
export function EnrollmentDeferral({
  about,
  name,
  refresh,
}: {
  about: { offerId: string } | { enrollmentId: string };
  name: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers, operationId } = useScopedSdk();
  const query = useEnrollmentDeferrals(operationId, null, about);
  if (!operationId) return null;
  if (query.error && !query.data)
    return (
      <Notice tone="attention">
        Deferrals could not be loaded. Reload the page to try again.
      </Notice>
    );
  if (!query.data) return null;
  const current = query.data.items[0];
  const offer = 'offerId' in about;
  return (
    <Stack>
      {current ? (
        <Panel title="Deferred">
          <Stack>
            <RecordFacts
              items={[
                { label: 'Returns on', value: formatDay(current.returnOn) },
                { label: 'Reason (staff only)', value: current.reason },
              ]}
            />
            {current.due ? (
              <Notice tone="attention">
                The return date has come. Contact {name}, then end the deferral
                or choose a later date.
              </Notice>
            ) : null}
            <span>
              <EndDeferral
                deferral={current}
                refresh={[query.refetch, refresh]}
              />
            </span>
          </Stack>
        </Panel>
      ) : null}
      <DisclosureSection
        title={current ? 'Change the return date' : 'Defer to a later date'}
        description={
          offer
            ? `When ${name} wants to start later.`
            : `When ${name} takes a break and comes back.`
        }
        headingLevel="h4"
      >
        <Stack>
          <Notice tone={offer ? 'info' : 'attention'}>
            {offer
              ? 'The person keeps this offer. If it is not answered yet, it stays open until the end of the return date.'
              : `${name} gives up their class places and places in line now, and each seat goes to the next person waiting. Their work, grades and attendance are kept.`}
          </Notice>
          <OperationForm
            fields={[
              {
                ...dateField('returnOn', 'Return date', true),
                description: 'The day they expect to start or come back.',
              },
              {
                name: 'reason',
                label: 'Reason',
                type: 'textarea',
                required: true,
                description: 'For staff. The person sees only the date.',
                validate: (value) =>
                  formText(value).trim().length > 2000
                    ? 'Use 2,000 characters or fewer.'
                    : undefined,
              },
            ]}
            submitLabel="Defer"
            successLabel="Deferred."
            refresh={[query.refetch, refresh]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/enrollment-deferrals', {
                  headers,
                  body: {
                    ...about,
                    returnOn: formText(values.returnOn),
                    reason: formText(values.reason).trim(),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              )
            }
          />
        </Stack>
      </DisclosureSection>
    </Stack>
  );
}
