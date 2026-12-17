import {
  Button,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { formatDate } from '../../lib/format.js';
import {
  readableCode,
  stateTone,
  type PersonRecord,
} from '../../lib/person-record.js';
import { RecordLinks } from '../person-record-links.js';

function period(from: string | null, to: string | null) {
  const start = formatDate(from, { empty: 'Unscheduled' });
  return to ? `${start} to ${formatDate(to)}` : `From ${start}`;
}

/**
 * Student 360: admissions and program enrollment, class placements and
 * schedules, academic standing, and the learner's attendance, grade and
 * credential records, each opened where the canonical record already lives.
 */
export function PersonLearningTab({ record }: { record: PersonRecord }) {
  const personId = encodeURIComponent(record.personId);
  const name = `${record.givenName} ${record.familyName}`;
  return (
    <>
      <Panel
        title="Learning records"
        description="Attendance, grades and issued records open filtered to this learner."
      >
        <RecordLinks
          label={`Learning records for ${name}`}
          links={[
            { href: `/attendance?learnerId=${personId}`, label: 'Attendance' },
            {
              href: `/registrar?learnerId=${personId}`,
              label: 'Grades, transcripts and academic records',
            },
          ]}
        />
        <Button asChild variant="outline">
          <Link to={`/enrollments?personId=${personId}`}>
            Admit or enroll {record.givenName}
          </Link>
        </Button>
      </Panel>
      <Panel
        title="Programs"
        description="Program enrollments, including the admission offer each came from."
      >
        <RecordList
          label={`Program enrollments for ${name}`}
          presentation="plain"
          empty="Not enrolled in a program you can see."
        >
          {record.programEnrollments.map((item) => (
            <RecordRow
              key={item.enrollmentId}
              title={item.deploymentName}
              href={`/deployments/${encodeURIComponent(item.deploymentId)}`}
              context={item.admissionOfferId ? 'Admitted' : 'Direct enrollment'}
              detail={period(item.startsAt, item.endsAt)}
              status={
                <StatusBadge tone={stateTone(item.state)}>
                  {readableCode(item.state)}
                </StatusBadge>
              }
            />
          ))}
        </RecordList>
      </Panel>
      <Panel
        title="Classes"
        description="Each class opens its record and schedule."
      >
        <RecordList
          label={`Class placements for ${name}`}
          presentation="plain"
          empty="Not placed in a class you can see."
        >
          {record.classEnrollments.map((item) => (
            <RecordRow
              key={item.classEnrollmentId}
              title={item.classTitle}
              href={`/classes/${encodeURIComponent(item.classId)}`}
              context={`${readableCode(item.creditMode)} · ${readableCode(item.deliveryMode)}`}
              detail={`Class runs ${period(item.classStartsAt, item.classEndsAt)} · Placed ${formatDate(item.startsAt)}`}
              status={
                <StatusBadge tone={stateTone(item.state)}>
                  {readableCode(item.state)}
                </StatusBadge>
              }
            >
              <RecordLinks
                label={`Records for ${name} in ${item.classTitle}`}
                links={[
                  {
                    href: `/classes/${encodeURIComponent(item.classId)}`,
                    label: 'Roster and schedule',
                  },
                  {
                    href: `/teaching/classes/${encodeURIComponent(item.classId)}/support/${personId}`,
                    label: 'Support and safety',
                  },
                ]}
              />
            </RecordRow>
          ))}
        </RecordList>
      </Panel>
      {record.academicRecords.length ? (
        <Panel title="Academic standing">
          <RecordList
            label={`Academic student records for ${name}`}
            presentation="plain"
          >
            {record.academicRecords.map((item) => (
              <RecordRow
                key={item.academicStudentId}
                title={`Student number ${item.studentNumber}`}
                href={`/registrar?learnerId=${personId}`}
                detail={`Opened ${formatDate(item.createdAt)}`}
                status={
                  <StatusBadge tone={stateTone(item.status)}>
                    {readableCode(item.status)}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
    </>
  );
}
