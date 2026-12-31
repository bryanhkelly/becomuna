import { Notice } from '@becomuna/brentwood';
import { useRef } from 'react';
import { placedStaffRead, staffClashText } from '../lib/class-clashes.js';
import {
  classStaffingDraftKey,
  personTeachingPath,
  staffHandoffSelection,
} from '../lib/class-staffing.js';
import { apiHeaders, unwrap, unwrapOptional } from '../lib/api.js';
import { usePersonPageOrganization } from '../lib/person-names.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { OperationReceipt } from './operation-receipt.js';
import { personField } from './record-selectors.js';
import { timeZoneLabel } from '../lib/calendar-time.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

/** The Class Administration staffing slot owns one governed assignment command. */
export function ClassStaffAssignment({
  classId,
  handoffPersonId,
  refresh,
  timeZone,
}: {
  classId: string;
  handoffPersonId: string;
  refresh: () => Promise<void>;
  /** The clock of the place the class is in. */
  timeZone: string;
}) {
  const { client: api, context, session, scopeKey } = useScopedSdk();
  const seen = useRef('');
  const personPageOrganization = usePersonPageOrganization();
  const staffOrganizationId = session?.workspace.organizationId ?? '';
  // Do not seed a command from an unchecked query-string id or a bounded
  // directory search. The exact person read has its own scoped authorization.
  const staffRead = useSdkQuery(
    `${scopeKey}:class-staff-handoff:${staffOrganizationId}:${handoffPersonId}`,
    async (signal) =>
      staffOrganizationId && handoffPersonId
        ? unwrapOptional(
            await api.GET(
              '/api/v1/organizations/{organizationId}/people/{personId}',
              {
                signal,
                headers: {
                  ...apiHeaders(context),
                  'x-becomuna-organization': staffOrganizationId,
                },
                params: {
                  path: {
                    organizationId: staffOrganizationId,
                    personId: handoffPersonId,
                  },
                },
              },
            ),
          )
        : null,
  );
  const staffSelection = staffHandoffSelection(
    staffOrganizationId,
    handoffPersonId,
    staffRead.data,
  );
  const staffHandoffLoading = Boolean(
    staffOrganizationId &&
    handoffPersonId &&
    staffRead.loading &&
    !staffSelection,
  );

  if (staffHandoffLoading)
    return <Notice tone="info">Opening the selected staff member...</Notice>;
  return (
    <>
      {handoffPersonId && !staffSelection ? (
        <Notice tone="attention">
          The selected staff member could not be opened in this workspace.
          Choose a person by name.
        </Notice>
      ) : null}
      <OperationForm
        compact
        draftKey={classStaffingDraftKey(
          scopeKey,
          classId,
          handoffPersonId,
          staffSelection?.personId ?? '',
        )}
        fields={[
          personField(
            {
              name: 'personId',
              label: 'Staff member',
              required: true,
              initialValue: staffSelection?.personId ?? '',
            },
            staffOrganizationId,
            staffSelection ? { initialLabel: staffSelection.label } : {},
          ),
          {
            name: 'role',
            label: 'Class role',
            required: true,
            type: 'select',
            initialValue: 'teacher',
            options: [
              { value: 'teacher', label: 'Teacher' },
              { value: 'instructor', label: 'Instructor' },
              { value: 'facilitator', label: 'Facilitator' },
              { value: 'tutor', label: 'Tutor' },
              { value: 'assistant', label: 'Assistant' },
              { value: 'grader', label: 'Grader' },
            ],
          },
          {
            name: 'validFrom',
            label: 'Valid from',
            required: true,
            type: 'datetime-local',
            description: `In ${timeZoneLabel(timeZone)}.`,
          },
          {
            name: 'validTo',
            label: 'Valid until',
            type: 'datetime-local',
          },
        ]}
        submitLabel="Assign staff"
        successLabel="Staff assigned."
        onSubmit={async (values) => {
          const personId = formText(values['personId']);
          const validFrom = localDateTimeInstant(
            formText(values['validFrom']),
            timeZone,
          );
          const validTo = formText(values['validTo'])
            ? localDateTimeInstant(formText(values['validTo']), timeZone)
            : null;
          // Grading does not take a person's time during class.
          if (values['role'] !== 'grader') {
            const { items } = await placedStaffRead(async () =>
              unwrap(
                await api.GET('/api/v1/classes/{classId}/staff-clashes', {
                  headers: apiHeaders(context),
                  params: {
                    path: { classId },
                    query: {
                      personId,
                      from: validFrom,
                      ...(validTo ? { to: validTo } : {}),
                    },
                  },
                }),
              ),
            );
            const request = JSON.stringify([
              personId,
              validFrom,
              validTo,
              items,
            ]);
            if (items.length && seen.current !== request) {
              seen.current = request;
              throw new Error(
                `${staffClashText(items, timeZone)} Choose Assign staff again to go ahead anyway.`,
              );
            }
          }
          const receipt = unwrap(
            await api.POST('/api/v1/classes/{classId}/staff-assignments', {
              params: { path: { classId } },
              headers: apiHeaders(context),
              body: {
                personId,
                assignmentId: String(values['idempotencyKey']),
                role: String(values['role']) as
                  | 'teacher'
                  | 'instructor'
                  | 'facilitator'
                  | 'tutor'
                  | 'assistant'
                  | 'grader',
                validFrom,
                validTo,
              },
            }),
          );
          return { receipt, personId };
        }}
        renderResult={({ receipt }) => <OperationReceipt result={receipt} />}
        nextActions={({ personId }) => {
          const organizationId =
            staffSelection?.personId === personId
              ? staffOrganizationId
              : personPageOrganization(personId);
          return organizationId
            ? [
                {
                  href: personTeachingPath(organizationId, personId),
                  label: 'View staff member’s teaching record',
                },
              ]
            : [];
        }}
        refresh={[refresh]}
      />
    </>
  );
}
