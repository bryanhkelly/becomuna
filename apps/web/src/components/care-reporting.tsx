import { Panel, Stack } from '@becomuna/brentwood';
import type { ComponentProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import { canManageSupport } from '../lib/student-support.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { SafeguardingReceiptCheck } from './safeguarding-receipt-check.js';
import {
  PersonalSafeguardingReports,
  SafeguardingReportForm,
} from './safeguarding-report-form.js';
import { LearnerSafetyAlerts, useSafetyAlertPlaces } from './safety-alerts.js';
import { SupportReferralForm } from './student-support/support-referral-form.js';

type Target = ComponentProps<typeof SafeguardingReportForm>['target'];

/**
 * What staff can raise for a participant: an urgent safety concern, a
 * referral to student support and a check on a report they made. A teacher
 * refers a learner in their class; a support coordinator refers any learner.
 */
export function StaffCareReporting({ target }: { target: Target }) {
  const { session } = useScopedSdk();
  const coordinator = canManageSupport(session?.workspace.capabilities ?? []);
  const classId = target.contextKind === 'class' ? target.contextId : null;
  return (
    <Stack>
      <SafeguardingReportForm target={target} />
      {classId || coordinator ? (
        <Panel
          title="Refer for support"
          description="For learning or wellbeing needs that are not an urgent safety concern. A support coordinator triages the referral."
        >
          <SupportReferralForm
            operationId={target.operationId}
            organizationId={session?.workspace.organizationId ?? ''}
            learner={{ personId: target.personId, name: target.label }}
            classId={classId}
            coordinator={coordinator}
          />
        </Panel>
      ) : null}
      <SafeguardingReceiptCheck />
    </Stack>
  );
}

/** A learner's or guardian's own safety reporting, with the receipt check. */
export function PersonalCareReporting({ family }: { family: boolean }) {
  return family ? <PersonalReports family /> : <LearnerCareReporting />;
}

/** Safety alerts replace the report form where the organization has them on. */
function LearnerCareReporting() {
  const [params] = useSearchParams();
  const places = useSafetyAlertPlaces();
  const alert = params.get('alert') ?? undefined;
  if (places.loading && !places.data) return null;
  return (
    <Stack>
      <LearnerSafetyAlerts
        key={alert ?? ''}
        places={places.data ?? []}
        {...(alert ? { initial: alert } : {})}
      />
      {places.data?.length ? null : <PersonalReports family={false} />}
    </Stack>
  );
}

function PersonalReports({ family }: { family: boolean }) {
  return (
    <Stack>
      <PersonalSafeguardingReports family={family} />
      <SafeguardingReceiptCheck plain={!family} />
    </Stack>
  );
}
