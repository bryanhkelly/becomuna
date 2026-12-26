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
import { ProgramAgeExceptions } from '../components/program-age-exceptions.js';
import { RegistrarAdmissionQueue } from '../components/registrar-admission-queue.js';
import { useAdministrationForm } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query';
import { useSession } from '../lib/session';
import { recordPath } from '../lib/record-routes.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';
type Drafts = EnrollmentCommandDrafts;

/** The optional offer and repeat references, sent only when typed. */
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
  const refresh = () => void query.refetch();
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
      personId: selectedPersonId,
      creditMode: 'noncredit',
      ...offers,
    },
    validate: (draft) =>
      requiredErrors(draft, ['reservationId', 'personId', 'creditMode']),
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
  const withdraw = useAdministrationForm<Drafts['withdraw']>({
    initial: { classEnrollmentId: '' },
    validate: (draft) => requiredErrors(draft, ['classEnrollmentId']),
    submit: async (draft) =>
      unwrap(
        await api.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
          {
            params: { path: { classEnrollmentId: draft.classEnrollmentId } },
            headers,
          },
        ),
      ),
    refresh: refreshAfter,
  });
  const transfer = useAdministrationForm<Drafts['transfer']>({
    initial: { classEnrollmentId: '', targetClassId: '' },
    validate: (draft) =>
      requiredErrors(draft, ['classEnrollmentId', 'targetClassId']),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
          {
            params: { path: { classEnrollmentId: draft.classEnrollmentId } },
            headers,
            body: { targetClassId: draft.targetClassId, idempotencyKey },
          },
        ),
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
        state: queryView(query, 'Loading enrollment placements...'),
        items: (query.data?.items ?? []).map((row) => ({
          id: row.classEnrollmentId,
          enrollment: row.enrollmentId,
          classPlacement: {
            label: row.classEnrollmentId,
            href: recordPath({ kind: 'class', classId: row.classId }),
          },
          state: row.state,
          mode: row.creditMode,
          deployment: {
            label: row.deploymentId,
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
      admissions={
        <>
          <RegistrarAdmissionQueue review />
          <ProgramAgeExceptions />
        </>
      }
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
            personId: personPicker(
              claimSeat,
              'personId',
              organizationId,
              required,
            ),
          },
        },
        releaseSeat,
        withdraw,
        transfer: {
          ...transfer,
          controls: {
            targetClassId: recordPicker(
              transfer,
              'targetClassId',
              organizationId,
              'class',
              required,
            ),
          },
        },
        authorizeRepeat,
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
        joinCohort,
        associateCohortClass: {
          ...associateCohortClass,
          controls: {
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
