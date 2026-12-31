import { useProgramArrival } from '../lib/use-program-arrival.js';
import { useAddressName } from '../lib/use-address-name.js';
import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  ClassRegistrationPage,
  DiscoveryDetailPage as DiscoveryDetailView,
  type DiscoveryDetailPurchase,
} from '@becomuna/brentwood/pages';
import { useParams, useSearchParams } from 'react-router-dom';
import { ProgramEntryNotice } from '../components/program-entry-notice.js';
import { AdmissionState } from '../components/admission-application-state.js';
import {
  programApplicationPage,
  programByInvitationPage,
  programName,
} from '../components/program-application.js';
import { PurchaseState } from '../components/purchase-state.js';
import { meetingLine } from '../lib/class-meetings.js';
import { codeLabel } from '../lib/format.js';
import { loadDeployment } from '../lib/learner-data.js';
import { useProgramAccess } from '../lib/program-access.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';

/** Purchase is read only once the deployment itself has loaded. */
const unloadedPurchase: DiscoveryDetailPurchase = {
  prices: { kind: 'ready' },
  items: [],
  beneficiaryOptions: [],
  beneficiary: '',
  onBeneficiaryChange: () => undefined,
  state: { kind: 'idle' },
  soldOut: false,
  policyLinks: [],
  purchasesHref: '/me/settings/purchases',
  onBuy: () => undefined,
};

export function DiscoveryDetailPage() {
  const { deploymentId = '' } = useParams();
  const [search] = useSearchParams();
  const { client, context, scopeKey, session } = useScopedSdk();
  const detail = useSdkQuery(
    `${scopeKey}:discovery:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );
  const view = {
    frameId: 'main-content',
    discoveryHref: '/discover',
    detail: queryView(detail, 'Loading this learning opportunity.'),
    onRetry: () => void detail.refetch(),
  };
  const data = detail.data;
  useAddressName(deploymentId, data?.name);
  useProgramArrival(data ? deploymentId : undefined);
  const personId = session?.actor.personId;
  const access = useProgramAccess(data ? deploymentId : undefined, personId);
  const policy = access.data?.policy;
  if (!data)
    return <DiscoveryDetailView {...view} purchase={unloadedPurchase} />;
  // Registering takes an invitation, so the page says how to get one.
  if (policy === 'invitation' && search.get('show') !== 'classes')
    return (
      <ClassRegistrationPage
        {...programByInvitationPage(
          data,
          context,
          <ProgramEntryNotice
            access={access.data}
            deploymentId={data.id}
            personId={personId ?? ''}
          />,
          access.data?.step === 'needs_invitation' ||
            access.data?.step === 'accept_invitation',
        )}
      />
    );
  // Without credit, applying has a page of its own; classes and prices stay here.
  if (
    data.takesApplications &&
    !data.creditEligible &&
    search.get('show') !== 'classes'
  )
    return (
      <AdmissionState
        deploymentId={data.id}
        submissionOpen={data.applicationsOpen}
        dates={data.applicationDates}
        opportunity={programName(data)}
      >
        {(admission) => (
          <ClassRegistrationPage
            {...programApplicationPage(data, admission, context, policy)}
          />
        )}
      </AdmissionState>
    );
  const opportunity = {
    state: data.state,
    authorization: data.authorizationState || 'Not required',
    creditEligible: data.creditEligible,
    classes: data.classes.map((item) => ({
      id: item.id,
      title: item.title,
      state: item.state === 'active' ? 'Open' : codeLabel(item.state),
      // The page has no place of its own for when and where a class meets.
      deliveryMode: meetingLine(item.deliveryMode, item.meetings),
      sessionCount: item.sessionCount,
      capacity: item.capacity,
      registrationHref: learningDestination(`/register/${item.id}`, context),
    })),
  };
  return (
    <PurchaseState deploymentId={data.id}>
      {(purchase) =>
        data.creditEligible && data.takesApplications ? (
          <AdmissionState
            deploymentId={data.id}
            submissionOpen={data.applicationsOpen}
            dates={data.applicationDates}
            opportunity={data.name || 'this opportunity'}
          >
            {(admission) => (
              <DiscoveryDetailView
                {...view}
                title={data.name || 'Site program'}
                opportunity={opportunity}
                purchase={purchase}
                admission={admission}
              />
            )}
          </AdmissionState>
        ) : (
          <DiscoveryDetailView
            {...view}
            title={data.name || 'Site program'}
            opportunity={opportunity}
            purchase={purchase}
          />
        )
      }
    </PurchaseState>
  );
}
