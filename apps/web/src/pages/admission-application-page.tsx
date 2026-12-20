import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { AdmissionApplicantWorkspace } from '../components/admission-applicant-workspace.js';
import { loadDeployment } from '../lib/learner-data.js';
import { queryView } from '../lib/page-state.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * The applicant's admission workspace for one learning opportunity: start a
 * draft or submit, answer the school's requests, withdraw, and respond to an
 * offer and its conditions. Opened from the opportunity and the home
 * dashboard; guardians act for dependents with enrollment authority.
 */
export function AdmissionApplicationPage() {
  const { deploymentId = '' } = useParams();
  const {
    client,
    context,
    scopeKey,
    session,
    contexts,
    selectContext,
    contextPending,
  } = useScopedSdk();
  const detail = useSdkQuery(
    `${scopeKey}:discovery:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );
  const opportunity = detail.data?.name || 'Learning opportunity';
  const offeringHref = recordPath({ kind: 'offering', deploymentId });
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  return (
    <PageFrame id="main-content" width="standard">
      <PageHeader
        title="Application and offer"
        subtitle={opportunity}
        breadcrumbs={
          <>
            <Link to="/discover">Discover</Link>
            <span aria-hidden="true"> / </span>
            <Link to={offeringHref}>{opportunity}</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">Application and offer</span>
          </>
        }
        actions={
          <Button asChild variant="secondary">
            <Link to={offeringHref}>View opportunity and Classes</Link>
          </Button>
        }
      />
      <QueryState
        state={queryView(detail, 'Loading this learning opportunity.')}
        onRetry={() => void detail.refetch()}
      >
        {!isPersonalContext(session) ? (
          <Panel title="Admission">
            <Notice tone="info">
              Switch to your own authenticated context to view applications for
              yourself or an authorized dependent.
            </Notice>
            <Button
              type="button"
              loading={contextPending}
              disabled={!selfGrant || contextPending}
              onClick={() => {
                if (selfGrant) void selectContext(selfGrant.grantId);
              }}
            >
              Switch to my own context
            </Button>
          </Panel>
        ) : (
          <AdmissionApplicantWorkspace
            key={`${scopeKey}:${deploymentId}`}
            deploymentId={deploymentId}
            opportunity={opportunity}
            submissionOpen={detail.data?.state === 'active'}
            offeringHref={offeringHref}
          />
        )}
      </QueryState>
    </PageFrame>
  );
}
