import {
  Button,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { AssessmentAdministrationForm } from './assessment-administration-form.js';
import { MutationNotice } from './mutation-notice.js';
import { unwrap } from '../lib/api.js';
import type { AssessmentLifecycle } from '../lib/assessment-authoring.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Update = (
  next: (current: AssessmentLifecycle) => AssessmentLifecycle,
) => void;

/** Administer a published assessment version to this Class, then open it. */
export function AssessmentAdministrationCreate({
  classId,
  lifecycle,
  update,
}: {
  classId: string;
  lifecycle: AssessmentLifecycle;
  update: Update;
}) {
  const { client, headers } = useScopedSdk();
  const opening = useSdkMutation<{ state: string }>();
  const administration = lifecycle.administration;
  const form =
    lifecycle.form?.state === 'published' ? lifecycle.form : undefined;

  async function open() {
    if (!administration) return;
    await opening.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/assessment-administrations/{administrationId}/open',
            {
              headers,
              params: {
                path: { administrationId: administration.administrationId },
              },
            },
          ),
        ),
      {
        onAccepted: () =>
          update((state) =>
            state.administration
              ? {
                  ...state,
                  administration: { ...state.administration, state: 'open' },
                }
              : state,
          ),
      },
    );
  }

  return (
    <Panel
      title="Class administration"
      description="Administer a published assessment to this Class. Opening it lets authorized learners start; scoring, review and gradebook adoption follow as separate steps."
    >
      {administration ? (
        <Stack>
          <RecordFacts
            columns={2}
            items={[
              { id: 'title', label: 'Assessment', value: administration.title },
              {
                id: 'state',
                label: 'Lifecycle',
                value: (
                  <StatusBadge
                    tone={
                      administration.state === 'open' ? 'success' : 'neutral'
                    }
                  >
                    {administration.state === 'open' ? 'Open' : 'Draft'}
                  </StatusBadge>
                ),
              },
              {
                id: 'purpose',
                label: 'Purpose',
                value: purposeLabels[administration.purpose],
              },
              {
                id: 'access',
                label: 'Access grant',
                value: administration.requiresAccessGrant
                  ? 'Required'
                  : 'Not required',
              },
              {
                id: 'review',
                label: 'Result review',
                value: administration.requiresResultReview
                  ? 'Required'
                  : 'Not required',
              },
              {
                id: 'reference',
                label: 'Administration reference',
                value: administration.administrationId,
              },
            ]}
          />
          {administration.state === 'draft' ? (
            <>
              <MutationNotice
                error={opening.error}
                refreshError={opening.refreshError}
              />
              <div>
                <Button
                  onClick={() => void open()}
                  loading={opening.pending}
                  disabled={opening.pending}
                >
                  Open administration
                </Button>
              </div>
            </>
          ) : null}
        </Stack>
      ) : (
        <Stack>
          {!form ? (
            <Notice>
              Publish an assessment form above, or enter the reference of an
              assessment version your organization has already published.
            </Notice>
          ) : null}
          <AssessmentAdministrationForm
            classId={classId}
            form={form}
            update={update}
          />
        </Stack>
      )}
    </Panel>
  );
}
