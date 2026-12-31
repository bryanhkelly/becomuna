import {
  CredentialArtwork,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
  PageSection,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { ShareLinkActions } from '../components/share-actions.js';
import { publicApi, unwrap } from '../lib/api.js';
import { awardDate, credentialUrl } from '../lib/credential-sharing.js';
import { credentialKind } from '../lib/learner-record-presentation.js';
import { useSdkQuery } from '../lib/query.js';

type Award =
  paths['/api/v1/public/credentials/{code}']['get']['responses'][200]['content']['application/json'];

const kinds = {
  digital_badge: 'Digital badge',
  participation_certificate: 'Certificate of participation',
  completion_certificate: 'Certificate of completion',
};

function standing(award: Award) {
  switch (award.status) {
    case 'current':
      return {
        tone: 'success',
        text: `Valid. ${award.issuerName} issued this and it is still in force.`,
      } as const;
    case 'expired':
      return {
        tone: 'attention',
        text: `Expired. It was valid until ${awardDate(award.expiresAt, award.timeZone)}.`,
      } as const;
    case 'superseded':
      return {
        tone: 'attention',
        text: 'Replaced. The issuer has since issued a newer version of this award.',
      } as const;
    default:
      return {
        tone: 'danger',
        text: 'Not valid. The issuer has withdrawn this award.',
      } as const;
  }
}

function facts(award: Award) {
  const signatory = [award.signatoryName, award.signatoryTitle]
    .filter(Boolean)
    .join(', ');
  return [
    ...(award.recipientName
      ? [{ label: 'Awarded to', value: award.recipientName }]
      : []),
    { label: 'Issued by', value: award.issuerName },
    ...(award.deliveredBy
      ? [{ label: 'Delivered by', value: award.deliveredBy }]
      : []),
    { label: 'Issued', value: awardDate(award.issuedAt, award.timeZone) },
    {
      label: 'Valid until',
      value: award.expiresAt
        ? awardDate(award.expiresAt, award.timeZone)
        : 'No end date',
    },
    ...(signatory ? [{ label: 'Signed by', value: signatory }] : []),
  ];
}

/** Keeps a page that may name someone out of search results. */
function useUnlisted() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

/** What one certificate or badge is and whether it still counts, for anyone
 * who holds its link. */
export function PublicCredentialPage() {
  const { code = '' } = useParams();
  useUnlisted();
  const query = useSdkQuery(`public-credential:${code}`, async (signal) => {
    const result = await publicApi().GET('/api/v1/public/credentials/{code}', {
      params: { path: { code } },
      signal,
      cache: 'no-store',
    });
    return { award: result.response.status === 404 ? null : unwrap(result) };
  });
  const award = query.data?.award;
  const state = award && standing(award);
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <QueryState
        loading={query.loading ? 'Checking this award.' : undefined}
        error={query.error ? 'This award could not be checked.' : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={Boolean(query.data) && !award}
        empty={
          <EmptyState
            title="No certificate or badge has this code"
            description="Check that the link or code was copied in full. If it was, the award was not issued here."
            kind="records"
          />
        }
      >
        {award && state ? (
          <>
            <PageHeader
              title={award.title}
              subtitle={kinds[credentialKind(award)]}
            />
            <Stack gap="relaxed">
              <Notice tone={state.tone}>{state.text}</Notice>
              <Panel title="Award details">
                <Stack>
                  <CredentialArtwork
                    kind={
                      award.kind === 'digital_badge'
                        ? 'digital_badge'
                        : 'completion_certificate'
                    }
                    size="record"
                  />
                  <RecordFacts items={facts(award)} />
                  {award.recipientName ? null : (
                    <Typography as="p" tone="muted">
                      This page does not name the person. They, or their
                      guardian, choose whether it does.
                    </Typography>
                  )}
                </Stack>
              </Panel>
              {award.summary ? (
                <PageSection title="What it shows">
                  <Typography as="p">{award.summary}</Typography>
                </PageSection>
              ) : null}
              {award.skills.length ? (
                <PageSection title="Skills">
                  <Typography as="p">{award.skills.join(', ')}</Typography>
                </PageSection>
              ) : null}
              {award.criteria ? (
                <PageSection title="How it is earned">
                  <Typography as="p">{award.criteria}</Typography>
                </PageSection>
              ) : null}
              <ShareLinkActions url={credentialUrl(code)} title={award.title} />
            </Stack>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
