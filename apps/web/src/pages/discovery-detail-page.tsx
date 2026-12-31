import {
  DiscoveryDetailPage as DiscoveryDetailView,
  type DiscoveryDetailAdmission,
  type DiscoveryDetailPurchase,
} from '@becomuna/brentwood/pages';
import { useParams, useSearchParams } from 'react-router-dom';
import { AdmissionState } from '../components/admission-application-state.js';
import { PurchaseState } from '../components/purchase-state.js';
import { loadDeployment } from '../lib/learner-data.js';
import { learningDestination } from '../lib/learning-destination.js';
import { queryView } from '../lib/page-state.js';
import { useProgramAccess } from '../lib/program-access.js';
import {
  classWaitNote,
  programClass,
  programFacts,
  programPolicy,
  registrationSummary,
} from '../lib/program-entry.js';
import { useProgramPage } from '../lib/program-page.js';
import { useSdkQuery } from '../lib/query.js';
import { useAddressName } from '../lib/use-address-name.js';
import { useProgramArrival } from '../lib/use-program-arrival.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * One program a person may join: what it is, when and where it meets, how
 * people get in, and its classes. Applications are taken here only where the
 * program takes them.
 */
export function DiscoveryDetailPage() {
  const { deploymentId = '' } = useParams();
  const [search] = useSearchParams();
  const { client, context, scopeKey, session } = useScopedSdk();
  const detail = useSdkQuery(
    `${scopeKey}:discovery:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );
  const data = detail.data;
  useAddressName(deploymentId, data?.name);
  useProgramArrival(data ? deploymentId : undefined);
  const opened = data ? deploymentId : undefined;
  // A guardian who chose their child here sees what the child does next.
  const applicantId = search.get('personId') || session?.actor.personId;
  const access = useProgramAccess(opened, applicantId);
  const page = useProgramPage(opened);
  const view = {
    frameId: 'main-content',
    discoveryHref: '/discover',
    detail: queryView(
      // How to join is part of the page, so both are read before it shows.
      data && access.loading && access.data === undefined ? access : detail,
      'Loading this learning opportunity.',
    ),
    onRetry: () => void detail.refetch(),
  };
  if (!data) return <DiscoveryDetailView {...view} />;

  const note = classWaitNote(access.data);
  const child =
    applicantId && applicantId !== session?.actor.personId
      ? applicantId
      : undefined;
  const registerHref = (classId: string) => {
    const href = learningDestination(`/register/${classId}`, context);
    return child
      ? `${href}${href.includes('?') ? '&' : '?'}personId=${encodeURIComponent(child)}`
      : href;
  };
  const show = (
    purchase: DiscoveryDetailPurchase,
    admission?: DiscoveryDetailAdmission,
  ) => {
    const [only] = purchase.items;
    const nothingSold =
      purchase.items.length === 0 &&
      (purchase.prices.kind === 'ready' || purchase.prices.kind === 'loading');
    return (
      <DiscoveryDetailView
        {...view}
        title={data.name || 'Site program'}
        opportunity={{
          state: data.state,
          authorization: data.authorizationState || 'Not required',
          creditEligible: data.creditEligible,
          ...(page.data?.summary ? { description: page.data.summary } : {}),
          facts: programFacts(
            data,
            page.data,
            only && purchase.items.length === 1 ? only.priceLabel : undefined,
          ),
          registration: registrationSummary(data, access.data),
          applicationsOpen: data.applicationsOpen,
          classes: data.classes.map((item) =>
            programClass(
              item,
              note ? { note } : { href: registerHref(item.id) },
            ),
          ),
        }}
        {...(nothingSold ? {} : { purchase })}
        {...(admission ? { admission } : {})}
      />
    );
  };
  const policy = programPolicy(data, access.data);
  return (
    <PurchaseState deploymentId={data.id}>
      {(purchase) =>
        policy === 'admission' || policy === 'approval' ? (
          <AdmissionState
            deploymentId={data.id}
            submissionOpen={data.applicationsOpen}
            dates={data.applicationDates}
            opportunity={data.name || 'this program'}
          >
            {(admission) => show(purchase, admission)}
          </AdmissionState>
        ) : (
          show(purchase)
        )
      }
    </PurchaseState>
  );
}
