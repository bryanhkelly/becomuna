import { useAddressName } from '../lib/use-address-name.js';
import { useCanonicalAddress } from '../lib/use-canonical-address.js';
import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi, unwrap } from '../lib/api.js';
import { meetingLine } from '../lib/class-meetings.js';
import { formatClockTime, formatDate } from '../lib/format.js';
import { offeringDates } from '../lib/registration-dates.js';
import { useSdkQuery } from '../lib/query.js';
import { applicationUrl } from '../lib/share.js';
import { signInRequest } from '../lib/sign-in-request.js';
import { countsAsVisit, visitOrigin } from '../lib/visit-origin.js';
import { ProgramContact } from '../components/public-contact-forms.js';
import { ShareLinkActions } from '../components/share-actions.js';

/** A stored code such as "in_person" as words, for example "In person". */
function words(value: string) {
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function price(amount: string | null, currency: string | null) {
  if (!amount) return undefined;
  const value = Number(amount);
  if (!currency || !Number.isFinite(value)) return amount;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(value);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** What someone does first here, in the words of the button. */
function joinLabel(offering: {
  takesApplications: boolean;
  nextStep: string | null;
}) {
  if (offering.nextStep === 'ask_for_place') return 'Ask for a place';
  if (offering.nextStep === 'join_waitlist') return 'Join the waitlist';
  return offering.takesApplications ? 'Apply' : 'Join';
}

/** The page an organization put live for one program, readable by anyone. */
export function PublicProgramPage() {
  const { programId: programParam = '' } = useParams();
  const programId = decodeUuidPathParam(programParam);
  const client = publicApi();
  const query = useSdkQuery(
    `public-program:${programId ?? ''}`,
    async (signal) => {
      if (!programId) throw new Error('Program unavailable.');
      return unwrap(
        await client.GET('/api/v1/public/programs/{programId}', {
          params: { path: { programId } },
          signal,
          cache: 'no-store',
        }),
      );
    },
  );
  const program = query.data;
  useAddressName(programId, program?.title);
  useCanonicalAddress(
    programId && program ? `/public/programs/${programId}` : undefined,
    program ? `${program.title}, ${program.organizationName}` : undefined,
  );
  const live = Boolean(programId && program);
  // Counted once the page has opened; the count holds nothing about the visitor.
  useEffect(() => {
    if (!live || !programId || !countsAsVisit(programId)) return;
    void publicApi()
      .POST('/api/v1/public/programs/{programId}/visits', {
        params: { path: { programId } },
        body: { origin: visitOrigin() },
      })
      .catch(() => undefined);
  }, [live, programId]);
  const settings = program?.settings;
  const calendar = settings?.calendar;
  const pricing = settings?.pricing;
  const audience = settings?.audience;
  const page = settings?.page;

  const facts = settings
    ? [
        ...(calendar?.startsOn
          ? [{ label: 'Starts', value: formatDate(calendar.startsOn) }]
          : []),
        ...(calendar?.ongoing
          ? [{ label: 'Ends', value: 'Ongoing' }]
          : calendar?.endsOn
            ? [{ label: 'Ends', value: formatDate(calendar.endsOn) }]
            : []),
        ...(calendar && calendar.daysOfWeek.length > 0
          ? [
              {
                label: 'Meets',
                value: [
                  calendar.daysOfWeek.map(words).join(', '),
                  calendar.startTime && calendar.endTime
                    ? `${formatClockTime(calendar.startTime)} – ${formatClockTime(calendar.endTime)}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(', '),
              },
            ]
          : []),
        ...(calendar?.deliveryMode
          ? [{ label: 'Delivery', value: words(calendar.deliveryMode) }]
          : []),
        ...(audience
          ? [
              {
                label: 'Ages',
                value:
                  audience.maxAge === null
                    ? `${audience.minAge} and older`
                    : `${audience.minAge} to ${audience.maxAge}`,
              },
            ]
          : []),
        ...(pricing?.priceModel === 'free'
          ? [{ label: 'Price', value: 'Free' }]
          : price(pricing?.amount ?? null, pricing?.currency ?? null)
            ? [
                {
                  label: 'Price',
                  value: [
                    price(pricing?.amount ?? null, pricing?.currency ?? null),
                    pricing?.billingInterval
                      ? `per ${pricing.billingInterval}`
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(' '),
                },
              ]
            : []),
      ]
    : [];

  const invited =
    Boolean(program?.offerings.length) &&
    program?.offerings.every((item) => item.nextStep === 'needs_invitation');
  // Open as a whole, and somewhere it can be joined today.
  const open =
    program?.registrationOpen === true &&
    (!program.offerings.length ||
      program.offerings.some(
        (item) => item.applicationsOpen || item.registrationOpen,
      ));

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <QueryState
        loading={query.loading ? 'Loading this program.' : undefined}
        error={query.error ? 'This program page is unavailable.' : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={!query.loading && !program}
        empty={<EmptyState title="Program unavailable" kind="records" />}
      >
        {program && settings ? (
          <>
            <PageHeader
              title={page?.headline ?? program.title}
              subtitle={program.organizationName}
            />
            <section className="page-stack">
              <Notice tone={open ? 'success' : 'info'}>
                {open
                  ? 'Registration is open.'
                  : invited
                    ? 'People join this program by invitation. If you were invited, open the link in your invitation email.'
                    : 'Registration is not open.'}
              </Notice>
              {program.offerings.map((offering) => (
                <section key={offering.deploymentId}>
                  <h2>{offering.organizationName}</h2>
                  <RecordFacts
                    items={[
                      ...(offering.siteNames.length
                        ? [
                            {
                              label: 'Location',
                              value: offering.siteNames.join(', '),
                            },
                          ]
                        : []),
                      ...(offering.startsAt
                        ? [
                            {
                              label: 'Starts',
                              value: formatDate(offering.startsAt, {
                                ...(offering.timeZone
                                  ? { timeZone: offering.timeZone }
                                  : {}),
                              }),
                            },
                          ]
                        : []),
                      ...offeringDates(offering),
                    ]}
                  />
                  {offering.classes.length ? (
                    <RecordList
                      label={`Classes at ${offering.organizationName}`}
                      presentation="plain"
                    >
                      {offering.classes.map((item) => (
                        <RecordRow
                          key={item.classId}
                          title={item.title}
                          detail={meetingLine(item.deliveryMode, item.meetings)}
                        />
                      ))}
                    </RecordList>
                  ) : null}
                  {offering.classesComplete ? null : (
                    <p>More classes are listed once you join.</p>
                  )}
                  {offering.applicationsOpen || offering.registrationOpen ? (
                    <Button asChild>
                      <Link
                        to={`/discover/${offering.deploymentId}`}
                        state={signInRequest}
                        aria-label={`${joinLabel(offering)} at ${offering.organizationName}`}
                      >
                        {joinLabel(offering)}
                      </Link>
                    </Button>
                  ) : offering.nextStep === 'needs_invitation' && !invited ? (
                    <p>By invitation.</p>
                  ) : null}
                </section>
              ))}
              {page?.summary ? <p>{page.summary}</p> : null}
              {page && page.highlights.length > 0 ? (
                <ul>
                  {page.highlights.map((highlight) => (
                    <li key={highlight}>{highlight}</li>
                  ))}
                </ul>
              ) : null}
              {facts.length > 0 ? <RecordFacts items={facts} /> : null}
              {page?.sections.map((section) => (
                <section key={section.heading}>
                  <h2>{section.heading}</h2>
                  <p>{section.body}</p>
                </section>
              ))}
              {page && page.questions.length > 0 ? (
                <section>
                  <h2>Questions</h2>
                  <dl>
                    {page.questions.map((item) => (
                      <div key={item.question}>
                        <dt>{item.question}</dt>
                        <dd>{item.answer}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
              {pricing?.refundTerms ? (
                <section>
                  <h2>Refunds</h2>
                  <p>{pricing.refundTerms}</p>
                </section>
              ) : null}
              {programId ? (
                <ProgramContact
                  programId={programId}
                  offerings={program.offerings.map((offering) => ({
                    deploymentId: offering.deploymentId,
                    organizationName: offering.organizationName,
                    label: [
                      offering.organizationName,
                      offering.siteNames.join(', '),
                      offering.startsAt
                        ? `starts ${formatDate(offering.startsAt, {
                            ...(offering.timeZone
                              ? { timeZone: offering.timeZone }
                              : {}),
                          })}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(', '),
                  }))}
                />
              ) : null}
              {programId ? (
                <div className="action-row">
                  <Button asChild variant="outline">
                    <Link to="/public/programs">All programs</Link>
                  </Button>
                  <ShareLinkActions
                    url={applicationUrl(`/public/programs/${programId}`)}
                    title={program.title}
                    copyLabel="Copy program link"
                  />
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
