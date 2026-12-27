import { Button } from '@becomuna/brentwood';
import {
  EnrollmentOperationsPage as EnrollmentOperationsView,
  type EnrollmentCommandDrafts,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import {
  personPicker,
  recordPicker,
  requiredErrors,
} from '../components/form-pickers.js';
import { choicePicker } from '../components/record-choice.js';
import { EnrollmentQueues } from '../components/enrollment-queues.js';
import { useAdministrationForm } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useMyProgramEnrollments } from '../lib/enrollment-queries.js';
import { namedEnrollments } from '../lib/enrollment-rows.js';
import { useFamilyClasses } from '../lib/family-queries.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query';
import { useSession } from '../lib/session';
import { recordPath } from '../lib/record-routes.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';
type Drafts = EnrollmentCommandDrafts;

/** The optional offer and repeat references, sent only when chosen. */
function offerReferences(draft: {
  admissionOfferId: string;
  repeatAuthorizationId: string;
}) {
  return {
    ...(draft.admissionOfferId
      ? { admissionOfferId: draft.admissionOfferId }
      : {}),
    ...(draft.repeatAuthorizationId
      ? { repeatAuthorizationId: draft.repeatAuthorizationId }
      : {}),
  };
}

export function EnrollmentsPage() {
  const { scopeKey } = useSession();
  return <EnrollmentWorkspace key={scopeKey} scopeKey={scopeKey} />;
}

function EnrollmentWorkspace({ scopeKey }: { scopeKey: string }) {
  const { context, configured, client: api } = useApiContext();
  const organizationId = context.organizationId ?? '';
  // Arriving from a class, person or offering keeps that record selected.
  const [search] = useSearchParams();
  const selectedClassId = search.get('classId') ?? '';
  const selectedPersonId = search.get('personId') ?? '';
  const selectedDeploymentId = search.get('deploymentId') ?? '';
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const cursor = cursorHistory.at(-1);
  const query = useSdkQuery(
    `${scopeKey}:enrollments:${cursor ?? 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/enrollments', {
          params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  // The list carries ids; these two reads name the same people's records.
  const programs = useMyProgramEnrollments();
  const classes = useFamilyClasses();
  const naming = [programs, classes].some((read) => !read.data && read.loading);
  const refresh = () => {
    for (const read of [query, programs, classes])
      void read.refetch().catch(() => undefined);
  };
  const headers = apiHeaders(context);
  const refreshAfter = [query.refetch];

  const participation = {
    personId: selectedPersonId,
    classId: selectedClassId,
    creditMode: 'noncredit',
  };
  const offers = { admissionOfferId: '', repeatAuthorizationId: '' };

  const apply = useAdministrationForm<Drafts['apply']>({
    initial: { deploymentId: selectedDeploymentId, personId: selectedPersonId },
    validate: (draft) => requiredErrors(draft, ['deploymentId', 'personId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/applications', {
          headers,
          body: {
            deploymentId: draft.deploymentId,
            personId: draft.personId,
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const enroll = useAdministrationForm<Drafts['enroll']>({
    initial: { ...participation, ...offers },
    validate: (draft) =>
      requiredErrors(draft, ['personId', 'classId', 'creditMode']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/class-enrollments', {
          headers,
          body: {
            personId: draft.personId,
            classId: draft.classId,
            creditMode: draft.creditMode as CreditMode,
            ...offerReferences(draft),
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const holdSeat = useAdministrationForm<Drafts['holdSeat']>({
    initial: { ...participation, ...offers },
    validate: (draft) =>
      requiredErrors(draft, ['personId', 'classId', 'creditMode']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/seat-reservations', {
          headers,
          body: {
            personId: draft.personId,
            classId: draft.classId,
            creditMode: draft.creditMode as CreditMode,
            ...offerReferences(draft),
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const joinWaitlist = useAdministrationForm<Drafts['joinWaitlist']>({
    initial: participation,
    validate: (draft) =>
      requiredErrors(draft, ['personId', 'classId', 'creditMode']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/waitlist-entries', {
          headers,
          body: {
            personId: draft.personId,
            classId: draft.classId,
            creditMode: draft.creditMode as CreditMode,
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const claimSeat = useAdministrationForm<Drafts['claimSeat']>({
    initial: {
      reservationId: '',
      personId: '',
      creditMode: 'noncredit',
      ...offers,
    },
    validate: (draft) => requiredErrors(draft, ['reservationId', 'creditMode']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          params: { path: { reservationId: draft.reservationId } },
          headers,
          body: {
            personId: draft.personId,
            creditMode: draft.creditMode as CreditMode,
            ...offerReferences(draft),
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const releaseSeat = useAdministrationForm<Drafts['releaseSeat']>({
    initial: { reservationId: '' },
    validate: (draft) => requiredErrors(draft, ['reservationId']),
    submit: async (draft) =>
      unwrap(
        await api.POST('/api/v1/seat-reservations/{reservationId}/release', {
          params: { path: { reservationId: draft.reservationId } },
          headers,
        }),
      ),
    refresh: refreshAfter,
  });
  const authorizeRepeat = useAdministrationForm<Drafts['authorizeRepeat']>({
    initial: { priorClassEnrollmentId: '' },
    validate: (draft) => requiredErrors(draft, ['priorClassEnrollmentId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/class-repeat-authorizations', {
          headers,
          body: {
            priorClassEnrollmentId: draft.priorClassEnrollmentId,
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const openCohort = useAdministrationForm<Drafts['openCohort']>({
    initial: {
      deploymentId: selectedDeploymentId,
      code: '',
      title: '',
      capacity: '',
    },
    validate: (draft) =>
      requiredErrors(draft, ['deploymentId', 'code', 'title']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/cohorts', {
          headers,
          body: {
            deploymentId: draft.deploymentId,
            code: draft.code,
            title: draft.title,
            capacity: Number(draft.capacity) || null,
            idempotencyKey,
          },
        }),
      ),
    refresh: refreshAfter,
  });
  const joinCohort = useAdministrationForm<Drafts['joinCohort']>({
    initial: { cohortId: '', enrollmentId: '' },
    validate: (draft) => requiredErrors(draft, ['cohortId', 'enrollmentId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/cohorts/{cohortId}/members', {
          params: { path: { cohortId: draft.cohortId } },
          headers,
          body: { enrollmentId: draft.enrollmentId, idempotencyKey },
        }),
      ),
    refresh: refreshAfter,
  });
  const associateCohortClass = useAdministrationForm<
    Drafts['associateCohortClass']
  >({
    initial: { cohortId: '', classId: selectedClassId },
    validate: (draft) => requiredErrors(draft, ['cohortId', 'classId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/cohorts/{cohortId}/classes', {
          params: { path: { cohortId: draft.cohortId } },
          headers,
          body: { classId: draft.classId, idempotencyKey },
        }),
      ),
    refresh: refreshAfter,
  });

  const required = { required: true };
  const nextCursor = query.data?.nextCursor;
  return (
    <EnrollmentOperationsView
      frameId="main-content"
      title="Admissions and capacity"
      context="Applications, held seats, waitlists and enrollments for your classes."
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      }
      connected={configured}
      placements={{
        description:
          'Classes you and the learners you support are enrolled in.',
        state: naming
          ? { kind: 'loading', message: 'Loading class enrollments...' }
          : queryView(query, 'Loading class enrollments...'),
        items: namedEnrollments(
          query.data?.items ?? [],
          programs.data?.items ?? [],
          classes.data?.items ?? [],
        ).map((row) => ({
          id: row.id,
          learner: row.learner,
          classPlacement: {
            label: row.className,
            href: recordPath({ kind: 'class', classId: row.classId }),
          },
          state: row.state,
          mode: row.mode,
          deployment: {
            label: row.programName,
            href: deploymentRecordLink(row.deploymentId).href,
          },
        })),
        onRetry: refresh,
        page: cursorHistory.length + 1,
        ...(!query.loading && cursorHistory.length
          ? {
              onPreviousPage: () =>
                setCursorHistory((history) => history.slice(0, -1)),
            }
          : {}),
        ...(!query.loading && nextCursor
          ? {
              onNextPage: () =>
                setCursorHistory((history) => [...history, nextCursor]),
            }
          : {}),
      }}
      admissions={<EnrollmentQueues />}
      forms={{
        apply: {
          ...apply,
          controls: {
            deploymentId: recordPicker(
              apply,
              'deploymentId',
              organizationId,
              'deployment',
              required,
            ),
            personId: personPicker(apply, 'personId', organizationId, required),
          },
        },
        enroll: {
          ...enroll,
          controls: {
            admissionOfferId: choicePicker(
              enroll,
              'admissionOfferId',
              organizationId,
              'admission_offer',
              { relatedId: enroll.draft.personId, waitsFor: 'the learner' },
            ),
            repeatAuthorizationId: choicePicker(
              enroll,
              'repeatAuthorizationId',
              organizationId,
              'repeat_authorization',
              { relatedId: enroll.draft.personId, waitsFor: 'the learner' },
            ),
            personId: personPicker(
              enroll,
              'personId',
              organizationId,
              required,
            ),
            classId: recordPicker(
              enroll,
              'classId',
              organizationId,
              'class',
              required,
            ),
          },
        },
        holdSeat: {
          ...holdSeat,
          controls: {
            admissionOfferId: choicePicker(
              holdSeat,
              'admissionOfferId',
              organizationId,
              'admission_offer',
              { relatedId: holdSeat.draft.personId, waitsFor: 'the learner' },
            ),
            repeatAuthorizationId: choicePicker(
              holdSeat,
              'repeatAuthorizationId',
              organizationId,
              'repeat_authorization',
              { relatedId: holdSeat.draft.personId, waitsFor: 'the learner' },
            ),
            personId: personPicker(
              holdSeat,
              'personId',
              organizationId,
              required,
            ),
            classId: recordPicker(
              holdSeat,
              'classId',
              organizationId,
              'class',
              required,
            ),
          },
        },
        joinWaitlist: {
          ...joinWaitlist,
          controls: {
            personId: personPicker(
              joinWaitlist,
              'personId',
              organizationId,
              required,
            ),
            classId: recordPicker(
              joinWaitlist,
              'classId',
              organizationId,
              'class',
              required,
            ),
          },
        },
        claimSeat: {
          ...claimSeat,
          controls: {
            reservationId: choicePicker(
              claimSeat,
              'reservationId',
              organizationId,
              'seat_hold',
              {
                required: true,
                // A held seat already names its learner; offers belong to them.
                fill: (seat) => ({
                  personId: seat.relatedId ?? '',
                  ...offers,
                }),
              },
            ),
            admissionOfferId: choicePicker(
              claimSeat,
              'admissionOfferId',
              organizationId,
              'admission_offer',
              {
                relatedId: claimSeat.draft.personId,
                waitsFor: 'the held seat',
              },
            ),
            repeatAuthorizationId: choicePicker(
              claimSeat,
              'repeatAuthorizationId',
              organizationId,
              'repeat_authorization',
              {
                relatedId: claimSeat.draft.personId,
                waitsFor: 'the held seat',
              },
            ),
          },
        },
        releaseSeat: {
          ...releaseSeat,
          controls: {
            reservationId: choicePicker(
              releaseSeat,
              'reservationId',
              organizationId,
              'seat_hold',
              { required: true },
            ),
          },
        },
        authorizeRepeat: {
          ...authorizeRepeat,
          controls: {
            priorClassEnrollmentId: choicePicker(
              authorizeRepeat,
              'priorClassEnrollmentId',
              organizationId,
              'prior_class_enrollment',
              { required: true },
            ),
          },
        },
        openCohort: {
          ...openCohort,
          controls: {
            deploymentId: recordPicker(
              openCohort,
              'deploymentId',
              organizationId,
              'deployment',
              required,
            ),
          },
        },
        joinCohort: {
          ...joinCohort,
          controls: {
            cohortId: choicePicker(
              joinCohort,
              'cohortId',
              organizationId,
              'cohort',
              { required: true },
            ),
            enrollmentId: choicePicker(
              joinCohort,
              'enrollmentId',
              organizationId,
              'program_enrollment',
              { required: true },
            ),
          },
        },
        associateCohortClass: {
          ...associateCohortClass,
          controls: {
            cohortId: choicePicker(
              associateCohortClass,
              'cohortId',
              organizationId,
              'cohort',
              { required: true },
            ),
            classId: recordPicker(
              associateCohortClass,
              'classId',
              organizationId,
              'class',
              required,
            ),
          },
        },
      }}
    />
  );
}
