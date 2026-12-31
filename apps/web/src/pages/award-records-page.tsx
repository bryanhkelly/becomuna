import {
  CredentialWalletPage as CredentialWalletView,
  LearnerReportCardsPage as ReportCardsView,
} from '@becomuna/brentwood/pages';
import { Button } from '@becomuna/brentwood';
import { useCredentialDownload } from '../lib/credential-download.js';
import {
  awardDate,
  credentialSharing,
  useCredentialNameChoice,
} from '../lib/credential-sharing.js';
import {
  credentialKind,
  reportCardPeriods,
} from '../lib/learner-record-presentation.js';
import {
  useLearnerCredentials,
  useReportCardGrades,
  type LearnerCredential,
} from '../lib/learner-record-queries.js';
import { queryView } from '../lib/page-state.js';
import { recordPath } from '../lib/record-routes.js';
import { useSession } from '../lib/session.js';
import { useUrlText } from '../lib/url-state.js';

function ReportCardResults({
  operationId,
  learnerId,
  learnerName,
}: {
  operationId: string;
  learnerId: string;
  learnerName: string | undefined;
}) {
  const records = useReportCardGrades(operationId, learnerId);
  const items = (records.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  return (
    <ReportCardsView
      frameId="main-content"
      {...(learnerName ? { learnerName } : {})}
      workspaceHref="/learning"
      contextSelected
      grades={queryView(
        records,
        'Loading finalized report card grades.',
        'The collection could not be loaded.',
      )}
      periods={reportCardPeriods(items)}
      onRetry={() => void records.refetch().catch(() => undefined)}
      incomplete={records.data?.complete === false}
    />
  );
}

export function ReportCardsPage() {
  const { session, operationId, scopeKey } = useSession();
  const learnerId = session?.context.representedPersonId;
  const learnerName = session
    ? `${session.context.givenName} ${session.context.familyName}`
    : undefined;
  if (!operationId || !learnerId)
    return (
      <ReportCardsView
        frameId="main-content"
        {...(learnerName ? { learnerName } : {})}
        workspaceHref="/learning"
        contextSelected={false}
        grades={{ kind: 'ready' }}
        periods={[]}
      />
    );
  return (
    <ReportCardResults
      key={scopeKey}
      operationId={operationId}
      learnerId={learnerId}
      learnerName={learnerName}
    />
  );
}

function walletSharing(item: LearnerCredential) {
  const sharing = credentialSharing(item);
  return sharing ? { sharing } : {};
}

function CredentialResults() {
  const records = useLearnerCredentials();
  const all = (records.data?.items ?? []).filter((item) => item.kind !== null);
  // A link can name one; without it, or when it is not here, all are shown.
  const [named, setNamed] = useUrlText('credential');
  const only = all.filter((item) => item.id === named);
  const items = only.length ? only : all;
  const { download, downloadingId, downloadError } = useCredentialDownload(
    records.refetch,
  );
  const { choice, choose } = useCredentialNameChoice(records.refetch);
  return (
    <CredentialWalletView
      frameId="main-content"
      workspaceHref="/learning"
      contextSelected
      {...(items.length < all.length
        ? {
            actions: (
              <Button variant="secondary" onClick={() => setNamed('')}>
                All certificates and badges
              </Button>
            ),
          }
        : {})}
      credentials={queryView(
        records,
        'Loading your certificates and badges.',
        'The collection could not be loaded.',
      )}
      items={items.map((item) => ({
        id: item.id,
        title: item.title ?? 'Credential record',
        kind: credentialKind(item),
        statusLabel: item.status.replaceAll('_', ' '),
        current: item.status === 'current',
        issuerName: item.deliveredBy
          ? `${item.issuerName ?? 'Issuer name unavailable'}, delivered by ${item.deliveredBy}`
          : (item.issuerName ?? 'Issuer name unavailable'),
        classTitle: item.classId
          ? (item.classTitle ?? 'Class')
          : (item.classTitle ?? 'Learning experience unavailable'),
        ...(item.classId
          ? {
              classHref: recordPath({
                kind: 'class',
                classId: item.classId,
                view: { as: 'learner' },
              }),
            }
          : {}),
        ...(item.verifiedMinutes
          ? { verifiedMinutes: item.verifiedMinutes }
          : {}),
        issued: awardDate(item.issuedAt, item.timeZone),
        ...(item.expiresAt
          ? { expires: awardDate(item.expiresAt, item.timeZone) }
          : {}),
        ...(item.revokedAt
          ? { revoked: awardDate(item.revokedAt, item.timeZone) }
          : {}),
        replacement: Boolean(item.supersedesId),
        ...(item.summary ? { summary: item.summary } : {}),
        skills: item.skills,
        ...walletSharing(item),
      }))}
      onRetry={() => void records.refetch().catch(() => undefined)}
      incomplete={records.data?.complete === false}
      download={
        downloadError
          ? { kind: 'failed', detail: downloadError }
          : downloadingId
            ? { kind: 'pending' }
            : { kind: 'idle' }
      }
      {...(downloadingId ? { downloadingId } : {})}
      onDownload={(id) => {
        const item = items.find((candidate) => candidate.id === id);
        if (item) void download(item);
      }}
      onShowNameChange={(id, showsName) => void choose(id, showsName)}
      nameChoice={choice}
      {...('id' in choice ? { nameChoiceId: choice.id } : {})}
    />
  );
}

export function CredentialWalletPage() {
  const { session, scopeKey } = useSession();
  const self =
    session && session.actor.personId === session.context.representedPersonId;
  if (!self)
    return (
      <CredentialWalletView
        frameId="main-content"
        workspaceHref="/learning"
        contextSelected={false}
        credentials={{ kind: 'ready' }}
        items={[]}
        download={{ kind: 'idle' }}
        onDownload={() => undefined}
      />
    );
  return <CredentialResults key={scopeKey} />;
}
