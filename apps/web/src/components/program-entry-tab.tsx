import {
  DisclosureSection,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { workspaceTimeZone } from '../lib/calendar-time.js';
import { formatDateTime } from '../lib/format.js';
import { loadDeployment } from '../lib/learner-data.js';
import { queryView } from '../lib/page-state.js';
import {
  policyChoice,
  policyChoices,
  type RegistrationPolicy,
  type RegistrationRules,
} from '../lib/program-access.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { placementReason, placementReasonField } from './placement-reason.js';
import { ProgramInvitations } from './program-invitations.js';
import { PersonSelector } from './record-selectors.js';

const listed = 50;

/** How people get into one offered program: the choice, the people invited,
 * every earlier choice and whoever staff placed past the rule. */
export function ProgramEntryTab({
  deploymentId,
  invites,
  refresh,
}: {
  deploymentId: string;
  /** Whether the person works on enrollment, and so may invite. */
  invites: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [saved, setSaved] = useState(false);
  const query = useSdkQuery(
    `${scopeKey}:registration-policy:${deploymentId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/deployments/{deploymentId}/registration-policy',
          { headers, signal, params: { path: { deploymentId } } },
        ),
      ),
  );
  const rules = query.data;
  const timeZone = workspaceTimeZone(session?.workspace);
  return (
    <QueryState
      state={queryView(query, 'Loading how people join.')}
      onRetry={() => void query.refetch()}
    >
      {rules ? (
        <Stack gap="relaxed">
          <Panel
            title="How people join"
            description="This applies to everyone, whichever way they come in: your website, a link, the program page or the waitlist. Whoever already joined stays in, and people in line for a class keep their place."
          >
            <Stack>
              {saved ? (
                <Notice tone="success" announcement="polite">
                  Saved. The new rule applies from now on.
                </Notice>
              ) : null}
              <CurrentRule rules={rules} />
              <OperationForm
                compact
                draftKey={String(rules.revision)}
                fields={[
                  {
                    name: 'policy',
                    label: 'Who can register',
                    type: 'select',
                    required: true,
                    initialValue: rules.policy ?? '',
                    options: policyChoices.map(({ value, label }) => ({
                      value,
                      label,
                    })),
                  },
                  {
                    name: 'reason',
                    label: 'Why you are changing it',
                    description: 'Optional. Staff see it in the list below.',
                    validate: (value) =>
                      formText(value).trim().length > 500
                        ? 'Use at most 500 characters.'
                        : undefined,
                  },
                ]}
                submitLabel="Save"
                successLabel="Saved."
                renderResult={() => null}
                refresh={[query.refetch, refresh]}
                onSuccess={() => setSaved(true)}
                after={({ values }) => {
                  const chosen = policyChoices.find(
                    (item) => item.value === values['policy'],
                  );
                  return chosen && chosen.value !== rules.policy ? (
                    <p>{chosen.meaning}</p>
                  ) : null;
                }}
                onSubmit={async (values) => {
                  setSaved(false);
                  const reason = formText(values.reason).trim();
                  return unwrap(
                    await client.PUT(
                      '/api/v1/deployments/{deploymentId}/registration-policy',
                      {
                        headers,
                        params: { path: { deploymentId } },
                        body: {
                          policy: formText(values.policy) as RegistrationPolicy,
                          ...(reason ? { reason } : {}),
                          expectedRevision: rules.revision,
                        },
                      },
                    ),
                  );
                }}
              />
            </Stack>
          </Panel>
          {invites ? (
            <ProgramInvitations
              deploymentId={deploymentId}
              timeZone={timeZone}
              byInvitation={rules.policy === 'invitation'}
            />
          ) : null}
          {rules.history.length ? (
            <Panel
              title="Choices so far"
              {...(rules.history.length === listed
                ? { description: `The latest ${listed} are shown.` }
                : {})}
            >
              <RecordList label="Choices so far" presentation="plain">
                {rules.history.map((item) => (
                  <RecordRow
                    key={item.revision}
                    title={policyChoice(item.policy).label}
                    detail={[
                      `${item.chosenBy}, ${formatDateTime(item.chosenAt, { timeZone })}`,
                      item.reason,
                    ]
                      .filter(Boolean)
                      .join('. ')}
                  />
                ))}
              </RecordList>
            </Panel>
          ) : null}
          {rules.seesPlacements &&
          ((rules.policy && rules.policy !== 'open') ||
            rules.placements.length > 0) ? (
            <Panel
              title="Placed by staff"
              description={`People your staff put in a class although the rule would not have let them in, and why.${rules.placements.length === listed ? ` The latest ${listed} are shown.` : ''}`}
            >
              <Stack>
                {invites && rules.policy ? (
                  <PlaceSomeone
                    deploymentId={deploymentId}
                    refresh={[query.refetch, refresh]}
                  />
                ) : null}
                {rules.placements.length ? (
                  <RecordList label="Placed by staff" presentation="plain">
                    {rules.placements.map((item, index) => (
                      <RecordRow
                        key={`${item.placedAt}:${index}`}
                        title={item.name}
                        detail={`${item.reason} (${item.placedBy}, ${formatDateTime(item.placedAt, { timeZone })}, while the rule was "${policyChoice(item.policy).label}")`}
                      />
                    ))}
                  </RecordList>
                ) : (
                  <EmptyState
                    title="Nobody was placed past the rule"
                    kind="records"
                  />
                )}
              </Stack>
            </Panel>
          ) : null}
        </Stack>
      ) : null}
    </QueryState>
  );
}

/** Staff put one person in a class themselves, whatever the rule says. */
function PlaceSomeone({
  deploymentId,
  refresh,
}: {
  deploymentId: string;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, context, headers, scopeKey } = useScopedSdk();
  const program = useSdkQuery(
    `${scopeKey}:placement-classes:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );
  const classes = (program.data?.classes ?? []).filter(
    (item) => item.state === 'active',
  );
  if (!classes.length) return null;
  return (
    <DisclosureSection
      title="Place someone yourself"
      description="For somebody who already has an account here. Everything else a class asks for, such as age and consent, still applies."
      headingLevel="h3"
    >
      <OperationForm
        fields={[
          {
            name: 'personId',
            label: 'Person',
            required: true,
            renderControl: ({ id, value, onChange, disabled }) => (
              <PersonSelector
                id={id}
                organizationId={context.organizationId ?? ''}
                value={formText(value)}
                onChange={onChange}
                disabled={disabled}
                required
              />
            ),
          },
          {
            name: 'classId',
            label: 'Class',
            type: 'select',
            required: true,
            initialValue: classes.length === 1 ? classes[0]!.id : '',
            options: classes.map((item) => ({
              value: item.id,
              label: item.title,
            })),
          },
          placementReasonField,
        ]}
        submitLabel="Place in class"
        successLabel="The person is in the class."
        renderResult={() => null}
        refresh={refresh}
        onSubmit={async (values) =>
          unwrap(
            await client.POST('/api/v1/class-enrollments', {
              headers,
              body: {
                personId: formText(values.personId),
                classId: formText(values.classId),
                creditMode: program.data?.creditEligible
                  ? 'credit'
                  : 'noncredit',
                ...placementReason(values.placementReason),
                idempotencyKey: values.idempotencyKey,
              },
            }),
          )
        }
      />
    </DisclosureSection>
  );
}

function CurrentRule({ rules }: { rules: RegistrationRules }) {
  if (!rules.policy)
    return (
      <Notice tone="info">
        Nobody has chosen yet, so this program works as it always has: a program
        for credit asks people to apply, and others follow the settings of each
        class.
      </Notice>
    );
  const choice = policyChoice(rules.policy);
  return (
    <p>
      <strong>{choice.label}.</strong> {choice.meaning}
      {rules.chosenHere ? '' : ' This came from Program Studio.'}
    </p>
  );
}
