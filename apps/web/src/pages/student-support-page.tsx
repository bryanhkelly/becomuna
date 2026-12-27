import { DirectoryPage, Field, Notice, Select } from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LearnerSupport } from '../components/student-support/learner-support.js';
import {
  SupportCaseload,
  caseloadViewLabels,
  caseloadViews,
} from '../components/student-support/support-caseload.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { usePersonNames } from '../lib/person-names.js';
import { recordPath } from '../lib/record-routes.js';
import { canManageSupport, canReadSupport } from '../lib/student-support.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * Student support in Restricted services: the coordinator's referral
 * caseload, and one learner's referrals, support plans and actions
 * (`?person=`, optionally opened at `&plan=`).
 */
export function StudentSupportPage() {
  const { session } = useScopedSdk();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [view, setView] = useUrlChoice('view', caseloadViews, 'active');
  const directory = useDirectoryOrganization();
  const names = usePersonNames(directory);
  const operationId = session?.workspace.operationId || '';
  const organizationId = session?.workspace.organizationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  const personId = decodeUuidPathParam(params.get('person') ?? '');
  const planId = decodeUuidPathParam(params.get('plan') ?? '');
  const learnerName = personId ? (names.get(personId) ?? 'Learner') : '';
  const breadcrumbs = (
    <nav aria-label="Breadcrumb">
      <Link to="/student-services">Restricted services</Link>
      {personId ? (
        <>
          <span aria-hidden="true"> / </span>
          <Link to="/student-services/support">Student support</Link>
        </>
      ) : null}
    </nav>
  );
  const unavailable = !operationId || !canReadSupport(capabilities);
  return (
    <DirectoryPage
      frameId="main-content"
      title={personId ? `Support for ${learnerName}` : 'Student support'}
      subtitle="Restricted services"
      breadcrumbs={breadcrumbs}
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search referrals"
      searchPlaceholder="Learner or reason"
      {...(personId && names.has(personId)
        ? {
            actions: (
              <Link
                to={recordPath({ kind: 'person', organizationId, personId })}
              >
                Person record
              </Link>
            ),
          }
        : {})}
      filters={
        personId || unavailable ? undefined : (
          <Field label="Show">
            <Select
              value={view}
              onChange={(event) => {
                const next = caseloadViews.find(
                  (item) => item === event.target.value,
                );
                if (next) setView(next);
              }}
            >
              {caseloadViews.map((item) => (
                <option key={item} value={item}>
                  {caseloadViewLabels[item]}
                </option>
              ))}
            </Select>
          </Field>
        )
      }
    >
      {unavailable ? (
        <Notice tone="info">
          Select an operation workspace where you have student support authority
          to work referrals and support plans.
        </Notice>
      ) : personId ? (
        <LearnerSupport
          key={personId}
          operationId={operationId}
          organizationId={organizationId}
          learner={{ personId, name: learnerName }}
          {...(planId ? { selectedPlanId: planId } : {})}
        />
      ) : canManageSupport(capabilities) ? (
        <SupportCaseload
          operationId={operationId}
          organizationId={organizationId}
          names={names}
          view={view}
          query={query}
        />
      ) : (
        <Notice tone="info">
          The referral caseload is for support coordinators. Open a learner from
          a restricted record lookup to read their support plans.
        </Notice>
      )}
    </DirectoryPage>
  );
}
