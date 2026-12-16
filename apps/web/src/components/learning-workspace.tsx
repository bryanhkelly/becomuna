import { Button, Notice, PageFrame, PageHeader } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { learningDecision } from '../lib/learning-destination.js';

export function LearningWorkspace({ children }: { children: ReactNode }) {
  const [query] = useSearchParams();
  const {
    session,
    context,
    operations,
    selectOrganization,
    selectOperation,
    contextPending,
    error,
  } = useScopedSdk();
  if (!session) return null;
  const decision = learningDecision(
    query,
    context,
    session.organizations,
    operations,
  );
  if (decision.kind === 'ready') return children;
  const unavailable = decision.kind === 'unavailable';
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <PageHeader
        title={unavailable ? 'Workspace unavailable' : 'Switch workspace?'}
        subtitle={
          unavailable
            ? 'This link is unavailable in your current account. Check your access or choose another class.'
            : `Continue in ${decision.name} to view this learning opportunity. Switching does not register you.`
        }
      />
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      <div className="card-actions">
        {decision.kind !== 'unavailable' ? (
          <Button
            disabled={contextPending}
            onClick={() => {
              if (decision.kind === 'organization') {
                void selectOrganization(decision.id).catch(() => {
                  /* The session reports the failure above. */
                });
              } else selectOperation(decision.id);
            }}
          >
            Continue in {decision.name}
          </Button>
        ) : null}
        <Button asChild variant="secondary">
          <Link to="/discover">Browse current workspace</Link>
        </Button>
      </div>
    </PageFrame>
  );
}
