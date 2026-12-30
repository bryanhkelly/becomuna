import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
  Stack,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MutationNotice } from '../components/mutation-notice.js';
import { OperationForm, formText } from '../components/operation-form.js';
import {
  labelKey,
  labelOptions,
  recommendationLabels,
} from '../lib/admission-questions.js';
import { publicApi, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const responsePath =
  '/api/v1/public/application-references/{token}/response' as const;

const limit = (max: number) => (value: unknown) =>
  formText(value).trim().length > max
    ? `Use ${max} characters or fewer.`
    : undefined;

/**
 * Public page behind the link in an email asking for a reference. The person
 * asked needs no account. Opening it changes nothing, and what they send is
 * never shown here again.
 */
export function ApplicationReferencePage() {
  const { token: tokenParam = '' } = useParams();
  const token = decodeUuidPathParam(tokenParam);
  const query = useSdkQuery(
    `application-reference:${token ?? 'invalid'}`,
    async (signal) => {
      if (!token) return null;
      const result = await publicApi().GET(
        '/api/v1/public/application-references/{token}',
        { params: { path: { token } }, signal, cache: 'no-store' },
      );
      return result.response.status === 404 ? null : unwrap(result);
    },
  );
  const decline = useSdkMutation<unknown>();
  const [declining, setDeclining] = useState(false);
  const request = query.data;

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <QueryState
        loading={query.loading ? 'Loading this request.' : undefined}
        error={query.error ? 'This request could not be loaded.' : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={!query.loading && !request}
        empty={
          <EmptyState
            title="This request is no longer available"
            kind="records"
          />
        }
      >
        {request && token ? (
          <>
            <PageHeader
              subtitle={`${request.programName}, ${request.organizationName}`}
              title={`Reference for ${request.applicantName}`}
            />
            <Stack>
              {request.state === 'received' ? (
                <Notice tone="success" announcement="polite">
                  Thank you. {request.organizationName} has your reference.
                </Notice>
              ) : request.state === 'declined' ? (
                <Notice tone="info" announcement="polite">
                  You declined to give this reference.
                </Notice>
              ) : !request.canRespond ? (
                <Notice tone="info">This reference is no longer needed.</Notice>
              ) : (
                <>
                  <p>
                    {request.applicantName} is applying to {request.programName}{' '}
                    and named you as someone who knows them. The school reads
                    what you write. It is not shown to the applicant on
                    Becomuna.
                  </p>
                  {request.guidance ? (
                    <Notice tone="info">{request.guidance}</Notice>
                  ) : null}
                  <OperationForm
                    compact
                    fields={[
                      {
                        name: 'name',
                        label: 'Your full name',
                        required: true,
                        initialValue: request.refereeName,
                        validate: limit(160),
                      },
                      {
                        name: 'role',
                        label: 'Your role and church or organization',
                        required: true,
                        validate: limit(200),
                      },
                      {
                        name: 'knownFor',
                        label: 'How long and how you have known them',
                        required: true,
                        validate: limit(200),
                      },
                      {
                        name: 'statement',
                        label: 'Your reference',
                        type: 'textarea',
                        required: true,
                        validate: limit(6000),
                      },
                      {
                        name: 'recommendation',
                        label: 'Do you recommend them?',
                        type: 'select',
                        required: true,
                        options: [
                          { value: '', label: 'Choose an answer' },
                          ...labelOptions(recommendationLabels),
                        ],
                      },
                    ]}
                    submitLabel="Send reference"
                    successLabel="Reference sent."
                    renderResult={() => null}
                    refresh={[query.refetch]}
                    onSubmit={async (values) => {
                      const recommendation = labelKey(
                        recommendationLabels,
                        formText(values['recommendation']),
                      );
                      if (!recommendation)
                        throw new Error('Say if you recommend them.');
                      return unwrap(
                        await publicApi().PUT(responsePath, {
                          params: { path: { token } },
                          body: {
                            reference: {
                              name: formText(values['name']).trim(),
                              role: formText(values['role']).trim(),
                              knownFor: formText(values['knownFor']).trim(),
                              recommendation,
                              statement: formText(values['statement']).trim(),
                            },
                          },
                        }),
                      );
                    }}
                  />
                  <p>You can send this once, so check it before you do.</p>
                  <MutationNotice error={decline.error} refreshError={null} />
                  <div className="action-row">
                    {declining ? (
                      <>
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={decline.pending}
                          onClick={() =>
                            void decline.execute(
                              async () =>
                                unwrap(
                                  await publicApi().PUT(responsePath, {
                                    params: { path: { token } },
                                    body: { reference: null },
                                  }),
                                ),
                              { refresh: [query.refetch] },
                            )
                          }
                        >
                          Yes, decline
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={decline.pending}
                          onClick={() => setDeclining(false)}
                        >
                          Go back
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setDeclining(true)}
                      >
                        I cannot give a reference
                      </Button>
                    )}
                  </div>
                </>
              )}
              <p>
                <Link to={`/unsubscribe/invitations/${token}`}>
                  Stop this kind of email
                </Link>
              </p>
            </Stack>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
