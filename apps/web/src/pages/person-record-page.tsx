import { Button, type ContentTab } from '@becomuna/brentwood';
import { PersonProfilePage } from '@becomuna/brentwood/pages';
import { useCallback, useMemo } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { DocumentList } from '../components/document-list.js';
import { PersonAccessTab } from '../components/person-record/person-access-tab.js';
import { PersonActivityTab } from '../components/person-record/person-activity-tab.js';
import { PersonLearningTab } from '../components/person-record/person-learning-tab.js';
import { PersonProgramEnrollment } from '../components/person-record/person-program-enrollment.js';
import { PersonRelationshipsTab } from '../components/person-record/person-relationships-tab.js';
import { PersonSupportTab } from '../components/person-record/person-support-tab.js';
import { PersonScheduleTab } from '../components/person-record/person-schedule-tab.js';
import { PersonTeachingTab } from '../components/person-record/person-teaching-tab.js';
import { useScopeRecords } from '../components/record-selectors.js';
import { unwrap } from '../lib/api.js';
import {
  ApiRequestError,
  isAccessRefusal,
  requestErrorMessage,
} from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import {
  currentClassCount,
  personName,
  personRecordTabs,
  personRoleSummary,
  personStatus,
  type PersonRecordTab,
} from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import {
  currentLearnerClassCount,
  learnerWorkspaceAccess,
} from '../lib/learner-record.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';
import { organizationPeopleHref } from '../lib/my-people-presentation.js';
import { useMessageHref } from '../lib/private-messages.js';

const tabLabels: Record<PersonRecordTab, string> = {
  access: 'Roles and access',
  teaching: 'Teaching',
  learning: 'Learning',
  support: 'Support',
  documents: 'Documents',
  schedule: 'Schedule',
  relationships: 'Relationships',
  activity: 'Activity',
};

function restricted(error: unknown) {
  return (
    error instanceof ApiRequestError &&
    (error.body?.code === 'not_found' || isAccessRefusal(error))
  );
}

/**
 * One person in one organization: identity, every role, teaching and learning
 * work, relationships and history. Each section reads the same canonical
 * person record, so a teacher who is also a learner or guardian is one record.
 */
export function PersonRecordPage() {
  const { organizationId = '', personId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  // The people directory search this record was opened from, so the
  // breadcrumb leads back to the same filtered directory.
  const peopleSearch = new URLSearchParams(
    search.get('people') ?? '',
  ).toString();

  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const record = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          { signal, headers, params: { path: { organizationId, personId } } },
        ),
      ),
  );
  const detailsQuery = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}:details`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/details',
          { signal, headers, params: { path: { organizationId, personId } } },
        ),
      ),
  );
  const details = detailsQuery.data;
  const scopeRecords = useScopeRecords(organizationId);
  const scopeNames = useMemo(
    () =>
      new Map<string, string>(
        scopeRecords.data
          ? [
              ...scopeRecords.data.organization,
              ...scopeRecords.data.operation,
              ...scopeRecords.data.site,
              ...scopeRecords.data.class,
            ].map((option) => [option.value, option.label])
          : [],
      ),
    [scopeRecords.data],
  );
  const data = record.data;
  const messageHref = useMessageHref(personId, organizationId);
  const shortcut = data ? { kind: 'person' as const, id: personId } : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);
  const refreshRecord = record.refetch;
  const refreshDetails = detailsQuery.refetch;
  const refresh = useCallback(async () => {
    await Promise.all([refreshRecord(), refreshDetails()]);
  }, [refreshRecord, refreshDetails]);
  const organizationName =
    scopeRecords.data?.organization[0]?.label ?? 'Organization';
  const breadcrumbs = (
    <nav aria-label="Breadcrumb">
      <Link to="/organizations">Organizations</Link>
      <span aria-hidden="true"> / </span>
      <Link
        to={recordPath({
          kind: 'organization',
          organizationId: organizationId,
        })}
      >
        {organizationName}
      </Link>
      <span aria-hidden="true"> / </span>
      <Link
        to={
          peopleSearch
            ? `/people?${peopleSearch}`
            : organizationPeopleHref(organizationId)
        }
      >
        People
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">{data ? personName(data) : 'Person'}</span>
    </nav>
  );

  const access = learnerWorkspaceAccess(organizationId, session);
  const available = data
    ? personRecordTabs(data, { support: access.support, details })
    : [];
  const requested = search.get('section');
  const selectedTab =
    requested && available.some((tab) => tab === requested)
      ? requested
      : 'overview';
  const enrollment = search.get('enrollment');
  const tabs: ContentTab[] = data
    ? available.map((id) => ({
        id,
        label: tabLabels[id],
        content:
          id === 'access' ? (
            <PersonAccessTab
              record={data}
              details={details}
              scopeNames={scopeNames}
              refresh={refresh}
            />
          ) : id === 'teaching' ? (
            <PersonTeachingTab
              record={data}
              details={details}
              refresh={refresh}
            />
          ) : id === 'learning' && enrollment ? (
            <PersonProgramEnrollment
              record={data}
              enrollmentId={enrollment}
              refresh={refresh}
            />
          ) : id === 'learning' ? (
            <PersonLearningTab
              record={data}
              details={details}
              detailsLoading={detailsQuery.loading}
              detailsFailed={Boolean(detailsQuery.error)}
              retryDetails={() =>
                void detailsQuery.refetch().catch(() => undefined)
              }
              refresh={refresh}
            />
          ) : id === 'support' ? (
            <PersonSupportTab record={data} organizationId={organizationId} />
          ) : id === 'documents' ? (
            selectedTab === 'documents' ? (
              <DocumentList personId={personId} />
            ) : null
          ) : id === 'schedule' ? (
            <PersonScheduleTab record={data} details={details} />
          ) : id === 'relationships' ? (
            <PersonRelationshipsTab
              record={data}
              details={details}
              refresh={refresh}
            />
          ) : (
            <PersonActivityTab record={data} details={details} />
          ),
      }))
    : [];

  const state = data
    ? {
        kind: 'ready' as const,
        profile: {
          name: personName(data),
          subtitle: personRoleSummary(data),
          status: personStatus(data),
          ...(data.email
            ? { headerMetadata: [{ label: 'Email', value: data.email }] }
            : {}),
          summary: [
            {
              id: 'roles',
              label: 'Current roles',
              value: String(
                data.roles.filter(
                  (role) => role.state === 'active' || role.state === 'pending',
                ).length,
              ),
            },
            {
              id: 'teaching',
              label: 'Current classes taught',
              value: String(currentClassCount(data.classStaff)),
            },
            {
              id: 'learning',
              label: 'Current classes enrolled',
              value: String(currentLearnerClassCount(data.classEnrollments)),
            },
            {
              id: 'relationships',
              label: 'Guardian relationships',
              value: String(
                [...data.guardians, ...data.dependents].filter(
                  (item) => item.state === 'active',
                ).length,
              ),
            },
          ],
          facts: [
            {
              id: 'member-since',
              label: 'Person record created',
              value: formatDate(data.createdAt),
            },
            ...(data.preferredName
              ? [
                  {
                    id: 'legal-name',
                    label: 'Legal name',
                    value: `${data.givenName} ${data.familyName}`,
                  },
                ]
              : []),
            ...(details && details.adult !== null
              ? [
                  {
                    id: 'age-designation',
                    label: 'Age designation',
                    value: details.adult
                      ? 'Adult (18 or older)'
                      : 'Minor (under 18)',
                  },
                ]
              : []),
            ...(data.account
              ? [
                  {
                    id: 'account',
                    label: 'Account',
                    value:
                      data.account.status === 'pending'
                        ? 'Invited, not yet signed in'
                        : data.account.status === 'disabled'
                          ? 'Access disabled'
                          : 'Active',
                  },
                ]
              : []),
          ],
          connections: [
            ...data.guardians
              .filter((item) => item.state === 'active')
              .map((item) => ({
                id: item.authorityId,
                name: `${item.givenName} ${item.familyName}`,
                detail: 'Guardian',
              })),
            ...data.dependents
              .filter((item) => item.state === 'active')
              .map((item) => ({
                id: item.authorityId,
                name: `${item.givenName} ${item.familyName}`,
                detail: 'Dependent',
              })),
          ],
        },
      }
    : record.loading
      ? { kind: 'loading' as const }
      : restricted(record.error)
        ? {
            kind: 'restricted' as const,
            message:
              'This person is not in this organization, or you do not have access to their record.',
          }
        : {
            kind: 'error' as const,
            message: requestErrorMessage(
              record.error,
              'The person record could not be loaded.',
            ),
          };

  return (
    <PersonProfilePage
      state={state}
      tabs={tabs}
      selectedTab={selectedTab}
      onTabChange={(id) => {
        const next = new URLSearchParams(search);
        next.delete('enrollment');
        if (id === 'overview') next.delete('section');
        else next.set('section', id);
        setSearch(next, { replace: true });
      }}
      breadcrumbs={breadcrumbs}
      actions={
        <>
          <FavoriteButton record={shortcut} />
          {messageHref ? (
            <Button onClick={() => void navigate(messageHref)}>Message</Button>
          ) : null}
        </>
      }
      onRetry={() => void record.refetch()}
    />
  );
}
