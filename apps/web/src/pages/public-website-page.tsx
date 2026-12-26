import {
  AgendaList,
  Button,
  EmptyState,
  PageFrame,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { OperationForm, formText } from '../components/operation-form.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { WebsiteContent } from '../components/website-content.js';
import { publicApi, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDate } from '../lib/format.js';
import { formatPrice } from '../lib/learner-purchase.js';
import {
  offeringStructuredData,
  structuredDataJson,
} from '../lib/offering-structured-data.js';
import { organizationEventEntry } from '../lib/organization-events.js';
import {
  normalizePublicHostname,
  publicOfferingDestination,
  renderedSiteEmbedsOfferings,
} from '../lib/public-website.js';

export function PublicWebsitePage() {
  const { hostname = '' } = useParams();
  const normalized = normalizePublicHostname(hostname);
  if (!normalized) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Website unavailable" kind="records" />
      </PageFrame>
    );
  }
  return <PublicWebsite key={normalized} hostname={normalized} />;
}

function PublicWebsite({ hostname }: { hostname: string }) {
  const client = publicApi();
  const website = useSdkQuery(`public-website:${hostname}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname } },
        signal,
        cache: 'no-store',
      }),
    ),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <QueryState
        loading={website.loading ? 'Loading published website.' : undefined}
        error={
          website.error ? 'This published website is unavailable.' : undefined
        }
        onRetry={() => void website.refetch()}
        isEmpty={!website.loading && !website.data}
        empty={<EmptyState title="Website unavailable" kind="records" />}
      >
        {!website.loading && !website.error && website.data ? (
          <>
            <WebsiteContent {...website.data} />
            <PublicInquiry client={client} hostname={hostname} />
            <PublicEnrichment client={client} hostname={hostname} />
            <PublicEvents client={client} hostname={hostname} />
            {renderedSiteEmbedsOfferings(website.data.content) ? null : (
              <PublicOfferings client={client} hostname={hostname} />
            )}
            <OfferingStructuredData client={client} hostname={hostname} />
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}

function PublicInquiry({
  client,
  hostname,
}: {
  client: ReturnType<typeof publicApi>;
  hostname: string;
}) {
  const forms = useSdkQuery(
    `public-website-inquiry-forms:${hostname}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/public/websites/{hostname}/inquiry-forms', {
          params: { path: { hostname } },
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const form = forms.data?.items[0];
  if (!forms.loading && !forms.error && !form) return null;
  return (
    <Panel
      title="Ask about this school"
      description="Send an inquiry. The school receives it for follow-up. This does not enroll a learner."
    >
      <QueryState
        loading={forms.loading ? 'Loading the inquiry form.' : undefined}
        error={forms.error ? 'The inquiry form is unavailable.' : undefined}
        onRetry={() => void forms.refetch()}
      >
        {form?.consentText ? <p>{form.consentText}</p> : null}
        {form ? (
          <OperationForm
            fields={[
              { name: 'name', label: 'Your name', required: true },
              { name: 'email', label: 'Email', required: true },
              {
                name: 'message',
                label: 'Message',
                required: true,
                type: 'textarea',
              },
            ]}
            submitLabel="Send inquiry"
            successLabel="Inquiry sent."
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/public/websites/{hostname}/inquiries',
                  {
                    params: { path: { hostname } },
                    body: {
                      formId: form.formId,
                      versionId: form.versionId,
                      name: formText(values['name']).trim(),
                      email: formText(values['email']).trim(),
                      message: formText(values['message']).trim(),
                      idempotencyKey: String(values.idempotencyKey),
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </QueryState>
    </Panel>
  );
}

function PublicEnrichment({
  client,
  hostname,
}: {
  client: ReturnType<typeof publicApi>;
  hostname: string;
}) {
  const seasons = useSdkQuery(
    `public-website-enrichment:${hostname}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/public/websites/{hostname}/enrichment-seasons',
          {
            params: { path: { hostname } },
            signal,
            cache: 'no-store',
          },
        ),
      ),
  );
  const items = seasons.data?.items ?? [];
  if (!seasons.loading && !seasons.error && items.length === 0) return null;
  return (
    <Panel
      title="Summer and after-school"
      description="Sign in to register a learner. Capacity, consent and waitlist follow the class registration rules."
    >
      <QueryState
        loading={seasons.loading ? 'Loading seasons.' : undefined}
        error={seasons.error ? 'Seasons are unavailable.' : undefined}
        onRetry={() => void seasons.refetch()}
      >
        <ul className="workspace-list">
          {items.map((item) => (
            <li key={item.classId}>
              <strong>{item.title}</strong>
              <span>
                {item.classTitle} · {item.deploymentName}
              </span>
              {item.registrationOpen ? (
                <Button asChild size="sm">
                  <Link to={item.registrationHref}>Register</Link>
                </Button>
              ) : (
                <StatusBadge>Registration closed</StatusBadge>
              )}
            </li>
          ))}
        </ul>
      </QueryState>
    </Panel>
  );
}

/** Upcoming public events of the website's operations, each linking to a
 * public event page with an "Add to calendar" download. */
function PublicEvents({
  client,
  hostname,
}: {
  client: ReturnType<typeof publicApi>;
  hostname: string;
}) {
  const navigate = useNavigate();
  const events = useSdkQuery(
    `public-website-events:${hostname}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/public/websites/{hostname}/events', {
          params: { path: { hostname } },
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const items = events.data?.items ?? [];
  if (!events.loading && !events.error && items.length === 0) return null;
  const base = `/public/websites/${encodeURIComponent(hostname)}/events/`;
  return (
    <Panel title="Upcoming events">
      <QueryState
        loading={events.loading ? 'Loading events.' : undefined}
        error={events.error ? 'Events are unavailable.' : undefined}
        onRetry={() => void events.refetch()}
      >
        <AgendaList
          entries={items.map((event) => ({
            ...organizationEventEntry({
              ...event,
              visibility: 'public',
              publicationState: 'published',
            }),
            description: event.siteName ?? '',
            recordHref: base + encodeURIComponent(event.id),
          }))}
          showDate
          headingLevel="h3"
          onEntryOpen={(entry) => {
            if (entry.recordHref) void navigate(entry.recordHref);
          }}
        />
      </QueryState>
    </Panel>
  );
}

function usePublicOfferings(
  client: ReturnType<typeof publicApi>,
  hostname: string,
) {
  return useSdkQuery(`public-website-offerings:${hostname}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/public/websites/{hostname}/offerings', {
        params: { path: { hostname } },
        signal,
        cache: 'no-store',
      }),
    ),
  );
}

/** schema.org data for search engines, for embedded and listed offerings
 * alike. Not visible on the page. */
function OfferingStructuredData({
  client,
  hostname,
}: {
  client: ReturnType<typeof publicApi>;
  hostname: string;
}) {
  const offerings = usePublicOfferings(client, hostname);
  const data = offerings.data
    ? offeringStructuredData(offerings.data.items, window.location.origin)
    : undefined;
  return data ? (
    <script type="application/ld+json">{structuredDataJson(data)}</script>
  ) : null;
}

/** Offerings the website's organization has opened to the public. Buying or
 * registering happens in Becomuna after sign-in; Becomuna is the merchant of
 * record. Rendered outside the sandboxed partner document so actions work
 * without loosening its sandbox. */
function PublicOfferings({
  client,
  hostname,
}: {
  client: ReturnType<typeof publicApi>;
  hostname: string;
}) {
  const offerings = usePublicOfferings(client, hostname);
  const items = offerings.data?.items ?? [];
  const timeZone = offerings.data?.timeZone ?? 'UTC';
  if (!offerings.loading && !offerings.error && items.length === 0) return null;
  return (
    <Panel
      title="Programs open for registration"
      description="Sign in to Becomuna to buy or register. Becomuna processes payment and issues your receipt."
    >
      <QueryState
        loading={offerings.loading ? 'Loading programs.' : undefined}
        error={offerings.error ? 'Programs are unavailable.' : undefined}
        onRetry={() => void offerings.refetch()}
      >
        <ul className="workspace-list">
          {items.map((offering) => {
            const destination = publicOfferingDestination(offering);
            const price = offering.prices[0];
            return (
              <li key={offering.deploymentId}>
                <strong>{offering.title}</strong>
                {offering.creditEligible ? (
                  <StatusBadge tone="info">Credit eligible</StatusBadge>
                ) : null}
                {offering.description ? <p>{offering.description}</p> : null}
                <small>
                  {[
                    offering.startsAt
                      ? `Starts ${formatDate(offering.startsAt, { timeZone })}`
                      : null,
                    offering.registrationClosesAt
                      ? `Registration closes ${formatDate(offering.registrationClosesAt, { timeZone })}`
                      : null,
                    price
                      ? offering.prices.length > 1
                        ? `From ${formatPrice(price.amount, price.currency)}`
                        : formatPrice(price.amount, price.currency)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {destination ? (
                  <Button asChild size="sm">
                    <Link to={destination}>
                      {offering.action.kind === 'purchase' ? 'Buy' : 'Register'}
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </QueryState>
    </Panel>
  );
}
