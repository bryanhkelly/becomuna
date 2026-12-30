import {
  Inline,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { formatDate, formatDateTime } from '../lib/format.js';
import {
  alertKinds,
  doseOutcomes,
  exemptions,
  immunizationStatus,
  medicationState,
  type Dose,
  type HealthAlert,
  type HealthRecord as Health,
  type Immunization,
  type Medication,
} from '../lib/student-care-records.js';

export interface HealthRecordActions {
  alert: (alert: HealthAlert) => ReactNode;
  immunization: (item: Immunization) => ReactNode;
  medication: (item: Medication) => ReactNode;
  dose: (dose: Dose, item: Medication) => ReactNode;
}

function shotDetail(item: Immunization): string {
  return [
    `${item.doseDates.length} of ${item.dosesNeeded} ${item.dosesNeeded === 1 ? 'dose' : 'doses'}`,
    item.doseDates.map((date) => formatDate(date)).join(', '),
    item.exemption
      ? `${exemptions[item.exemption]} exemption${item.exemptUntil ? ` until ${formatDate(item.exemptUntil)}` : ''}`
      : '',
    item.dueOn ? `Due ${formatDate(item.dueOn)}` : '',
  ]
    .filter(Boolean)
    .join('. ');
}

/**
 * Allergies, immunizations and medicine at one school. Families read it;
 * health staff also get the actions they pass in.
 */
export function HealthRecord({
  record,
  actions,
}: {
  record: Health;
  actions?: HealthRecordActions;
}) {
  const row = (node: ReactNode) => (node ? { actions: node } : {});
  return (
    <Stack>
      <RecordList
        label="Allergies and conditions"
        headingLevel="h3"
        presentation="plain"
        empty="None recorded."
      >
        {record.alerts.map((alert) => (
          <RecordRow
            key={alert.alertId}
            title={alert.name}
            context={alertKinds[alert.kind]}
            detail={[
              alert.instructions,
              actions
                ? alert.shownAtDesk
                  ? 'Shown to the front desk.'
                  : 'Health staff only.'
                : '',
            ]
              .filter(Boolean)
              .join(' ')}
            {...(alert.severe
              ? { status: <StatusBadge tone="danger">Severe</StatusBadge> }
              : {})}
            {...row(actions?.alert(alert))}
          />
        ))}
      </RecordList>
      <RecordList
        label="Immunizations"
        headingLevel="h3"
        presentation="plain"
        empty="This school has not listed any it requires."
      >
        {record.immunizations.map((item) => (
          <RecordRow
            key={item.requirementId}
            title={item.title}
            detail={shotDetail(item)}
            status={
              <StatusBadge tone={immunizationStatus[item.status].tone}>
                {immunizationStatus[item.status].label}
              </StatusBadge>
            }
            {...row(actions?.immunization(item))}
          />
        ))}
      </RecordList>
      <RecordList
        label="Medicine at school"
        headingLevel="h3"
        presentation="plain"
        empty="No permission to give medicine is recorded."
      >
        {record.medications.map((item) => (
          <RecordRow
            key={item.medicationId}
            title={`${item.medicine}, ${item.dose}`}
            context={`${formatDate(item.startsOn)} to ${formatDate(item.endsOn)}. Signed by ${item.signedByName}.`}
            detail={[
              item.minHoursBetween
                ? `At least ${item.minHoursBetween} ${item.minHoursBetween === 1 ? 'hour' : 'hours'} between doses.`
                : '',
              item.prescriber ? `Prescribed by ${item.prescriber}.` : '',
              item.instructions,
            ]
              .filter(Boolean)
              .join(' ')}
            status={
              <StatusBadge tone={medicationState[item.state].tone}>
                {medicationState[item.state].label}
              </StatusBadge>
            }
            {...row(actions?.medication(item))}
          />
        ))}
      </RecordList>
      {record.medications
        .filter((item) => item.doses.length)
        .map((item) => (
          <RecordList
            key={item.medicationId}
            label={`Doses of ${item.medicine}`}
            headingLevel="h3"
            presentation="plain"
          >
            {item.doses.map((dose) => (
              <RecordRow
                key={dose.doseId}
                title={`${doseOutcomes[dose.outcome]}, ${formatDateTime(dose.at, { timeZone: record.timezone })}`}
                context={dose.recordedByName}
                detail={dose.note ?? ''}
                {...row(
                  actions ? <Inline>{actions.dose(dose, item)}</Inline> : null,
                )}
              />
            ))}
          </RecordList>
        ))}
    </Stack>
  );
}
