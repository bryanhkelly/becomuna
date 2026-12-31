import { Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { enrollmentQueuePath } from '../lib/enrollment-queues.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

const path =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/forms' as const;
/** The kinds a public page offers visitors; it shows a form only when one exists. */
const publicKinds = ['inquiry', 'interest', 'contact', 'application'];
const usualText =
  'We use your name, email and message only to answer your question.';

/**
 * Whether visitors can send this school a question from its website, what they
 * are asked, and where the messages go.
 */
export function WebsiteQuestionForm({
  scope,
  websiteId,
  published,
}: {
  scope: { organizationId: string; operationId: string; siteId: string };
  websiteId: string;
  /** Whether visitors can open the website now; undefined until known. */
  published: boolean | undefined;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const params = { path: { ...scope, websiteId } };
  const forms = useSdkQuery(
    `${scopeKey}:website-forms:${websiteId}`,
    async (signal) =>
      unwrap(await client.GET(path, { headers, signal, params })),
  );
  const current = forms.data?.items.find((item) => item.kind === 'inquiry');
  const others = (forms.data?.items ?? []).filter(
    (item) => item !== current && publicKinds.includes(item.kind),
  );
  const keyed = forms.data?.hostedDelivery === 'ready';
  return (
    <Panel
      title="Questions from visitors"
      description="A short form on your website that lets people ask you something before they apply."
    >
      <QueryState
        loading={
          forms.loading && !forms.data ? 'Checking the form.' : undefined
        }
        error={
          forms.error ? 'The form’s settings could not be loaded.' : undefined
        }
        onRetry={() => void forms.refetch()}
      >
        <Stack>
          <Notice
            tone={current && published && keyed ? 'success' : 'attention'}
          >
            {!current
              ? 'The form is off. Visitors cannot send you a question from this website.'
              : published
                ? 'The form is on.'
                : published === false
                  ? 'The form is ready, but this website is not published, so nobody can see it yet.'
                  : 'The form is ready.'}
          </Notice>
          {forms.data && !keyed ? (
            <Notice tone="attention">
              Messages sent from your website’s own address may be refused,
              because this server is missing its website form key. Ask the
              person who runs Becomuna for you to set it before you rely on this
              form.
            </Notice>
          ) : null}
          {current && others.length ? (
            <Notice tone="attention">
              This website has another form too. Your website’s own pages show a
              form only when there is one, so visitors may not see either.
            </Notice>
          ) : null}
          <p>
            It asks for a name, an email address and a message, and appears on
            the website’s contact page.
          </p>
          <p>
            Messages go to{' '}
            <Link to={enrollmentQueuePath('inquiries')}>
              Website inquiries in Enrollment
            </Link>
            . Staff who handle enrollment read them there and answer by email.
          </p>
          <OperationForm
            compact
            draftKey={current?.versionId ?? 'new'}
            fields={[
              {
                name: 'consentText',
                label: 'What visitors read before they send',
                type: 'textarea',
                required: true,
                initialValue: current?.consentText ?? usualText,
                description:
                  'Say how you use their details. A message already sent keeps the words its sender saw.',
                validate: (value) =>
                  formText(value).trim().length > 5000
                    ? 'Use 5,000 characters or fewer.'
                    : undefined,
              },
            ]}
            submitLabel={current ? 'Save new wording' : 'Turn on the form'}
            successLabel={current ? 'Wording saved.' : 'Form turned on.'}
            renderResult={() => null}
            refresh={[forms.refetch]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(path, {
                  headers,
                  params,
                  body: {
                    kind: 'inquiry',
                    configuration: { fields: ['name', 'email', 'message'] },
                    consentText: formText(values['consentText']).trim(),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              )
            }
          />
          {current ? (
            <p>
              Last changed {formatDateTime(current.publishedAt)}. The form
              cannot be turned off on its own yet. Taking the website offline
              hides it.
            </p>
          ) : null}
        </Stack>
      </QueryState>
    </Panel>
  );
}
