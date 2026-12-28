import { DisclosureSection, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

const waits = [
  { value: '0', label: 'As soon as it is due' },
  { value: '24', label: '1 day after it is due' },
  { value: '48', label: '2 days after it is due' },
  { value: '168', label: '1 week after it is due' },
];

/** A teacher's choice to have unsubmitted work recorded as missing. */
export function MissingWorkRule({
  classId,
  refresh,
}: {
  classId: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const rule = useSdkQuery(
    `${scopeKey}:missing-work-rule:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/missing-work-rule', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  if (!rule.data) return null;
  const { active, afterHours, since, setByName } = rule.data;
  const current = String(afterHours);
  return (
    <DisclosureSection
      title="Record missing work automatically"
      description={
        active && since
          ? `On since ${formatDateTime(since)}${setByName ? `, set by ${setByName}` : ''}.`
          : 'Off. You record missing work yourself.'
      }
    >
      <Stack>
        <p>
          Covers work due after you turn it on that has no submission and no
          grade. Each entry is recorded in your name, and the learner and their
          guardians are notified. You can still accept the work late.
        </p>
        <OperationForm
          compact
          draftKey={`${String(active)}:${afterHours}`}
          fields={[
            {
              name: 'when',
              label: 'Record as missing',
              type: 'select',
              required: true,
              initialValue: active ? current : 'off',
              options: [
                { value: 'off', label: 'Do not record automatically' },
                ...waits,
                ...(waits.some((item) => item.value === current)
                  ? []
                  : [
                      {
                        value: current,
                        label: `${afterHours} hours after it is due`,
                      },
                    ]),
              ],
            },
          ]}
          submitLabel="Save"
          refresh={[rule.refetch, refresh]}
          onSubmit={async (values) => {
            const when = formText(values.when);
            return unwrap(
              await client.PUT('/api/v1/classes/{classId}/missing-work-rule', {
                headers,
                params: { path: { classId } },
                body: {
                  active: when !== 'off',
                  afterHours: when === 'off' ? afterHours : Number(when),
                },
              }),
            );
          }}
        />
      </Stack>
    </DisclosureSection>
  );
}
